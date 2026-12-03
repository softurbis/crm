from playwright.sync_api import sync_playwright
from panel import *
from PIL import Image
servidor(); reinicia()
with sync_playwright() as p:
    nav=p.chromium.launch(channel='chrome')
    cx,pg=contexto(nav,'carlos',dsf=1,w=1100,h=1000,claro=True)
    ims=[]
    for r in ['/secretarias','/prospectos','/visitas','/precios']:
        ir(pg,r); pg.screenshot(path='t.png'); ims.append(Image.open('t.png').copy()); print(r, pg.err[-1:], pg.evaluate("JSON.stringify(document.querySelector('main').getBoundingClientRect())"))
    s=Image.new('RGB',(2*1110,2*1010),'#777')
    for k,i in enumerate(ims): s.paste(i,((k%2)*1110,(k//2)*1010))
    s.save('t.png'); nav.close()
