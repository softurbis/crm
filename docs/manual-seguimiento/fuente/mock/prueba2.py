import json, urllib.request
from playwright.sync_api import sync_playwright
from panel import *
servidor(); reinicia()
db=lambda t: json.loads(urllib.request.urlopen(URL+'/__db?t='+t).read())
lot=lambda mz,lt: next(l for l in db('lots') if l['mz']==mz and l['lt']==str(lt) and l['project_id']==VALLE)
ok=lambda c,t: print(('BIEN ' if c else 'MAL  ')+t)
def tic(pg,n=1,ms=600):
    for _ in range(n): pg.clock.run_for(ms); pg.wait_for_timeout(120)
def separar(pg):
    pg.locator('input[type=file]').first.set_input_files('voucher.png'); tic(pg,9,1600)
    pg.get_by_role('button',name='ACEPTAR TODO LO LEÍDO').click(); tic(pg,2)
    pg.locator('input[type=checkbox]').first.check()
    for s in pg.locator('select:visible').all():
        op=[o.inner_text() for o in s.locator('option').all()]
        if any('MIGUEL' in o for o in op): s.select_option(label=next(o for o in op if 'MIGUEL' in o))
        if s.input_value()=='' and any('YAPE VALLE' in o for o in op): s.select_option(label=next(o for o in op if 'YAPE VALLE' in o))
        if s.input_value()=='' and 'YAPE' in op: s.select_option(label='YAPE')
    tic(pg); pg.get_by_role('button',name='Registrar separación').click(); tic(pg,8,700)
with sync_playwright() as p:
    nav=p.chromium.launch(channel='chrome'); cx,pg=contexto(nav,'lucia',dsf=1,h=1000)
    ir(pg,'/lotes/'+lot('C',7)['id']); pg.get_by_role('button',name='Separar (usa la reserva)').click(); tic(pg); separar(pg)
    r=db('reservas')[0]; s=[x for x in db('separations') if x['lot_id']==lot('C',7)['id']]
    ok(len(s)==1 and r['estado']=='separada' and lot('C',7)['status']=='separado','reserva verbal → separación: '+str((len(s),r['estado'],lot('C',7)['status'])))
    if not s: print(pg.locator('.modal').last.inner_text()[-300:]); pg.screenshot(path='a3.png')
    ir(pg,'/lotes/'+lot('D',8)['id']); pg.get_by_role('button',name='Separar').first.click(); tic(pg)
    pg.locator('input:visible').nth(1).fill('999887766'); tic(pg,3); pg.locator('input:visible').nth(2).fill('CLIENTE DE LA COOPERATIVA'); tic(pg,2); separar(pg)
    s=[x for x in db('separations') if x['lot_id']==lot('D',8)['id']]; ok(len(s)==1 and lot('D',8)['status']=='separado','lote apartado en bloque → se puede separar')
    if not s: print(pg.locator('.modal').last.inner_text()[-300:]); pg.screenshot(path='a4.png')
    cx,pg=contexto(nav,'carlos',dsf=1,h=1000)
    ir(pg,'/comisiones'); pg.locator('select').filter(has_text='PAGADAS').first.select_option(label='PAGADAS'); tic(pg,2); n=pg.locator('tbody').first.locator('tr').count(); ok(n>=3,'filtro PAGADAS muestra %d'%n)
    ir(pg,'/secretarias'); antes=len(db('secretary_tasks')); pg.get_by_title('Eliminar').first.click(); tic(pg); t=pg.locator('body').inner_text(); ok('SE BORRA CON SU HISTORIAL' in t.upper() and len(db('secretary_tasks'))==antes,'✕ pregunta antes de borrar')
    pg.keyboard.press('Escape'); tic(pg); ir(pg,'/secretarias'); pg.get_by_role('button',name='›').first.click(); tic(pg,2); pg.get_by_role('button',name='MI DÍA').click(); tic(pg,3); ok('ARCHIVAR LAS BOLETAS' in pg.locator('main').inner_text() or 'TERRENO' in pg.locator('main').inner_text(),'MI DÍA muestra hoy aunque se mire otro mes')
    print(pg.err[-3:]); nav.close()
