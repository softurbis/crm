# Graba el video cuadro por cuadro. Uso: grabar.py prueba t1 t2 ... | grabar.py parte i n | grabar.py montar
import json, os, sys, subprocess, glob
AQUI = os.path.dirname(os.path.abspath(__file__)); FPS = 25
L = json.load(open(os.path.join(AQUI, 'linea.json'), encoding='utf-8')); N = int(L['total'] * FPS)
CUA = os.path.join(AQUI, 'cuadros'); os.makedirs(CUA, exist_ok=True)

def pagina(p):
    nav = p.chromium.launch(channel='chrome', args=['--force-color-profile=srgb'])
    pg = nav.new_page(viewport={'width': 540, 'height': 960}, device_scale_factor=2)
    err = []; pg.on('pageerror', lambda e: err.append(str(e)))
    pg.set_content('<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body></body></html>')
    pg.add_script_tag(content=open(os.path.join(AQUI, 'chat.js'), encoding='utf-8').read() + '\n' + open(os.path.join(AQUI, 'escena.js'), encoding='utf-8').read())
    pg.evaluate('l=>armar(l)', L); pg.wait_for_timeout(200)
    if err: raise SystemExit('ERROR ' + err[0])
    return nav, pg

if sys.argv[1] != 'montar':
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        nav, pg = pagina(p)
        if sys.argv[1] == 'prueba':
            for x in sys.argv[2:]:
                pg.evaluate('t=>seek(t)', float(x)); pg.screenshot(path=os.path.join(AQUI, f'p-{float(x):06.2f}.png'))
        else:
            i, n = int(sys.argv[2]), int(sys.argv[3])
            for k in range(N * i // n, N * (i + 1) // n):
                pg.evaluate('t=>seek(t)', k / FPS); pg.screenshot(path=os.path.join(CUA, f'{k:05d}.jpg'), type='jpeg', quality=93)
        nav.close()
else:
    import imageio_ffmpeg
    FF = imageio_ffmpeg.get_ffmpeg_exe(); out = r'C:\Claude\Projects\Sistema CRM\crm\docs\manual-seguimiento\videos\Video-2-Tu-dia-por-Telegram.mp4'
    n = len(glob.glob(os.path.join(CUA, '*.jpg'))); assert n == N, (n, N)
    subprocess.run([FF, '-y', '-v', 'error', '-framerate', str(FPS), '-i', os.path.join(CUA, '%05d.jpg'), '-i', os.path.join(AQUI, 'voz.wav'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p',
                    '-vf', 'scale=in_range=full:out_range=tv', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', out], check=True)
    import shutil; shutil.copy(os.path.join(AQUI, 'sub.srt'), out.replace('.mp4', '.srt'))
    print(os.path.getsize(out) // 1024, 'KB')
