# -*- coding: utf-8 -*-
"""
Leitura automática de notas fiscais de compra.

- XML da NF-e (arquivo que o fornecedor manda por e-mail): leitura direta, exata e sem custo.
- Foto ou PDF da nota (DANFE, cupom NFC-e, nota de atacado): lida pela IA do Claude (visão).
  Precisa da variável ANTHROPIC_API_KEY no servidor (Railway > Variables).

As duas formas devolvem o mesmo formato, que preenche a tela "Nova entrada" do Recebimento.
Nada entra no estoque sozinho: a nota continua indo para conferência e aprovação.
"""
import base64
import json
import os
import re
import unicodedata
import xml.etree.ElementTree as ET
from typing import Dict, List, Optional

MODELO = "claude-opus-5-5"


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
        comum = len(alvo & tp)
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
# Foto / PDF: Claude lê a nota
# ---------------------------------------------------------------------------
ESQUEMA = {
    "type": "object",
    "properties": {
        "readable": {"type": "boolean"},
        "problem": {"type": "string"},
        "supplier": {"type": "string"},
        "supplierDoc": {"type": "string"},
        "number": {"type": "string"},
        "series": {"type": "string"},
        "issueDate": {"type": "string"},
        "noteValue": {"type": "number"},
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "description": {"type": "string"},
                    "productId": {"type": "string"},
                    "cleanName": {"type": "string"},
                    "qty": {"type": "number"},
                    "unit": {"type": "string"},
                    "unitPrice": {"type": "number"},
                    "total": {"type": "number"},
                    "packSize": {"type": "number"},
                    "stockUnit": {"type": "string"},
                    "content": {"type": "number"},
                    "contentUnit": {"type": "string", "enum": ["ml", "g", "un"]},
                    "category": {"type": "string"},
                },
                "required": ["description", "productId", "cleanName", "qty", "unit", "unitPrice", "total",
                             "packSize", "stockUnit", "content", "contentUnit", "category"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["readable", "problem", "supplier", "supplierDoc", "number", "series", "issueDate", "noteValue", "items"],
    "additionalProperties": False,
}

INSTRUCOES = """Você lê notas fiscais de compra de um bar no Brasil (DANFE de NF-e, cupom NFC-e de atacado, nota manuscrita).
Transcreva os dados da nota da imagem para o JSON pedido. Regras:
- Copie os itens na ordem da nota, um por linha de produto. Não invente itens nem valores: se algo estiver ilegível, use 0 ou "" e explique em "problem".
- qty, unit, unitPrice e total são exatamente como estão na nota (unit = UN, CX, FD, PCT, GF, LT, KG...).
- packSize: quantas unidades de estoque vêm em 1 unidade da nota. Ex.: "CERVEJA LATA 350ML CX C/12" vendida em CX -> 12. Item vendido por UN/GF -> 1. Na dúvida, 1.
- stockUnit: como o bar conta no estoque: "garrafa", "lata", "long neck", "unidade", "pacote", "kg", "litro".
- content/contentUnit: conteúdo de UMA unidade de estoque. 1 L = 1000 ml; 750ML = 750 ml; 1 kg = 1000 g; sem medida = 1 un.
- productId: o id do produto da lista do estoque que é o MESMO item (mesma bebida e mesmo tamanho). Se não houver, "".
- cleanName: nome curto e claro do produto, ex.: "Vodka Absolut 1L", "Cerveja Heineken Lata 350ml".
- category: Destilados, Cervejas, Vinhos, Refrigerantes, Águas, Energéticos, Sucos, Tabacaria, Alimentos, Descartáveis, Limpeza ou Outros.
- issueDate em AAAA-MM-DD. noteValue = valor total da nota. supplierDoc = CNPJ/CPF só com números.
- readable=false só se a imagem não for uma nota ou estiver ilegível."""


def _cliente():
    if not (os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN")):
        raise ErroLeitura("A leitura de foto da nota ainda não está ligada. Cadastre a variável ANTHROPIC_API_KEY "
                          "no Railway (Variables). Enquanto isso, use o XML da nota ou preencha à mão.")
    try:
        import anthropic
    except ImportError:
        raise ErroLeitura("O pacote 'anthropic' não está instalado no servidor (requirements.txt).")
    return anthropic, anthropic.Anthropic(timeout=180.0)


def ler_imagem(dados: bytes, media_type: str, produtos: List[Dict]) -> Dict:
    anthropic, cliente = _cliente()
    b64 = base64.standard_b64encode(dados).decode("ascii")
    if media_type == "application/pdf":
        bloco = {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": b64}}
    else:
        bloco = {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": b64}}
    catalogo = "\n".join(f"{p.get('id')} | {p.get('name')} | {p.get('unit', '')} | {p.get('content', 1)} {p.get('contentUnit', 'un')}"
                         for p in produtos if p.get("active") is not False)[:30000]
    try:
        resp = cliente.beta.messages.create(
            model=MODELO,
            max_tokens=16000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=INSTRUCOES,
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": ESQUEMA}},
            messages=[{"role": "user", "content": [
                bloco,
                {"type": "text", "text": "Produtos do estoque (id | nome | embalagem | conteúdo):\n"
                                         + (catalogo or "(nenhum produto cadastrado)")
                                         + "\n\nLeia a nota acima e devolva o JSON."},
            ]}],
        )
    except anthropic.AuthenticationError:
        raise ErroLeitura("A chave ANTHROPIC_API_KEY do servidor é inválida. Confira no Railway.")
    except anthropic.RateLimitError:
        raise ErroLeitura("Muitas leituras seguidas. Aguarde um minuto e tente de novo.")
    except anthropic.BadRequestError as exc:
        raise ErroLeitura(f"A IA não aceitou o arquivo ({getattr(exc, 'message', 'formato inválido')}). Tente uma foto JPG.")
    except anthropic.APIStatusError:
        raise ErroLeitura("O serviço de leitura está fora do ar agora. Tente de novo em alguns minutos.")
    except anthropic.APIConnectionError:
        raise ErroLeitura("Sem conexão com o serviço de leitura. Tente de novo.")
    if resp.stop_reason == "refusal":
        raise ErroLeitura("A IA não conseguiu ler esse arquivo. Tente outra foto ou preencha à mão.")
    if resp.stop_reason == "max_tokens":
        raise ErroLeitura("A nota é grande demais para ler de uma vez. Envie o XML ou fotos por partes.")
    texto = next((b.text for b in resp.content if b.type == "text"), "")
    try:
        d = json.loads(texto)
    except ValueError:
        raise ErroLeitura("Não consegui entender a leitura da nota. Tente uma foto mais nítida.")
    if not d.get("readable", True) and not d.get("items"):
        raise ErroLeitura(_txt(d.get("problem"), 200) or "Não consegui ler a nota. Tire a foto de frente, com boa luz.")
    itens = [_item(x.get("description"), x.get("qty"), x.get("unit"), x.get("unitPrice"), x.get("total"),
                   x.get("packSize") or 1, produtos, conteudo=x.get("content") or 1, unid_conteudo=x.get("contentUnit"),
                   unid_estoque=x.get("stockUnit"), categoria=x.get("category"), nome_limpo=x.get("cleanName"),
                   pid=x.get("productId"))
             for x in d.get("items") or [] if _num(x.get("qty")) > 0]
    data = _txt(d.get("issueDate"), 10)
    return {
        "source": "ia",
        "supplier": _txt(d.get("supplier"), 120), "supplierDoc": re.sub(r"\D", "", str(d.get("supplierDoc") or ""))[:14],
        "number": _txt(d.get("number"), 40), "series": _txt(d.get("series"), 10),
        "issueDate": data if re.fullmatch(r"\d{4}-\d{2}-\d{2}", data) else "",
        "noteValue": round(_num(d.get("noteValue")), 2), "items": itens,
        "warnings": [_txt(d.get("problem"), 300)] if _txt(d.get("problem")) else [],
    }


def ler(payload: Dict, produtos: List[Dict]) -> Dict:
    tipo = str(payload.get("kind") or "")
    if tipo == "xml":
        return ler_xml(payload.get("text") or "", produtos)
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
