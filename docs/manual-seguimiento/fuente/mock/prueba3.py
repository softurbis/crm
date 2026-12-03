import json, urllib.request
from playwright.sync_api import sync_playwright
from panel import *
servidor(); reinicia()
db=lambda t: json.loads(urllib.request.urlopen(URL+'/__db?t='+t).read())
ok=lambda c,t: print(('BIEN ' if c else 'MAL  ')+t)
def tic(pg,n=1,ms=600):
    for _ in range(n): pg.clock.run_for(ms); pg.wait_for_timeout(120)
with sync_playwright() as p:
    nav=p.chromium.launch(channel='chrome'); cx,pg=contexto(nav,'carlos',dsf=1,w=1300,h=1400)
    ir(pg,'/secretarias'); n0=len(db('tarea_notas'))
    pg.get_by_title('Mover de fecha').first.click(); tic(pg,2); pg.locator('input[type=date]:visible').first.fill('2026-12-09'); tic(pg); pg.get_by_role('button',name='MOVER').last.click(); tic(pg,4)
    ns=db('tarea_notas'); ok(any('Movida' in (x.get('texto') or '') for x in ns),'mover queda en el historial: '+str([x['texto'] for x in ns if 'Movida' in (x.get('texto') or '')]))
    ir(pg,'/secretarias'); pg.get_by_title('Reasignar').first.click(); tic(pg,2); pg.get_by_role('button',name='ANA',exact=True).last.click(); tic(pg,4)
    ns=db('tarea_notas'); ok(any('Pasó de' in (x.get('texto') or '') for x in ns),'reasignar queda: '+str([x['texto'] for x in ns if 'Pasó de' in (x.get('texto') or '')]))
    ir(pg,'/secretarias'); pg.get_by_title('Editar (este').first.click(); tic(pg,2); i=pg.locator('input[type=time]:visible').first; i.fill('17:15'); tic(pg); pg.get_by_role('button',name='GUARDAR').last.click(); tic(pg,4)
    ns=db('tarea_notas'); ok(any('Editada' in (x.get('texto') or '') for x in ns),'editar queda: '+str([x['texto'] for x in ns if 'Editada' in (x.get('texto') or '')]))
    print(pg.err)
    cx,pg=contexto(nav,'miguel',dsf=1,w=400,h=900,movil=True); ir(pg,'/vendedor'); t=pg.locator('main').inner_text(); import re
    ok(not re.search(r'DISPONIBLES DE \d|\d+ LOTES DISPONIBLES',t,re.I),'el asesor no ve totales'); 
    cx,pg=contexto(nav,'lucia',dsf=1,w=1200,h=900); ir(pg,'/vendedor'); t=pg.locator('main').inner_text(); ok(bool(re.search(r'\d+ LOTES DISPONIBLES',t,re.I)),'el equipo sí los ve'); print(pg.err); nav.close()
