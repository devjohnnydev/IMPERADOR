# -*- coding: utf-8 -*-
"""
Fila de músicas do Modo TV (clipes do YouTube pedidos pelos clientes).

- O cliente busca a música (ou cola o link do YouTube) pelo cardápio da mesa, informa
  o nome e a mesa; o pedido entra na fila.
- A TV toca a fila, mostrando o nome de quem pediu. Os clientes curtem as músicas
  da fila: as mais curtidas sobem.
- A equipe pode pular, remover, limpar a fila ou desligar os pedidos (Painel > Modo TV).

Os dados ficam em estado["tv"]["music"] (salvo no banco junto com o Modo TV).
"""
import json
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from typing import Dict, List, Optional


class ErroMusica(Exception):
    pass


PADRAO = {"enabled": True, "maxPerPerson": 2, "maxMinutes": 8}
ID_VIDEO = re.compile(r"^[A-Za-z0-9_-]{11}$")
ID_CLIENTE = re.compile(r"^[A-Za-z0-9_-]{8,40}$")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"


def _agora() -> str:
    return datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def _txt(v, limite=80) -> str:
    return re.sub(r"\s+", " ", str(v or "")).strip()[:limite]


def config(estado: Dict) -> Dict:
    tv = estado.setdefault("tv", {})
    if not isinstance(tv, dict):
        tv = estado["tv"] = {}
    m = tv.setdefault("music", {})
    for k, v in PADRAO.items():
        m.setdefault(k, v)
    m.setdefault("queue", [])
    m.setdefault("now", None)
    m.setdefault("history", [])
    return m


# ---------------------------------------------------------------------------
# YouTube: busca (sem chave de API) e dados do vídeo
# ---------------------------------------------------------------------------
_cache_busca: Dict[str, tuple] = {}


def _segundos(texto: str) -> int:
    try:
        partes = [int(p) for p in str(texto).split(":")]
    except ValueError:
        return 0
    s = 0
    for p in partes:
        s = s * 60 + p
    return s


def _abrir(url: str, timeout: float = 8.0) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.6"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def buscar(q: str, max_minutos: int = 8) -> List[Dict]:
    """Busca clipes no YouTube. Ignora vídeos longos (coletâneas, lives)."""
    q = _txt(q, 80)
    if len(q) < 2:
        return []
    chave = q.lower()
    hit = _cache_busca.get(chave)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    try:
        html = _abrir("https://www.youtube.com/results?sp=EgIQAQ%253D%253D&search_query=" + urllib.parse.quote(q)).decode("utf-8", "replace")
        m = re.search(r"var ytInitialData = (\{.*?\});</script>", html, re.S)
        dados = json.loads(m.group(1)) if m else {}
    except Exception:
        raise ErroMusica("A busca do YouTube não respondeu. Tente de novo ou cole o link do vídeo.")
    achados: List[Dict] = []

    def andar(o):
        if len(achados) >= 12:
            return
        if isinstance(o, dict):
            v = o.get("videoRenderer")
            if isinstance(v, dict) and ID_VIDEO.match(str(v.get("videoId", ""))):
                dur = _segundos((v.get("lengthText") or {}).get("simpleText", ""))
                if 0 < dur <= max_minutos * 60:
                    achados.append({
                        "videoId": v["videoId"],
                        "title": _txt("".join(r.get("text", "") for r in (v.get("title") or {}).get("runs", [])), 120),
                        "author": _txt("".join(r.get("text", "") for r in (v.get("ownerText") or {}).get("runs", [])), 60),
                        "seconds": dur,
                    })
            for x in o.values():
                andar(x)
        elif isinstance(o, list):
            for x in o:
                andar(x)

    andar(dados)
    resultado = achados[:8]
    if len(_cache_busca) > 300:
        _cache_busca.clear()
    _cache_busca[chave] = (time.time(), resultado)
    return resultado


def id_do_link(texto: str) -> str:
    texto = str(texto or "").strip()
    if ID_VIDEO.match(texto):
        return texto
    m = re.search(r"(?:youtu\.be/|[?&]v=|/shorts/|/embed/|/live/)([A-Za-z0-9_-]{11})", texto)
    return m.group(1) if m else ""


def info_video(video_id: str) -> Dict:
    """Confere se o vídeo existe e pode tocar fora do YouTube (oEmbed)."""
    if not ID_VIDEO.match(video_id or ""):
        raise ErroMusica("Link do YouTube inválido.")
    try:
        bruto = _abrir("https://www.youtube.com/oembed?format=json&url=" +
                       urllib.parse.quote("https://www.youtube.com/watch?v=" + video_id))
        d = json.loads(bruto)
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise ErroMusica("Esse vídeo não pode ser tocado fora do YouTube. Escolha outra versão.")
        raise ErroMusica("Vídeo não encontrado no YouTube.")
    except Exception:
        raise ErroMusica("Não foi possível conferir o vídeo agora. Tente de novo.")
    return {"videoId": video_id, "title": _txt(d.get("title"), 120), "author": _txt(d.get("author_name"), 60)}


# ---------------------------------------------------------------------------
# Fila
# ---------------------------------------------------------------------------
def _ordenar(m: Dict) -> None:
    m["queue"].sort(key=lambda x: (-len(x.get("likedBy") or []), x.get("at", "")))


def _limpo(x: Optional[Dict]) -> Optional[Dict]:
    if not x:
        return None
    return {"id": x.get("id"), "videoId": x.get("videoId"), "title": x.get("title"), "author": x.get("author"),
            "name": x.get("name"), "table": x.get("table"), "likes": len(x.get("likedBy") or []),
            "seconds": x.get("seconds") or 0, "at": x.get("at"), "startedAt": x.get("startedAt")}


def publico(estado: Dict) -> Dict:
    tv = estado.get("tv") if isinstance(estado.get("tv"), dict) else {}
    m = tv.get("music") or {}
    return {
        "enabled": bool(m.get("enabled", PADRAO["enabled"])),
        "maxPerPerson": int(m.get("maxPerPerson") or PADRAO["maxPerPerson"]),
        "maxMinutes": int(m.get("maxMinutes") or PADRAO["maxMinutes"]),
        "now": _limpo(m.get("now")),
        "queue": [_limpo(x) for x in (m.get("queue") or [])][:40],
        "history": [_limpo(x) for x in (m.get("history") or [])][:5],
    }


def pedir(estado: Dict, p: Dict, video: Dict) -> Dict:
    m = config(estado)
    if not m.get("enabled"):
        raise ErroMusica("Os pedidos de música estão pausados no momento.")
    cid = str(p.get("clientId") or "")
    if not ID_CLIENTE.match(cid):
        raise ErroMusica("Recarregue a página e tente de novo.")
    nome = _txt(p.get("name"), 30)
    if len(nome) < 2:
        raise ErroMusica("Diga seu nome para aparecer na TV.")
    meus = [x for x in m["queue"] if x.get("cid") == cid]
    limite = max(1, int(m.get("maxPerPerson") or 2))
    if len(meus) >= limite:
        raise ErroMusica(f"Você já tem {len(meus)} música(s) na fila. Espere tocar para pedir outra.")
    todos = m["queue"] + ([m["now"]] if m.get("now") else [])
    if any(x.get("videoId") == video["videoId"] for x in todos):
        raise ErroMusica("Essa música já está na fila. Curta ela para subir!")
    if len(m["queue"]) >= 60:
        raise ErroMusica("A fila está cheia. Tente daqui a pouco.")
    seg = int(video.get("seconds") or 0)
    if seg and seg > int(m.get("maxMinutes") or 8) * 60:
        raise ErroMusica(f"Escolha um clipe de até {m.get('maxMinutes')} minutos.")
    item = {
        "id": "MUS-" + secrets.token_hex(4).upper(), "videoId": video["videoId"],
        "title": _txt(video.get("title"), 120) or "Clipe do YouTube", "author": _txt(video.get("author"), 60),
        "seconds": seg, "name": nome, "table": _txt(p.get("table"), 30), "cid": cid,
        "likedBy": [], "at": _agora(),
    }
    m["queue"].append(item)
    _ordenar(m)
    pos = next(i for i, x in enumerate(m["queue"]) if x["id"] == item["id"]) + 1
    return {"id": item["id"], "position": pos, "title": item["title"]}


def curtir(estado: Dict, p: Dict) -> bool:
    m = config(estado)
    cid = str(p.get("clientId") or "")
    if not ID_CLIENTE.match(cid):
        raise ErroMusica("Recarregue a página e tente de novo.")
    alvo = next((x for x in m["queue"] + ([m["now"]] if m.get("now") else []) if x.get("id") == p.get("id")), None)
    if not alvo:
        raise ErroMusica("Essa música já saiu da fila.")
    lista = alvo.setdefault("likedBy", [])
    if cid in lista:
        return False
    if len(lista) < 500:
        lista.append(cid)
    _ordenar(m)
    return True


# ---------------------------------------------------------------------------
# Ações da TV e da equipe (Painel > Modo TV)
# ---------------------------------------------------------------------------
def acao_proxima(estado: Dict, p: Dict, user: Dict) -> str:
    """A TV terminou (ou pulou) a música atual: começa a próxima da fila."""
    m = config(estado)
    atual = m.get("now")
    esperado = str(p.get("currentId") or "")
    if atual and esperado and atual.get("id") != esperado:
        return "Fila já avançou."  # outra TV já trocou a música
    if atual:
        m["history"] = ([dict(atual, endedAt=_agora())] + m["history"])[:30]
    _ordenar(m)
    m["now"] = dict(m["queue"].pop(0), startedAt=_agora()) if m["queue"] else None
    return f"Tocando: {m['now']['title']}" if m["now"] else "Fila de músicas vazia."


def acao_remover(estado: Dict, p: Dict, user: Dict) -> str:
    m = config(estado)
    if m.get("now") and m["now"].get("id") == p.get("id"):
        return acao_proxima(estado, {"currentId": p.get("id")}, user)
    antes = len(m["queue"])
    m["queue"] = [x for x in m["queue"] if x.get("id") != p.get("id")]
    return "Música removida da fila." if len(m["queue"]) < antes else "Música não encontrada."


def acao_limpar(estado: Dict, p: Dict, user: Dict) -> str:
    m = config(estado)
    m["queue"] = []
    if p.get("all"):
        m["now"] = None
    return "Fila de músicas limpa."


def acao_config(estado: Dict, p: Dict, user: Dict) -> str:
    m = config(estado)
    if "enabled" in p:
        m["enabled"] = bool(p.get("enabled"))
    if "maxPerPerson" in p:
        try:
            m["maxPerPerson"] = max(1, min(10, int(p.get("maxPerPerson"))))
        except (TypeError, ValueError):
            pass
    if "maxMinutes" in p:
        try:
            m["maxMinutes"] = max(2, min(20, int(p.get("maxMinutes"))))
        except (TypeError, ValueError):
            pass
    return "Pedidos de música ligados." if m["enabled"] else "Pedidos de música pausados."

