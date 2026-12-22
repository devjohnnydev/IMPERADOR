# -*- coding: utf-8 -*-
"""
Gera TODAS as fotos do cardápio (public/cardapio/*.jpg) no mesmo padrão: 1200 x 900, fundo preto
com brilho dourado e o produto centralizado (ver foto_padrao.py).

Fontes:
  - fotos_cardapio/*.png: garrafas em fundo branco (recortadas);
  - fotos_cardapio/combo-*.jpg: fotos dos combos enviadas pelo bar (fundo preto, recortadas);
  - fotos_cardapio/gatorade.jpg, vinho.jpg, salgadinho.jpg: fotos livres (domínio público / CC0, Wikimedia Commons);
  - a arte da TABELA DE PREÇOS (argumento) para latas, long necks, água, energéticos e narguilé;
  - garrafas desenhadas aqui (sem logotipo de marca) para os produtos que ainda não têm foto.

Itens do painel com nome (não imp-*) ganham o arquivo <nome-do-item>.jpg (ver erp._slug_foto).

Uso:
    python gerar_fotos_cardapio.py caminho/da/tabela.jpg
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

import foto_padrao as fp

W, H = fp.W, fp.H
RAIZ = os.path.dirname(os.path.abspath(__file__))
PASTA = os.path.join(RAIZ, "public", "cardapio")
FOTOS = os.path.join(RAIZ, "fotos_cardapio")
FONTE = os.path.join(FOTOS, "Cinzel.ttf")

# Recortes na arte original (1023 x 1537)
BOX = {
    "hookah": (862, 0, 1018, 365),
    "lata": (52, 903, 104, 976),
    "heineken": (55, 1057, 102, 1123),
    "agua": (58, 1200, 100, 1270),
    "redbull": (57, 1275, 102, 1343),
    "monster": (57, 1349, 102, 1418),
}


def arq(nome):
    return os.path.join(FOTOS, nome)


def fonte(tam, peso=700):
    f = ImageFont.truetype(FONTE, tam)
    try:
        f.set_variation_by_axes([peso])
    except Exception:
        pass
    return f


# ---------------------------------------------------------------------------
# Peças (rgb, alfa) já recortadas
# ---------------------------------------------------------------------------
def peca_foto(nome, forcar=None, caixa=None):
    im = fp.abrir(open(arq(nome), "rb").read())
    if caixa:
        im = im.crop(caixa)
    rec = fp.recortar(im, forcar)
    if not rec:
        raise SystemExit(f"não consegui recortar {nome}")
    return rec


def peca_poligono(nome, pontos, fade=40):
    """Garrafa de uma foto com outros produtos encostados: recorta pelo contorno desenhado."""
    im = fp.abrir(open(arq(nome), "rb").read()).convert("RGB")
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).polygon(pontos, fill=255)
    if fade:   # base esfumada (gelo, frutas na frente)
        base = max(y for _, y in pontos)
        px = m.load()
        for y in range(base - fade, base + 1):
            k = (base - y) / fade
            for x in range(im.width):
                if px[x, y]:
                    px[x, y] = int(px[x, y] * k)
    m = m.filter(ImageFilter.GaussianBlur(1.2))
    caixa = m.getbbox()
    return im.crop(caixa), m.crop(caixa)


def peca_arte(img, nome):
    c = img.crop(BOX[nome])
    m = Image.new("L", c.size, 0)
    f = max(3, int(min(c.size) * 0.08))
    ImageDraw.Draw(m).rounded_rectangle((f, f, c.width - f, c.height - f), radius=f, fill=255)
    return c, m.filter(ImageFilter.GaussianBlur(f * 0.7))


def lado_a_lado(pecas, alturas, gap=26, alinhar="base"):
    """Junta várias peças numa só (mesma linha de base)."""
    redim = []
    for (c, m), h in zip(pecas, alturas):
        s = h / c.height
        t = (max(1, round(c.width * s)), round(h))
        redim.append((c.resize(t, Image.LANCZOS), m.resize(t, Image.LANCZOS)))
    larg = sum(c.width for c, _ in redim) + gap * (len(redim) - 1)
    alt = max(c.height for c, _ in redim)
    rgb, alfa = Image.new("RGB", (larg, alt), fp.ESCURO), Image.new("L", (larg, alt), 0)
    x = 0
    for c, m in redim:
        y = alt - c.height if alinhar == "base" else (alt - c.height) // 2
        rgb.paste(c, (x, y), m)
        alfa.paste(m, (x, y), m)
        x += c.width + gap
    return rgb, alfa


def empilhar(pecas, gap=14):
    larg = max(c.width for c, _ in pecas)
    alt = sum(c.height for c, _ in pecas) + gap * (len(pecas) - 1)
    rgb, alfa = Image.new("RGB", (larg, alt), fp.ESCURO), Image.new("L", (larg, alt), 0)
    y = 0
    for c, m in pecas:
        x = (larg - c.width) // 2
        rgb.paste(c, (x, y), m)
        alfa.paste(m, (x, y), m)
        y += c.height + gap
    return rgb, alfa


def acompanhamentos():
    """Gelos de coco + Red Bull, recortados da foto do combo enviada pelo bar."""
    coco = peca_foto("combo-jack-maca.jpg", "preto", (186, 52, 474, 250))
    rb = peca_foto("combo-jack-maca.jpg", "preto", (194, 256, 468, 468))
    larg = max(coco[0].width, rb[0].width)
    norm = []
    for c, m in (coco, rb):
        s = larg / c.width
        t = (larg, round(c.height * s))
        norm.append((c.resize(t, Image.LANCZOS), m.resize(t, Image.LANCZOS)))
    return empilhar(norm, 10)


def combo(garrafa, extras):
    """Garrafa à esquerda e acompanhamentos à direita (mesmo jeito das fotos de combo do bar)."""
    g = garrafa
    alt = 1000
    eg = alt / g[0].height
    g = (g[0].resize((round(g[0].width * eg), alt), Image.LANCZOS), g[1].resize((round(g[1].width * eg), alt), Image.LANCZOS))
    ea = alt * 0.92 / extras[0].height
    e = (extras[0].resize((round(extras[0].width * ea), round(extras[0].height * ea)), Image.LANCZOS),
         extras[1].resize((round(extras[1].width * ea), round(extras[1].height * ea)), Image.LANCZOS))
    return lado_a_lado([g, e], [g[0].height, e[0].height], gap=40)


# ---------------------------------------------------------------------------
# Garrafas e latas desenhadas (sem logotipo de marca)
# ---------------------------------------------------------------------------
def _grad_v(tam, topo, base):
    g = Image.new("RGB", (1, 256))
    for y in range(256):
        k = y / 255
        g.putpixel((0, y), tuple(int(topo[i] + (base[i] - topo[i]) * k) for i in range(3)))
    return g.resize(tam)


def _texto_centro(d, cx, y, txt, f, cor, max_larg=None):
    while max_larg and d.textlength(txt, font=f) > max_larg and f.size > 14:
        f = fonte(f.size - 2)
    w = d.textlength(txt, font=f)
    d.text((cx - w / 2, y), txt, font=f, fill=cor)
    return f.size


def garrafa(linha1, linha2, vidro, liquido, rotulo, tinta, tampa, forma="redonda"):
    """Garrafa estilizada desenhada em 2x e reduzida (bordas lisas)."""
    S = 2
    w, h = 420 * S, 1100 * S
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    m = Image.new("L", (w, h), 0)
    dm = ImageDraw.Draw(m)
    cx = w // 2
    if forma == "quadrada":
        corpo = (40 * S, 380 * S, w - 40 * S, h - 20 * S)
        dm.rounded_rectangle(corpo, radius=40 * S, fill=255)
        dm.polygon([(cx - 70 * S, 200 * S), (cx + 70 * S, 200 * S), (w - 40 * S, 400 * S), (40 * S, 400 * S)], fill=255)
    else:
        corpo = (50 * S, 430 * S, w - 50 * S, h - 20 * S)
        dm.rounded_rectangle(corpo, radius=60 * S, fill=255)
        dm.ellipse((50 * S, 250 * S, w - 50 * S, 620 * S), fill=255)
    dm.rounded_rectangle((cx - 52 * S, 70 * S, cx + 52 * S, 330 * S), radius=18 * S, fill=255)   # gargalo
    # vidro + líquido
    base = _grad_v((w, h), tuple(min(255, c + 40) for c in vidro), vidro)
    liq = _grad_v((w, h), tuple(min(255, c + 30) for c in liquido), tuple(int(c * 0.6) for c in liquido))
    nivel = Image.new("L", (w, h), 0)
    ImageDraw.Draw(nivel).rectangle((0, 470 * S, w, h), fill=210)
    corpo_rgb = Image.composite(liq, base, nivel)
    im.paste(corpo_rgb, (0, 0), m)
    d = ImageDraw.Draw(im)
    # tampa
    d.rounded_rectangle((cx - 60 * S, 20 * S, cx + 60 * S, 150 * S), radius=14 * S, fill=tampa)
    d.rectangle((cx - 60 * S, 120 * S, cx + 60 * S, 132 * S), fill=tuple(int(c * 0.7) for c in tampa))
    # rótulo
    rl = (cx - 165 * S, 640 * S, cx + 165 * S, 960 * S)
    d.rounded_rectangle(rl, radius=16 * S, fill=rotulo)
    d.rounded_rectangle((rl[0] + 10 * S, rl[1] + 10 * S, rl[2] - 10 * S, rl[3] - 10 * S), radius=12 * S, outline=tinta, width=3 * S)
    d.line((cx - 90 * S, 790 * S, cx + 90 * S, 790 * S), fill=tinta, width=2 * S)
    _texto_centro(d, cx, 690 * S, linha1, fonte(64 * S), tinta, 290 * S)
    _texto_centro(d, cx, 812 * S, linha2, fonte(42 * S, 600), tinta, 290 * S)
    # brilho do vidro
    brilho = Image.new("L", (w, h), 0)
    ImageDraw.Draw(brilho).rounded_rectangle((cx - 150 * S, 300 * S, cx - 110 * S, h - 80 * S), radius=20 * S, fill=110)
    brilho = brilho.filter(ImageFilter.GaussianBlur(14 * S))
    im = Image.composite(Image.new("RGBA", (w, h), (255, 255, 255, 255)), im, Image.composite(brilho, Image.new("L", (w, h), 0), m))
    im.putalpha(m)
    im = im.resize((w // S, h // S), Image.LANCZOS)
    return im.convert("RGB"), im.getchannel("A")


def lata(txt, cor, S=2):
    w, h = 300 * S, 560 * S
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 20 * S, w, h - 10 * S), radius=34 * S, fill=255)
    metal = Image.new("RGB", (w, 1))
    for x in range(w):   # brilho metálico na horizontal
        k = abs((x / w) - 0.32)
        v = int(255 - min(1, k * 2.2) * 150)
        metal.putpixel((x, 0), (v, v, v))
    metal = metal.resize((w, h))
    corpo = Image.new("RGB", (w, h), cor)
    corpo = Image.blend(corpo, metal, 0.28)
    im.paste(corpo, (0, 0), m)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 20 * S, w, 70 * S), radius=30 * S, fill=(200, 202, 208))
    d.rounded_rectangle((0, h - 60 * S, w, h - 10 * S), radius=24 * S, fill=(185, 187, 194))
    f = fonte(52 * S)
    camada = Image.new("RGBA", (h, w), (0, 0, 0, 0))   # texto na vertical
    dc = ImageDraw.Draw(camada)
    _texto_centro(dc, h // 2, w // 2 - 36 * S, txt, f, (255, 255, 255), h - 160 * S)
    im.alpha_composite(camada.rotate(90, expand=True))
    im.putalpha(m)
    im = im.resize((w // S, h // S), Image.LANCZOS)
    return im.convert("RGB"), im.getchannel("A")


def selo(bg, txt):
    """Selinho dourado no canto (ex.: balde com 6)."""
    d = ImageDraw.Draw(bg)
    f = fonte(40)
    tw = d.textlength(txt, font=f)
    x0, y0 = W - tw - 120, 60
    d.rounded_rectangle((x0, y0, x0 + tw + 60, y0 + 74), radius=37, fill=(18, 15, 8), outline=(226, 182, 90), width=3)
    d.text((x0 + 30, y0 + 12), txt, font=f, fill=(236, 196, 96))
    return bg


# ---------------------------------------------------------------------------
def gerar(arte):
    img = Image.open(arte).convert("RGB")
    os.makedirs(PASTA, exist_ok=True)
    extras = acompanhamentos()

    g = {
        "absolut": peca_foto("absolut.png"), "beefeater": peca_foto("beefeater.png"),
        "jack": peca_foto("jack.png"), "tanqueray": peca_foto("tanqueray.png"),
        "jack-maca": peca_foto("combo-jack-maca.jpg", "preto", (10, 10, 186, 480)),
        "beefeater-pink": peca_poligono("combo-beefeater-pink.jpg", [
            (560, 15), (705, 15), (712, 200), (780, 270), (792, 300), (792, 1010),
            (482, 1010), (482, 300), (495, 270), (552, 200)], fade=50),
        "black": peca_poligono("combo-whiskey-black.jpg", [
            (281, 45), (306, 45), (308, 112), (335, 135), (352, 160), (356, 175), (356, 418),
            (249, 418), (249, 175), (254, 160), (270, 135), (279, 112)], fade=0),
        "bossa": garrafa("TANQUERAY", "Bossa Nova", (215, 225, 218), (240, 140, 30), (250, 236, 200), (30, 100, 60), (30, 100, 60), "quadrada"),
        "gordons": garrafa("GORDON'S", "London Dry Gin", (200, 214, 206), (226, 232, 226), (240, 200, 60), (140, 20, 20), (180, 30, 30)),
        "askov": garrafa("ASKOV", "Vodka", (205, 215, 225), (230, 236, 242), (30, 50, 110), (236, 236, 240), (30, 50, 110)),
        "raspberry": garrafa("ABSOLUT", "Raspberri", (190, 40, 70), (210, 60, 90), (245, 240, 240), (170, 30, 60), (150, 150, 155)),
        "royal": peca_foto(os.path.join("..", "public", "img", "royal-salute-21.webp")),
    }

    fotos = {}
    # Doses e garrafa: só a garrafa
    for nome, chave in (("imp-dose-absolut", "absolut"), ("imp-dose-beefeater", "beefeater"), ("imp-dose-jack", "jack"),
                        ("imp-dose-tanqueray", "tanqueray"), ("dose-jack-daniels-maca", "jack-maca"),
                        ("dose-beefeater-pink", "beefeater-pink"), ("dose-whiskey-black", "black"),
                        ("dose-tanqueray-bossa-nova", "bossa"), ("dose-gordons", "gordons"), ("dose-askov", "askov"),
                        ("imp-garrafa-royal-salute", "royal")):
        fotos[nome] = fp.produto(*g[chave])
    # Combos: fotos do bar (recortadas) ou garrafa + acompanhamentos
    for nome, origem in (("imp-combo-jack", "combo-jack.jpg"), ("combo-jack-daniels-maca", "combo-jack-maca.jpg"),
                         ("combo-beefeater-pink", "combo-beefeater-pink.jpg"), ("combo-whiskey-black", "combo-whiskey-black.jpg")):
        fotos[nome] = fp.produto(*peca_foto(origem, "preto"))
    for nome, chave in (("imp-combo-absolut", "absolut"), ("imp-combo-beefeater", "beefeater"), ("imp-combo-tanqueray", "tanqueray"),
                        ("combo-tanqueray-bossa-nova", "bossa"), ("combo-gordons", "gordons"), ("combo-askov", "askov"),
                        ("combo-absolut-raspberry", "raspberry")):
        fotos[nome] = fp.produto(*combo(g[chave], extras))
    # Cervejas, água, energéticos e narguilé (arte da tabela)
    for nome, chave in (("imp-cerveja-lata", "lata"), ("imp-heineken", "heineken"), ("imp-agua", "agua"),
                        ("imp-redbull", "redbull"), ("imp-monster", "monster")):
        fotos[nome] = fp.produto(*peca_arte(img, chave), caixa=(820, 700), max_ampliar=12)
    fotos["imp-rosh"] = fp.produto(*peca_arte(img, "hookah"), max_ampliar=4)
    fotos["balde-imperial-c-6-heineken-long-neck-330ml"] = selo(fp.produto(*lado_a_lado(
        [peca_arte(img, "heineken")] * 3, [600, 640, 600], gap=10), caixa=(820, 700), max_ampliar=12), "BALDE · 6 UN")
    # Fotos de ambiente
    fotos["imp-corona"] = fp.cena(fp.abrir(open(arq("corona.png"), "rb").read()))
    fotos["imp-balde-cerveja"] = fp.cena(fp.abrir(open(arq("balde.png"), "rb").read()))
    fotos["balde-c-6-corona-extra-long-neck-330ml-limao"] = selo(fp.cena(fp.abrir(open(arq("corona.png"), "rb").read())), "BALDE · 6 UN")
    fotos["imp-gatorade"] = fp.produto(*peca_foto("gatorade.jpg"))
    fotos["imp-salgadinho"] = fp.cena(fp.abrir(open(arq("salgadinho.jpg"), "rb").read()))
    fotos["garrafa-de-vinho"] = fp.cena(fp.abrir(open(arq("vinho.jpg"), "rb").read()))
    fotos["imp-refri"] = fp.produto(*lado_a_lado([lata("COLA", (150, 20, 25)), lata("GUARANÁ", (30, 120, 45)),
                                                  lata("LARANJA", (225, 120, 20))], [560, 600, 560], gap=30))

    for nome, im in fotos.items():
        destino = os.path.join(PASTA, nome + ".jpg")
        with open(destino, "wb") as f:
            f.write(fp.jpeg(im))
        print("ok", destino)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    gerar(sys.argv[1])
