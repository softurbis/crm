import json, os, io
T=r'C:\Users\Usuario\AppData\Local\Temp\claude\548b13eac565d0ac\05655379-566f-4af5-882a-b66c76238528\tasks'
O=r'C:\Claude\Projects\Sistema CRM\crm\docs\manual-seguimiento\fuente'
def textos(o):
    if isinstance(o,str):
        if len(o)>6000 and ('ROTO' in o.upper() or 'CONFUSO' in o.upper()) and 'import ' not in o[:200]: yield o
    elif isinstance(o,dict):
        for v in o.values(): yield from textos(v)
    elif isinstance(o,list):
        for v in o: yield from textos(v)
for a,n in (('a5efc9667e69a689f','tareas'),('ac9a70162ccff8c2b','lote-venta'),('a9ee1cb813443eced','prospectos-asesor'),('a82bf3bb4e8546d02','reportes-precios-bot')):
    best=''
    for l in io.open(os.path.join(T,a+'.output'),encoding='utf-8',errors='replace'):
        try: j=json.loads(l)
        except Exception: continue
        for t in textos(j):
            if 'Necesito una FICHA' in t[:300] or t.lstrip().startswith(('1	','{')): continue
            if len(t)>len(best): best=t
    io.open(os.path.join(O,'ficha-'+n+'.md'),'w',encoding='utf-8').write(best); print(n,len(best))
