# Video 6 · Precios, bonos y subidas (gerencia)
import re
from playwright.sync_api import sync_playwright
from panel import *
import pv
from pv import Grab, H
A = '2026-12-02T09:10:00-05:00'; IMG = os.path.join(AQUI, '..', 'img2')
def graba():
    servidor(); reinicia(A)
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'carlos', w=H['cw'], h=636, dsf=2, claro=True, ahora=A); g = Grab(pg, 'v6', H)
        B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
        M = lambda: pg.locator('.modal').last
        tit = lambda t: pg.locator('h2,h3,b').filter(has_text=t).first
        g.paso('Precios, bonos y subidas: que todos usen el mismo precio, y que quede historial de cada cambio.', cap='', pausa=.6)
        g.ir('/hoy', 0); g.escena('portada', m='Video 6 · Gerencia', t='Precios, bonos y subidas', s='Un solo precio para todos, y su historia'); g.cursor(0)
        g.paso('En Más herramientas, entra a Precios y bonos. Arriba está el estado del proyecto: el comercial y el legal.', cap='Dónde está'); g.escena('panel'); g.cursor(1); g.espera(.2)
        mh = pg.locator('text=MÁS HERRAMIENTAS').first
        if not pg.locator('aside a, nav a').filter(has_text='Precios y bonos').first.is_visible(): mh.scroll_into_view_if_needed(); g.foto(.1); g.mover(mh, dur=.6); g.onda(); mh.click(); g.tic(1); g.foto(.2)
        g.menu('Precios y bonos', dur=.6); g.vista(y=60); a = tit('ESTADO DEL PROYECTO').bounding_box(); g.anillo(rect=(a['x'] - 14, a['y'] - 8, 620, 110), dur=3)
        g.paso('Debajo, la lista vigente. El precio es área por metro cuadrado, redondeado hacia arriba, igual en todo el sistema.', cap='La lista vigente'); t = tit('LISTA VIGENTE'); g.ver(t, 60); a = t.bounding_box(); g.desliza(a['y'] - 90, .6); a = t.bounding_box(); g.anillo(rect=(a['x'] - 12, a['y'] - 10, 1000, 240), dur=4)
        g.paso('Para crear un bono, dale nombre, qué rebaja, desde y hasta cuándo, y sus condiciones.', cap='Bonos'); b = B('BONO'); g.ver(b, 120); g.clic(b, n=3); m = M(); bx = m.bounding_box(); g.zoom(rect=(bx['x'], bx['y'], bx['width'], 420), f=1.55); g.escribe(m.locator('input').nth(0), 'Feria de diciembre', vel=.045, dur=.35); g.elige(m.locator('select').first, 'S/ menos en la inicial', dur=.4); g.escribe(m.locator('input').nth(1), '100', vel=.06, dur=.35); g.fecha(m.locator('input[type=date]').nth(1), '2026-12-20', dur=.4); tx = m.locator('textarea').first; g.zoom(dur=.4); g.escribe(tx, 'Solo en la feria, con la inicial completa', vel=.025, dur=.4); g.clic(m.get_by_role('button', name='GUARDAR'), n=4, dur=.4); g.zoom(dur=.3)
        g.paso('Mientras está vigente, el vendedor ve su nombre y sus condiciones en el celular. Al vencer, desaparece solo.', pausa=.8); g.espera(.4); g.tarjeta(os.path.join(IMG, 'a-lotes.png'), dur=5.4, alto=.96); g.espera(4.6)
        g.paso('Ojo: el bono no se descuenta solo. Al cobrar, se pone el precio ya rebajado.', cap='Importante'); t = tit('BONOS Y CAMPAÑAS'); a = t.bounding_box(); g.desliza(a['y'] - 90, .6); a = t.bounding_box(); g.anillo(rect=(a['x'] - 14, a['y'] - 8, 1000, 270), dur=3)
        g.paso('Una subida se programa por fecha, o por meta de obra. Pones el precio nuevo de cada clase.', cap='Subidas'); b = B('SUBIDA'); g.ver(b, 120); g.clic(b, n=3); m = M(); bx = m.bounding_box(); g.zoom(dur=.4); g.escribe(m.locator('input').nth(0), 'Subida de febrero', vel=.045, dur=.35); g.fecha(m.locator('input[type=date]').first, '2027-02-01', dur=.4); g.desliza(420, .9); i = m.locator('input').filter(has_not=pg.locator('[type=date]'))
        c = m.locator('label,div').filter(has_text=re.compile('Clase S/ 60', re.I)).last.locator('input').first
        if c.count(): g.escribe(c, '63', vel=.08, dur=.4)
        b = m.get_by_role('button', name='PROGRAMAR'); g.ver(b, 60); g.clic(b, n=4, dur=.4); g.zoom(dur=.3)
        g.paso('Las de fecha se aplican solas, pasada la medianoche. Lo vendido, y lo separado con cliente, conserva su precio.', pausa=.9); g.espera(.4); g.cursor(0); g.tarjeta(os.path.join(IMG, 'd-subida.png'), dur=7, lado='cen', alto=.42); g.espera(6.2)
        g.paso('Las de obra esperan tu orden. Cuando la meta se cumple, toca Aplicar.', cap='Por meta de obra'); g.cursor(1); t = tit('SUBIDAS PROGRAMADAS'); a = t.bounding_box(); g.desliza(a['y'] - 90, .6); ap = pg.locator('tr').filter(has_text='AFIRMADO').locator('text=/APLICAR/i').first; g.clic(ap, n=3); m = M()
        if m.count(): g.espera(.8); ok = m.locator('button').filter(has_text=re.compile('sí|aplicar', re.I)).first; g.clic(ok, n=5, dur=.5, espera=1.0)
        x = pg.locator('.dlg button')
        if x.count(): g.clic(x.last, n=3, dur=.4)
        g.paso('Todo queda escrito: las listas con su fecha, y el cambio de cada lote. Ahí se ve la plusvalía real.', cap='El historial'); t = tit('LISTAS DE PRECIOS'); g.ver(t, 60); a = t.bounding_box(); g.desliza(a['y'] - 90, .6); a = t.bounding_box(); g.anillo(rect=(a['x'] - 14, a['y'] - 8, 1000, 120), dur=2.6); u = pg.locator('text=/ÚLTIMOS CAMBIOS/i').first; g.espera(.8); g.clic(u, n=2)
        g.paso('La lista para asesores sale lote por lote, sin totales del proyecto. Siempre con el precio de hoy.', cap='Lista para asesores'); pg.evaluate('scrollTo(0,0)'); g.ir('/lista-precios', .35); g.espera(.6); g.desliza(260, 1.2)
        g.paso('Y en el mapa, Marcar en bloque aparta varios lotes a la vez, con su motivo.', cap='Apartar en bloque'); pg.evaluate('scrollTo(0,0)'); g.ir('/lotes', .35); b = B('MARCAR EN BLOQUE'); g.clic(b, n=3); g.espera(.6)
        g.paso('Recuerda tres cosas. El bono no se descuenta solo. Lo vendido no cambia de precio. Y nunca uses una lista vieja.', cap='', pausa=1.0); g.escena('lista', t='Recuerda', l=[('El bono no se descuenta solo', 'Se pone el precio ya rebajado al cobrar'), ('Lo vendido no cambia de precio', 'Tampoco lo separado con cliente'), ('Nunca uses una lista vieja', 'Ábrela cada vez: sale con el precio de hoy')])
        g.paso('Un solo precio, para todos.', pausa=1.6); g.escena('fin', t='Un solo precio, para todos', s='Manual del seguimiento · capítulo Precios, bonos e inventario')
        g.fin(); print(pg.err, flush=True); nav.close()
pv.principal('v6', 'Video-6-Precios-bonos-y-subidas', graba)
