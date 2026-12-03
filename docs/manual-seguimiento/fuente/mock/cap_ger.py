from cap import *
servidor(); A = '2026-12-02T09:10:00-05:00'; reinicia(A)
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome')
    B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
    M = lambda: pg.locator('.modal').last
    def caj(n): caja(pg, n, M()); HECHAS.append(n)
    def rec(n, **k): recorta(pg, n, **k); HECHAS.append(n)
    cx, pg = contexto(nav, 'lucia', w=1700, h=1300, claro=True, ahora=A)
    ir(pg, '/ventas'); marca(pg, [(B('DETENIDAS'), 1, 'c', False), (pg.locator('th').filter(has_text='AVANCE').first, 2, 'r', False)]); rec('m-ventas', arriba=62, alto=760); limpia(pg)
    ir(pg, '/comisiones'); marca(pg, [(B('LIGAR GASTO'), 1, 'c', False), (B('MARCAR PAGADA'), 2, 'c', False)]); rec('m-comisiones', arriba=62, alto=700); limpia(pg)
    B('MARCAR PAGADA').click(); tic(pg, 2); caj('m-pagar-com')
    ir(pg, '/comisiones'); B('LIGAR GASTO').click(); tic(pg, 2); caj('m-ligar') if M().count() else pg.screenshot(path='e7.png')
    cx, pg = contexto(nav, 'lucia', w=1240, h=1300, claro=True, ahora=A); ir(pg, '/hoy'); rec('h-hoy', arriba=0, alto=470)
    cx, pg = contexto(nav, 'carlos', w=1340, h=2600, claro=True, ahora=A)
    ir(pg, '/instituciones'); rec('i-lista', arriba=0, alto=540); rec('i-lista-a', arriba=104, alto=430); pg.get_by_role('button', name='✎').first.click(); tic(pg, 3); caj('i-ficha')
    ir(pg, '/precios'); rec('pr-estado', arriba=66, alto=560)
    y = pg.locator('text=BONOS Y CAMPAÑAS').first.bounding_box()['y']; franja(pg, 'pr-bonos', y - 24, y + 330)
    for k, t in (('SUBIDAS', 'pr-subidas'), ('LISTAS', 'pr-listas'), ('HISTORIAL', 'pr-hist'), ('EQUIVALENCIAS', 'pr-equiv')):
        l = pg.locator('h2,h3,b').filter(has_text=k).first
        if l.count(): y = l.bounding_box()['y']; franja(pg, t, y - 22, y + 300)
        else: print('no', k)
    B('BONO').click(); tic(pg, 3); pg.screenshot(path='e9.png'); caj('pr-bono-form') if M().count() else None
    ir(pg, '/precios'); B('SUBIDA').click(); tic(pg, 3); caj('pr-subida-form') if M().count() else pg.screenshot(path='e10.png')
    ir(pg, '/metas-asesores'); rec('me-lista', arriba=0, alto=330); B('META').click(); tic(pg, 3); caj('me-form') if M().count() else pg.screenshot(path='e11.png')
    ir(pg, '/resultados-canal'); rec('c-canal', arriba=0, alto=790)
    ir(pg, '/reporte-semanal'); pg.locator('input[type=date]').first.fill('2026-11-23') if pg.locator('input[type=date]').count() else None; tic(pg,3); rec('s-semanal', arriba=0, alto=1290)
    ir(pg, '/campanas'); rec('k-camp', arriba=0, alto=470)
    cx, pg = contexto(nav, 'carlos', w=1240, h=1400, claro=True, ahora=A)
    ir(pg, '/whatsapp', 2500); B('CEREBROS').click(); tic(pg, 3); c = cont(pg.locator('text=HORARIOS DEL SEGUIMIENTO').first, 420, 300); clip(pg, 'g-config', c['x'] - 6, c['y'] - 4, c['width'] + 12, min(970, c['height'] + 8)); clip(pg, 'g-interruptores', 262, 66, 978, 150)
    print(pg.err); mosaico(HECHAS, 'mos.png', cols=4, ancho=480); nav.close()
