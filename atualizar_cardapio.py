# -*- coding: utf-8 -*-
"""
Aplica a TABELA DE PREÇOS do Imperador Lounge Bar ao cardápio.

- Deixa ativos somente os itens da tabela abaixo (site, cardápio QR, tablet e chat).
- Os demais itens continuam cadastrados, mas DESATIVADOS: para voltar a vender,
  ligue "No cardápio" em Painel > Produtos & preços.
- Pode ser executado mais de uma vez (atualiza preços e textos).

Uso (pelo próprio sistema, com login de administrador — recomendado):
    python atualizar_cardapio.py --site https://SEU-DOMINIO.up.railway.app
    python atualizar_cardapio.py --site http://localhost:3000

Uso direto no banco local (SQLite), com o sistema local DESLIGADO ou parado:
    python atualizar_cardapio.py --local
"""

import argparse
import copy
import getpass
import json
import sys
import urllib.error
import urllib.request

COMBO_ACOMPANHA = "Garrafa + 5 Red Bull + 5 gelos de coco (saquinho) + 1 saco de gelo (opcional)"

CATEGORIAS = [
    {"id": "combos", "name": "Combos", "icon": "🍾", "order": 1,
     "description": f"Todo combo acompanha 5 Red Bull, 5 gelos de coco (saquinho) e 1 saco de gelo (opcional)."},
    {"id": "doses", "name": "Doses", "icon": "🍹", "order": 2,
     "description": "Doses de gin, whiskey e vodka."},
    {"id": "cervejas", "name": "Cervejas & Baldes", "icon": "🍺", "order": 3,
     "description": "Cerveja lata 269ml, long necks e balde com 10 latas."},
    {"id": "tabacaria", "name": "Narguilé", "icon": "💨", "order": 4,
     "description": "Rosh de narguilé."},
    {"id": "bebidas", "name": "Água & Energéticos", "icon": "⚡", "order": 5,
     "description": "Água mineral, Red Bull e Monster."},
]

# (id, categoria, nome, descrição, preço, selo, item antigo de onde vem a foto)
ITENS = [
    ("imp-combo-beefeater", "combos", "Combo Beefeater Gin", COMBO_ACOMPANHA, 220.00, "Combo", "item-combo-tanqueray"),
    ("imp-combo-jack", "combos", "Combo Jack Daniel's Tradicional", COMBO_ACOMPANHA, 240.00, "Combo", "item-combo-jack-daniels"),
    ("imp-combo-absolut", "combos", "Combo Absolut Vodka", COMBO_ACOMPANHA, 210.00, "Combo", "item-combo-absolut"),
    ("imp-combo-tanqueray", "combos", "Combo Tanqueray Gin", COMBO_ACOMPANHA, 230.00, "Combo", "item-combo-tanqueray"),
    ("imp-dose-beefeater", "doses", "Dose Beefeater Gin", "Dose de gin Beefeater.", 45.00, "", "item-drink-gin-tropical"),
    ("imp-dose-jack", "doses", "Dose Jack Daniel's Tradicional", "Dose de whiskey Jack Daniel's Tradicional.", 50.00, "", "item-combo-jack-daniels"),
    ("imp-dose-absolut", "doses", "Dose Absolut Vodka", "Dose de vodka Absolut.", 40.00, "", "item-combo-absolut"),
    ("imp-dose-tanqueray", "doses", "Dose Tanqueray Gin", "Dose de gin Tanqueray.", 45.00, "", "item-drink-gin-tropical"),
    ("imp-cerveja-lata", "cervejas", "Cerveja Lata 269ml", "Cerveja em lata 269ml.", 6.00, "", "item-cerveja-original-600"),
    ("imp-corona", "cervejas", "Cerveja Corona Long Neck", "Corona Extra long neck.", 10.00, "", "item-balde-corona-6"),
    ("imp-heineken", "cervejas", "Cerveja Heineken Long Neck", "Heineken long neck.", 10.00, "", "item-heineken-avulsa"),
    ("imp-balde-cerveja", "cervejas", "Balde de Cerveja (10 latas 269ml)", "Balde com 10 latas de cerveja 269ml no gelo.", 55.00, "Promoção", "item-balde-heineken-6"),
    ("imp-rosh", "tabacaria", "Rosh Narguilé", "Rosh de narguilé.", 20.00, "", "item-sessao-simples"),
    ("imp-agua", "bebidas", "Água Mineral", "Água mineral.", 5.00, "", "item-agua-refri"),
    ("imp-redbull", "bebidas", "Red Bull (Tradicional / Sabores)", "Energético Red Bull, tradicional ou sabores.", 12.00, "", "item-redbull-lata"),
    ("imp-monster", "bebidas", "Monster (Tradicional / Sabores)", "Energético Monster, tradicional ou sabores.", 10.00, "", "item-redbull-lata"),
]
IDS_NOVOS = {i[0] for i in ITENS}
VERSAO_FOTOS = 2  # aumente ao gerar fotos novas (evita o navegador mostrar a foto antiga)


INSTAGRAM = "@imperador_loungebar__"
INSTAGRAM_URL = "https://www.instagram.com/imperador_loungebar__/"


def aplicar_instagram(estado: dict) -> None:
    """Perfil oficial do Instagram: @ do site, link do perfil e botão 'Seguir no Instagram'."""
    s = estado.setdefault("settings", {})
    s["instagram"] = INSTAGRAM
    s.setdefault("instagramConfig", {})["profileUrl"] = INSTAGRAM_URL
    home = estado.get("home")
    if isinstance(home, dict) and isinstance(home.get("links"), dict) and "instagram" in home["links"]:
        home["links"]["instagram"] = INSTAGRAM_URL


def aplicar(estado: dict) -> dict:
    """Altera o estado: categorias e itens da tabela ativos, demais itens desativados."""
    aplicar_instagram(estado)
    cats = estado.setdefault("categories", [])
    por_id = {c.get("id"): c for c in cats}
    novos_ids = {c["id"] for c in CATEGORIAS}
    for nova in CATEGORIAS:
        if nova["id"] in por_id:
            por_id[nova["id"]].update({k: v for k, v in nova.items() if k != "id"})
        else:
            cats.append(dict(nova))
    # categorias antigas vão para o fim (aparecem de novo se tiverem itens ativos)
    for c in cats:
        if c.get("id") not in novos_ids and int(c.get("order") or 0) < 100:
            c["order"] = 100 + int(c.get("order") or 0)
    cats.sort(key=lambda c: int(c.get("order") or 0))

    itens = estado.setdefault("menuItems", [])
    fotos = {i.get("id"): i.get("image", "") for i in itens}
    existentes = {i.get("id"): i for i in itens}
    for item in itens:
        if item.get("id") not in IDS_NOVOS:
            item["available"] = False
    novos = []
    for iid, cat, nome, desc, preco, selo, foto_de in ITENS:
        base = existentes.get(iid) or {"id": iid, "image": fotos.get(foto_de, ""), "targetMarkup": 100}
        base.update({"categoryId": cat, "name": nome, "description": desc, "price": preco,
                     "badge": selo, "available": True})
        # foto própria do item (public/cardapio); mantém foto enviada pelo painel (/uploads/...)
        if not str(base.get("image") or "").startswith("/uploads/"):
            base["image"] = f"/cardapio/{iid}.jpg?v={VERSAO_FOTOS}"
        base.pop("oldPrice", None)
        novos.append(base)
    estado["menuItems"] = novos + [i for i in itens if i.get("id") not in IDS_NOVOS]
    return estado


# ---------------------------------------------------------------------------
# Pelo sistema (API com login): funciona no Railway com o servidor rodando
# ---------------------------------------------------------------------------
def chamar(site, caminho, corpo=None, token=None):
    req = urllib.request.Request(site.rstrip("/") + caminho, method="POST" if corpo is not None else "GET",
                                 data=json.dumps(corpo).encode("utf-8") if corpo is not None else None)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read()).get("error")
        except Exception:
            msg = str(e)
        raise SystemExit(f"Erro {e.code}: {msg}")


def via_site(site, usuario, senha):
    login = chamar(site, "/api/login", {"username": usuario, "password": senha})
    token = login["token"]
    if login.get("user", {}).get("mustChange"):
        print("Aviso: este usuário ainda está com a senha provisória; troque-a no painel.")
    atual = chamar(site, "/api/state", token=token)
    if not atual.get("authenticated"):
        raise SystemExit("Não foi possível entrar como administrador.")
    estado = aplicar(copy.deepcopy(atual["state"]))
    r = chamar(site, "/api/state", {"state": estado}, token)
    if "menuItems" not in (r.get("applied") or []):
        raise SystemExit("O usuário não tem permissão para editar o cardápio (Site & cardápio: Editar).")
    # A disponibilidade de itens já existentes é alterada pela ação própria
    depois = chamar(site, "/api/state", token=token)["state"]
    mudou = 0
    for item in depois.get("menuItems", []):
        deve = item.get("id") in IDS_NOVOS
        if (item.get("available") is not False) != deve:
            chamar(site, "/api/erp/item_disponibilidade", {"menuItemId": item["id"], "available": deve}, token)
            mudou += 1
    final = chamar(site, "/api/state", token=token)["state"]
    return final, mudou


def via_local():
    import erp
    import storage
    st = storage.store()
    estado = st.carregar()
    if estado is None:
        raise SystemExit("Banco local vazio.")
    aplicar(estado)
    erp.garantir_erp(estado)
    if not st.salvar(estado):
        raise SystemExit("Falha ao gravar no banco local.")
    return estado, None


def main():
    ap = argparse.ArgumentParser(description="Aplica a tabela de preços do Imperador ao cardápio.")
    ap.add_argument("--site", help="endereço do sistema, ex.: https://seu-dominio.up.railway.app")
    ap.add_argument("--usuario", default="admin")
    ap.add_argument("--senha", help="(se omitida, é pedida sem aparecer na tela)")
    ap.add_argument("--local", action="store_true", help="gravar direto no banco local (sistema local parado)")
    args = ap.parse_args()
    if args.local:
        estado, _ = via_local()
    elif args.site:
        senha = args.senha or getpass.getpass(f"Senha de {args.usuario}: ")
        estado, mudou = via_site(args.site, args.usuario, senha)
        print(f"Disponibilidade alterada em {mudou} item(ns).")
    else:
        ap.print_help()
        return 2
    ativos = [i for i in estado.get("menuItems", []) if i.get("available") is not False]
    print(f"\nCardápio ativo ({len(ativos)} itens):")
    nomes_cat = {c["id"]: c["name"] for c in estado.get("categories", [])}
    for i in ativos:
        print(f"  {nomes_cat.get(i['categoryId'], i['categoryId']):<20} {i['name']:<40} R$ {i['price']:>7.2f}".replace(".", ","))
    print(f"Desativados (reative em Produtos & preços): {len(estado.get('menuItems', [])) - len(ativos)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
