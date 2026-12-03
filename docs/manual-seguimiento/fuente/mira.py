import json, sys, subprocess, glob, os
from PIL import Image
L=json.load(open('linea.json',encoding='utf-8'))['pasos']
ts=[]
for i,p in enumerate(L):
    ts += [round(p['t']+p['dur']*.55,2), round(p['t']+p['dur']-.12,2)]
for f in glob.glob('p-*.png'): os.remove(f)
subprocess.run([sys.executable,'grabar.py','prueba',*map(str,ts)],check=True)
P=[Image.open(f).resize((270,480)) for f in sorted(glob.glob('p-*.png'))]
for k in range(0,len(P),16):
    s=Image.new('RGB',(8*276,2*486),'#888')
    for j,im in enumerate(P[k:k+16]): s.paste(im,((j%8)*276,(j//8)*486))
    s.save('tira-%d.png'%(k//16+1))
print(len(P))
