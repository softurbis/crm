from cap import *
servidor(); A = '2026-12-02T09:10:00-05:00'; reinicia(A)
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'lucia', w=1400, h=1600, claro=True, ahora=A)
    B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
    M = lambda: pg.locator('.modal').last
    def caj(n): caja(pg, n, M()); HECHAS.append(n)
    ir(pg, '/prospectos')
    marca(pg, [(B('NUEVO PROSPECTO'), 1, 'c', False), (pg.locator('text=POR REPARTIR').first, 2, 'r', False), (B('POR FILTRAR'), 3, 'c', False), (B('TOCA HOY'), 4, 'c', False), (pg.locator('thead input[type=checkbox]').first, 5, 'c', False, True), (pg.get_by_role('button', name='EXCEL').first, 6, 'c', False)])
    recorta(pg, 'p-lista', alto=700); HECHAS.append('p-lista'); limpia(pg)
    B('NUEVO PROSPECTO').click(); tic(pg, 3)
    pg.locator('.modal input:visible').nth(0).fill('Gladys Murrieta'); pg.locator('.modal input:visible').nth(1).fill('999005099'); pg.locator('.modal select').nth(0).select_option(label='VALLE VERDE'); pg.locator('.modal select').nth(1).select_option(label='Letrero'); tic(pg, 3)
    caj('p-nuevo'); pg.keyboard.press('Escape'); tic(pg, 2)
    ir(pg, '/prospectos'); pg.locator('text=MARISOL CHUJANDAMA').first.click(); tic(pg, 4)
    S = lambda t: M().get_by_role('button', name=t).first
    marca(pg, [(M().locator('input').first, 1, 'c', False), (M().locator('a,button').filter(has_text='Llamar').first, 2, 'c', False), (S('COTIZARLE'), 3, 'c', False), (S('PERDIDO'), 4, 'r', False), (S('CALIENTE'), 5, 'r', False), (M().locator('input[type=date]').first, 6, 'c', False), (S('1 SEMANA'), 7, 'r', False), (M().locator('select').filter(has_text='MIGUEL FLORES').first, 8, 'r', False), (S('LLAMADA'), 9, 'c', False)])
    caj('p-ficha'); limpia(pg)
    S('LLAMADA').click(); tic(pg, 3); y = M().get_by_role('button', name='LLAMADA').first.bounding_box()['y']; bx = M().bounding_box(); clip(pg, 'p-llamada', bx['x'], y - 34, bx['width'], 260)
    ir(pg, '/prospectos'); B('POR FILTRAR').click(); tic(pg, 2); pg.locator('text=TERESA AMASIFUÉN').first.click(); tic(pg, 4); bx = M().bounding_box(); clip(pg, 'p-filtro', bx['x'], bx['y'], bx['width'], 250)
    # 5to intento sin respuesta
    ir(pg, '/prospectos'); pg.locator('text=ALDO MACEDO').first.click(); tic(pg, 4); S('LLAMADA').click(); tic(pg, 2)
    S('No respondió').click(); tic(pg, 2); pg.screenshot(path='t1.png'); g = M().get_by_role('button', name='Guardar').first
    g.click(); tic(pg, 5); bx = M().bounding_box(); c = cont(pg.locator('text=¿Cómo lo cerramos?').first, 640, 300); clip(pg, 'p-cierre', bx['x'], c['y'] - 12, bx['width'], c['height'] + 24)
    # reparto en bloque
    ir(pg, '/prospectos')
    for k in (1, 2, 3): pg.locator('tbody input[type=checkbox]').nth(k - 1).check()
    tic(pg, 2); pg.screenshot(path='t3.png'); pg.locator('select').filter(has_text='ASIGNAR').first.select_option(index=1) if pg.locator('select').filter(has_text='ASIGNAR').count() else print('sin select asignar', [s.inner_text()[:60] for s in pg.locator('select:visible').all()])
    tic(pg); recorta(pg, 'p-reparto', arriba=350, alto=330); HECHAS.append('p-reparto')
    ir(pg, '/visitas'); marca(pg, [(B('PROGRAMAR VISITA'), 1, 'c', False), (pg.locator('text=PENDIENTES DE CERRAR').first, 2, 'r', False), (B('CERRAR CON RESULTADO'), 3, 'r', False)]); recorta(pg, 'v-general', alto=520); HECHAS.append('v-general'); limpia(pg)
    B('PROGRAMAR VISITA').click(); tic(pg, 3); c = pg.locator('text=NUEVA VISITA').first; y = c.bounding_box()['y']; y2 = B('Cancelar').bounding_box()['y']; franja(pg, 'v-nueva', y - 24, y2 + 62)
    ir(pg, '/visitas'); B('CERRAR CON RESULTADO').click(); tic(pg, 3); c = cont(pg.locator('text=SOLO GUARDAR FEEDBACK').first, 600, 300); clip(pg, 'v-cerrar', c['x'], c['y'], c['width'], c['height'])
    cx, pg = contexto(nav, 'lucia', w=1240, h=1000, claro=True, ahora=A, proyecto=LOMAS); ir(pg, '/lista-espera'); recorta(pg, 'l-espera', alto=490); HECHAS.append('l-espera')
    print(pg.err); mosaico(HECHAS, 'mos.png', cols=4, ancho=480); nav.close()
