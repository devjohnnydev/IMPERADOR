# -*- coding: utf-8 -*-
"""
Fila de músicas da TV do salão (clipes do YouTube pedidos pelos clientes).

- O cliente busca a música (ou cola o link do YouTube) pelo cardápio da mesa, informa
  o nome e a mesa; o pedido entra na fila.
- A TV toca a fila, mostrando o nome de quem pediu. Os clientes curtem as músicas
  da fila: as mais curtidas sobem.
- Fila vazia: continua no ritmo do último pedido (sertanejo segue sertanejo, funk segue funk).
- A equipe pode pular, tocar agora, passar na frente, remover, bloquear, montar a sequência da casa
  (toca quando não há ritmo a seguir) e desligar os pedidos (Painel > TV do salão).
- Cada cliente espera alguns minutos (padrão 5) entre um pedido e outro.

Os dados ficam em estado["tv"]["music"] (salvo no banco junto com a TV do salão).
"""
import json
import random
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, List, Optional


class ErroMusica(Exception):
    pass


PALAVRAS_PADRAO = ("porra, caralho, puta, puto, putaria, foda, foder, fodase, buceta, boceta, piroca, xoxota, "
                   "arrombado, arrombada, cacete, merda, desgraça, vagabunda, safada, novinha, cu")
PADRAO = {"enabled": True, "maxPerPerson": 2, "maxMinutes": 8, "requireApproval": False, "blockedWords": PALAVRAS_PADRAO,
          "autoplay": True, "cooldownMinutes": 5, "followStyle": True, "replayLiked": True}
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
    m.setdefault("pending", [])
    m.setdefault("blocked", [])
    m.setdefault("library", [])
    m.setdefault("playlist", [])
    m.setdefault("playlistPos", 0)
    m.setdefault("lastByClient", {})
    return m


def chave_tv(estado: Dict) -> str:
    """Chave do link da TV do salão (sem login). Gerada uma vez; pode ser trocada no painel."""
    tv = estado.setdefault("tv", {})
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,64}", str(tv.get("salonKey") or "")):
        tv["salonKey"] = secrets.token_urlsafe(18)
    chave_curta(estado)
    return tv["salonKey"]


ALFABETO_CURTO = "abcdefghjkmnpqrstuvwxyz23456789"   # sem 0/o, 1/l/i: fácil de digitar no controle da TV


def chave_curta(estado: Dict) -> str:
    """Código curto do link da TV (/tv/xxxxxx), que leva ao link completo."""
    tv = estado.setdefault("tv", {})
    if not re.fullmatch(r"[a-z2-9]{6}", str(tv.get("salonShort") or "")):
        tv["salonShort"] = "".join(secrets.choice(ALFABETO_CURTO) for _ in range(6))
    return tv["salonShort"]


# ---------------------------------------------------------------------------
# Conectar uma TV sem digitar link: a TV abre /tv, mostra 4 números e alguém da equipe confirma no painel.
# Fica só na memória (vale 15 min): se o servidor reiniciar, a TV pede outro código sozinha.
# ---------------------------------------------------------------------------
_PAREAR: Dict[str, Dict] = {}
_PAREAR_LOCK = threading.Lock()
PAREAR_SEGUNDOS = 15 * 60


def _parear_limpar() -> None:
    agora = time.time()
    for c in [c for c, x in _PAREAR.items() if agora - x["at"] > PAREAR_SEGUNDOS]:
        _PAREAR.pop(c, None)


def parear_novo() -> Dict:
    with _PAREAR_LOCK:
        _parear_limpar()
        if len(_PAREAR) >= 300:
            raise ErroMusica("Muitas TVs tentando conectar. Aguarde alguns minutos.")
        while True:
            codigo = f"{secrets.randbelow(9000) + 1000}"
            if codigo not in _PAREAR:
                break
        token = secrets.token_urlsafe(24)
        _PAREAR[codigo] = {"token": token, "at": time.time(), "liberado": False}
        return {"codigo": codigo, "token": token}


def parear_ver(estado: Dict, token: str) -> Dict:
    """A TV pergunta se já foi liberada. Só quem tem o token secreto daquele código recebe a chave."""
    with _PAREAR_LOCK:
        _parear_limpar()
        x = next((x for x in _PAREAR.values() if token and secrets.compare_digest(x["token"].encode(), token.encode())), None)
        if not x:
            return {"status": "expirou"}
        return {"status": "ok", "chave": chave_tv(estado)} if x["liberado"] else {"status": "espera"}


def acao_parear(estado: Dict, p: Dict, user: Dict) -> str:
    codigo = re.sub(r"\D", "", str(p.get("codigo") or ""))
    with _PAREAR_LOCK:
        _parear_limpar()
        x = _PAREAR.get(codigo)
        if not x:
            raise ErroMusica("Código não encontrado. Confira os 4 números que estão na TV agora.")
        x["liberado"] = True
    return "TV conectada! Ela abre sozinha em alguns segundos."


def _sem_acento(s: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "").lower()) if unicodedata.category(c) != "Mn")


def palavra_proibida(texto: str, palavras: str) -> str:
    alvo = _sem_acento(texto)
    for p in str(palavras or "").split(","):
        p = _sem_acento(p).strip()
        if p and re.search(r"(?<![a-z0-9])" + re.escape(p) + r"(?![a-z0-9])", alvo):
            return p
    return ""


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
    # "Passar na frente" (prio) vale mais que curtidas; depois, as mais curtidas; depois, quem pediu antes
    m["queue"].sort(key=lambda x: (-int(x.get("prio") or 0), -len(x.get("likedBy") or []), x.get("at", "")))


def _limpo(x: Optional[Dict]) -> Optional[Dict]:
    if not x:
        return None
    return {"id": x.get("id"), "videoId": x.get("videoId"), "title": x.get("title"), "author": x.get("author"),
            "name": x.get("name"), "table": x.get("table"), "likes": len(x.get("likedBy") or []),
            "seconds": x.get("seconds") or 0, "at": x.get("at"), "startedAt": x.get("startedAt"),
            "startedMs": x.get("startedMs") or 0, "house": bool(x.get("house")), "ritmo": x.get("ritmo") or "",
            "curtida": bool(x.get("curtida"))}


MODOS_TV = ("musica", "junto", "vazia", "sempre")


def musica_continua(modo: str) -> bool:
    """musica e junto (propaganda por cima): a música nunca para."""
    return modo in ("musica", "junto")


def modo_tv(estado: Dict) -> str:
    """musica = nunca para | junto = propaganda por cima da música, de tempos em tempos |
    vazia = sem pedidos, propaganda | sempre = só propaganda."""
    tv = estado.get("tv") if isinstance(estado.get("tv"), dict) else {}
    modo = (tv.get("ads") or {}).get("mode")
    return modo if modo in MODOS_TV else "musica"


def ao_mudar_modo(estado: Dict) -> None:
    """Tira do ar a música que o novo modo não toca. Pedido de cliente cortado volta para o começo da fila."""
    m, modo = config(estado), modo_tv(estado)
    atual = m.get("now")
    if not atual or musica_continua(modo) or (modo == "vazia" and not atual.get("house")):
        return
    if not atual.get("house"):
        volta = {k: v for k, v in atual.items() if k not in ("startedAt", "startedMs")}
        volta["prio"] = max([int(x.get("prio") or 0) for x in m["queue"]] + [0]) + 1
        m["queue"].insert(0, volta)
    m["now"] = None


def publico(estado: Dict) -> Dict:
    tv = estado.get("tv") if isinstance(estado.get("tv"), dict) else {}
    m = tv.get("music") or {}
    so_pedidos = not musica_continua(modo_tv(estado))    # sem pedidos entra a propaganda, não a seleção da casa
    base = None if so_pedidos else _ritmo_base(m)
    return {
        "enabled": bool(m.get("enabled", PADRAO["enabled"])),
        "maxPerPerson": int(m.get("maxPerPerson") or PADRAO["maxPerPerson"]),
        "maxMinutes": int(m.get("maxMinutes") or PADRAO["maxMinutes"]),
        "now": _limpo(m.get("now")),
        "queue": [_limpo(x) for x in (m.get("queue") or [])][:40],
        "history": [_limpo(x) for x in (m.get("history") or [])][:5],
        "requireApproval": bool(m.get("requireApproval")),
        "pendingIds": [x.get("id") for x in (m.get("pending") or [])][:60],
        "autoplay": bool(m.get("autoplay", PADRAO["autoplay"])) and not so_pedidos,
        "libraryCount": len(m.get("library") or []),
        "playlistCount": 0 if so_pedidos else len(m.get("playlist") or []),
        "ritmo": (_ritmo_genero(base) or "mesmo estilo") if base else "",
        "cooldownMinutes": int(m.get("cooldownMinutes", PADRAO["cooldownMinutes"]) or 0),
        "geoRequired": geo_ativo(m), "geoRadius": _geo_cfg(m)["radius"],
        "serverMs": int(time.time() * 1000),
    }


# ---------------------------------------------------------------------------
# Só quem está no bar pede música: localização do celular dentro do raio do Imperador
# ---------------------------------------------------------------------------
def _geo_cfg(m: Dict) -> Dict:
    g = m.get("geo") if isinstance(m.get("geo"), dict) else {}
    return {"enabled": bool(g.get("enabled")), "lat": g.get("lat"), "lng": g.get("lng"),
            "radius": int(g.get("radius") or 100), "setAt": g.get("setAt"), "setBy": g.get("setBy")}


def geo_ativo(m: Dict) -> bool:
    g = _geo_cfg(m)
    return g["enabled"] and isinstance(g["lat"], (int, float)) and isinstance(g["lng"], (int, float))


def distancia_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    import math
    r = 6371000.0
    f1, f2 = math.radians(lat1), math.radians(lat2)
    df, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(df / 2) ** 2 + math.cos(f1) * math.cos(f2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _tablet_do_bar(estado: Dict, p: Dict) -> bool:
    """Tablet da mesa aprovado no IAM: está fisicamente no bar, não precisa de localização."""
    did, chave = str(p.get("deviceId") or ""), str(p.get("deviceKey") or "")
    if not did or not chave:
        return False
    for d in ((estado.get("iam") or {}).get("devices") or []):
        if d.get("id") == did:
            return d.get("key") == chave and d.get("status") == "ativo" and not d.get("blocked")
    return False


def verificar_local(estado: Dict, m: Dict, p: Dict) -> None:
    if not geo_ativo(m) or _tablet_do_bar(estado, p):
        return
    g = _geo_cfg(m)
    loc = p.get("geo") if isinstance(p.get("geo"), dict) else None
    try:
        lat, lng = float(loc["lat"]), float(loc["lng"])
        prec = max(0.0, float(loc.get("acc") or 0))
    except (TypeError, ValueError, KeyError):
        raise ErroMusica("GEO: Para pedir música, permita a localização. Só quem está no Imperador pode pedir.")
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise ErroMusica("GEO: Localização inválida. Tente de novo.")
    if prec > 200:
        raise ErroMusica(f"GEO: Sua localização está imprecisa (±{int(prec)} m). Ligue a localização precisa / GPS do celular e tente de novo.")
    dist = distancia_m(lat, lng, float(g["lat"]), float(g["lng"]))
    # desconta parte da margem de erro do GPS (dentro do bar o sinal costuma oscilar), no máximo 50 m
    if dist - min(prec, 50.0) > g["radius"]:
        longe = f"{dist / 1000:.1f} km".replace(".", ",") if dist >= 1000 else f"{int(dist)} m"
        raise ErroMusica(f"Você está a {longe} do Imperador. Os pedidos de música são só para quem está no bar (até {g['radius']} m).")


def pedir(estado: Dict, p: Dict, video: Dict) -> Dict:
    m = config(estado)
    if not m.get("enabled"):
        raise ErroMusica("Os pedidos de música estão pausados no momento.")
    verificar_local(estado, m, p)
    cid = str(p.get("clientId") or "")
    if not ID_CLIENTE.match(cid):
        raise ErroMusica("Recarregue a página e tente de novo.")
    nome = _txt(p.get("name"), 30)
    if len(nome) < 2:
        raise ErroMusica("Diga seu nome para aparecer na TV.")
    if video["videoId"] in (m.get("blocked") or []) or palavra_proibida(
            f"{video.get('title', '')} {video.get('author', '')}", m.get("blockedWords", PALAVRAS_PADRAO)):
        raise ErroMusica("Essa música não está liberada aqui. Escolha outra, por favor.")
    # Intervalo entre pedidos do mesmo cliente (pelo aparelho e pelo nome + mesa)
    espera = max(0, int(m.get("cooldownMinutes", PADRAO["cooldownMinutes"]) or 0)) * 60
    agora_s = time.time()
    chaves = [cid, "n:" + _sem_acento(nome) + "|" + _sem_acento(_txt(p.get("table"), 30))]
    ultimo = max([float(m["lastByClient"].get(k) or 0) for k in chaves] or [0])
    if espera and agora_s - ultimo < espera:
        falta = int(espera - (agora_s - ultimo))
        quando = f"{falta // 60 + (1 if falta % 60 else 0)} min" if falta >= 60 else f"{falta} s"
        raise ErroMusica(f"Você já pediu uma música agora há pouco. Aguarde {quando} para pedir outra.")
    meus = [x for x in m["queue"] + m["pending"] if x.get("cid") == cid]
    limite = max(1, int(m.get("maxPerPerson") or 2))
    if len(meus) >= limite:
        raise ErroMusica(f"Você já tem {len(meus)} música(s) na fila. Espere tocar para pedir outra.")
    todos = m["queue"] + m["pending"] + ([m["now"]] if m.get("now") else [])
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
    m["lastByClient"] = {k: v for k, v in m["lastByClient"].items() if agora_s - float(v or 0) < 86400}
    for k in chaves:
        m["lastByClient"][k] = agora_s
    if m.get("requireApproval"):
        m["pending"].append(item)
        return {"id": item["id"], "position": 0, "pending": True, "title": item["title"]}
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
    verificar_local(estado, m, p)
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
# Ações da TV e da equipe (Painel > TV do salão)
# ---------------------------------------------------------------------------
def _guardar(m: Dict, item: Dict) -> None:
    """Guarda a música pedida para tocar de novo quando a fila acabar."""
    if not item or item.get("house") or not ID_VIDEO.match(str(item.get("videoId") or "")):
        return
    lib = [x for x in m["library"] if x.get("videoId") != item["videoId"]]
    antigo = next((x for x in m["library"] if x.get("videoId") == item["videoId"]), {})
    lib.insert(0, {"videoId": item["videoId"], "title": item.get("title"), "author": item.get("author"),
                   "seconds": item.get("seconds") or 0, "plays": int(antigo.get("plays") or 0) + 1,
                   "name": item.get("name"), "at": _agora()})
    m["library"] = lib[:300]


def _noite() -> str:
    """A noite do bar: depois da meia-noite ainda conta como a noite anterior (vira às 10 h)."""
    return (datetime.now() - timedelta(hours=10)).strftime("%Y-%m-%d")


def _anotar_curtidas(m: Dict, item: Dict) -> None:
    """Terminou de tocar: guarda quantas curtidas a música teve nesta noite."""
    n = len(item.get("likedBy") or [])
    if not n or item.get("house"):
        return
    noite = _noite()
    for x in m["library"]:
        if x.get("videoId") == item.get("videoId"):
            x["likes"] = max(n, int(x.get("likes") or 0)) if x.get("likesNoite") == noite else n
            x["likesNoite"] = noite
            return


def _das_curtidas(m: Dict) -> Optional[Dict]:
    """Acabaram os pedidos: as mais curtidas da noite tocam de novo, uma vez cada, da mais curtida para a menos."""
    if m.get("replayLiked") is False:
        return None
    noite = _noite()
    ja = m.get("curtidasVoltaram") if isinstance(m.get("curtidasVoltaram"), dict) else {}
    if ja.get("noite") != noite:
        ja = {"noite": noite, "ids": []}
    recentes = {x.get("videoId") for x in m["history"][:3]}
    palavras = m.get("blockedWords", PALAVRAS_PADRAO)
    ok = [x for x in m["library"] if x.get("likesNoite") == noite and int(x.get("likes") or 0) > 0
          and x.get("videoId") not in ja["ids"] and x.get("videoId") not in recentes and x.get("videoId") not in m["blocked"]
          and not palavra_proibida(f"{x.get('title', '')} {x.get('author', '')}", palavras)]
    if not ok:
        return None
    x = sorted(ok, key=lambda v: (-int(v.get("likes") or 0), str(v.get("at") or "")))[0]
    ja["ids"] = (ja["ids"] + [x["videoId"]])[-200:]
    m["curtidasVoltaram"] = ja
    return {"id": "CASA-" + secrets.token_hex(4).upper(), "videoId": x["videoId"], "title": x.get("title") or "Clipe",
            "author": x.get("author") or "", "seconds": x.get("seconds") or 0, "name": "Mais curtidas da noite",
            "table": "", "cid": "", "likedBy": [], "at": _agora(), "house": True, "curtida": True}


def _da_casa(m: Dict) -> Optional[Dict]:
    """Fila vazia: escolhe uma das músicas já pedidas (sem repetir as últimas)."""
    if not m.get("autoplay", True) or not m["library"]:
        return None
    recentes = {x.get("videoId") for x in m["history"][:15]}
    palavras = m.get("blockedWords", PALAVRAS_PADRAO)
    ok = [x for x in m["library"] if x.get("videoId") not in m["blocked"]
          and not palavra_proibida(f"{x.get('title', '')} {x.get('author', '')}", palavras)]
    if not ok:
        return None
    novas = [x for x in ok if x.get("videoId") not in recentes] or ok
    x = random.choice(novas)
    return {"id": "CASA-" + secrets.token_hex(4).upper(), "videoId": x["videoId"], "title": x.get("title") or "Clipe",
            "author": x.get("author") or "", "seconds": x.get("seconds") or 0, "name": "Seleção da casa",
            "table": "", "cid": "", "likedBy": [], "at": _agora(), "house": True}


def _da_sequencia(m: Dict) -> Optional[Dict]:
    """Fila vazia: toca a sequência montada pelo administrador, em ordem e repetindo."""
    lista = [x for x in m["playlist"] if x.get("videoId") not in m["blocked"]]
    if not lista:
        return None
    pos = int(m.get("playlistPos") or 0) % len(lista)
    x = lista[pos]
    m["playlistPos"] = pos + 1
    return {"id": "CASA-" + secrets.token_hex(4).upper(), "videoId": x["videoId"], "title": x.get("title") or "Clipe",
            "author": x.get("author") or "", "seconds": x.get("seconds") or 0, "name": "Seleção da casa",
            "table": "", "cid": "", "likedBy": [], "at": _agora(), "house": True}


# ---------------------------------------------------------------------------
# Continuar no ritmo: a fila acabou, segue com clipes do mesmo estilo do último pedido.
# Os parecidos vêm da "rádio" do próprio YouTube (a lista que ele monta a partir de um clipe).
# As listas ficam só na memória; se o servidor reiniciar, são montadas de novo.
# ---------------------------------------------------------------------------
RITMO_HORAS = 8             # depois disso sem pedidos, volta para a sequência da casa
_RITMO: Dict[str, Dict] = {}   # clipe pedido -> {"lista", "genero", "base": clipes já usados para buscar, "erro"}
_RITMO_LOCK = threading.Lock()
GENEROS = {
    "Sertanejo": ("sertanejo|sertaneja|modao|jorge e mateus|henrique e juliano|ze neto e cristiano|matheus e kauan|bruno e marrone|"
                  "marilia mendonca|maiara e maraisa|gusttavo lima|luan santana|zeze di camargo|chitaozinho|milionario e jose rico|"
                  "joao mineiro e marciano|cesar menotti|fernando e sorocaba|victor e leo|joao bosco e vinicius|simone mendes|"
                  "simone e simaria|hugo e guilherme|diego e victor hugo|ana castela|lauana prado|gustavo mioto|israel e rodolffo|"
                  "edson e hudson|rionegro|eduardo costa|felipe e rodrigo|murilo huff|clayton e romario|guilherme e benuto|"
                  "joao neto e frederico|michel telo|paula fernandes|trio parada dura"),
    "Funk": "mc|mcs|mc s|kondzilla|gr6|love funk|baile funk|funkeiros|funk carioca|funk consciente|funk rave|mandelao|mtg",
    "Pagode": ("pagode|samba|pericles|ferrugem|thiaguinho|sorriso maroto|menos e mais|grupo revelacao|pixote|turma do pagode|exaltasamba|"
               "mumuzinho|dilsinho|raca negra|so pra contrariar|alexandre pires|zeca pagodinho|fundo de quintal|jorge aragao|"
               "soweto|molejo|arlindo cruz|beth carvalho|suel|grupo clareou|di proposito|vou pro sereno"),
    "Forró": ("forro|piseiro|vaquejada|wesley safadao|xand aviao|ze vaqueiro|joao gomes|baroes da pisadinha|"
              "calcinha preta|limao com mel|mastruz com leite|rai saia rodada|mano walter|tarcisio do acordeon|avioes do forro|"
              "rey vaqueiro|nattan|falamansa|dominguinhos|luiz gonzaga|magnificos|brasas do forro|cavaleiros do forro"),
}
_GENERO_RE = {g: re.compile(r"(?<![a-z0-9])(?:" + p + r")(?![a-z0-9])") for g, p in GENEROS.items()}


def _generos(x: Dict) -> set:
    t = re.sub(r"[^a-z0-9]+", " ", _sem_acento(f"{x.get('title', '')} {x.get('author', '')}").replace("&", " e "))
    return {g for g, r in _GENERO_RE.items() if r.search(t)}


def _nome_musica(x: Dict) -> str:
    """Só o nome da música, para reconhecer outra versão dela (ao vivo, lyric, acústico)."""
    sem = re.sub(r"[(\[{].*?([)\]}]|$)", " ", _sem_acento(x.get("title")))
    autor = set(re.findall(r"[a-z0-9]+", _sem_acento(x.get("author"))))
    partes = [[w for w in re.findall(r"[a-z0-9]+", p) if w not in autor] for p in re.split(r"\s[-|–]\s", sem)]
    return next((" ".join(p) for p in partes if p), "")


def _radio(video_id: str) -> List[Dict]:
    """Clipes parecidos com este, na ordem em que o YouTube tocaria."""
    html = _abrir(f"https://www.youtube.com/watch?v={video_id}&list=RD{video_id}", 4.0).decode("utf-8", "replace")
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", html, re.S)
    achados: List[Dict] = []

    def andar(o):
        if isinstance(o, dict):
            v = o.get("playlistPanelVideoRenderer")
            if isinstance(v, dict) and ID_VIDEO.match(str(v.get("videoId", ""))):
                achados.append({
                    "videoId": v["videoId"], "title": _txt((v.get("title") or {}).get("simpleText"), 120),
                    "author": _txt("".join(r.get("text", "") for r in (v.get("longBylineText") or {}).get("runs", [])), 60),
                    "seconds": _segundos((v.get("lengthText") or {}).get("simpleText", "")),
                })
            for x in o.values():
                andar(x)
        elif isinstance(o, list):
            for x in o:
                andar(x)

    andar(json.loads(m.group(1)) if m else {})
    return achados


def _ritmo_base(m: Dict) -> Optional[Dict]:
    """O último pedido que tocou: é ele que manda no ritmo."""
    if not m.get("followStyle", True):
        return None
    base = m.get("ritmo") if isinstance(m.get("ritmo"), dict) else None
    if not base:
        base = next((x for x in [m.get("now")] + (m.get("history") or []) if x and not x.get("house")), None)
    if not base or not ID_VIDEO.match(str(base.get("videoId") or "")):
        return None
    try:
        idade = (datetime.now() - datetime.fromisoformat(str(base.get("startedAt") or base.get("at")))).total_seconds()
    except ValueError:
        return None
    return base if idade < RITMO_HORAS * 3600 else None


def _ritmo_genero(base: Dict) -> str:
    r = _RITMO.get(base["videoId"])
    if r and r["genero"]:
        return r["genero"]
    g = _generos(base)
    return next(iter(g)) if len(g) == 1 else ""


def _ritmo_livres(m: Dict, lista: List[Dict], genero: str = "", repetir: bool = False) -> List[Dict]:
    """Tira da lista o que não pode ou não deve tocar agora. repetir = só evita as últimas 10."""
    n = 10 if repetir else 80
    tocadas = set((m.get("ritmoTocadas") or [])[:n]) | {x.get("videoId") for x in (m.get("history") or [])[:n]}
    if m.get("now"):
        tocadas.add(m["now"].get("videoId"))
    recentes = [m.get("now")] + (m.get("history") or [])[:min(n, 20)]
    nomes = {_nome_musica(x) for x in recentes if x} - {""}
    bloqueadas = set(m.get("blocked") or [])
    palavras = m.get("blockedWords", PALAVRAS_PADRAO)
    limite = int(m.get("maxMinutes") or PADRAO["maxMinutes"]) * 60
    saida = []
    for x in lista:
        g = _generos(x)
        if (x["videoId"] in tocadas or x["videoId"] in bloqueadas or _nome_musica(x) in nomes or not 60 <= int(x.get("seconds") or 0) <= limite
                or (genero and g and genero not in g)
                or palavra_proibida(f"{x.get('title', '')} {x.get('author', '')}", palavras)):
            continue
        saida.append(x)
    return saida


def ritmo_preparar(estado: Dict, minimo: int = 1) -> None:
    """Busca os parecidos no YouTube. Demora cerca de 1 s: chamar sempre FORA do lock do estado."""
    m = ((estado.get("tv") or {}).get("music") or {}) if isinstance(estado.get("tv"), dict) else {}
    base = _ritmo_base(m)
    if not base or m.get("requireApproval") or not musica_continua(modo_tv(estado)):
        return
    with _RITMO_LOCK:
        r = _RITMO.get(base["videoId"])
        if not r:
            while len(_RITMO) >= 40:
                _RITMO.pop(next(iter(_RITMO)))
            r = _RITMO[base["videoId"]] = {"lista": [], "genero": "", "base": set(), "erro": 0.0}
        if time.time() - r["erro"] < 60:
            return
        livres = _ritmo_livres(m, r["lista"], r["genero"])
        if len(livres) >= minimo:
            return
        for _ in range(3):
            # Primeiro o próprio pedido; depois, outro clipe do mesmo estilo, para a lista não acabar
            do_estilo = [x for x in r["lista"] if x["videoId"] not in r["base"] and (not r["genero"] or r["genero"] in _generos(x))]
            origem = base if base["videoId"] not in r["base"] else (random.choice(do_estilo[:15]) if do_estilo else base)
            r["base"].add(origem["videoId"])
            novos: List[Dict] = []
            try:
                novos = _radio(origem["videoId"])
            except Exception:
                pass
            if len(novos) < 3:      # a rádio não respondeu: procura pelo estilo ou pelo artista
                g = r["genero"] or _ritmo_genero(base)
                try:
                    novos += buscar(f"{g} clipe oficial sucessos" if g else (base.get("author") or base.get("title") or ""),
                                    int(m.get("maxMinutes") or 8))
                except ErroMusica:
                    pass
            ja = {x["videoId"] for x in r["lista"]} | {base["videoId"]}
            for x in novos:
                if x["videoId"] not in ja:
                    ja.add(x["videoId"])
                    r["lista"] = r["lista"] + [x]
            if not r["genero"]:
                g = _generos(base)
                conta = {k: sum(k in _generos(x) for x in r["lista"]) for k in (g or GENEROS)}
                melhor = max(conta, key=conta.get)
                if len(g) == 1 or conta[melhor] >= max(4, len(r["lista"]) * 0.3):
                    r["genero"] = melhor
            if not novos or _ritmo_livres(m, r["lista"], r["genero"]):
                break
        if not _ritmo_livres(m, r["lista"], r["genero"]):
            r["erro"] = time.time()     # nada novo: espera 1 min antes de incomodar o YouTube de novo
            r["base"].discard(base["videoId"])


def ritmo_adiantar(estado: Dict) -> None:
    """Deixa os próximos clipes prontos enquanto a música atual toca."""
    threading.Thread(target=ritmo_preparar, args=(estado, 4), daemon=True).start()


def _do_ritmo(m: Dict) -> Optional[Dict]:
    """Fila vazia: continua no estilo do último pedido."""
    base = _ritmo_base(m)
    if not base:
        return None
    genero = _ritmo_genero(base)
    r = _RITMO.get(base["videoId"])
    # Com "aprovar antes de tocar" ligado, só entra o que a equipe já aprovou (músicas guardadas)
    livres = _ritmo_livres(m, r["lista"], genero) if r and not m.get("requireApproval") else []
    do_genero = [x for x in m["library"] if genero and genero in _generos(x)]
    livres = livres or _ritmo_livres(m, do_genero, genero)
    if not livres:      # acabaram as novidades: repete uma antiga do estilo, mas não troca de ritmo
        livres = _ritmo_livres(m, (r["lista"] if r and not m.get("requireApproval") else []) + do_genero, genero, True)
        random.shuffle(livres)
    if not livres:
        return None
    anterior = (m["history"][0].get("author") if m["history"] else "") or ""
    perto = livres[:8]
    x = random.choice([v for v in perto if v.get("author") != anterior] or perto)
    m["ritmoTocadas"] = ([x["videoId"]] + (m.get("ritmoTocadas") or []))[:80]
    return {"id": "CASA-" + secrets.token_hex(4).upper(), "videoId": x["videoId"], "title": x.get("title") or "Clipe",
            "author": x.get("author") or "", "seconds": x.get("seconds") or 0,
            "name": f"No ritmo: {genero}" if genero else "No mesmo ritmo",
            "table": "", "cid": "", "likedBy": [], "at": _agora(), "house": True, "ritmo": genero or "mesmo estilo"}


def acao_proxima(estado: Dict, p: Dict, user: Dict) -> str:
    """A TV terminou (ou pulou) a música atual: começa a próxima da fila.
    Com várias TVs no mesmo link, só a primeira que avisar avança (as outras mandam o mesmo currentId)."""
    m = config(estado)
    atual = m.get("now")
    esperado = str(p.get("currentId") or "")
    modo = modo_tv(estado)
    if modo == "sempre":
        ao_mudar_modo(estado)
        return "Propaganda no ar. Volte a TV para a música para tocar a fila."
    if atual and atual.get("id") != esperado:
        return "Fila já avançou."  # outra TV já trocou a música
    if atual:
        m["history"] = ([dict(atual, endedAt=_agora())] + m["history"])[:30]
        _anotar_curtidas(m, atual)
    _ordenar(m)
    proximo = m["queue"].pop(0) if m["queue"] else None
    if not proximo and musica_continua(modo):
        proximo = _das_curtidas(m) or _do_ritmo(m) or _da_sequencia(m) or _da_casa(m)
    if proximo:
        proximo = dict(proximo, startedAt=_agora(), startedMs=int(time.time() * 1000))
        _guardar(m, proximo)
        if not proximo.get("house"):    # um pedido de cliente (ou da equipe) define o ritmo
            m["ritmo"] = {k: proximo.get(k) for k in ("videoId", "title", "author", "startedAt")}
    m["now"] = proximo
    return f"Tocando: {m['now']['title']}" if m["now"] else "Fila de músicas vazia."



def _bloquear(m: Dict, item: Optional[Dict]) -> None:
    if item and item.get("videoId") and item["videoId"] not in m["blocked"]:
        m["blocked"] = ([item["videoId"]] + m["blocked"])[:500]


def acao_remover(estado: Dict, p: Dict, user: Dict) -> str:
    """Tira a música da fila (ou pula a que está tocando). Com block=True ela não pode ser pedida de novo."""
    m = config(estado)
    bloquear = bool(p.get("block"))
    if m.get("now") and m["now"].get("id") == p.get("id"):
        if bloquear:
            _bloquear(m, m["now"])
            m["library"] = [x for x in m["library"] if x.get("videoId") != m["now"].get("videoId")]
        msg = acao_proxima(estado, {"currentId": p.get("id")}, user)
        return ("Música cortada e bloqueada. " if bloquear else "Música pulada. ") + msg
    alvo = next((x for x in m["queue"] + m["pending"] if x.get("id") == p.get("id")), None)
    if not alvo:
        return "Música não encontrada (talvez já tenha tocado)."
    if bloquear:
        _bloquear(m, alvo)
        m["library"] = [x for x in m["library"] if x.get("videoId") != alvo.get("videoId")]
    m["queue"] = [x for x in m["queue"] if x.get("id") != alvo["id"]]
    m["pending"] = [x for x in m["pending"] if x.get("id") != alvo["id"]]
    return "Música recusada e bloqueada." if bloquear else "Música tirada da fila."


def acao_frente(estado: Dict, p: Dict, user: Dict) -> str:
    """Passa a música na frente de toda a fila (fica em 1º, acima das curtidas)."""
    m = config(estado)
    alvo = next((x for x in m["queue"] if x.get("id") == p.get("id")), None)
    if not alvo:
        return "Música não está mais na fila."
    alvo["prio"] = max([int(x.get("prio") or 0) for x in m["queue"]] + [0]) + 1
    _ordenar(m)
    return f"“{alvo.get('title')}” passou na frente: é a próxima."


def acao_tocar_agora(estado: Dict, p: Dict, user: Dict) -> str:
    """Corta a atual e toca esta música já."""
    m = config(estado)
    alvo = next((x for x in m["queue"] if x.get("id") == p.get("id")), None)
    if not alvo:
        return "Música não está mais na fila."
    alvo["prio"] = max([int(x.get("prio") or 0) for x in m["queue"]] + [0]) + 1
    _ordenar(m)
    atual = m.get("now")
    return acao_proxima(estado, {"currentId": atual.get("id") if atual else ""}, user)


def _video_do_painel(p: Dict) -> Dict:
    vid = id_do_link(p.get("videoId") or p.get("url") or "")
    if not vid:
        raise ErroMusica("Escolha uma música da busca ou cole o link do YouTube.")
    return {"videoId": vid, "title": _txt(p.get("title"), 120) or "Clipe do YouTube",
            "author": _txt(p.get("author"), 60), "seconds": max(0, int(_num_seg(p.get("seconds"))))}


def _num_seg(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def acao_adicionar(estado: Dict, p: Dict, user: Dict) -> str:
    """O painel coloca uma música direto na fila (sem limite de cliente)."""
    m = config(estado)
    v = _video_do_painel(p)
    if any(x.get("videoId") == v["videoId"] for x in m["queue"] + ([m["now"]] if m.get("now") else [])):
        return "Essa música já está na fila."
    item = dict(v, id="MUS-" + secrets.token_hex(4).upper(), name=_txt(p.get("name"), 30) or "Seleção da casa",
                table="", cid="", likedBy=[], at=_agora())
    if p.get("front"):
        item["prio"] = max([int(x.get("prio") or 0) for x in m["queue"]] + [0]) + 1
    m["queue"].append(item)
    _ordenar(m)
    return f"“{item['title']}” entrou na fila."


def acao_sequencia(estado: Dict, p: Dict, user: Dict) -> str:
    """Sequência da casa: op = add | del | up | down | clear."""
    m = config(estado)
    op = p.get("op")
    lista = m["playlist"]
    if op == "add":
        v = _video_do_painel(p)
        if any(x.get("videoId") == v["videoId"] for x in lista):
            return "Essa música já está na sequência."
        if len(lista) >= 200:
            raise ErroMusica("A sequência já tem 200 músicas.")
        lista.append(dict(v, id="SEQ-" + secrets.token_hex(4).upper()))
        return f"“{v['title']}” entrou na sequência da casa."
    if op == "clear":
        m["playlist"], m["playlistPos"] = [], 0
        return "Sequência da casa apagada."
    i = next((k for k, x in enumerate(lista) if x.get("id") == p.get("id")), None)
    if i is None:
        return "Música não encontrada na sequência."
    if op == "del":
        lista.pop(i)
        return "Música tirada da sequência."
    j = i - 1 if op == "up" else i + 1
    if 0 <= j < len(lista):
        lista[i], lista[j] = lista[j], lista[i]
    return "Ordem da sequência atualizada."


def acao_aprovar(estado: Dict, p: Dict, user: Dict) -> str:
    m = config(estado)
    alvo = next((x for x in m["pending"] if x.get("id") == p.get("id")), None)
    if not alvo:
        return "Pedido não encontrado."
    m["pending"] = [x for x in m["pending"] if x.get("id") != alvo["id"]]
    m["queue"].append(alvo)
    _ordenar(m)
    return f"Aprovada: {alvo.get('title')}"


def acao_desbloquear(estado: Dict, p: Dict, user: Dict) -> str:
    m = config(estado)
    m["blocked"] = [] if p.get("all") else [v for v in m["blocked"] if v != p.get("videoId")]
    return "Bloqueios removidos."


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
    if "followStyle" in p:
        m["followStyle"] = bool(p.get("followStyle"))
    if "replayLiked" in p:
        m["replayLiked"] = bool(p.get("replayLiked"))
    if "autoplay" in p:
        m["autoplay"] = bool(p.get("autoplay"))
    if "cooldownMinutes" in p:
        try:
            m["cooldownMinutes"] = max(0, min(60, int(p.get("cooldownMinutes"))))
        except (TypeError, ValueError):
            pass
    if "requireApproval" in p:
        m["requireApproval"] = bool(p.get("requireApproval"))
        if not m["requireApproval"] and m["pending"]:  # desligou a aprovação: pendentes entram na fila
            m["queue"] += m["pending"]
            m["pending"] = []
            _ordenar(m)
    if "geoEnabled" in p or "geoLat" in p or "geoRadius" in p:
        g = dict(m.get("geo") or {})
        if "geoLat" in p and "geoLng" in p:
            try:
                lat, lng = float(p.get("geoLat")), float(p.get("geoLng"))
                if not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == 0 and lng == 0):
                    raise ValueError
                g.update({"lat": round(lat, 6), "lng": round(lng, 6), "setAt": _agora(), "setBy": user.get("name")})
            except (TypeError, ValueError):
                raise ErroMusica("Localização do bar inválida.")
        if "geoRadius" in p:
            try:
                g["radius"] = max(30, min(1000, int(p.get("geoRadius"))))
            except (TypeError, ValueError):
                pass
        if "geoEnabled" in p:
            g["enabled"] = bool(p.get("geoEnabled"))
            if g["enabled"] and not isinstance(g.get("lat"), (int, float)):
                raise ErroMusica("Marque primeiro a localização do bar (use o celular dentro do Imperador).")
        m["geo"] = g
    if "blockedWords" in p:
        m["blockedWords"] = ", ".join(w.strip() for w in str(p.get("blockedWords") or "").replace("\n", ",").split(",") if w.strip())[:2000]
    return "Regras de música salvas." if m["enabled"] else "Pedidos de música pausados."


def acao_biblioteca(estado: Dict, p: Dict, user: Dict) -> str:
    """Tira uma música (ou todas) das músicas guardadas."""
    m = config(estado)
    if p.get("all"):
        m["library"] = []
        return "Músicas guardadas apagadas."
    m["library"] = [x for x in m["library"] if x.get("videoId") != p.get("videoId")]
    return "Música tirada das guardadas."


def acao_link_novo(estado: Dict, p: Dict, user: Dict) -> str:
    estado.setdefault("tv", {})["salonKey"] = ""
    estado["tv"]["salonShort"] = ""
    chave_tv(estado)
    return "Novo link da TV do salão criado. O link antigo parou de funcionar."


def tv_salao(estado: Dict) -> Dict:
    """Tudo o que a TV do salão pode mostrar: nada de valores ou dados internos."""
    tv = estado.get("tv") if isinstance(estado.get("tv"), dict) else {}
    s = estado.get("settings") or {}
    call = tv.get("call") or None
    if call and call.get("at"):
        try:
            idade = (datetime.now() - datetime.fromisoformat(str(call["at"]))).total_seconds()
        except ValueError:
            idade = 999
        call = {k: call.get(k) for k in ("id", "name", "place", "message", "at")} if -120 < idade < 30 else None
    else:
        call = None
    return {
        "brandName": s.get("brandName") or "Imperador Lounge Bar",
        "instagram": s.get("instagram") or "",
        "promos": [x.get("text") for x in (tv.get("promos") or []) if x.get("active") is not False and x.get("text")][:10],
        "call": call,
        "birthdays": _homenagens(tv, "birthdays"),
        "kings": _homenagens(tv, "kings"),
        "music": publico(estado),
        "prices": _precos(estado) if tv.get("showPrices", True) is not False else [],
        "ads": _propagandas(estado, tv),
        "versao": versao_tv(),
    }


# TVs abertas agora e a versão da página de cada uma (só na memória): o painel avisa se alguma está desatualizada
_TVS: Dict[str, Dict] = {}
_VERSAO_TV = {"mtime": 0.0, "v": ""}


def versao_tv() -> str:
    arq = Path(__file__).resolve().parent / "public" / "salao" / "index.html"
    try:
        mtime = arq.stat().st_mtime
        if mtime != _VERSAO_TV["mtime"]:
            achou = re.search(r"tv\.js\?v=([a-z0-9]+)", arq.read_text(encoding="utf-8"))
            _VERSAO_TV.update(mtime=mtime, v=achou.group(1) if achou else "")
    except OSError:
        pass
    return _VERSAO_TV["v"]


def tv_vista(quem: str, versao: str) -> None:
    agora = time.time()
    for k in [k for k, x in list(_TVS.items()) if agora - x["at"] > 300]:
        _TVS.pop(k, None)
    if quem in _TVS or len(_TVS) < 100:
        _TVS[quem] = {"at": agora, "v": _txt(versao, 12)}


def tvs_ligadas() -> Dict:
    vivas = [x for x in list(_TVS.values()) if time.time() - x["at"] < 45]
    return {"total": len(vivas), "antigas": sum(x["v"] != versao_tv() for x in vivas)}


def _propagandas(estado: Dict, tv: Dict) -> Dict:
    ads = tv.get("ads") if isinstance(tv.get("ads"), dict) else {}
    return {"mode": modo_tv(estado), "seconds": int(ads.get("seconds") or 12),
            "showSeconds": int(ads.get("showSeconds") or 30), "everyMinutes": int(ads.get("everyMinutes") or 10),
            "sinceMs": int(ads.get("sinceMs") or 0),
            "slides": [{"image": x.get("image") or "", "text": x.get("text") or ""} for x in (ads.get("items") or []) if x.get("active") is not False],
            "menu": _precos(estado) if ads.get("menu", True) is not False else []}


def _segundos_tela(b: Dict) -> int:
    """Tempo da tela cheia de uma homenagem (as antigas guardavam só os minutos)."""
    return int(b.get("seconds") or 60 * (b.get("minutes") or 1))


def _homenagens(tv: Dict, chave: str) -> List[Dict]:
    """Aniversariantes ou reis do camarote ainda no ar; "party" = está nos minutos de tela cheia."""
    agora = datetime.now()
    saida = []
    for b in tv.get(chave) or []:
        if not isinstance(b, dict) or str(b.get("until") or "") <= agora.isoformat(timespec="seconds"):
            continue
        try:
            idade = (agora - datetime.fromisoformat(str(b.get("at")))).total_seconds()
        except ValueError:
            idade = 999
        saida.append({"id": b.get("id"), "name": b.get("name"), "table": b.get("table") or "",
                      "message": b.get("message") or "", "at": b.get("at"), "party": -120 < idade < _segundos_tela(b),
                      "pause": bool(b.get("pause")),
                      **{k: b[k] for k in ("title", "drink", "image") if k in b}})
    return saida[-6:]


def _precos(estado: Dict) -> List[Dict]:
    """Todos os itens ligados no cardápio, com descrição e preço (os mesmos que o cliente vê no QR)."""
    cats = {c.get("id"): c for c in (estado.get("categories") or []) if isinstance(c, dict)}
    ordem = lambda c: (float((cats.get(c) or {}).get("order") or 999))  # noqa: E731
    itens = []
    for i in estado.get("menuItems") or []:
        try:
            preco = float(i.get("price") or 0)
        except (TypeError, ValueError):
            preco = 0
        if i.get("available") is False or i.get("soldOut") or preco <= 0 or not i.get("name"):
            continue
        itens.append({"name": _txt(i.get("name"), 60), "price": round(preco, 2), "cat": i.get("categoryId") or "",
                      "desc": _txt(i.get("description"), 110)})
    itens.sort(key=lambda x: (ordem(x["cat"]), x["name"]))
    nomes = {k: re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]", "", str(c.get("name") or "")).strip() for k, c in cats.items()}
    for x in itens:
        x["cat"] = nomes.get(x["cat"], "")
    return itens[:300]

