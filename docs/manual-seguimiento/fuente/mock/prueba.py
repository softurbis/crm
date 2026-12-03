import sys, os, json, urllib.request
from playwright.sync_api import sync_playwright
from panel import *
servidor(); reinicia()
rutas = sys.argv[2:]; quien = sys.argv[1]
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome'); cx, pg = contexto(nav, quien, dsf=1)
    for r in rutas:
        ir(pg, r); n = 'v-' + quien + r.replace('/', '_').replace('?', '_') + '.png'; pg.screenshot(path=n)
        print(r, '→', pg.url.replace(URL, ''), '| errores:', pg.err[-2:], '|', (pg.locator('main').inner_text()[:70] if pg.locator('main').count() else 'SIN MAIN').replace('\n', ' / '))
    nav.close()
print(json.loads(urllib.request.urlopen(URL + '/__raros').read()))
