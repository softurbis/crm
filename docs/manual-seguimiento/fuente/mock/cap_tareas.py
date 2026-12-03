from cap import *
servidor(); A = '2026-12-02T14:20:00-05:00'; reinicia(A)
def C(f, n, *a, **k): f(pg, n, *a, **k); HECHAS.append(n)
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome')
    cx, pg = contexto(nav, 'lucia', w=1180, h=2400, claro=True, ahora=A)
    B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
    TI = lambda t, n=0: pg.get_by_title(t).nth(n)
    ir(pg, '/secretarias')
    marca(pg, [(B('ANA'), 1, 'td'), (B('SIN ACUSE'), 2, 'td'), (pg.locator('select').filter(has_text='TODAS LAS ÁREAS').first, 3, 'td'), (B('+ PROGRAMAR'), 4, 'td'), (B('EXCEL'), 5, 'td')])
    C(recorta, 't-general', alto=640); limpia(pg)
    pb = cont(B('+ PROGRAMAR')); print(pb)
    # tarjeta de "archivar las boletas" con números
    tt = pg.locator('text=ARCHIVAR LAS BOLETAS').first
    selx = pg.locator('select').filter(has_text='EN PROCESO').nth(2)
    marca(pg, [(TI('Marcar hecha', 2), 1, 'c', False, True), (selx, 2, 'c', False, True), (TI('Seguimiento: crear', 2), 3, 'c', False, True), (TI('Editar (este', 2), 4, 'c', False, True), (pg.locator('main').get_by_text('📎', exact=True).nth(2), 5, 'c', False, True), (TI('Mover de fecha', 2), 6, 'c', False, True), (TI('Reasignar', 2), 7, 'c', False, True), (TI('Eliminar', 2), 8, 'c', False, True), (pg.locator('input[placeholder^="Escribe una nota"]').nth(2), 9, 'c', False, True), (TI('Historial de la', 2), 10, 'c', False, True)])
    y = tt.bounding_box()['y']; pg.screenshot(path=os.path.join(OUT, 't-tarjeta.png'), clip={'x': pb['x'] - 4, 'y': y - 12, 'width': pb['width'] + 8, 'height': 170}); HECHAS.append('t-tarjeta'); limpia(pg)
    # formulario
    B('+ PROGRAMAR').click(); tic(pg, 3)
    pg.locator('input[placeholder="¿Qué necesitas que haga?"]').fill('Llevar los planos a la municipalidad')
    pg.locator('input[type=time]:visible').first.fill('10:30')
    pg.locator('select:visible').filter(has_text='SIN PROYECTO').first.select_option(label='VALLE VERDE'); pg.locator('select:visible').filter(has_text='SIN ÁREA').first.select_option(label='Legal'); pg.locator('input[placeholder="min"]').first.fill('45'); tic(pg)
    f = pg.get_by_role('button', name='CREAR', exact=True).locator('xpath=ancestor::div[.//select[contains(.,"SIN DEPENDENCIA")]][1]').first
    S = lambda t: f.locator('select').filter(has_text=t).first
    marca(pg, [(S('ANA PAREDES'), 1, 'r', False), (f.locator('input').first, 2, 'r', False), (f.locator('input[type=checkbox]'), 3, 'l', False), (f.locator('input[type=time]'), 4, 'r', False), (S('GERENCIA'), 5, 'r', False), (S('VALLE VERDE'), 6, 'r', False), (f.locator('input[placeholder="min"]'), 7, 'r', False), (S('SOLO GERENCIA'), 8, 'r', False), (S('CAMIONETA'), 9, 'r', False), (S('SIN DEPENDENCIA'), 10, 'r', False)])
    bb = f.bounding_box(); pg.screenshot(path=os.path.join(OUT, 't-form.png'), clip={'x': pb['x'] - 24, 'y': bb['y'] - 60, 'width': pb['width'] + 42, 'height': bb['height'] + 70}); HECHAS.append('t-form'); limpia(pg)
    B('CREAR').click(); tic(pg, 4)
    # historial y nota
    TI('Historial de la', 0).click(); tic(pg, 3); y = pg.locator('text=ENVIAR LOS CONTRATOS').first.bounding_box()['y']
    pg.screenshot(path=os.path.join(OUT, 't-historial.png'), clip={'x': pb['x'] - 4, 'y': y - 10, 'width': pb['width'] + 8, 'height': 208}); HECHAS.append('t-historial')
    ir(pg, '/secretarias')
    # pausar, en proceso
    pg.locator('select').filter(has_text='EN PROCESO').nth(4).select_option(label='⏸ PAUSADA'); tic(pg, 3)
    md = pg.locator('.modal').last; pg.locator('.modal input[type=date]').fill('2026-12-07'); pg.locator('.modal select').first.select_option(label='Lluvia'); tic(pg); caja(pg, 't-pausar', md); HECHAS.append('t-pausar'); pg.keyboard.press('Escape'); tic(pg, 2)
    ir(pg, '/secretarias'); pg.locator('select').filter(has_text='EN PROCESO').nth(4).select_option(label='◐ EN PROCESO'); tic(pg, 3); caja(pg, 't-proceso', pg.locator('.modal').last); HECHAS.append('t-proceso')
    ir(pg, '/secretarias'); TI('Seguimiento: crear', 3).click(); tic(pg, 3); pg.screenshot(path='t1.png')
    if pg.locator('.modal').count(): caja(pg, 't-seguimiento', pg.locator('.modal').last); HECHAS.append('t-seguimiento')
    ir(pg, '/secretarias'); TI('Mover de fecha', 2).click(); tic(pg, 3); pg.screenshot(path='t2.png')
    if pg.locator('.modal').count(): caja(pg, 't-mover', pg.locator('.modal').last); HECHAS.append('t-mover')
    ir(pg, '/secretarias'); TI('Reasignar', 2).click(); tic(pg, 3); pg.screenshot(path='t3.png')
    if pg.locator('.modal').count(): caja(pg, 't-reasignar', pg.locator('.modal').last); HECHAS.append('t-reasignar')
    ir(pg, '/secretarias'); TI('Eliminar', 2).click(); tic(pg, 3)
    if pg.locator('.modal').count(): caja(pg, 't-eliminar', pg.locator('.modal').last); HECHAS.append('t-eliminar')
    # vistas
    ir(pg, '/secretarias'); B('LUCÍA').click(); tic(pg, 2); B('MI DÍA').click(); tic(pg, 3); pg.screenshot(path='t4.png'); C(recorta, 't-midia', desde=pg.locator('text=EL DÍA DE').first, alto=505)
    B('SEMANA').click(); tic(pg, 3); pg.screenshot(path='t5.png'); C(recorta, 't-semana', arriba=298, alto=318)
    B('SIN FECHA').click(); tic(pg, 3); C(recorta, 't-sinfecha', arriba=298, alto=165)
    B('SIN ACUSE').click(); tic(pg, 3); C(recorta, 't-sinacuse', arriba=298, alto=165)
    B('⚙').click(); tic(pg, 3); C(recorta, 't-rutina', arriba=299, alto=172)
    ir(pg, '/secretarias'); B('LUCÍA').click(); tic(pg, 2); B('AUSENCIA').click(); tic(pg, 3); caja(pg, 't-ausencia', pg.locator('.modal').last); HECHAS.append('t-ausencia')
    # lo de gerencia
    cx, pg = contexto(nav, 'carlos', w=1180, h=2400, claro=True, ahora=A)
    ir(pg, '/secretarias'); B('REVISAR').click(); tic(pg, 3); C(recorta, 't-revisar', arriba=326, alto=372)
    B('RECURSOS').click(); tic(pg, 3); caja(pg, 't-recursos', pg.locator('.modal').last); HECHAS.append('t-recursos')
    ir(pg, '/secretarias'); B('LUCÍA').click(); tic(pg, 3); pg.screenshot(path='t9.png'); print([x.inner_text() for x in pg.locator('main button:visible').all()][:60])
    marca(pg, [(B('RUTINA'), 1, 'c', False), (B('BOT: SÍ'), 2, 'c', False), (B('GERENCIA: NO'), 3, 'c', False), (B('AUSENCIA'), 4, 'c', False)]); C(recorta, 't-persona', arriba=230, alto=130)
    ir(pg, '/secretarias'); pg.locator('main').get_by_placeholder('NOMBRE COMPLETO').first.fill('') if pg.locator('main').get_by_placeholder('NOMBRE COMPLETO').count() else None
    print(pg.err); mosaico(HECHAS, 'mos.png', cols=4, ancho=480); nav.close()
