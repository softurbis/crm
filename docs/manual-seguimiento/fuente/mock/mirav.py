import sys, subprocess, imageio_ffmpeg, re, os
from PIL import Image
FF=imageio_ffmpeg.get_ffmpeg_exe(); v=sys.argv[1]; paso=float(sys.argv[2]); cols=int(sys.argv[3]); an=int(sys.argv[4]); ini=float(sys.argv[5]) if len(sys.argv)>5 else 1; fin=float(sys.argv[6]) if len(sys.argv)>6 else 1e9
r=subprocess.run([FF,'-i',v,'-af','volumedetect','-vn','-f','null','-'],capture_output=True,text=True,errors='replace').stderr
d=re.search(r'Duration: (\d+):(\d+):([\d.]+)',r); dur=int(d[1])*3600+int(d[2])*60+float(d[3])
for l in r.splitlines():
    if re.search(r'Duration|Video:|mean_volume|max_volume',l): print(l.strip()[:120])
ts=[]; t=ini
while t<min(dur,fin): ts.append(t); t+=paso
ims=[]
for t in ts:
    subprocess.run([FF,'-y','-v','error','-ss',str(t),'-i',v,'-frames:v','1','mv.png'],check=True); i=Image.open('mv.png').convert('RGB'); ims.append(i.resize((an,int(i.height*an/i.width)),Image.LANCZOS))
h=ims[0].height; s=Image.new('RGB',(cols*(an+4),((len(ims)+cols-1)//cols)*(h+4)),'#777')
for k,i in enumerate(ims): s.paste(i,((k%cols)*(an+4),(k//cols)*(h+4)))
s.save('mv.png'); print(len(ims),'cuadros')
