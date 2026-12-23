# -*- coding: utf-8 -*-
"""
Regras de negócio do Imperador Lounge Bar (executadas no servidor).

Fluxo da mercadoria:
  1. RECEBIMENTO  - o conferente lança a nota (fornecedor, número, valor, itens) e a
                    quantidade realmente conferida de cada item.
  2. APROVAÇÃO    - gerente/financeiro aprova: entra no DEPÓSITO e atualiza o custo médio.
  3. ESTOQUE      - transferências do depósito para o BAR:
                      * "bar"  -> unidades fechadas para VENDA (ex.: garrafa vendida no combo)
                      * "uso"  -> unidade aberta para PRODUÇÃO (ex.: vodka da caipirinha, em ml)
  4. VENDA        - cada item do cardápio tem uma ficha técnica (composição). A venda baixa
                    o estoque do bar/uso, calcula o custo (CMV) e registra o vendedor.

Permissões: cada ação exige um nível mínimo no módulo (view < use < edit).
"""

import copy
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import auth
import chat_pedido
import musica
import time as _time

import re as _re_ids

LOCAIS = ("deposito", "bar", "uso")
ID_SEGURO = _re_ids.compile(r"[A-Za-z0-9_.-]{1,40}")
NOME_LOCAL = {"deposito": "Depósito", "bar": "Bar (venda)", "uso": "Bar (uso/produção)"}
MAX_MOVIMENTOS = 3000


class ErroNegocio(Exception):
    pass


def _novo_id_pedido(estado: Dict) -> str:
    """Número de pedido curto e único (evita sobrescrever um pedido antigo por coincidência)."""
    existentes = {o.get("id") for o in estado.get("orders", [])}
    for _ in range(50):
        oid = f"PED-{secrets.randbelow(900000) + 100000}"
        if oid not in existentes:
            return oid
    return f"PED-{datetime.now().strftime('%y%m%d%H%M%S')}{secrets.token_hex(2).upper()}"


def _agora() -> str:
    return datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def _id(prefixo: str) -> str:
    return f"{prefixo}-{datetime.now().strftime('%y%m%d')}-{secrets.token_hex(3).upper()}"


def _num(valor: Any, padrao: float = 0.0) -> float:
    try:
        return float(valor)
    except (TypeError, ValueError):
        return padrao


def _txt(valor: Any, limite: int = 200) -> str:
    return str(valor or "").strip()[:limite]


# ---------------------------------------------------------------------------
# Dados iniciais / migração
# ---------------------------------------------------------------------------
def _produto(pid, nome, categoria, unidade, conteudo, unid_conteudo, custo, dep, bar, uso, minimo):
    return {
        "id": pid, "name": nome, "category": categoria, "unit": unidade,
        "content": conteudo, "contentUnit": unid_conteudo, "avgCost": custo, "lastCost": custo,
        "minStock": minimo, "stock": {"deposito": dep, "bar": bar, "uso": uso}, "active": True,
    }


PRODUTOS_INICIAIS = [
    _produto("P-VODKA", "Vodka Absolut 1L", "Destilados", "garrafa", 1000, "ml", 100.0, 4, 0, 1000, 2),
    _produto("P-GIN", "Gin Tanqueray 750ml", "Destilados", "garrafa", 750, "ml", 95.0, 6, 2, 750, 2),
    _produto("P-HEINEKEN", "Heineken Long Neck 330ml", "Cervejas", "unidade", 1, "un", 5.2, 96, 24, 0, 48),
    _produto("P-REDBULL", "Red Bull 250ml", "Energéticos", "lata", 1, "un", 6.5, 48, 12, 0, 24),
    _produto("P-LIMAO", "Limão Taiti", "Hortifruti", "kg", 1000, "g", 6.0, 4, 0, 2000, 2),
    _produto("P-ACUCAR", "Açúcar refinado", "Mercearia", "kg", 1000, "g", 4.5, 4, 0, 1000, 2),
    _produto("P-ESSENCIA", "Essência Ziggy 50g", "Tabacaria", "pacote", 50, "g", 28.0, 10, 0, 100, 4),
    _produto("P-CARVAO", "Carvão de coco 1kg", "Tabacaria", "pacote", 1000, "g", 25.0, 10, 0, 3000, 3),
    _produto("P-PICANHA", "Picanha maturada", "Carnes", "kg", 1000, "g", 75.0, 8, 0, 2000, 3),
    _produto("P-BATATA", "Batata congelada 2kg", "Congelados", "pacote", 2000, "g", 32.0, 10, 0, 4000, 3),
]

FICHAS_INICIAIS = {
    "item-caipiroska-imperial": [("P-VODKA", 60, "uso"), ("P-LIMAO", 120, "uso"), ("P-ACUCAR", 30, "uso")],
    "item-combo-absolut": [("P-VODKA", 1, "bar"), ("P-REDBULL", 5, "bar")],
    "item-combo-tanqueray": [("P-GIN", 1, "bar"), ("P-REDBULL", 5, "bar")],
    "item-drink-imperador-gold": [("P-GIN", 60, "uso")],
    "item-heineken-avulsa": [("P-HEINEKEN", 1, "bar")],
    "item-balde-heineken-6": [("P-HEINEKEN", 6, "bar")],
    "item-redbull-lata": [("P-REDBULL", 1, "bar")],
    "item-sessao-simples": [("P-ESSENCIA", 15, "uso"), ("P-CARVAO", 150, "uso")],
    "item-troca-rosh-avulso": [("P-ESSENCIA", 15, "uso"), ("P-CARVAO", 100, "uso")],
    "item-rosh-imperial-double": [("P-ESSENCIA", 30, "uso"), ("P-CARVAO", 250, "uso")],
    "item-carvao-extra": [("P-CARVAO", 100, "uso")],
    "item-tabua-imperador-chapa": [("P-PICANHA", 500, "uso"), ("P-BATATA", 400, "uso")],
    "item-batata-suprema": [("P-BATATA", 400, "uso")],
}


def garantir_erp(estado: Dict) -> bool:
    """Cria a estrutura do ERP quando ainda não existe. Retorna True se alterou o estado."""
    alterou = False
    if not isinstance(estado.get("erp"), dict):
        estado["erp"] = {
            "products": copy.deepcopy(PRODUTOS_INICIAIS),
            "receipts": [],
            "movements": [],
        }
        for item in estado.get("menuItems", []) or []:
            ficha = FICHAS_INICIAIS.get(item.get("id"))
            if ficha:
                item["composition"] = [{"productId": p, "qty": q, "from": f} for p, q, f in ficha]
            item.setdefault("targetMarkup", 100)
        alterou = True
    erp = estado["erp"]
    for chave in ("products", "receipts", "movements", "purchaseOrders", "inventories"):
        if not isinstance(erp.get(chave), list):
            erp[chave] = []
            alterou = True
    if not isinstance(erp.get("suppliers"), dict):
        erp["suppliers"] = {}
        alterou = True
    if not isinstance(estado.get("tv"), dict):
        estado["tv"] = {"promos": [], "hideValues": False, "showRestock": True, "call": None}
        alterou = True
    if not isinstance(estado.get("chats"), list):
        estado["chats"] = []
        alterou = True
    if not isinstance(estado.get("iam"), dict) or not isinstance(estado["iam"].get("devices"), list):
        estado["iam"] = {"devices": []}
        alterou = True
    cfg = estado.setdefault("settings", {})
    if not isinstance(cfg.get("commission"), dict):
        cfg["commission"] = {"mode": "individual", "percent": 5}
        alterou = True
    for chave in ("orders", "waiterCalls", "fixedExpenses", "employees"):
        if not isinstance(estado.get(chave), list):
            estado[chave] = []
            alterou = True
    # Pedidos antigos sem data ISO (necessária para relatórios por dia/mês)
    for o in estado["orders"]:
        if not o.get("ts"):
            criado = str(o.get("createdAt") or "")
            try:
                o["ts"] = datetime.strptime(criado[:16], "%Y-%m-%d %H:%M").strftime("%Y-%m-%dT%H:%M:%S")
            except ValueError:
                o["ts"] = _agora()
            alterou = True
    if _migrar_instagram(estado):
        alterou = True
    if _migrar_fotos_cardapio(estado):
        alterou = True
    if _migrar_contato(estado):
        alterou = True
    if _migrar_precos_zerados(estado):
        alterou = True
    if _migrar_categorias_visiveis(estado):
        alterou = True
    if _migrar_royal_salute(estado):
        alterou = True
    if _migrar_royal_estoque(estado):
        alterou = True
    if _itens_sem_categoria(estado):
        alterou = True
    if _migrar_cardapio_dez26(estado):
        alterou = True
    if isinstance(estado.get("tv"), dict) and not (estado["tv"].get("salonKey") and estado["tv"].get("salonShort")):
        musica.chave_tv(estado)
        alterou = True
    return alterou


# Preços da tabela oficial: usados só se um desses itens ficar com R$ 0,00
PRECOS_TABELA = {
    "imp-combo-beefeater": 210.0, "imp-combo-jack": 250.0, "imp-combo-absolut": 210.0, "imp-combo-tanqueray": 220.0,
    "imp-dose-beefeater": 45.0, "imp-dose-jack": 50.0, "imp-dose-absolut": 45.0, "imp-dose-tanqueray": 45.0,
    "imp-cerveja-lata": 6.0, "imp-corona": 12.0, "imp-heineken": 12.0, "imp-balde-cerveja": 55.0,
    "imp-rosh": 20.0, "imp-agua": 5.0, "imp-redbull": 15.0, "imp-monster": 15.0,
}


# ---------------------------------------------------------------------------
# Bebidas: cada uma pode ter até TRÊS itens no cardápio: dose, garrafa (só ela) e combo (com acompanhamentos)
# ---------------------------------------------------------------------------
COMBO_ACOMPANHA = "Garrafa + 5 Red Bull + 5 gelos de coco (saquinho) + 1 saco de gelo (opcional)"
BEBIDA_TIPOS = {"combo": ("combos", "Combo", "Combos", "🍾"), "garrafa": ("garrafas", "Garrafa", "Garrafas", "🍾"),
                "dose": ("doses", "Dose", "Doses", "🍹")}
ORDEM_BEBIDA = {"combo": 1, "garrafa": 1.5, "dose": 2}
_PREFIXO_BEBIDA = _re_ids.compile(r"^\s*(combo|dose|garrafa)\s+(de\s+|do\s+|da\s+)?", _re_ids.I)

# Cardápio de 19/12/2026: (bebida, preço do combo, preço da dose, final do id antigo, o que é)
CARDAPIO_DEZ26 = [
    ("Jack Daniel's Tradicional", 250, 50, "jack", "whiskey"), ("Jack Daniel's Maçã", 270, 55, "", "whiskey"),
    ("Tanqueray Tradicional", 220, 45, "tanqueray", "gin"), ("Tanqueray Bossa Nova", 300, 55, "", "gin"),
    ("Gordon's", 190, 40, "", "gin"), ("Beefeater Tradicional", 210, 45, "beefeater", "gin"),
    ("Beefeater Pink", 220, 50, "", "gin"), ("Absolut Tradicional", 210, 45, "absolut", "vodka"),
    ("Absolut Raspberry", 210, 0, "", "vodka"), ("Whiskey Black", 285, 60, "", "whiskey"), ("Askov", 100, 0, "", "vodka"),
]
OUTROS_DEZ26 = [("imp-redbull", "", 15), ("imp-monster", "", 15), ("imp-refri", "Refrigerante Lata", 7),
                ("imp-gatorade", "Gatorade", 12), ("imp-salgadinho", "Salgadinho", 5)]


def _chave_bebida(nome: Any) -> str:
    """"Combo de Askov" e "Dose Askov" -> "askov"."""
    import unicodedata
    s = "".join(c for c in unicodedata.normalize("NFD", str(nome or "").lower()) if unicodedata.category(c) != "Mn")
    s = _PREFIXO_BEBIDA.sub("", s).replace("'", "").replace("’", "")
    return _re_ids.sub(r"[^a-z0-9]+", " ", s).strip()


def _item_bebida(estado: Dict, nome: str, tipo: str) -> Optional[Dict]:
    prefixo, chave = BEBIDA_TIPOS[tipo][1], _chave_bebida(nome)
    return next((i for i in estado.get("menuItems", []) or [] if _chave_bebida(i.get("name")) == chave
                 and _re_ids.match(r"\s*" + prefixo + r"\b", str(i.get("name") or ""), _re_ids.I)), None)


def _gravar_bebida(estado: Dict, nome: str, tipo: str, preco: float, o_que_e: str = "", iid: str = "") -> Dict:
    """Cria ou atualiza a dose, a garrafa ou o combo de uma bebida, já ligada no cardápio."""
    cat, prefixo, cat_nome, icone = BEBIDA_TIPOS[tipo]
    cats = estado.setdefault("categories", [])
    if not any(c.get("id") == cat for c in cats):
        cats.append({"id": cat, "name": cat_nome, "icon": icone, "order": ORDEM_BEBIDA[tipo], "station": "bar",
                     "description": "Só a garrafa, sem acompanhamentos." if tipo == "garrafa" else ""})
    itens = estado.setdefault("menuItems", [])
    item = next((i for i in itens if iid and i.get("id") == iid), None) or _item_bebida(estado, nome, tipo)
    if not item:
        de = f"{o_que_e} " if o_que_e and not nome.lower().startswith(o_que_e) else ""
        item = {"id": iid or _id("ITEM").lower(), "image": "", "badge": "Combo" if tipo == "combo" else "", "targetMarkup": 100,
                "categoryId": cat, "description": {"combo": COMBO_ACOMPANHA, "garrafa": f"Garrafa de {de}{nome}, sem acompanhamentos."}.get(tipo, f"Dose de {de}{nome}.")}
        if tipo == "garrafa":       # a foto da dose já é a da garrafa sozinha
            item["image"] = (_item_bebida(estado, nome, "dose") or {}).get("image") or ""
        itens.append(item)
    item.update({"name": f"{prefixo} {nome}", "price": round(float(preco), 2), "available": True})
    if _num(item.get("oldPrice")) <= item["price"]:
        item.pop("oldPrice", None)
    _mostrar_categoria(estado, item.get("categoryId"))
    return item


def _migrar_cardapio_dez26(estado: Dict) -> bool:
    """Uma vez: aplica os preços do cardápio de 19/12/2026 e tira o "Double Rosh" do site.
    A marca fica em "erp", que só o servidor grava; depois disso vale o que for mudado no painel."""
    feitas = estado["erp"].setdefault("migracoes", [])
    if "cardapio-dez26" in feitas:
        return False
    feitas.append("cardapio-dez26")
    itens = estado.setdefault("menuItems", [])
    if not any(str(i.get("id") or "").startswith("imp-") for i in itens):
        return True     # banco sem a tabela do Imperador (instalação nova): não mexe
    novos = []
    for nome, combo, dose, antigo, o_que_e in CARDAPIO_DEZ26:
        for tipo, preco in (("combo", combo), ("dose", dose)):
            if preco:
                novos.append(_gravar_bebida(estado, nome, tipo, preco, o_que_e, f"imp-{tipo}-{antigo}" if antigo else ""))
                if nome == "Askov":
                    novos[-1]["description"] = "Garrafa de vodka Askov + acompanhamentos do combo."
    for iid, nome, preco in OUTROS_DEZ26:
        item = next((i for i in itens if i.get("id") == iid or (nome and _chave_bebida(i.get("name")) == _chave_bebida(nome))), None)
        if not item and nome:
            item = {"id": iid, "name": nome, "description": "", "image": "", "badge": "", "categoryId": "bebidas",
                    "targetMarkup": 100}
            itens.append(item)
        if item:
            item.update({"price": float(preco), "available": True})
            _mostrar_categoria(estado, item.get("categoryId"))
    for c in estado.get("categories", []) or []:
        if c.get("id") == "bebidas" and c.get("name") == "Água & Energéticos":
            c.update({"name": "Sem Álcool & Salgadinho", "description": "Água, refrigerante, Gatorade, energéticos e salgadinho."})
    ids = {i["id"] for i in novos}      # mesma ordem do cardápio impresso
    estado["menuItems"] = novos + [i for i in itens if i.get("id") not in ids and i.get("id") != "item-rosh-imperial-double"]
    _tirar_da_home(estado, {"item-rosh-imperial-double"})
    s = estado.setdefault("settings", {})
    s["bannerAnnouncement"] = _re_ids.sub(r"Double Rosh\s*(&|e)\s*", "", str(s.get("bannerAnnouncement") or ""), flags=_re_ids.I)
    estado["socialPosts"] = [x for x in estado.get("socialPosts") or [] if x.get("linkedItemId") != "item-rosh-imperial-double"]
    return True


def _migrar_royal_salute(estado: Dict) -> bool:
    """Uma vez: põe a garrafa de Royal Salute 21 anos no cardápio. Depois vale o que for mudado no painel."""
    feitas = estado["erp"].setdefault("migracoes", [])
    if "royal-salute" in feitas:
        return False
    feitas.append("royal-salute")
    itens = estado.setdefault("menuItems", [])
    if not any(str(i.get("id") or "").startswith("imp-") for i in itens):
        return True
    item = next((i for i in itens if "royal salute" in str(i.get("name") or "").lower()), None)
    if not item:
        item = {"id": "imp-garrafa-royal-salute", "name": "Garrafa Royal Salute 21 Anos", "badge": "Especial", "categoryId": "combos",
                "description": "Whisky Chivas Royal Salute 21 anos, garrafa de 700 ml.", "targetMarkup": 100,
                "image": f"/cardapio/imp-garrafa-royal-salute.jpg?v={FOTOS_CARDAPIO_VERSAO}"}
        itens.append(item)
    item.update({"price": 1200.0, "available": True})
    _mostrar_categoria(estado, item.get("categoryId"))
    return True


def _migrar_royal_estoque(estado: Dict) -> bool:
    """Uma vez: cria "Garrafas" com o vinho (R$ 55) e o Royal Salute, que entra no estoque zerado e desligado no cardápio.
    Também troca a foto do balde de Heineken, que era um link de outro site que saiu do ar."""
    feitas = estado["erp"].setdefault("migracoes", [])
    if "royal-estoque" in feitas:
        return False
    feitas.append("royal-estoque")
    for i in estado.get("menuItems") or []:
        if "photo-1608270196042-a8690097e270" in str(i.get("image") or "") and "heineken" in str(i.get("name") or "").lower():
            i["image"] = f"/cardapio/imp-heineken.jpg?v={FOTOS_CARDAPIO_VERSAO}"
    if not any(str(i.get("id") or "").startswith("imp-") for i in estado.get("menuItems") or []):
        return True     # banco sem a tabela do Imperador (instalação nova): não mexe
    cats = estado.setdefault("categories", [])
    if not any(c.get("id") == "garrafas" for c in cats):
        cats.append({"id": "garrafas", "name": "Garrafas", "icon": "🍾", "order": ORDEM_BEBIDA["garrafa"], "station": "bar",
                     "description": "Só a garrafa, sem acompanhamentos."})
    vinho = next((i for i in estado["menuItems"] if _chave_bebida(i.get("name")) in ("vinho", "vinhos")), None)
    if not vinho:
        vinho = {"id": "imp-garrafa-vinho", "image": "", "targetMarkup": 100}
        estado["menuItems"].append(vinho)
    vinho.update({"name": "Garrafa de Vinho", "price": 55.0, "available": True, "categoryId": "garrafas", "badge": "",
                  "description": "Garrafa de vinho, sem acompanhamentos."})
    item = next((i for i in estado["menuItems"] if i.get("id") == "imp-garrafa-royal-salute"), None)
    if not item:
        return True
    prods = estado["erp"]["products"]
    prod = next((x for x in prods if "royal salute" in str(x.get("name") or "").lower()), None)
    if not prod:
        prod = _produto("P-ROYAL-SALUTE", "Royal Salute 21 Anos 700ml", "Destilados", "garrafa", 700, "ml", 0, 0, 0, 0, 0)
        prods.append(prod)
    if not item.get("composition"):
        item["composition"] = [{"productId": prod["id"], "qty": 1, "from": "bar"}]
    item["categoryId"] = "garrafas"
    item["available"] = False
    return True


def _itens_sem_categoria(estado: Dict) -> bool:
    """Item cuja categoria foi apagada vai para "Outros": assim nenhum item ligado some do site."""
    cats = estado.get("categories") or []
    ids = {c.get("id") for c in cats if isinstance(c, dict)}
    soltos = [i for i in estado.get("menuItems") or [] if isinstance(i, dict) and i.get("categoryId") not in ids]
    if not cats or not soltos:
        return False
    if "outros" not in ids:
        cats.append({"id": "outros", "name": "Outros", "icon": "🍽️", "order": 900, "description": ""})
    for i in soltos:
        i["categoryId"] = "outros"
    return True


def acao_bebida_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    """Painel: nome da bebida + preço da dose, da garrafa e/ou do combo. Cria (ou atualiza) os itens de uma vez."""
    nome = _PREFIXO_BEBIDA.sub("", _txt(p.get("name"), 90)).strip()
    if len(nome) < 2:
        raise ErroNegocio("Informe o nome da bebida.")
    precos = {t: round(_num(str(p.get(t) or "").replace(",", ".")), 2) for t in ("dose", "garrafa", "combo")}
    if not any(v > 0 for v in precos.values()):
        raise ErroNegocio("Informe pelo menos um preço: dose, garrafa ou combo.")
    feitos = []
    for tipo, preco in precos.items():
        if preco > 0:
            _gravar_bebida(estado, nome, tipo, preco)
            feitos.append(f"{tipo} R$ {preco:.2f}".replace(".", ","))
    return f"{nome} no cardápio: {' e '.join(feitos)}."


def acao_bebida_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    """Tira a dose, a garrafa e o combo de uma bebida de uma vez."""
    ids = {i["id"] for i in (_item_bebida(estado, p.get("name"), t) for t in BEBIDA_TIPOS) if i}
    if not ids:
        raise ErroNegocio("Bebida não encontrada.")
    estado["menuItems"] = [i for i in estado["menuItems"] if i.get("id") not in ids]
    _tirar_da_home(estado, ids)
    return f"{_txt(p.get('name'), 90)} saiu do cardápio ({len(ids)} item(ns))."


def _migrar_categorias_visiveis(estado: Dict) -> bool:
    """Uma vez: categoria escondida do site que tem itens ligados volta a aparecer
    (antes, ligar o item no Cardápio do dia não bastava e o cliente não via)."""
    s = estado.setdefault("settings", {})
    if s.get("catVisiveisV1"):
        return False
    s["catVisiveisV1"] = True
    ativos = {i.get("categoryId") for i in estado.get("menuItems", []) or [] if i.get("available") is not False}
    for c in estado.get("categories", []) or []:
        if c.get("hiddenOnSite") and c.get("id") in ativos:
            c["hiddenOnSite"] = False
    return True


def _migrar_precos_zerados(estado: Dict) -> bool:
    alterou = False
    for item in estado.get("menuItems", []) or []:
        base = PRECOS_TABELA.get(str(item.get("id") or ""))
        if base and _num(item.get("price")) <= 0:
            item["price"] = base
            alterou = True
    return alterou

ENDERECO_OFICIAL = "Estr. Bonsucesso Itaquaquecetuba - Rio Abaixo, Guarulhos - SP, 08579-000"
WHATSAPP_OFICIAL = "5511971332274"


def _migrar_contato(estado: Dict) -> bool:
    """Troca o endereço e o WhatsApp de exemplo pelos dados reais do bar.
    Só mexe nos valores de exemplo: o que for alterado pelo painel é mantido."""
    s = estado.setdefault("settings", {})
    alterou = False
    if not s.get("address") or "Av. Imperial" in str(s.get("address")):
        s["address"] = ENDERECO_OFICIAL
        alterou = True
    if not s.get("whatsapp") or _re_ids.sub(r"\D", "", str(s.get("whatsapp"))) == "5511999990003":
        s["whatsapp"] = WHATSAPP_OFICIAL
        alterou = True
    for post in estado.get("socialPosts", []) or []:
        cap = str(post.get("caption") or "")
        if "Av. Imperial" in cap:
            post["caption"] = _re_ids.sub(r"Av\. Imperial, 300 - Centro[^\n]*", ENDERECO_OFICIAL, cap)
            alterou = True
    return alterou

FOTOS_CARDAPIO_VERSAO = 4
# Fotos de combo enviadas pelo painel em dez/2026: já existem padronizadas em public/cardapio
# (mesmo fundo e tamanho das outras). Só troca se o item ainda estiver com esta foto.
FOTOS_ENVIADAS_PADRONIZADAS = {
    "/uploads/20261219-224251-da53700b.jpg", "/uploads/20261219-224024-061f3325.jpg",
    "/uploads/20261219-225535-bb20bb7e.jpg", "/uploads/20261219-224541-5528e6f7.jpg",
    "/uploads/20261207-085548-840a1caf.jpg",
}


def _slug_foto(nome: Any) -> str:
    """"Dose Jack Daniel's Maçã" -> "dose-jack-daniels-maca" (nome do arquivo em public/cardapio)."""
    import unicodedata
    s = "".join(c for c in unicodedata.normalize("NFD", str(nome or "").lower()) if unicodedata.category(c) != "Mn")
    s = s.replace("'", "").replace("’", "")
    return _re_ids.sub(r"[^a-z0-9]+", "-", s).strip("-")[:80]


def _migrar_fotos_cardapio(estado: Dict) -> bool:
    """Cada item do cardápio usa a sua foto padronizada de public/cardapio: pelo id (imp-*) ou pelo nome.
    Troca só foto vazia, de banco de imagens, de versão antiga do public/cardapio ou as fotos de combo
    listadas acima. Foto nova enviada pelo painel (/uploads/) é mantida."""
    pasta = Path(__file__).resolve().parent / "public" / "cardapio"
    alterou = False
    for item in estado.get("menuItems", []) or []:
        iid = str(item.get("id") or "")
        img = str(item.get("image") or "")
        alvo = iid if iid.startswith("imp-") and (pasta / f"{iid}.jpg").exists() else _slug_foto(item.get("name"))
        if not alvo or not (pasta / f"{alvo}.jpg").exists():
            continue
        url = f"/cardapio/{alvo}.jpg?v={FOTOS_CARDAPIO_VERSAO}"
        if not img or img.startswith("https://images.unsplash.com/") or (img.startswith("/cardapio/") and img != url) \
                or img.split("?")[0] in FOTOS_ENVIADAS_PADRONIZADAS:
            item["image"] = url
            alterou = True
    return alterou


INSTAGRAM_OFICIAL = "@imperador_loungebar__"
INSTAGRAM_OFICIAL_URL = "https://www.instagram.com/imperador_loungebar__/"


def _migrar_instagram(estado: Dict) -> bool:
    """Troca o Instagram antigo (@imperadorloungebar) pelo oficial do bar.
    Só mexe no valor antigo: se alguém configurar outro perfil pelo painel, ele é mantido."""
    antigo = _re_ids.compile(r"^@?imperadorloungebar$|instagram\.com/imperadorloungebar(/|\?|$)", _re_ids.I)
    alterou = False
    s = estado.setdefault("settings", {})
    if antigo.search(str(s.get("instagram") or "")):
        s["instagram"] = INSTAGRAM_OFICIAL
        alterou = True
    cfg = s.get("instagramConfig")
    if isinstance(cfg, dict) and antigo.search(str(cfg.get("profileUrl") or "")):
        cfg["profileUrl"] = INSTAGRAM_OFICIAL_URL
        alterou = True
    links = (estado.get("home") or {}).get("links")
    if isinstance(links, dict) and antigo.search(str(links.get("instagram") or "")):
        links["instagram"] = INSTAGRAM_OFICIAL_URL
        alterou = True
    return alterou


# ---------------------------------------------------------------------------
# Utilidades de estoque e custo
# ---------------------------------------------------------------------------
def _produtos(estado: Dict) -> Dict[str, Dict]:
    return {p["id"]: p for p in estado["erp"]["products"]}


def _produto_req(estado: Dict, pid: str) -> Dict:
    prod = _produtos(estado).get(pid)
    if not prod:
        raise ErroNegocio("Produto de estoque não encontrado.")
    return prod


def total_unidades(prod: Dict) -> float:
    st = prod.get("stock", {})
    conteudo = _num(prod.get("content"), 1) or 1
    return _num(st.get("deposito")) + _num(st.get("bar")) + _num(st.get("uso")) / conteudo


def custo_componente(prod: Dict, qtd: float, origem: str) -> float:
    custo_unit = _num(prod.get("avgCost"))
    if origem == "uso":
        return custo_unit / (_num(prod.get("content"), 1) or 1) * qtd
    return custo_unit * qtd


def custo_item_venda(estado: Dict, item: Dict) -> float:
    composicao = item.get("composition") or []
    if not composicao:
        return _num(item.get("costPrice"))
    produtos = _produtos(estado)
    total = 0.0
    for c in composicao:
        prod = produtos.get(c.get("productId"))
        if prod:
            total += custo_componente(prod, _num(c.get("qty")), c.get("from", "bar"))
    return round(total + _num(item.get("extraCost")), 4)


def _mov(estado: Dict, tipo: str, prod: Dict, qtd: float, unidade: str, origem: str, destino: str,
         user: Optional[Dict], nota: str = "", ref: str = "", custo: float = 0.0) -> None:
    movs = estado["erp"]["movements"]
    movs.insert(0, {
        "id": _id("MOV"), "at": _agora(), "type": tipo,
        "productId": prod["id"], "productName": prod["name"],
        "qty": round(qtd, 3), "unit": unidade, "from": origem, "to": destino,
        "ref": ref, "note": nota, "cost": round(custo, 2),
        "userId": (user or {}).get("id", ""), "userName": (user or {}).get("name", "Autoatendimento"),
    })
    del movs[MAX_MOVIMENTOS:]


def _baixar_estoque_venda(estado: Dict, item: Dict, qtd: int, user: Optional[Dict], ref: str) -> Tuple[float, List[Dict]]:
    """Baixa o estoque conforme a ficha técnica. Retorna (custo total, uso para estorno)."""
    composicao = item.get("composition") or []
    if not composicao:
        return _num(item.get("costPrice")) * qtd, []
    produtos = _produtos(estado)
    custo = 0.0
    usos = []
    for c in composicao:
        prod = produtos.get(c.get("productId"))
        if not prod:
            continue
        origem = c.get("from", "bar") if c.get("from") in ("bar", "uso") else "bar"
        quantidade = _num(c.get("qty")) * qtd
        estoque = prod.setdefault("stock", {"deposito": 0, "bar": 0, "uso": 0})
        estoque[origem] = round(_num(estoque.get(origem)) - quantidade, 4)
        valor = custo_componente(prod, quantidade, origem)
        custo += valor
        unidade = prod.get("contentUnit", "un") if origem == "uso" else prod.get("unit", "un")
        _mov(estado, "venda", prod, quantidade, unidade, origem, "cliente", user, item.get("name", ""), ref, valor)
        usos.append({"productId": prod["id"], "from": origem, "qty": quantidade})
    return custo + _num(item.get("extraCost")) * qtd, usos


def _estornar_estoque(estado: Dict, usos: List[Dict], user: Dict, ref: str) -> None:
    produtos = _produtos(estado)
    for u in usos or []:
        prod = produtos.get(u.get("productId"))
        if not prod:
            continue
        estoque = prod.setdefault("stock", {"deposito": 0, "bar": 0, "uso": 0})
        estoque[u["from"]] = round(_num(estoque.get(u["from"])) + _num(u.get("qty")), 4)
        unidade = prod.get("contentUnit", "un") if u["from"] == "uso" else prod.get("unit", "un")
        _mov(estado, "estorno", prod, _num(u.get("qty")), unidade, "cliente", u["from"], user, "Cancelamento", ref)


# ---------------------------------------------------------------------------
# Recebimento e aprovação
# ---------------------------------------------------------------------------
def _limpar_itens_nota(estado: Dict, itens_in: List[Dict]) -> List[Dict]:
    produtos = _produtos(estado)
    itens = []
    for it in (itens_in or [])[:200]:
        pid = _txt(it.get("productId"), 40)
        nome = _txt(it.get("name"), 120)
        if pid and pid in produtos:
            nome = produtos[pid]["name"]
        elif not nome:
            continue
        else:
            pid = ""
        qtd_nota = max(0.0, _num(it.get("noteQty")))
        qtd_rec = max(0.0, _num(it.get("receivedQty"), qtd_nota))
        custo = max(0.0, _num(it.get("unitCost")))
        itens.append({
            "productId": pid, "name": nome,
            "newProduct": None if pid else {
                "category": _txt((it.get("newProduct") or {}).get("category"), 40) or "Outros",
                "unit": _txt((it.get("newProduct") or {}).get("unit"), 20) or "unidade",
                "content": max(1.0, _num((it.get("newProduct") or {}).get("content"), 1)),
                "contentUnit": _txt((it.get("newProduct") or {}).get("contentUnit"), 10) or "un",
            },
            "noteQty": qtd_nota, "receivedQty": qtd_rec, "unitCost": custo,
            "total": round(qtd_nota * custo, 2),
            "divergent": abs(qtd_nota - qtd_rec) > 1e-9,
            "lot": _txt(it.get("lot"), 40), "expiry": _txt(it.get("expiry"), 10),
            "noteText": _txt(it.get("noteText"), 200),
        })
    if not itens:
        raise ErroNegocio("Adicione pelo menos um item à nota.")
    return itens


def acao_nota_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    notas = estado["erp"]["receipts"]
    nid = _txt(p.get("id"), 40)
    nota = next((n for n in notas if n["id"] == nid), None) if nid else None
    if nota:
        if nota["status"] != "pendente":
            raise ErroNegocio("Esta nota já foi analisada e não pode mais ser alterada.")
        if nota.get("createdBy") != user["id"] and not auth.pode(user, "recebimento", "edit"):
            raise ErroNegocio("Você só pode alterar as notas que lançou.")
    itens = _limpar_itens_nota(estado, p.get("items"))
    valor_nota = round(max(0.0, _num(p.get("noteValue"))), 2)
    soma = round(sum(i["total"] for i in itens), 2)
    dados = {
        "number": _txt(p.get("number"), 40), "series": _txt(p.get("series"), 10),
        "supplier": _txt(p.get("supplier"), 120), "supplierDoc": _txt(p.get("supplierDoc"), 30),
        "issueDate": _txt(p.get("issueDate"), 10), "receivedDate": _txt(p.get("receivedDate"), 10) or _agora()[:10],
        "noteValue": valor_nota, "itemsTotal": soma, "valueDivergence": round(valor_nota - soma, 2),
        "hasQtyDivergence": any(i["divergent"] for i in itens),
        "items": itens, "notes": _txt(p.get("notes"), 500),
        "purchaseOrderId": _txt(p.get("purchaseOrderId"), 40),
        "attachment": _txt(p.get("attachment"), 120) if _re_ids.fullmatch(r"/uploads/[A-Za-z0-9_.-]{1,80}", _txt(p.get("attachment"), 120)) else "",
        "readBy": _txt(p.get("readBy"), 10),
    }
    if not dados["supplier"] or not dados["number"]:
        raise ErroNegocio("Informe o fornecedor e o número da nota.")
    if nota:
        nota.update(dados)
        nota["updatedAt"] = _agora()
        return "Nota atualizada."
    nota = {"id": _id("NF"), "status": "pendente", "createdAt": _agora(),
            "createdBy": user["id"], "createdByName": user["name"], **dados}
    notas.insert(0, nota)
    return "Nota lançada e enviada para aprovação."


def acao_nota_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    notas = estado["erp"]["receipts"]
    nota = next((n for n in notas if n["id"] == p.get("id")), None)
    if not nota:
        raise ErroNegocio("Nota não encontrada.")
    if nota["status"] != "pendente":
        raise ErroNegocio("Somente notas pendentes podem ser excluídas.")
    if nota.get("createdBy") != user["id"] and not auth.pode(user, "recebimento", "edit"):
        raise ErroNegocio("Você só pode excluir as notas que lançou.")
    estado["erp"]["receipts"] = [n for n in notas if n is not nota]
    return "Nota excluída."


def acao_nota_analisar(estado: Dict, p: Dict, user: Dict) -> str:
    nota = next((n for n in estado["erp"]["receipts"] if n["id"] == p.get("id")), None)
    if not nota:
        raise ErroNegocio("Nota não encontrada.")
    if nota["status"] != "pendente":
        raise ErroNegocio("Esta nota já foi analisada.")
    decisao = p.get("decision")
    observacao = _txt(p.get("note"), 300)
    if decisao == "rejeitar":
        if not observacao:
            raise ErroNegocio("Informe o motivo da rejeição.")
        nota.update({"status": "rejeitada", "reviewedBy": user["id"], "reviewedByName": user["name"],
                     "reviewedAt": _agora(), "reviewNote": observacao})
        return "Nota rejeitada."
    if decisao != "aprovar":
        raise ErroNegocio("Decisão inválida.")

    produtos = _produtos(estado)
    for it in nota["items"]:
        prod = produtos.get(it.get("productId"))
        if not prod:
            novo = it.get("newProduct") or {}
            prod = {
                "id": _id("P"), "name": it["name"], "category": novo.get("category", "Outros"),
                "unit": novo.get("unit", "unidade"), "content": _num(novo.get("content"), 1),
                "contentUnit": novo.get("contentUnit", "un"), "avgCost": 0.0, "lastCost": 0.0,
                "minStock": 0, "stock": {"deposito": 0, "bar": 0, "uso": 0}, "active": True,
            }
            estado["erp"]["products"].append(prod)
            produtos[prod["id"]] = prod
            it["productId"] = prod["id"]
        qtd = _num(it.get("receivedQty"))
        if qtd <= 0:
            continue
        atual = max(0.0, total_unidades(prod))
        custo = _num(it.get("unitCost"))
        prod["avgCost"] = round((atual * _num(prod.get("avgCost")) + qtd * custo) / (atual + qtd), 4) if (atual + qtd) else custo
        prod["lastCost"] = custo
        prod["stock"]["deposito"] = round(_num(prod["stock"].get("deposito")) + qtd, 4)
        _mov(estado, "entrada", prod, qtd, prod.get("unit", "un"), "fornecedor", "deposito", user,
             f"NF {nota.get('number')} - {nota.get('supplier')}", nota["id"], qtd * custo)
    nota.update({"status": "aprovada", "reviewedBy": user["id"], "reviewedByName": user["name"],
                 "reviewedAt": _agora(), "reviewNote": observacao})
    pc = next((x for x in estado["erp"].get("purchaseOrders", []) if x.get("id") == nota.get("purchaseOrderId")), None)
    if pc and pc.get("status") in ("rascunho", "enviado"):
        pc.update({"status": "recebido", "receivedAt": _agora(), "receiptId": nota["id"]})
    return "Nota aprovada: itens lançados no depósito."


# ---------------------------------------------------------------------------
# Estoque
# ---------------------------------------------------------------------------
def acao_produto_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    nome = _txt(p.get("name"), 120)
    if not nome:
        raise ErroNegocio("Informe o nome do produto.")
    dados = {
        "name": nome, "category": _txt(p.get("category"), 40) or "Outros",
        "unit": _txt(p.get("unit"), 20) or "unidade",
        "content": max(1.0, _num(p.get("content"), 1)), "contentUnit": _txt(p.get("contentUnit"), 10) or "un",
        "minStock": max(0.0, _num(p.get("minStock"))), "active": bool(p.get("active", True)),
        "supplier": _txt(p.get("supplier"), 120),
    }
    pid = _txt(p.get("id"), 40)
    if pid:
        prod = _produto_req(estado, pid)
        prod.update(dados)
        if p.get("avgCost") not in (None, ""):
            prod["avgCost"] = max(0.0, _num(p.get("avgCost")))
        return "Produto atualizado."
    prod = {"id": _id("P"), **dados, "avgCost": max(0.0, _num(p.get("avgCost"))), "lastCost": max(0.0, _num(p.get("avgCost"))),
            "stock": {"deposito": 0, "bar": 0, "uso": 0}}
    estado["erp"]["products"].append(prod)
    return "Produto cadastrado. Para dar entrada, lance uma nota no Recebimento ou faça um ajuste."


def acao_estoque_seguranca(estado: Dict, p: Dict, user: Dict) -> str:
    """Estoque de segurança: mínimo de cada produto (e quantos dias de consumo ele deve cobrir)."""
    if "safetyDays" in p:
        estado["erp"]["safetyDays"] = max(1, min(60, int(_num(p.get("safetyDays"), 3))))
    produtos = _produtos(estado)
    n = 0
    for it in (p.get("items") or [])[:500]:
        prod = produtos.get(_txt((it or {}).get("id"), 40))
        if prod is None:
            continue
        prod["minStock"] = round(max(0.0, _num(it.get("minStock"))), 2)
        n += 1
    if n == 1:
        return "Estoque de segurança atualizado."
    return f"Estoque de segurança atualizado em {n} produto(s)." if n else "Dias de segurança salvos."


def acao_produto_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    prod = _produto_req(estado, p.get("id"))
    if total_unidades(prod) > 0:
        raise ErroNegocio("Zere o estoque antes de excluir (ou desative o produto).")
    estado["erp"]["products"] = [x for x in estado["erp"]["products"] if x is not prod]
    for item in estado.get("menuItems", []) or []:
        item["composition"] = [c for c in (item.get("composition") or []) if c.get("productId") != prod["id"]]
    return "Produto excluído."


def acao_transferir(estado: Dict, p: Dict, user: Dict) -> str:
    prod = _produto_req(estado, p.get("productId"))
    origem, destino = p.get("from"), p.get("to")
    rotas_validas = {("deposito", "bar"), ("deposito", "uso"), ("bar", "deposito"), ("bar", "uso")}
    if (origem, destino) not in rotas_validas:
        raise ErroNegocio("Transferência inválida.")
    qtd = _num(p.get("qty"))
    if qtd <= 0 or abs(qtd - round(qtd)) > 1e-9:
        raise ErroNegocio("Informe uma quantidade inteira de unidades.")
    estoque = prod["stock"]
    if _num(estoque.get(origem)) + 1e-9 < qtd:
        raise ErroNegocio(f"Saldo insuficiente em {NOME_LOCAL[origem]} ({_num(estoque.get(origem)):g} {prod.get('unit')}).")
    estoque[origem] = round(_num(estoque.get(origem)) - qtd, 4)
    if destino == "uso":
        estoque["uso"] = round(_num(estoque.get("uso")) + qtd * _num(prod.get("content"), 1), 4)
    else:
        estoque[destino] = round(_num(estoque.get(destino)) + qtd, 4)
    _mov(estado, "transferencia", prod, qtd, prod.get("unit", "un"), origem, destino, user,
         _txt(p.get("note"), 200), "", custo_componente(prod, qtd, "bar"))
    return f"{qtd:g} {prod.get('unit')} transferido(s) de {NOME_LOCAL[origem]} para {NOME_LOCAL[destino]}."


def acao_ajustar(estado: Dict, p: Dict, user: Dict) -> str:
    prod = _produto_req(estado, p.get("productId"))
    local = p.get("location")
    if local not in LOCAIS:
        raise ErroNegocio("Local inválido.")
    qtd = _num(p.get("qty"))
    motivo = _txt(p.get("reason"), 40)
    if qtd == 0:
        raise ErroNegocio("Informe a quantidade do ajuste (positiva para entrada, negativa para saída).")
    if not motivo:
        raise ErroNegocio("Informe o motivo do ajuste.")
    estoque = prod["stock"]
    estoque[local] = round(_num(estoque.get(local)) + qtd, 4)
    unidade = prod.get("contentUnit", "un") if local == "uso" else prod.get("unit", "un")
    _mov(estado, "ajuste" if motivo != "Perda/Quebra" else "perda", prod, qtd, unidade,
         local if qtd < 0 else "ajuste", "ajuste" if qtd < 0 else local, user,
         f"{motivo}: {_txt(p.get('note'), 160)}".strip(": "), "", abs(custo_componente(prod, abs(qtd), local)))
    return "Ajuste registrado."


# ---------------------------------------------------------------------------
# Produtos de venda: ficha técnica e preço por margem
# ---------------------------------------------------------------------------
def acao_preco_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    item = next((i for i in estado.get("menuItems", []) if i.get("id") == p.get("menuItemId")), None)
    if not item:
        raise ErroNegocio("Item do cardápio não encontrado.")
    produtos = _produtos(estado)
    if "composition" in p:
        comp = []
        for c in (p.get("composition") or [])[:30]:
            if c.get("productId") in produtos and _num(c.get("qty")) > 0:
                comp.append({"productId": c["productId"], "qty": _num(c.get("qty")),
                             "from": "uso" if c.get("from") == "uso" else "bar"})
        item["composition"] = comp
    if "extraCost" in p:
        item["extraCost"] = max(0.0, _num(p.get("extraCost")))
    if "costPrice" in p:
        item["costPrice"] = max(0.0, _num(p.get("costPrice")))
    if "targetMarkup" in p:
        item["targetMarkup"] = max(0.0, _num(p.get("targetMarkup")))
    if p.get("applySuggested"):
        custo = custo_item_venda(estado, item)
        item["price"] = round(custo * (1 + _num(item.get("targetMarkup")) / 100), 2)
    elif "price" in p and _num(p.get("price")) > 0:
        item["price"] = round(_num(p.get("price")), 2)
    item["costPrice"] = round(custo_item_venda(estado, item), 2) if item.get("composition") else item.get("costPrice", 0)
    return "Ficha técnica e preço salvos."


# ---------------------------------------------------------------------------
# Vendas
# ---------------------------------------------------------------------------
def _montar_pedido(estado: Dict, linhas_in: List[Dict], user: Optional[Dict], ref: str, publico: bool = False) -> Dict:
    itens_cardapio = {i["id"]: i for i in estado.get("menuItems", []) or []}
    if publico:
        marcar_esgotados(estado)
    linhas, custo_total, usos, subtotal = [], 0.0, [], 0.0
    for ln in (linhas_in or [])[:60]:
        item = itens_cardapio.get(ln.get("itemId"))
        qtd = int(max(1, min(99, _num(ln.get("qty"), 1))))
        if not item or item.get("available") is False or (publico and (item.get("soldOut") or _num(item.get("price")) <= 0)):
            continue
        preco = round(_num(item.get("price")), 2) if publico else round(_num(ln.get("price"), _num(item.get("price"))), 2)
        custo, uso = _baixar_estoque_venda(estado, item, qtd, user, ref)
        custo_total += custo
        usos += uso
        subtotal += preco * qtd
        linhas.append({"itemId": item["id"], "name": item.get("name"), "qty": qtd, "price": preco,
                       "costPrice": round(custo / qtd, 2), "notes": _txt(ln.get("notes"), 160), "description": _txt(item.get("description"), 300),
                       "categoryId": item.get("categoryId", "")})
    if not linhas:
        raise ErroNegocio("Adicione itens à venda.")
    return {"items": linhas, "subtotal": round(subtotal, 2), "costTotal": round(custo_total, 2), "stockUsage": usos}


def acao_venda_criar(estado: Dict, p: Dict, user: Dict) -> str:
    oid = _novo_id_pedido(estado)
    base = _montar_pedido(estado, p.get("items"), user, oid)
    pct = _num((estado.get("settings") or {}).get("serviceFeePercent"), 10)
    taxa = round(base["subtotal"] * pct / 100, 2) if p.get("serviceFee") else 0.0
    pago = bool(p.get("paid"))
    agora = _agora()
    pedido = {
        "id": oid, "tableId": _txt(p.get("tableId"), 40) or "Balcão",
        "customerName": _txt(p.get("customerName"), 80), "source": "PDV / Vendedor",
        "paymentMethod": _txt(p.get("paymentMethod"), 30) or "Dinheiro",
        "paymentStatus": "pago" if pago else "pendente", "orderStatus": "recebido",
        "createdAt": agora.replace("T", " ")[:16], "ts": agora,
        "serviceFee": taxa, "total": round(base["subtotal"] + taxa, 2),
        "sellerId": user["id"], "sellerName": user["name"], **base,
    }
    if pago:
        pedido.update({"paidAt": agora, "paidBy": user["name"], "paidById": user["id"]})
    mesa = next((t for t in estado.get("tables", []) if t.get("id") == pedido["tableId"]), None)
    if mesa:
        mesa["status"] = "ocupada"
    estado["orders"].insert(0, pedido)
    return f"Venda {oid} registrada ({pedido['total']:.2f})."


def acao_pedido_atualizar(estado: Dict, p: Dict, user: Dict) -> str:
    pedido = next((o for o in estado["orders"] if o.get("id") == p.get("id")), None)
    if not pedido:
        raise ErroNegocio("Pedido não encontrado.")
    proprio = pedido.get("sellerId") == user["id"] or not pedido.get("sellerId")
    pode_editar = auth.pode(user, "vendas", "edit")
    if not pode_editar and not proprio:
        raise ErroNegocio("Você só pode alterar os seus próprios pedidos.")
    if pedido.get("orderStatus") == "cancelado":
        raise ErroNegocio("Pedido cancelado não pode ser alterado.")
    if p.get("cancel"):
        if not pode_editar:
            raise ErroNegocio("Somente quem pode editar Vendas cancela pedidos.")
        motivo = _txt(p.get("reason"), 200)
        if not motivo:
            raise ErroNegocio("Informe o motivo do cancelamento.")
        _estornar_estoque(estado, pedido.get("stockUsage"), user, pedido["id"])
        pedido.update({"orderStatus": "cancelado", "cancelReason": motivo, "cancelledBy": user["name"], "cancelledAt": _agora()})
        return "Pedido cancelado e estoque estornado."
    if p.get("orderStatus") in ("recebido", "preparando", "pronto", "entregue"):
        mudou = pedido.get("orderStatus") != p["orderStatus"]
        pedido["orderStatus"] = p["orderStatus"]
        if mudou and pedido.get("delivery"):
            aviso = {"pronto": "Seu pedido está pronto e vai sair para entrega!", "entregue": "Pedido entregue. Bom proveito e obrigado pela preferência!"}
            if p["orderStatus"] in aviso:
                _avisar_chat(estado, pedido, aviso[p["orderStatus"]])
    novo_pg = p.get("paymentStatus")
    if novo_pg == "pago" and pedido.get("paymentStatus") != "pago":
        if p.get("paymentMethod"):
            pedido["paymentMethod"] = _txt(p.get("paymentMethod"), 30)
        pedido.update({"paymentStatus": "pago", "paidAt": _agora(), "paidBy": user["name"], "paidById": user["id"]})
    elif novo_pg == "pendente" and pedido.get("paymentStatus") == "pago":
        if not pode_editar:
            raise ErroNegocio("Pedido já recebido. Só o gerente pode reabrir o pagamento.")
        motivo = _txt(p.get("reason"), 200)
        if not motivo:
            raise ErroNegocio("Informe o motivo para reabrir o pagamento.")
        pedido.setdefault("paymentHistory", []).append({
            "at": _agora(), "by": user["name"], "reason": motivo, "method": pedido.get("paymentMethod"),
            "paidAt": pedido.get("paidAt"), "paidBy": pedido.get("paidBy")})
        pedido.update({"paymentStatus": "pendente", "paidAt": None, "paidBy": None, "paidById": None})
    elif p.get("paymentMethod") and pedido.get("paymentStatus") != "pago":
        pedido["paymentMethod"] = _txt(p.get("paymentMethod"), 30)
    if "serviceFee" in p:
        # taxa de serviço: decisão do bar, pedido a pedido (o cliente vê só o que comprou)
        if pedido.get("paymentStatus") == "pago":
            raise ErroNegocio("Pedido já recebido. Reabra o pagamento para mudar a taxa de serviço.")
        pct = _num((estado.get("settings") or {}).get("serviceFeePercent"), 10)
        sub = _num(pedido.get("subtotal"))
        pedido["serviceFee"] = round(sub * pct / 100, 2) if p.get("serviceFee") else 0.0
        pedido["total"] = round(sub + pedido["serviceFee"] + _num(pedido.get("deliveryFee")), 2)
        if not (p.get("orderStatus") or novo_pg):
            return "Taxa de serviço colocada." if pedido["serviceFee"] else "Taxa de serviço retirada."
    if "sellerId" in p:
        # venda direta do site fica com a Administração; quem gerencia Vendas pode passar para um vendedor
        if not pode_editar:
            raise ErroNegocio("Só quem gerencia Vendas pode passar a venda para um vendedor.")
        uid = _txt(p.get("sellerId"), 60)
        if uid:
            reg = next((u for u in auth.listar_usuarios() if u.get("id") == uid and u.get("active")), None)
            if not reg or not auth.pode(reg, "vendas", "use"):
                raise ErroNegocio("Vendedor não encontrado ou sem acesso a Vendas.")
            pedido["sellerId"], pedido["sellerName"] = uid, reg.get("name") or reg.get("username")
        else:
            pedido["sellerId"], pedido["sellerName"] = "", ""
        pedido.setdefault("sellerHistory", []).append({"at": _agora(), "by": user["name"], "to": pedido["sellerName"] or "Administração"})
        return f"Venda passada para {pedido['sellerName']}." if uid else "Venda devolvida para a Administração."
    return "Pedido atualizado."


def _chamado(estado: Dict, cid: Any) -> Dict:
    c = next((x for x in estado.get("waiterCalls", []) or [] if x.get("id") == cid), None)
    if not c:
        raise ErroNegocio("Chamado não encontrado.")
    return c


def _primeiro_nome(nome: Any) -> str:
    return (str(nome or "").strip().split() or ["Atendente"])[0]


def _avisar_chat(estado: Dict, c: Dict, texto: str) -> None:
    """Chamado feito pelo chat: o cliente recebe o retorno na própria conversa."""
    chat = next((x for x in estado.get("chats", []) or [] if c.get("chatId") and x.get("id") == c.get("chatId")), None)
    if chat and chat.get("status") == "aberto":
        _msg(chat, "bot", texto)


def acao_chamado_direcionar(estado: Dict, p: Dict, user: Dict) -> str:
    """Quem gerencia o dia passa o chamado para uma atendente (ou pega para si: "Eu vou").
    O cliente fica sabendo que o chamado foi visto e quem está indo."""
    c = _chamado(estado, p.get("id"))
    if c.get("status") != "pendente":
        raise ErroNegocio("Este chamado já foi atendido.")
    uid = _txt(p.get("userId"), 60) or user["id"]
    if uid == user["id"]:
        nome = user["name"]
    else:
        if not auth.pode(user, "vendas", "edit"):
            raise ErroNegocio("Só quem gerencia Vendas passa o chamado para outra pessoa.")
        reg = next((u for u in auth.listar_usuarios() if u.get("id") == uid and u.get("active")), None)
        if not reg or not auth.pode(reg, "vendas", "use"):
            raise ErroNegocio("Atendente não encontrada ou sem acesso a Vendas.")
        nome = reg.get("name") or reg.get("username")
    agora = _agora()
    c.update({"assignedToId": uid, "assignedToName": nome, "assignedBy": user["name"], "assignedAt": agora})
    c.setdefault("ackAt", agora)
    _avisar_chat(estado, c, f"Já vimos o seu chamado! {_primeiro_nome(nome)} está indo até a {c.get('tableId') or 'sua mesa'}.")
    return "Chamado com você. O cliente já sabe que você está indo." if uid == user["id"] else f"Chamado passado para {nome}. O cliente já foi avisado."


def acao_chamado_resolver(estado: Dict, p: Dict, user: Dict) -> str:
    c = _chamado(estado, p.get("id"))
    if c.get("status") == "pendente":
        agora = _agora()
        c.update({"status": "atendido", "resolvedBy": user["name"], "resolvedById": user["id"], "resolvedAt": agora})
        c.setdefault("ackAt", agora)
        if not c.get("assignedToName"):
            c["assignedToName"], c["assignedToId"] = user["name"], user["id"]
        _avisar_chat(estado, c, "Chamado atendido. Se precisar de mais alguma coisa, é só chamar!")
    return "Chamado atendido. O cliente foi avisado."


def texto_entrega(pedido: Dict) -> str:
    """Mensagem para o cliente com a taxa de entrega e o total (vai no chat e no WhatsApp)."""
    d = pedido.get("delivery") or {}
    total = _num(pedido.get("total"))
    pag = d.get("payment") or pedido.get("paymentMethod") or ""
    if pag == "Dinheiro" and _num(d.get("changeFor")) >= total > 0:
        pag += f" (troco para {_brl(d['changeFor'])}: levamos {_brl(_num(d['changeFor']) - total)} de troco)"
    elif pag == "Dinheiro" and _num(d.get("changeFor")):
        pag += f" (troco para {_brl(d['changeFor'])}, menor que o total: confirme o valor com a gente)"
    elif pag == "Dinheiro":
        pag += " (sem troco)"
    return (f"Pedido {pedido.get('id')}: itens {_brl(pedido.get('subtotal'))} + entrega {_brl(pedido.get('deliveryFee'))} = "
            f"total {_brl(total)}. Pagamento: {pag}. Já estamos preparando o seu pedido!")


def acao_entrega_taxa(estado: Dict, p: Dict, user: Dict) -> str:
    """O bar define a taxa de entrega e o cliente recebe o total no chat."""
    pedido = next((o for o in estado["orders"] if o.get("id") == p.get("id")), None)
    if not pedido or not pedido.get("delivery"):
        raise ErroNegocio("Pedido de entrega não encontrado.")
    if pedido.get("orderStatus") == "cancelado" or pedido.get("paymentStatus") == "pago":
        raise ErroNegocio("Este pedido não pode mais mudar.")
    taxa = round(_num(p.get("fee")), 2)
    if not 0 <= taxa <= 500:
        raise ErroNegocio("Informe a taxa de entrega (de R$ 0 a R$ 500).")
    pedido["deliveryFee"] = taxa
    pedido["total"] = round(_num(pedido.get("subtotal")) + _num(pedido.get("serviceFee")) + taxa, 2)
    pedido["delivery"].update({"status": "taxa_definida", "feeBy": user["name"], "feeAt": _agora()})
    _avisar_chat(estado, pedido, texto_entrega(pedido))
    return f"Taxa de entrega de {_brl(taxa)} definida. O cliente já viu o total de {_brl(pedido['total'])}."


SEGREDO_CHAMADO = _re_ids.compile(r"^[A-Za-z0-9_-]{16,64}$")


def _chamado_cliente(estado: Dict, p: Dict) -> Dict:
    ref, seg = str(p.get("ref") or ""), str(p.get("secret") or "")
    c = next((x for x in estado.get("waiterCalls", []) or [] if ref and x.get("clientRef") == ref), None)
    if not c or not c.get("secret") or not SEGREDO_CHAMADO.fullmatch(seg) or not secrets.compare_digest(c["secret"], seg):
        raise ErroNegocio("Chamado não encontrado.")
    return c


def chamado_status(estado: Dict, p: Dict) -> Dict:
    """O que o cliente vê do chamado dele: enviado, visto (quem está indo) ou atendido."""
    c = _chamado_cliente(estado, p)
    etapa = "atendido" if c.get("status") == "atendido" else "visto" if c.get("ackAt") else "enviado"
    return {"call": {"stage": etapa, "who": _primeiro_nome(c.get("assignedToName")) if c.get("assignedToName") else "",
                     "type": c.get("type"), "table": c.get("tableId"), "rated": bool(c.get("feedback"))}}


def chamado_avaliar(estado: Dict, p: Dict) -> Dict:
    c = _chamado_cliente(estado, p)
    if c.get("status") != "atendido":
        raise ErroNegocio("Você pode avaliar depois que o chamado for atendido.")
    if c.get("feedback"):
        raise ErroNegocio("Este atendimento já foi avaliado. Obrigado!")
    try:
        nota = int(p.get("rating"))
    except (TypeError, ValueError):
        nota = 0
    if not 1 <= nota <= 5:
        raise ErroNegocio("Escolha de 1 a 5 estrelas.")
    c["feedback"] = {"rating": nota, "comment": _txt(p.get("comment"), 300), "at": _agora()}
    return chamado_status(estado, p)


MOTIVOS_CHAMADO = {
    "garcom": "Atendimento na mesa",
    "pedido": "Quer fazer um pedido",
    "conta": "Pediu a conta",
    "carvao": "Troca de carvão / rosh",
}


def aplicar_sync_publico(estado: Dict, payload: Dict, user: Optional[Dict]) -> int:
    """Pedidos e chamados vindos do cardápio QR / tablet da mesa (sem login, ou com vendedor logado)."""
    adicionados = 0
    # O ID enviado pelo navegador serve só para evitar duplicidade (clientRef);
    # o pedido sempre recebe um ID gerado aqui (nunca confiar em dados do cliente).
    refs = {o.get("clientRef") for o in estado["orders"] if o.get("clientRef")}
    for ped in (payload.get("orders") or [])[:20]:
        ref = str((ped or {}).get("id") or "") if isinstance(ped, dict) else ""
        if not ID_SEGURO.fullmatch(ref) or ref in refs:
            continue
        oid = _novo_id_pedido(estado)
        vendedor = user if user and auth.pode(user, "vendas", "use") else None
        try:
            base = _montar_pedido(estado, ped.get("items"), vendedor, oid, publico=True)
        except ErroNegocio:
            continue
        taxa = 0.0      # pedido do cliente entra sem taxa; o bar coloca no pedido, se quiser
        agora = _agora()
        pedido = {
            "id": oid, "tableId": _txt(ped.get("tableId"), 40), "customerName": _txt(ped.get("customerName"), 80),
            "source": _txt(ped.get("source"), 60) or "Cardápio QR Code",
            "paymentMethod": _txt(ped.get("paymentMethod"), 30), "paymentStatus": "pendente",
            "orderStatus": "recebido", "createdAt": agora.replace("T", " ")[:16], "ts": agora,
            "serviceFee": taxa, "total": round(base["subtotal"] + taxa, 2),
            "sellerId": vendedor["id"] if vendedor else "", "sellerName": vendedor["name"] if vendedor else "",
            "clientRef": ref, **base,
        }
        mesa = next((t for t in estado.get("tables", []) if t.get("id") == pedido["tableId"]), None)
        if mesa:
            mesa["status"] = "ocupada"
        estado["orders"].insert(0, pedido)
        refs.add(ref)
        adicionados += 1

    refs_ch = {c.get("clientRef") for c in estado["waiterCalls"] if c.get("clientRef")}
    for ch in (payload.get("waiterCalls") or [])[:10]:
        ref = str((ch or {}).get("id") or "") if isinstance(ch, dict) else ""
        if not ID_SEGURO.fullmatch(ref) or ref in refs_ch:
            continue
        tipo = ch.get("type") if ch.get("type") in MOTIVOS_CHAMADO else "garcom"
        nome = _txt(ch.get("customerName"), 40)
        obs = _txt(ch.get("note"), 120)
        if "customerName" in ch:  # botão "Chamar atendente" (texto montado aqui)
            mensagem = MOTIVOS_CHAMADO[tipo] + (f" — {obs}" if obs else "")
        else:  # botões antigos do tablet
            mensagem = _txt(ch.get("message"), 160) or MOTIVOS_CHAMADO[tipo]
        novo = {
            "id": _id("CALL"), "clientRef": ref, "tableId": _txt(ch.get("tableId"), 40),
            "customerName": nome, "type": tipo, "message": mensagem,
            "createdAt": _agora()[11:16], "ts": _agora(), "status": "pendente",
        }
        seg = str(ch.get("secret") or "")
        if SEGREDO_CHAMADO.fullmatch(seg):     # o cliente acompanha o chamado (visto / atendido) e pode avaliar
            novo["secret"] = seg
        estado["waiterCalls"].insert(0, novo)
        refs_ch.add(ref)
        adicionados += 1
    return adicionados


# ---------------------------------------------------------------------------
# Financeiro (despesas fixas e folha)
# ---------------------------------------------------------------------------
def acao_despesa_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    nome = _txt(p.get("name"), 120)
    if not nome:
        raise ErroNegocio("Informe a descrição da despesa.")
    dados = {"name": nome, "category": _txt(p.get("category"), 40) or "Outros", "dueDate": _txt(p.get("dueDate"), 20),
             "amount": round(max(0.0, _num(p.get("amount"))), 2), "status": "pago" if p.get("status") == "pago" else "pendente",
             "notes": _txt(p.get("notes"), 200)}
    lista = estado["fixedExpenses"]
    atual = next((d for d in lista if d.get("id") == p.get("id")), None) if p.get("id") else None
    if atual:
        atual.update(dados)
        return "Despesa atualizada."
    lista.append({"id": _id("FIX"), **dados})
    return "Despesa cadastrada."


def acao_despesa_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    estado["fixedExpenses"] = [d for d in estado["fixedExpenses"] if d.get("id") != p.get("id")]
    return "Despesa excluída."


def acao_funcionario_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    nome = _txt(p.get("name"), 80)
    if not nome:
        raise ErroNegocio("Informe o nome do funcionário.")
    dados = {"name": nome, "role": _txt(p.get("role"), 60), "shift": _txt(p.get("shift"), 60), "phone": _txt(p.get("phone"), 30),
             "baseSalary": round(max(0.0, _num(p.get("baseSalary"))), 2), "bonuses": round(max(0.0, _num(p.get("bonuses"))), 2),
             "advances": round(max(0.0, _num(p.get("advances"))), 2), "paymentType": _txt(p.get("paymentType"), 30) or "Mensalista",
             "status": "ativo" if p.get("status", "ativo") == "ativo" else "inativo", "paidThisMonth": bool(p.get("paidThisMonth")),
             "userId": _txt(p.get("userId"), 40)}
    lista = estado["employees"]
    atual = next((d for d in lista if d.get("id") == p.get("id")), None) if p.get("id") else None
    if atual:
        atual.update(dados)
        return "Funcionário atualizado."
    lista.append({"id": _id("FUNC"), **dados})
    return "Funcionário cadastrado."


def acao_funcionario_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    estado["employees"] = [d for d in estado["employees"] if d.get("id") != p.get("id")]
    return "Funcionário excluído."




# ---------------------------------------------------------------------------
# Pedido de compra ao fornecedor (reposição do estoque)
# ---------------------------------------------------------------------------
def _proximo_numero_pc(estado: Dict) -> str:
    nums = []
    for pc in estado["erp"].get("purchaseOrders", []):
        try:
            nums.append(int(str(pc.get("number", "PC-0")).split("-")[-1]))
        except ValueError:
            pass
    return f"PC-{(max(nums) + 1) if nums else 1:04d}"


def acao_pc_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    lista = estado["erp"]["purchaseOrders"]
    pc = next((x for x in lista if x.get("id") == p.get("id")), None) if p.get("id") else None
    if pc and pc.get("status") != "rascunho":
        raise ErroNegocio("Somente pedidos em rascunho podem ser alterados.")
    fornecedor = _txt(p.get("supplier"), 120)
    if not fornecedor:
        raise ErroNegocio("Informe o fornecedor.")
    produtos = _produtos(estado)
    itens = []
    for it in (p.get("items") or [])[:120]:
        prod = produtos.get(it.get("productId"))
        qtd = _num(it.get("qty"))
        if not prod or qtd <= 0:
            continue
        custo = max(0.0, _num(it.get("unitCost"), _num(prod.get("lastCost")) or _num(prod.get("avgCost"))))
        itens.append({"productId": prod["id"], "name": prod["name"], "unit": prod.get("unit", "un"),
                      "qty": round(qtd, 3), "unitCost": round(custo, 2), "total": round(qtd * custo, 2)})
    if not itens:
        raise ErroNegocio("Adicione pelo menos um item com quantidade.")
    contato = {"phone": _txt(p.get("supplierPhone"), 30), "email": _txt(p.get("supplierEmail"), 120)}
    dados = {"supplier": fornecedor, "supplierPhone": contato["phone"], "supplierEmail": contato["email"],
             "items": itens, "total": round(sum(i["total"] for i in itens), 2),
             "expectedDate": _txt(p.get("expectedDate"), 10), "notes": _txt(p.get("notes"), 500)}
    estado["erp"]["suppliers"][fornecedor] = contato
    for it in itens:
        if not produtos[it["productId"]].get("supplier"):
            produtos[it["productId"]]["supplier"] = fornecedor
    if pc:
        pc.update(dados)
        pc["updatedAt"] = _agora()
        return f"Pedido {pc['number']} atualizado."
    pc = {"id": _id("PC"), "number": _proximo_numero_pc(estado), "status": "rascunho", "createdAt": _agora(),
          "createdBy": user["id"], "createdByName": user["name"], **dados}
    lista.insert(0, pc)
    return f"Pedido de compra {pc['number']} criado."


def acao_pc_status(estado: Dict, p: Dict, user: Dict) -> str:
    pc = next((x for x in estado["erp"]["purchaseOrders"] if x.get("id") == p.get("id")), None)
    if not pc:
        raise ErroNegocio("Pedido de compra não encontrado.")
    novo = p.get("status")
    validos = {"rascunho": {"enviado", "cancelado"}, "enviado": {"recebido", "cancelado", "rascunho"}}
    if novo not in validos.get(pc.get("status"), set()):
        raise ErroNegocio("Mudança de situação inválida.")
    pc["status"] = novo
    pc[{"enviado": "sentAt", "recebido": "receivedAt", "cancelado": "cancelledAt", "rascunho": "updatedAt"}[novo]] = _agora()
    if novo == "enviado":
        pc["sentBy"] = user["name"]
    return {"enviado": f"Pedido {pc['number']} marcado como enviado ao fornecedor.", "recebido": "Pedido marcado como recebido.",
            "cancelado": "Pedido cancelado.", "rascunho": "Pedido voltou para rascunho."}[novo]


def acao_pc_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    lista = estado["erp"]["purchaseOrders"]
    pc = next((x for x in lista if x.get("id") == p.get("id")), None)
    if not pc:
        raise ErroNegocio("Pedido de compra não encontrado.")
    if pc.get("status") != "rascunho":
        raise ErroNegocio("Somente rascunhos podem ser excluídos (cancele os enviados).")
    estado["erp"]["purchaseOrders"] = [x for x in lista if x is not pc]
    return "Rascunho excluído."


# ---------------------------------------------------------------------------
# Cardápio: disponibilidade manual e "esgotado" automático pelo estoque
# ---------------------------------------------------------------------------
def marcar_esgotados(estado: Dict) -> None:
    """Marca item.soldOut quando o estoque do bar não cobre 1 unidade da ficha técnica."""
    produtos = {p["id"]: p for p in (estado.get("erp") or {}).get("products", [])}
    for item in estado.get("menuItems", []) or []:
        comp = item.get("composition") or []
        esgotado = False
        if comp:
            for c in comp:
                prod = produtos.get(c.get("productId"))
                if prod is None:
                    continue
                if _num((prod.get("stock") or {}).get(c.get("from", "bar"))) + 1e-9 < _num(c.get("qty")):
                    esgotado = True
                    break
        elif isinstance(item.get("stock"), (int, float)):
            esgotado = item["stock"] <= 0
        item["soldOut"] = esgotado


def acao_item_disponibilidade(estado: Dict, p: Dict, user: Dict) -> str:
    item = next((i for i in estado.get("menuItems", []) if i.get("id") == p.get("menuItemId")), None)
    if not item:
        raise ErroNegocio("Item não encontrado.")
    item["available"] = bool(p.get("available"))
    if item["available"]:
        _mostrar_categoria(estado, item.get("categoryId"))
    return f"“{item['name']}” {'voltou para o cardápio' if item['available'] else 'saiu do cardápio (não aparece no site, tablet nem chat)'}."


def _mostrar_categoria(estado: Dict, cat_id: Any) -> bool:
    """Ligar um item garante que a categoria dele aparece no site (não fica escondida)."""
    for c in estado.get("categories", []) or []:
        if c.get("id") == cat_id and c.get("hiddenOnSite"):
            c["hiddenOnSite"] = False
            return True
    return False


def _slug(texto: str) -> str:
    import unicodedata
    s = "".join(c for c in unicodedata.normalize("NFD", str(texto or "").lower()) if unicodedata.category(c) != "Mn")
    return _re_ids.sub(r"[^a-z0-9]+", "-", s).strip("-")[:30] or "secao"


def acao_categoria_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    """Cria ou edita uma seção do cardápio (ex.: Espetos)."""
    cats = estado.setdefault("categories", [])
    nome = _txt(p.get("name"), 60)
    if len(nome) < 2:
        raise ErroNegocio("Informe o nome da seção.")
    cid = _txt(p.get("id"), 40)
    cat = next((c for c in cats if c.get("id") == cid), None) if cid else None
    if cid and not cat:
        raise ErroNegocio("Seção não encontrada.")
    if not cat:
        if any(_slug(c.get("name")) == _slug(nome) for c in cats):
            raise ErroNegocio(f"Já existe uma seção chamada “{nome}”.")
        base = _slug(nome)
        novo_id = base
        n = 2
        while any(c.get("id") == novo_id for c in cats):
            novo_id = f"{base}-{n}"
            n += 1
        ativas = [int(_num(c.get("order"))) for c in cats if _num(c.get("order")) < 100]
        cat = {"id": novo_id, "icon": "", "order": (max(ativas) + 1) if ativas else 1}
        cats.append(cat)
        criada = True
    else:
        criada = False
    cat["name"] = nome
    cat["description"] = _txt(p.get("description"), 200)
    cat["hiddenOnSite"] = False
    if cat.get("order") is not None and _num(cat.get("order")) >= 100:
        ativas = [int(_num(c.get("order"))) for c in cats if _num(c.get("order")) < 100]
        cat["order"] = (max(ativas) + 1) if ativas else 1
    cats.sort(key=lambda c: _num(c.get("order")))
    return f"Seção “{nome}” criada. Agora adicione os itens dela." if criada else f"Seção “{nome}” salva."


def acao_categoria_frase(estado: Dict, p: Dict, user: Dict) -> str:
    """Só a frase que aparece no site abaixo do nome da seção (vazia = some do site)."""
    cat = next((c for c in estado.get("categories", []) or [] if c.get("id") == _txt(p.get("id"), 40)), None)
    if not cat:
        raise ErroNegocio("Seção não encontrada.")
    cat["description"] = _txt(p.get("description"), 200)
    return f"Frase de “{cat.get('name')}” salva no site." if cat["description"] else f"Frase de “{cat.get('name')}” retirada do site."


def acao_categoria_mover(estado: Dict, p: Dict, user: Dict) -> str:
    """Sobe/desce a seção no cardápio. Seções antigas (ordem 100+) continuam no fim."""
    todas = estado.get("categories", []) or []
    alvo = next((c for c in todas if c.get("id") == p.get("id")), None)
    if not alvo:
        raise ErroNegocio("Seção não encontrada.")
    if _num(alvo.get("order")) >= 100:
        alvo["order"] = max([int(_num(c.get("order"))) for c in todas if _num(c.get("order")) < 100] or [0]) + 1
    ativas = sorted([c for c in todas if _num(c.get("order")) < 100], key=lambda c: _num(c.get("order")))
    idx = ativas.index(alvo)
    j = idx + (1 if _num(p.get("dir")) > 0 else -1)
    if 0 <= j < len(ativas):
        ativas[idx], ativas[j] = ativas[j], ativas[idx]
    for n, c in enumerate(ativas, start=1):
        c["order"] = n
    todas.sort(key=lambda c: _num(c.get("order")))
    return "Ordem das seções atualizada."


def acao_categoria_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    cats = estado.get("categories", []) or []
    cat = next((c for c in cats if c.get("id") == p.get("id")), None)
    if not cat:
        raise ErroNegocio("Seção não encontrada.")
    itens = [i for i in estado.get("menuItems", []) or [] if i.get("categoryId") == cat["id"]]
    if itens and not p.get("withItems"):
        raise ErroNegocio(f"A seção tem {len(itens)} item(ns). Confirme para excluir junto.")
    ids = {i.get("id") for i in itens}
    estado["menuItems"] = [i for i in estado.get("menuItems", []) if i.get("id") not in ids]
    _tirar_da_home(estado, ids)
    estado["categories"] = [c for c in cats if c.get("id") != cat["id"]]
    return f"Seção “{cat.get('name')}” excluída" + (f" com {len(itens)} item(ns)." if itens else ".")


def _tirar_da_home(estado: Dict, ids: set) -> None:
    home = estado.get("home")
    if isinstance(home, dict) and isinstance(home.get("dishes"), list):
        home["dishes"] = [d for d in home["dishes"] if d.get("menuItemId") not in ids]


def acao_item_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    """Exclui um item que não é mais vendido (pedidos antigos continuam no histórico)."""
    item = next((i for i in estado.get("menuItems", []) or [] if i.get("id") == p.get("id")), None)
    if not item:
        raise ErroNegocio("Item não encontrado.")
    estado["menuItems"] = [i for i in estado["menuItems"] if i.get("id") != item["id"]]
    _tirar_da_home(estado, {item["id"]})
    return f"“{item.get('name')}” excluído do cardápio."


def acao_categoria_visivel(estado: Dict, p: Dict, user: Dict) -> str:
    cat = next((c for c in estado.get("categories", []) or [] if c.get("id") == p.get("id")), None)
    if not cat:
        raise ErroNegocio("Categoria não encontrada.")
    cat["hiddenOnSite"] = not bool(p.get("visible", True))
    return f"“{cat.get('name')}” {'escondida do site' if cat['hiddenOnSite'] else 'aparece no site'}."


def acao_itens_disponibilidade(estado: Dict, p: Dict, user: Dict) -> str:
    """Liga/desliga vários itens de uma vez (ex.: toda uma categoria no cardápio do dia)."""
    ids = {str(i) for i in (p.get("ids") or []) if i}
    if not ids:
        raise ErroNegocio("Nenhum item selecionado.")
    valor = bool(p.get("available"))
    n = 0
    for item in estado.get("menuItems", []):
        if item.get("id") in ids and (item.get("available") is not False) != valor:
            item["available"] = valor
            n += 1
        if item.get("id") in ids and valor:
            _mostrar_categoria(estado, item.get("categoryId"))
    return f"{n} item(ns) {'ligado(s)' if valor else 'desligado(s)'} no cardápio."


FOTO_OK = _re_ids.compile(r"^(/uploads/[A-Za-z0-9_.-]+|/cardapio/[A-Za-z0-9_.-]+(\?v=\d+)?|https://[^\s\"'<>]+)$")


def acao_item_foto(estado: Dict, p: Dict, user: Dict) -> str:
    """Troca a foto de um item do cardápio (a imagem já foi enviada para o banco via /api/upload)."""
    item = next((i for i in estado.get("menuItems", []) if i.get("id") == p.get("menuItemId")), None)
    if not item:
        raise ErroNegocio("Item não encontrado.")
    url = str(p.get("image") or "").strip()
    if not FOTO_OK.match(url) or len(url) > 500:
        raise ErroNegocio("Foto inválida. Envie a imagem novamente.")
    item["image"] = url
    return f"Foto de “{item['name']}” atualizada."



def acao_item_editar(estado: Dict, p: Dict, user: Dict) -> str:
    """Edita (ou cria, sem id) um item do cardápio: nome, preço, preço antigo, descrição, selo e categoria."""
    itens = estado.setdefault("menuItems", [])
    iid = _txt(p.get("id"), 60)
    item = next((i for i in itens if i.get("id") == iid), None) if iid else None
    if iid and not item:
        raise ErroNegocio("Item não encontrado.")
    nome = _txt(p.get("name"), 120)
    if len(nome) < 2:
        raise ErroNegocio("Informe o nome do item.")
    preco = round(_num(str(p.get("price", "")).replace(",", ".")), 2)
    if preco <= 0:
        raise ErroNegocio("Informe um preço maior que zero.")
    antigo = round(_num(str(p.get("oldPrice") or "").replace(",", ".")), 2)
    cats = {c.get("id") for c in estado.get("categories", []) or []}
    cat = _txt(p.get("categoryId"), 60)
    if cat not in cats:
        cat = (item or {}).get("categoryId") or next(iter(cats), "")
    dados = {"name": nome, "price": preco, "description": _txt(p.get("description"), 300),
             "badge": _txt(p.get("badge"), 30), "categoryId": cat}
    if not item:
        item = {"id": _id("ITEM").lower(), "image": "", "available": bool(p.get("available", True)), "targetMarkup": 100}
        itens.append(item)
        criado = True
    else:
        criado = False
    item.update(dados)
    if item.get("available") is not False:
        _mostrar_categoria(estado, cat)
    if antigo > preco:
        item["oldPrice"] = antigo
    else:
        item.pop("oldPrice", None)
    preco_txt = f"{preco:.2f}".replace(".", ",")
    return (f"“{nome}” criado por R$ {preco_txt}." if criado else f"“{nome}” salvo: R$ {preco_txt}.")


def acao_item_preco(estado: Dict, p: Dict, user: Dict) -> str:
    """Troca só o preço (edição rápida no Cardápio do dia)."""
    item = next((i for i in estado.get("menuItems", []) if i.get("id") == p.get("menuItemId")), None)
    if not item:
        raise ErroNegocio("Item não encontrado.")
    preco = round(_num(str(p.get("price", "")).replace(",", ".")), 2)
    if preco <= 0:
        raise ErroNegocio("Informe um preço maior que zero.")
    item["price"] = preco
    if _num(item.get("oldPrice")) <= preco:
        item.pop("oldPrice", None)
    return f"Preço de “{item['name']}” agora é R$ {preco:.2f}".replace(".", ",") + "."

def acao_item_do_produto(estado: Dict, p: Dict, user: Dict) -> str:
    """Cria um item de venda a partir de um produto do estoque (ex.: garrafa vendida inteira)."""
    prod = _produto_req(estado, p.get("productId"))
    cat = _txt(p.get("categoryId"), 40)
    if not any(c.get("id") == cat for c in estado.get("categories", [])):
        raise ErroNegocio("Escolha a categoria do cardápio.")
    origem = "uso" if p.get("from") == "uso" else "bar"
    qtd = max(0.001, _num(p.get("qty"), 1))
    markup = max(0.0, _num(p.get("targetMarkup"), 100))
    custo = custo_componente(prod, qtd, origem)
    preco = _num(p.get("price")) or round(custo * (1 + markup / 100), 2)
    item = {
        "id": _id("item"), "categoryId": cat, "name": _txt(p.get("name"), 120) or prod["name"],
        "description": _txt(p.get("description"), 300), "price": round(preco, 2), "costPrice": round(custo, 2),
        "image": _txt(p.get("image"), 500), "badge": "", "available": True, "targetMarkup": markup,
        "composition": [{"productId": prod["id"], "qty": qtd, "from": origem}],
    }
    estado.setdefault("menuItems", []).append(item)
    preco_txt = f"{preco:.2f}".replace(".", ",")
    return f"“{item['name']}” adicionado ao cardápio por R$ {preco_txt}."


# ---------------------------------------------------------------------------
# Inventário (contagem física x sistema)
# ---------------------------------------------------------------------------
def _inv_aberto(estado: Dict) -> Optional[Dict]:
    return next((i for i in estado["erp"].get("inventories", []) if i.get("status") == "aberto"), None)


def acao_inv_iniciar(estado: Dict, p: Dict, user: Dict) -> str:
    if _inv_aberto(estado):
        raise ErroNegocio("Já existe um inventário em andamento.")
    itens = []
    for prod in estado["erp"]["products"]:
        if prod.get("active") is False:
            continue
        st = prod.get("stock") or {}
        itens.append({"productId": prod["id"], "name": prod["name"], "category": prod.get("category", ""),
                      "unit": prod.get("unit", "un"), "content": _num(prod.get("content"), 1), "contentUnit": prod.get("contentUnit", "un"),
                      "avgCost": _num(prod.get("avgCost")),
                      "system": {loc: _num(st.get(loc)) for loc in LOCAIS}, "counted": {loc: None for loc in LOCAIS}})
    num = len(estado["erp"]["inventories"]) + 1
    inv = {"id": _id("INV"), "number": f"INV-{num:03d}", "status": "aberto", "createdAt": _agora(),
           "createdBy": user["id"], "createdByName": user["name"], "notes": _txt(p.get("notes"), 300), "items": itens}
    estado["erp"]["inventories"].insert(0, inv)
    return f"Inventário {inv['number']} iniciado. Conte os produtos e registre as quantidades."


def acao_inv_contar(estado: Dict, p: Dict, user: Dict) -> str:
    inv = _inv_aberto(estado)
    if not inv or inv["id"] != p.get("id"):
        raise ErroNegocio("Inventário não está aberto.")
    contagens = p.get("counts") or {}
    for it in inv["items"]:
        c = contagens.get(it["productId"])
        if not isinstance(c, dict):
            continue
        for loc in LOCAIS:
            if loc in c:
                v = c.get(loc)
                it["counted"][loc] = None if v in (None, "") else max(0.0, _num(v))
        it["countedBy"] = user["name"]
    inv["updatedAt"] = _agora()
    return "Contagem salva."


def acao_inv_finalizar(estado: Dict, p: Dict, user: Dict) -> str:
    inv = _inv_aberto(estado)
    if not inv or inv["id"] != p.get("id"):
        raise ErroNegocio("Inventário não está aberto.")
    produtos = _produtos(estado)
    ajustes, valor = 0, 0.0
    for it in inv["items"]:
        prod = produtos.get(it["productId"])
        if not prod:
            continue
        for loc in LOCAIS:
            contado = it["counted"].get(loc)
            if contado is None:
                continue
            diff = round(contado - _num(it["system"].get(loc)), 4)
            it.setdefault("diff", {})[loc] = diff
            if abs(diff) < 1e-9:
                continue
            # aplica a diferença sobre o saldo atual (vendas feitas durante a contagem continuam valendo)
            prod["stock"][loc] = round(_num(prod["stock"].get(loc)) + diff, 4)
            v = custo_componente(prod, abs(diff), loc) * (1 if diff > 0 else -1)
            valor += v
            ajustes += 1
            unidade = prod.get("contentUnit", "un") if loc == "uso" else prod.get("unit", "un")
            _mov(estado, "inventario", prod, diff, unidade, "inventario" if diff > 0 else loc, loc if diff > 0 else "inventario",
                 user, f"{inv['number']}: contado {contado:g}, sistema {_num(it['system'].get(loc)):g}", inv["id"], abs(v))
    inv.update({"status": "finalizado", "finishedAt": _agora(), "finishedBy": user["name"],
                "adjustments": ajustes, "valueDiff": round(valor, 2)})
    valor_txt = f"{valor:.2f}".replace(".", ",")
    return f"Inventário finalizado: {ajustes} ajuste(s), diferença de R$ {valor_txt}."


def acao_inv_cancelar(estado: Dict, p: Dict, user: Dict) -> str:
    inv = _inv_aberto(estado)
    if not inv or inv["id"] != p.get("id"):
        raise ErroNegocio("Inventário não está aberto.")
    inv.update({"status": "cancelado", "finishedAt": _agora(), "finishedBy": user["name"]})
    return "Inventário cancelado (nenhum ajuste foi feito)."


# ---------------------------------------------------------------------------
# TV do salão: promoções, faixa de preços e chamadas de atendentes
# ---------------------------------------------------------------------------
def acao_tv_config(estado: Dict, p: Dict, user: Dict) -> str:
    tv = estado.setdefault("tv", {})
    if "promos" in p:
        tv["promos"] = [{"id": _txt(x.get("id"), 30) or _id("PRM"), "text": _txt(x.get("text"), 160), "active": bool(x.get("active", True))}
                        for x in (p.get("promos") or [])[:20] if _txt(x.get("text"), 160)]
    for k in ("hideValues", "showRestock", "showPrices"):
        if k in p:
            tv[k] = bool(p.get(k))
    return "TV do salão atualizada."


def acao_tv_propaganda_modo(estado: Dict, p: Dict, user: Dict) -> str:
    """O que a TV faz: musica (nunca para) | vazia (sem pedidos, propaganda) | sempre (só propaganda)."""
    modo = p.get("mode")
    if modo not in musica.MODOS_TV:
        raise ErroNegocio("Escolha o que a TV deve mostrar.")
    ads = estado.setdefault("tv", {}).setdefault("ads", {})
    if modo == "junto" and ads.get("mode") != "junto":
        ads["sinceMs"] = int(_time.time() * 1000)     # a primeira propaganda entra agora
    ads["mode"] = modo
    if modo != "musica":
        ads["last"] = modo      # ao ligar de novo, volta para a mesma escolha
    musica.ao_mudar_modo(estado)
    return {"musica": "A TV voltou para a música.", "vazia": "Sem pedidos na fila, a TV mostra a propaganda.",
            "junto": "Propaganda por cima da música: a música continua tocando.",
            "sempre": "Propaganda no ar. A música parou e os pedidos ficam guardados na fila."}[modo]


def acao_tv_propaganda(estado: Dict, p: Dict, user: Dict) -> str:
    """Propagandas da TV: op = add (imagem e/ou texto) | toggle | del | config."""
    ads = estado.setdefault("tv", {}).setdefault("ads", {})
    itens = ads.setdefault("items", [])
    op = p.get("op")
    if op == "add":
        img, texto = _txt(p.get("image"), 500), _txt(p.get("text"), 160)
        if img and not _re_ids.match(r"^/uploads/[A-Za-z0-9_.-]+$", img):
            raise ErroNegocio("Imagem inválida. Envie de novo.")
        if not img and not texto:
            raise ErroNegocio("Envie uma imagem ou escreva o texto da propaganda.")
        if len(itens) >= 20:
            raise ErroNegocio("Já são 20 propagandas. Apague uma antes.")
        itens.append({"id": _id("ADS"), "image": img, "text": texto, "active": True})
        return "Propaganda adicionada."
    if op == "config":
        if "menu" in p:
            ads["menu"] = bool(p.get("menu"))
        if "seconds" in p:
            ads["seconds"] = max(5, min(120, int(_num(p.get("seconds"), 12))))
        if "showSeconds" in p:
            ads["showSeconds"] = max(10, min(600, int(_num(p.get("showSeconds"), 30))))
        if "everyMinutes" in p:
            ads["everyMinutes"] = max(2, min(120, int(_num(p.get("everyMinutes"), 10))))
        if ads.get("mode") == "junto" and ("showSeconds" in p or "everyMinutes" in p):
            ads["sinceMs"] = int(_time.time() * 1000)     # mudou o tempo: mostra já, para conferir
        return "Propaganda da TV atualizada."
    alvo = next((x for x in itens if x.get("id") == p.get("id")), None)
    if not alvo:
        raise ErroNegocio("Propaganda não encontrada.")
    if op == "del":
        ads["items"] = [x for x in itens if x is not alvo]
        return "Propaganda apagada."
    alvo["active"] = bool(p.get("active"))
    return "Propaganda ligada." if alvo["active"] else "Propaganda desligada."


def acao_tv_chamar(estado: Dict, p: Dict, user: Dict) -> str:
    nome = _txt(p.get("name"), 60)
    if not nome:
        raise ErroNegocio("Informe quem deve ser chamado.")
    local = _txt(p.get("place"), 40) or "Caixa"
    estado.setdefault("tv", {})["call"] = {"id": _id("CALL"), "name": nome, "place": local,
                                           "message": _txt(p.get("message"), 120), "at": _agora(), "by": user["name"]}
    return f"{nome} chamado(a) na TV para {local}."


def _homenagem(estado: Dict, p: Dict, chave: str, quem: str, novo: Callable) -> str:
    """Aniversariante e rei do camarote: tela cheia por alguns minutos e depois o nome na lateral da TV.
    op = add | replay (tela cheia de novo) | del (tira da TV)."""
    from datetime import timedelta
    tv = estado.setdefault("tv", {})
    agora = datetime.now()
    fim = lambda **t: (agora + timedelta(**t)).isoformat(timespec="seconds")  # noqa: E731
    lista = tv[chave] = [b for b in (tv.get(chave) or []) if isinstance(b, dict) and str(b.get("until") or "") > fim()]
    op = p.get("op") or "add"
    if op in ("replay", "del"):
        alvo = next((b for b in lista if b.get("id") == p.get("id")), None)
        if not alvo:
            raise ErroNegocio("Essa homenagem já saiu da TV.")
        if op == "del":
            tv[chave] = [b for b in lista if b is not alvo]
            return f"{alvo['name']}: homenagem tirada da TV."
        alvo["at"] = _agora()
        alvo["until"] = max(alvo["until"], fim(seconds=musica._segundos_tela(alvo)))
        return f"{alvo['name']} na TV de novo!"
    nome = _txt(p.get("name"), 40)
    if len(nome) < 2:
        raise ErroNegocio(f"Informe o nome {quem}.")
    # tempo da tela cheia: em segundos (20 s, 30 s...) ou, nos pedidos antigos, em minutos
    segundos = int(_num(p.get("seconds"))) or 60 * int(_num(p.get("minutes")) or 1)
    segundos = max(10, min(600, segundos))
    b = {"id": _id("HOM"), "name": nome, "table": _txt(p.get("table"), 30), "message": _txt(p.get("message"), 120),
         "seconds": segundos, "minutes": max(1, round(segundos / 60)), "pause": bool(p.get("pauseMusic")), "at": _agora(), **novo()}
    horas = max(0, min(8, int(_num(p.get("hours")))))
    b["until"] = fim(hours=horas, seconds=segundos)
    tv[chave] = (lista + [b])[-6:]
    return ""


def acao_tv_aniversario(estado: Dict, p: Dict, user: Dict) -> str:
    """Aniversariante na TV: tela de festa pelos minutos escolhidos e o nome na lateral por algumas horas."""
    p = {**p, "hours": p.get("hours") or 3}
    return _homenagem(estado, p, "birthdays", "do(a) aniversariante", lambda: {"by": user["name"]}) \
        or f"Parabéns para {_txt(p.get('name'), 40)} na TV! 🎉"


TITULOS_REI = {"rei": "Rei do Camarote", "rainha": "Rainha do Camarote", "grupo": "Camarote Real"}
ROYAL = {"drink": "Royal Salute 21 Anos", "image": "/img/royal-salute-21.webp"}


def acao_tv_rei(estado: Dict, p: Dict, user: Dict) -> str:
    """Mimo para quem comprou uma bebida especial. item = "royal", o id de um item do cardápio ou "" (drink + image)."""
    def novo() -> Dict:
        item = _txt(p.get("item"), 80)
        if item == "royal":
            bebida = ROYAL
        elif item:
            i = next((x for x in estado.get("menuItems") or [] if x.get("id") == item), None)
            if not i:
                raise ErroNegocio("Essa bebida não está mais no cardápio. Escolha outra.")
            foto = str(i.get("image") or "")
            bebida = {"drink": _txt(i.get("name"), 60), "image": foto if _re_ids.match(r"^(/|https://)", foto) and len(foto) < 500 else ""}
        else:
            foto = _txt(p.get("image"), 500)
            if foto and not _re_ids.match(r"^/uploads/[A-Za-z0-9_.-]+$", foto):
                raise ErroNegocio("Foto inválida. Envie de novo.")
            bebida = {"drink": _txt(p.get("drink"), 60), "image": foto}
            if not bebida["drink"]:
                raise ErroNegocio("Escreva o nome da bebida.")
        titulo = p.get("title") if p.get("title") in TITULOS_REI else _txt(p.get("title"), 30)
        return {**bebida, "title": titulo if len(titulo) >= 2 else "rei", "by": user["name"]}
    return _homenagem(estado, p, "kings", "do cliente", novo) or f"{_txt(p.get('name'), 40)} é destaque na TV! 👑"


# ---------------------------------------------------------------------------
# Comissão: igual para todos ou individual por vendedor
# ---------------------------------------------------------------------------
def acao_comissao_config(estado: Dict, p: Dict, user: Dict) -> str:
    modo = "unica" if p.get("mode") == "unica" else "individual"
    pct = max(0.0, min(100.0, _num(p.get("percent"))))
    estado.setdefault("settings", {})["commission"] = {"mode": modo, "percent": pct}
    return "Comissão igual para todos os vendedores." if modo == "unica" else "Comissão individual: cada vendedor tem o seu percentual (em IAM > Usuários)."


# ---------------------------------------------------------------------------
# Chat de pedidos do cliente (nome + mesa -> pedido -> atendente leva e cobra)
# ---------------------------------------------------------------------------
MAX_CHATS = 300
MAX_MSGS = 150


def _mesa_do_texto(estado: Dict, texto: str) -> str:
    texto = _txt(texto, 40)
    mesas = [t.get("id", "") for t in estado.get("tables", []) or []]
    if texto in mesas:
        return texto
    import re as _re
    nums = _re.findall(r"\d+", texto)
    if nums:
        alvo = int(nums[-1])
        for m in mesas:
            achados = _re.findall(r"\d+", m)
            if achados and int(achados[-1]) == alvo and ("camarote" in m.lower()) == ("camarote" in texto.lower()):
                return m
        return f"Mesa {alvo:02d}"
    return texto


def _msg(chat: Dict, quem: str, texto: str, **extra) -> Dict:
    chat["seq"] = int(chat.get("seq", 0)) + 1
    m = {"id": chat["seq"], "from": quem, "text": texto, "at": _agora(), **extra}
    chat["messages"].append(m)
    del chat["messages"][:-MAX_MSGS]
    chat["updatedAt"] = m["at"]
    return m


def _chat_publico(chat: Dict, desde: int = 0) -> Dict:
    return {"id": chat["id"], "name": chat["name"], "table": chat["table"], "status": chat["status"],
            "messages": [m for m in chat["messages"] if m["id"] > desde]}


def _chat_req(estado: Dict, cid: str, token: str) -> Dict:
    chat = next((c for c in estado.get("chats", []) if c.get("id") == cid), None)
    if not chat or not token or chat.get("token") != token:
        raise ErroNegocio("Conversa não encontrada. Comece uma nova.")
    return chat


PAGAMENTOS_ENTREGA = ("PIX", "Cartão na entrega", "Dinheiro")


def _brl(v: Any) -> str:
    return "R$ " + f"{_num(v):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def chat_iniciar(estado: Dict, p: Dict) -> Dict:
    nome = _txt(p.get("name"), 40)
    entrega = None
    if p.get("mode") == "entrega":
        # pedido para entrega (botão do WhatsApp no site): endereço e WhatsApp para o retorno
        fone = _re_ids.sub(r"\D", "", str(p.get("phone") or ""))[:13]
        endereco, ref = _txt(p.get("address"), 200), _txt(p.get("reference"), 120)
        if not nome or len(fone) < 10 or len(endereco) < 8:
            raise ErroNegocio("Informe o seu nome, o WhatsApp com DDD e o endereço de entrega.")
        entrega, mesa = {"phone": fone, "address": endereco, "reference": ref}, "Entrega"
    else:
        mesa = _mesa_do_texto(estado, p.get("table"))
    if not nome or not mesa:
        raise ErroNegocio("Informe o seu nome e o número da mesa.")
    limite = datetime.now().timestamp() - 2 * 86400
    estado["chats"] = [c for c in estado.get("chats", [])
                       if datetime.strptime(c.get("updatedAt", _agora())[:19], "%Y-%m-%dT%H:%M:%S").timestamp() > limite][-MAX_CHATS:]
    chat = {"id": _id("CHAT"), "token": secrets.token_urlsafe(18), "name": nome, "table": mesa, "status": "aberto",
            "createdAt": _agora(), "updatedAt": _agora(), "messages": [], "orderIds": [], "unreadStaff": 0, "seq": 0}
    estado["chats"].append(chat)
    if entrega:
        chat["delivery"] = entrega
        _msg(chat, "bot", f"Olá, {nome}! Pedido para entrega em {entrega['address']}. Escreva o que deseja, do seu jeito, "
                          "ou toque em Ver cardápio. Depois que você enviar o pedido, calculamos a taxa de entrega e avisamos aqui.")
        return {"chatId": chat["id"], "token": chat["token"], "chat": _chat_publico(chat)}
    _msg(chat, "bot", f"Olá, {nome}! Você está na {mesa}. Escreva o que deseja, do seu jeito — por exemplo: "
                      f"\"2 caipirinhas e uma batata\" ou \"mais um balde de cerveja\". Para chamar o atendente, escreva \"garçom\"; para pedir a conta, \"conta\".")
    return {"chatId": chat["id"], "token": chat["token"], "chat": _chat_publico(chat)}


def chat_enviar(estado: Dict, p: Dict) -> Dict:
    chat = _chat_req(estado, p.get("chatId"), p.get("token"))
    if chat["status"] != "aberto":
        raise ErroNegocio("Esta conversa foi encerrada. Comece uma nova.")
    texto = _txt(p.get("text"), 300)
    if not texto:
        raise ErroNegocio("Escreva uma mensagem.")
    desde = int(p.get("since") or 0)
    _msg(chat, "cliente", texto)
    chat["unreadStaff"] = int(chat.get("unreadStaff", 0)) + 1

    marcar_esgotados(estado)
    itens_ativos = [i for i in estado.get("menuItems", []) if i.get("available", True) is not False and not i.get("soldOut")]
    cats = {c["id"]: c.get("name", "") for c in estado.get("categories", [])}
    ja = []
    for o in estado.get("orders", []):
        if o.get("id") in chat["orderIds"] or (not chat.get("delivery") and o.get("tableId") == chat["table"] and o.get("paymentStatus") != "pago"):
            ja += [ln.get("itemId") for ln in o.get("items", [])]
    r = chat_pedido.interpretar(texto, itens_ativos, cats, ja)

    if r["intent"] and chat.get("delivery"):
        # entrega não tem mesa: a mensagem vai para a equipe no chat
        _msg(chat, "bot", "Sua mensagem foi enviada para a equipe. Já te respondemos por aqui.")
    elif r["intent"]:
        tipo, motivo = r["intent"]
        estado.setdefault("waiterCalls", []).insert(0, {
            "id": _id("CALL"), "tableId": chat["table"], "type": tipo, "status": "pendente",
            "message": f"{motivo} — {chat['name']}", "customerName": chat["name"], "createdAt": _agora()[11:16],
            "ts": _agora(), "chatId": chat["id"]})
        respostas = {"conta": "Pedido de conta enviado! O atendente já vai até a sua mesa para fazer a cobrança.",
                     "garcom": "Já chamei o atendente para a sua mesa.",
                     "carvao": "Pedido de troca de carvão enviado para a tabacaria."}
        _msg(chat, "bot", respostas.get(tipo, "Avisei o atendente."))
    else:
        partes = []
        if r["items"]:
            total = sum(_num(i["price"]) * i["qty"] for i in r["items"])
            lista = "; ".join(f"{i['qty']}x {i['name']}" for i in r["items"])
            total_txt = f"{total:.2f}".replace(".", ",")
            partes.append(("proposal", f"Entendi: {lista} — total R$ {total_txt}. Posso enviar o pedido?"))
        if r["ambiguous"]:
            partes.append(("options", "Qual destes você quer?"))
        if r["unknown"] and not r["items"] and not r["ambiguous"]:
            partes.append(("text", f"Não encontrei \"{', '.join(r['unknown'])}\" no cardápio. Tente outro nome ou toque em Ver cardápio."))
        elif r["unknown"]:
            partes.append(("text", f"Não encontrei: {', '.join(r['unknown'])}."))
        for tipo, txt in partes:
            if tipo == "proposal":
                _msg(chat, "bot", txt, proposal=r["items"])
            elif tipo == "options":
                _msg(chat, "bot", txt, options=r["ambiguous"])
            else:
                _msg(chat, "bot", txt)
        if not partes:
            _msg(chat, "bot", "Recebido! Se for um pedido, escreva o nome do produto e a quantidade.")
    return {"chat": _chat_publico(chat, desde)}


def chat_confirmar(estado: Dict, p: Dict) -> Dict:
    chat = _chat_req(estado, p.get("chatId"), p.get("token"))
    if chat["status"] != "aberto":
        raise ErroNegocio("Esta conversa foi encerrada.")
    desde = int(p.get("since") or 0)
    linhas = [{"itemId": i.get("itemId"), "qty": i.get("qty"), "notes": i.get("notes", "")} for i in (p.get("items") or [])[:20]]
    entrega = chat.get("delivery")
    if entrega:
        pag = p.get("payment") if p.get("payment") in PAGAMENTOS_ENTREGA else ""
        if not pag:
            raise ErroNegocio("Escolha a forma de pagamento.")
        troco = 0.0
        if pag == "Dinheiro" and not p.get("noChange"):
            troco = round(_num(p.get("changeFor")), 2)
            if troco <= 0:
                raise ErroNegocio("Diga para quanto precisa de troco, ou marque que não precisa.")
    oid = _novo_id_pedido(estado)
    base = _montar_pedido(estado, linhas, None, oid, publico=True)
    taxa = 0.0      # o cliente vê só o que comprou; a taxa de serviço é colocada pelo bar no pedido
    agora = _agora()
    if entrega:
        if pag == "Dinheiro" and troco and troco < base["subtotal"]:
            raise ErroNegocio(f"O valor para troco precisa ser maior que o total dos itens ({_brl(base['subtotal'])}).")
        pedido = {"id": oid, "tableId": "Entrega", "customerName": chat["name"], "source": "Entrega (site)",
                  "paymentMethod": pag, "paymentStatus": "pendente", "orderStatus": "recebido",
                  "createdAt": agora.replace("T", " ")[:16], "ts": agora, "serviceFee": 0.0, "deliveryFee": 0.0,
                  "total": base["subtotal"], "sellerId": "", "sellerName": "", "chatId": chat["id"],
                  "delivery": {**entrega, "payment": pag, "changeFor": troco, "noChange": pag == "Dinheiro" and not troco,
                               "status": "aguardando_taxa"}, **base}
        estado["orders"].insert(0, pedido)
        chat["orderIds"].append(oid)
        _msg(chat, "bot", f"Pedido {oid} recebido! Itens: {_brl(base['subtotal'])}. Agora vamos calcular a taxa de entrega "
                          f"para {entrega['address']} e te avisamos aqui em instantes.", orderId=oid)
        chat["unreadStaff"] = int(chat.get("unreadStaff", 0)) + 1
        return {"chat": _chat_publico(chat, desde)}
    pedido = {"id": oid, "tableId": chat["table"], "customerName": chat["name"], "source": "Chat do cliente",
              "paymentMethod": "A cobrar na mesa", "paymentStatus": "pendente", "orderStatus": "recebido",
              "createdAt": agora.replace("T", " ")[:16], "ts": agora, "serviceFee": taxa,
              "total": round(base["subtotal"] + taxa, 2), "sellerId": "", "sellerName": "", "chatId": chat["id"], **base}
    estado["orders"].insert(0, pedido)
    chat["orderIds"].append(oid)
    mesa = next((t for t in estado.get("tables", []) if t.get("id") == chat["table"]), None)
    if mesa:
        mesa["status"] = "ocupada"
    total_txt = f"{pedido['total']:.2f}".replace(".", ",")
    _msg(chat, "bot", f"Pedido {oid} enviado! Total R$ {total_txt}. O atendente leva até a {chat['table']} e faz a cobrança.", orderId=oid)
    chat["unreadStaff"] = int(chat.get("unreadStaff", 0)) + 1
    return {"chat": _chat_publico(chat, desde)}


def chat_buscar(estado: Dict, p: Dict) -> Dict:
    chat = _chat_req(estado, p.get("chatId"), p.get("token"))
    return {"chat": _chat_publico(chat, int(p.get("since") or 0))}


def acao_chat_responder(estado: Dict, p: Dict, user: Dict) -> str:
    chat = next((c for c in estado.get("chats", []) if c.get("id") == p.get("chatId")), None)
    if not chat:
        raise ErroNegocio("Conversa não encontrada.")
    texto = _txt(p.get("text"), 400)
    if texto:
        _msg(chat, "atendente", texto, userName=user["name"])
    chat["unreadStaff"] = 0
    if p.get("close"):
        chat["status"] = "encerrado"
        _msg(chat, "bot", "Atendimento encerrado. Obrigado e volte sempre!")
        return "Conversa encerrada."
    return "Mensagem enviada." if texto else "Conversa marcada como lida."


# ---------------------------------------------------------------------------
# IAM: tablets / dispositivos
# ---------------------------------------------------------------------------
_presenca: Dict[str, Dict] = {}  # deviceId -> {lastSeen, view, userName, cart, ip}


def dispositivo_registrar(estado: Dict, p: Dict, ip: str) -> Dict:
    devices = estado["iam"]["devices"]
    pendentes = [d for d in devices if d.get("status") == "pendente"]
    if len(pendentes) >= 30:
        raise ErroNegocio("Há tablets demais aguardando liberação no IAM.")
    nome = _txt(p.get("name"), 40) or f"Tablet {len(devices) + 1:02d}"
    dev = {"id": _id("TAB"), "key": secrets.token_urlsafe(24), "name": nome, "status": "pendente", "mode": "mesa",
           "table": _mesa_do_texto(estado, p.get("table")) if p.get("table") else "", "blocked": False,
           "createdAt": _agora(), "registeredIp": ip}
    devices.append(dev)
    return {"deviceId": dev["id"], "key": dev["key"]}


def dispositivo_ping(estado: Dict, p: Dict, user: Optional[Dict], ip: str) -> Dict:
    dev = next((d for d in estado["iam"]["devices"] if d.get("id") == p.get("deviceId")), None)
    if not dev or dev.get("key") != p.get("key"):
        return {"ok": False, "status": "desconhecido"}
    _presenca[dev["id"]] = {
        "lastSeen": int(_time.time() * 1000), "view": _txt(p.get("view"), 20), "ip": ip,
        "userId": (user or {}).get("id", ""), "userName": (user or {}).get("name", ""),
        "table": _txt(p.get("table"), 40), "cart": int(_num(p.get("cart"))),
    }
    return {"ok": True, "status": dev["status"], "name": dev["name"], "mode": dev["mode"],
            "table": dev.get("table", ""), "blocked": bool(dev.get("blocked"))}


def presenca_dispositivos() -> Dict[str, Dict]:
    return dict(_presenca)


def acao_dispositivo_salvar(estado: Dict, p: Dict, user: Dict) -> str:
    dev = next((d for d in estado["iam"]["devices"] if d.get("id") == p.get("id")), None)
    if not dev:
        raise ErroNegocio("Tablet não encontrado.")
    dev["name"] = _txt(p.get("name"), 40) or dev["name"]
    dev["mode"] = p.get("mode") if p.get("mode") in ("mesa", "garcom", "caixa") else "mesa"
    dev["table"] = _txt(p.get("table"), 40)
    dev["blocked"] = bool(p.get("blocked"))
    if p.get("approve") or dev["status"] == "pendente" and p.get("status") == "ativo":
        dev["status"] = "ativo"
    return "Tablet atualizado."


def acao_dispositivo_liberar(estado: Dict, p: Dict, user: Dict) -> str:
    """Chave do tablet: ligada = aceito (pode usar), desligada = revogado (fica bloqueado)."""
    dev = next((d for d in estado["iam"]["devices"] if d.get("id") == p.get("id")), None)
    if not dev:
        raise ErroNegocio("Tablet não encontrado.")
    dev["status"], dev["blocked"] = "ativo", not p.get("on")
    return f"{dev['name']} {'liberado' if p.get('on') else 'bloqueado: acesso revogado'}."


def acao_dispositivo_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    estado["iam"]["devices"] = [d for d in estado["iam"]["devices"] if d.get("id") != p.get("id")]
    _presenca.pop(p.get("id"), None)
    return "Tablet removido. Ele precisará ser configurado de novo."


# ---------------------------------------------------------------------------
# Registro das ações: nome -> (módulo, nível mínimo, função)
# ---------------------------------------------------------------------------
ACOES: Dict[str, Tuple[str, str, Callable]] = {
    "nota_salvar": ("recebimento", "use", acao_nota_salvar),
    "nota_excluir": ("recebimento", "use", acao_nota_excluir),
    "nota_analisar": ("aprovacoes", "use", acao_nota_analisar),
    "produto_salvar": ("estoque", "edit", acao_produto_salvar),
    "estoque_seguranca": ("estoque", "edit", acao_estoque_seguranca),
    "produto_excluir": ("estoque", "edit", acao_produto_excluir),
    "estoque_transferir": ("estoque", "use", acao_transferir),
    "estoque_ajustar": ("estoque", "edit", acao_ajustar),
    "preco_salvar": ("produtos", "edit", acao_preco_salvar),
    "venda_criar": ("vendas", "use", acao_venda_criar),
    "pedido_atualizar": ("vendas", "use", acao_pedido_atualizar),
    "chamado_resolver": ("vendas", "use", acao_chamado_resolver),
    "chamado_direcionar": ("vendas", "use", acao_chamado_direcionar),
    "entrega_taxa": ("vendas", "use", acao_entrega_taxa),
    "despesa_salvar": ("financeiro", "edit", acao_despesa_salvar),
    "despesa_excluir": ("financeiro", "edit", acao_despesa_excluir),
    "funcionario_salvar": ("financeiro", "edit", acao_funcionario_salvar),
    "funcionario_excluir": ("financeiro", "edit", acao_funcionario_excluir),
    "comissao_config": ("comissoes", "edit", acao_comissao_config),
    "pc_salvar": ("estoque", "edit", acao_pc_salvar),
    "item_disponibilidade": ("produtos", "use", acao_item_disponibilidade),
    "itens_disponibilidade": ("produtos", "use", acao_itens_disponibilidade),
    "item_foto": ("produtos", "use", acao_item_foto),
    "item_editar": ("produtos", "edit", acao_item_editar),
    "item_preco": ("produtos", "edit", acao_item_preco),
    "bebida_salvar": ("produtos", "edit", acao_bebida_salvar),
    "bebida_excluir": ("produtos", "edit", acao_bebida_excluir),
    "categoria_visivel": ("produtos", "use", acao_categoria_visivel),
    "categoria_salvar": ("produtos", "edit", acao_categoria_salvar),
    "categoria_frase": ("produtos", "edit", acao_categoria_frase),
    "categoria_mover": ("produtos", "edit", acao_categoria_mover),
    "categoria_excluir": ("produtos", "edit", acao_categoria_excluir),
    "item_excluir": ("produtos", "edit", acao_item_excluir),
    "item_do_produto": ("produtos", "edit", acao_item_do_produto),
    "inv_iniciar": ("estoque", "edit", acao_inv_iniciar),
    "inv_contar": ("estoque", "use", acao_inv_contar),
    "inv_finalizar": ("estoque", "edit", acao_inv_finalizar),
    "inv_cancelar": ("estoque", "edit", acao_inv_cancelar),
    "tv_config": ("tv", "edit", acao_tv_config),
    "tv_chamar": ("tv", "use", acao_tv_chamar),
    "tv_propaganda_modo": ("tv", "use", acao_tv_propaganda_modo),
    "tv_propaganda": ("tv", "edit", acao_tv_propaganda),
    "tv_conectar": ("tv", "use", musica.acao_parear),
    "tv_aniversario": ("tv", "use", acao_tv_aniversario),
    "tv_rei": ("tv", "use", acao_tv_rei),
    "musica_proxima": ("tv", "view", musica.acao_proxima),
    "musica_remover": ("tv", "use", musica.acao_remover),
    "musica_limpar": ("tv", "use", musica.acao_limpar),
    "musica_config": ("tv", "edit", musica.acao_config),
    "musica_aprovar": ("tv", "use", musica.acao_aprovar),
    "musica_desbloquear": ("tv", "edit", musica.acao_desbloquear),
    "tv_link_novo": ("tv", "edit", musica.acao_link_novo),
    "musica_biblioteca": ("tv", "use", musica.acao_biblioteca),
    "musica_frente": ("tv", "use", musica.acao_frente),
    "musica_tocar_agora": ("tv", "use", musica.acao_tocar_agora),
    "musica_adicionar": ("tv", "use", musica.acao_adicionar),
    "musica_sequencia": ("tv", "use", musica.acao_sequencia),
    "pc_status": ("estoque", "edit", acao_pc_status),
    "pc_excluir": ("estoque", "edit", acao_pc_excluir),
    "chat_responder": ("vendas", "use", acao_chat_responder),
    "dispositivo_salvar": ("usuarios", "edit", acao_dispositivo_salvar),
    "dispositivo_liberar": ("usuarios", "edit", acao_dispositivo_liberar),
    "dispositivo_excluir": ("usuarios", "edit", acao_dispositivo_excluir),
}


def executar(estado: Dict, nome: str, payload: Dict, user: Dict) -> str:
    import gestao
    acoes = {**ACOES, **gestao.ACOES}
    if nome not in acoes:
        raise ErroNegocio("Ação desconhecida.")
    modulo, minimo, funcao = acoes[nome]
    if not auth.pode(user, modulo, minimo):
        raise PermissionError("Seu perfil não tem permissão para esta ação.")
    garantir_erp(estado)
    msg = funcao(estado, payload or {}, user)
    try:
        gestao.registrar(estado, user, nome, msg, payload or {})
    except Exception:  # o registro nunca impede a operação
        pass
    return msg


# ---------------------------------------------------------------------------
# O que cada usuário pode receber do estado
# ---------------------------------------------------------------------------
def estado_para_usuario(estado: Dict, user: Dict) -> Dict:
    e = copy.deepcopy(estado)
    marcar_esgotados(e)
    for c in e.get("chats", []) or []:
        c.pop("token", None)
    for c in e.get("waiterCalls", []) or []:
        c.pop("secret", None)
    for d in (e.get("iam") or {}).get("devices", []) or []:
        d.pop("key", None)
    if user.get("isAdmin"):
        return e
    pode = lambda m, n="view": auth.pode(user, m, n)  # noqa: E731

    cfg = e.get("settings", {})
    cfg.pop("adminPin", None)
    if not pode("redes", "edit"):
        ig = cfg.get("instagramConfig") or {}
        for k in ("accessToken", "igUserId", "webhookUrl"):
            ig.pop(k, None)
    if not pode("site", "edit"):
        (e.get("home") or {}).pop("facebookConfig", None)

    ve_custos = any(pode(m) for m in ("produtos", "estoque", "financeiro", "aprovacoes"))
    if not ve_custos:
        for it in e.get("menuItems", []):
            it.pop("costPrice", None)

    if not pode("financeiro"):
        e["fixedExpenses"], e["employees"], e["purchases"] = [], [], []
        e["historicalRevenueAdjustment"] = {}

    erp = e.get("erp") or {}
    if not (pode("estoque") or pode("recebimento") or pode("aprovacoes") or pode("produtos")):
        erp["products"] = [{"id": p["id"], "name": p["name"]} for p in erp.get("products", [])]
    if not (pode("recebimento") or pode("aprovacoes") or pode("financeiro")):
        erp["receipts"] = []
    if not pode("estoque"):
        erp["movements"] = []
    if not pode("estoque"):
        erp["inventories"] = []
    if not pode("tv"):
        e["tv"] = {}
    if not (pode("estoque") or pode("recebimento") or pode("aprovacoes") or pode("financeiro")):
        erp["purchaseOrders"] = []
        erp["suppliers"] = {}

    if pode("vendas", "edit") or pode("comissoes") or pode("financeiro") or pode("tv") or pode("caixa", "use") or pode("vendas", "view") and not pode("vendas", "use"):
        pass  # vê todos os pedidos
    elif pode("vendas", "use"):
        e["orders"] = [o for o in e.get("orders", [])
                       if o.get("sellerId") == user["id"] or (not o.get("sellerId") and o.get("paymentStatus") != "pago")]
    else:
        e["orders"] = []
    if not pode("vendas", "use"):
        e["waiterCalls"] = []
        e["chats"] = []
    if not pode("usuarios"):
        e["iam"] = {"devices": []}
    if not pode("financeiro"):
        for k in ("payroll", "advances", "expensePayments"):
            erp[k] = []
    if not pode("usuarios"):
        erp["audit"] = []
    if not (pode("caixa") or pode("financeiro")):
        erp["cashSessions"] = []
    elif not (pode("caixa", "edit") or pode("financeiro")):
        # o operador de caixa vê o caixa aberto e os que ele mesmo fechou
        erp["cashSessions"] = [c for c in erp.get("cashSessions", [])
                               if c.get("status") == "aberto" or c.get("openedById") == user["id"]][:30]
    if not ve_custos:
        for o in e.get("orders", []):
            o.pop("costTotal", None)
            for ln in o.get("items", []):
                ln.pop("costPrice", None)
    return e


def _so_o_que_mudou(estado: Dict, cliente: Dict, mudou: Dict) -> Dict:
    """Junta ao estado atual só o que a pessoa mexeu naquele aparelho. Uma tela aberta há horas
    não desfaz o que outro aparelho mudou (foto, preço ou item novo)."""
    saida = dict(cliente)
    for parte in ("settings", "home"):
        chaves = mudou.get(parte) if isinstance(mudou.get(parte), list) else []
        novo = cliente.get(parte)
        saida.pop(parte, None)
        if chaves and isinstance(novo, dict):
            junto = dict(estado.get(parte) or {})
            for k in chaves:
                if k in novo:
                    junto[k] = novo[k]
                else:
                    junto.pop(k, None)
            saida[parte] = junto
    for parte in ("categories", "menuItems", "socialPosts", "tables"):
        m = mudou.get(parte) if isinstance(mudou.get(parte), dict) else {}
        mexidos, tirados = set(m.get("ids") or []), set(m.get("removed") or [])
        lista = cliente.get(parte)
        saida.pop(parte, None)
        if not isinstance(lista, list) or not (mexidos or tirados or m.get("order")):
            continue
        atuais = {i.get("id"): i for i in estado.get(parte) or [] if i.get("id") not in tirados}
        dele = {i.get("id"): i for i in lista if isinstance(i, dict)}
        escolhe = lambda i: dele[i] if i in mexidos and i in dele else atuais[i]  # noqa: E731
        ordem = [i for i in dele if i in atuais or i in mexidos] if m.get("order") else []
        ordem += [i for i in atuais if i not in set(ordem)]
        saida[parte] = [escolhe(i) for i in ordem]
    return saida


def mesclar_estado_do_cliente(estado: Dict, cliente: Dict, user: Dict, mudou: Optional[Dict] = None) -> List[str]:
    """Aplica do estado enviado pelo navegador apenas as partes que o usuário pode editar
    (site, redes, mesas, configurações). Estoque, vendas e financeiro só mudam por ações."""
    aplicadas = []
    pode = lambda m: auth.pode(user, m, "edit")  # noqa: E731
    if isinstance(mudou, dict):
        cliente = _so_o_que_mudou(estado, cliente, mudou)
    elif isinstance(cliente.get("menuItems"), list):
        # Página aberta antes desta versão: não apaga item nem foto que ela não conhece
        dele = {i.get("id"): i for i in cliente["menuItems"] if isinstance(i, dict)}
        for i in estado.get("menuItems") or []:
            if i.get("id") not in dele:
                cliente["menuItems"].append(i)
            elif i.get("image") and not dele[i["id"]].get("image"):
                dele[i["id"]]["image"] = i["image"]
    if pode("config") and isinstance(cliente.get("settings"), dict):
        novo = dict(cliente["settings"])
        antigo = estado.get("settings", {})
        if not pode("redes"):
            novo["instagramConfig"] = antigo.get("instagramConfig", {})
            novo["instagram"] = antigo.get("instagram", novo.get("instagram"))
        novo.setdefault("adminPin", antigo.get("adminPin"))
        estado["settings"] = novo
        aplicadas.append("settings")
    elif pode("redes") and isinstance(cliente.get("settings"), dict):
        estado.setdefault("settings", {})["instagramConfig"] = cliente["settings"].get("instagramConfig", {})
        estado["settings"]["instagram"] = cliente["settings"].get("instagram", estado["settings"].get("instagram"))
        aplicadas.append("settings.instagram")
    if pode("site"):
        if isinstance(cliente.get("home"), dict):
            home = dict(cliente["home"])
            if "facebookConfig" not in home:
                home["facebookConfig"] = (estado.get("home") or {}).get("facebookConfig", {})
            estado["home"] = home
            aplicadas.append("home")
        if isinstance(cliente.get("categories"), list):
            estado["categories"] = cliente["categories"]
            aplicadas.append("categories")
        if isinstance(cliente.get("menuItems"), list):
            antigos = {i.get("id"): i for i in estado.get("menuItems", [])}
            novos = []
            for it in cliente["menuItems"]:
                if not isinstance(it, dict):
                    continue
                anterior = antigos.get(it.get("id"), {})
                # Ficha técnica, custo e margem pertencem ao módulo Produtos & Preços
                for chave in ("composition", "targetMarkup", "extraCost", "costPrice", "available"):
                    if chave in anterior:
                        it[chave] = anterior[chave]
                novos.append(it)
            estado["menuItems"] = novos
            for it in novos:        # item novo ligado: a categoria dele aparece no site
                if it.get("id") not in antigos and it.get("available") is not False:
                    _mostrar_categoria(estado, it.get("categoryId"))
            aplicadas.append("menuItems")
    if pode("redes") and isinstance(cliente.get("socialPosts"), list):
        estado["socialPosts"] = cliente["socialPosts"]
        aplicadas.append("socialPosts")
    if pode("mesas") and isinstance(cliente.get("tables"), list):
        estado["tables"] = cliente["tables"]
        aplicadas.append("tables")
    return aplicadas
