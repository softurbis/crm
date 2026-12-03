import sys, pypdfium2 as P
from PIL import Image
f, pags = sys.argv[1], [int(x) for x in sys.argv[2:]]
d = P.PdfDocument('C:/Claude/Projects/Sistema CRM/crm/docs/manual-seguimiento/' + f + '.pdf')
ims = [d[k-1].render(scale=1.3).to_pil().convert('RGB') for k in pags]; W, H = ims[0].size
s = Image.new('RGB', (len(ims) * (W + 8), H), '#999')
for k, i in enumerate(ims): s.paste(i, (k * (W + 8), 0))
s.save('zoom.png')
