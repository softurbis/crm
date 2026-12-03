# Video 8 · El vendedor en su celular (vertical)
import re
from playwright.sync_api import sync_playwright
from panel import *
import pv
from pv import Grab, Vt
A = '2026-12-02T08:20:00-05:00'; IMG = os.path.join(AQUI, '..', 'img2')
def graba():
    servidor(); reinicia(A)
    with sync_playwright() as p:
        nav = p.chromium.launch(channel='chrome')
        c0 = nav.new_context(viewport={'width': Vt['cw'], 'height': 590}, device_scale_factor=Vt['dsf'], is_mobile=True, has_touch=True, locale='es-PE', service_workers='block')
        c0.route('**/*', lambda r: r.continue_() if r.request.url.startswith(URL) or r.request.url.startswith('data:') else r.abort()); p0 = c0.new_page(); p0.clock.install(time=A)
        g = Grab(p0, 'v8', Vt)
        g.paso('El vendedor en su celular: tus prospectos, tus cotizaciones, y tu meta.', cap='', pausa=.6)
        p0.goto(URL + '/vendedores'); p0.wait_for_timeout(1200); g.foto(0); g.escena('portada', m='Video 8', t='El vendedor en su celular', s='Tus prospectos, tus cotizaciones y tu meta'); g.cursor(0)
        g.paso('Entra con tu celular y tu clave. Guárdalo en la pantalla de inicio, y queda como una app.', cap='Entrar'); g.escena('panel'); g.cursor(1); g.espera(.3); g.escribe(p0.locator('input').first, '999000004', vel=.07, dur=.6); g.escribe(p0.locator('input').nth(1), '•••••••', vel=.06, dur=.4); g.mover(p0.get_by_role('button', name='Entrar').first, dur=.5); g.onda()
        cx, pg = contexto(nav, 'miguel', w=Vt['cw'], h=590, dsf=Vt['dsf'], movil=True, claro=True, ahora=A); g.pg = pg
        B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
        M = lambda: pg.locator('.modal').last
        def cierra():
            for _ in range(3):
                x = pg.locator('.modal button').filter(has_text='✕')
                if not x.count(): break
                x.first.click(); g.tic(2)
        def barra(t, n=4):
            b = pg.locator('nav a, nav button, .barra a, a, button').filter(has_text=re.compile('^\\W*' + t + '$', re.I)).last; bb = b.bounding_box(); g.mover(xy=(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2), dur=.6); g.onda(); b.click(); g.tic(n); pg.evaluate('scrollTo(0,0)'); pg.wait_for_timeout(60); g.foto(.3); g.tt += .3
        from panel import ir as _ir; _ir(pg, '/prospectos')
        g.paso('Lo primero de la mañana: Toca hoy o está vencido. Son los que debes contactar.', cap='Tu día'); g.foto(.4); g.espera(.5); g.clic(B('TOCA HOY'), n=3); c = pg.locator('text=CÉSAR LOZANO').first; g.ver(c, 170)
        g.paso('El bot también te saluda por Telegram, y te recuerda cada llamada.', pausa=.9); g.cursor(0); g.tarjeta(os.path.join(IMG, 'av-buenos.png'), dur=2.6, lado='cen', alto=.5); g.espera(2.4); g.tarjeta(os.path.join(IMG, 'av-record.png'), dur=3.4, lado='cen', alto=.6); g.espera(3)
        g.paso('Abre la ficha. Con un toque lo llamas, le escribes por WhatsApp, o le cotizas un lote.', cap='La ficha'); g.cursor(1); g.clic(c, n=4); m = M(); a = m.get_by_text('LLAMAR').first if m.get_by_text('LLAMAR').count() else m.locator('a').first; b = m.locator('a,button').filter(has_text='Llamar').first.bounding_box(); z = m.locator('a,button').filter(has_text='Cotizarle').first.bounding_box(); x0 = min(b['x'], z['x']); g.anillo(rect=(x0 - 6, b['y'] - 4, 310, z['y'] + z['height'] - b['y'] + 8), dur=3)
        g.paso('Después de cada contacto, anota: Llamada, si respondió, y qué dijo.', cap='Anota'); l = m.get_by_role('button', name='LLAMADA').first; g.ver(l, 170, dur=1.0); g.clic(l, n=2, dur=.4); g.clic(m.get_by_role('button', name='RESPONDIÓ').first, n=2, dur=.4); g.escribe(m.locator('textarea').last, 'Viene el sábado', vel=.05, dur=.4); gn = m.get_by_role('button', name='GUARDAR NOTA'); g.ver(gn, 120); g.clic(gn, n=4, dur=.4)
        g.paso('Y ponle el siguiente paso, con fecha y hora. El aviso llega treinta minutos antes.', cap='Siguiente paso', sub='Y ponle el siguiente paso, con fecha y hora. El aviso llega 30 minutos antes.'); d = m.locator('input[type=date]').first; g.ver(d, 220, dur=1.0); g.fecha(d, '2026-12-05'); g.fecha(m.locator('input[type=time]').first, '09:00')
        g.paso('¿No contesta? Marca No respondió, y el sistema te agenda el siguiente intento.', cap='Si no contesta', pausa=.8); l = m.get_by_role('button', name='NO RESPONDIÓ').first
        if not l.is_visible(): g.clic(m.get_by_role('button', name='LLAMADA').first, n=2, dur=.4)
        l = m.get_by_role('button', name='NO RESPONDIÓ').first; g.ver(l, 200); g.anillo(l, 2.4); g.mover(l); g.espera(1.4); g.cursor(0); g.tarjeta(os.path.join(IMG, 'd-silencio-v.png'), dur=4.6, lado='cen', alto=.74); g.espera(2.6)
        cierra(); pg.evaluate('scrollTo(0,0)')
        g.paso('Para registrar uno nuevo: nombre, celular, y de dónde salió.', cap='Uno nuevo'); g.cursor(1); g.foto(.3); g.clic(B('NUEVO PROSPECTO'), n=3); m = M(); g.escribe(m.locator('input:visible').nth(0), 'Gladys Murrieta', vel=.045, dur=.4); g.escribe(m.locator('input:visible').nth(1), '999005099', vel=.05, dur=.3); s = m.locator('select').nth(1); g.ver(s, 130); g.elige(s, 'Letrero', dur=.4)
        cierra(); pg.keyboard.press('Escape'); g.tic(1)
        g.paso('En Lotes ves los bonos vigentes, y el precio de cada color.', cap='Lotes'); pg.evaluate('scrollTo(0,0)'); g.foto(.2); barra('LOTES'); g.espera(.8); g.desliza(210, 1.0)
        g.paso('Escribe cuánto puede pagar al mes, o toca un lote en el plano.', cap='Cotizar'); pm = pg.get_by_placeholder(re.compile('Ej. 300', re.I)).first; g.ver(pm, 200, dur=.9); g.escribe(pm, '250', vel=.1, dur=.4); pg.evaluate('document.activeElement.blur()'); g.tic(1); lot = pg.locator('text=/^C-5$/').last; g.ver(lot, 220, dur=1.4); g.mover(lot, dur=.5); g.onda(); lot.click(); g.tic(3); pg.evaluate('document.activeElement.blur();window.scrollTo(0,Math.min(scrollY,document.documentElement.scrollHeight-innerHeight))'); pg.wait_for_timeout(700); print('y', pg.evaluate('[scrollY,document.documentElement.scrollHeight,innerHeight,visualViewport.offsetTop,visualViewport.height]')); q0 = pg.get_by_role('button', name=re.compile('Enviar por WhatsApp', re.I)).first; bb0 = q0.bounding_box(); pg.evaluate('d=>window.scrollTo({top:scrollY+d,behavior:"instant"})', bb0['y'] - 470); pg.wait_for_timeout(500); g.foto(.35)
        g.paso('Sale la cuota al mes, por semana y por día. La inicial se puede cambiar.'); t = pg.get_by_role('button', name=re.compile('Enviar por WhatsApp', re.I)).first; g.ver(t, 110, dur=1.2); q = pg.locator('text=/AL MES/i').first; bb = q.bounding_box(); g.anillo(rect=(30, bb['y'] - 40, 340, 110), dur=3)
        g.paso('Y con un toque, la cotización va por WhatsApp.'); g.mover(t, dur=.5); g.onda(); g.espera(.8)
        g.paso('En Mi meta ves cuánto llevas, tu comisión por cobrar, tus viáticos y tu bono.', cap='Mi meta'); pg.evaluate('scrollTo(0,0)'); g.foto(.2); barra('MI META'); g.espera(.6); bb = pg.locator('text=/2 de 4/i').first.bounding_box(); g.anillo(rect=(bb['x'] - 10, bb['y'] - 40, 340, 64), dur=2.6)
        g.paso('Cuenta la venta con la inicial cobrada. Una separación todavía no.')
        g.mover(xy=(200, 300), dur=.6)
        g.paso('Recuerda tres cosas. Nombre real y de dónde salió. Siempre un siguiente paso. Y si quiere apartar, avisa al momento.', cap='', pausa=1.0); g.escena('lista', t='Recuerda', l=[('Nombre real y de dónde salió', 'Los dos, siempre'), ('Siempre un siguiente paso', 'Con fecha y hora'), ('Si quiere apartar, avisa', 'Al momento, a la oficina')])
        g.paso('Tu celular es tu oficina. Buenas ventas.', pausa=1.6); g.escena('fin', t='¡Buenas ventas!', s='panel.urbisgroup inmobiliaria.com/vendedores')
        g.fin(); print(pg.err, flush=True); nav.close()
pv.principal('v8', 'Video-8-El-vendedor-en-su-celular', graba)
