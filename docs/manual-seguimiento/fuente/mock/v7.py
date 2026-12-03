# Video 7 · Los reportes (gerencia)
import re
from playwright.sync_api import sync_playwright
from panel import *
import pv
from pv import Grab, H
A = '2026-12-07T08:40:00-05:00'; IMG = os.path.join(AQUI, '..', 'img2')
def graba():
    servidor(); reinicia(A)
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'carlos', w=H['cw'], h=636, dsf=2, claro=True, ahora=A); g = Grab(pg, 'v7', H)
        B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
        def carta(n, dur, alto=.97, lado='pan'): g.tarjeta(os.path.join(IMG, n + '.png'), dur=dur, alto=alto, lado=lado)
        g.paso('Los reportes: saber en qué está todo, sin preguntar a nadie.', cap='', pausa=.7)
        g.ir('/hoy', 0); g.escena('portada', m='Video 7 · Gerencia', t='Los reportes', s='7:30 a. m. · 6:00 p. m. · 11:30 p. m. · domingo 8:00 p. m.'); g.cursor(0)
        g.paso('A las siete y media, el grupo de Gerencia recibe el día del equipo: cuántas tareas tiene cada uno, y qué visitas hay.', cap='7:30 a. m.', sub='A las 7:30 el grupo de Gerencia recibe el día del equipo: cuántas tareas tiene cada uno y qué visitas hay.', pausa=.2); g.escena('panel'); carta('r-730', 9)
        g.paso('Mira dos cosas: lo urgente, que se viene arrastrando, y lo que nadie confirmó que recibió.', sub='Mira dos cosas: 🔥 lo urgente, que se viene arrastrando, y 📭 lo que nadie confirmó que recibió.', pausa=.6, ini=0); g.tt = 0; carta('r-730', 7.4)
        g.paso('A las seis llega el cierre. Por persona: lo hecho, lo que va en proceso, lo pausado con su motivo, y lo que nadie contestó.', cap='6:00 p. m.', pausa=.5, ini=0); g.tt = 0; carta('r-1800', 11)
        g.paso('Y lo comercial del día: prospectos sin atender, visitas, separaciones, pagos, y ventas detenidas.', pausa=.5, ini=0); g.tt = 0; carta('r-comercial', 9.5)
        g.paso('Solo salen las tareas que puede ver todo el equipo. Lo privado se queda en el panel.', cap='Privacidad', pausa=.5, ini=0); g.tt = 0; carta('d-priv', 7.6, alto=.8, lado='cen')
        g.paso('A las once y media, el resumen: lo cobrado por proyecto y por medio, las horas activas del equipo, y lo que falta firmar o aprobar.', cap='11:30 p. m.', pausa=.5, ini=0); g.tt = 0; carta('r-2330', 12)
        g.paso('El domingo a las ocho de la noche llega el semanal, listo para la reunión del lunes.', cap='Domingo 8:00 p. m.', sub='El domingo a las 8:00 de la noche llega el semanal, listo para la reunión del lunes.', pausa=.5, ini=0); g.tt = 0; carta('r-semanal', 8)
        g.paso('El detalle está en el panel. En Más herramientas, entra a Reporte semanal: abre la última semana cerrada.', cap='En el panel'); g.cursor(1); g.espera(.2)
        mh = pg.locator('text=MÁS HERRAMIENTAS').first
        if not pg.locator('aside a, nav a').filter(has_text='Reporte semanal').first.is_visible(): mh.scroll_into_view_if_needed(); g.foto(.1); g.mover(mh, dur=.5); g.onda(); mh.click(); g.tic(1); g.foto(.2)
        g.menu('Reporte semanal', dur=.6); g.vista(); g.anillo(B('◀'), 1.6)
        g.paso('Cumplimiento por persona, lo arrastrado, el embudo, la cobranza y los gastos. Se imprime o se guarda en PDF.'); g.desliza(330, 2.2); g.espera(.4); g.desliza(-330, .6); g.anillo(B('IMPRIMIR'), 1.8)
        g.paso('En Resultado por canal ves qué publicidad trae ventas, y cuánto cuesta cada una.', cap='Resultado por canal'); pg.evaluate('scrollTo(0,0)'); g.ir('/resultados-canal', .35); g.espera(.5); th = pg.locator('th').filter(has_text='VENTAS').first; a = th.bounding_box(); g.anillo(rect=(a['x'] - 8, a['y'] - 4, 90, 330), dur=2.6)
        g.paso('Abajo están los gastos de publicidad sin canal: elígeles el suyo.'); s = pg.locator('select:visible').filter(has_text='Letrero').last; g.ver(s, 110); g.espera(.2); g.elige(s, None, index=2, dur=.6)
        g.paso('Y en Metas, cuánto lleva cada asesor, su comisión, sus viáticos, y su bono.', cap='Metas'); pg.evaluate('scrollTo(0,0)'); g.ir('/metas-asesores', .35); g.espera(.8); g.mover(pg.locator('tbody tr').first, dur=.6, dx=.3)
        g.paso('Las listas principales tienen Excel, con los filtros que hayas puesto.', cap='Excel'); pg.evaluate('scrollTo(0,0)'); g.ir('/secretarias', .35); g.anillo(B('EXCEL'), 2.4); g.mover(B('EXCEL'))
        g.paso('Y en privado, pregúntale al bot cuando quieras. Por ejemplo: pagos de hoy, cumplimiento, o morosos de un proyecto.', cap='', pausa=.8); g.escena('lista', t='Escríbele al bot, en privado', l=[('agenda · pendientes de Cami', 'El día y lo abierto de una persona'), ('pagos de hoy · cumplimiento', 'Lo que entró y cómo va el equipo'), ('morosos de Praderas · semanal pasada', 'Los atrasados y el reporte de la semana')])
        g.paso('Las horas y quién recibe cada cosa se cambian en WhatsApp, Cerebros, Secretaria.', cap='Cambiar las horas', sub='Las horas y quién recibe cada cosa se cambian en WhatsApp → Cerebros → Secretaria.', pausa=.9); g.escena('panel'); g.base = None; g.zoom(dur=.1); pg.evaluate('scrollTo(0,0)'); g.ir('/whatsapp', .2, 2500); g.clic(B('CEREBROS'), n=3); t = pg.locator('text=HORARIOS DEL SEGUIMIENTO').first; g.ver(t, 120); a = t.bounding_box(); g.zoom(rect=(a['x'] - 30, a['y'] - 20, 440, 400), f=1.5)
        g.paso('Si algo se arrastra tres veces, decide: se hace, se pausa con su motivo, o se quita.', cap='', pausa=1.6); g.escena('fin', t='Todo a la vista, sin preguntar', s='Manual del seguimiento · capítulo Los reportes')
        g.fin(); print(pg.err, flush=True); nav.close()
pv.principal('v7', 'Video-7-Los-reportes', graba)
