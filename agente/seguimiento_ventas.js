// ============================================================================
// SEGUIMIENTO A LOS LEADS DE CAMPAÑA (28 dic 2026): plantillas y reglas
// ----------------------------------------------------------------------------
// Pasadas 24 h desde el último mensaje de la persona, Meta solo deja escribirle
// con una plantilla aprobada. Los textos libres de las campañas nunca llegaban.
// Aquí viven los tres mensajes y las reglas de cuándo salen; el envío está en
// index.js (seguirCampanas) y la creación en Meta en cobranza_meta.js
// (crear_plantillas_seguimiento). Meta las cobra como MARKETING.
//
// Reglas (manual de ventas, sección 9): un mensaje por toque, de día, domingos no,
// y quien dice "no, gracias" no vuelve a recibir nada.
// ============================================================================
const DIA = 86400000, HORA = 3600000
// el nombre de WhatsApp suele ser un apodo: ninguna plantilla saluda por nombre
const NO = 'No, gracias'

const PLANTILLAS_SEGUIMIENTO = [
  {
    nombre: 'urbis_praderas_seguimiento_1', dia: 1, media: '64de19da-56d9-4bc6-9b8a-dca278d5edc4',
    cuerpo: 'Hola, le escribimos de *Las Praderas de Cashibo* (Urbis Group). Usted nos preguntó por los lotes.\n\nAsí se ve el proyecto desde el aire: está a 2 minutos de la laguna Cashibococha y a 25 minutos del centro de Pucallpa.\n\n¿Qué le gustaría ver primero?',
    botones: ['Ver precios', 'Quiero visitarlo', NO], variables: [], ejemplo: [],
  },
  {
    nombre: 'urbis_praderas_seguimiento_2', dia: 3, media: null,
    cuerpo: 'Hola, le dejo una cuenta concreta de *Las Praderas de Cashibo* para que la revise con calma.\n\nUn lote de {{1}} está en {{2}}. Se empieza con una inicial de {{3}} y el saldo se paga en {{4}}, sin intereses y sin bancos.\n\n¿Le muestro qué lotes hay con esa cuota?',
    botones: ['Sí, muéstreme', 'Quiero visitarlo', NO], variables: ['area', 'precio', 'inicial', 'cuotas'], ejemplo: ['300 m²', 'S/20,100', 'S/500', '48 cuotas de S/409'],
  },
  {
    nombre: 'urbis_praderas_seguimiento_3', dia: 6, media: 'b07e2652-863d-4a3c-9552-a52c33f7406f',
    cuerpo: 'Hola, le comparto cómo se llega a *Las Praderas de Cashibo*. Hay dos rutas de acceso.\n\nLo mejor es que lo vea usted en persona: lo esperamos en nuestra oficina y de ahí salimos juntos al proyecto.\n\n¿Qué día le queda bien?',
    botones: ['Quiero visitarlo', 'Más adelante', NO], variables: [], ejemplo: [],
  },
]
const plantilla = n => PLANTILLAS_SEGUIMIENTO.find(p => p.nombre === n) || null

const poner = (t, params) => params.reduce((a, v, i) => a.split('{{' + (i + 1) + '}}').join(String(v)), t)
const comoTexto = (p, params) => poner(p.cuerpo, params)

function paraMeta(p, idioma = 'es', handle = null) {
  if (p.media && !handle) throw new Error(p.nombre + ': falta subir la foto de ejemplo')
  return {
    name: p.nombre, language: idioma, category: 'MARKETING',
    components: [
      ...(p.media ? [{ type: 'HEADER', format: 'IMAGE', example: { header_handle: [handle] } }] : []),
      { type: 'BODY', text: p.cuerpo, ...(p.ejemplo.length ? { example: { body_text: [p.ejemplo] } } : {}) },
      { type: 'BUTTONS', buttons: p.botones.map(text => ({ type: 'QUICK_REPLY', text })) },
    ],
  }
}

const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
// Solo un "no" claro. "No, gracias, prefiero otro lote" o "no me interesa ese, ¿tiene más grande?" siguen
// en conversación: por eso se exige que el mensaje entero sea la negativa.
function esRechazo(texto) {
  if (/\?/.test(String(texto || ''))) return false
  const t = norm(texto)
  return /^(hola )?(no|no no|ya no|no muchas gracias|no gracias|gracias( pero)? no( me interesa)?|(ya )?no (estoy|toy) interesad[oa]|(ya )?no me interesa|(por favor )?(ya )?no me (escriba|escriban|escribas|moleste|molesten|mande|manden)( mas)?( mensajes)?|no quiero (mas )?mensajes|eliminen mi numero|borren mi numero)( (muchas )?gracias| por favor)?$/.test(t)
}

// ¿Toca escribirle ahora? Los días cuentan desde lo último que escribió la persona:
// quien conversó hasta ayer no recibe hoy el mensaje del "día 3".
// Devuelve { toca, ventana } (ventana = todavía se puede con texto gratis) o { toca:false, por }.
function tocaPaso({ lead, paso, ultimoEntrante, modo, ahora = Date.now() }) {
  if (modo === 'humano') return { toca: false, por: 'lo atiende una persona' }
  if (lead.optin_whatsapp === false) return { toca: false, por: 'pidió no recibir mensajes' }
  if (new Date(ahora - 5 * HORA).getUTCDay() === 0) return { toca: false, por: 'domingo' }
  const base = Math.max(new Date(lead.created_at).getTime(), ultimoEntrante ? new Date(ultimoEntrante).getTime() : 0)
  // 4 h antes de cumplirse el día: el del día 1 sale a las 20 h, con la ventana de 24 h abierta (texto, sin costo)
  if (ahora - base < Number(paso.dia) * DIA - 4 * HORA) return { toca: false, por: 'todavía no' }
  if (lead.followup_step > 0 && lead.followup_at && ahora - new Date(lead.followup_at).getTime() < 20 * HORA) return { toca: false, por: 'ya se le escribió hoy' }
  return { toca: true, ventana: !!ultimoEntrante && ahora - new Date(ultimoEntrante).getTime() < 23 * HORA }
}

// "Un gusto {nombre}, le comparto…" → "Le comparto…": el agente ya saluda por su cuenta
// y el nombre de WhatsApp puede ser "CON/PANGOSA".
function sinSaludo(desc) {
  const t = String(desc || '').replace(/^\s*[^.!?\n{]{0,30}\{nombre\}\s*[,.!:]*\s*/i, '')
  return t ? t[0].toUpperCase() + t.slice(1) : t
}

module.exports = { PLANTILLAS_SEGUIMIENTO, plantilla, comoTexto, paraMeta, esRechazo, tocaPaso, sinSaludo }
