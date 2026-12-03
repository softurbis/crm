import os, sys, glob, subprocess
from playwright.sync_api import sync_playwright
import pypdfium2 as pdfium
AQUI = os.path.dirname(os.path.abspath(__file__))
OUT = r'C:\Claude\Projects\Sistema CRM\crm\docs\manual-seguimiento'; os.makedirs(OUT, exist_ok=True)
subprocess.run(['node', 'html.js'], cwd=AQUI, check=True)
pdf = os.path.join(OUT, 'PILOTO-Tu-dia-por-Telegram.pdf')
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome'); pg = nav.new_page()
    pg.goto('file:///' + os.path.join(AQUI, 'capitulo.html').replace('\\', '/')); pg.wait_for_timeout(400)
    pg.pdf(path=pdf, prefer_css_page_size=True, print_background=True, display_header_footer=True, header_template='<span></span>',
           footer_template='<div style="width:100%;font-family:Segoe UI;font-size:8px;color:#7d8b72;padding:0 17mm;display:flex;justify-content:space-between"><span>Urbis Group · Tu día por Telegram · Edición Administración</span><span class="pageNumber"></span></div>')
    nav.close()
for f in glob.glob(os.path.join(AQUI, 'pag-*.png')): os.remove(f)
d = pdfium.PdfDocument(pdf)
for i in range(len(d)): d[i].render(scale=1.15).to_pil().save(os.path.join(AQUI, f'pag-{i+1:02d}.png'))
print(len(d), 'páginas', os.path.getsize(pdf) // 1024, 'KB')
from PIL import Image
P = [Image.open(x) for x in sorted(glob.glob(os.path.join(AQUI, 'pag-*.png')))]
w, h = P[0].size; w2, h2 = int(w * .62), int(h * .62); cols = 4; filas = (len(P) + cols - 1) // cols
for k in range(0, len(P), 8):
    s = Image.new('RGB', (cols * (w2 + 10), 2 * (h2 + 10)), '#999')
    for j, im in enumerate(P[k:k + 8]): s.paste(im.resize((w2, h2)), ((j % cols) * (w2 + 10), (j // cols) * (h2 + 10)))
    s.save(os.path.join(AQUI, f'mosaico-{k//8+1}.png'))
