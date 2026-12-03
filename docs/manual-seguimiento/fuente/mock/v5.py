# Video 5 · Del lote a la venta
import re, json, urllib.request
from playwright.sync_api import sync_playwright
from panel import *
import pv
from pv import Grab, H
A = '2026-12-02T09:10:00-05:00'; IMG = os.path.join(AQUI, '..', 'img2')
db = lambda t: json.loads(urllib.request.urlopen(URL + '/__db?t=' + t).read())
def lote(mz, lt): return next(l for l in db('lots') if l['mz'] == mz and l['lt'] == str(lt) and l['project_id'] == VALLE)
def graba():
    servidor(); reinicia(A)
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'lucia', w=H['cw'], h=636, dsf=2, claro=True, ahora=A); g = Grab(pg, 'v5', H)
        B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
        M = lambda: pg.locator('.modal').last
        g.paso('Del lote a la venta: reserva, separación, contrato y comisión.', cap='', pausa=.7)
        g.ir('/hoy', 0); g.escena('portada', m='Video 5', t='Del lote a la venta', s='Reserva, separación, inicial, contrato y comisión'); g.cursor(0)
        g.paso('Este es el mapa de lotes. Verde, disponible. Amarillo, reservado. Naranja, separado. Y azul, vendido.', cap='El mapa'); g.escena('panel'); g.cursor(1); g.espera(.2); g.menu('Mapa de lotes'); g.vista()
        def chip(t): return B(t)
        for t, en in (('DISPONIBLE', 2.4), ('RESERVADO', 3.7), ('SEPARADO', 5.0), ('VENDIDO', 6.2)): g.en(en); g.anillo(chip(t), 1.1)
        g.desliza(150, .6)
        g.paso('Abre un lote. Si está libre, puedes separarlo, venderlo, o reservarlo de palabra.', cap='La ficha del lote'); t = pg.locator('svg text').filter(has_text=re.compile('^4$')).nth(1); g.mover(t, dur=.8); g.onda(); pg.evaluate('scrollTo(0,0)'); g.ir('/lotes/' + lote('B', 4)['id']); g.vista(y=40); a, z = B('Separar').bounding_box(), B('Reservar').bounding_box(); g.anillo(rect=(a['x'], a['y'], z['x'] + z['width'] - a['x'], a['height']), dur=2.6)
        g.paso('La reserva verbal lleva nombre, celular y fecha. Mientras dure, nadie más lo puede separar.', cap='1 · Reserva verbal'); g.clic(B('Reservar'), n=2); m = M(); g.zoom(m, f=1.6); g.escribe(m.locator('input').nth(0), 'Teresa Amasifuén', vel=.045, dur=.35); g.escribe(m.locator('input').nth(1), '999003344', vel=.045, dur=.3); g.escribe(m.locator('input').last, 'Trae la inicial el viernes', vel=.035, dur=.3); g.clic(m.get_by_role('button', name='RESERVAR'), n=4, dur=.4); g.zoom()
        g.paso('El día que vence, el bot te avisa. Si no separa, pasada la medianoche el lote queda libre otra vez.', pausa=.9); g.espera(.8); g.cursor(0); g.tarjeta(os.path.join(IMG, 'd-reserva.png'), dur=7.2, lado='cen', alto=.4); g.espera(6)
        g.paso('Cuando traiga el dinero, toca Separar, usa la reserva. Ya viene con su nombre y su celular.', cap='2 · Separar'); g.cursor(1); g.base = (190, 0, 960); g.clic(B('Separar (usa la reserva)'), n=3); m = M(); g.zoom()
        g.paso('Sube el voucher. La IA lee el monto, la fecha y la operación. Compara con la imagen, y acepta.', cap='El voucher'); fi = m.locator('input[type=file]').first; g.mover(fi, dx=.15); g.onda(); fi.set_input_files('voucher.png'); g.tic(1, 500); g.foto(.2); g.espera(.5); g.tic(9, 1600); ac = B('ACEPTAR TODO LO LEÍDO'); g.ver(ac, 150); g.foto(.3); g.espera(1.2); g.clic(ac, n=3)
        g.paso('Elige la cuenta donde entró, y el vendedor. Vence en siete días. Y registra.', sub='Elige la cuenta donde entró y el vendedor. Vence en 7 días. Y registra.')
        for s in pg.locator('.modal select:visible').all():
            op = [o.inner_text() for o in s.locator('option').all()]
            if any('YAPE VALLE' in o for o in op) and s.input_value() == '': g.elige(s, next(o for o in op if 'YAPE VALLE' in o), dur=.4)
            elif any('MIGUEL' in o for o in op): g.elige(s, next(o for o in op if 'MIGUEL' in o), dur=.4)
            elif s.input_value() == '' and 'YAPE' in op: g.elige(s, 'YAPE', dur=.35, espera=.1)
        c = m.locator('input[type=checkbox]').first
        if c.count() and not c.is_checked(): g.mover(c, dur=.4); g.onda(); c.check(); g.tic(1); g.foto(.1)
        g.clic(pg.get_by_role('button', name='Registrar separación'), n=8, dur=.5)
        g.paso('El lote pasa a separado. Si se vence sin pagar la inicial, se bloquea hasta que el administrador decida.'); pg.evaluate('scrollTo(0,0)'); g.vista(y=40, dur=.1); g.ir('/lotes/' + lote('B', 4)['id'], .3); g.anillo(pg.locator('text=SEPARADO').first, 2); g.espera(1); e = pg.locator('text=/EXTENDER PLAZO/i').first; g.ver(e, 120); g.espera(.2)
        g.paso('Para vender, toca Cobrar inicial. Sube el DNI y todos los vouchers: la IA los lee.', cap='3 · Venta e inicial'); g.arriba(); g.base = (190, 0, 960); g.clic(B('Cobrar inicial'), n=3); m = M(); g.zoom(dur=.4); g.espera(.3); g.desliza(260, 1.2); g.espera(.3)
        g.paso('Confirma precio, cuotas y día de pago. Y revisa el recuadro verde antes de registrar.'); dp = m.locator('select').filter(has_text='El 15 de cada mes').first; g.ver(dp, 150); g.elige(dp, 'El 15 de cada mes', dur=.5); g.desliza(600, .8); r = pg.locator('text=/A FINANCIAR/i').first; bb = r.bounding_box(); g.zoom(rect=(bb['x'] - 20, bb['y'] - 230, 860, 330), f=1.5); g.anillo(rect=(bb['x'] - 12, bb['y'] - 6, 830, 62), dur=2.6); g.mover(xy=(bb['x'] + 300, bb['y'] + 90), dur=.5)
        for _ in range(2):
            x = pg.locator('.modal button').filter(has_text='✕')
            if x.count(): x.first.click(); g.tic(2)
            b = pg.get_by_role('button', name=re.compile('salir|descartar|sí', re.I))
            if b.count() and b.first.is_visible(): b.first.click(); g.tic(2)
        g.paso('Se firma el contrato, y se sube. Desde ese momento el plan de pago queda cerrado: solo el superusuario lo cambia, con motivo.', cap='4 · Contrato', pausa=.6); pg.evaluate('scrollTo(0,0)'); g.vista(y=40, dur=.1); g.ir('/lotes/' + lote('A', 3)['id'], .3); t = pg.locator('text=/CAMBIO\\(S\\) AL PLAN/i').first; g.anillo(rect=(t.bounding_box()['x'] - 20, t.bounding_box()['y'] - 8, 420, 34), dur=3.2); g.espera(2.2); g.clic(t, n=2)
        g.paso('Esta línea te dice en qué va cada venta: separación, contrato, firma, y comisión.', cap='5 · En qué va'); pg.evaluate('scrollTo(0,0)'); g.ir('/lotes/' + lote('C', 1)['id'], .3); t = pg.locator('text=LA VENTA:').first; bb = t.bounding_box(); g.zoom(rect=(bb['x'] - 20, bb['y'] - 60, 880, 190), f=1.25); g.anillo(rect=(bb['x'] - 12, bb['y'] - 10, 862, 56), dur=3.6)
        g.paso('En Ventas y contratos, el botón Detenidas muestra las que llevan más de siete días sin avanzar.', sub='En Ventas y contratos, el botón «Detenidas» muestra las que llevan más de 7 días sin avanzar.'); g.base = None; g.zoom(dur=.3); g.menu('Ventas y contratos'); g.vista(); g.clic(B('DETENIDAS'), n=3); g.anillo(B('DETENIDAS'), 1.6)
        g.paso('Si la venta vino de un convenio, se liga en su ficha. Es un dato interno: no va al contrato.', cap='Convenio'); pg.evaluate('scrollTo(0,0)'); g.ir('/lotes/' + lote('D', 2)['id'], .3); b = pg.get_by_role('button', name='ligar').first; g.clic(b, n=3); m = M(); g.zoom(m, f=1.5); g.elige(m.locator('select').first, None, index=1, dur=.5); g.espera(.8)
        pg.keyboard.press('Escape'); g.tic(2)
        g.paso('Y la comisión: liga el gasto, se firma la hoja, y se marca pagada con su recibo.', cap='6 · Comisión'); g.base = None; g.zoom(dur=.3); pg.evaluate('scrollTo(0,0)'); g.menu('Comisiones'); g.vista(); g.anillo(B('LIGAR GASTO'), 1.4); g.espera(.9); g.clic(B('MARCAR PAGADA'), n=3); m = M(); g.zoom(m, f=1.5); g.espera(1.5)
        g.paso('Recuerda tres cosas. Nada se aparta de palabra fuera del sistema. El voucher siempre se compara. Y lo detenido se mueve hoy.', cap='', pausa=1.0); g.escena('lista', t='Recuerda', l=[('Nada de palabra fuera del sistema', 'Se reserva aquí, con nombre y fecha'), ('El voucher siempre se compara', 'La IA lee; tú confirmas'), ('Lo detenido se mueve hoy', 'Mira «Detenidas» cada semana')])
        g.paso('Un lote, un dueño, y todos sus papeles.', pausa=1.6); g.escena('fin', t='Un lote, un dueño, todos sus papeles', s='Manual del seguimiento · capítulo Del lote a la venta')
        g.fin(); print(pg.err, flush=True); nav.close()
pv.principal('v5', 'Video-5-Del-lote-a-la-venta', graba)
