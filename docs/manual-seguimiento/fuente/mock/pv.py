# Motor de los videos del panel: 1) graba pantallas (Grab) 2) voz 3) compone cuadro por cuadro en paralelo.
# Uso desde un guion: python vN.py graba | voz | compone | prueba t1 t2…
import asyncio, array, json, os, subprocess, sys, wave, math, shutil
from PIL import Image, ImageDraw, ImageFilter
import imageio_ffmpeg
AQUI = os.path.dirname(os.path.abspath(__file__)); RAIZ = os.path.join(AQUI, '..', 'video'); FF = imageio_ffmpeg.get_ffmpeg_exe(); FPS = 25; SR = 24000
OUT = r'C:\Claude\Projects\Sistema CRM\crm\docs\manual-seguimiento\videos'
H = dict(w=1920, h=1080, vx=0, vy=0, vw=1920, vh=912, cw=1340, ch=636.5, dsf=2)      # horizontal
Vt = dict(w=1080, h=1920, vx=72, vy=214, vw=936, vh=1380, cw=400, ch=589.7, dsf=2.6)  # vertical (celular)
def carpeta(n): d = os.path.join(RAIZ, n); os.makedirs(os.path.join(d, 'img'), exist_ok=True); return d

class Grab:
    def __init__(s, pg, nombre, F):
        s.pg, s.n, s.F, s.d = pg, nombre, F, carpeta(nombre); s.pasos = []; s.k = 0; s.movil = F is Vt; s.base = None
        for f in os.listdir(os.path.join(s.d, 'img')): os.remove(os.path.join(s.d, 'img', f))
    # ---- guion
    def paso(s, voz, cap=None, sub=None, pausa=.45, ini=.2):
        s.p = dict(voz=voz, sub=sub or voz, cap=cap, pausa=pausa, ev=[]); s.pasos.append(s.p); s.tt = ini
    def ev(s, *a): s.p['ev'].append(list(a))
    def en(s, t): s.tt = max(s.tt, t)
    def espera(s, x): s.tt += x
    def foto(s, fade=.2):
        s.k += 1; f = os.path.join(s.d, 'img', f'{s.k:05d}.jpg')
        s.pg.screenshot(path=f, type='jpeg', quality=93); s.ev('img', s.tt, s.k, fade)
    def tic(s, n=1, ms=600):
        for _ in range(n): s.pg.clock.run_for(ms); s.pg.wait_for_timeout(100)
    def ir(s, ruta, fade=.35, espera=1200):
        from panel import ir; ir(s.pg, ruta, espera); s.pg.mouse.move(5, 5); s.foto(fade); s.tt += fade
    def caja(s, loc):
        b = loc.bounding_box(timeout=4000)
        if not b: raise SystemExit('sin caja')
        return b
    def centro(s, loc, dx=.5, dy=.5): b = s.caja(loc); return b['x'] + b['width'] * dx, b['y'] + b['height'] * dy
    def ver(s, loc, margen=90, dur=.7):
        """si está fuera de la vista, desplaza suavemente hasta que se vea"""
        b = s.caja(loc); y0 = s.base[1] if s.base else 0; ch = y0 + s.base[2] * s.F['ch'] / s.F['cw'] if s.base else s.F['ch']; margen = min(margen, 70) if s.base else margen
        if b['y'] < y0 + margen: d = b['y'] - y0 - margen
        elif b['y'] + b['height'] > ch - margen: d = min(b['y'] - margen, b['y'] + b['height'] - ch + margen)
        else: return
        s.desliza(d, dur)
    def desliza(s, dy, dur=.9, sel=None):
        """desplazamiento animado de la ventana (o de un contenedor)"""
        n = max(2, int(dur * FPS / 1.5)); js = """([sel,n])=>{let e=sel?document.querySelector(sel):null;if(!e){const m=[...document.querySelectorAll('.modal,.modal-back,.modal-bg')].filter(x=>x.scrollHeight>x.clientHeight+4&&x.offsetParent!==null);e=m.find(x=>/(auto|scroll)/.test(getComputedStyle(x).overflowY))||document.scrollingElement}window.__sc=e;return e.scrollTop}"""
        y0 = s.pg.evaluate(js, [sel, n]); ult = 0
        for i in range(1, n + 1):
            u = i / n; e = 4 * u ** 3 if u < .5 else 1 - (-2 * u + 2) ** 3 / 2; s.pg.evaluate('y=>{window.__sc.scrollTop=y}', y0 + dy * e); s.pg.wait_for_timeout(12); s.tt += 1.5 / FPS; s.foto(0)
    def mover(s, loc=None, xy=None, dur=.6, dx=.5, dy=.5):
        if loc is not None: s.ver(loc); xy = s.centro(loc, dx, dy)
        s.ev('cur', s.tt, s.tt + dur, xy[0], xy[1]); s.tt += dur; s.xy = xy; return xy
    def onda(s): s.ev('ond', s.tt, s.xy[0], s.xy[1]); s.tt += .16
    def menu(s, texto, n=4, dur=.9):
        """toca una opción del menú de la izquierda (con su propio desplazamiento) y deja la página arriba"""
        l = s.pg.locator('aside a, nav a, aside button, nav button').filter(has_text=texto).first
        l.scroll_into_view_if_needed(); s.pg.wait_for_timeout(80); s.pg.evaluate('scrollTo(0,0)'); s.foto(.15); s.tt += .15
        b = s.caja(l); s.mover(xy=(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2), dur=dur); s.onda(); l.click(); s.tic(n); s.pg.evaluate('scrollTo(0,0)'); s.pg.wait_for_timeout(60); s.foto(.3); s.tt += .35
    def arriba(s): s.pg.evaluate('scrollTo(0,0)'); s.pg.wait_for_timeout(60); s.foto(.25); s.tt += .2
    def clic(s, loc, dur=.6, espera=.35, fade=.2, n=2, dx=.5, dy=.5, forzar=False):
        s.mover(loc, dur=dur, dx=dx, dy=dy); s.onda(); loc.click(force=forzar); s.tic(n); s.foto(fade); s.tt += espera
    def escribe(s, loc, texto, vel=.05, dur=.5, limpia=False):
        s.mover(loc, dur=dur); s.onda(); loc.click()
        if limpia: loc.fill('')
        s.foto(.1); paso = 2
        for i in range(0, len(texto), paso): s.pg.keyboard.type(texto[i:i + paso]); s.pg.wait_for_timeout(8); s.tt += paso * vel; s.foto(0)
        s.tic(1, 300); s.foto(0)
    def elige(s, loc, label=None, dur=.5, espera=.3, **k):
        s.mover(loc, dur=dur); s.onda(); loc.select_option(label=label, **k); s.tic(1); s.foto(.15); s.tt += espera
    def fecha(s, loc, v, dur=.5): s.mover(loc, dur=dur); s.onda(); loc.fill(v); s.tic(1); s.foto(.15); s.tt += .3
    def zoom(s, loc=None, rect=None, f=None, dur=.7, pad=26):
        """cámara: a un elemento (con margen) o a toda la pantalla (sin argumentos)"""
        F = s.F; cw, ch = F['cw'], F['ch']
        if loc is None and rect is None and s.base: r = [s.base[0], s.base[1], s.base[2], s.base[2] * ch / cw]
        elif loc is None and rect is None: r = [0, 0, cw, ch]
        else:
            b = s.caja(loc) if loc is not None else dict(zip(('x', 'y', 'width', 'height'), rect))
            w = b['width'] + 2 * pad; h = b['height'] + 2 * pad; asp = cw / ch
            if w / h < asp: w = h * asp
            else: h = w / asp
            mn = cw / (f or 2.1)
            if w < mn: w = mn; h = w / asp
            w = min(w, cw); h = w / asp
            cx = b['x'] + b['width'] / 2; cy = b['y'] + b['height'] / 2
            r = [min(max(0, cx - w / 2), cw - w), min(max(0, cy - h / 2), ch - h), w, h]
        s.ev('cam', s.tt, s.tt + dur, *r); s.tt += dur * .6
    def vista(s, x=250, y=0, w=1090, dur=.6):
        """encuadre por defecto (sin el menú): de aquí en adelante zoom() vuelve a este"""
        s.base = (x, min(y, s.F['ch'] - w * s.F['ch'] / s.F['cw']), w); s.zoom(dur=dur)
    def todo(s, dur=.6): s.base = None; s.zoom(dur=dur)
    def anillo(s, loc=None, dur=2.2, rect=None, pad=5):
        b = s.caja(loc) if loc is not None else dict(zip(('x', 'y', 'width', 'height'), rect)); s.ev('ani', s.tt, s.tt + dur, b['x'] - pad, b['y'] - pad, b['width'] + 2 * pad, b['height'] + 2 * pad)
    def tarjeta(s, img, dur=99, lado='der', alto=.9): s.ev('tar', s.tt, s.tt + dur, os.path.abspath(img), lado, alto); s.tt += .3
    def escena(self, tipo, **k): self.ev("esc", self.tt, tipo, k)
    def cursor(s, si): s.ev('vis', s.tt, 1 if si else 0)
    def fin(s):
        for p in s.pasos: p['fin_ev'] = max([e[2] if e[0] in ('cur', 'cam') else e[1] + (.2 if e[0] in ('img', 'ond') else 0) for e in p['ev']] + [0])
        json.dump(dict(F=s.F, movil=s.movil, pasos=s.pasos), open(os.path.join(s.d, 'guion.json'), 'w', encoding='utf-8'), ensure_ascii=False); print(s.n, len(s.pasos), 'pasos', s.k, 'pantallas')

# ---------------------------------------------------------------- voz
def voz(n):
    import edge_tts
    d = carpeta(n); G = json.load(open(os.path.join(d, 'guion.json'), encoding='utf-8')); V = os.path.join(d, 'voz'); os.makedirs(V, exist_ok=True)
    async def una(i, texto):
        p = os.path.join(V, f'{i:02d}.mp3'); m = os.path.join(V, f'{i:02d}.txt')
        if os.path.exists(p) and os.path.getsize(p) > 2000 and os.path.exists(m) and open(m, encoding='utf-8').read() == texto: return
        for k in range(6):
            try: await edge_tts.Communicate(texto, 'es-PE-AlexNeural', rate='+3%').save(p); open(m, 'w', encoding='utf-8').write(texto); return
            except Exception as e: print('reintento', i, type(e).__name__); await asyncio.sleep(1.5 + k)
        raise SystemExit('sin audio')
    async def todas():
        for i, p in enumerate(G['pasos']): await una(i, p['voz'])
    asyncio.run(todas())
    def pcm(i):
        r = subprocess.run([FF, '-v', 'error', '-i', os.path.join(V, f'{i:02d}.mp3'), '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
        a = array.array('h'); a.frombytes(r); u = 260; ini = next((k for k, x in enumerate(a) if abs(x) > u), 0); fi = next((k for k in range(len(a) - 1, -1, -1) if abs(a[k]) > u), len(a) - 1)
        return a[max(0, ini - int(.05 * SR)):min(len(a), fi + int(.12 * SR))]
    t = .25; audio = []
    for i, p in enumerate(G['pasos']):
        a = pcm(i); p['t'] = round(t, 3); p['v'] = round(len(a) / SR, 3); p['dur'] = round(max(p['v'] + p['pausa'], p['fin_ev'] + .25), 3); audio.append((t, a)); t += p['dur']
        for e in p['ev']:
            e[1] = round(e[1] + p['t'], 3)
            if e[0] in ('cur', 'cam', 'ani', 'tar'): e[2] = round(e[2] + p['t'], 3)
            if e[0] == 'tar': e[2] = min(e[2], round(p['t'] + p['dur'], 3))
    G['total'] = round(t + .3, 3); buf = array.array('h', bytes(2 * int(G['total'] * SR)))
    for t0, a in audio: k = int(t0 * SR); buf[k:k + len(a)] = a
    with wave.open(os.path.join(d, 'voz.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(buf.tobytes())
    json.dump(G, open(os.path.join(d, 'linea.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    ts = lambda x: f'{int(x // 3600):02d}:{int(x % 3600 // 60):02d}:{int(x % 60):02d},{int((x % 1) * 1000):03d}'
    open(os.path.join(d, 'sub.srt'), 'w', encoding='utf-8').write(''.join(f"{i + 1}\n{ts(p['t'])} --> {ts(p['t'] + p['v'] + .25)}\n{p['sub']}\n\n" for i, p in enumerate(G['pasos'])))
    lentos = [(i, round(p['fin_ev'] - p['v'], 1)) for i, p in enumerate(G['pasos']) if p['fin_ev'] > p['v'] + 1.5]
    print(n, 'total', G['total'], 's; pasos con acción más larga que la voz:', lentos)

# ---------------------------------------------------------------- capas (subtítulos, portada, fin) con Chrome
CSSB = "*{box-sizing:border-box}html,body{margin:0}body{font-family:'Segoe UI','Segoe UI Emoji',sans-serif;color:#fff}"
def capas(n):
    from playwright.sync_api import sync_playwright
    d = carpeta(n); G = json.load(open(os.path.join(d, 'linea.json'), encoding='utf-8')); F = G['F']; W, Hh = F['w'], F['h']; C = os.path.join(d, 'capas'); os.makedirs(C, exist_ok=True)
    js = open(os.path.join(AQUI, '..', 'chat.js'), encoding='utf-8').read(); logo = js[js.index('const LOGO = `') + 14:js.index('`', js.index('const LOGO = `') + 15)].replace('0 0 100 100', '0 0 100 70')
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome'); pg = nav.new_page(viewport={'width': W, 'height': Hh}); cap = ''
        esc = lambda x: str(x).replace('&', '&amp;').replace('<', '&lt;')
        for i, q in enumerate(G['pasos']):
            cap = q['cap'] if q['cap'] is not None else cap
            if not G['movil']:
                h = f"<style>{CSSB}#b{{width:{W}px;height:{Hh - F['vh']}px;background:#1f2c1a;display:flex;align-items:center;gap:34px;padding:0 54px;border-top:4px solid #3f6b33}}#c{{flex:none;max-width:430px;background:#ffe2ad;color:#2b2008;font-weight:700;font-size:33px;line-height:1.15;border-radius:20px;padding:12px 24px}}#s{{flex:1;font-size:41px;line-height:1.22;font-weight:600;text-align:center}}</style><div id=b>{'<div id=c>' + esc(cap) + '</div>' if cap else ''}<div id=s>{esc(q['sub'])}</div></div>"
                pg.set_content(h); pg.locator('#b').screenshot(path=os.path.join(C, f'b{i:02d}.png'))
            else:
                h = f"<style>{CSSB}#b{{width:{W}px;height:{Hh}px;background:radial-gradient(840px 1040px at 50% 30%,#42593a,#1c2817);position:relative;text-align:center}}#c{{position:absolute;left:40px;right:40px;top:62px;font-size:52px;font-weight:700;color:#ffe2ad;line-height:1.15;height:120px;display:flex;align-items:center;justify-content:center}}#s{{position:absolute;left:54px;right:54px;top:{F['vy'] + F['vh'] + 24}px;bottom:30px;display:flex;align-items:center;justify-content:center;font-size:50px;line-height:1.24;font-weight:600;text-shadow:0 3px 10px rgba(0,0,0,.5)}}#t{{position:absolute;left:{F['vx'] - 18}px;top:{F['vy'] - 18}px;width:{F['vw'] + 36}px;height:{F['vh'] + 36}px;border-radius:62px;background:#0e140c;box-shadow:0 24px 70px rgba(0,0,0,.45)}}</style><div id=b><div id=c>{esc(cap)}</div><div id=t></div><div id=s>{esc(q['sub'])}</div></div>"
                pg.set_content(h); pg.locator('#b').screenshot(path=os.path.join(C, f'b{i:02d}.png'))
        for i, q in enumerate(G['pasos']):
            for e in q['ev']:
                if e[0] != 'esc' or e[2] not in ('portada', 'fin', 'lista'): continue
                k = e[3]; z = 1 if not G['movil'] else 1.35
                cuerpo = f"<p class=m>{esc(k.get('m', ''))}</p><h1>{esc(k['t'])}</h1><p class=s>{esc(k.get('s', ''))}</p>" if e[2] != 'lista' else f"<h2>{esc(k['t'])}</h2>" + ''.join(f"<div class=it><i>{j + 1}</i><div><b>{esc(a)}</b><span>{esc(b)}</span></div></div>" for j, (a, b) in enumerate(k['l']))
                h = f"<style>{CSSB}#b{{width:{W}px;height:{Hh}px;background:radial-gradient({W * .62}px {Hh * .7}px at 50% 38%,#42593a,#1c2817);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 {90 * z}px}}svg{{width:{250 * z}px}}h1{{font-size:{88 * z}px;line-height:1.08;margin:{30 * z}px 0 {14 * z}px}}.m{{font-size:{36 * z}px;color:#ffe2ad;font-weight:700;margin:{26 * z}px 0 0}}.s{{overflow-wrap:anywhere;font-size:{38 * z}px;color:#dbe5cf;margin:0;max-width:{1250 if not G['movil'] else 900}px;line-height:1.35}}h2{{font-size:{54 * z}px;margin:0 0 {30 * z}px;color:#ffe2ad}}.it{{display:flex;gap:26px;align-items:center;text-align:left;background:#fff;color:#1c2418;border-radius:26px;padding:22px 34px;margin:0 0 20px;width:{1180 if not G['movil'] else 900}px}}.it i{{flex:none;width:70px;height:70px;border-radius:50%;background:#3f6b33;color:#fff;font-style:normal;font-weight:700;font-size:36px;display:flex;align-items:center;justify-content:center}}.it b{{display:block;font-size:40px;line-height:1.2}}.it span{{font-size:32px;color:#4c5844}}</style><div id=b>{logo if e[2] != 'lista' else ''}{cuerpo}</div>"
                pg.set_content(h); f = os.path.join(C, f'esc{i:02d}.png'); pg.locator('#b').screenshot(path=f)
        nav.close()

# ---------------------------------------------------------------- composición
ease = lambda x: 0 if x <= 0 else 1 if x >= 1 else (4 * x ** 3 if x < .5 else 1 - (-2 * x + 2) ** 3 / 2)
def cursor_img(movil):
    S = 4
    if movil:
        i = Image.new('RGBA', (120 * S, 120 * S), (0, 0, 0, 0)); d = ImageDraw.Draw(i); d.ellipse((8 * S, 8 * S, 112 * S, 112 * S), fill=(255, 255, 255, 95), outline=(40, 60, 30, 150), width=6 * S); return i.resize((120, 120), Image.LANCZOS), (60, 60)
    i = Image.new('RGBA', (64 * S, 72 * S), (0, 0, 0, 0)); d = ImageDraw.Draw(i)
    pts = [(8, 4), (8, 54), (21, 43), (30, 63), (40, 58), (31, 39), (48, 38)]; P = [(x * S, y * S) for x, y in pts]
    sh = Image.new('RGBA', i.size, (0, 0, 0, 0)); ImageDraw.Draw(sh).polygon([(x + 3 * S, y + 4 * S) for x, y in P], fill=(0, 0, 0, 120)); sh = sh.filter(ImageFilter.GaussianBlur(3 * S)); i.alpha_composite(sh)
    d.polygon(P, fill=(255, 255, 255, 255)); d.line(P + [P[0]], fill=(20, 28, 16, 255), width=4 * S, joint='curve'); return i.resize((64, 72), Image.LANCZOS), (8, 4)
class Comp:
    def __init__(s, n):
        s.d = carpeta(n); G = s.G = json.load(open(os.path.join(s.d, 'linea.json'), encoding='utf-8')); s.F = G['F']; s.movil = G['movil']; ev = [e for p in G['pasos'] for e in p['ev']]
        s.img = sorted([e for e in ev if e[0] == 'img'], key=lambda e: e[1]); s.cam = sorted([e for e in ev if e[0] == 'cam'], key=lambda e: e[1]); s.cur = sorted([e for e in ev if e[0] == 'cur'], key=lambda e: e[1]); s.ond = [e for e in ev if e[0] == 'ond']; s.ani = [e for e in ev if e[0] == 'ani']; s.tar = [e for e in ev if e[0] == 'tar']; s.vis = sorted([e for e in ev if e[0] == 'vis'], key=lambda e: e[1])
        s.esc = sorted([[e[1], e[2], i] for i, p in enumerate(G['pasos']) for e in p['ev'] if e[0] == 'esc'], key=lambda e: e[0])
        s.cache = {}; s.cimg, s.hot = cursor_img(s.movil); s.full = [0, 0, s.F['cw'], s.F['ch']]; s.ultk = None; s.ultb = None; s.masc = None
        if s.movil:
            F = s.F; m = Image.new('L', (F['vw'] * 2, F['vh'] * 2), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, F['vw'] * 2, F['vh'] * 2), 96, fill=255); s.masc = m.resize((F['vw'], F['vh']), Image.LANCZOS)
    def _im(s, path, conv='RGB'):
        if path not in s.cache:
            if len(s.cache) > 24:
                for k in list(s.cache)[:8]: del s.cache[k]
            s.cache[path] = Image.open(path).convert(conv)
        return s.cache[path]
    def camara(s, t):
        r = s.full; ant = s.full
        for e in s.cam:
            if t < e[1]: break
            ant = r; u = ease((t - e[1]) / max(.01, e[2] - e[1])); r = [a + (b - a) * u for a, b in zip(ant, e[3:7])]
        return r
    def puntero(s, t):
        x, y = (s.F['cw'] * .55, s.F['ch'] * .62)
        for e in s.cur:
            if t < e[1]: break
            u = ease((t - e[1]) / max(.01, e[2] - e[1])); x, y = x + (e[3] - x) * u, y + (e[4] - y) * u
        return x, y
    def pantalla(s, t, r):
        F = s.F; k = None; ant = None
        for e in s.img:
            if e[1] > t: break
            ant, k = k, e
        if k is None: k = s.img[0]
        def una(e):
            im = s._im(os.path.join(s.d, 'img', f'{e[2]:05d}.jpg')); z = im.width / F['cw']; return im.resize((F['vw'], F['vh']), Image.BICUBIC, box=(r[0] * z, r[1] * z, min(im.width, (r[0] + r[2]) * z), min(im.height, (r[1] + r[3]) * z)), reducing_gap=2.0)
        a = una(k); u = 1 if k[3] <= 0 or ant is None else min(1, (t - k[1]) / k[3])
        return (Image.blend(una(ant), a, u) if u < 1 else a), (k[2], round(u, 2))
    def cuadro(s, t):
        F = s.F; G = s.G; i = max([0] + [j for j, p in enumerate(G['pasos']) if p['t'] - .04 <= t]); e = None
        for x in s.esc:
            if x[0] <= t + 1e-6: e = x
        C = os.path.join(s.d, 'capas'); r = s.camara(t); cx, cy = s.puntero(t); vis = 1
        for v in s.vis:
            if v[1] <= t: vis = v[2]
        if s.movil and vis and not any(c[1] - .05 <= t <= c[2] + .5 for c in s.cur): vis = 0
        ond = [o for o in s.ond if o[1] <= t < o[1] + .5]; ani = [a for a in s.ani if a[1] <= t < a[2]]; tar = [a for a in s.tar if a[1] <= t < a[2]]
        esc_on = e and e[1] != 'panel'; te = t - e[0] if e else 9
        if esc_on and te > .45 or (esc_on and e[0] < .5): base = None; kimg = ('E', e[2])
        else: base, kimg = s.pantalla(t, r)
        key = (i, kimg, tuple(round(x, 1) for x in r), round(cx, 1), round(cy, 1), vis, tuple((o[1], round(t, 2)) for o in ond), tuple((a[1], round(min(1, (t - a[1]) / .25, (a[2] - t) / .25), 2), round(math.sin(t * 5), 1)) for a in ani), tuple((a[1], round(t, 2) if a[4] == 'pan' else round(min(1, (t - a[1]) / .4), 2)) for a in tar), round(min(te, .5), 2))
        if key == s.ultk: return s.ultb
        s.ultk = key; banda = s._im(os.path.join(C, f'b{i:02d}.png'))
        if base is not None:
            if s.movil: out = banda.copy(); out.paste(base, (F['vx'], F['vy']), s.masc)
            else: out = Image.new('RGB', (F['w'], F['h']), '#1f2c1a'); out.paste(base, (F['vx'], F['vy'])); out.paste(banda, (0, F['vh']))
            X = lambda x: F['vx'] + (x - r[0]) / r[2] * F['vw']; Y = lambda y: F['vy'] + (y - r[1]) / r[3] * F['vh']
            if ani or ond:
                cp = Image.new('RGBA', out.size, (0, 0, 0, 0)); d = ImageDraw.Draw(cp)
                for a in ani:
                    o = max(0, min(1, (t - a[1]) / .25, (a[2] - t) / .25)); p = 3 * math.sin((t - a[1]) * 5); d.rounded_rectangle((X(a[3]) - p, Y(a[4]) - p, X(a[3] + a[5]) + p, Y(a[4] + a[6]) + p), 20, outline=(242, 140, 40, int(255 * o)), width=8)
                for w in ond:
                    u = (t - w[1]) / .5; R = 18 + 62 * u; d.ellipse((X(w[2]) - R, Y(w[3]) - R, X(w[2]) + R, Y(w[3]) + R), outline=(242, 140, 40, int(255 * (1 - u))), width=8)
                out.paste(cp, (0, 0), cp)
            for a in tar:
                im = s._im(a[3], 'RGB'); hh = int(F['vh'] * a[5]); ww = int(im.width * hh / im.height)
                if a[4] == 'pan' and ww < 800:
                    ww = 800 if not s.movil else int(F['vw'] * .92); hh = int(im.height * ww / im.width); kk = a[3] + '@p' + str(hh); vv = min(hh, int(F['vh'] * .965))
                    if kk not in s.cache: s.cache[kk] = im.resize((ww, hh), Image.LANCZOS)
                    pega = [b for b in s.tar if b is not a and abs(b[2] - a[1]) < .15 and b[3] == a[3]]; sig = [b for b in s.tar if b is not a and abs(b[1] - a[2]) < .15 and b[3] == a[3]]
                    t0, t1 = (pega[0][1] if pega else a[1]), (sig[0][2] if sig else a[2]); u = 1 if pega else ease((t - a[1]) / .4)
                    off = int((hh - vv) * max(0, min(1, (t - t0 - 1.6) / max(.1, t1 - t0 - 2.8)))); rec = s.cache[kk].crop((0, off, ww, off + vv))
                    velo = Image.new('RGBA', (F['vw'], F['vh']), (20, 30, 16, int(150 * u))); out.paste(velo, (F['vx'], F['vy']), velo); m = Image.new('L', (ww, vv), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, ww, vv), 26, fill=int(255 * u)); out.paste(rec, (F['vx'] + (F['vw'] - ww) // 2, F['vy'] + (F['vh'] - vv) // 2 + int((1 - u) * 60)), m); continue
                if ww > F['vw'] * .86: ww = int(F['vw'] * .86); hh = int(im.height * ww / im.width)
                kk = a[3] + '@' + str(hh)
                if kk not in s.cache: s.cache[kk] = im.resize((ww, hh), Image.LANCZOS)
                pega = [b for b in s.tar if b is not a and abs(b[2] - a[1]) < .15]; u = 1 if any(b[3] == a[3] for b in pega) else ease((t - a[1]) / .4); uv = 1 if pega else u; x = {'pan': F['vx'] + (F['vw'] - ww) // 2, 'der': F['vx'] + F['vw'] - ww - 50, 'cen': F['vx'] + (F['vw'] - ww) // 2, 'izq': F['vx'] + 50}[a[4]]; y = F['vy'] + (F['vh'] - hh) // 2 + int((1 - u) * 60)
                velo = Image.new('RGBA', (F['vw'], F['vh']), (20, 30, 16, int(120 * uv))); out.paste(velo, (F['vx'], F['vy']), velo)
                m = Image.new('L', (ww, hh), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, ww, hh), 26, fill=int(255 * u)); out.paste(s.cache[kk], (int(x), y), m)
            dentro = F['vx'] <= X(cx) <= F['vx'] + F['vw'] and F['vy'] <= Y(cy) <= F['vy'] + F['vh'] - 6
            if vis and dentro and not tar and not (esc_on and te < .45): out.paste(s.cimg, (int(X(cx)) - s.hot[0], int(Y(cy)) - s.hot[1]), s.cimg)
            if esc_on: out = Image.blend(out, s._im(os.path.join(C, f'esc{e[2]:02d}.png')), min(1, te / .45))
            elif e and te < .45 and s.esc.index(e) > 0: out = Image.blend(s._im(os.path.join(C, f'esc{s.esc[s.esc.index(e) - 1][2]:02d}.png')), out, min(1, te / .45))
        else: out = s._im(os.path.join(C, f'esc{e[2]:02d}.png')).copy()
        s.ultb = out.tobytes(); return s.ultb
def parte(n, i, N):
    c = Comp(n); tot = int(c.G['total'] * FPS); a, b = tot * i // N, tot * (i + 1) // N; f = os.path.join(c.d, f'seg{i:02d}.mp4')
    p = subprocess.Popen([FF, '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f"{c.F['w']}x{c.F['h']}", '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', f], stdin=subprocess.PIPE)
    for k in range(a, b): p.stdin.write(c.cuadro(k / FPS))
    p.stdin.close(); p.wait()
def compone(n, archivo, N=7):
    capas(n); d = carpeta(n); os.makedirs(OUT, exist_ok=True)
    ps = [subprocess.Popen([sys.executable, '-c', f"import sys;sys.path.insert(0,r'{AQUI}');import pv;pv.parte('{n}',{i},{N})"], cwd=AQUI) for i in range(N)]
    for p in ps:
        if p.wait(): raise SystemExit('falló una parte')
    open(os.path.join(d, 'segs.txt'), 'w').write(''.join(f"file 'seg{i:02d}.mp4'\n" for i in range(N))); out = os.path.join(OUT, archivo + '.mp4')
    subprocess.run([FF, '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', os.path.join(d, 'segs.txt'), '-i', os.path.join(d, 'voz.wav'), '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', out], check=True)
    shutil.copy(os.path.join(d, 'sub.srt'), out[:-4] + '.srt'); print(archivo, os.path.getsize(out) // 1024, 'KB')
def tira(n, ts, salida, cols=4, an=640):
    c = Comp(n); ims = []
    for t in ts: ims.append(Image.frombytes('RGB', (c.F['w'], c.F['h']), c.cuadro(t)).resize((an, int(an * c.F['h'] / c.F['w'])), Image.LANCZOS))
    h = ims[0].height; s = Image.new('RGB', (cols * (an + 6), ((len(ims) + cols - 1) // cols) * (h + 6)), '#777')
    for k, i in enumerate(ims): s.paste(i, ((k % cols) * (an + 6), (k // cols) * (h + 6)))
    s.save(salida)
def principal(n, archivo, graba):
    x = sys.argv[1] if len(sys.argv) > 1 else 'todo'
    if x in ('graba', 'todo', 'rapido'): graba()
    if x in ('voz', 'todo', 'rapido'): voz(n)
    if x in ('tira', 'rapido'):
        capas(n); G = json.load(open(os.path.join(carpeta(n), 'linea.json'), encoding='utf-8')); tira(n, [p['t'] + p['dur'] * .82 for p in G['pasos']], os.path.join(AQUI, n + '.png'), cols=4 if not G['movil'] else 8, an=640 if not G['movil'] else 300)
    if x in ('compone', 'todo'): compone(n, archivo)
