# Saca las pantallas del chat y los diagramas como PNG (para el PDF, el Word y la hoja del grupo).
import os, json
from playwright.sync_api import sync_playwright
AQUI = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(AQUI, 'img'); os.makedirs(IMG, exist_ok=True)
JS = open(os.path.join(AQUI, 'chat.js'), encoding='utf-8').read()

RELOJ = [
    ('00:05', 'Pasa a hoy lo que quedó abierto', 'Vuelven solas las pausadas cuya fecha llegó', 'solo'),
    ('7:30', 'Te manda tu día', 'Tus tareas con su hora, lo urgente y los próximos 3 días', 'lee'),
    ('30 min antes', 'Te avisa cada tarea que tiene hora', 'Responde LISTO cuando esté', 'responde'),
    ('11:00', 'Pasa lista de la mañana', 'Responde con los números', 'responde'),
    ('16:30', 'Pasa lista de todo lo que siga abierto', 'Responde con los números', 'responde'),
    ('17:30', '¿Hiciste algo extra?', 'Cuéntalo o responde NO', 'responde'),
    ('18:00', 'Cierra el día', 'Gerencia recibe el resumen', 'solo'),
]
COL = {'solo': ('#e7ecdf', '#3B4A32', 'LO HACE SOLO'), 'lee': ('#e3eef8', '#2c5a80', 'TÚ LEES'), 'responde': ('#fdf0d8', '#8a5a10', 'TÚ RESPONDES')}
filas = ''.join(f'''<div class="r"><div class="hh">{h}</div><div class="pt" style="background:{COL[k][1]}"></div>
<div class="cj" style="background:{COL[k][0]};border-color:{COL[k][1]}33"><b>{a}</b><span>{b}</span><em style="color:{COL[k][1]}">{COL[k][2]}</em></div></div>''' for h, a, b, k in RELOJ)
RELOJ_HTML = f'''<style>body{{margin:0;background:#fff;font-family:'Segoe UI','Segoe UI Emoji'}}#d{{width:700px;padding:16px 18px;position:relative}}
#d:before{{content:'';position:absolute;left:150px;top:34px;bottom:34px;width:3px;background:#cdd8c2}}
.r{{display:flex;align-items:center;gap:16px;margin:8px 0;position:relative}}.hh{{width:108px;text-align:right;font-weight:700;font-size:19px;color:#22301d}}
.pt{{width:17px;height:17px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 2px #cdd8c2;flex:none}}
.cj{{flex:1;border:1.5px solid;border-radius:11px;padding:9px 14px;display:grid;grid-template-columns:1fr auto;column-gap:10px}}
.cj b{{font-size:16.5px;color:#1c2418}}.cj span{{grid-column:1;font-size:14px;color:#4c5844}}.cj em{{grid-column:2;grid-row:1/3;align-self:center;font-style:normal;font-size:11px;font-weight:700;letter-spacing:.5px}}</style><div id="d">{filas}</div>'''

VIDA = [
    ('«1 listo»', '✅', 'HECHA', 'Se acabó: sale como cumplida en el resumen de las 18:00', '#dff0d6', '#1f5d2a'),
    ('«2 va 4 de 6»', '◐', 'EN PROCESO', 'Guarda el avance. Cuando la termines, escribe «2 listo». Si a las 18:00 sigue así, pasa a mañana.', '#e3eef8', '#2c5a80'),
    ('«3 en pausa hasta el jueves, la notaría no atiende»', '⏸', 'PAUSADA', 'No te la pregunta más. El jueves vuelve sola a tu día.', '#efe8f7', '#5a3f85'),
    ('«4 pásala al viernes a las 9»', '📅', 'MOVIDA', 'Sale de hoy y aparece el viernes, con su hora.', '#e7ecdf', '#3B4A32'),
    ('«5 todavía no»', '⏳', 'SIGUE PARA HOY', 'Te la pregunta otra vez a las 16:30. Si a las 18:00 sigue igual, queda NO HECHA y pasa a mañana.', '#fdf0d8', '#8a5a10'),
    ('No respondes nada', '😶', 'SIN RESPUESTA', 'A los 45 minutos te lo recuerda una vez. A las 18:00 queda sin respuesta y pasa a mañana.', '#fbe6df', '#8a3a1f'),
]
VIDA_HTML = '''<style>body{margin:0;background:#fff;font-family:'Segoe UI','Segoe UI Emoji'}#d{width:860px;padding:10px}
.c{display:grid;grid-template-columns:228px 26px 196px 26px 1fr;align-items:center;margin:8px 0}.q{font-size:15.5px;font-weight:600;color:#22301d;text-align:right}
.q.n{color:#8a3a1f;font-style:italic}.f{text-align:center;color:#8C9B7A;font-size:22px}.e{border-radius:11px;padding:11px 8px;text-align:center;font-size:15px;font-weight:700}
.p{font-size:14.5px;color:#3c4735;line-height:1.35}.t{display:grid;grid-template-columns:228px 26px 196px 26px 1fr;font-size:11.5px;font-weight:700;letter-spacing:.6px;color:#8C9B7A}
.t span:nth-child(1){text-align:right}.t span:nth-child(3){text-align:center}.z{background:#22301d;color:#fff;border-radius:11px;padding:12px 18px;margin-top:14px;font-size:15px}.z b{color:#ffd9a0}</style><div id="d">
<div class="t"><span>LO QUE TÚ DICES</span><span></span><span>CÓMO QUEDA</span><span></span><span>QUÉ PASA DESPUÉS</span></div>''' + ''.join(
    f'<div class="c"><div class="q{" n" if q.startswith("No") else ""}">{q}</div><div class="f">›</div><div class="e" style="background:{bg};color:{fg}">{ic} {e}</div><div class="f">›</div><div class="p">{t}</div></div>' for q, ic, e, t, bg, fg in VIDA) + '''
<div class="z">Cada vez que una tarea pasa a mañana suma <b>↪ ×1</b>. Con <b>3 arrastres</b> o <b>3 días hábiles sin novedad</b>, sale resaltada a gerencia.</div></div>'''

with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome')
    pg = nav.new_page(viewport={'width': 400, 'height': 900}, device_scale_factor=3)
    pg.set_content('<style>body{margin:0;background:#fff}#c{width:372px}#c .chat{border-radius:16px;overflow:hidden;border:1px solid #c9d4bd}</style><style id="cs"></style><div id="c"></div>')
    pg.add_script_tag(content=JS + '\nwindow.API={PANTALLAS,CSS_CHAT,chatHTML};document.getElementById("cs").textContent=CSS_CHAT')
    for n in pg.evaluate('Object.keys(API.PANTALLAS)'):
        pg.evaluate('n=>{const x=API.PANTALLAS[n];document.getElementById("c").innerHTML=API.chatHTML(x.msgs,x.extra||"")}', n)
        pg.wait_for_timeout(120)
        pg.locator('#c').screenshot(path=os.path.join(IMG, n + '.png'))
    for n, h, w in (('reloj', RELOJ_HTML, 740), ('vida', VIDA_HTML, 920)):
        q = nav.new_page(viewport={'width': w, 'height': 700}, device_scale_factor=2.5)
        q.set_content(h); q.wait_for_timeout(150); q.locator('#d').screenshot(path=os.path.join(IMG, n + '.png')); q.close()
    nav.close()
print(sorted(os.listdir(IMG)))
