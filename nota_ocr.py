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


def linhas_da_foto(dados: bytes) -> List[str]:
    img = _preparar(dados)
    motor = _engine()
    if not _uma_leitura.acquire(timeout=60):
        raise ErroOCR("Outra nota está sendo lida agora. Tente de novo em alguns segundos.")
    try:
        t = time.time()
        resultado, _ = motor(img)
        print(f"[nota] foto lida em {time.time() - t:.1f}s ({img.shape[1]}x{img.shape[0]})", flush=True)
    finally:
        _uma_leitura.release()
    if not resultado:
        raise ErroOCR("Não encontrei texto na foto. Tire a foto de frente, com boa luz e a nota inteira.")
    return _juntar_linhas(resultado)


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
    atual: Optional[Dict] = None
    iniciou = False

    def fechar():
        nonlocal atual
        if atual and atual.get("qty"):
            itens.append(atual)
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
            atual = {"desc": desc, "qty": 0.0, "unit": "un", "unitPrice": 0.0, "total": 0.0}
            if mq and mq.start() > 3 and (mq.group("u") or "").lower() in UNIDADES:
                atual["desc"] = desc[:mq.start()].strip()
                _aplicar_qtd(atual, mq)
            continue
        if atual is None and iniciou:
            mq = RX_QTD.match(ln)
            if mq and _qtd(mq.group("q")) > 0 and re.findall(MONEY, mq.group("resto") or ""):
                atual = {"desc": "ITEM SEM DESCRICAO (confira na nota)", "qty": 0.0, "unit": "un", "unitPrice": 0.0, "total": 0.0}
                _aplicar_qtd(atual, mq)
                avisos.append("Um item da nota ficou sem descrição na leitura. Confira e escolha o produto.")
                continue
        if atual is None and not iniciou and re.match(r"^\d{1,3}\s*(?:un|cx|fd|pc|kg)\b", ln, re.I) and RX_QTD.match(ln):
            mq = RX_QTD.match(ln)
            iniciou = True
            atual = {"desc": "ITEM SEM DESCRICAO (confira na nota)", "qty": 0.0, "unit": "un", "unitPrice": 0.0, "total": 0.0}
            _aplicar_qtd(atual, mq)
            avisos.append("Um item da nota ficou sem descrição na leitura. Confira e escolha o produto.")
            continue
        if atual is not None and not atual.get("qty"):
            mq = RX_QTD.search(ln)
            if mq and _qtd(mq.group("q")) > 0:
                _aplicar_qtd(atual, mq)
                continue
            if not re.search(r"\d", ln) and len(ln) > 2 and len(atual["desc"]) < 40:
                atual["desc"] += " " + ln  # descrição quebrada em duas linhas
                continue
        elif atual is not None and atual.get("qty") and not mc:
            # linha seguinte pode trazer o total que faltou
            v = re.findall(MONEY, ln)
            if v and not atual.get("total") and len(ln) < 16:
                atual["total"] = _num(v[-1])
    fechar()

    saida = []
    for it in itens:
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
        saida.append(it)

    soma = round(sum(i["total"] for i in saida), 2)
    if total_nota and saida and abs(soma - total_nota) > 0.05:
        avisos.append(f"A soma dos itens lidos ({_brl(soma)}) é diferente do total da nota ({_brl(total_nota)}). "
                      "Confira se faltou algum item ou se algum valor foi lido errado.")
    if not saida:
        avisos.append("Não reconheci os itens da nota. Confira a foto ou preencha à mão.")
    return {"supplier": fornecedor[:120], "supplierDoc": cnpj, "number": numero, "series": serie, "issueDate": data,
            "noteValue": total_nota or soma, "items": saida, "warnings": avisos, "lines": ls}


def _aplicar_qtd(it: Dict, mq) -> None:
    it["qty"] = _qtd(mq.group("q"))
    u = (mq.group("u") or "un").lower()
    it["unit"] = u if u in UNIDADES else "un"
    it["unitPrice"] = _num(mq.group("p"))
    resto = re.findall(MONEY, mq.group("resto") or "")
    it["total"] = _num(resto[-1]) if resto else 0.0
