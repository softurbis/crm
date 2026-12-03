# Fotos de perfil de los dos grupos de Telegram (Telegram recorta en círculo).
# Símbolo: los mismos polígonos de src/components/Logo.jsx (viewBox 0 0 100 100).
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = r'C:\Claude\Projects\Sistema CRM\crm\docs\logos-telegram'
os.makedirs(OUT, exist_ok=True)
S, K = 1024, 3                     # tamaño final y sobremuestreo
N = S * K
F = r'C:\Windows\Fonts'
def fuente(tam, nombres=('Montserrat-Bold.ttf', 'Montserrat-SemiBold.ttf', 'Poppins-SemiBold.ttf', 'seguisb.ttf', 'segoeuib.ttf', 'arialbd.ttf')):
    for base in (F, os.path.expandvars(r'%LOCALAPPDATA%\Microsoft\Windows\Fonts')):
        for n in nombres:
            p = os.path.join(base, n)
            if os.path.exists(p):
                return ImageFont.truetype(p, tam)
    raise SystemExit('sin fuente')

PIEZAS = [([(50, 4), (63, 17), (50, 30), (37, 17)], 0), ([(33, 14), (47, 26), (47, 64), (33, 52)], 0),
          ([(67, 14), (53, 26), (53, 64), (67, 52)], 1), ([(8, 50), (30, 50), (44, 64), (22, 64)], 0),
          ([(92, 50), (70, 50), (56, 64), (78, 64)], 1)]

def texto_espaciado(d, cx, y, t, f, color, sep):
    anchos = [d.textlength(c, font=f) for c in t]
    total = sum(anchos) + sep * (len(t) - 1)
    x = cx - total / 2
    for c, a in zip(t, anchos):
        d.text((x, y), c, font=f, fill=color, anchor='ls')
        x += a + sep
    return total

def hacer(nombre, palabra, fondo, fondo2, claro, oscuro, letra, aro, tam, sep):
    im = Image.new('RGB', (N, N), fondo)
    # degradado radial suave
    luz = Image.new('L', (N, N), 0)
    ImageDraw.Draw(luz).ellipse([N * .12, N * .02, N * .88, N * .78], fill=255)
    luz = luz.filter(ImageFilter.GaussianBlur(N * .16))
    im.paste(Image.new('RGB', (N, N), fondo2), (0, 0), luz)
    d = ImageDraw.Draw(im)
    # aro fino dentro del círculo que recorta Telegram
    m, g = N * .035, int(N * .010)
    d.ellipse([m, m, N - m, N - m], outline=aro, width=g)
    # símbolo: el dibujo ocupa x 8..92 (84) e y 4..64 (60)
    ancho = N * .52
    e = ancho / 84
    x0, y0 = N / 2 - 50 * e, N * .218 - 4 * e
    for pts, k in PIEZAS:
        d.polygon([(x0 + x * e, y0 + y * e) for x, y in pts], fill=(claro, oscuro)[k])
    # URBIS GROUP pequeño y la palabra del grupo
    texto_espaciado(d, N / 2, N * .683, 'URBIS GROUP', fuente(int(N * .040)), letra, N * .011)
    total = texto_espaciado(d, N / 2, N * .683 + N * .020 + tam * N * .78, palabra, fuente(int(N * tam)), letra, N * sep)
    im = im.resize((S, S), Image.LANCZOS)
    ruta = os.path.join(OUT, nombre)
    im.save(ruta, 'PNG')
    print(nombre, 'ancho de la palabra', round(total / N * 100), '% del lienzo')
    return im

g = hacer('LOGO-GRUPO-GERENCIA-URBIS.png', 'GERENCIA', '#22301d', '#33452b', '#b9c9a4', '#f1f5ea', '#f4f7f0', '#8C9B7A', .112, .006)
a = hacer('LOGO-GRUPO-ADMINISTRACION-URBIS.png', 'ADMINISTRACIÓN', '#e6ecdc', '#fafcf7', '#8C9B7A', '#3B4A32', '#2f3d27', '#8C9B7A', .070, .004)

# hoja de prueba: recorte en círculo a tamaño de perfil, de cabecera y de lista de chats
hoja = Image.new('RGB', (1500, 640), '#17212b')
d = ImageDraw.Draw(hoja)
x = 40
for im in (g, a):
    for t, yy in ((420, 60),):
        r = im.resize((t, t), Image.LANCZOS); mk = Image.new('L', (t * 4, t * 4), 0); ImageDraw.Draw(mk).ellipse([0, 0, t * 4, t * 4], fill=255)
        hoja.paste(r, (x, yy), mk.resize((t, t), Image.LANCZOS))
    xx = x + 450
    for t in (128, 96, 54):
        r = im.resize((t, t), Image.LANCZOS); mk = Image.new('L', (t * 4, t * 4), 0); ImageDraw.Draw(mk).ellipse([0, 0, t * 4, t * 4], fill=255)
        hoja.paste(r, (xx, 60 + {128: 0, 96: 160, 54: 290}[t]), mk.resize((t, t), Image.LANCZOS))
    x += 720
hoja.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'prueba_logos.png'))
