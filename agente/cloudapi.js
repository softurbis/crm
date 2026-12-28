// ============================================================
// CLOUD API DE WHATSAPP (oficial de Meta) — transporte de cobranza
// ------------------------------------------------------------
// Reemplaza a Baileys SOLO como via de envio/recepcion: el panel,
// las tablas (whatsapp_*) y la logica de cobranza no cambian.
//
// Config en .env (junto a este archivo, NUNCA al repo):
//   WA_PHONE_NUMBER_ID = id del numero (Meta > WhatsApp > API Setup)
//   WA_TOKEN           = token de acceso (temporal para probar; permanente despues)
//   WA_VERIFY_TOKEN    = palabra secreta que tu eliges para el webhook
//   WA_APP_SECRET      = secreto de la app de Meta que FIRMA los avisos del webhook
//                        (desde el 27 oct 2026: la app C-Soft 1610624240443608, que
//                        reenvia los avisos del 960 tal cual, con la misma firma).
//                        Sin el, todo POST al webhook se rechaza con 401.
//   WA_API_VERSION     = opcional, por defecto v23.0
//
// Prueba en seco (con el numero de TEST de Meta, gratis):
//   node cloudapi.js --test --to 51XXXXXXXXX
//   (manda la plantilla de ejemplo "hello_world" que Meta trae aprobada)
// ============================================================
require('dotenv').config()
const http = require('http')
const crypto = require('crypto')

const VER = process.env.WA_API_VERSION || 'v23.0'
const PHONE_ID = process.env.WA_PHONE_NUMBER_ID
// 28 dic 2026: se pide en cada llamada (vence a los 60 días y se renueva solo): token_meta.js
const { token } = require('./token_meta')
const VERIFY = process.env.WA_VERIFY_TOKEN || 'urbis-verifica'
const APP_SECRET = String(process.env.WA_APP_SECRET || '').trim()
const WABA_ID_ENV = process.env.WA_WABA_ID

// La firma del webhook: Meta (y el conector de C-Soft, que reenvia con la misma
// cabecera) manda `X-Hub-Signature-256: sha256=<hex>` = HMAC-SHA256 del cuerpo
// CRUDO con el secreto de la app. Se compara en tiempo constante. Sin secreto no
// hay forma de saber si vino de Meta: no se acepta nada.
function firmaValida(cabecera, cuerpoCrudo, secreto = APP_SECRET) {
  if (!secreto) return false
  const recibida = String(cabecera || '').trim().toLowerCase()
  if (!/^sha256=[0-9a-f]{64}$/.test(recibida)) return false
  const calculada = 'sha256=' + crypto.createHmac('sha256', secreto).update(cuerpoCrudo).digest('hex')
  return crypto.timingSafeEqual(Buffer.from(recibida), Buffer.from(calculada))
}
const BASE = `https://graph.facebook.com/${VER}`

async function api(ruta, body, metodo = 'POST') {
  const r = await fetch(`${BASE}/${ruta}`, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`CloudAPI ${r.status}: ${JSON.stringify(j.error || j).slice(0, 300)}`)
  return j
}

// --- ENVIOS ------------------------------------------------------------------
// 29 oct 2026 (sql/166): varios numeros en el MISMO WABA (el 960 de Urbis y el de
// Century). Todo envio acepta al final `desde` = phone_number_id por el que sale;
// vacio = el principal (WA_PHONE_NUMBER_ID). El token es el mismo (mismo WABA).
const idDe = desde => String(desde || '').replace(/\D/g, '') || PHONE_ID
const esNumeroPropio = id => { const d = String(id || '').replace(/\D/g, ''); return !!d && d === String(PHONE_ID || '').replace(/\D/g, '') }

// plantilla aprobada (cobranza fuera de ventana). params = textos de {{1}}, {{2}}...
async function enviarPlantilla(to, nombre, params = [], idioma = 'es', desde = null) {
  return api(`${idDe(desde)}/messages`, {
    messaging_product: 'whatsapp', to: String(to).replace(/\D/g, ''),
    type: 'template',
    template: {
      name: nombre, language: { code: idioma },
      ...(params.length ? { components: [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] } : {}),
    },
  })
}

// 28 dic 2026: plantilla con una FOTO de encabezado (seguimiento a leads). imagen = enlace público.
async function enviarPlantillaFoto(to, nombre, params = [], imagen, idioma = 'es', desde = null) {
  return api(`${idDe(desde)}/messages`, {
    messaging_product: 'whatsapp', to: String(to).replace(/\D/g, ''),
    type: 'template',
    template: {
      name: nombre, language: { code: idioma },
      components: [
        { type: 'header', parameters: [{ type: 'image', image: { link: imagen } }] },
        ...(params.length ? [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] : []),
      ],
    },
  })
}

// 29 oct 2026: plantilla con un DOCUMENTO de encabezado (la boleta/factura al
// cliente). Sale aunque el cliente no haya escrito en 24 h. mediaId = subirMedia().
async function enviarPlantillaDoc(to, nombre, params = [], mediaId, filename = 'COMPROBANTE.pdf', idioma = 'es', desde = null) {
  return api(`${idDe(desde)}/messages`, {
    messaging_product: 'whatsapp', to: String(to).replace(/\D/g, ''),
    type: 'template',
    template: {
      name: nombre, language: { code: idioma },
      components: [
        { type: 'header', parameters: [{ type: 'document', document: { id: mediaId, filename } }] },
        ...(params.length ? [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] : []),
      ],
    },
  })
}

// Para CREAR una plantilla con documento, Meta pide un archivo de ejemplo subido
// por la "Resumable Upload API" de la app (no por /media). Devuelve el handle.
async function subirEjemploPlantilla(buffer, mime = 'application/pdf', nombre = 'ejemplo.pdf') {
  const app = await api('app', null, 'GET')
  const s = await api(`${app.id}/uploads?file_name=${encodeURIComponent(nombre)}&file_length=${buffer.length}&file_type=${encodeURIComponent(mime)}`, {})
  const r = await fetch(`${BASE}/${s.id}`, { method: 'POST', headers: { Authorization: 'OAuth ' + token(), file_offset: '0' }, body: buffer })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.h) throw new Error(`CloudAPI subida de ejemplo ${r.status}: ${JSON.stringify(j.error || j).slice(0, 300)}`)
  return j.h
}

// 29 oct 2026: CONSUMO para el resumen del día. Meta cuenta por mensaje entregado;
// lo que se paga son las plantillas fuera de la ventana (PRICING_TYPE 'REGULAR').
// desde/hasta en segundos. Devuelve { tier, dias: [{ dia, cat, tipo, n }] }.
async function consumo(desde, hasta) {
  const [num, pa] = await Promise.all([
    api(`${PHONE_ID}?fields=messaging_limit_tier`, null, 'GET').catch(() => ({})),
    api(`${WABA_ID_ENV}?fields=pricing_analytics.start(${desde}).end(${hasta}).granularity(DAILY).dimensions(["PRICING_CATEGORY","PRICING_TYPE"])`, null, 'GET'),
  ])
  const dias = (pa.pricing_analytics?.data || []).flatMap(d => d.data_points || []).map(p => ({
    dia: new Date(p.start * 1000).toLocaleDateString('en-CA', { timeZone: 'America/Lima' }),
    cat: p.pricing_category, tipo: p.pricing_type, n: Number(p.volume || 0),
  }))
  return { tier: num.messaging_limit_tier || null, dias }
}

// texto libre (solo valido dentro de la ventana de 24h tras un mensaje del cliente)
async function enviarTexto(to, body, desde = null) {
  return api(`${idDe(desde)}/messages`, {
    messaging_product: 'whatsapp', to: String(to).replace(/\D/g, ''),
    type: 'text', text: { body: String(body).slice(0, 4096), preview_url: false },
  })
}

// media por URL publica (imagen/documento/video/audio) dentro de ventana
async function enviarMedia(to, url, tipo = 'image', caption = '', filename = '', desde = null) {
  return api(`${idDe(desde)}/messages`, {
    messaging_product: 'whatsapp', to: String(to).replace(/\D/g, ''),
    type: tipo, [tipo]: { link: url, ...(caption && tipo !== 'audio' ? { caption } : {}), ...(filename && tipo === 'document' ? { filename } : {}) },
  })
}
// media que esta en memoria (un buffer): primero se sube a Meta, despues se manda por id
async function subirMedia(buffer, mime, nombre = 'archivo', desde = null) {
  const fd = new FormData()
  fd.append('messaging_product', 'whatsapp')
  fd.append('type', mime || 'application/octet-stream')
  fd.append('file', new Blob([buffer], { type: mime || 'application/octet-stream' }), nombre)
  const r = await fetch(`${BASE}/${idDe(desde)}/media`, { method: 'POST', headers: { Authorization: 'Bearer ' + token() }, body: fd })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.id) throw new Error(`CloudAPI media ${r.status}: ${JSON.stringify(j.error || j).slice(0, 300)}`)
  return j.id
}
async function enviarMediaId(to, mediaId, tipo = 'image', caption = '', filename = '', desde = null) {
  return api(`${idDe(desde)}/messages`, {
    messaging_product: 'whatsapp', to: String(to).replace(/\D/g, ''),
    type: tipo, [tipo]: { id: mediaId, ...(caption && tipo !== 'audio' ? { caption } : {}), ...(filename && tipo === 'document' ? { filename } : {}) },
  })
}
// "visto" + "escribiendo…" sobre el ultimo mensaje del cliente (Meta lo apaga
// solo a los ~25 s o al contestar). Es lo que reemplaza al sendPresenceUpdate de Baileys.
async function marcarLeido(messageId, escribiendo = false, desde = null) {
  return api(`${idDe(desde)}/messages`, {
    messaging_product: 'whatsapp', status: 'read', message_id: messageId,
    ...(escribiendo ? { typing_indicator: { type: 'text' } } : {}),
  })
}

// --- WEBHOOK (recepcion) -----------------------------------------------------
// Meta manda: mensajes entrantes de clientes + estados (sent/delivered/read).
// `alRecibir(msg)` y `alEstado(st)` los conecta el bot a las tablas del panel.
// --- DATOS DE LA CUENTA (solo lectura) ---------------------------------------
// Sirven para confirmar desde el droplet, sin mostrar el token, en que estado
// esta el numero. is_on_biz_app=true + platform_type=CLOUD_API = coexistencia:
// la app del celular y la API conviven en el mismo numero.
async function infoNumero(campos = 'display_phone_number,verified_name,name_status,quality_rating,status,platform_type,is_on_biz_app,throughput,code_verification_status') {
  return api(`${PHONE_ID}?fields=${campos}`, null, 'GET')
}
// la app tiene que estar suscrita a la cuenta de WhatsApp (WABA) para recibir el webhook
async function suscribirApp(wabaId) { return api(`${wabaId}/subscribed_apps`, {}) }
async function appsSuscritas(wabaId) { return api(`${wabaId}/subscribed_apps`, null, 'GET') }
async function listarPlantillas(wabaId) { return api(`${wabaId}/message_templates?fields=name,status,category,language,rejected_reason&limit=200`, null, 'GET') }
async function crearPlantilla(wabaId, def) { return api(`${wabaId}/message_templates`, def) }
async function infoCuenta(wabaId) { return api(`${wabaId}?fields=id,name,timezone_id,message_template_namespace`, null, 'GET') }
async function numerosDe(wabaId) { return api(`${wabaId}/phone_numbers?fields=id,display_phone_number&limit=50`, null, 'GET') }
// Coexistencia: dentro de las 24 h de conectar el numero hay que pedirle a Meta que
// copie los contactos (smb_app_state_sync) y el historial (history) del celular.
async function sincronizarApp(tipo) { return api(`${PHONE_ID}/smb_app_data`, { messaging_product: 'whatsapp', sync_type: tipo }) }

// El id de la cuenta de WhatsApp (WABA) sin tener que buscarlo en la web de Meta.
// Tres caminos, del mas directo al mas general; devuelve el primero que sirva.
async function buscarWaba() {
  const intentos = []
  if (process.env.WA_WABA_ID) return { id: process.env.WA_WABA_ID, via: 'WA_WABA_ID del .env', intentos }
  try {                                   // 1) el propio numero suele decir de quien es
    const d = await api(`${PHONE_ID}?fields=whatsapp_business_account`, null, 'GET')
    if (d.whatsapp_business_account?.id) return { id: d.whatsapp_business_account.id, via: 'el numero', intentos }
    intentos.push('el numero no informa su cuenta')
  } catch (e) { intentos.push('por el numero: ' + e.message.slice(0, 90)) }
  try {                                   // 2) que activos alcanza este token
    const d = await api(`debug_token?input_token=${token()}`, null, 'GET')
    const g = d.data?.granular_scopes || []
    const ids = [...new Set(g.filter(s => String(s.scope).startsWith('whatsapp_business')).flatMap(s => s.target_ids || []))]
    if (ids.length === 1) return { id: ids[0], via: 'los permisos del token', intentos }
    if (ids.length > 1) return { id: null, varias: ids, via: 'los permisos del token', intentos }
    intentos.push('el token no declara cuentas de WhatsApp')
  } catch (e) { intentos.push('por los permisos del token: ' + e.message.slice(0, 90)) }
  const neg = process.env.WA_BUSINESS_ID
  if (neg) {                              // 3) todas las del portafolio
    try {
      const d = await api(`${neg}/owned_whatsapp_business_accounts?fields=id,name&limit=50`, null, 'GET')
      const ids = (d.data || []).map(x => x.id)
      if (ids.length === 1) return { id: ids[0], via: 'el portafolio', intentos }
      if (ids.length > 1) return { id: null, varias: ids, via: 'el portafolio', intentos }
    } catch (e) { intentos.push('por el portafolio: ' + e.message.slice(0, 90)) }
  } else intentos.push('no hay WA_BUSINESS_ID en el .env')
  return { id: null, intentos }
}

// `alEco`: lo que la persona escribio desde la app WhatsApp Business cuando el
// numero esta en coexistencia (webhook smb_message_echoes).
function servidorWebhook({ puerto = 8090, alRecibir = () => {}, alEstado = () => {}, alEco = () => {} } = {}) {
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    if (req.method === 'GET' && url.pathname === '/webhook') {
      // verificacion inicial de Meta: devolver el challenge si el token coincide
      if (url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === VERIFY) {
        res.writeHead(200); res.end(url.searchParams.get('hub.challenge') || ''); return
      }
      res.writeHead(403); res.end(); return
    }
    if (req.method === 'POST' && url.pathname === '/webhook') {
      const trozos = []
      let largo = 0
      req.on('data', c => { largo += c.length; if (largo <= 4 * 1024 * 1024) trozos.push(c) })
      req.on('end', async () => {
        const crudo = Buffer.concat(trozos)
        if (largo > 4 * 1024 * 1024) { res.writeHead(413); res.end(); return }
        // firma primero, con el cuerpo byte por byte como llego (parsear y volver a
        // armar cambia un espacio y la firma ya no da)
        if (!firmaValida(req.headers['x-hub-signature-256'], crudo)) {
          res.writeHead(401); res.end()
          if (!APP_SECRET) console.error('webhook: POST rechazado — falta WA_APP_SECRET en el .env (el secreto de la app que firma los avisos)')
          else console.error('webhook: POST rechazado — firma invalida (¿secreto de otra app?)')
          return
        }
        res.writeHead(200); res.end()   // responder rapido; procesar despues
        try {
          const data = JSON.parse(crudo.toString('utf8'))
          for (const e of data.entry || []) for (const ch of e.changes || []) {
            const v = ch.value || {}
            for (const m of v.messages || []) await alRecibir(m, v)
            for (const s of v.statuses || []) await alEstado(s, v)
            for (const x of v.message_echoes || []) await alEco(x, v)
            // history (chats viejos del celular) y smb_app_state_sync (contactos) llegan
            // al conectar en coexistencia: se ignoran a proposito (el agente no debe
            // contestar mensajes de hace meses)
          }
        } catch (err) { console.error('webhook:', err.message) }
      })
      return
    }
    res.writeHead(404); res.end()
  })
  srv.listen(puerto, () => console.log('Webhook Cloud API escuchando en puerto', puerto, APP_SECRET ? '(firma validada)' : '— SIN WA_APP_SECRET: todo POST se rechaza hasta ponerlo'))
  return srv
}

// media entrante: Meta da un media_id -> URL temporal -> binario (para subir a Storage)
async function bajarMedia(mediaId) {
  const meta = await api(mediaId, null, 'GET')
  const r = await fetch(meta.url, { headers: { Authorization: 'Bearer ' + token() } })
  if (!r.ok) throw new Error('bajar media: HTTP ' + r.status)
  return { buffer: Buffer.from(await r.arrayBuffer()), mime: meta.mime_type || 'application/octet-stream' }
}

module.exports = {
  enviarPlantilla, enviarPlantillaFoto, enviarPlantillaDoc, subirEjemploPlantilla, consumo, enviarTexto, enviarMedia, subirMedia, enviarMediaId, marcarLeido, servidorWebhook, bajarMedia, firmaValida, esNumeroPropio,
  infoNumero, suscribirApp, appsSuscritas, listarPlantillas, crearPlantilla,
  infoCuenta, numerosDe, buscarWaba, sincronizarApp,
}

// --- PRUEBA EN SECO ----------------------------------------------------------
if (require.main === module && process.argv.includes('--test')) {
  const to = process.argv[process.argv.indexOf('--to') + 1]
  if (!PHONE_ID || !token()) { console.error('Faltan WA_PHONE_NUMBER_ID / WA_TOKEN en .env'); process.exit(1) }
  if (!to || to.replace(/\D/g, '').length < 11) { console.error('Uso: node cloudapi.js --test --to 51XXXXXXXXX'); process.exit(1) }
  enviarPlantilla(to, 'hello_world', [], 'en_US')
    .then(r => console.log('ENVIADO OK. id:', r.messages?.[0]?.id, '\nSi el mensaje llega a ese WhatsApp, la Cloud API quedo operativa.'))
    .catch(e => console.error('FALLO:', e.message))
}
