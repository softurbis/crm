# Video 4 · Prospectos, llamadas y visitas
import re
from playwright.sync_api import sync_playwright
from panel import *
import pv
from pv import Grab, H
A = '2026-12-02T09:10:00-05:00'; IMG = os.path.join(AQUI, '..', 'img2')
def graba():
    servidor(); reinicia(A)
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'lucia', w=H['cw'], h=636, dsf=2, claro=True, ahora=A); g = Grab(pg, 'v4', H)
        B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
        M = lambda: pg.locator('.modal').last
        def cierra():
            for _ in range(3):
                x = pg.locator('.modal button').filter(has_text='✕')
                if not x.count(): break
                x.first.click(); g.tic(2)
        g.paso('Prospectos, llamadas y visitas. Que ningún interesado se quede sin responsable, ni sin siguiente paso.', cap='', pausa=.6)
        g.ir('/hoy', 0); g.escena('portada', m='Video 4', t='Prospectos, llamadas y visitas', s='Registrar, filtrar, repartir y dar seguimiento'); g.cursor(0)
        g.paso('En Prospectos están todos los interesados. Arriba ves cuántos faltan repartir, y la carga de cada vendedor.', cap='Dónde está'); g.escena('panel'); g.cursor(1); g.espera(.3); g.menu('Prospectos'); g.vista()
        a, z = pg.locator('text=POR REPARTIR').first.bounding_box(), pg.locator('text=AL DÍA').first.bounding_box(); g.anillo(rect=(a['x'] - 16, a['y'] - 52, z['x'] + 150 - a['x'], 80), dur=3.2)
        g.paso('Para registrar uno, toca Nuevo prospecto: su nombre real, su celular, y de dónde salió.', cap='Registrar'); g.clic(B('NUEVO PROSPECTO'), n=3); m = M(); g.zoom(m, f=1.7)
        g.escribe(m.locator('input:visible').nth(0), 'Gladys Murrieta', vel=.045, dur=.3); g.escribe(m.locator('input:visible').nth(1), '999005099', vel=.05, dur=.3); g.elige(m.locator('select').nth(0), 'VALLE VERDE', dur=.35); g.elige(m.locator('select').nth(1), 'Letrero', dur=.35)
        g.paso('Ese dato, de dónde salió, es lo que después te dice qué publicidad funciona.'); g.anillo(m.locator('select').nth(1), 2.4); g.espera(1.6); g.clic(m.get_by_role('button', name='Guardar prospecto'), n=4); g.zoom()
        cierra(); pg.evaluate('scrollTo(0,0)')
        g.paso('Antes de repartir, se filtra. Entra a Por filtrar, confirma su nombre real, y toca Pasa el filtro.', cap='Filtrar'); g.foto(.25); g.clic(B('POR FILTRAR'), n=3); g.clic(pg.locator('text=TERESA AMASIFUÉN').first, n=4); m = M(); bx = m.bounding_box(); g.zoom(rect=(bx['x'], bx['y'], bx['width'], 300), f=1.8); g.clic(m.get_by_text('es este, confirmar').first, n=3); g.clic(m.get_by_role('button', name='PASA EL FILTRO'), n=4); g.zoom()
        cierra()
        g.paso('Después marca varios, elige al vendedor, y toca Asignar. Si ya conectó su Telegram, le llega el aviso.', cap='Repartir', pausa=1.2); g.foto(.25); pg.evaluate('scrollTo(0,0)'); g.clic(B('EN SEGUIMIENTO'), n=3)
        ck = pg.locator('tbody input[type=checkbox]'); g.ver(ck.nth(2), 150)
        for k in (0, 1): g.mover(ck.nth(k), dur=.3); g.onda(); ck.nth(k).check(); g.tic(1); g.foto(0)
        s = pg.locator('select').filter(has_text='ASIGNAR').first; g.elige(s, None, index=1); g.clic(pg.get_by_role('button', name='Asignar', exact=True).first, n=4, espera=.2); g.espera(.2); g.tarjeta(os.path.join(IMG, 'av-asigna.png'), dur=3.6, alto=.62)
        pg.keyboard.press('Escape'); g.tic(1); cierra()
        g.paso('En la ficha todo se guarda solo: en qué va, qué tan interesado está, y el siguiente paso con su fecha.', cap='La ficha'); pg.goto(URL + '/prospectos'); pg.wait_for_load_state('networkidle'); g.tic(2); g.foto(.3); g.clic(pg.locator('text=MARISOL CHUJANDAMA').first, n=4); m = M(); bx = m.bounding_box(); g.zoom(rect=(bx['x'], bx['y'], bx['width'], 420), f=1.6)
        a, z = m.get_by_role('button', name='NUEVO').first.bounding_box(), m.get_by_role('button', name='CALIENTE').first.bounding_box(); g.anillo(rect=(a['x'], a['y'], bx['width'] - 60, z['y'] + z['height'] - a['y']), dur=2.6); g.espera(2.6); d = m.locator('input[type=date]').first; g.ver(d, 200); g.anillo(d, 2)
        g.paso('Cuando llames, anota qué pasó. Toca Llamada, marca si respondió, y escribe qué dijo.', cap='Anotar una llamada'); l = m.get_by_role('button', name='LLAMADA').first; g.zoom(dur=.4); g.clic(l, n=2); g.clic(m.get_by_role('button', name='RESPONDIÓ').first, n=2, dur=.4); g.escribe(m.locator('textarea').last, 'Quiere el C-5, viene el sábado', vel=.04, dur=.4); g.clic(m.get_by_role('button', name='GUARDAR NOTA'), n=4, dur=.4)
        g.paso('Y ponle hora al siguiente paso: el aviso llega treinta minutos antes.', sub='Y ponle hora al siguiente paso: el aviso llega 30 minutos antes.', pausa=1.2); d = m.locator('input[type=date]').first; g.ver(d, 220); g.fecha(d, '2026-12-05'); g.fecha(m.locator('input[type=time]').first, '15:30'); g.tarjeta(os.path.join(IMG, 'av-record.png'), dur=3.4, alto=.62)
        cierra()
        g.paso('¿Y si no contesta? Marca No respondió. El sistema agenda solo el siguiente intento.', cap='Si no contesta'); g.foto(.25); g.clic(pg.locator('text=ALDO MACEDO').first, n=4); m = M(); g.clic(m.get_by_role('button', name='LLAMADA').first, n=2, dur=.5); g.clic(m.get_by_role('button', name='NO RESPONDIÓ').first, n=2, dur=.4); g.clic(m.get_by_role('button', name='GUARDAR NOTA'), n=5, dur=.4)
        g.paso('En uno, dos, tres, cinco y siete días. Y al quinto, te pregunta cómo cerrarlo.', sub='En 1, 2, 3, 5 y 7 días. Y al quinto te pregunta cómo cerrarlo.'); c = pg.locator('text=¿Cómo lo cerramos?').first; g.ver(c, 160); bb = c.bounding_box(); g.zoom(rect=(bb['x'] - 40, bb['y'] - 60, 660, 200), f=1.7); g.anillo(rect=(bb['x'] - 12, bb['y'] - 8, 600, 78), dur=3.4)
        cierra()
        g.paso('Ahora, las visitas. Toca Programar visita: cliente, fecha, hora y punto de encuentro.', cap='Visitas'); g.base = None; g.zoom(dur=.3); g.foto(.2); g.menu('Visitas'); g.vista(); g.clic(B('PROGRAMAR VISITA'), n=3)
        f = pg.locator('main'); inp = f.locator('input:visible'); g.elige(f.locator('select:visible').filter(has_text='VALLE VERDE').first, 'VALLE VERDE', dur=.4); g.escribe(inp.nth(0), 'Gladys Murrieta', vel=.04, dur=.4)
        g.paso('El celular del cliente es opcional. Y si va por su cuenta, sin nadie del equipo, marca Sin acompañante.'); g.escribe(inp.nth(1), '999005099', vel=.05, dur=.4); g.espera(.6); ch = f.locator('input[type=checkbox]:visible').last; cb = ch.bounding_box(); g.anillo(rect=(cb['x'] - 6, cb['y'] - 12, 250, 40), dur=2.4); g.mover(ch); g.onda(); ch.check(); g.tic(1); g.foto(.2)
        g.paso('Toda visita termina con un resultado. Las que ya pasaron, te esperan aquí.', cap='Cerrar la visita'); g.clic(B('CANCELAR'), n=2, dur=.4); g.desliza(-900, .4); t = pg.locator('text=PENDIENTES DE CERRAR').first; bb = t.bounding_box(); g.anillo(rect=(bb['x'] - 40, bb['y'] - 12, 900, 150), dur=2.4); g.espera(.8); g.clic(B('CERRAR CON RESULTADO'), n=3)
        g.paso('Cuenta qué pasó, anota si prometió algo, y elige el resultado.'); tx = pg.locator('textarea:visible').last; g.zoom(tx, f=1.5); g.escribe(tx, 'Le gustó el B-7', vel=.05, dur=.4); g.zoom(); pr = pg.get_by_placeholder(re.compile('volver a separar', re.I)).first; g.escribe(pr, 'Vuelve a separar', vel=.04, dur=.4); r = pg.get_by_role('button', name='INTERESADO').last; g.clic(r, n=4)
        g.paso('Recuerda tres cosas. Nombre real y de dónde salió. Siempre un siguiente paso con fecha. Y toda visita se cierra.', cap='', pausa=1.0); g.escena('lista', t='Recuerda', l=[('Nombre real y de dónde salió', 'Sin eso no se sabe qué publicidad sirve'), ('Siempre un siguiente paso', 'Con fecha y, si puedes, con hora'), ('Toda visita se cierra', 'Con su resultado y lo que prometió')])
        g.paso('Un prospecto sin siguiente paso, es un prospecto perdido.', sub='Un prospecto sin siguiente paso es un prospecto perdido.', pausa=1.6); g.escena('fin', t='Siempre hay un siguiente paso', s='Manual del seguimiento · capítulos Prospectos y Visitas')
        g.fin(); print(pg.err, flush=True); nav.close()
pv.principal('v4', 'Video-4-Prospectos-llamadas-y-visitas', graba)
