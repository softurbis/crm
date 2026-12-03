from cap import *
servidor(); A = '2026-12-02T09:10:00-05:00'; reinicia(A)
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'miguel', w=400, h=590, movil=True, claro=True, ahora=A)
    ir(pg, '/metas-asesores'); print(pg.locator('main').inner_text()[:700]); pg.screenshot(path='e1.png')
    cx, pg = contexto(nav, 'carlos', w=1340, h=636, claro=True, ahora=A, dsf=1); ir(pg, '/precios'); pg.get_by_role('button', name='SUBIDA').first.click(); tic(pg, 3); pg.screenshot(path='e2.png')
    print(pg.evaluate("[...document.querySelectorAll('.modal,.modal-back,.modal-bg,[class*=modal]')].map(x=>[x.className,x.scrollHeight,x.clientHeight,getComputedStyle(x).overflowY,x.getBoundingClientRect().y])"))
    nav.close()
