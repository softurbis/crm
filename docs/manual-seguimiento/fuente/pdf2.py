# python pdf2.py gerencia administracion asesores → PDF con índice numerado, hoja en PNG y mosaicos para revisar
import os, sys, glob, json, re, subprocess
from playwright.sync_api import sync_playwright
import pypdfium2 as pdfium
from PIL import Image
AQUI = os.path.dirname(os.path.abspath(__file__)); OUT = r'C:\Claude\Projects\Sistema CRM\crm\docs\manual-seguimiento'
J = os.path.join(AQUI, 'jpg2'); os.makedirs(J, exist_ok=True)
for p in glob.glob(os.path.join(AQUI, 'img2', '*.png')):
    q = os.path.join(J, os.path.basename(p)[:-4] + '.jpg')
    if os.path.exists(q) and os.path.getmtime(q) >= os.path.getmtime(p): continue
    i = Image.open(p).convert('RGB')
    if i.width > 1900: i = i.resize((1900, int(i.height * 1900 / i.width)), Image.LANCZOS)
    i.save(q, quality=86, optimize=True)
def info(c):
    js = "const e=require('./ediciones.js').edicion('" + c + "');console.log(JSON.stringify({t:e.caps.map(x=>x.t),a:e.archivo,e:e.edicion,h:e.hoja.titulo}))"
    return json.loads(subprocess.run(['node', '-e', js], cwd=AQUI, capture_output=True, text=True, encoding='utf-8').stdout)
norm = lambda s: re.sub(r'\s+', ' ', s).strip()
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome')
    for c in sys.argv[1:] or ['gerencia', 'administracion', 'asesores']:
        I = info(c); pdf = os.path.join(OUT, I['a'] + '.pdf'); args = []
        for vuelta in (1, 2):
            subprocess.run(['node', 'html2.js', c] + args, cwd=AQUI, check=True, stdout=subprocess.DEVNULL)
            pg = nav.new_page(); pg.goto('file:///' + os.path.join(AQUI, c + '.html').replace('\\', '/')); pg.wait_for_timeout(700)
            pg.pdf(path=pdf, prefer_css_page_size=True, print_background=True, display_header_footer=True, header_template='<span></span>',
                   footer_template='<div style="width:100%;font-family:Segoe UI;font-size:8px;color:#7d8b72;padding:0 17mm;display:flex;justify-content:space-between"><span>Urbis Group · Manual del seguimiento · ' + I['e'] + '</span><span class="pageNumber"></span></div>'); pg.close()
            d = pdfium.PdfDocument(pdf); tx = [norm(d[k].get_textpage().get_text_range()) for k in range(len(d))]; pags = {}; k0 = 2
            for n, t in enumerate(I['t']):
                for k in range(k0, len(tx)):
                    if re.match(r'^\W*%02d\b' % (n + 1), tx[k]) and norm(t)[:16] in tx[k][:140]: pags[n] = k + 1; k0 = k; break
                else: print('   sin página:', t, '|', [x[:30] for x in tx[k0:k0 + 3]])
            pags['hoja'] = len(tx)
            json.dump(pags, open(os.path.join(AQUI, c + '.pag.json'), 'w')); args = [c + '.pag.json']
        for f in glob.glob(os.path.join(AQUI, f'pg-{c}-*.png')): os.remove(f)
        P = [d[k].render(scale=1.0).to_pil().convert('RGB') for k in range(len(d))]
        w, h = P[0].size; w2, h2 = int(w * .66), int(h * .66)
        for a in range(0, len(P), 10):
            s = Image.new('RGB', (5 * (w2 + 8), 2 * (h2 + 8)), '#999')
            for j, im in enumerate(P[a:a + 10]): s.paste(im.resize((w2, h2), Image.LANCZOS), ((j % 5) * (w2 + 8), (j // 5) * (h2 + 8)))
            s.save(os.path.join(AQUI, f'pg-{c}-{a // 10 + 1}.png'))
        if 'hoja' in pags: d[pags['hoja'] - 1].render(scale=2.6).to_pil().convert('RGB').save(os.path.join(AQUI, f'hoja-{c}.png'))
        print(c, len(P), 'páginas', os.path.getsize(pdf) // 1024, 'KB', pags)
    nav.close()
