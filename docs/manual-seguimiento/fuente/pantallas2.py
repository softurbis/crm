# Pantallas de chat (con los mensajes reales del bot) y mapas de proceso → img2/
import os, json, re
from playwright.sync_api import sync_playwright
AQUI = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(AQUI, 'img2'); os.makedirs(IMG, exist_ok=True)
JS = open(os.path.join(AQUI, 'chat.js'), encoding='utf-8').read()
REP = json.load(open(os.path.join(AQUI, 'mock', 'reportes.json'), encoding='utf-8'))
rep = lambda k, a: next(x['t'] for x in REP[k] if a in x['a']).strip()
corta = lambda t, desde=None, hasta=None: t[(t.index(desde) if desde else 0):(t.index(hasta) if hasta else len(t))].strip()
def hora(h):
    m = re.match(r'^(\d{1,2}):(\d\d)$', h or '')
    if not m: return h
    a, b = int(m[1]), m[2]; return f'{a % 12 or 12}:{b} {"a. m." if a < 12 else "p. m."}'
G_GER, G_ADM = 'URBIS · Gerencia', 'URBIS · Administración'
TE_ASIG = '🎯 *TE ASIGNARON 2 PROSPECTOS*\n• *HUGO BARDALES* · 999 005 011 · VALLE VERDE\n• *NELLY SORIA* · 999 005 012 · VALLE VERDE\n\nContáctalos cuanto antes y anota qué pasó: https://panel.urbisgroupinmobiliaria.com/prospectos'
RECORD = '⏰ *RECORDATORIO*\n• *MARISOL CHUJANDAMA* · 999 005 014 · LOMAS DEL RÍO\n   💬 ENVIAR COTIZACIÓN DEL LOTE C-5 · a las 3:30 p. m.\n\nCuando lo contactes, anota qué pasó y ponle el siguiente paso: https://panel.urbisgroupinmobiliaria.com/prospectos'
BUENOS = '☀️ *Buenos días, Miguel*\nHoy te tocan 2 prospectos y tienes 1 vencido.\n\nhttps://panel.urbisgroupinmobiliaria.com/prospectos'
GRUPO_OK = lambda cual, que: f'✅ Listo: este grupo queda como *{cual}*.\n\nAquí publico {que}'
Q_GER = 'el día del equipo (7:30), el cierre de las 18:00 con lo comercial, el resumen del día (23:30), el reporte semanal (domingo 20:00), las subidas de precio aplicadas y cada reclamo nuevo del Libro de Reclamaciones.'
Q_ADM = 'la agenda del equipo (7:30): tareas, visitas y llamadas del día, sin montos.'
Q_ADM_REAL = Q_ADM
RES_V = '⏳ *RESERVA POR VENCER — C-7*\nVALLE VERDE · a nombre de *TERESA AMASIFUÉN* (999 003 344)\nVence HOY. Si no separa, el lote vuelve a estar disponible.'
CHATS = {
  'g-activar': (G_GER, '5 miembros', [('yo', '/grupo gerencia', '12:39'), ('bot', GRUPO_OK('GERENCIA', Q_GER) + '\n\nQuien está en el grupo ya no lo recibe por privado.\n\nSi algún día no puedo publicar aquí, llega por privado como antes.', '12:39')]),
  'r-730': (G_GER, '5 miembros', [('hora', 'miércoles 2 de diciembre'), ('bot', rep('manana', 'GRUPO gerencia'), '7:30')]),
  'r-agenda': (G_ADM, '9 miembros', [('hora', 'miércoles 2 de diciembre'), ('bot', rep('manana', 'GRUPO administracion'), '7:30')]),
  'r-1800': (G_GER, '5 miembros', [('bot', corta(rep('cierre', 'GRUPO gerencia'), None, '💼 *LO COMERCIAL'), '18:00')]),
  'r-comercial': (G_GER, '5 miembros', [('bot', corta(rep('cierre', 'GRUPO gerencia'), '💼 *LO COMERCIAL'), '18:00')]),
  'r-2330': (G_GER, '5 miembros', [('bot', rep('noche', 'GRUPO'), '23:30')]),
  'r-semanal': (G_GER, '5 miembros', [('hora', 'domingo 6 de diciembre'), ('bot', rep('semanal', 'GRUPO'), '20:00')]),
  'r-midia': (None, None, [('bot', rep('manana', '51999000111'), '7:30')]),
  'av-asigna': (None, None, [('bot', TE_ASIG, '9:12')]),
  'av-record': (None, None, [('bot', RECORD, '15:00')]),
  'av-buenos': (None, None, [('bot', BUENOS, '8:00')]),
}

BASE = "<meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;background:#fff;font-family:'Segoe UI','Segoe UI Emoji',sans-serif;color:#1c2418}#d{padding:10px}"
def caja_css(): return ".k{border-radius:11px;padding:10px 14px}.ve{background:#e7ecdf;border:1.5px solid #3B4A3233}.az{background:#e3eef8;border:1.5px solid #2c5a8033}.na{background:#fdf0d8;border:1.5px solid #8a5a1033}.mo{background:#efe8f7;border:1.5px solid #5a3f8533}.ro{background:#fbe6df;border:1.5px solid #8a3a1f33}.os{background:#22301d;color:#fff}"
# 1. El día completo del sistema
DIA = [
 ('12:05 a. m.', 'Pasa a hoy las tareas que quedaron abiertas y devuelve las pausadas cuya fecha llegó', 'Nadie recibe nada: lo ves en tu lista', 've'),
 ('12:05 a. m.', 'Libera las reservas verbales vencidas y aplica las subidas de precio de esa fecha', 'Aviso de la subida al grupo Gerencia', 've'),
 ('7:30 a. m.', 'Manda a cada persona su día', 'Privado de cada uno', 'az'),
 ('7:30 a. m.', 'Publica el día del equipo y la agenda', 'Grupo Gerencia · Grupo Administración', 'az'),
 ('7:30 a. m.', 'Avisa las reservas verbales que vencen hoy', 'Privado de quien la reservó', 'az'),
 ('8:00 a. m.', 'Saluda a cada vendedor con lo que le toca hoy', 'Privado del vendedor', 'az'),
 ('9:00 a. m.', 'Avisa separaciones por vencer y recuerda las visitas de mañana', 'Privado · WhatsApp del cliente si está marcado', 'az'),
 ('30 min antes', 'Avisa cada tarea con hora y cada llamada pactada', 'Privado del responsable', 'na'),
 ('11:00 a. m.', 'Pasa lista de lo de la mañana', 'Privado · responde con números', 'na'),
 ('4:30 p. m.', 'Pasa lista de todo lo que siga abierto', 'Privado · responde con números', 'na'),
 ('5:30 p. m.', 'Pregunta si hiciste algo extra', 'Privado · cuéntalo o responde NO', 'na'),
 ('6:00 p. m.', 'Cierra el día: cumplido, en proceso, pausado, sin respuesta y lo comercial', 'Grupo Gerencia', 'os'),
 ('11:30 p. m.', 'Resumen del día: cobrado, leads, equipo, gastos y pendientes', 'Grupo Gerencia', 'os'),
 ('Domingo 8:00 p. m.', 'Reporte semanal para la reunión del lunes', 'Grupo Gerencia', 'os'),
]
D_DIA = BASE + caja_css() + "#d{width:900px}.f{display:grid;grid-template-columns:168px 1fr 280px;gap:12px;align-items:center;margin:6px 0}.h{font-weight:700;font-size:16.5px;text-align:right;white-space:nowrap}.k{font-size:15.5px;line-height:1.3}.q{font-size:14px;color:#4c5844}</style><div id=d>" + ''.join(f'<div class=f><div class=h>{h}</div><div class="k {c}">{a}</div><div class=q>{q}</div></div>' for h, a, q, c in DIA) + '</div>'
D_DIA_A = BASE + caja_css() + "#d{width:900px}.f{display:grid;grid-template-columns:168px 1fr 280px;gap:12px;align-items:center;margin:6px 0}.h{font-weight:700;font-size:16.5px;text-align:right;white-space:nowrap}.k{font-size:15.5px;line-height:1.3}.q{font-size:14px;color:#4c5844}</style><div id=d>" + ''.join(f'<div class=f><div class=h>{h}</div><div class="k {c}">{a}</div><div class=q>{q}</div></div>' for h, a, q, c in [
 ('12:05 a. m.', 'Pasa a hoy las tareas que quedaron abiertas y devuelve las pausadas cuya fecha llegó', 'Lo ves en tu lista', 've'),
 ('12:05 a. m.', 'Libera las reservas verbales vencidas', 'El lote vuelve a Disponible', 've'),
 ('7:30 a. m.', 'Te manda tu día', 'Tu chat con el bot', 'az'),
 ('7:30 a. m.', 'Publica la agenda del equipo', 'Grupo Administración', 'az'),
 ('7:30 a. m.', 'Avisa las reservas verbales que vencen hoy', 'A quien la reservó', 'az'),
 ('9:00 a. m.', 'Avisa las separaciones por vencer y recuerda las visitas', 'A quien separó · WhatsApp del cliente si está marcado', 'az'),
 ('30 min antes', 'Avisa cada tarea que tiene hora', 'Tu chat · responde LISTO', 'na'),
 ('11:00 a. m.', 'Pasa lista de lo de la mañana', 'Tu chat · responde con números', 'na'),
 ('4:30 p. m.', 'Pasa lista de todo lo que siga abierto', 'Tu chat · responde con números', 'na'),
 ('5:30 p. m.', 'Pregunta si hiciste algo extra', 'Tu chat · cuéntalo o responde NO', 'na'),
 ('6:00 p. m.', 'Cierra el día', 'Gerencia recibe el resumen', 'os')]) + '</div>'
# 2. Del prospecto a la comisión
PASOS = [('1', 'Entra el prospecto', 'Anuncio, letrero, referido, oficina… Se registra con su origen.', 'Prospectos', 'az'),
 ('2', 'Se filtra y se reparte', 'Nombre real, proyecto e interés. Después se asigna a un vendedor.', 'Prospectos → Por filtrar', 'az'),
 ('3', 'Seguimiento', 'Cada contacto deja una nota y un siguiente paso con fecha.', 'Ficha del prospecto', 'na'),
 ('4', 'Visita', 'Se programa, se recuerda y se cierra con su resultado.', 'Visitas', 'na'),
 ('5', 'Reserva verbal', 'De palabra, con fecha de vencimiento. Es opcional.', 'Ficha del lote', 'mo'),
 ('6', 'Separación', 'Con voucher y monto mínimo. Vence a los 7 días.', 'Ficha del lote', 'mo'),
 ('7', 'Venta e inicial', 'DNI, voucher, precio, cuotas y día de pago.', 'Ficha del lote', 've'),
 ('8', 'Contrato firmado', 'Se genera, se firma y se sube. El plan de pago queda cerrado.', 'Ventas y contratos', 've'),
 ('9', 'Comisión', 'Se solicita el gasto, se firma la hoja y se paga con su recibo.', 'Comisiones', 'os')]
D_EMB = BASE + caja_css() + "#d{width:900px;display:grid;grid-template-columns:repeat(3,1fr);gap:14px 26px}.k{position:relative;min-height:132px;display:flex;flex-direction:column}.k b{font-size:17px}.k p{margin:4px 0 8px;font-size:14px;line-height:1.35}.k span{margin-top:auto;font-size:12.5px;font-weight:700;opacity:.75}.n{display:inline-block;width:25px;height:25px;border-radius:50%;background:#3B4A32;color:#fff;text-align:center;line-height:25px;font-size:14px;font-weight:700;margin-right:8px}.os .n{background:#ffd9a0;color:#22301d}.k:not(:nth-child(3n)):after{content:'›';position:absolute;right:-20px;top:44%;font-size:26px;color:#8C9B7A}</style><div id=d>" + ''.join(f'<div class="k {c}"><div><span class=n style="opacity:1">{n}</span><b>{t}</b></div><p>{x}</p><span>{w}</span></div>' for n, t, x, w, c in PASOS) + '</div>'
# 3. Silencios
SIL = [('1.ª vez', '1 día'), ('2.ª vez', '2 días'), ('3.ª vez', '3 días'), ('4.ª vez', '5 días'), ('5.ª vez', '7 días')]
D_SIL = BASE + caja_css() + "#d{width:900px}.l{display:grid;grid-template-columns:repeat(5,1fr) 1.5fr;gap:10px;align-items:stretch}.k{text-align:center;font-size:14px}.k b{display:block;font-size:19px;margin-top:2px}</style><div id=d><div class=l>" + ''.join(f'<div class="k na">📵 {a}<b>en {b}</b>vuelve a intentar</div>' for a, b in SIL) + '<div class="k ro">Al 5.º intento te pregunta<b style="font-size:16px">¿Cómo lo cerramos?</b>Se despidió · Lo pensará · No responde</div></div></div>'
# 4. Reserva
RESV = [('Reservas', 'Nombre, celular y hasta cuándo (te propone 3 días). El lote queda RESERVADO y nadie más lo puede separar.', 'az'), ('El día que vence, 7:30 a. m.', 'El bot le avisa a quien reservó. Si el cliente viene, toca «Separar (usa la reserva)».', 'na'), ('12:05 a. m. del día siguiente', 'Si no se separó, la reserva vence sola y el lote vuelve a DISPONIBLE.', 'ro')]
D_RES = BASE + caja_css() + "#d{width:900px;display:grid;grid-template-columns:repeat(3,1fr);gap:26px}.k{position:relative;font-size:14.5px;line-height:1.4}.k b{display:block;font-size:16.5px;margin-bottom:4px}.k:not(:last-child):after{content:'›';position:absolute;right:-20px;top:38%;font-size:26px;color:#8C9B7A}</style><div id=d>" + ''.join(f'<div class="k {c}"><b>{t}</b>{x}</div>' for t, x, c in RESV) + '</div>'
# 5. Subida de precios
SUB = [('Se programa', 'Por fecha o por meta de obra, con el precio nuevo de cada clase.', 'az'), ('Se aplica', 'Por fecha: sola, a las 12:05 a. m. Por meta: alguien toca ▶ Aplicar cuando la obra se cumple.', 'na'), ('Qué cambia', 'Disponibles, reservados y separados de URBIS sin cliente. Lo vendido y lo separado con cliente conservan su precio.', 've'), ('Qué queda', 'Historial de cada lote, lista nueva con su fecha y aviso en el grupo Gerencia.', 'os')]
D_SUB = BASE + caja_css() + "#d{width:900px;display:grid;grid-template-columns:repeat(4,1fr);gap:24px}.k{position:relative;font-size:14px;line-height:1.4}.k b{display:block;font-size:16px;margin-bottom:4px}.k:not(:last-child):after{content:'›';position:absolute;right:-19px;top:38%;font-size:26px;color:#8C9B7A}</style><div id=d>" + ''.join(f'<div class="k {c}"><b>{t}</b>{x}</div>' for t, x, c in SUB) + '</div>'
# 6. Los 6 pasos de una venta
AV = [('Separación', 'hay separación registrada'), ('Contrato generado', 'se descargó o imprimió el contrato'), ('Firmado y subido', 'está el contrato firmado'), ('Comisión solicitada', 'la comisión tiene su gasto ligado'), ('Hoja firmada', 'ese gasto está aprobado'), ('Comisión pagada', 'se marcó pagada con su recibo')]
D_AV = BASE + caja_css() + "#d{width:900px;display:grid;grid-template-columns:repeat(6,1fr);gap:18px}.k{position:relative;font-size:13px;line-height:1.3;text-align:center;padding:10px 8px}.k b{display:block;font-size:14.5px;margin-bottom:4px}.k:not(:last-child):after{content:'›';position:absolute;right:-15px;top:30%;font-size:24px;color:#8C9B7A}</style><div id=d>" + ''.join(f'<div class="k ve"><b>{i + 1}. {t}</b>{x}</div>' for i, (t, x) in enumerate(AV)) + '</div>'
# 7. Privacidad
D_PRIV = BASE + caja_css() + """#d{width:900px}table{border-collapse:separate;border-spacing:6px;width:100%}th{font-size:14px;text-align:center;padding:4px}td{border-radius:9px;padding:9px 12px;font-size:14.5px;text-align:center}td:first-child{text-align:left;font-weight:700;background:#f4f7f0}.s{background:#dff0d6;color:#1f5d2a;font-weight:700}.n{background:#fbe6df;color:#8a3a1f}</style><div id=d><table><tr><th></th><th>👥 Todo el equipo</th><th>🔒 Solo gerencia</th><th>🔒 Personas elegidas</th></tr>""" + ''.join(f'<tr><td>{a}</td>' + ''.join(f'<td class={"s" if v else "n"}>{"La ve" if v else "No la ve"}</td>' for v in l) + '</tr>' for a, l in [('Superusuario (César, Alex, Víctor…)', (1, 1, 1)), ('Quien la creó y quien la debe hacer', (1, 1, 1)), ('Persona marcada 👔 GERENCIA', (1, 1, 0)), ('Persona elegida en la lista', (1, 0, 1)), ('Administrador, operador, secretaria', (1, 0, 0)), ('Los grupos de Telegram', (1, 0, 0))]) + '</table></div>'
# 8. Reloj del día (persona) en hora de 12
RELOJ = [('12:05 a. m.', 'Pasa a hoy lo que quedó abierto', 'Vuelven solas las pausadas cuya fecha llegó', 'solo'), ('7:30 a. m.', 'Te manda tu día', 'Tus tareas con su hora, lo urgente y los próximos 3 días', 'lee'), ('30 min antes', 'Te avisa cada tarea que tiene hora', 'Responde LISTO cuando esté', 'responde'), ('11:00 a. m.', 'Pasa lista de la mañana', 'Responde con los números', 'responde'), ('4:30 p. m.', 'Pasa lista de todo lo que siga abierto', 'Responde con los números', 'responde'), ('5:30 p. m.', '¿Hiciste algo extra?', 'Cuéntalo o responde NO', 'responde'), ('6:00 p. m.', 'Cierra el día', 'Gerencia recibe el resumen', 'solo')]
COL = {'solo': ('#e7ecdf', '#3B4A32', 'LO HACE SOLO'), 'lee': ('#e3eef8', '#2c5a80', 'TÚ LEES'), 'responde': ('#fdf0d8', '#8a5a10', 'TÚ RESPONDES')}
def reloj(filas):
    f = ''.join(f'<div class=r><div class=hh>{h}</div><div class=pt style="background:{COL[k][1]}"></div><div class=cj style="background:{COL[k][0]};border-color:{COL[k][1]}33"><b>{a}</b><span>{b}</span><em style="color:{COL[k][1]}">{COL[k][2]}</em></div></div>' for h, a, b, k in filas)
    return BASE + "#d{width:720px;padding:16px 18px;position:relative}#d:before{content:'';position:absolute;left:166px;top:34px;bottom:34px;width:3px;background:#cdd8c2}.r{display:flex;align-items:center;gap:16px;margin:8px 0;position:relative}.hh{width:124px;text-align:right;font-weight:700;font-size:19px;color:#22301d;white-space:nowrap}.pt{width:17px;height:17px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 2px #cdd8c2;flex:none}.cj{flex:1;border:1.5px solid;border-radius:11px;padding:9px 14px;display:grid;grid-template-columns:1fr auto;column-gap:10px}.cj b{font-size:16.5px}.cj span{grid-column:1;font-size:14px;color:#4c5844}.cj em{grid-column:2;grid-row:1/3;align-self:center;font-style:normal;font-size:11px;font-weight:700;letter-spacing:.5px}</style><div id=d>" + f + '</div>'
RELOJ_V = [('8:00 a. m.', 'Te saluda con lo que te toca hoy', 'Solo si tienes prospectos para hoy o vencidos', 'lee'), ('Al momento', 'Te asignaron prospectos', 'Nombre, celular y proyecto: contáctalos cuanto antes', 'responde'), ('30 min antes', 'Te recuerda cada llamada con hora', 'Si el paso no tiene hora, te avisa a las 9:00 a. m.', 'responde'), ('Después', 'Anotas qué pasó', 'Una nota y el siguiente paso con fecha', 'responde')]
src = open(os.path.join(AQUI, 'pantallas.py'), encoding='utf-8').read()
ns = {}
exec(src[src.index('VIDA = ['):src.index('with sync_playwright()')].replace('a las 16:30.', 'a las 4:30 p. m.').replace('las 18:00', 'las 6:00 p. m.'), ns)
D_VIDA = ns['VIDA_HTML'].replace('mañana suma', 'mañana suma')

DIAG = {'d-dia': (D_DIA, 940), 'd-dia-adm': (D_DIA_A, 940), 'd-embudo': (D_EMB, 940), 'd-silencio': (D_SIL, 940), 'd-reserva': (D_RES, 940), 'd-subida': (D_SUB, 940), 'd-avance': (D_AV, 940), 'd-priv': (D_PRIV, 940), 'reloj': (reloj(RELOJ), 760), 'reloj-v': (reloj(RELOJ_V), 760), 'vida': (D_VIDA, 920)}
if __name__ == '__main__':
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome')
        pg = nav.new_page(viewport={'width': 420, 'height': 1600}, device_scale_factor=2.5)
        pg.set_content('<style>body{margin:0;background:#fff}#c{width:392px}#c .chat{border-radius:16px;overflow:hidden;border:1px solid #c9d4bd}</style><style id="cs"></style><div id="c"></div>')
        pg.add_script_tag(content=JS + '\nwindow.API={PANTALLAS,CSS_CHAT,chatHTML};document.getElementById("cs").textContent=CSS_CHAT')
        def foto(n, msgs, extra='', cab=None):
            pg.evaluate('([m,x,c])=>{const e=document.getElementById("c");e.innerHTML=API.chatHTML(m,x);if(c){e.querySelector(".cab b").textContent=c[0];e.querySelector(".cab small").textContent=c[1]}e.querySelectorAll(".bub").forEach(b=>{b.style.fontSize="13.4px"})}', [msgs, extra, cab]); pg.wait_for_timeout(100)
            pg.locator('#c').screenshot(path=os.path.join(IMG, n + '.png'))
        P = pg.evaluate('API.PANTALLAS')
        for n, x in P.items():
            for m in x['msgs']:
                if m.get('h'): m['h'] = hora(m['h'])
            foto(n, x['msgs'], x.get('extra') or '')
        for n, (tit, sub, ms) in CHATS.items():
            foto(n, [{'de': m[0], 't': m[1], 'h': hora(m[2]) if len(m) > 2 else ''} for m in ms], '', [tit, sub] if tit else None)
        for n, (h, w) in DIAG.items():
            q = nav.new_page(viewport={'width': w, 'height': 800}, device_scale_factor=2.2); q.set_content(h); q.wait_for_timeout(150); q.locator('#d').screenshot(path=os.path.join(IMG, n + '.png')); q.close()
        nav.close()
    from PIL import Image, ImageDraw
    def mos(ns, sal, cols, an):
        ims = [(n, Image.open(os.path.join(IMG, n + '.png')).convert('RGB')) for n in ns]; ims = [(n, i.resize((an, int(i.height * an / i.width)))) for n, i in ims]
        cs = [[] for _ in range(cols)]; al = [0] * cols
        for n, i in ims: k = al.index(min(al)); cs[k].append((n, i)); al[k] += i.height + 12
        s = Image.new('RGB', (cols * (an + 12), max(al)), '#777'); d = ImageDraw.Draw(s)
        for k, c in enumerate(cs):
            y = 0
            for n, i in c: s.paste(i, (k * (an + 12), y)); d.text((k * (an + 12) + 4, y + 1), n, fill='#d00'); y += i.height + 12
        s.save(sal)
    mos(list(CHATS), os.path.join(AQUI, 'mos-chat.png'), 5, 390); mos(list(DIAG), os.path.join(AQUI, 'mos-diag.png'), 2, 900)
    print(len(os.listdir(IMG)), 'imágenes')
