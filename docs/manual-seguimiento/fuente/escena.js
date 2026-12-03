// La escena del video: window.armar(linea) y window.seek(t). Todo depende solo de t.
Object.assign(T, { num: '📱 +51 999 000 111', foto2: '2 listo', listo: 'LISTO' })
const QUIEN = { num: 'yo', yaLlame: 'yo', r11: 'yo', foto2: 'yo', listo: 'yo', extraR: 'yo' }
const BOTONES = { propuesta: B.prop, asigna: B.asigna }
const HORA = { hola: '7:10 a. m.', num: '7:10 a. m.', vinculado: '7:10 a. m.', saludo: '7:30 a. m.', aviso: '9:00 a. m.', yaLlame: '9:41 a. m.', cerrada: '9:41 a. m.', propuesta: '9:41 a. m.', pase: '11:00 a. m.', r11: '11:06 a. m.', ia11: '11:06 a. m.', asigna: '12:10 p. m.', foto2: '2:20 p. m.', foto: '2:20 p. m.', fotoOk: '2:20 p. m.', tarde: '4:30 p. m.', listo: '4:34 p. m.', aldia: '4:34 p. m.', extra: '5:30 p. m.', extraR: '5:33 p. m.', extraOk: '5:33 p. m.' }
const $ = s => document.querySelector(s)
const ease = x => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3)
const CSS_V = `
*{box-sizing:border-box}html,body{margin:0}body{width:540px;height:960px;overflow:hidden;font-family:'Segoe UI','Segoe UI Emoji',sans-serif;background:radial-gradient(420px 520px at 50% 30%,#42593a,#1c2817)}
#cab{position:absolute;left:0;right:0;top:20px;text-align:center;color:#fff}
#cab .hora{display:inline-block;background:#ffe2ad;color:#3b2a08;font-weight:700;font-size:25px;border-radius:30px;padding:3px 22px 5px;line-height:1.2}
#cab .cap{font-size:21px;font-weight:600;margin-top:7px;color:#f4f7f0}
#tel{position:absolute;left:40px;top:118px;width:460px;height:678px;border-radius:34px;background:#0e140c;padding:9px;box-shadow:0 14px 40px rgba(0,0,0,.45)}
#pan{position:relative;width:100%;height:100%;border-radius:26px;overflow:hidden;background:#dfe8d6;display:flex;flex-direction:column}
#pan .chat{display:contents}
#pan .cab{flex:none;padding:12px 16px}#pan .cab b{font-size:18px}#pan .cab small{font-size:13.5px}
#ven{position:relative;flex:1;overflow:hidden}#ven .msgs{position:absolute;left:0;right:0;top:0;padding:12px 12px 14px;gap:9px}
#ven .bub{font-size:17px;padding:9px 13px 8px;border-radius:15px}#ven .h{font-size:12.5px}#ven .btn{font-size:16px;padding:11px 6px;border-radius:11px}#ven .foto{width:270px}
#ven .msg{max-width:90%}#ven .msg.yo{max-width:84%}
#tecla{flex:none;background:#f0f3ec;border-top:1px solid #cdd8c2;padding:10px 12px;display:none}#tecla span{display:block;text-align:center;background:#fff;border:1px solid #cdd8c2;border-radius:11px;padding:12px;font-size:18px;font-weight:600;color:#2c3d25}
#tecla.ini span{background:#3f6b33;color:#fff;border-color:#3f6b33}
#caja{flex:none;background:#f6f8f3;border-top:1px solid #d5decb;display:flex;align-items:flex-end;gap:10px;padding:9px 12px}
#caja .clip{font-size:21px;line-height:40px}#caja .in{flex:1;background:#fff;border:1px solid #d5decb;border-radius:20px;min-height:40px;padding:8px 15px;font-size:17px;line-height:1.35;color:#1c2418}#caja .in.v{color:#9aa68f}
#caja .env{width:42px;height:42px;border-radius:50%;background:#3f6b33;color:#fff;display:flex;align-items:center;justify-content:center;font-size:19px;flex:none}
#prev{flex:none;background:#f6f8f3;padding:9px 12px 0;display:none}#prev div{width:120px;border-radius:10px;overflow:hidden;border:2px solid #8fb57a}#prev svg{display:block;width:100%}
#sub{position:absolute;left:24px;right:24px;top:806px;height:134px;display:flex;align-items:center;justify-content:center;text-align:center;color:#fff;font-size:25px;line-height:1.28;font-weight:600;text-shadow:0 2px 6px rgba(0,0,0,.5)}
#dedo{position:absolute;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:rgba(255,255,255,.34);border:3px solid rgba(40,60,30,.55);opacity:0}
#onda{position:absolute;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;border:4px solid #f2a93b;opacity:0}
.esc{position:absolute;inset:0;opacity:0;color:#f4f7f0}
#portada,#fin{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 46px 150px;background:radial-gradient(420px 520px at 50% 36%,#42593a,#1c2817)}
#portada svg,#fin svg{width:190px}#portada h1{font-size:56px;line-height:1.08;margin:26px 0 12px}#portada p{font-size:25px;color:#cfdcc0;margin:0}#fin h1{font-size:42px;line-height:1.15;margin:26px 0 14px}#fin p{font-size:29px;color:#ffe2ad;font-weight:700;margin:0}
.pan2{position:absolute;inset:0;background:#eef3e8;color:#1c2418;padding:24px 20px;opacity:0}
.pan2 h2{font-size:24px;margin:0 0 14px;color:#22301d;line-height:1.25}
.rs{background:#fff;border-radius:16px;padding:16px 17px;font-size:17px;line-height:1.5;box-shadow:0 2px 6px rgba(0,0,0,.1)}.rs b{color:#22301d}.rs .l{padding:7px 0;border-top:1px solid #e6ecdf}
.cj{border-radius:16px;padding:16px 18px;margin:12px 0;font-size:18px;line-height:1.4}.cj small{display:block;font-size:14px;font-weight:700;letter-spacing:.6px;margin-bottom:4px}
.tip{display:flex;gap:16px;align-items:center;background:#fff;border-radius:17px;padding:20px 18px;margin:0 0 14px;box-shadow:0 2px 6px rgba(0,0,0,.1);opacity:0}.tip i{font-style:normal;flex:none;width:48px;height:48px;border-radius:50%;background:#3f6b33;color:#fff;font-weight:700;font-size:25px;display:flex;align-items:center;justify-content:center}.tip b{display:block;font-size:20px;line-height:1.25}.tip span{font-size:17px;color:#4c5844}
`
const L = LOGO.replace('0 0 100 100', '0 0 100 70')
document.head.insertAdjacentHTML('beforeend', `<style>${CSS_CHAT}${CSS_V}</style>`)
document.body.innerHTML = `<div id="cab"><div class="hora"></div><div class="cap"></div></div>
<div id="tel"><div id="pan"><div class="chat"><div class="cab"><div class="av">${LOGO}</div><div><b>Asistente Urbis</b><small>@UrbisAgenteBot · bot</small></div></div><div id="ven"><div class="msgs" id="ms"></div></div></div>
<div id="tecla"><span></span></div><div id="prev"><div>${FOTO}</div></div><div id="caja"><span class="clip">📎</span><div class="in v">Mensaje</div><div class="env">➤</div></div>
<div class="pan2" id="resumen"><h2>Grupo URBIS · Gerencia</h2><div class="rs"><b>📋 RESUMEN DEL DÍA</b><br><b>LUCÍA</b> — 3/4 cumplidas · 1 pausada(s) · 1 extra(s) 💪<div class="l">✅ LLAMAR A LA SRA. ROSA POR SU SEPARACIÓN</div><div class="l">⏸ ENVIAR LOS CONTRATOS A LA NOTARÍA (la notaría no atiende → 03/12)</div><div class="l">✅ COLOCAR 6 LETREROS EN LA CARRETERA</div><div class="l">✅ VISITA AL TERRENO CON EL TOPÓGRAFO</div><div class="l">✅ [EXTRA] LLEVÉ LOS RECIBOS AL BANCO</div></div></div>
<div class="pan2" id="arrastre"><h2>Una tarea que no respondiste</h2><div class="cj" style="background:#fbe6df"><small style="color:#8a3a1f">HOY · 6:00 P. M.</small>😶 ARCHIVAR LAS BOLETAS<br><b>Sin respuesta</b></div><div style="text-align:center;font-size:34px;color:#8C9B7A;line-height:1">↓</div><div class="cj" id="ar2" style="background:#fdf0d8"><small style="color:#8a5a10">MAÑANA · EN TU LISTA</small>ARCHIVAR LAS BOLETAS <b>↪×1</b></div><div class="cj" id="ar3" style="background:#22301d;color:#fff"><small style="color:#ffd9a0">CON ↪×3</small>🔥 Sale resaltada a gerencia</div></div>
<div class="pan2" id="tips" style="padding-top:130px"><div class="tip"><i>1</i><div><b>Responde con los números</b><span>«1 y 3» no se presta a dudas</span></div></div><div class="tip"><i>2</i><div><b>Para anotar algo nuevo: «anota…»</b><span>anota recoger los planos el lunes</span></div></div><div class="tip"><i>3</i><div><b>«ok», «ya» y «gracias»</b><span>no cierran ninguna tarea</span></div></div></div>
</div></div><div id="sub"></div><div id="dedo"></div><div id="onda"></div>
<div class="esc" id="portada">${L}<h1>Tu día por Telegram</h1><p>con el asistente de Urbis</p></div><div class="esc" id="fin">${L}<h1>Todos sabemos cómo vamos</h1><p>@UrbisAgenteBot</p></div>`
// en la portada y el final el subtítulo va encima
$('#sub').style.zIndex = 5; $('#dedo').style.zIndex = $('#onda').style.zIndex = 4

let LN, MS = [], CORTES = [], TECLAS = [], TAPS = [], ESCR = [], ADJ = [], ESCE = [], LIMPIA = [], TIPS = []
function visible(t, m) { return t >= m.t && !LIMPIA.some(x => x > m.t && t >= x) }
function pintar(t) {   // qué mensajes y qué versión (sin animación)
  for (const m of MS) {
    const v = visible(t, m); m.el.style.display = v ? '' : 'none'
    const ver = m.edit && t >= m.edit.t ? 1 : 0
    if (m.ver !== ver) { m.ver = ver; m.el.outerHTML = ''; m.el = crear(ver ? m.edit.k : m.k, m.k, ver); m.ant ? m.ant.el.after(m.el) : $('#ms').prepend(m.el); m.el.style.display = v ? '' : 'none' }
  }
  const tc = TECLAS.filter(x => x.t <= t).at(-1), te = $('#tecla')
  te.style.display = tc && tc.x ? 'block' : 'none'; if (tc && tc.x) { te.firstChild.textContent = tc.x; te.className = tc.x === 'INICIAR' ? 'ini' : '' }
  $('#caja').style.display = tc && tc.x === 'INICIAR' ? 'none' : 'flex'
  $('#prev').style.display = ADJ.some(a => t >= a.t && t < a.fin) ? 'block' : 'none'
  const es = ESCR.find(e => t >= e.t0 && t < e.t1), cj = $('#caja .in')
  if (es) { const n = Math.floor(Math.min(1, (t - es.t0) / (es.d * .88)) * es.txt.length); cj.className = 'in'; cj.textContent = es.txt.slice(0, n) + (Math.floor(t * 2.4) % 2 ? '' : '|') } else { cj.className = 'in v'; cj.textContent = 'Mensaje' }
}
function crear(k, k0, ver) {
  const m = { de: QUIEN[k0] || 'bot', t: T[k], h: HORA[k0] || '', bot: ver ? null : BOTONES[k], foto: k === 'foto2' }
  const d = document.createElement('div'); d.innerHTML = burbuja(m, 0); const el = d.firstElementChild; el.dataset.k = k0; return el
}
function rect(sel) { const r = $(sel)?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null }
window.armar = linea => {
  LN = linea
  for (const p of linea.pasos) for (const [t, q, x] of p.ev) {
    if (q === 'msg') MS.push({ t, k: x })
    if (q === 'edita') MS.find(m => m.k === x[0]).edit = { t, k: x[1] }
    if (q === 'teclado') TECLAS.push({ t, x })
    if (q === 'tap') TAPS.push({ t, sel: x === '.tecla span' ? '#tecla span' : x })
    if (q === 'escribe') { ESCR.push({ t0: t, t1: t + x[1], d: x[1], txt: T[x[0]] }); MS.push({ t: t + x[1], k: x[0] }); TAPS.push({ t: t + x[1] - .02, sel: '#caja .env' }) }
    if (q === 'adjunta') ADJ.push({ t, fin: 1e9 })
    if (q === 'escena') ESCE.push({ t, x }); if (q === 'limpia') LIMPIA.push(t); if (q === 'tip') TIPS.push({ t, n: x })
  }
  MS.sort((a, b) => a.t - b.t)
  for (const a of ADJ) a.fin = MS.find(m => m.k === 'foto2').t
  MS.forEach((m, i) => { m.ant = MS[i - 1]; m.ver = 0; m.el = crear(m.k, m.k, 0); $('#ms').append(m.el) })
  // dónde queda el desplazamiento después de cada cambio
  const ts = [...new Set([0, ...MS.map(m => m.t), ...MS.filter(m => m.edit).map(m => m.edit.t), ...TECLAS.map(x => x.t), ...LIMPIA, ...ADJ.flatMap(a => [a.t, a.fin]), ...ESCR.flatMap(e => [e.t0 + e.d * .4, e.t0 + e.d * .55, e.t0 + e.d * .95]), ...ESCR.map(e => e.t1)])].sort((a, b) => a - b)
  for (const t of ts) { pintar(t + .001); $('#ms').style.transform = ''; CORTES.push({ t, s: Math.max(0, $('#ms').scrollHeight - $('#ven').clientHeight) }) }
  seek(0)
}
window.seek = t => {
  pintar(t)
  const k = CORTES.findLastIndex(c => c.t <= t), c = CORTES[k], ant = CORTES[k - 1]
  const s = ant ? ant.s + (c.s - ant.s) * ease((t - c.t) / .4) : c.s
  $('#ms').style.transform = `translateY(${-s}px)`
  for (const m of MS) if (m.el.style.display !== 'none') { const x = ease((t - m.t) / .28); m.el.style.opacity = x; m.el.style.transform = `translateY(${(1 - x) * 16}px) scale(${.96 + .04 * x})` }
  const p = LN.pasos.findLast(q => q.t <= t) || LN.pasos[0], i = LN.pasos.indexOf(p)
  const cap = LN.pasos.slice(0, i + 1).findLast(q => q.cap !== null && q.cap !== undefined), hor = LN.pasos.slice(0, i + 1).findLast(q => q.hora)
  $('#cab .cap').textContent = cap?.cap || ''; $('#cab .hora').textContent = hor?.hora || ''
  const cam = hor ? ease((t - hor.t) / .35) : 1; $('#cab .hora').style.transform = `scale(${1 + .12 * Math.sin(Math.PI * Math.min(1, cam))})`
  const su = $('#sub'); su.textContent = t >= p.t - .02 && t < p.t + p.voz + .35 ? p.sub : ''
  const e = ESCE.filter(x => x.t <= t).at(-1) || { x: 'portada', t: 0 }, prev = ESCE.filter(x => x.t < e.t).at(-1)
  for (const id of ['portada', 'fin', 'resumen', 'arrastre', 'tips']) { const a = ease((t - e.t) / .4); $('#' + id).style.opacity = e.x === id ? (e.t === 0 ? 1 : a) : prev?.x === id ? 1 - a : 0 }
  $('#cab').style.opacity = e.x === 'fin' ? 1 - ease((t - e.t) / .3) : 1
  $('#ar2').style.opacity = ease((t - e.t - 1.7) / .4); $('#ar3').style.opacity = ease((t - e.t - 4.6) / .4)
  const tp = document.querySelectorAll('.tip'); tp.forEach((el, j) => { const q = TIPS.find(x => x.n === j + 1); const a = q ? ease((t - q.t) / .4) : 0; el.style.opacity = a; el.style.transform = `translateX(${(1 - a) * 40}px)` })
  // el dedo: llega, toca y se va
  const tap = TAPS.find(x => t >= x.t - .55 && t <= x.t + .5), de = $('#dedo'), on = $('#onda')
  document.querySelectorAll('.btn.on').forEach(b => b.classList.remove('on'))
  if (tap && rect(tap.sel)) {
    const r = tap.p && t > tap.t + .1 ? tap.p : (tap.p = rect(tap.sel)), a = ease((t - (tap.t - .55)) / .5)
    de.style.left = r.x + (1 - a) * 70 + 'px'; de.style.top = r.y + (1 - a) * 150 + 'px'
    const apr = Math.abs(t - tap.t) < .12 ? .84 : 1; de.style.transform = `scale(${apr})`; de.style.opacity = t < tap.t ? Math.min(1, a * 1.6) : Math.max(0, 1 - (t - tap.t - .15) / .3)
    const w = (t - tap.t) / .42; on.style.left = r.x + 'px'; on.style.top = r.y + 'px'; on.style.opacity = w > 0 && w < 1 ? 1 - w : 0; on.style.transform = `scale(${.6 + Math.max(0, w) * 1.1})`
    if (t >= tap.t - .05 && tap.sel.includes('.btn')) $(tap.sel)?.classList.add('on')
  } else { de.style.opacity = 0; on.style.opacity = 0 }
}
