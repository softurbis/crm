# Herramientas de captura: recorte por elementos, números sobre la pantalla y tema claro.
import os, json, urllib.request
from playwright.sync_api import sync_playwright
from panel import *
OUT = os.path.join(AQUI, '..', 'img2')
db = lambda t: json.loads(urllib.request.urlopen(URL + '/__db?t=' + t).read())
def lote(mz, lt, p=VALLE): return next(l for l in db('lots') if l['mz'] == mz and l['lt'] == str(lt) and l['project_id'] == p)
def tic(pg, n=1, ms=600):
    for _ in range(n): pg.clock.run_for(ms); pg.wait_for_timeout(110)
CSS = ".__ch{min-width:17px!important;height:17px!important;font:700 11px/17px 'Segoe UI'!important}" + ".__m{position:absolute;z-index:99999;min-width:23px;height:23px;border-radius:12px;background:#d2602a;color:#fff;font:700 13.5px/23px 'Segoe UI',sans-serif;text-align:center;box-shadow:0 0 0 2px #fff,0 2px 6px rgba(0,0,0,.35);pointer-events:none}.__r{position:absolute;z-index:99998;border:2.5px solid #d2602a;border-radius:9px;pointer-events:none;box-shadow:0 0 0 1.5px rgba(255,255,255,.8)}"
def marca(pg, marcas, anillo=True):
    """marcas = [(locator, 'n', lado)]; lado: ti (arriba izq) td (arriba der) l (izquierda) r (derecha)"""
    pg.evaluate("c=>{if(!document.getElementById('__s')){const s=document.createElement('style');s.id='__s';s.textContent=c;document.head.appendChild(s)}}", CSS)
    for m in marcas:
        loc, n = m[0], m[1]; lado = m[2] if len(m) > 2 else 'ti'; an = m[3] if len(m) > 3 else anillo; ch = len(m) > 4 and m[4]
        try: b = loc.bounding_box(timeout=1500)
        except Exception: b = None
        if not b: print('   sin caja: marca', n); continue
        pg.evaluate("""([b,n,lado,an,ch])=>{const sx=window.scrollX,sy=window.scrollY,h=document.body;const p=(c,x,y,w,hh,t)=>{const e=document.createElement('div');e.className=c;e.style.left=x+'px';e.style.top=y+'px';if(w){e.style.width=w+'px';e.style.height=hh+'px'}e.textContent=t||'';h.appendChild(e)};
        if(an)p('__r',b.x+sx-4,b.y+sy-4,b.width+8,b.height+8);const X={ti:b.x-15,td:b.x+b.width-11,l:b.x-34,r:b.x+b.width+8,bi:b.x-15,c:b.x+b.width-8}[lado],Y={ti:b.y-17,td:b.y-17,l:b.y+b.height/2-13,r:b.y+b.height/2-13,bi:b.y+b.height-9,c:b.y-10}[lado];p('__m'+(ch?' __ch':''),X+sx,Y+sy,0,0,n)}""", [b, str(n), lado, an, ch])
def limpia(pg): pg.evaluate("document.querySelectorAll('.__m,.__r').forEach(e=>e.remove())")
def recorta(pg, nombre, desde=None, hasta=None, x=None, w=None, alto=None, pad=12, arriba=None):
    """recorta una franja del contenido: desde el borde superior de `desde` hasta el inferior de `hasta` (o `alto`)"""
    main = pg.locator('main').bounding_box() if pg.locator('main').count() else {'x': 0, 'y': 0, 'width': pg.viewport_size['width'], 'height': 900}
    X = main['x'] if x is None else x; W = main['width'] if w is None else w
    y0 = (desde.bounding_box()['y'] - pad) if desde is not None else (arriba if arriba is not None else 0)
    y1 = (hasta.bounding_box()['y'] + hasta.bounding_box()['height'] + pad) if hasta is not None else y0 + (alto or 600)
    y0 = max(0, y0); pg.screenshot(path=os.path.join(OUT, nombre + '.png'), clip={'x': X, 'y': y0, 'width': W, 'height': max(10, y1 - y0)}, full_page=False)
    print('  ', nombre, round(W), 'x', round(y1 - y0))
def caja(pg, nombre, loc, pad=10):
    b = loc.bounding_box(); pg.screenshot(path=os.path.join(OUT, nombre + '.png'), clip={'x': max(0, b['x'] - pad), 'y': max(0, b['y'] - pad), 'width': b['width'] + 2 * pad, 'height': b['height'] + 2 * pad}); print('  ', nombre, round(b['width']), 'x', round(b['height']))
def mosaico(nombres, salida, cols=3, ancho=640):
    from PIL import Image
    ims = [Image.open(os.path.join(OUT, n + '.png')).convert('RGB') for n in nombres]; ims = [i.resize((ancho, max(1, int(i.height * ancho / i.width)))) for i in ims]
    cs = [[] for _ in range(cols)]; al = [0] * cols
    for n, i in zip(nombres, ims): k = al.index(min(al)); cs[k].append((n, i)); al[k] += i.height + 14
    from PIL import ImageDraw
    s = Image.new('RGB', (cols * (ancho + 14), max(al)), '#777'); d = ImageDraw.Draw(s)
    for k, c in enumerate(cs):
        y = 0
        for n, i in c: s.paste(i, (k * (ancho + 14), y)); d.text((k * (ancho + 14) + 4, y + 2), n, fill='#d00'); y += i.height + 14
    s.save(salida)

def cont(loc, maxw=420, minw=0):
    """caja del ancestro más grande que no pase de maxw de ancho"""
    return loc.evaluate("(e,[mx,mn])=>{let r=e;for(let x=e;x&&x!==document.body;x=x.parentElement){const w=x.getBoundingClientRect().width;if(w<=mx&&w>=mn)r=x;if(w>mx)break}const b=r.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height}}", [maxw, minw])
HECHAS = []
def clip(pg, nombre, x, y, w, h):
    pg.screenshot(path=os.path.join(OUT, nombre + '.png'), clip={'x': max(0, x), 'y': max(0, y), 'width': w, 'height': h}); HECHAS.append(nombre); print('  ', nombre, round(w), 'x', round(h))
def franja(pg, nombre, y0, y1, pad=0):
    m = pg.locator('main').bounding_box(); clip(pg, nombre, m['x'], y0, m['width'], y1 - y0)
