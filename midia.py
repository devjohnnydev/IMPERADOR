"""Imagens de outros sites (links https) são copiadas para o banco: se saírem do ar lá, aqui continuam."""
import hashlib
import ipaddress
import re
import socket
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, Iterator, List, Optional, Tuple

PARTES = ("settings", "home", "categories", "menuItems", "socialPosts")
LIMITE = 12 * 1024 * 1024
_CAMPO_IMAGEM = re.compile(r"image|cover|photo|foto|logo", re.I)
_ASSINATURAS = ((b"\xff\xd8\xff", "jpeg", "jpg"), (b"\x89PNG\r\n", "png", "png"), (b"GIF8", "gif", "gif"))


def externas(obj: Any, campo: str = "") -> Iterator[Tuple[Any, Any, str]]:
    """(onde, chave, link) de cada imagem que ainda depende de outro site."""
    for k, v in (obj.items() if isinstance(obj, dict) else enumerate(obj) if isinstance(obj, list) else ()):
        nome = k if isinstance(k, str) else campo
        if isinstance(v, str):
            if v.startswith("https://") and _CAMPO_IMAGEM.search(nome):
                yield obj, k, v
        elif isinstance(v, (dict, list)):
            yield from externas(v, nome)


def _conferir(url: str) -> None:
    """Só https e só endereço público (nunca a rede interna do servidor)."""
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" or not u.hostname:
        raise ValueError("link não permitido")
    for info in socket.getaddrinfo(u.hostname, u.port or 443, type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(info[4][0].split("%")[0]).is_global:
            raise ValueError("endereço interno não permitido")


class _Redireciona(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _conferir(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def baixar(url: str) -> Tuple[str, str, bytes]:
    _conferir(url)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "image/jpeg,image/png,image/webp,image/gif"})
    with urllib.request.build_opener(_Redireciona).open(req, timeout=25) as r:
        dados = r.read(LIMITE + 1)
    if len(dados) > LIMITE:
        raise ValueError("imagem grande demais")
    tipo = next(((m, e) for a, m, e in _ASSINATURAS if dados.startswith(a)), None)
    if not tipo and dados[:4] == b"RIFF" and dados[8:12] == b"WEBP":
        tipo = ("webp", "webp")
    if not tipo:
        raise ValueError("o link não é uma imagem")
    return f"web-{hashlib.sha1(url.encode()).hexdigest()[:20]}.{tipo[1]}", f"image/{tipo[0]}", dados


def guardar_externas(ler: Callable[[], Dict], salvar: Callable[[Dict], Any], trava: Any,
                     gravar: Callable[[str, str, bytes], None], falhas: Optional[set] = None) -> List[str]:
    """Baixa (sem segurar o sistema), grava no banco e troca os links. Devolve os links resolvidos."""
    falhas = falhas if falhas is not None else set()
    with trava:
        estado = ler()
        links = {u for p in PARTES for _, _, u in externas(estado.get(p), p)} - falhas
    trocas = {}
    for u in links:
        try:
            nome, mime, dados = baixar(u)
            gravar(nome, mime, dados)
            trocas[u] = f"/uploads/{nome}"
        except Exception as exc:
            falhas.add(u)
            print(f"[AVISO] Imagem de fora não copiada ({exc}): {u[:90]}")
    if trocas:
        with trava:
            estado = ler()
            for p in PARTES:
                for onde, chave, u in list(externas(estado.get(p), p)):
                    if u in trocas:
                        onde[chave] = trocas[u]
            salvar(estado)
        print(f"[OK] {len(trocas)} imagem(ns) de fora copiada(s) para o banco.")
    return list(trocas)
