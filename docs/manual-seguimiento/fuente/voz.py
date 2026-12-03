# Voz frase por frase (es-PE-AlexNeural) → voz.wav + linea.json con los tiempos absolutos
import asyncio, json, os, subprocess, wave, array, sys
import edge_tts, imageio_ffmpeg
from guion import PASOS
AQUI = os.path.dirname(os.path.abspath(__file__)); V = os.path.join(AQUI, 'voz'); os.makedirs(V, exist_ok=True)
FF = imageio_ffmpeg.get_ffmpeg_exe(); SR = 24000
async def una(i, texto):
    p = os.path.join(V, f'{i:02d}.mp3'); m = os.path.join(V, f'{i:02d}.txt')
    if os.path.exists(p) and os.path.getsize(p) > 2000 and os.path.exists(m) and open(m, encoding='utf-8').read() == texto: return
    for k in range(5):
        try:
            await edge_tts.Communicate(texto, 'es-PE-AlexNeural', rate='+3%').save(p)
            open(m, 'w', encoding='utf-8').write(texto); return
        except Exception as e:
            print('reintento', i, type(e).__name__); await asyncio.sleep(1.5 + k)
    raise SystemExit('sin audio ' + str(i))
async def todas():
    for i, p in enumerate(PASOS): await una(i, p['voz'])
asyncio.run(todas())
def pcm(i):
    r = subprocess.run([FF, '-v', 'error', '-i', os.path.join(V, f'{i:02d}.mp3'), '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    a = array.array('h'); a.frombytes(r)
    # recorta el silencio de los extremos
    u = 260; ini = next((k for k, x in enumerate(a) if abs(x) > u), 0); fin = next((k for k in range(len(a) - 1, -1, -1) if abs(a[k]) > u), len(a) - 1)
    return a[max(0, ini - int(.05 * SR)):min(len(a), fin + int(.12 * SR))]
t = .25; pasos, audio = [], []
for i, p in enumerate(PASOS):
    a = pcm(i); d = len(a) / SR
    ult = max([0] + [e[0] + (e[2][1] + .5 if e[1] == 'escribe' else .9) for e in p['ev']])
    dur = max(d + p['pausa'], ult)
    pasos.append(dict(t=round(t, 3), dur=round(dur, 3), voz=round(d, 3), sub=p['sub'], cap=p.get('cap'), hora=p.get('hora'), ev=[[round(t + e[0], 3), e[1], e[2]] for e in p['ev']]))
    audio.append((t, a)); t += dur
total = round(t + .3, 3)
buf = array.array('h', bytes(2 * int(total * SR)))
for t0, a in audio:
    k = int(t0 * SR); buf[k:k + len(a)] = a
with wave.open(os.path.join(AQUI, 'voz.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(buf.tobytes())
json.dump(dict(total=total, pasos=pasos), open(os.path.join(AQUI, 'linea.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
def ts(x): h, r = divmod(x, 3600); m, s = divmod(r, 60); return f'{int(h):02d}:{int(m):02d}:{int(s):02d},{int((s % 1) * 1000):03d}'
srt = ''.join(f"{i + 1}\n{ts(p['t'])} --> {ts(p['t'] + p['voz'] + .25)}\n{p['sub']}\n\n" for i, p in enumerate(pasos))
open(os.path.join(AQUI, 'sub.srt'), 'w', encoding='utf-8').write(srt)
print('total', total, 's ·', len(pasos), 'pasos')
