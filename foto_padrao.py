# -*- coding: utf-8 -*-
"""
Padrão das fotos do cardápio: 1200 x 900 (4:3), fundo preto com brilho dourado no centro
e o produto centralizado, sempre do mesmo jeito.

- Foto de produto em fundo branco ou preto: o fundo é recortado e o produto vai para o fundo dourado.
- Foto de ambiente (prato, mesa, bar): ocupa o quadro (corte central) ou, se for muito alta ou muito
  larga, aparece inteira sobre uma cópia desfocada dela mesma.

Usado pelo gerador (gerar_fotos_cardapio.py) e pelo envio de foto de item do cardápio no painel.
"""
import io

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

W, H = 1200, 900
ESCURO = (8, 7, 5)
# Área útil: o cardápio no celular mostra a foto quadrada (corte central), então o produto
# fica dentro do quadrado do meio, com folga.
CAIXA = (820, 780)


def fundo(w=W, h=H):
    """Preto com brilho dourado no centro (mesmo clima da tabela de preços)."""
    bg = Image.new("RGB", (w, h), ESCURO)
    glow = Image.new("L", (w, h), 0)
    ImageDraw.Draw(glow).ellipse((w * 0.18, h * 0.08, w * 0.82, h * 0.98), fill=255)
    glow = glow.filter(ImageFilter.GaussianBlur(w * 0.1375))
    ouro = Image.new("RGB", (w, h), (120, 84, 20))
    return Image.composite(ouro, bg, glow.point(lambda v: int(v * 0.55)))


def abrir(conteudo):
    im = Image.open(io.BytesIO(conteudo) if isinstance(conteudo, (bytes, bytearray)) else conteudo)
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
        if im.getchannel("A").getextrema()[0] < 250:   # PNG/WebP já recortado
            return im
    return im.convert("RGB")


def _borda(im, passo):
    w, h = im.size
    return [(x, y) for x in range(0, w, passo) for y in (0, h - 1)] + \
           [(x, y) for y in range(0, h, passo) for x in (0, w - 1)]


def recortar(im, forcar=None):
    """Tira o fundo liso (branco ou preto) que encosta nas bordas.
    Devolve (rgb, alfa) já cortados no produto, ou None se a foto não tiver fundo liso."""
    if im.mode == "RGBA":
        alfa = im.getchannel("A")
        caixa = alfa.point(lambda v: 255 if v > 8 else 0).getbbox()
        return (im.convert("RGB").crop(caixa), alfa.crop(caixa)) if caixa else None
    im = im.convert("RGB")
    # o preenchimento é feito numa cópia menor (rápido) e a máscara volta ao tamanho original
    escala = min(1.0, 900 / max(im.size))
    p = im.resize((max(1, int(im.width * escala)), max(1, int(im.height * escala))), Image.LANCZOS) if escala < 1 else im.copy()
    pontos = _borda(p, 6)
    claros = [pt for pt in pontos if min(p.getpixel(pt)) > 225]
    escuros = [pt for pt in pontos if max(p.getpixel(pt)) < 24]
    # fundo preto só conta se for liso (foto escura de ambiente não é recortada)
    lumi = [sum(p.getpixel(pt)) / 3 for pt in escuros] or [0]
    media = sum(lumi) / len(lumi)
    liso = (sum((v - media) ** 2 for v in lumi) / len(lumi)) ** 0.5 < 5
    tipo = forcar or ("branco" if len(claros) >= 0.7 * len(pontos) else
                      "preto" if len(escuros) >= 0.85 * len(pontos) and liso else None)
    if not tipo:
        return None
    marca = (255, 0, 255)
    for pt in (claros if tipo == "branco" else escuros):
        if p.getpixel(pt) != marca:
            ImageDraw.floodfill(p, pt, marca, thresh=28 if tipo == "branco" else 20)
    fora = ImageChops.difference(p, Image.new("RGB", p.size, marca)).convert("L").point(lambda v: 255 if v > 2 else 0)
    vazio = 1 - (sum(fora.histogram()[255:]) / (p.width * p.height))
    if not 0.06 < vazio < 0.95:
        return None
    fora = fora.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.0))
    if escala < 1:
        fora = fora.resize(im.size, Image.LANCZOS)
    caixa = fora.point(lambda v: 255 if v > 12 else 0).getbbox()
    return im.crop(caixa), fora.crop(caixa)


def encaixar(rgb, alfa, caixa=CAIXA, max_ampliar=3.0):
    s = min(caixa[0] / rgb.width, caixa[1] / rgb.height, max_ampliar)
    tam = (max(1, round(rgb.width * s)), max(1, round(rgb.height * s)))
    rgb, alfa = rgb.resize(tam, Image.LANCZOS), alfa.resize(tam, Image.LANCZOS)
    if s > 1.4:   # ampliou bastante: devolve um pouco da nitidez
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=2, percent=70, threshold=2))
    return rgb, alfa


def colar(bg, rgb, alfa, cx, cy):
    bg.paste(rgb, (round(cx - rgb.width / 2), round(cy - rgb.height / 2)), alfa)


def _sem_margem_branca(im):
    claro = im.convert("L").point(lambda v: 0 if v > 225 else 255)
    caixa = claro.getbbox()
    if caixa and (caixa[2] - caixa[0]) * (caixa[3] - caixa[1]) < 0.97 * im.width * im.height:
        f = 4   # tira também a borda clara que sobra no limite
        return im.crop((caixa[0] + f, caixa[1] + f, caixa[2] - f, caixa[3] - f))
    return im


def cena(im):
    """Foto de ambiente no quadro 4:3."""
    im = _sem_margem_branca(im.convert("RGB"))
    r = im.width / im.height
    if 1.15 <= r <= 1.6:   # perto de 4:3: preenche o quadro (corte central)
        return ImageOps.fit(im, (W, H), Image.LANCZOS, centering=(0.5, 0.5))
    bg = ImageOps.fit(im, (W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(40))
    bg = Image.blend(bg, Image.new("RGB", (W, H), ESCURO), 0.5)
    s = min(W / im.width, H / im.height)
    f = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    bg.paste(f, ((W - f.width) // 2, (H - f.height) // 2))
    return bg


def produto(rgb, alfa, caixa=CAIXA, max_ampliar=3.0):
    bg = fundo()
    rgb, alfa = encaixar(rgb, alfa, caixa, max_ampliar)
    colar(bg, rgb, alfa, W / 2, H / 2)
    return bg


def jpeg(im, qualidade=86):
    buf = io.BytesIO()
    im.convert("RGB").save(buf, "JPEG", quality=qualidade, optimize=True, progressive=True)
    return buf.getvalue()


def padronizar(conteudo):
    """Bytes de qualquer foto -> bytes JPEG 1200x900 no padrão do cardápio."""
    im = abrir(conteudo)
    rec = recortar(im)
    return jpeg(produto(*rec) if rec else cena(im))
