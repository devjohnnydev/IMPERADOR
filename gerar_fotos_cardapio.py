# -*- coding: utf-8 -*-
"""
Gera as fotos dos itens do cardápio (public/cardapio/*.jpg) a partir da arte da
TABELA DE PREÇOS do Imperador. Cada item fica com a foto do seu próprio produto.

Uso:
    python gerar_fotos_cardapio.py caminho/da/tabela.jpg
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

W, H = 800, 600
RAIZ = os.path.dirname(os.path.abspath(__file__))
PASTA = os.path.join(RAIZ, "public", "cardapio")
# Fotos reais dos produtos (opcional): fotos_cardapio/<produto>.png substitui o recorte da arte.
# Garrafas em fundo branco são recortadas; CENAS são fotos de ambiente usadas inteiras.
FOTOS = os.path.join(RAIZ, "fotos_cardapio")
CENAS = {"corona", "balde"}

# Recortes na arte original (1023 x 1537)
BOX = {
    "beefeater": (12, 25, 128, 305),
    "absolut": (143, 40, 255, 320),
    "jack": (745, 20, 862, 358),
    "hookah": (862, 0, 1018, 365),
    "tanqueray": (48, 790, 107, 893),
    "lata": (52, 903, 104, 976),
    "corona": (55, 982, 100, 1048),
    "heineken": (55, 1057, 102, 1123),
    "agua": (58, 1200, 100, 1270),
    "redbull": (57, 1275, 102, 1343),
    "monster": (57, 1349, 102, 1418),
    "balde": (680, 1052, 1000, 1298),
    "x_redbull": (478, 410, 542, 488),
    "x_coco": (640, 408, 702, 490),
    "x_gelo": (858, 405, 928, 490),
}

# item do cardápio -> (produto principal, é combo?)
ITENS = {
    "imp-combo-beefeater": ("beefeater", True),
    "imp-combo-jack": ("jack", True),
    "imp-combo-absolut": ("absolut", True),
    "imp-combo-tanqueray": ("tanqueray", True),
    "imp-dose-beefeater": ("beefeater", False),
    "imp-dose-jack": ("jack", False),
    "imp-dose-absolut": ("absolut", False),
    "imp-dose-tanqueray": ("tanqueray", False),
    "imp-cerveja-lata": ("lata", False),
    "imp-corona": ("corona", False),
    "imp-heineken": ("heineken", False),
    "imp-balde-cerveja": ("balde", False),
    "imp-rosh": ("hookah", False),
    "imp-agua": ("agua", False),
    "imp-redbull": ("redbull", False),
    "imp-monster": ("monster", False),
}


def fundo():
    """Preto com brilho dourado no centro (mesmo clima da tabela de preços)."""
    bg = Image.new("RGB", (W, H), (8, 7, 5))
    glow = Image.new("L", (W, H), 0)
    ImageDraw.Draw(glow).ellipse((W * 0.18, H * 0.08, W * 0.82, H * 0.98), fill=255)
    glow = glow.filter(ImageFilter.GaussianBlur(110))
    ouro = Image.new("RGB", (W, H), (120, 84, 20))
    bg = Image.composite(ouro, bg, glow.point(lambda v: int(v * 0.55)))
    # moldura dourada fina
    d = ImageDraw.Draw(bg)
    d.rounded_rectangle((10, 10, W - 11, H - 11), radius=18, outline=(201, 160, 60), width=2)
    return bg


def foto_sem_fundo(arquivo):
    """Foto de produto em fundo branco -> recorte com transparência (preenche o branco a partir das bordas)."""
    im = Image.open(arquivo).convert("RGB")
    marca = (255, 0, 255)
    w, h = im.size
    pontos = [(x, y) for x in range(0, w, 8) for y in (0, h - 1)] + [(x, y) for y in range(0, h, 8) for x in (0, w - 1)]
    for p in pontos:
        r, g, b = im.getpixel(p)
        if min(r, g, b) > 225:
            ImageDraw.floodfill(im, p, marca, thresh=28)
    alfa = Image.new("L", im.size, 255)
    px, pa = im.load(), alfa.load()
    for y in range(h):
        for x in range(w):
            if px[x, y] == marca:
                pa[x, y] = 0
                px[x, y] = (8, 7, 5)
    alfa = alfa.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
    caixa = alfa.getbbox()
    return im.crop(caixa), alfa.crop(caixa)


def produto(img, nome, altura):
    arquivo = os.path.join(FOTOS, nome + ".png")
    if nome not in CENAS and os.path.exists(arquivo):
        c, m = foto_sem_fundo(arquivo)
        s = altura / c.height
        tam = (max(1, int(c.width * s)), int(altura))
        return c.resize(tam, Image.LANCZOS), m.resize(tam, Image.LANCZOS)
    c = img.crop(BOX[nome])
    s = altura / c.height
    c = c.resize((max(1, int(c.width * s)), int(altura)), Image.LANCZOS)
    c = c.filter(ImageFilter.UnsharpMask(radius=2, percent=90, threshold=2))
    # máscara com borda suave para fundir o recorte ao fundo
    m = Image.new("L", c.size, 0)
    f = max(6, int(min(c.size) * 0.08))
    ImageDraw.Draw(m).rounded_rectangle((f, f, c.width - f, c.height - f), radius=f, fill=255)
    m = m.filter(ImageFilter.GaussianBlur(f * 0.7))
    return c, m


def colar(bg, img, nome, altura, cx, cy):
    c, m = produto(img, nome, altura)
    bg.paste(c, (int(cx - c.width / 2), int(cy - c.height / 2)), m)
    return c.width


def mais(bg, cx, cy):
    d = ImageDraw.Draw(bg)
    d.rectangle((cx - 14, cy - 3, cx + 14, cy + 3), fill=(230, 190, 70))
    d.rectangle((cx - 3, cy - 14, cx + 3, cy + 14), fill=(230, 190, 70))


def gerar(arte):
    img = Image.open(arte).convert("RGB")
    os.makedirs(PASTA, exist_ok=True)
    for item, (prod, combo) in ITENS.items():
        bg = fundo()
        cena = os.path.join(FOTOS, prod + ".png")
        if prod in CENAS and os.path.exists(cena):
            # foto de ambiente: ocupa o cartão inteiro (corte central 4:3)
            f = Image.open(cena).convert("RGB")
            # tira margens brancas
            claro = f.convert("L").point(lambda v: 0 if v > 240 else 255)
            l, t, r, b = claro.getbbox() or (0, 0, f.width, f.height)
            f = f.crop((l + 4, t, r - 4, b))
            # fundo: a própria foto ampliada, desfocada e escurecida
            s = max(W / f.width, H / f.height)
            g = f.resize((int(f.width * s + 1), int(f.height * s + 1)), Image.LANCZOS)
            l, t = (g.width - W) // 2, (g.height - H) // 2
            bg = g.crop((l, t, l + W, t + H)).filter(ImageFilter.GaussianBlur(28))
            bg = Image.blend(bg, Image.new("RGB", (W, H), (8, 7, 5)), 0.45)
            # frente: a foto inteira, sem cortar
            s = min(W / f.width, H / f.height)
            f = f.resize((int(f.width * s), int(f.height * s)), Image.LANCZOS)
            bg.paste(f, ((W - f.width) // 2, (H - f.height) // 2))
        elif prod == "balde":
            colar(bg, img, prod, 430, W / 2, H / 2 + 10)
        elif prod == "hookah":
            colar(bg, img, prod, 540, W / 2, H / 2)
        elif combo:
            colar(bg, img, prod, 480, 175, H / 2)
            # acompanhamentos: 5 Red Bull + gelo de coco + saco de gelo
            x = 305
            for i, extra in enumerate(("x_redbull", "x_coco", "x_gelo")):
                if i:
                    mais(bg, x + 6, H / 2)
                    x += 34
                w = produto(img, extra, 120)[0].width
                colar(bg, img, extra, 120, x + w / 2, H / 2)
                x += w + 12
        else:
            colar(bg, img, prod, 500, W / 2, H / 2)
        destino = os.path.join(PASTA, item + ".jpg")
        bg.save(destino, "JPEG", quality=86, optimize=True, progressive=True)
        print("ok", destino)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    gerar(sys.argv[1])
