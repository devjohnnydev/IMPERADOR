# -*- coding: utf-8 -*-
"""
Leitura automática de notas fiscais de compra.

- XML da NF-e (arquivo que o fornecedor manda por e-mail): leitura direta, exata e sem custo.
- Foto ou PDF da nota (DANFE, cupom NFC-e, cupom de mercado/atacado): lida no próprio servidor,
  sem serviço externo, pelo OCR local + interpretador do nota_ocr.py.

As duas formas devolvem o mesmo formato, que preenche a tela "Nova entrada" do Recebimento.
Nada entra no estoque sozinho: a nota continua indo para conferência e aprovação.
"""
import base64
import re
import unicodedata
import xml.etree.ElementTree as ET
from typing import Dict, List, Optional



class ErroLeitura(Exception):
    pass


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------
def _num(v, padrao=0.0) -> float:
    if v is None or v == "":
        return padrao
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace("R$", "").replace(" ", "")
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return padrao


def _txt(v, limite=120) -> str:
    return re.sub(r"\s+", " ", str(v or "")).strip()[:limite]


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFD", str(s or "").lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


IGNORAR = {"de", "da", "do", "com", "c", "un", "und", "cx", "fd", "pct", "gf", "lt", "ml", "l", "kg", "g", "x"}


def _tokens(s: str) -> set:
    return {t for t in _norm(s).split() if t not in IGNORAR and len(t) > 1}


def casar_produto(descricao: str, produtos: List[Dict]) -> str:
    """Acha o produto do estoque com o nome mais parecido (ou "" se nenhum for parecido o bastante)."""
    alvo = _tokens(descricao)
    if not alvo:
        return ""
    melhor, nota = "", 0.0
    for p in produtos:
        tp = _tokens(p.get("name"))
        if not tp:
            continue
        # palavras coladas pela leitura da foto ("WHISKYJACKDANIELS"): procura cada palavra dentro do texto corrido
        corrido = _norm(descricao).replace(" ", "")
        comum = len({t for t in tp if t in alvo or (len(t) >= 3 and t in corrido)})
        score = comum / len(tp)  # quanto do nome do produto aparece na descrição da nota
        if comum >= 2 and score >= 0.5:
            score += 0.1  # duas palavras em comum (marca + tamanho) já é forte
        if comum >= 1 and score > nota:
            melhor, nota = p.get("id", ""), score
    return melhor if nota >= 0.6 else ""


def _conteudo_da_descricao(desc: str):
    """'CERV HEINEKEN LN 330ML CX24' -> (330, 'ml'); 'VODKA 1L' -> (1000, 'ml'); 'AGUA 1,5LT' -> (1500, 'ml')."""
    d = unicodedata.normalize("NFD", str(desc or "").lower())
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(ml|lts?|litros?|l|kg|g|gr)(?![a-z])", d)
    if not m:
        return 1.0, "un"
    v, u = _num(m.group(1)), m.group(2)
    if u.startswith("l"):
        return round(v * 1000, 2), "ml"
    if u == "kg":
        return round(v * 1000, 2), "g"
    return v, ("ml" if u == "ml" else "g")


def _pacote_da_descricao(desc: str, unidade: str) -> float:
    """Caixa/fardo: tenta achar quantas unidades vêm (CX12, 12X350ML, C/24)."""
    if _norm(unidade) not in ("cx", "fd", "pct", "pc", "fardo", "caixa", "pack", "dz"):
        return 1.0
    d = _norm(desc)
    for padrao in (r"\b(?:cx|fd|pct|pack|c)\s*(\d{1,3})\b", r"\b(\d{1,3})\s*x\s*\d", r"\b(\d{1,3})\s*(?:un|unid|unidades|latas|garrafas)\b"):
        m = re.search(padrao, d)
        if m and 1 < int(m.group(1)) <= 120:
            return float(m.group(1))
    return 12.0 if _norm(unidade) == "dz" else 1.0


def _item(desc, qtd, unidade, preco_unit, total, pacote, produtos, conteudo=None, unid_conteudo=None,
          unid_estoque="", categoria="", nome_limpo="", pid="") -> Dict:
    qtd = max(0.0, _num(qtd))
    pacote = max(1.0, _num(pacote, 1))
    preco_unit = _num(preco_unit) or (_num(total) / qtd if qtd else 0)
    pid = pid if pid and any(p.get("id") == pid for p in produtos) else casar_produto(desc, produtos)
    if conteudo is None:
        conteudo, unid_conteudo = _conteudo_da_descricao(desc)
    qtd_estoque = round(qtd * pacote, 4)
    custo = round(preco_unit / pacote, 4) if pacote else preco_unit
    texto = f"{_fmt(qtd)} {unidade or 'un'}" + (f" (×{_fmt(pacote)})" if pacote > 1 else "") + f" × R$ {preco_unit:.2f}".replace(".", ",")
    return {
        "productId": pid, "name": _txt(nome_limpo or desc, 120),
        "noteText": _txt(f"{desc} · {texto}", 200),
        "noteQty": qtd_estoque, "receivedQty": qtd_estoque, "unitCost": custo, "lot": "", "expiry": "",
        "newProduct": {
            "category": _txt(categoria, 40) or "Outros",
            "unit": _txt(unid_estoque, 20) or ("garrafa" if unid_conteudo == "ml" and (conteudo or 0) >= 500 else "unidade"),
            "content": max(1.0, _num(conteudo, 1)), "contentUnit": unid_conteudo if unid_conteudo in ("ml", "g", "un") else "un",
        },
    }


def _fmt(v: float) -> str:
    return (f"{v:.3f}".rstrip("0").rstrip(".")).replace(".", ",")


# ---------------------------------------------------------------------------
# XML da NF-e
# ---------------------------------------------------------------------------
def _sem_ns(raiz):
    for el in raiz.iter():
        if isinstance(el.tag, str) and "}" in el.tag:
            el.tag = el.tag.split("}", 1)[1]
    return raiz


def ler_xml(texto: str, produtos: List[Dict]) -> Dict:
    texto = str(texto or "").strip()
    if "<infNFe" not in texto and "<NFe" not in texto:
        raise ErroLeitura("Esse arquivo não é o XML de uma NF-e.")
    if re.search(r"<!DOCTYPE|<!ENTITY", texto, re.I):  # sem entidades externas
        raise ErroLeitura("XML inválido.")
    try:
        raiz = _sem_ns(ET.fromstring(texto.encode("utf-8")))
    except ET.ParseError:
        raise ErroLeitura("Não consegui abrir o XML. Confira se é o arquivo da nota (termina em .xml).")
    inf = raiz.find(".//infNFe")
    if inf is None:
        raise ErroLeitura("Esse arquivo não é o XML de uma NF-e.")
    g = lambda el, cam: (el.findtext(cam) or "").strip() if el is not None else ""  # noqa: E731
    ide, emit, tot = inf.find("ide"), inf.find("emit"), inf.find("total/ICMSTot")
    itens = []
    for det in inf.findall("det"):
        pr = det.find("prod")
        if pr is None:
            continue
        desc, unid = g(pr, "xProd"), g(pr, "uCom")
        itens.append(_item(desc, g(pr, "qCom"), unid, g(pr, "vUnCom"), g(pr, "vProd"),
                           _pacote_da_descricao(desc, unid), produtos))
    emissao = g(ide, "dhEmi") or g(ide, "dEmi")
    return {
        "source": "xml",
        "supplier": _txt(g(emit, "xNome"), 120), "supplierDoc": g(emit, "CNPJ") or g(emit, "CPF"),
        "number": g(ide, "nNF"), "series": g(ide, "serie"), "issueDate": emissao[:10],
        "noteValue": round(_num(g(tot, "vNF")), 2), "items": itens, "warnings": [],
    }


# ---------------------------------------------------------------------------
# Foto / PDF: leitura local (OCR no próprio servidor + interpretador da nota)
# ---------------------------------------------------------------------------
def _linha_manual(texto: str, qtd: float = 0.0, custo: float = 0.0) -> Dict:
    """Linha que a leitura não conseguiu montar: vai para a tela marcada para preencher à mão."""
    return {
        "productId": "", "name": "", "manual": True,
        "noteText": _txt(f"Preencher à mão. Lido na nota: {texto}", 200),
        "noteQty": qtd, "receivedQty": qtd, "unitCost": custo, "lot": "", "expiry": "",
        "newProduct": {"category": "Outros", "unit": "unidade", "content": 1.0, "contentUnit": "un"},
    }


def _montar(d: Dict, produtos: List[Dict], fonte: str) -> Dict:
    itens = []
    for x in d["items"]:
        if x["qty"] <= 0:
            continue
        if x.get("manual"):
            pacote = max(1.0, _num(x.get("pack"), 1))
            itens.append(_linha_manual(" ".join(x.get("raw") or []), round(x["qty"] * pacote, 4),
                                       round(x["unitPrice"] / pacote, 4)))
        else:
            itens.append(_item(x["desc"], x["qty"], x["unit"], x["unitPrice"], x["total"], x["pack"], produtos))
    itens += [_linha_manual(t) for t in d.get("pending") or []]
    if not itens:
        raise ErroLeitura("Não reconheci os itens dessa nota. Tente outra foto, cole o texto ou preencha à mão.")
    return {
        "source": fonte,
        "supplier": _txt(d["supplier"], 120), "supplierDoc": d["supplierDoc"][:14],
        "number": _txt(d["number"], 40), "series": _txt(d["series"], 10), "issueDate": d["issueDate"],
        "noteValue": round(_num(d["noteValue"]), 2), "items": itens, "warnings": d["warnings"][:8],
    }


def ler_imagem(dados: bytes, media_type: str, produtos: List[Dict]) -> Dict:
    import nota_ocr
    try:
        d = nota_ocr.interpretar(nota_ocr.linhas_do_pdf(dados)) if media_type == "application/pdf" else nota_ocr.ler_foto(dados)
    except nota_ocr.ErroOCR as exc:
        raise ErroLeitura(str(exc))
    return _montar(d, produtos, "pdf" if media_type == "application/pdf" else "foto")


def ler_texto(texto: str, produtos: List[Dict]) -> Dict:
    import nota_ocr
    if len(str(texto or "")) > 60000:
        raise ErroLeitura("Texto grande demais.")
    try:
        d = nota_ocr.ler_texto(texto)
    except nota_ocr.ErroOCR as exc:
        raise ErroLeitura(str(exc))
    return _montar(d, produtos, "texto")


def ler(payload: Dict, produtos: List[Dict]) -> Dict:
    tipo = str(payload.get("kind") or "")
    if tipo == "xml":
        return ler_xml(payload.get("text") or "", produtos)
    if tipo == "text":
        return ler_texto(payload.get("text") or "", produtos)
    m = re.match(r"^data:(image/(?:jpeg|png|webp|gif)|application/pdf);base64,(.+)$", str(payload.get("dataUrl") or ""), re.S)
    if not m:
        raise ErroLeitura("Envie uma foto (JPG/PNG), um PDF ou o XML da nota.")
    try:
        dados = base64.b64decode(m.group(2), validate=False)
    except Exception:
        raise ErroLeitura("Arquivo inválido.")
    if len(dados) > 15 * 1024 * 1024:
        raise ErroLeitura("Arquivo grande demais (máx. 15 MB).")
    return ler_imagem(dados, m.group(1), produtos)
