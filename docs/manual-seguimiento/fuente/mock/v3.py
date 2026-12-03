# Video 3 · Tareas en el panel
import re, urllib.request
from playwright.sync_api import sync_playwright
from panel import *
import pv
from pv import Grab, H
A = '2026-12-02T09:50:00-05:00'; IMG = os.path.join(AQUI, '..', 'img2')
def borra(t, q): urllib.request.urlopen(urllib.request.Request(URL + f'/rest/v1/{t}?{q}', method='DELETE'))
def graba():
    servidor(); reinicia(A); borra('secretary_tasks', 'title=eq.PREPARAR%20LOS%20RECIBOS%20DE%20DICIEMBRE')
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'carlos', w=H['cw'], h=636, dsf=2, claro=True, ahora=A); g = Grab(pg, 'v3', H)
        B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
        S = lambda t: pg.locator('select:visible').filter(has_text=t).first
        g.paso('Tareas en el panel. En tres minutos aprendes a asignar, a confirmar y a cuidar la privacidad.', cap='', sub='Tareas en el panel. En 3 minutos aprendes a asignar, confirmar y cuidar la privacidad.', pausa=.6)
        g.ir('/hoy', 0); g.escena('portada', m='Video 3', t='Tareas en el panel', s='Asignar, confirmar, mover y cuidar la privacidad'); g.cursor(0)
        g.paso('Entra a Tareas del equipo, en el menú de la izquierda.', cap='Dónde está'); g.escena('panel'); g.cursor(1); g.espera(.5)
        g.menu('Tareas del equipo'); g.vista()
        g.paso('Arriba están las personas, con su porcentaje del mes. Debajo, las vistas: calendario, mi día, semana, sin fecha y sin acuse.', cap='La pantalla')
        b1, b2 = B('TODOS').bounding_box(), B('JORGE').bounding_box(); g.anillo(rect=(b1['x'], b1['y'], b2['x'] + b2['width'] - b1['x'], b1['height']), dur=3.2); g.en(3.6)
        b1, b2 = B('CALENDARIO').bounding_box(), B('SIN ACUSE').bounding_box(); g.anillo(rect=(b1['x'], b1['y'], b2['x'] + b2['width'] - b1['x'], b1['height']), dur=3.6); g.espera(3.6)
        g.paso('Para asignar una tarea, elige el día y toca Programar.', cap='Asignar una tarea')
        d4 = pg.get_by_role('button', name=re.compile(r'^4\b')).first; g.clic(d4, dur=.8); g.clic(B('+ PROGRAMAR'), dur=.7)
        f = B('CREAR').locator('xpath=ancestor::div[.//select[contains(.,"SIN DEPENDENCIA")]][1]').first
        g.paso('Elige a la persona, y escribe qué necesitas que haga.'); g.ver(f, 40); g.zoom(f, f=2.1); g.espera(.2)
        g.elige(S('ANA PAREDES'), 'LUCÍA TORRES'); g.escribe(pg.locator('input[placeholder="¿Qué necesitas que haga?"]'), 'Preparar los recibos de diciembre', vel=.045)
        g.paso('Si le pones hora, el bot le avisa treinta minutos antes. Sin hora, eliges mañana o tarde.', sub='Si le pones hora, el bot le avisa 30 minutos antes. Sin hora, eliges mañana o tarde.'); g.anillo(pg.locator('input[type=time]:visible').first, 2.4); g.en(2.6); g.anillo(S('EN LA TARDE'), 2.2)
        g.mover(S('EN LA TARDE'), dur=.6)
        g.paso('Ponle su proyecto y su área, para poder filtrarla después.'); g.elige(S('SIN PROYECTO'), 'VALLE VERDE'); g.elige(S('SIN ÁREA'), 'Cobranza')
        g.paso('Y decide quién la ve: todo el equipo, solo gerencia, o personas elegidas.'); g.ver(S('SOLO GERENCIA'), 120); g.anillo(S('SOLO GERENCIA'), 3.2); g.mover(S('SOLO GERENCIA'))
        g.paso('Toca Crear. A esa persona le llega al momento por Telegram, con botones para confirmar.', pausa=1.0); g.clic(B('CREAR'), n=4); g.zoom(); g.espera(.2); g.en(2.0); g.tarjeta(os.path.join(IMG, 'asigna.png'), dur=5.2, alto=.8)
        g.paso('Mientras no confirme, la ves en Sin acuse. Desde ahí la puedes pasar a otra persona.', cap='Sin acuse'); g.desliza(-900, .5); g.vista(); g.clic(B('SIN ACUSE'), n=3); t = pg.locator('text=PREPARAR LOS RECIBOS').first; g.ver(t, 120); g.anillo(rect=(t.bounding_box()['x'] - 30, t.bounding_box()['y'] - 6, 900, 62), dur=3)
        g.mover(pg.get_by_title('Reasignar').first)
        cx2, pg2 = contexto(nav, 'lucia', w=H['cw'], h=636, dsf=2, claro=True, ahora='2026-12-02T14:20:00-05:00'); g.pg = pg = pg2; from panel import ir as _ir; _ir(pg, '/secretarias'); pg.get_by_role('button', name='LUCÍA').first.click(); g.tic(2)
        g.paso('Ahora, el panel de Lucía. En Mi día ve lo de hoy, en orden: con hora, en la mañana, y en la tarde.', cap='Mi día', sub='Ahora, el panel de Lucía. En «Mi día» ve lo de hoy en orden: con hora, en la mañana y en la tarde.'); g.foto(.5); g.espera(.7); g.clic(B('MI DÍA'), n=3); g.vista(y=125); g.ver(pg.locator('text=ARCHIVAR LAS BOLETAS').first, 60)
        fila = lambda t: pg.locator('select').filter(has_text='EN PROCESO')
        g.paso('Para marcarla hecha, basta un toque.'); ch = pg.get_by_title('Marcar hecha').first; g.clic(ch, n=3)
        g.paso('Si algo la frena, elige Pausada: el motivo, y cuándo se retoma. Ese día vuelve sola.', cap='Pausar con motivo')
        s = pg.locator('select:visible').filter(has_text='EN PROCESO').last; g.mover(s); g.onda(); s.select_option(label='⏸ PAUSADA'); g.tic(2); g.foto(.2); g.espera(.3); m = pg.locator('.modal').last; g.zoom(m, f=1.5); g.elige(m.locator('select'), 'Espera de un tercero'); g.fecha(m.locator('input[type=date]'), '2026-12-07'); g.clic(m.get_by_role('button', name='PAUSAR'), n=3); g.zoom()
        g.paso('Con el botón más, creas la tarea que nace de esta. Queda enlazada, con el mismo proyecto.', cap='Seguimiento', sub='Con el botón ➕ creas la tarea que nace de esta. Queda enlazada, con el mismo proyecto.')
        g.clic(pg.get_by_title('Seguimiento: crear').first, n=2); m = pg.locator('.modal').last; g.zoom(m, f=1.5); g.escribe(m.locator('input').first, 'Recibir a la Sra. Rosa', vel=.05); g.fecha(m.locator('input[type=date]'), '2026-12-04'); g.clic(m.get_by_role('button', name='CREAR'), n=3); g.zoom()
        g.paso('Con el clip subes la prueba. Y con el reloj ves la historia: quién hizo qué, y cuándo.', cap='Prueba e historial', sub='Con 📎 subes la prueba. Y con 🕘 ves la historia: quién hizo qué y cuándo.')
        clip = pg.locator('main').get_by_text('📎', exact=True).first; g.mover(clip); g.anillo(clip, 1.6); g.espera(1.0); g.clic(pg.get_by_title('Historial de la').first, n=3)
        g.paso('Las rutinas se crean solas los días que elijas.', cap='Rutinas'); g.desliza(-1500, .6); g.vista(y=0); g.clic(B('⚙'), n=3); a, z = pg.locator('text=RUTINA FIJA').first.bounding_box(), B('AGREGAR').bounding_box(); g.anillo(rect=(a['x'] - 14, a['y'] - 8, z['x'] + z['width'] - a['x'] + 28, z['y'] + z['height'] - a['y'] + 18), dur=2.4)
        g.paso('Y si alguien viaja, registra su ausencia: sus tareas pasan a su reemplazo, y al volver regresan solas.', cap='Ausencias'); g.clic(B('AUSENCIA'), n=2); m = pg.locator('.modal').last; g.zoom(m, f=1.5); g.espera(1.4); pg.keyboard.press('Escape'); g.tic(2); g.zoom(); g.espera(1.6); g.foto(.2)
        g.paso('Un detalle importante. El superusuario ve todo, siempre. Los demás, solo lo que permite la privacidad de cada tarea.', cap='Privacidad', pausa=1.6); g.cursor(0); g.tarjeta(os.path.join(IMG, 'd-priv.png'), dur=12, lado='cen', alto=.86); g.espera(8.2)
        g.paso('Recuerda tres cosas. Un responsable por tarea. Con hora, el bot avisa. Y si se pausa, siempre con su motivo.', cap='', pausa=1.0); g.escena('lista', t='Recuerda', l=[('Un responsable por tarea', 'Si son dos personas, crea dos tareas'), ('Con hora, el bot avisa', '30 minutos antes, por Telegram'), ('Pausada, siempre con motivo', 'Y con la fecha en que se retoma')])
        g.paso('Todo lo que haces aquí, el bot lo sabe. Y todo lo que le respondes al bot, aparece aquí.', pausa=1.6); g.escena('fin', t='El panel y el bot son la misma lista', s='Manual del seguimiento · capítulo Tareas del equipo')
        g.fin(); print(pg.err, flush=True); nav.close()
pv.principal('v3', 'Video-3-Tareas-en-el-panel', graba)
