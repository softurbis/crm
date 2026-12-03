from cap import *
servidor(); A = '2026-12-02T09:10:00-05:00'; reinicia(A)
from PIL import Image
ims=[]
def shot(pg, n): pg.screenshot(path='e.png'); ims.append((n, Image.open('e.png').convert('RGB').resize((640, int(640*pg.viewport_size['height']/pg.viewport_size['width'])))))
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, 'lucia', w=1180, h=1300, claro=True, ahora=A, dsf=2 and 1)
    B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
    ir(pg, '/lotes'); shot(pg, 'mapa')
    ir(pg, '/lotes/' + lote('B', 4)['id']); shot(pg, 'ficha disp'); print(pg.locator('main').inner_text()[:700])
    B('Reservar').click(); tic(pg, 2); shot(pg, 'reservar')
    ir(pg, '/lotes/' + lote('C', 7)['id']); shot(pg, 'ficha reservada')
    ir(pg, '/lotes/' + lote('B', 4)['id']); B('Separar').click(); tic(pg, 2); shot(pg, 'separar')
    pg.locator('input[type=file]').first.set_input_files('voucher.png'); tic(pg, 9, 1600); shot(pg, 'separar leido')
    ir(pg, '/lotes/' + lote('A', 4)['id']); shot(pg, 'ficha separada'); print(pg.locator('main').inner_text()[:500])
    ir(pg, '/ventas'); shot(pg, 'ventas')
    ir(pg, '/lotes/' + lote('C', 1)['id']); shot(pg, 'ficha vendida'); print(pg.locator('main').inner_text()[:1800])
    ir(pg, '/comisiones'); shot(pg, 'comisiones')
    ir(pg, '/instituciones'); shot(pg, 'instituciones')
    ir(pg, '/hoy'); shot(pg, 'hoy')
    print(pg.err); nav.close()
from PIL import ImageDraw
W=4; H=max(i.height for _,i in ims); s=Image.new('RGB',(W*646,((len(ims)+W-1)//W)*(H+6)),'#777'); d=ImageDraw.Draw(s)
for k,(n,i) in enumerate(ims): s.paste(i,((k%W)*646,(k//W)*(H+6))); d.text(((k%W)*646+5,(k//W)*(H+6)+2),n,fill='#d00')
s.save('ex.png')
