import subprocess, imageio_ffmpeg, zipfile, os, re
from PIL import Image
import pypdfium2 as P
O=r'C:\Claude\Projects\Sistema CRM\crm\docs\manual-seguimiento'
FF=imageio_ffmpeg.get_ffmpeg_exe(); v=O+r'\PILOTO-Video-2-Tu-dia-por-Telegram.mp4'
r=subprocess.run([FF,'-i',v,'-af','volumedetect','-vn','-f','null','-'],capture_output=True,text=True,errors='replace').stderr
for l in r.splitlines():
    if re.search(r'Duration|Stream #0|mean_volume|max_volume',l): print(l.strip()[:150])
ts=[10.9,32.5,37.2,46.9,62.5,81.5,88.0,96,112,131]
ims=[]
for t in ts:
    f='m-%05.1f.png'%t; subprocess.run([FF,'-y','-v','error','-ss',str(t),'-i',v,'-frames:v','1',f],check=True); ims.append(Image.open(f))
s=Image.new('RGB',(5*546,2*966),'#888')
for k,i in enumerate(ims): s.paste(i.resize((540,960)),((k%5)*546,(k//5)*966))
s.save('rev-video.png')
# Word: sin entradas de carpeta en el ZIP
d=O+r'\PILOTO-Tu-dia-por-Telegram.docx'; z=zipfile.ZipFile(d); n=[x for x in z.infolist() if not x.filename.endswith('/')]; tmp=d+'.tmp'
with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED) as w:
    for x in n: w.writestr(x.filename,z.read(x.filename))
z.close(); os.replace(tmp,d); print('docx entradas',len(n))
# la hoja para fijar, como imagen
pdf=P.PdfDocument(O+r'\PILOTO-Tu-dia-por-Telegram.pdf'); im=pdf[len(pdf)-1].render(scale=2.6).to_pil(); w,h=im.size
im.crop((int(w*.081),int(h*.064),int(w*.919),int(h*.913))).save(O+r'\PILOTO-Hoja-para-fijar.png'); 
print(os.listdir(O))
