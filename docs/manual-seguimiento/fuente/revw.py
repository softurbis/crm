import docx,zipfile,glob,os
for f in glob.glob('C:/Claude/Projects/Sistema CRM/crm/docs/manual-seguimiento/Manual-*.docx'):
    d=docx.Document(f); z=zipfile.ZipFile(f)
    print(os.path.basename(f), len(d.paragraphs),'parrafos', len(d.inline_shapes),'imagenes sueltas; carpetas en zip:',sum(x.filename.endswith('/') for x in z.infolist()), [p.text for p in d.paragraphs if p.style.name.lower().startswith('toc')][:2])
from PIL import Image
for n in ('gerencia','administracion','asesores'):
    i=Image.open(f'hoja-{n}.png'); w,h=i.size; i.crop((int(w*.081),int(h*.058),int(w*.919),int(h*.922))).save(f'C:/Claude/Projects/Sistema CRM/crm/docs/manual-seguimiento/hojas/hoja-{n}.png')
