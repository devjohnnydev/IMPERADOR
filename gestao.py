# -*- coding: utf-8 -*-
"""
Controles de gestão do Imperador Lounge Bar.

- Registro de atividades (auditoria): quem fez o quê e quando, em toda ação do painel.
- Folha de pagamento por mês: salário + bônus + comissão (vendedor vinculado) − vales do mês,
  com registro de quem pagou, quando e como. Estorno fica registrado (nada é apagado).
- Despesas fixas pagas mês a mês (o "pago" não vale para sempre).
- Caixa: abertura com fundo de troco, sangrias e fechamento conferindo o que foi contado
  com o que o sistema registrou em cada forma de pagamento.

As listas ficam em estado["erp"] (payroll, advances, expensePayments, cashSessions, audit).
"""
from datetime import datetime
from typing import Dict, List, Optional

import auth
import erp
from erp import ErroNegocio, _agora, _id, _num, _txt

MES = r"^\d{4}-\d{2}$"
FORMAS = ("dinheiro", "pix", "debito", "credito", "outros")
NOME_FORMA = {"dinheiro": "Dinheiro", "pix": "PIX", "debito": "Cartão de débito", "credito": "Cartão de crédito", "outros": "Outros"}


def _brl(v: float) -> str:
    return "R$ " + f"{v:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def _lista(estado: Dict, chave: str) -> List[Dict]:
    e = estado.setdefault("erp", {})
    if not isinstance(e.get(chave), list):
        e[chave] = []
    return e[chave]


def _mes(v) -> str:
    import re
    m = _txt(v, 7)
    if not re.fullmatch(MES, m):
        raise ErroNegocio("Mês inválido.")
    return m


def _dia_pedido(o: Dict) -> str:
    return str(o.get("ts") or o.get("createdAt") or "")[:10]


def _valido(o: Dict) -> bool:
    return o.get("orderStatus") != "cancelado"


# ---------------------------------------------------------------------------
# Registro de atividades
# ---------------------------------------------------------------------------
ROTULOS = {
    "tv_aniversario": "Aniversário na TV", "tv_rei": "Rei do Camarote na TV", "tv_conectar": "Conectou uma TV do salão",
    "nota_salvar": "Lançou/alterou nota de entrada", "nota_excluir": "Excluiu nota de entrada",
    "nota_analisar": "Analisou nota de entrada", "produto_salvar": "Salvou produto do estoque",
    "produto_excluir": "Excluiu produto do estoque", "estoque_transferir": "Transferiu estoque",
    "estoque_ajustar": "Ajustou estoque", "estoque_seguranca": "Alterou estoque de segurança",
    "preco_salvar": "Alterou preço/ficha técnica", "venda_criar": "Registrou venda",
    "pedido_atualizar": "Atualizou pedido", "despesa_salvar": "Salvou despesa fixa",
    "despesa_excluir": "Excluiu despesa fixa", "funcionario_salvar": "Salvou funcionário",
    "funcionario_excluir": "Excluiu funcionário", "comissao_config": "Alterou regra de comissão",
    "pc_salvar": "Salvou pedido de compra", "pc_status": "Mudou status do pedido de compra",
    "pc_excluir": "Excluiu pedido de compra", "item_disponibilidade": "Ligou/desligou item do cardápio",
    "itens_disponibilidade": "Ligou/desligou itens do cardápio", "item_foto": "Trocou foto de item",
    "item_editar": "Editou item do cardápio", "item_preco": "Mudou preço de item",
    "bebida_salvar": "Salvou dose/garrafa/combo de bebida", "bebida_excluir": "Excluiu bebida (dose, garrafa e combo)",
    "item_excluir": "Excluiu item do cardápio", "categoria_salvar": "Salvou seção do cardápio",
    "categoria_excluir": "Excluiu seção do cardápio", "inv_iniciar": "Iniciou inventário",
    "inv_finalizar": "Finalizou inventário", "inv_cancelar": "Cancelou inventário",
    "folha_pagar": "Pagou salário", "folha_estornar": "Estornou pagamento de salário",
    "folha_vale": "Lançou vale", "folha_vale_excluir": "Excluiu vale",
    "despesa_pagar": "Pagou despesa", "despesa_estornar": "Estornou pagamento de despesa",
    "caixa_abrir": "Abriu o caixa", "caixa_sangria": "Fez sangria do caixa", "caixa_fechar": "Fechou o caixa",
    "dispositivo_salvar": "Salvou tablet", "dispositivo_liberar": "Liberou/revogou tablet", "dispositivo_excluir": "Removeu tablet",
}
SILENCIOSAS = {"musica_proxima", "inv_contar", "chamado_resolver"}


def registrar(estado: Dict, user: Dict, acao: str, msg: str, payload: Dict) -> None:
    if acao in SILENCIOSAS or acao.startswith("musica_") or acao.startswith("tv_"):
        return
    ref = ""
    for k in ("id", "menuItemId", "employeeId", "expenseId", "productId"):
        if payload.get(k):
            ref = _txt(payload.get(k), 40)
            break
    log = _lista(estado, "audit")
    log.insert(0, {"at": _agora(), "userId": user.get("id"), "user": user.get("name"), "action": acao,
                   "label": ROTULOS.get(acao, acao.replace("_", " ").capitalize()),
                   "detail": _txt(msg, 220), "ref": ref})
    del log[1500:]


def registrar_evento(estado: Dict, user: Dict, label: str, detail: str) -> None:
    log = _lista(estado, "audit")
    log.insert(0, {"at": _agora(), "userId": user.get("id"), "user": user.get("name"), "action": "evento",
                   "label": label, "detail": _txt(detail, 220), "ref": ""})
    del log[1500:]


# ---------------------------------------------------------------------------
# Comissão (calculada no servidor, igual à tela de Comissões)
# ---------------------------------------------------------------------------
def pct_comissao(estado: Dict, user_id: str) -> float:
    regra = (estado.get("settings") or {}).get("commission") or {"mode": "individual", "percent": 5}
    if regra.get("mode") == "unica":
        return _num(regra.get("percent"))
    u = next((x for x in auth.listar_usuarios() if x.get("id") == user_id), None)
    return _num((u or {}).get("commissionPercent"))


def comissao_mes(estado: Dict, user_id: str, mes: str) -> float:
    if not user_id:
        return 0.0
    vendido = sum(_num(o.get("subtotal")) for o in estado.get("orders", []) or []
                  if _valido(o) and o.get("sellerId") == user_id and _dia_pedido(o)[:7] == mes)
    return round(vendido * pct_comissao(estado, user_id) / 100, 2)


# ---------------------------------------------------------------------------
# Folha de pagamento por mês
# ---------------------------------------------------------------------------
def folha_do_mes(estado: Dict, mes: str) -> List[Dict]:
    pagos = {p["employeeId"]: p for p in _lista(estado, "payroll") if p.get("month") == mes and p.get("status") != "estornado"}
    vales = _lista(estado, "advances")
    linhas = []
    for f in estado.get("employees", []) or []:
        if f.get("status") == "inativo" and f.get("id") not in pagos:
            continue
        vale_mes = round(sum(_num(v.get("amount")) for v in vales if v.get("employeeId") == f.get("id") and v.get("month") == mes), 2)
        base, bonus = _num(f.get("baseSalary")), _num(f.get("bonuses"))
        com = comissao_mes(estado, f.get("userId"), mes)
        fixo_vale = _num(f.get("advances"))
        linhas.append({"employeeId": f.get("id"), "name": f.get("name"), "role": f.get("role"), "base": base, "bonus": bonus,
                       "commission": com, "advances": round(vale_mes + fixo_vale, 2),
                       "net": round(base + bonus + com - vale_mes - fixo_vale, 2), "paid": pagos.get(f.get("id"))})
    return linhas


def acao_folha_pagar(estado: Dict, p: Dict, user: Dict) -> str:
    mes = _mes(p.get("month"))
    linha = next((x for x in folha_do_mes(estado, mes) if x["employeeId"] == p.get("employeeId")), None)
    if not linha:
        raise ErroNegocio("Funcionário não encontrado.")
    if linha["paid"]:
        raise ErroNegocio(f"{linha['name']} já está pago em {mes}.")
    reg = {"id": _id("FOLHA"), "employeeId": linha["employeeId"], "name": linha["name"], "month": mes,
           "base": linha["base"], "bonus": linha["bonus"], "commission": linha["commission"],
           "advances": linha["advances"], "net": linha["net"], "method": _txt(p.get("method"), 30) or "PIX",
           "note": _txt(p.get("note"), 160), "status": "pago", "paidAt": _agora(), "paidBy": user["name"]}
    _lista(estado, "payroll").insert(0, reg)
    return f"Salário de {linha['name']} ({mes}) pago: {_brl(linha['net'])}"


def acao_folha_estornar(estado: Dict, p: Dict, user: Dict) -> str:
    reg = next((x for x in _lista(estado, "payroll") if x.get("id") == p.get("id")), None)
    if not reg or reg.get("status") == "estornado":
        raise ErroNegocio("Pagamento não encontrado.")
    motivo = _txt(p.get("reason"), 160)
    if not motivo:
        raise ErroNegocio("Informe o motivo do estorno.")
    reg.update({"status": "estornado", "reversedAt": _agora(), "reversedBy": user["name"], "reverseReason": motivo})
    return f"Pagamento de {reg.get('name')} ({reg.get('month')}) estornado."


def acao_folha_vale(estado: Dict, p: Dict, user: Dict) -> str:
    mes = _mes(p.get("month"))
    f = next((x for x in estado.get("employees", []) if x.get("id") == p.get("employeeId")), None)
    if not f:
        raise ErroNegocio("Funcionário não encontrado.")
    valor = round(_num(p.get("amount")), 2)
    if valor <= 0:
        raise ErroNegocio("Informe o valor do vale.")
    if any(x.get("employeeId") == f["id"] and x.get("month") == mes and x.get("status") != "estornado"
           for x in _lista(estado, "payroll")):
        raise ErroNegocio("O salário deste mês já foi pago. Lance o vale no mês seguinte.")
    _lista(estado, "advances").insert(0, {"id": _id("VALE"), "employeeId": f["id"], "name": f.get("name"), "month": mes,
                                          "amount": valor, "note": _txt(p.get("note"), 120), "at": _agora(), "by": user["name"]})
    return f"Vale de {_brl(valor)} para {f.get('name')} lançado em {mes}."


def acao_folha_vale_excluir(estado: Dict, p: Dict, user: Dict) -> str:
    vales = _lista(estado, "advances")
    v = next((x for x in vales if x.get("id") == p.get("id")), None)
    if not v:
        raise ErroNegocio("Vale não encontrado.")
    if any(x.get("employeeId") == v["employeeId"] and x.get("month") == v["month"] and x.get("status") != "estornado"
           for x in _lista(estado, "payroll")):
        raise ErroNegocio("O salário desse mês já foi pago; estorne o pagamento antes.")
    estado["erp"]["advances"] = [x for x in vales if x is not v]
    return "Vale excluído."


# ---------------------------------------------------------------------------
# Despesas fixas pagas mês a mês
# ---------------------------------------------------------------------------
def acao_despesa_pagar(estado: Dict, p: Dict, user: Dict) -> str:
    mes = _mes(p.get("month"))
    d = next((x for x in estado.get("fixedExpenses", []) if x.get("id") == p.get("expenseId")), None)
    if not d:
        raise ErroNegocio("Despesa não encontrada.")
    pagos = _lista(estado, "expensePayments")
    if any(x.get("expenseId") == d["id"] and x.get("month") == mes and x.get("status") != "estornado" for x in pagos):
        raise ErroNegocio(f"“{d.get('name')}” já está paga em {mes}.")
    valor = round(_num(p.get("amount"), _num(d.get("amount"))), 2)
    pagos.insert(0, {"id": _id("DESP"), "expenseId": d["id"], "name": d.get("name"), "category": d.get("category"),
                     "month": mes, "amount": valor, "method": _txt(p.get("method"), 30) or "PIX",
                     "status": "pago", "paidAt": _agora(), "paidBy": user["name"]})
    return f"“{d.get('name')}” paga em {mes}."


def acao_despesa_estornar(estado: Dict, p: Dict, user: Dict) -> str:
    reg = next((x for x in _lista(estado, "expensePayments") if x.get("id") == p.get("id")), None)
    if not reg or reg.get("status") == "estornado":
        raise ErroNegocio("Pagamento não encontrado.")
    reg.update({"status": "estornado", "reversedAt": _agora(), "reversedBy": user["name"]})
    return f"Pagamento de “{reg.get('name')}” ({reg.get('month')}) estornado."


# ---------------------------------------------------------------------------
# Caixa: abertura, sangria e fechamento com conferência
# ---------------------------------------------------------------------------
def forma(metodo: str) -> str:
    m = erp._re_ids.sub(r"[^a-z]", "", str(metodo or "").lower().replace("é", "e"))
    if "pix" in m:
        return "pix"
    if "dinheiro" in m or "especie" in m:
        return "dinheiro"
    if "debito" in m:
        return "debito"
    if "credito" in m or "cartao" in m:
        return "credito"
    return "outros"


def caixa_aberto(estado: Dict) -> Optional[Dict]:
    return next((c for c in _lista(estado, "cashSessions") if c.get("status") == "aberto"), None)


def recebido_no_periodo(estado: Dict, inicio: str, fim: str) -> Dict[str, float]:
    tot = {f: 0.0 for f in FORMAS}
    for o in estado.get("orders", []) or []:
        if not _valido(o) or o.get("paymentStatus") != "pago":
            continue
        quando = str(o.get("paidAt") or o.get("ts") or "")[:19]
        if inicio <= quando <= fim:
            tot[forma(o.get("paymentMethod"))] += _num(o.get("total"))
    return {k: round(v, 2) for k, v in tot.items()}


def acao_caixa_abrir(estado: Dict, p: Dict, user: Dict) -> str:
    if caixa_aberto(estado):
        raise ErroNegocio("Já existe um caixa aberto. Feche-o antes de abrir outro.")
    fundo = round(max(0.0, _num(p.get("openingFloat"))), 2)
    _lista(estado, "cashSessions").insert(0, {
        "id": _id("CX"), "status": "aberto", "openedAt": _agora(), "openedBy": user["name"], "openedById": user["id"],
        "openingFloat": fundo, "withdrawals": [], "note": ""})
    return f"Caixa aberto com fundo de troco de {_brl(fundo)}."


def acao_caixa_sangria(estado: Dict, p: Dict, user: Dict) -> str:
    cx = caixa_aberto(estado)
    if not cx:
        raise ErroNegocio("Abra o caixa primeiro.")
    valor = round(_num(p.get("amount")), 2)
    motivo = _txt(p.get("reason"), 120)
    if valor <= 0 or not motivo:
        raise ErroNegocio("Informe o valor e o motivo da sangria.")
    cx["withdrawals"].append({"amount": valor, "reason": motivo, "at": _agora(), "by": user["name"]})
    return f"Sangria de {_brl(valor)} registrada."


def resumo_caixa(estado: Dict, cx: Dict, ate: Optional[str] = None) -> Dict:
    fim = (ate or _agora())[:19]
    sistema = recebido_no_periodo(estado, str(cx.get("openedAt"))[:19], fim)
    sangrias = round(sum(_num(w.get("amount")) for w in cx.get("withdrawals") or []), 2)
    esperado = dict(sistema)
    esperado["dinheiro"] = round(_num(cx.get("openingFloat")) + sistema["dinheiro"] - sangrias, 2)
    return {"system": sistema, "expected": esperado, "withdrawals": sangrias,
            "sales": round(sum(sistema.values()), 2)}


def acao_caixa_fechar(estado: Dict, p: Dict, user: Dict) -> str:
    cx = caixa_aberto(estado)
    if not cx:
        raise ErroNegocio("Não há caixa aberto.")
    contado = {f: round(_num((p.get("counted") or {}).get(f)), 2) for f in FORMAS}
    agora = _agora()
    r = resumo_caixa(estado, cx, agora)
    dif = {f: round(contado[f] - r["expected"][f], 2) for f in FORMAS}
    total_dif = round(sum(dif.values()), 2)
    nota = _txt(p.get("note"), 300)
    if abs(total_dif) >= 0.01 and not nota:
        raise ErroNegocio("Há diferença no caixa. Explique na observação antes de fechar.")
    cx.update({"status": "fechado", "closedAt": agora, "closedBy": user["name"], "counted": contado,
               "system": r["system"], "expected": r["expected"], "diff": dif, "totalDiff": total_dif,
               "sales": r["sales"], "withdrawalsTotal": r["withdrawals"], "note": nota})
    if abs(total_dif) < 0.01:
        return f"Caixa fechado sem diferença. Vendas recebidas: {_brl(r['sales'])}."
    return (f"Caixa fechado com {'sobra' if total_dif > 0 else 'falta'} de {_brl(abs(total_dif))}.")


ACOES = {
    "folha_pagar": ("financeiro", "edit", acao_folha_pagar),
    "folha_estornar": ("financeiro", "edit", acao_folha_estornar),
    "folha_vale": ("financeiro", "edit", acao_folha_vale),
    "folha_vale_excluir": ("financeiro", "edit", acao_folha_vale_excluir),
    "despesa_pagar": ("financeiro", "edit", acao_despesa_pagar),
    "despesa_estornar": ("financeiro", "edit", acao_despesa_estornar),
    "caixa_abrir": ("caixa", "use", acao_caixa_abrir),
    "caixa_sangria": ("caixa", "use", acao_caixa_sangria),
    "caixa_fechar": ("caixa", "use", acao_caixa_fechar),
}
