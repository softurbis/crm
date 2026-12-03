import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
import panel; from panel import *
servidor()
try: urllib.request.urlopen(URL+'/__salir',timeout=1)
except Exception: pass
reinicia()
db=lambda t: json.loads(urllib.request.urlopen(URL+'/__db?t='+t).read())
lot=lambda mz,lt: next(l for l in db('lots') if l['mz']==mz and l['lt']==str(lt) and l['project_id']==VALLE)
ok=lambda c,t: print(('BIEN ' if c else 'MAL  ')+t)
def separa(pg, nombre=None):
    m=pg.locator('.modal, .modal-bg').last
    if nombre:
        pg.get_by_label('Celular').first.fill('999004455') if pg.get_by_label('Celular').count() else None
    return m
with sync_playwright() as p:
    nav=p.chromium.launch(channel='chrome'); cx,pg=contexto(nav,'lucia',dsf=1,h=1000)
    ir(pg,'/lotes/'+lot('C',7)['id']); pg.get_by_role('button',name='Separar (usa la reserva)').click(); pg.clock.run_for(800); pg.wait_for_timeout(300)
    pg.screenshot(path='a1.png'); vals=[i.input_value() for i in pg.locator('input:visible').all()]
    ok('TERESA AMASIFUÉN' in vals and '999003344' in vals,'precarga nombre y celular de la reserva '+str(vals[:4]))
    ok(lot('C',7)['status']=='reservado','abrir la ventana no suelta la reserva')
    pg.locator('input[type=file]').first.set_input_files('voucher.png')
    for _ in range(10): pg.clock.run_for(1600); pg.wait_for_timeout(150)
    pg.screenshot(path='a2.png',full_page=False)
    print(pg.err[-3:]); print([ (e.get_attribute('aria-label') or '')[:30] for e in pg.locator('select:visible').all()][:6])
    txt=pg.locator('.modal').last.inner_text() if pg.locator('.modal').count() else ''
    print(txt[:900])
    nav.close()
