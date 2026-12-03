// El chat simulado (manual y video): mismos textos que manda el bot. Persona y datos inventados.
const LOGO = `<svg viewBox="0 0 100 100"><polygon points="50,4 63,17 50,30 37,17" fill="#b9c9a4"/><polygon points="33,14 47,26 47,64 33,52" fill="#b9c9a4"/><polygon points="67,14 53,26 53,64 67,52" fill="#f1f5ea"/><polygon points="8,50 30,50 44,64 22,64" fill="#b9c9a4"/><polygon points="92,50 70,50 56,64 78,64" fill="#f1f5ea"/></svg>`
const LOGO_C = `<svg viewBox="0 0 100 70"><polygon points="50,4 63,17 50,30 37,17" fill="#8C9B7A"/><polygon points="33,14 47,26 47,64 33,52" fill="#8C9B7A"/><polygon points="67,14 53,26 53,64 67,52" fill="#3B4A32"/><polygon points="8,50 30,50 44,64 22,64" fill="#8C9B7A"/><polygon points="92,50 70,50 56,64 78,64" fill="#3B4A32"/></svg>`
// ilustración de la foto de evidencia (no es una foto real)
const FOTO = `<svg viewBox="0 0 300 190" preserveAspectRatio="xMidYMid slice"><rect width="300" height="190" fill="#bfe0f2"/><circle cx="246" cy="38" r="17" fill="#ffe08a"/><path d="M0 112 Q70 82 150 106 T300 96 V190 H0Z" fill="#7fae62"/><path d="M0 132 Q90 112 160 128 T300 122 V190 H0Z" fill="#5f9148"/><path d="M128 190 L154 118 H168 L222 190Z" fill="#8a7a66"/><path d="M160 190 L161 124 H163 L176 190Z" fill="#e8dfc9"/><rect x="62" y="72" width="5" height="86" fill="#6b5335"/><rect x="112" y="72" width="5" height="86" fill="#6b5335"/><rect x="46" y="44" width="88" height="52" rx="4" fill="#2f4327" stroke="#f1f5ea" stroke-width="3"/><g transform="translate(76,48) scale(.28)"><polygon points="50,4 63,17 50,30 37,17" fill="#b9c9a4"/><polygon points="33,14 47,26 47,64 33,52" fill="#b9c9a4"/><polygon points="67,14 53,26 53,64 67,52" fill="#f1f5ea"/><polygon points="8,50 30,50 44,64 22,64" fill="#b9c9a4"/><polygon points="92,50 70,50 56,64 78,64" fill="#f1f5ea"/></g><text x="90" y="83" font-family="Segoe UI" font-size="9" font-weight="700" fill="#f1f5ea" text-anchor="middle">LOTES EN VENTA</text></svg>`

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const fmt = s => esc(s).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em class="it">$2</em>').replace(/\n/g, '<br>')

const T = {
  hola: '👋 Hola, soy el asistente interno de *URBIS GROUP*.\n\nPara reconocerte, toca el botón *📱 Compartir mi número* que aparece abajo.',
  vinculado: '✅ ¡Listo, Lucía! Quedaste vinculado con el +51999000111.\n\nDesde ahora te llegan por aquí tus avisos y los códigos para firmar. Escribe *hola* para ver lo que puedes consultar.',
  saludo: '¡Buenos días Lucía! ☀️ Tu día:\n\n• 09:30 — LLAMAR A LA SRA. ROSA POR SU SEPARACIÓN\n• ENVIAR LOS CONTRATOS A LA NOTARÍA\n• COLOCAR 6 LETREROS EN LA CARRETERA\n• 15:00 — VISITA AL TERRENO CON EL TOPÓGRAFO\n\n¡Que tengas un gran día! 💪',
  aviso: '⏰ Lucía, en 30 min: *LLAMAR A LA SRA. ROSA POR SU SEPARACIÓN* (09:30). Cuando esté, respóndeme *LISTO*. 🙌',
  yaLlame: 'Ya la llamé, quedó en venir el viernes a separar',
  cerrada: 'Listo, Lucía: «LLAMAR A LA SRA. ROSA POR SU SEPARACIÓN» cerrada ✅.',
  propuesta: '📝 *Entendí esta tarea nueva:*\n• RECIBIR A LA SRA. ROSA PARA SEPARAR EL LOTE — 04/12\n\n¿La anoto?',
  propuestaOk: '📝 *Entendí esta tarea nueva:*\n✅ RECIBIR A LA SRA. ROSA PARA SEPARAR EL LOTE — 04/12\n\nListo 👍',
  pase: 'Hola Lucía 👋 ¿cómo va todo? Pasando lista de tus actividades de la mañana:\n\n*1.* ENVIAR LOS CONTRATOS A LA NOTARÍA\n*2.* COLOCAR 6 LETREROS EN LA CARRETERA\n\nRespóndeme *LISTO* si ya completaste todo, o los *números* de lo que ya está (ej: 1 y 3). 🙌',
  r11: 'La 1 en pausa, la notaría no atiende hasta el jueves. La 2 va 4 de 6',
  ia11: 'Anotado: la 1 queda pausada hasta el jueves 03/12 porque la notaría no atiende, y la 2 va en proceso con 4 de 6 letreros colocados.',
  asigna: '📌 *Carlos te asignó una tarea*\n\nPREPARAR LOS RECIBOS DE DICIEMBRE\n🗓 04/12/2026\n\n¿La recibiste? Toca para cuándo la entregas:',
  asignaOk: '✅ *Recibida:* PREPARAR LOS RECIBOS DE DICIEMBRE\n🗓 La entregas el 04/12/2026. Te la recuerdo en el pase de lista.',
  foto: '📷 Foto guardada como evidencia de la 2 (COLOCAR 6 LETREROS EN LA CARRETERA).',
  fotoOk: '✅ ¡Anotado, Lucía! marqué: COLOCAR 6 LETREROS EN LA CARRETERA. ¡Gracias! 🙌',
  tarde: 'Hola Lucía 👋 ¿cómo va todo? Pasando lista de tus actividades de la tarde:\n\n*1.* VISITA AL TERRENO CON EL TOPÓGRAFO\n\nRespóndeme *LISTO* si ya completaste todo, o los *números* de lo que ya está (ej: 1 y 3). 🙌',
  aldia: '✅ ¡Anotado, Lucía! todo tu checklist quedó al día. ¡Gracias! 🙌',
  extra: 'Lucía, antes de cerrar el día 📝 ¿hiciste hoy algo EXTRA fuera de tus actividades programadas? Si sí, cuéntame brevemente qué fue; si no, respóndeme *NO*. 🙌',
  extraR: 'Llevé los recibos al banco',
  extraOk: '💪 ¡Anotado como EXTRA del día, Lucía! Eso suma a tu productividad. ¡Gracias! 🙌',
  anota: 'anota recoger los planos el lunes a las 10',
  anotaP: '📝 *Entendí esta tarea nueva:*\n• RECOGER LOS PLANOS — 07/12 10:00\n\n¿La anoto?',
}
const B = {
  prop: [['✅ Anotar', '✖ No']],
  asigna: [['✅ Recibido · la entrego el 04/12'], ['📅 05/12', '📅 06/12', '📅 11/12']],
}

// m = { de: 'bot'|'yo'|'hora', t, h, bot: [[...]], foto }
function burbuja(m, i) {
  if (m.de === 'hora') return `<div class="dia" data-i="${i}"><span>${esc(m.t)}</span></div>`
  const btn = (m.bot || []).map(f => `<div class="fila">${f.map(b => `<span class="btn" data-b="${esc(b)}">${esc(b)}</span>`).join('')}</div>`).join('')
  return `<div class="msg ${m.de}" data-i="${i}"><div class="bub">${m.foto ? `<div class="foto">${FOTO}</div>` : ''}<span class="txt">${fmt(m.t)}</span><i class="h">${m.h || ''}${m.de === 'yo' ? ' <em>✓✓</em>' : ''}</i></div>${btn}</div>`
}
const CSS_CHAT = `
.chat{font-family:'Segoe UI','Segoe UI Emoji',sans-serif;background:#dfe8d6;color:#1c2418}
.chat .cab{display:flex;align-items:center;gap:10px;background:#2c3d25;color:#fff;padding:10px 14px}
.chat .cab .av{width:36px;height:36px;border-radius:50%;background:#1d2a18;display:flex;align-items:center;justify-content:center;flex:none}
.chat .cab .av svg{width:27px;margin-top:8px}
.chat .cab b{display:block;font-size:15px;font-weight:600;line-height:1.2}
.chat .cab small{font-size:11.5px;color:#c3d1b4}
.chat .msgs{padding:10px 10px 12px;display:flex;flex-direction:column;gap:7px}
.chat .msg{display:flex;flex-direction:column;max-width:88%}
.chat .msg.bot{align-self:flex-start}.chat .msg.yo{align-self:flex-end;max-width:80%}
.chat .bub{border-radius:13px;padding:7px 11px 6px;font-size:14px;line-height:1.36;box-shadow:0 1px 1.5px rgba(0,0,0,.13);position:relative;overflow-wrap:anywhere}
.chat .bot .bub{background:#fff;border-bottom-left-radius:4px}
.chat .yo .bub{background:#d3efb9;border-bottom-right-radius:4px}
.chat .h{float:right;font-style:normal;font-size:10.5px;color:#7d8b72;margin:6px 0 -2px 10px}
.chat .it{font-style:italic;color:#4c5844}.chat .h em{font-style:normal;color:#5b9a43;letter-spacing:-2px}
.chat .foto{margin:-3px -7px 6px;border-radius:9px;overflow:hidden;width:222px}
.chat .foto svg{display:block;width:100%}
.chat .fila{display:flex;gap:4px;margin-top:4px}
.chat .btn{flex:1;text-align:center;background:rgba(58,82,46,.86);color:#fff;border-radius:9px;font-size:13px;font-weight:500;padding:8px 6px;white-space:nowrap}
.chat .btn.on{background:#1f5d2a;box-shadow:0 0 0 2px #b9e2a0}
.chat .dia{align-self:center;margin:2px 0}
.chat .dia span{background:rgba(58,82,46,.55);color:#fff;font-size:11.5px;font-weight:600;border-radius:10px;padding:2px 10px}
.chat .tecla{background:#f0f3ec;border-top:1px solid #cdd8c2;padding:8px 10px}
.chat .tecla span{display:block;text-align:center;background:#fff;border:1px solid #cdd8c2;border-radius:9px;padding:9px;font-size:14px;font-weight:600;color:#2c3d25}
`
function chatHTML(msgs, extra = '') {
  return `<div class="chat"><div class="cab"><div class="av">${LOGO}</div><div><b>Asistente Urbis</b><small>@UrbisAgenteBot · bot</small></div></div><div class="msgs">${msgs.map(burbuja).join('')}</div>${extra}</div>`
}
// ---- las pantallas del manual ----
const PANTALLAS = {
  vincular: { msgs: [{ de: 'bot', t: T.hola, h: '7:10' }, { de: 'yo', t: '📱 +51 999 000 111', h: '7:10' }, { de: 'bot', t: T.vinculado, h: '7:10' }], extra: '<div class="tecla"><span>📱 Compartir mi número</span></div>' },
  saludo: { msgs: [{ de: 'bot', t: T.saludo, h: '7:30' }] },
  aviso: { msgs: [{ de: 'bot', t: T.aviso, h: '9:00' }, { de: 'yo', t: T.yaLlame, h: '9:41' }, { de: 'bot', t: T.cerrada, h: '9:41' }, { de: 'bot', t: T.propuesta, h: '9:41', bot: B.prop }] },
  pase: { msgs: [{ de: 'bot', t: T.pase, h: '11:00' }, { de: 'yo', t: T.r11, h: '11:06' }, { de: 'bot', t: T.ia11, h: '11:06' }] },
  asigna: { msgs: [{ de: 'bot', t: T.asigna, h: '12:10', bot: B.asigna }] },
  foto: { msgs: [{ de: 'yo', t: '2 listo', h: '14:20', foto: true }, { de: 'bot', t: T.foto, h: '14:20' }, { de: 'bot', t: T.fotoOk, h: '14:20' }] },
  tarde: { msgs: [{ de: 'bot', t: T.tarde, h: '16:30' }, { de: 'yo', t: 'LISTO', h: '16:34' }, { de: 'bot', t: T.aldia, h: '16:34' }] },
  extra: { msgs: [{ de: 'bot', t: T.extra, h: '17:30' }, { de: 'yo', t: T.extraR, h: '17:33' }, { de: 'bot', t: T.extraOk, h: '17:33' }] },
  anota: { msgs: [{ de: 'yo', t: T.anota, h: '12:20' }, { de: 'bot', t: T.anotaP, h: '12:20', bot: B.prop }] },
}
if (typeof module !== 'undefined') module.exports = { PANTALLAS, T, B, LOGO, LOGO_C, FOTO, CSS_CHAT, chatHTML, burbuja, fmt, esc }
