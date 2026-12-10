# -*- coding: utf-8 -*-
"""
Leitura de notas por foto, 100% local (sem serviço externo).

1. OCR: o RapidOCR (modelos ONNX que rodam no próprio servidor) acha cada trecho de texto da foto.
2. Os trechos são juntados em linhas, corrigindo a inclinação da foto.
3. Um interpretador próprio reconhece os formatos de nota de compra usados por bar:
   - DANFE NFC-e de atacado/distribuidora: "001 7894900012217 REF COCA COLA 200ML FD12"
     seguido de "1 fd X 22,68 (7,73) 22,68" e, às vezes, "desconto -3,22";
   - cupom de venda de mercado/atacarejo: "001 000000001174 CORONA 24X600ML" e "3 Un x 235,00 705,00".
   Confere quantidade × preço = total de cada linha e corrige leituras erradas quando a conta fecha.
4. Caixa/fardo (CX24, FD12, 24X600ML, 15X269ML) vira unidades no estoque e custo por unidade.
"""
import io
import os
import re
import threading
import time
import unicodedata
from typing import Dict, List, Optional, Tuple

_motor = None
_motor_lock = threading.Lock()
_uma_leitura = threading.Semaphore(1)  # uma foto por vez: o OCR já usa todos os núcleos liberados


def _nucleos() -> int:
    """Núcleos que o contêiner pode usar de verdade. No Railway/Docker o os.cpu_count() mostra os da máquina
    física (dezenas), e o OCR com dezenas de threads numa cota de 1–2 vCPUs fica lentíssimo."""
    if os.environ.get("OCR_THREADS"):
        return max(1, int(os.environ["OCR_THREADS"]))
    cota = None
    try:  # cgroup v2
        q, per = open("/sys/fs/cgroup/cpu.max").read().split()[:2]
        if q != "max":
            cota = int(q) / int(per)
    except Exception:
        try:  # cgroup v1
            q = int(open("/sys/fs/cgroup/cpu/cpu.cfs_quota_us").read())
            per = int(open("/sys/fs/cgroup/cpu/cpu.cfs_period_us").read())
            if q > 0:
                cota = q / per
        except Exception:
            pass
    n = int(cota) if cota else (os.cpu_count() or 2)
    return max(1, min(4, n))

MONEY = r"\d{1,3}(?:[.\s]\d{3})*[,.]\s?\d{2}"
SEP_X = r"[xX×*»>✕》wW]"
UNIDADES = {"un", "und", "unid", "uni", "cx", "fd", "pc", "pct", "kg", "lt", "l", "gf", "dz", "pk", "pack", "sc", "bd", "fr", "g"}
FIM_ITENS = ("SUBTOTAL", "VALORTOTAL", "TOTAL:", "TOTALR$", "ITENS", "ITEM(S)", "QTD.TOTAL", "FORMADEPAGAMENTO",
             "VALORAPAGAR", "DESCONTOSOBRE", "QTDTOTAL")


class ErroOCR(Exception):
    pass


# ---------------------------------------------------------------------------
# OCR
# ---------------------------------------------------------------------------
def _engine():
    global _motor
    with _motor_lock:
        if _motor is None:
            try:
                import rapidocr_onnxruntime.utils as ru
                from rapidocr_onnxruntime import RapidOCR
            except ImportError:
                raise ErroOCR("O leitor de fotos não está instalado no servidor (rapidocr_onnxruntime).")
            n = _nucleos()
            original = ru.SessionOptions

            def opcoes():
                o = original()
                o.intra_op_num_threads = n
                o.inter_op_num_threads = 1
                return o
            ru.SessionOptions = opcoes
            t = time.time()
            _motor = RapidOCR(use_angle_cls=False)
            print(f"[nota] leitor local pronto em {time.time() - t:.1f}s ({n} núcleo(s))", flush=True)
        return _motor


def _preparar(dados: bytes):
    from PIL import Image, ImageOps
    import numpy as np
    try:
        img = Image.open(io.BytesIO(dados))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception:
        raise ErroOCR("Não consegui abrir a imagem. Envie uma foto JPG ou PNG.")
    lado = max(img.size)
    if lado > 1800:
        f = 1800 / lado
        img = img.resize((int(img.width * f), int(img.height * f)), Image.LANCZOS)
    elif lado < 1400:
        f = 1400 / lado
        img = img.resize((int(img.width * f), int(img.height * f)), Image.LANCZOS)
    return np.array(img)


def _juntar_linhas(caixas) -> List[str]:
    """Agrupa os trechos do OCR em linhas da nota, compensando a inclinação da foto."""
    import math
    itens = []
    angulos = []
    for box, texto, _conf in caixas:
        (x0, y0), (x1, y1), (x2, y2), (x3, y3) = box
        larg = math.hypot(x1 - x0, y1 - y0)
        alt = math.hypot(x3 - x0, y3 - y0)
        if larg > 3 * alt and larg > 40:
            angulos.append(math.atan2(y1 - y0, x1 - x0))
        itens.append({"cx": (x0 + x1 + x2 + x3) / 4, "cy": (y0 + y1 + y2 + y3) / 4, "h": max(1.0, alt), "x": x0, "t": texto.strip()})
    if not itens:
        return []
    angulos.sort()
    ang = angulos[len(angulos) // 2] if angulos else 0.0
    c, s = math.cos(-ang), math.sin(-ang)
    for it in itens:
        it["ry"] = it["cx"] * s + it["cy"] * c
        it["rx"] = it["cx"] * c - it["cy"] * s
    alturas = sorted(it["h"] for it in itens)
    tol = alturas[len(alturas) // 2] * 0.55
    itens.sort(key=lambda it: it["ry"])
    linhas: List[List[Dict]] = []
    for it in itens:
        if linhas and abs(it["ry"] - sum(x["ry"] for x in linhas[-1]) / len(linhas[-1])) <= tol:
            linhas[-1].append(it)
        else:
            linhas.append([it])
    return [" ".join(x["t"] for x in sorted(ln, key=lambda x: x["rx"])) for ln in linhas]


def aquecer() -> None:
    """Carrega os modelos ao iniciar o servidor, para a primeira leitura não esperar."""
    try:
        _engine()
    except Exception as exc:  # sem a biblioteca: a leitura por foto avisa na hora
        print(f"[nota] leitor local indisponível: {exc}", flush=True)


# ---------------------------------------------------------------------------
# OpenCV: acha a nota na foto, endireita e realça a impressão
# ---------------------------------------------------------------------------
def _ordenar_cantos(pts):
    import numpy as np
    pts = pts.reshape(4, 2).astype("float32")
    soma, dif = pts.sum(axis=1), np.diff(pts, axis=1).ravel()
    return np.array([pts[soma.argmin()], pts[dif.argmin()], pts[soma.argmax()], pts[dif.argmax()]], dtype="float32")


def localizar_nota(img):
    """Recorta o papel da nota (a área clara maior da foto) e corrige a perspectiva.
    Devolve None quando não acha um contorno confiável (aí a foto inteira é usada)."""
    import cv2
    import numpy as np
    h, w = img.shape[:2]
    escala = 900 / max(h, w)
    peq = cv2.resize(img, (int(w * escala), int(h * escala)), interpolation=cv2.INTER_AREA)
    cinza = cv2.GaussianBlur(cv2.cvtColor(peq, cv2.COLOR_RGB2GRAY), (7, 7), 0)
    _, mask = cv2.threshold(cinza, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (25, 25)))
    contornos, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contornos:
        return None
    c = max(contornos, key=cv2.contourArea)
    area = cv2.contourArea(c) / float(peq.shape[0] * peq.shape[1])
    if area < 0.12 or area > 0.97:  # nada destacado ou a nota já ocupa a foto toda
        return None
    aprox = cv2.approxPolyDP(c, 0.02 * cv2.arcLength(c, True), True)
    cantos = aprox if len(aprox) == 4 else cv2.boxPoints(cv2.minAreaRect(c)).reshape(4, 1, 2)
    src = _ordenar_cantos(np.array(cantos, dtype="float32") / escala)
    larg = int(max(np.linalg.norm(src[0] - src[1]), np.linalg.norm(src[3] - src[2])))
    alt = int(max(np.linalg.norm(src[0] - src[3]), np.linalg.norm(src[1] - src[2])))
    if larg < 200 or alt < 200:
        return None
    dst = np.array([[0, 0], [larg - 1, 0], [larg - 1, alt - 1], [0, alt - 1]], dtype="float32")
    return cv2.warpPerspective(img, cv2.getPerspectiveTransform(src, dst), (larg, alt), flags=cv2.INTER_CUBIC,
                               borderMode=cv2.BORDER_REPLICATE)


def realcar(img):
    """Impressão térmica apagada: equaliza o contraste por região (CLAHE) e reforça o traço."""
    import cv2
    cinza = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    fundo = cv2.medianBlur(cinza, 31)  # sombra/luz desigual da foto
    plano = cv2.divide(cinza, fundo, scale=235)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(plano)
    nitida = cv2.addWeighted(clahe, 1.5, cv2.GaussianBlur(clahe, (0, 0), 1.2), -0.5, 0)
    return cv2.cvtColor(nitida, cv2.COLOR_GRAY2RGB)


def _no_tamanho(img):
    import cv2
    h, w = img.shape[:2]
    lado = max(h, w)
    alvo = 1800 if lado > 1800 else 1400 if lado < 1400 else lado
    if alvo == lado:
        return img
    f = alvo / lado
    return cv2.resize(img, (int(w * f), int(h * f)), interpolation=cv2.INTER_AREA if f < 1 else cv2.INTER_CUBIC)


def _ocr(img) -> List[str]:
    motor = _engine()
    if not _uma_leitura.acquire(timeout=60):
        raise ErroOCR("Outra nota está sendo lida agora. Tente de novo em alguns segundos.")
    try:
        t = time.time()
        resultado, _ = motor(img)
        print(f"[nota] passada de OCR em {time.time() - t:.1f}s ({img.shape[1]}x{img.shape[0]})", flush=True)
    finally:
        _uma_leitura.release()
    return _juntar_linhas(resultado or [])


def nota_da_leitura(r: Dict) -> float:
    """Quanto a leitura é confiável: itens com conta fechada e soma igual ao total da nota."""
    itens = r.get("items") or []
    if not itens:
        return 0.0
    soma = sum(i["total"] for i in itens)
    pontos = len(itens) * 2 - len(r.get("pending") or []) * 2 - sum(1 for i in itens if i.get("manual"))
    if r.get("totalFound") and abs(soma - r["noteValue"]) <= 0.05 and not r.get("pending"):
        pontos += 100
    return pontos


def ler_foto(dados: bytes) -> Dict:
    """Passadas: nota recortada pelo OpenCV, foto original e, se quase nada foi lido, a versão realçada.
    Para na primeira em que a soma dos itens fecha com o total; senão fica com a melhor."""
    base = _preparar(dados)
    try:
        recorte = localizar_nota(base)
    except Exception:
        recorte = None
    tentativas = []
    if recorte is not None:
        tentativas.append(("recortada", lambda: _no_tamanho(recorte)))
    tentativas.append(("original", lambda: base))
    # realce de contraste só como último recurso (impressão muito apagada): nas fotos boas ele piora a leitura
    tentativas.append(("realçada", lambda: realcar(_no_tamanho(recorte) if recorte is not None else base)))
    melhor, nota_melhor = None, -1e9
    for nome, preparo in tentativas:
        try:
            linhas = _ocr(preparo())
        except ErroOCR:
            raise
        except Exception as exc:
            print(f"[nota] passada '{nome}' falhou: {exc}", flush=True)
            continue
        r = interpretar(linhas)
        n = nota_da_leitura(r)
        print(f"[nota] passada '{nome}': {len(r['items'])} itens, pontuação {n}", flush=True)
        if n > nota_melhor:
            melhor, nota_melhor = r, n
        if n >= 100:
            break
        if nome != "realçada" and len(tentativas) > 2 and tentativas[-2][0] == nome and melhor and len(melhor["items"]) >= 3:
            break  # já tem uma leitura aproveitável; o realce fica só para foto que quase não leu
    if melhor is None or not melhor["lines"]:
        raise ErroOCR("Não encontrei texto na foto. Tire a foto de frente, com boa luz e a nota inteira.")
    return melhor


def linhas_da_foto(dados: bytes) -> List[str]:
    return _ocr(_preparar(dados))


def linhas_do_pdf(dados: bytes) -> List[str]:
    try:
        from pypdf import PdfReader
    except ImportError:
        raise ErroOCR("Leitura de PDF indisponível no servidor. Envie o XML ou uma foto da nota.")
    try:
        texto = "\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(dados)).pages[:6])
    except Exception:
        raise ErroOCR("Não consegui abrir o PDF.")
    linhas = [ln for ln in texto.splitlines() if ln.strip()]
    if len(linhas) < 3:
        raise ErroOCR("Esse PDF é uma imagem escaneada. Envie uma foto da nota ou o XML.")
    return linhas


# ---------------------------------------------------------------------------
# Interpretação do texto
# ---------------------------------------------------------------------------
def _num(v: str) -> float:
    s = re.sub(r"\s", "", str(v or ""))
    if not s:
        return 0.0
    # último separador com 2 casas é o decimal
    m = re.match(r"^(.*)[,.](\d{2})$", s)
    if m:
        inteiro = re.sub(r"[^\d]", "", m.group(1)) or "0"
        return float(f"{inteiro}.{m.group(2)}")
    try:
        return float(s.replace(".", "").replace(",", "."))
    except ValueError:
        return 0.0


def _brl(v: float) -> str:
    return "R$ " + f"{v:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def _qtd(v: str) -> float:
    s = str(v or "").strip().replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return 0.0


def _sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def _limpa(ln: str) -> str:
    ln = _sem_acento(ln).replace("|", " ").replace("—", "-").replace("–", "-").replace("（", "(").replace("）", ")")
    ln = ln.replace("：", ":").replace("，", ",")
    ln = re.sub(r"(?<=\d)\s*[,.]\s+(?=\d{2}\b)", ",", ln)  # "191, 76" -> "191,76"
    return re.sub(r"\s+", " ", ln).strip()


RX_CABECALHO = re.compile(r"^(?P<cod>\d(?:[\d ]|[BOoIl](?=[\d ]))*\d)\s*(?P<desc>[A-Za-z].*)$")
RX_QTD = re.compile(
    r"(?P<q>\d{1,4}(?:[.,]\d{1,3})?)\s*(?P<u>[A-Za-z]{1,5}?)?\.?\s*" + SEP_X + r"?\s*(?P<p>" + MONEY + r")"
    r"(?:\s*\((?P<trib>" + MONEY + r")\))?(?P<resto>.*)$")
RX_DESCONTO = re.compile(r"^(?:desc(?:onto)?|desc\.)\b.*?-?\s*(?P<v>" + MONEY + r")", re.I)


def _arrumar_desc(d: str) -> str:
    d = re.sub(r"^[A-Z]\s+(?=[A-Z]{3})", "", d.upper())  # sobra do código ("S ENERGETICO")
    d = re.sub(r"(?<=[A-Z])00(?=[A-Z])", "OO", d)
    d = re.sub(r"(?<=[A-Z]{2})0(?=\d{2,4}(?:ML|L|G|KG)\b)", "O", d)  # COK0200ML -> COKO200ML
    for _ in range(3):
        d = re.sub(r"(?<=[A-Z])0(?=[A-Z\s]|$)", "O", d)
        d = re.sub(r"(?<=[A-Z])1(?=[A-KM-Z])", "I", d)
        d = re.sub(r"(?<=[A-Z])5(?=[A-Z]{2})", "S", d)
    d = re.sub(r"(?<=\d)(ML|L|LT|G|KG)(?=[A-Z]{3})", r"\1 ", d)                 # 900MLTRADICIONAL -> 900ML TRADICIONAL
    d = re.sub(r"(?<=[A-Z])(?=\d{1,3}X\d)", " ", d)                                 # HEINEKEN24X330ML
    d = re.sub(r"(?<![0-9]X)(?<=[A-Z])(?=\d+(?:[.,]\d+)?(?:ML|L|LT|G|KG)\b)", " ", d)  # VODKA900ML -> VODKA 900ML
    d = re.sub(r"\b(CX|FD)(\d{1,3})(?=[A-Z])", r"\1\2 ", d)                         # CX27TRADICIONAL
    d = re.sub(r"(?<=\d)(?=CX\d|FD\d)", " ", d)
    d = re.sub(r"(?<=[A-Z])(?=CX\d|FD\d)", " ", d)
    return re.sub(r"[:;]", " ", d)


def _e_fim(ln: str) -> bool:
    j = re.sub(r"[\s.]", "", ln.upper())
    return any(j.startswith(k) or k in j[:16] for k in FIM_ITENS)


def _pacote(desc: str, unidade: str) -> float:
    d = _sem_acento(desc).lower()
    m = re.search(r"\b(\d{1,3})\s*x\s*\d+(?:[.,]\d+)?\s*(?:ml|l|lt|g|kg)\b", d)
    if m and 1 < int(m.group(1)) <= 120:
        return float(m.group(1))
    m = re.search(r"\b(?:cx|fd|pct|pack|pk|c/)\s*(\d{1,3})\b", d)
    if m and 1 < int(m.group(1)) <= 120:
        return float(m.group(1))
    if unidade.lower() in ("cx", "fd", "pct", "pk"):
        m = re.search(r"\b(\d{1,3})\s*(?:un|unid|latas?|garrafas?)\b", d)
        if m and 1 < int(m.group(1)) <= 120:
            return float(m.group(1))
    return 1.0


def _corrigir_conta(it: Dict, avisos: List[str]) -> None:
    """Quantidade × preço tem que bater com o total da linha. Se o OCR errou um dígito, corrige pelo que fecha."""
    q, p, t = it["qty"], it["unitPrice"], it["total"]
    if t <= 0 and q > 0 and p > 0:
        it["total"] = round(q * p, 2)
        return
    if q > 0 and p > 0 and abs(q * p - t) <= max(0.02, t * 0.005):
        return
    if p > 0 and t > 0:
        q2 = t / p
        if abs(q2 - round(q2)) < 0.02 and round(q2) >= 1:
            if q and round(q2) != q:
                avisos.append(f"{it['desc']}: quantidade corrigida de {q:g} para {round(q2):g} (pela conta preço × total).")
            it["qty"] = float(round(q2))
            return
    if q > 0 and t > 0:
        it["unitPrice"] = round(t / q, 2)
        avisos.append(f"{it['desc']}: preço unitário recalculado para {_brl(it['unitPrice'])}. Confira.")


def interpretar(linhas: List[str]) -> Dict:
    ls = [_limpa(x) for x in linhas if x and x.strip()]
    texto = "\n".join(ls)
    avisos: List[str] = []

    # --- cabeçalho
    fornecedor = ""
    for ln in ls[:12]:
        if re.search(r"\b(LTDA|COMERCIO|COMERC|DISTRIB\w*|ATACAD\w*|MERCAD\w*|EIRELI|BEBIDAS|S/?A)\b", ln, re.I):
            fornecedor = re.sub(r"^[^A-Za-z]+", "", ln)
            break
    if not fornecedor:
        fornecedor = next((re.sub(r"^[^A-Za-z]+", "", ln) for ln in ls[:5] if len(re.findall(r"[A-Za-z]", ln)) >= 6), "")
    cnpj = ""
    m = re.search(r"(\d{2})[.\s]?(\d{3})[.\s]?(\d{3})\s?/\s?(\d{4})\s?-?\s?(\d{2})", texto)
    if m:
        cnpj = "".join(m.groups())
    data = ""
    for m in re.finditer(r"\b(\d{2})/(\d{2})/(\d{4}|\d{2})\b", texto):
        d, mth, y = int(m.group(1)), int(m.group(2)), m.group(3)
        y = int(y) + (2000 if len(y) == 2 else 0)
        if 1 <= d <= 31 and 1 <= mth <= 12 and 2015 <= y <= 2099:
            data = f"{y:04d}-{mth:02d}-{d:02d}"
            break
    numero = serie = ""
    m = re.search(r"NFC?-?e?\s*(?:n[ºo°.:]*|N[ºo°.:]+)\s*:?\s*(\d{3,9})", texto, re.I)
    if m:
        numero = m.group(1).lstrip("0") or m.group(1)
    else:
        m = re.search(r"\b(?:CP|COO|CUPOM)\s*[:#]?\s*(\d{3,9})", texto, re.I)
        if m:
            numero = m.group(1).lstrip("0") or m.group(1)
    m = re.search(r"S[eé]rie\s*:?\s*(\d{1,3})", texto, re.I)
    if m:
        serie = m.group(1).lstrip("0") or "0"
    total_nota = 0.0
    for ln in ls:
        j = re.sub(r"\s", "", ln.upper())
        if ("VALORTOTAL" in j or j.startswith("TOTAL") or "TOTALR$" in j or "VALORAPAGAR" in j) and "SUBTOTAL" not in j and "TRIB" not in j:
            v = re.findall(MONEY, ln)
            if v:
                total_nota = _num(v[-1])
                if "VALORTOTAL" in j or "APAGAR" in j:
                    break

    # --- itens
    itens: List[Dict] = []
    pendentes: List[str] = []  # trechos da nota que não deu para entender: viram linhas para preencher à mão
    atual: Optional[Dict] = None
    iniciou = False

    def fechar():
        nonlocal atual
        if atual and atual.get("qty"):
            itens.append(atual)
        elif atual:
            pendentes.append(" ".join(atual.get("raw") or [atual["desc"]]))
        atual = None

    for ln in ls:
        if iniciou and _e_fim(ln):
            break
        mc = RX_CABECALHO.match(ln)
        md = RX_DESCONTO.match(ln)
        if md and atual is None and itens:
            itens[-1]["discount"] = itens[-1].get("discount", 0) + _num(md.group("v"))
            continue
        if md and atual is not None and atual.get("qty"):
            atual["discount"] = atual.get("discount", 0) + _num(md.group("v"))
            continue
        if mc and sum(ch.isdigit() for ch in mc.group("cod")) >= 5 and not RX_QTD.match(ln.strip()):
            desc = mc.group("desc").strip()
            digitos = re.sub(r"\D", "", mc.group("cod"))
            colado = mc.end("cod") < len(ln) and ln[mc.end("cod")] != " "
            if colado and len(digitos) >= 15 and digitos.endswith("0") and re.match(r"[A-Z]{3}", desc.upper()):
                desc = "O" + desc  # "...70480RIGINAL": o O da descrição foi lido como zero
            # formato de uma linha só: descrição + "3 Un x 235,00 705,00"
            mq = None
            for cand in RX_QTD.finditer(desc):
                mq = cand
            fechar()
            iniciou = True
            atual = {"desc": desc, "qty": 0.0, "unit": "un", "unitPrice": 0.0, "total": 0.0, "raw": [ln]}
            if mq and mq.start() > 3 and (mq.group("u") or "").lower() in UNIDADES:
                atual["desc"] = desc[:mq.start()].strip()
                _aplicar_qtd(atual, mq)
            continue
        if atual is None and iniciou:
            mq = RX_QTD.match(ln)
            if mq and _qtd(mq.group("q")) > 0 and re.findall(MONEY, mq.group("resto") or ""):
                atual = {"desc": "", "qty": 0.0, "unit": "un", "unitPrice": 0.0, "total": 0.0, "raw": [ln], "manual": True}
                _aplicar_qtd(atual, mq)
                continue
        if atual is None and not iniciou and re.match(r"^\d{1,3}\s*(?:un|cx|fd|pc|kg)\b", ln, re.I) and RX_QTD.match(ln):
            mq = RX_QTD.match(ln)
            iniciou = True
            atual = {"desc": "", "qty": 0.0, "unit": "un", "unitPrice": 0.0, "total": 0.0, "raw": [ln], "manual": True}
            _aplicar_qtd(atual, mq)
            continue
        if atual is not None and not atual.get("qty"):
            mq = RX_QTD.search(ln)
            if mq and _qtd(mq.group("q")) > 0:
                _aplicar_qtd(atual, mq)
                atual["raw"].append(ln)
                continue
            if not re.search(r"\d", ln) and len(ln) > 2 and len(atual["desc"]) < 40:
                atual["desc"] += " " + ln  # descrição quebrada em duas linhas
                atual["raw"].append(ln)
                continue
        elif atual is not None and atual.get("qty") and not mc:
            # linha seguinte pode trazer o total que faltou (ou o total depois do desconto)
            v = re.findall(MONEY, ln)
            if v and len(ln) < 16:
                if not atual.get("total"):
                    atual["total"] = _num(v[-1])
                continue
        if iniciou and len(re.findall(r"[A-Za-z]", ln)) >= 3 and re.search(r"\d", ln):
            pendentes.append(ln)  # linha da área de itens que não entendi
    fechar()

    saida = []
    for it in itens:
        it.setdefault("raw", [it["desc"]])
        it["desc"] = re.sub(r"(\s+" + MONEY + r")+\s*$", "", it["desc"])  # valor escrito à mão no fim
        it["desc"] = _arrumar_desc(it["desc"])
        it["desc"] = re.sub(r"\s{2,}", " ", re.sub(r"[^\w\s/.,%+-]", " ", it["desc"])).strip(" .-")
        _corrigir_conta(it, avisos)
        desconto = round(it.get("discount", 0.0), 2)
        if desconto and desconto < it["total"]:
            liquido = it["total"] - desconto
            it["unitPrice"] = round(liquido / it["qty"], 4)
            it["total"] = round(liquido, 2)
        it["pack"] = _pacote(it["desc"], it["unit"])
        # valor impossível para compra de bar (leitura errada): não arrisca, deixa para preencher à mão
        absurdo = it["unitPrice"] > 20000 or it["total"] > 200000 or it["qty"] > 5000
        nao_fecha = it["unitPrice"] > 0 and abs(it["qty"] * it["unitPrice"] - it["total"]) > max(0.05, it["total"] * 0.02)
        if absurdo or nao_fecha:
            pendentes.append(" ".join(it["raw"]))
            continue
        if not it["desc"]:
            it["manual"] = True
        saida.append(it)

    vistos, pend = set(), []
    for t in pendentes:
        t = re.sub(r"\s+", " ", t).strip()[:160]
        if t and t not in vistos:
            vistos.add(t)
            pend.append(t)
    pendentes = pend[:30]
    if pendentes:
        avisos.append(f"{len(pendentes)} linha(s) da nota não foram entendidas e ficaram para preencher à mão.")
    if any(i.get("manual") for i in saida):
        avisos.append("Item sem descrição na leitura: escolha o produto na linha marcada.")
    soma = round(sum(i["total"] for i in saida), 2)
    if total_nota and saida and abs(soma - total_nota) > 0.05:
        avisos.append(f"A soma dos itens lidos ({_brl(soma)}) é diferente do total da nota ({_brl(total_nota)}). "
                      "Confira se faltou algum item ou se algum valor foi lido errado.")
    if not saida and not pendentes:
        avisos.append("Não reconheci os itens da nota. Confira a foto ou preencha à mão.")
    return {"supplier": fornecedor[:120], "supplierDoc": cnpj, "number": numero, "series": serie, "issueDate": data,
            "noteValue": total_nota or soma, "totalFound": bool(total_nota), "items": saida, "pending": pendentes,
            "warnings": avisos, "lines": ls}


def _aplicar_qtd(it: Dict, mq) -> None:
    it["qty"] = _qtd(mq.group("q"))
    u = (mq.group("u") or "un").lower()
    it["unit"] = u if u in UNIDADES else "un"
    it["unitPrice"] = _num(mq.group("p"))
    resto = re.findall(MONEY, mq.group("resto") or "")
    it["total"] = _num(resto[-1]) if resto else 0.0


# ---------------------------------------------------------------------------
# Texto colado / digitado: aceita o formato da nota e também linhas livres
#   "3 cx Heineken 24x330ml 143,76"     "Corona 24x600ml - 3 un x 235,00 = 705,00"
#   "Gin Tanqueray 750ml 3 un 99,99"     "2 fardos coca 200ml fd12 R$ 22,68 cada"
# ---------------------------------------------------------------------------
RX_EMBALAGEM = re.compile(r"\b\d{1,3}\s*x\s*\d+(?:[.,]\d+)?\s*(?:ml|l|lt|g|kg)\b|\b\d+(?:[.,]\d+)?\s*(?:ml|l|lt|litros?|g|kg)\b|\b(?:cx|fd|pct)\s*\d{1,3}\b", re.I)
RX_PRECO_LIVRE = re.compile(r"(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2}(?!\d)|(?<=R\$)\s*\d+)")
UNID_LIVRE = {"un": "un", "und": "un", "unid": "un", "unidade": "un", "unidades": "un", "cx": "cx", "caixa": "cx", "caixas": "cx",
              "fd": "fd", "fardo": "fd", "fardos": "fd", "pct": "pct", "pacote": "pct", "pacotes": "pct", "kg": "kg",
              "garrafa": "un", "garrafas": "un", "lata": "un", "latas": "un", "dz": "dz", "duzia": "dz",
              "saco": "un", "sacos": "un", "pc": "un", "pecas": "un", "peca": "un"}


def _linha_livre(ln: str) -> Optional[Dict]:
    bruto = ln
    ln = _sem_acento(ln).strip(" -•*\t")
    if len(re.findall(r"[A-Za-z]", ln)) < 3:
        return None
    if re.match(r"^(fornecedor|cnpj|cpf|data|emiss|nota|nf|numero|serie|total|subtotal|desconto|valor total|pagamento)\b", ln, re.I):
        return None
    mascara = RX_EMBALAGEM.sub(lambda m: "§" * len(m.group(0)), ln)  # 24x330ml não é quantidade nem preço
    precos = [(m.start(), _num(m.group(1))) for m in RX_PRECO_LIVRE.finditer(mascara)]
    if not precos:
        return None
    qtd, unid = 1.0, "un"
    m = (re.match(r"^\s*(\d+(?:[.,]\d+)?)\s*(?:x\s+)?([A-Za-z]+)?\b", mascara)
         or re.search(r"\b(?:qtd|quant|quantidade)\.?\s*:?\s*(\d+(?:[.,]\d+)?)\s*([A-Za-z]+)?", mascara, re.I)
         or re.search(r"(?:^|\s)(\d+(?:[.,]\d+)?)\s*(un|und|unid|unidades?|cx|caixas?|fd|fardos?|pct|pacotes?|garrafas?|latas?|sacos?|pc|pecas?|kg|dz)\b", mascara, re.I)
         or re.search(r"(?:^|\s)(\d{1,4})\s*x\s*(?=R?\$?\s*\d)", mascara, re.I))
    if m and m.start(1) < precos[0][0]:
        qtd = _qtd(m.group(1))
        u = (m.group(2) or "").lower() if m.lastindex and m.lastindex >= 2 else ""
        unid = UNID_LIVRE.get(u, "un")
    cada = re.search(r"\b(cada|unit|unitario|/un|p/un|un\.)\b", ln, re.I)
    if len(precos) >= 2:
        preco, total = precos[0][1], precos[-1][1]
    elif re.search(r"\b(total|=)\s*(?:R\$)?\s*[\d]", ln, re.I) and not cada:
        total = precos[0][1]
        preco = round(total / qtd, 4) if qtd else total
    else:
        preco = precos[0][1]
        total = round(preco * qtd, 2)
    desc = mascara
    desc = RX_PRECO_LIVRE.sub(" ", desc)
    if m and m.start(1) < precos[0][0]:
        desc = desc[:m.start(1)] + " " * (m.end() - m.start(1)) + desc[m.end():]
    # devolve as embalagens mascaradas ao texto
    desc = "".join(o if c == "§" else c for c, o in zip(desc, _sem_acento(bruto).strip(" -•*\t")))
    desc = re.sub(r"\b(R\$|cada|unit(?:ario)?|total|qtd|quant(?:idade)?|x|=|por)\b", " ", desc, flags=re.I)
    desc = re.sub(r"[=:;|]", " ", desc)
    desc = re.sub(r"\s{2,}", " ", desc).strip(" -.,x")
    if not desc or qtd <= 0:
        return None
    return {"desc": desc.upper(), "qty": qtd, "unit": unid, "unitPrice": preco, "total": total, "raw": [bruto.strip()]}


def ler_texto(texto: str) -> Dict:
    linhas = [ln for ln in str(texto or "").splitlines() if ln.strip()][:400]
    if not linhas:
        raise ErroOCR("Cole ou digite o texto da nota.")
    r1 = interpretar(linhas)  # mesmo formato da nota impressa
    # formato livre, linha a linha
    livres, pend, avisos = [], [], []
    for ln in linhas:
        it = _linha_livre(ln)
        if it:
            _corrigir_conta(it, avisos)
            it["pack"] = _pacote(it["desc"], it["unit"])
            livres.append(it)
        elif len(re.findall(r"[A-Za-z]", ln)) >= 3 and re.search(r"\d", ln) and not re.match(
                r"^\s*(fornecedor|cnpj|cpf|data|emiss|nota|nf\b|numero|serie|total|subtotal|desconto|valor|pagamento|chave)", _sem_acento(ln), re.I):
            pend.append(ln.strip()[:160])
    r2 = dict(r1, items=livres, pending=pend[:30], warnings=avisos)
    m = re.search(r"^\s*fornecedor\s*:?\s*(.+)$", texto, re.I | re.M)
    for r in (r1, r2):
        if m:
            r["supplier"] = m.group(1).strip()[:120]
        m2 = re.search(r"^\s*(?:nota|nf|n[uú]mero)\D{0,12}(\d{1,9})", texto, re.I | re.M)
        if m2 and not r.get("number"):
            r["number"] = m2.group(1)
    melhor = r1 if nota_da_leitura(r1) >= nota_da_leitura(r2) else r2
    soma = round(sum(i["total"] for i in melhor["items"]), 2)
    if melhor is r2:
        if melhor["pending"]:
            melhor["warnings"].append(f"{len(melhor['pending'])} linha(s) não foram entendidas e ficaram para preencher à mão.")
        if r1.get("totalFound") and abs(soma - r1["noteValue"]) > 0.05:
            melhor["warnings"].append(f"A soma dos itens ({_brl(soma)}) é diferente do total informado ({_brl(r1['noteValue'])}).")
        if not r1.get("totalFound"):
            melhor["noteValue"] = soma
    return melhor
