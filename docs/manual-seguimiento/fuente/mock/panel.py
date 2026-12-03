# Abre el panel simulado con un usuario inventado y la fecha fija (2 dic 2026). Bloquea todo lo que no sea localhost.
import base64, json, os, subprocess, sys, time, urllib.request
AQUI = os.path.dirname(os.path.abspath(__file__)); URL = 'http://localhost:8790'
UID = {n: 'aaaa0000-0000-4000-8000-%012d' % (i + 1) for i, n in enumerate(('carlos', 'lucia', 'ana', 'miguel', 'jorge'))}
VALLE = 'dddd0000-0000-4000-8000-000000000001'; LOMAS = 'dddd0000-0000-4000-8000-000000000002'
AHORA = '2026-12-02T08:05:00-05:00'
_srv = None
def servidor():
    global _srv
    try: urllib.request.urlopen(URL + '/__raros', timeout=1); return
    except Exception: pass
    _srv = subprocess.Popen(['node', 'server.js'], cwd=AQUI, stdout=open(os.path.join(AQUI, 'server.log'), 'w'), stderr=subprocess.STDOUT)
    for _ in range(40):
        try: urllib.request.urlopen(URL + '/__raros', timeout=1); return
        except Exception: time.sleep(.15)
    raise SystemExit('el servidor simulado no arrancó')
def reinicia(ahora=AHORA):
    urllib.request.urlopen(urllib.request.Request(URL + '/__reinicia', data=json.dumps({'ahora': ahora}).encode(), method='POST'))
def jwt(uid):
    b = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b'=').decode()
    return b({'alg': 'none'}) + '.' + b({'sub': uid, 'role': 'authenticated', 'exp': 4102444800}) + '.x'
def contexto(nav, quien='carlos', w=1280, h=800, dsf=2, movil=False, proyecto=VALLE, ahora=AHORA, claro=False, **kw):
    uid = UID[quien]; ses = {'access_token': jwt(uid), 'refresh_token': 'r', 'token_type': 'bearer', 'expires_in': 999999999, 'expires_at': 4102444800, 'user': {'id': uid, 'email': quien + '@ejemplo.pe', 'aud': 'authenticated', 'role': 'authenticated'}}
    cx = nav.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dsf, is_mobile=movil, has_touch=movil, locale='es-PE', timezone_id='America/Lima', service_workers='block', color_scheme='dark', **kw)
    cx.add_init_script("try{localStorage.setItem('sb-localhost-auth-token',%s);localStorage.setItem('urbis.pid',%s);localStorage.setItem('pin_ofrecido',new Date().toISOString().slice(0,10));%s}catch(e){}" % (json.dumps(json.dumps(ses)), json.dumps(proyecto), "localStorage.setItem('urbis.pref.tema','claro')" if claro else ''))
    cx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(URL) or r.request.url.startswith('data:') or r.request.url.startswith('blob:') else r.abort())
    pg = cx.new_page(); pg.clock.install(time=ahora); pg.err = []
    pg.on('pageerror', lambda e: pg.err.append(str(e)[:300]))
    return cx, pg
def ir(pg, ruta, espera=1200):
    pg.goto(URL + ruta); pg.wait_for_load_state('networkidle'); pg.clock.run_for(espera); pg.wait_for_timeout(250)
