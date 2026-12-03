from cap import *
servidor(); A = '2026-12-02T09:10:00-05:00'; reinicia(A)
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'lucia', w=1180, h=1500, claro=True, ahora=A)
    B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
    M = lambda: pg.locator('.modal').last
    def caj(n): caja(pg, n, M()); HECHAS.append(n)
    def rec(n, **k): recorta(pg, n, **k); HECHAS.append(n)
    ir(pg, '/lotes'); marca(pg, [(B('DISPONIBLE'), 1, 'c', False), (B('POR MANZANA'), 2, 'c', False), (B('MARCAR EN BLOQUE'), 3, 'c', False), (B('EXCEL'), 4, 'r', False)]); rec('m-mapa', arriba=60, alto=1090); limpia(pg)
    B('POR MANZANA').click(); tic(pg, 3); pg.screenshot(path='e1.png'); c = pg.locator('table').first; bb = c.bounding_box(); clip(pg, 'm-manzana', bb['x'] - 10, bb['y'] - 50, bb['width'] + 20, min(420, bb['height'] + 62))
    ir(pg, '/lotes/' + lote('B', 4)['id']); rec('m-ficha', arriba=62, alto=310)
    marca(pg, [])
    B('Reservar').click(); tic(pg, 2); I = M().locator('input'); I.nth(0).fill('Teresa Amasifuén'); I.nth(1).fill('999003344'); I.last.fill('Trae la inicial el viernes'); tic(pg); caj('m-reservar')
    ir(pg, '/lotes/' + lote('C', 7)['id']); rec('m-reservada', arriba=62, alto=165)
    B('Separar (usa la reserva)').click(); tic(pg, 2); pg.locator('input[type=file]').first.set_input_files('voucher.png'); tic(pg, 9, 1600); B('ACEPTAR TODO LO LEÍDO').click(); tic(pg, 2)
    for s in pg.locator('select:visible').all():
        op = [o.inner_text() for o in s.locator('option').all()]
        if any('MIGUEL' in o for o in op): s.select_option(label=next(o for o in op if 'MIGUEL' in o))
        if s.input_value() == '' and any('YAPE VALLE' in o for o in op): s.select_option(label=next(o for o in op if 'YAPE VALLE' in o))
        if s.input_value() == '' and 'YAPE' in op: s.select_option(label='YAPE')
    tic(pg); m = M()
    marca(pg, [(m.locator('input').nth(0), 1, 'c', False), (m.locator('input[type=checkbox]').first, 2, 'r', False), (m.locator('input[type=file]').first, 3, 'c', False), (m.locator('text=N° DE OPERACIÓN').last, 4, 'c', False), (m.locator('text=VENCE EL').first, 5, 'r', False), (m.locator('text=VENDEDOR (ASESOR)').first, 6, 'c', False), (m.locator('text=RECORDAR EL VENCIMIENTO').first, 7, 'c', False)])
    caj('m-separar'); limpia(pg)
    ir(pg, '/lotes/' + lote('A', 4)['id']); rec('m-separada', arriba=62, alto=700)
    B('Cobrar inicial').click(); tic(pg, 3); pg.screenshot(path='e2.png'); caj('m-inicial'); 
    ir(pg, '/lotes/' + lote('C', 1)['id']); rec('m-avance', arriba=62, alto=330); rec('m-venta', arriba=490, alto=640)
    b = pg.locator('text=CONVENIO').first; print(b.bounding_box())
    ir(pg, '/lotes/' + lote('D', 2)['id']); t = pg.get_by_role('button', name='ligar').first
    if t.count() and t.is_visible(): t.click(); tic(pg, 3); caj('m-convenio')
    else: print('sin ligar'); pg.screenshot(path='e3.png')
    # plan firmado: candado
    ir(pg, '/lotes/' + lote('A', 3)['id']); pg.locator('main').get_by_text('Cuotas (').first.click(); tic(pg, 3); pg.screenshot(path='e4.png'); rec('m-cuotas', arriba=62, alto=700); print(pg.locator('main').inner_text()[400:1400])
    pg.screenshot(path='e5.png')
    ir(pg, '/hoy'); pg.screenshot(path='e6.png')
    print(pg.err); mosaico(HECHAS, 'mos.png', cols=4, ancho=480); nav.close()
