// ============================================================
// AGENTE URBIS - WhatsApp no oficial (Baileys) - MULTI-NUMERO
// Modulo 1: cobranza automatica (sale por el numero del proyecto)
// Modulo 2: recepcion y filtro de leads entrantes (un numero por proyecto)
// Cada fila de wa_sessions = un numero vinculado (sesion Baileys propia).
// La sesion CORPORATIVA (is_corporate) lleva seguimiento/gerencia/avisos
// y es el fallback cuando un proyecto no tiene numero propio.
// ============================================================
require('dotenv').config()
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, downloadMediaMessage } = require('@whiskeysockets/baileys')
const { createClient } = require('@supabase/supabase-js')
const cron = require('node-cron')
const pino = require('pino')
const qrcode = require('qrcode-terminal')
const crypto = require('crypto')
const TG = require('./telegram')
const { bloqueOpciones, bloqueNoEntendi, rellenar } = require('./textos')
const { elegirOpcion } = require('./opciones')
const { esClienteRegistrado } = require('./quien_escribe')   // el reparto cliente/lead del 960 (27 oct 2026)
// MODO API (WA_TRANSPORTE=api, 27 oct 2026): Baileys apagado en todos los numeros;
// este mismo bot sale por la Cloud API del 960 con un "sock" de mentira
// (transporte_api.js) y recibe los leads que cobranza.js le pasa por un puerto local.
const MODO_API = String(process.env.WA_TRANSPORTE || '').toLowerCase() === 'api'
const WAAPI = MODO_API ? require('./cloudapi') : null
const crearSockAPI = MODO_API ? require('./transporte_api') : null
const LEADS_PUERTO = Number(process.env.LEADS_PUERTO || 8091)

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)
let ADMIN = (process.env.ADMIN_PHONE || '').replace(/\D/g, '')
// registro de vínculos teléfono -> chat de Telegram (canal interno de seguimiento)
const TGREG = TG.activo() ? TG.crearRegistro(supabase, (...a) => log(...a)) : null
// agente de ventas IA: el experimento contra el supervisor (ventas_ia.js, sql/91)
const SEG = require('./seguimiento_ventas')
const VIA = require('./ventas_ia')({ supabase, log: (...a) => log(...a) })
// lee con IA los comprobantes de pago que sube la socia y los valida (sql/103)
const LECTOR = require('./lector_comprobantes')({ supabase, log: (...a) => log(...a) })
// lee con IA el DNI que se sube al registrar un cliente y llena sus datos (sql/112)
const LECTOR_DNI = require('./lector_dni')({ supabase, log: (...a) => log(...a) })
// lee con IA la boleta o factura que sube facturación y la compara con el pago (sql/151)
const LECTOR_BOLETAS = require('./lector_boletas')({ supabase, log: (...a) => log(...a) })
// lee con IA el voucher del cobro y pide por Telegram aprobar el voucher repetido (sql/154)
const LECTOR_VOUCHERS = require('./lector_vouchers')({
  supabase, log: (...a) => log(...a),
  tg: TG.activo() ? {
    enviarBotones: async (phone, texto, botones) => {
      const chat = TGREG ? await TGREG.chatDe(phone) : null
      const msg = chat ? await TG.tgEnviarBotones(chat, texto, botones) : null
      return msg ? { chat, msg } : null
    },
    editar: (chat, msg, texto) => TG.tgEditar(chat, msg, texto, null),
  } : null,
})
// avisos de firma de gastos: a quien pide y a los socios, por Telegram (cada 2-4 h) y a los
// socios por WhatsApp con plantilla; resumen diario al dueño y a quien pidió (sql/135; 19 dic)
const AVISOS_FIRMA = require('./avisos_firma').crearAvisosFirma({
  supabase, enviar: (...a) => enviar(...a), log: (...a) => log(...a), admin: () => ADMIN,
  enviarPlantillaWsp: MODO_API ? (...a) => plantillaInterna(...a) : null,
})
const AVISOS_CARTAS = require('./avisos_cartas').crearAvisosCartas({ supabase, enviar: (...a) => enviar(...a), log: (...a) => log(...a) })
// recordatorios, asignaciones y resumen diario de los vendedores, solo por Telegram (sql/190-191)
const AVISOS_VENDEDORES = require('./avisos_vendedores').crearAvisosVendedores({ supabase, enviar: (...a) => enviar(...a), log: (...a) => log(...a) })
// hoja nueva en el libro de reclamaciones de la web: Telegram solo al dueño (sql/230)
const AVISOS_RECLAMOS = require('./avisos_reclamos').crearAvisosReclamos({ supabase, enviar: (...a) => enviar(...a), admin: () => ADMIN, log: (...a) => log(...a),
  alGrupo: async texto => { const g = await aGrupo('gerencia', texto); return { ok: !!g, cubreAdmin: !!(g && await estaEnGrupo(g, ADMIN)) } } })
// un vendedor se registró con el QR: Telegram solo al dueño para que lo apruebe (sql/284)
const AVISOS_REGISTROS = require('./avisos_registros').crearAvisosRegistros({ supabase, enviar: (...a) => enviar(...a), admin: () => ADMIN, log: (...a) => log(...a) })
// trae el nombre de un DNI o la razón social de un RUC al emitir un comprobante (sql/119)
const CONSULTA_DOC = require('./consulta_doc')({ supabase, log: (...a) => log(...a) })
// emite las boletas y facturas que pide el panel, con el RUC de cada proyecto (sql/113)
const FACT = require('./facturador')({
  supabase, log: (...a) => log(...a),
  avisar: async texto => { if (ADMIN) await enviar(ADMIN, texto, { tipo: 'aviso_admin' }) },
})
// CONTENIDO DIARIO (19 dic 2026): las historias y posts del día al grupo «Contenido Diario
// Urbis» (/grupo contenido), desde la tabla contenido_piezas (sql/275)
const CONTENIDO = require('./contenido').crearContenido({
  supabase, TG, ajuste: (...a) => ajuste(...a), setAjuste: (...a) => setAjuste(...a), log: (...a) => log(...a),
})

// ===== MODO PRUEBAS (consola / chat virtual) =====
// Mientras una prueba se procesa, TEST_ACTIVE = teléfono de la sesión y
// TEST_PROFILES fuerza la clasificación del número (lead/cliente/secretaria/gerencia).
// En este modo NADA sale por WhatsApp real: todo se captura en scheduled_messages
// bajo el teléfono de la sesión para mostrarlo en la consola.
let TEST_ACTIVE = null
const TEST_PROFILES = new Map()   // últimos 9 dígitos -> tipoNumero ('cliente'|'secretaria'|'gerencia'|null)
// el numero admin se puede cambiar desde el panel (bot_settings.admin_phone); el .env queda de fallback
// ============================================================================
// AJUSTES DEL PANEL — UNA sola consulta para todo
// ----------------------------------------------------------------------------
// Antes eran tres consultas cada minuto (admin, avisos_extra, claves si/no) mas
// otras dos cada 15 y 20 segundos (reiniciar, re-vincular). Cinco viajes a la
// base para leer cinco filas de la MISMA tabla, 14.400 veces al dia, casi
// siempre para enterarse de que no cambio nada.
//
// Eso no era gratis: el 22 de agosto de 2026 el proyecto iba al 84% del egress
// del plan gratuito a 11 dias de que cerrara el ciclo, y al llegar al tope
// Supabase deja de responder — bot y panel caidos hasta el mes siguiente.
// Ahora es UNA consulta cada 30 segundos que trae las cinco claves juntas.
// ============================================================================
let AVISOS_EXTRA = []
let CLAVES_SN = { si: '', no: '' }
const CLAVES_PANEL = ['admin_phone', 'avisos_extra', 'claves_si', 'claves_no', 'wa_restart', 'wa_relink']

async function refrescarAjustes() {
  try {
    const { data } = await supabase.from('bot_settings').select('key, value').in('key', CLAVES_PANEL)
    const kv = Object.fromEntries((data || []).map(r => [r.key, r.value || '']))

    const d = String(kv.admin_phone || '').replace(/\D/g, '')
    if (d.length >= 9 && d !== ADMIN) { ADMIN = d; log('ADMIN actualizado a', d) }

    AVISOS_EXTRA = String(kv.avisos_extra || '').split(',').map(x => x.replace(/\D/g, '')).filter(x => x.length >= 9)
    CLAVES_SN = { si: kv.claves_si || '', no: kv.claves_no || '' }

    // los dos botones del panel viajaban en su propia consulta cada 15 y 20 seg;
    // ahora vienen de arriba y se atienden aqui, sin un viaje extra
    if (kv.wa_relink === '1') await chequearRelink()
    if (kv.wa_restart === '1') await chequearRestart()
  } catch (e) { log('ajustes:', String(e.message || e)) }
}
refrescarAjustes()
setInterval(refrescarAjustes, 30000)

// re-vinculacion pedida desde el panel VIEJO (bot_settings.wa_relink): aplica a la
// sesion CORPORATIVA. El panel nuevo pide relink por sesion (wa_sessions.relink).
async function chequearRelink() {
  try {
    if ((await ajuste('wa_relink', '0')) !== '1') return
    await setAjuste('wa_relink', '0')
    if (MODO_API) { log('RELINK pedido desde el panel: en modo API no hay QR (el 960 vive en el panel de C-Soft)'); return }
    const S = [...SESSIONS.values()].find(s => s.row.is_corporate)
    if (S && sesId(S)) { await supabase.from('wa_sessions').update({ relink: true }).eq('id', S.row.id); return }
    // modo compat (sin wa_sessions): comportamiento original
    await setAjuste('wa_estado', 'esperando_qr')
    log('RELINK pedido desde el panel: cerrando sesion y borrando credenciales...')
    try { if (S && S.sock) await S.sock.logout() } catch {}
    try { require('fs').rmSync('./auth', { recursive: true, force: true }) } catch {}
    process.exit(0)
  } catch (e) { log('relink:', e.message) }
}
// ya no lleva su propio setInterval: lo dispara refrescarAjustes() cuando ve el flag

// latido POR SESION: el panel muestra "EN LINEA" mientras el timestamp este fresco
setInterval(() => {
  for (const S of SESSIONS.values()) if (S.sock) setSes(S.row, { latido: new Date().toISOString() }).catch(() => {})
}, 30000)

// reinicio pedido desde el panel: sale limpio y pm2 lo levanta de nuevo (la sesion de WhatsApp se conserva)
async function chequearRestart() {
  try {
    if ((await ajuste('wa_restart', '0')) !== '1') return
    await setAjuste('wa_restart', '0')
    log('REINICIO pedido desde el panel...')
    process.exit(0)
  } catch (e) { log('restart:', e.message) }
}
// idem: viaja en la consulta de ajustes, no en una propia cada 15 segundos

// store minimo de mensajes enviados: permite reintentos de cifrado ("Esperando el mensaje").
// Se persiste en disco para que los reintentos sobrevivan a los reinicios del bot.
const _fsm = require('fs')
// el store vive FUERA de las carpetas de credenciales (./auth_s/<sesion>) para
// sobrevivir a los relinks; se migra solo desde la ruta vieja ./auth/msgstore.json
const MSG_STORE_FILE = './msgstore.json'
try { if (!_fsm.existsSync(MSG_STORE_FILE) && _fsm.existsSync('./auth/msgstore.json')) _fsm.copyFileSync('./auth/msgstore.json', MSG_STORE_FILE) } catch {}
const msgStore = new Map()
try {
  if (_fsm.existsSync(MSG_STORE_FILE)) {
    const arr = JSON.parse(_fsm.readFileSync(MSG_STORE_FILE, 'utf8'))
    if (Array.isArray(arr)) for (const [k, v] of arr) msgStore.set(k, v)
  }
} catch {}
function persistMsgStore() {
  try { _fsm.writeFileSync(MSG_STORE_FILE, JSON.stringify([...msgStore].slice(-800))) } catch {}
}
let _msgTimer = null
function guardarMsg(sent) {
  try {
    if (sent && sent.key && sent.key.id) {
      msgStore.set(sent.key.id, sent.message)
      if (msgStore.size > 800) { const k = msgStore.keys().next().value; msgStore.delete(k) }
      if (!_msgTimer) _msgTimer = setTimeout(() => { _msgTimer = null; persistMsgStore() }, 2000)
    }
  } catch {}
}
// al apagar/reiniciar, vaciar lo pendiente a disco
process.on('SIGINT', () => { persistMsgStore(); process.exit(0) })
process.on('SIGTERM', () => { persistMsgStore(); process.exit(0) })
const HIST_DIAS = Number(process.env.HIST_DIAS || 90)   // backup: cuántos días de historial importar
const DIAS_ANTES = Number(process.env.DIAS_ANTES || 3)
const VENCIDAS_CADA = Number(process.env.VENCIDAS_CADA_DIAS || 4)
const MAX_DIA = Number(process.env.MAX_ENVIOS_DIA || 120)   // solo cuenta envios MASIVOS, no las respuestas

// ===== SESIONES MULTI-NUMERO (wa_sessions) =====
// SESSIONS: session_id -> { row, sock, enviados, iniciando }
// row.id === 'legacy' = modo compatibilidad (sql/30 sin correr): una sola sesion en ./auth.
const SESSIONS = new Map()
const AUTH_BASE = './auth_s'
const sesId = S => (S && S.row && S.row.id && S.row.id !== 'legacy') ? S.row.id : null
const authDirDe = row => row.id === 'legacy' ? './auth' : AUTH_BASE + '/' + row.id
const sesCorporativa = () => {
  for (const s of SESSIONS.values()) if (s.row.is_corporate && s.sock) return s
  for (const s of SESSIONS.values()) if (s.sock) return s
  return null
}
const sesDeProyecto = pid => { if (!pid) return null; for (const s of SESSIONS.values()) if (s.row.project_id === pid && s.sock) return s; return null }
// estado/qr/latido por sesion + espejo en bot_settings para la corporativa
// (asi el panel viejo sigue mostrando el estado hasta que se despliegue el nuevo)
async function setSes(row, campos) {
  if (row.id !== 'legacy') { try { await supabase.from('wa_sessions').update(campos).eq('id', row.id) } catch {} }
  if (row.is_corporate) {
    if ('estado' in campos) await setAjuste('wa_estado', campos.estado).catch(() => {})
    if ('qr' in campos) await setAjuste('wa_qr', campos.qr || '').catch(() => {})
    if ('latido' in campos) await setAjuste('wa_latido', campos.latido).catch(() => {})
  }
}
// que sesion usar para ENVIAR a un numero:
// 1) la del chat existente (continuidad) 2) la del proyecto indicado 3) la corporativa
const _convSesCache = new Map()   // phone -> { t, sesId }
async function sesionPara(phone, meta = {}) {
  if (meta.ses && meta.ses.sock) return meta.ses
  const dig = String(phone).includes('@') ? telDeJid(String(phone)) : String(phone).replace(/\D/g, '')
  if (dig) {
    const hit = _convSesCache.get(dig)
    let sid = (hit && Date.now() - hit.t < 60000) ? hit.sesId : undefined
    if (sid === undefined) {
      try {
        const { data } = await supabase.from('whatsapp_conversations').select('session_id')
          .eq('phone', dig).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1)
        sid = (data && data[0] && data[0].session_id) || null
      } catch { sid = null }
      _convSesCache.set(dig, { t: Date.now(), sesId: sid })
    }
    const s = sid && SESSIONS.get(sid)
    if (s && s.sock) return s
  }
  if (meta.project_id) { const s = sesDeProyecto(meta.project_id); if (s) return s }
  return sesCorporativa()
}
let enviadosHoy = 0
let diaActual = new Date().toDateString()

const log = (...a) => console.log(new Date().toLocaleString('es-PE'), '|', ...a)
const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })
const parseJSON = s => { try { const o = JSON.parse(String(s || '')); return o } catch { return null } }
const matchClaves = (claves, texto) => String(claves || '').split(',').map(k => k.trim().toLowerCase()).filter(Boolean).some(k => String(texto || '').toLowerCase().includes(k))
const espera = ms => new Promise(r => setTimeout(r, process.env.SIMULACRO === '1' ? 5 : ms))
const delayAleatorio = () => 20000 + Math.floor(Math.random() * 25000) // 20-45 s
// Pausa entre mensajes del flujo de leads (configurable por proyecto: bot_flow.pausa_seg). correrFlujo la ajusta.
let PAUSA_MS = 3000
// Mutex compartido para que procesarPruebas y avanzarFlujo no se solapen (evita doble envío en pruebas).
let _procPruebasBusy = false

function jidDe(phone) {
  let p = String(phone || '').replace(/\D/g, '')
  if (p.length === 9) p = '51' + p
  return p + '@s.whatsapp.net'
}
function telDeJid(jid) { return (jid || '').split('@')[0].replace(/\D/g, '') }

async function flag(k) { const { data } = await supabase.from('bot_settings').select('value').eq('key', k).maybeSingle(); return !data || data.value !== '0' }
// ¿el canal interno (seguimiento y gerencia) está en Telegram? Entonces los números
// de WhatsApp son solo comerciales: no interceptan al admin ni a las secretarias.
// Se cachea 30 s porque se consulta en cada mensaje entrante.
let _segCanal = { t: 0, v: false }
async function seguimientoEnTelegram() {
  if (Date.now() - _segCanal.t < 30000) return _segCanal.v
  try {
    const { data } = await supabase.from('bot_settings').select('value').eq('key', 'seguimiento_canal').maybeSingle()
    _segCanal = { t: Date.now(), v: String(data?.value || '').toLowerCase() === 'telegram' }
  } catch { _segCanal = { t: Date.now(), v: false } }
  return _segCanal.v
}
async function tipoNumero(soloDig) {
  const k9 = String(soloDig).slice(-9)
  if (TEST_PROFILES.has(k9)) return TEST_PROFILES.get(k9)   // modo prueba: perfil forzado
  const { data } = await supabase.from('whatsapp_numbers').select('tipo').ilike('phone', '%' + k9 + '%').limit(1); return (data || [])[0]?.tipo || null
}

let _brains = { t: 0, v: {} }
async function brain(k) {
  if (Date.now() - _brains.t > 60000) {
    const { data } = await supabase.from('bot_brains').select('key, content')
    if (data) _brains = { t: Date.now(), v: Object.fromEntries(data.map(r => [r.key, (r.content || '').trim()])) }
  }
  return _brains.v[k] || ''
}
// ---------- IA CONVERSACIONAL (Claude) ----------
const IA_KEY = process.env.ANTHROPIC_API_KEY || ''
const IA_MODEL = process.env.IA_MODEL || 'claude-haiku-4-5-20251001'
// cierre del día con IA (28 nov 2026, seguimiento_ia.js). Se apaga desde el panel
// (bot_settings.seg_ia = '0'); sin clave o si falla, sigue la lectura por números.
const SEG_IA = require('./seguimiento_ia')({ supabase, log: (...a) => log(...a), clave: IA_KEY })

// tamaño (bytes) de una URL vía HEAD, con cache — para decidir si un video sale
// como VIDEO o como DOCUMENTO (WhatsApp rechaza videos muy pesados como video,
// pero los acepta sin problema como documento descargable).
const _tamCache = new Map()
async function tamanoDe(url) {
  if (_tamCache.has(url)) return _tamCache.get(url)
  let n = 0
  try { const r = await fetch(url, { method: 'HEAD' }); n = Number(r.headers.get('content-length') || 0) } catch {}
  if (_tamCache.size > 300) _tamCache.clear()
  _tamCache.set(url, n)
  return n
}
const VIDEO_MAX_MB = Number(process.env.VIDEO_MAX_MB || 62)

// Las imágenes del material (fotos y planos del proyecto) tienen una versión
// liviana ".wa.jpg" en R2: WhatsApp rechaza imágenes de más de ~5 MB y de todos
// modos las recomprime a ~1600 px. Si existe la liviana, se envía esa —el cliente
// la recibe SIEMPRE y se ve igual—; el panel sigue mostrando la completa.
const _waCache = new Map()
async function versionLiviana(url) {
  if (!/\.(jpe?g|png|webp)$/i.test(url)) return url
  if (_waCache.has(url)) return _waCache.get(url)
  const liviana = url.replace(/\.(jpe?g|png|webp)$/i, '.wa.jpg')
  let out = url
  try { const r = await fetch(liviana, { method: 'HEAD' }); if (r.ok) out = liviana } catch {}
  if (_waCache.size > 200) _waCache.clear()
  _waCache.set(url, out)
  return out
}

async function enviarArchivo(jid, url, clase, caption, ses) {
  const etiqueta = (clase === 'video' ? '🎬 VIDEO' : clase === 'plano' ? '🗺️ PLANO' : clase === 'brochure' ? '📘 BROCHURE' : clase === 'documento' ? '📄 DOCUMENTO' : '📷 FOTO') + ' ENVIADO' + (caption ? ': ' + caption : '')
  if (TEST_ACTIVE) {   // modo prueba: no se manda media real, se anota lo que se habría enviado
    await espera(PAUSA_MS)
    await supabase.from('scheduled_messages').insert({ recipient_phone: TEST_ACTIVE, body: etiqueta, tipo: 'test_media', scheduled_for: new Date().toISOString(), status: 'enviado', sent_at: new Date().toISOString() })
    return
  }
  try {
    const S = (ses && ses.sock) ? ses : await sesionPara(jid, {})
    if (!S || !S.sock) { log('MEDIA sin sesion de WhatsApp conectada, no se envia a', jid); return }
    const dest = String(jid).includes('@') ? String(jid) : jidDe(jid)
    // pausa natural con indicador (grabando para video, escribiendo para el resto)
    try { await S.sock.sendPresenceUpdate(clase === 'video' ? 'recording' : 'composing', dest) } catch (e) {}
    await espera(PAUSA_MS)
    try { await S.sock.sendPresenceUpdate('paused', dest) } catch (e) {}
    const low = String(url).toLowerCase()
    const esDoc = (clase === 'plano' || clase === 'brochure' || clase === 'documento') && low.includes('.pdf')
    if (clase === 'video' && (await tamanoDe(url)) > VIDEO_MAX_MB * 1024 * 1024) guardarMsg(await S.sock.sendMessage(dest, { document: { url }, fileName: 'VIDEO.mp4', mimetype: 'video/mp4', caption: caption || undefined }))
    else if (clase === 'video') guardarMsg(await S.sock.sendMessage(dest, { video: { url }, caption: caption || undefined }))
    else if (esDoc) guardarMsg(await S.sock.sendMessage(dest, { document: { url }, mimetype: 'application/pdf', fileName: (clase === 'brochure' ? 'BROCHURE' : clase === 'plano' ? 'PLANO-ACTUALIZADO' : (String(caption || 'DOCUMENTO').replace(/[^\w .-]/g, '').trim().slice(0, 40) || 'DOCUMENTO')) + '.pdf', caption: caption || undefined }))
    else guardarMsg(await S.sock.sendMessage(dest, { image: { url: await versionLiviana(url) }, caption: caption || undefined }))
    enviadosHoy++; S.enviados = (S.enviados || 0) + 1
    await supabase.from('scheduled_messages').insert({ recipient_phone: telDeJid(dest), body: etiqueta, tipo: 'ia', session_id: sesId(S), scheduled_for: new Date().toISOString(), status: 'enviado', sent_at: new Date().toISOString() })
    log('MEDIA [' + clase + '] enviada a', telDeJid(dest), 'por', S.row.label || 'PRINCIPAL')
  } catch (e) { log('ERROR media', clase, ':', String(e.message || e)) }
}

// ¿este número puede usar el Q&A interno confidencial? Solo GERENCIA y el ADMIN.
async function puedeQA(phone) {
  if (ADMIN && (String(phone).endsWith(ADMIN.slice(-9)) || ADMIN.endsWith(String(phone).slice(-9)))) return true
  return (await tipoNumero(phone)) === 'gerencia' || await esGerenciaSeguimiento(phone)
}
// ¿la persona figura como GERENCIA en Tareas del equipo? (27 nov 2026). Hasta hoy la
// gerencia salía SOLO de whatsapp_numbers, y quienes se registraron antes quedaron como
// secretaria: el bot les bloqueaba comisiones y gastos y no les dejaba usar comandos.
async function esGerenciaSeguimiento(phone) {
  const p9 = String(phone || '').replace(/\D/g, '').slice(-9)
  if (p9.length < 9) return false
  const { data } = await supabase.from('secretaries').select('id').ilike('phone', '%' + p9).eq('tipo', 'gerencia').eq('active', true).limit(1)
  return !!(data && data.length)
}
// ¿le preguntamos "¿algo extra?" hoy y todavía no contestó?
async function feedbackPendiente(phone) {
  const { data } = await supabase.from('secretaries').select('feedback_asked, feedback_done').ilike('phone', '%' + String(phone).slice(-9)).limit(1)
  const s = (data || [])[0], hoy = secHoy()
  return !!(s && s.feedback_asked === hoy && s.feedback_done !== hoy)
}
// ¿el mensaje EMPIEZA con un comando? Con el pase de lista abierto, solo esos van a los
// comandos; todo lo demás es la respuesta al checklist (aunque diga "lote" o "cliente").
function empiezaConComando(texto) {
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
  return /^\/?(ayuda|comandos|menu|opciones|resumen|reporte|panorama|lotes\b|lote\s+\w|cliente\s+\w|contratos?\b|comisiones?\b|gastos?\b|visitas\b|vencidas\b|morosos\b|cobranza\b|ventas\b|ingresos\b|caja\b|separaciones\b|clientes\b|cartera\b|leads\b|prospectos\b|pagos de hoy|entregados\b|top asesor|pendientes\b|cumplimiento\b|semanal\b|reporte semanal|migracion\b|tarea\s+\w|aprende:|agenda\b|mi agenda|que tengo hoy|llamadas\b|morosos?\s+de\b|leads? sin atender|sin atender\b)/.test(t)
}

// ¿el mensaje parece una PREGUNTA/consulta (no una respuesta de checklist)?
function pareceConsulta(t) {
  const s = String(t || '')
  return /\?/.test(s) || /(cu[aá]nto|cu[aá]l|cu[aá]les|qu[eé]\b|c[oó]mo\b|cu[aá]ndo|d[oó]nde|hay\s|tienes?|queda|precio|cuesta|disponib|informaci|\binfo\b|\blote|manzana|\bmz\b|\bcliente|deuda|saldo|cuota|vendid|separad)/i.test(s)
}

// ¿la persona está en medio de su checklist de actividades? (para no interrumpirla con Q&A)
async function tieneChecklistAbierto(phone) {
  const { data: sec } = await supabase.from('secretaries').select('id').ilike('phone', '%' + String(phone).slice(-9)).limit(1)
  if (!sec || !sec.length) return false
  const { data: ab } = await supabase.from('secretary_tasks').select('id')
    .eq('secretary_id', sec[0].id).eq('date', secHoy()).in('status', ['pendiente', 'en_proceso'])
    .is('answered_at', null).not('asked_at', 'is', null).limit(1)
  return !!(ab && ab.length)
}

// Asistente INTERNO para el equipo (asesores/gerencia): consulta el SISTEMA REAL y da datos
// confidenciales (comisiones por cobrar, gastos por proyecto/mes, visitas pendientes, cobranza…).
async function responderInternoIA(jid, phone, texto, quien) {
  try {
    if (!IA_KEY) { log('INTERNO IA: sin ANTHROPIC_API_KEY'); return false }
    log('INTERNO IA: consultando para', quien, phone)
    const { hoy, ctx } = await contextoInterno()
    const conf = ((await brain('gerencia')) || '').trim()
    let system = 'Eres el asistente INTERNO de Urbis Group para el equipo (asesores y gerencia). A diferencia del bot de ventas al publico, con el equipo SI das informacion confidencial y detallada: comisiones por cobrar, gastos por proyecto/mes, visitas pendientes, cobranza, disponibilidad y precios de lotes. Responde claro, directo y en espanol, formato WhatsApp corto, con cifras exactas de los DATOS de abajo. NO inventes: si el dato no esta, dilo. Quien pregunta: ' + quien + '.'
    if (conf) system += ' NOTAS INTERNAS DE GERENCIA (extra, si aplica): ' + conf.replace(/\s+/g, ' ') + '.'
    const cuerpo = { model: IA_MODEL, max_tokens: 450,
      system: [
        { type: 'text', text: system },
        { type: 'text', text: 'DATOS INTERNOS EN VIVO (' + hoy + '):\n' + ctx, cache_control: { type: 'ephemeral' } },
      ],
      messages: [{ role: 'user', content: String(texto).slice(0, 600) }] }
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 25000)
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': IA_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(cuerpo),
    })
    clearTimeout(to)
    const j = await r.json()
    require('./uso_ia').registrar({ supabase, log }, { origen: 'interno', modelo: j?.model || IA_MODEL, usage: j?.usage, error: j?.error ? (j.error.message || j.error.type) : null, ref: phone })
    const out = (j?.content || []).map(c => c.text || '').join('').trim()
    if (!out) { log('INTERNO IA sin texto:', JSON.stringify(j).slice(0, 200)); return false }
    await enviar(jid, out.slice(0, 1200), { tipo: 'interno' })
    log('INTERNO IA respondio a', quien, phone)
    return true
  } catch (e) { log('INTERNO IA ERROR:', String(e.message || e)); return false }
}

// Los datos en vivo que lee la IA interna (por privado y en el grupo GERENCIA): lotes y
// precios por proyecto, comisiones por cobrar, gastos del año, visitas y cuotas vencidas.
async function contextoInterno() {
    const hoy = new Date().toISOString().slice(0, 10)
    const anio = hoy.slice(0, 4)
    const { data: proys } = await supabase.from('projects').select('id, name, description, bot_knowledge').order('name')
    const nombreProy = id => (proys || []).find(p => p.id === id)?.name || '—'
    let ctx = ''
    // 1) Proyectos: lotes por estado + rango de precios
    for (const p of (proys || [])) {
      // los ELIMINADOS ya no existen en el terreno: no entran en el total que el bot informa
      const { data: lots } = await supabase.from('lots').select('status, total_price').eq('project_id', p.id).neq('status', 'eliminado')
      const all = lots || []
      if (!all.length) continue   // el consorcio general (sql/257) no tiene lotes: solo existe en Gastos
      const by = {}
      for (const l of all) by[l.status] = (by[l.status] || 0) + 1
      const precios = all.map(l => Number(l.total_price)).filter(n => n > 0)
      ctx += '\n=== PROYECTO ' + p.name + ' ===\n' + (p.description || '') + '\nFICHA: ' + String(p.bot_knowledge || '(sin ficha)').slice(0, 1200) + '\n'
      ctx += 'LOTES: total ' + all.length + (Object.keys(by).length ? ' | ' + Object.entries(by).map(([k, v]) => k + ':' + v).join(' | ') : '') + '\n'
      if (precios.length) ctx += 'PRECIO lote: S/ ' + Math.min(...precios).toLocaleString('es-PE') + ' a S/ ' + Math.max(...precios).toLocaleString('es-PE') + '\n'
    }
    // 2) Comisiones por cobrar (pendientes)
    const { data: coms } = await supabase.from('commissions')
      .select('amount, status, advisor:advisors(code, full_name), sale:sales(lot:lots(mz, lt, project_id))').eq('status', 'pendiente')
    if (coms && coms.length) {
      const totC = coms.reduce((s, c) => s + Number(c.amount || 0), 0)
      ctx += '\n=== COMISIONES POR COBRAR (pendientes) — total S/ ' + totC.toLocaleString('es-PE') + ' en ' + coms.length + ' ===\n'
      ctx += coms.slice(0, 30).map(c => '- ' + (c.advisor?.full_name || c.advisor?.code || '—') + ': S/ ' + Number(c.amount || 0).toLocaleString('es-PE') + (c.sale?.lot ? ' (Mz ' + c.sale.lot.mz + ' Lt ' + c.sale.lot.lt + ' · ' + nombreProy(c.sale.lot.project_id) + ')' : '')).join('\n') + '\n'
    } else ctx += '\n=== COMISIONES POR COBRAR ===\nNo hay comisiones pendientes.\n'
    // 3) Gastos del año por proyecto y mes
    const { data: gastos } = await supabase.from('expenses').select('project_id, issue_date, amount').gte('issue_date', anio + '-01-01')
    if (gastos && gastos.length) {
      const agg = {}
      for (const g of gastos) { const m = String(g.issue_date || '').slice(0, 7); if (!m) continue; const k = g.project_id + '|' + m; agg[k] = (agg[k] || 0) + Number(g.amount || 0) }
      ctx += '\n=== GASTOS ' + anio + ' (por proyecto y mes) ===\n'
      ctx += Object.entries(agg).sort().map(([k, v]) => { const [pid, m] = k.split('|'); return '- ' + nombreProy(pid) + ' ' + m + ': S/ ' + v.toLocaleString('es-PE') }).join('\n') + '\n'
    }
    // 4) Visitas pendientes (programadas de hoy en adelante)
    const { data: vis } = await supabase.from('visits').select('date, time, client_name, project_id').eq('status', 'programada').gte('date', hoy).order('date').order('time').limit(25)
    if (vis && vis.length) {
      ctx += '\n=== VISITAS PENDIENTES (programadas) ===\n'
      ctx += vis.map(v => '- ' + v.date + ' ' + String(v.time || '').slice(0, 5) + ' · ' + (v.client_name || '—') + ' · ' + nombreProy(v.project_id)).join('\n') + '\n'
    } else ctx += '\n=== VISITAS PENDIENTES ===\nNo hay visitas programadas próximas.\n'
    // 5) Cobranza: cuotas vencidas por proyecto
    const { data: venc } = await supabase.from('installments').select('amount, amount_paid, sale:sales!inner(status, lot:lots!inner(project_id))').eq('status', 'vencido')
    if (venc && venc.length) {
      const agg = {}
      for (const q of venc) { if (q.sale?.status !== 'en_proceso') continue; const pid = q.sale?.lot?.project_id; const d = Number(q.amount) - Number(q.amount_paid); if (d > 0.05) { if (!agg[pid]) agg[pid] = { n: 0, s: 0 }; agg[pid].n++; agg[pid].s += d } }
      const ks = Object.keys(agg)
      if (ks.length) ctx += '\n=== COBRANZA: CUOTAS VENCIDAS ===\n' + ks.map(pid => '- ' + nombreProy(pid) + ': ' + agg[pid].n + ' cuotas, S/ ' + agg[pid].s.toLocaleString('es-PE')).join('\n') + '\n'
    }
    return { hoy, ctx, nombreProy }
}

// Recordatorio que va al pie de los comandos gratis.
const PIE_COMANDO = '\n\n💡 ¿Necesitas algo más específico? Escríbeme la pregunta en palabras normales — uso IA y cuesta ~$0.005 (medio centavo) por consulta.'

// COMANDOS DIRECTOS: responden leyendo la base y armando una plantilla, SIN IA (gratis).
// Devuelve el texto de respuesta, o null si el mensaje no es un comando conocido.
// opts.gerencia === false (27 nov 2026): quien NO es gerencia ve el menú sin lo de dinero de
// la empresa, el resumen sin gastos ni comisiones y "pendientes" solo con lo suyo. Antes
// "resumen" le mostraba los gastos del mes y las comisiones por cobrar a cualquiera.
async function comandoDirecto(texto, opts = {}) {
  try {
    const ger = opts.gerencia !== false
    const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
    const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE')
    const { data: proys } = await supabase.from('projects').select('id, name').order('name')
    const nombreProy = id => (proys || []).find(p => p.id === id)?.name || '—'

    if (!ger && /^(ayuda|comandos|menu|men[uú]|opciones|help|hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal|qu[eé] tal)[!.\s]*$/.test(t)) {
      return '👋 *ASISTENTE URBIS* — escríbeme cualquiera de estas palabras:\n\n' +
        '📊 *PANORAMA*\n' +
        '• *resumen* — el día en una pantalla\n' +
        '• *lotes* — disponibles y precios por proyecto\n' +
        '• *entregados* — lotes ya entregados\n\n' +
        '🏷️ *COMERCIAL Y COBRANZA*\n' +
        '• *vencidas* — cuotas vencidas por proyecto\n' +
        '• *ventas* — ventas y su estado\n' +
        '• *separaciones* — vigentes y vencidas\n' +
        '• *clientes* — cartera de clientes\n' +
        '• *leads* — embudo de prospectos\n' +
        '• *visitas* — próximas programadas\n' +
        '• *contratos* — ventas sin contrato firmado\n\n' +
        '🔎 *BUSCAR* (escribe la palabra + el dato)\n' +
        '• *lote V-1* — ficha completa de un lote\n' +
        '• *cliente Percy* — estado de cuenta de un cliente\n\n' +
        '📋 *TUS TAREAS*\n' +
        '• *agenda* — tu día por hora\n' +
        '• *pendientes* — lo tuyo sin cerrar hoy\n\n' +
        '📞 *SEGUIMIENTO*\n' +
        '• *llamadas* — a quién llamar hoy\n' +
        '• *leads sin atender*\n' +
        '• *morosos de Praderas* — los atrasados de un proyecto'
    }

    if (/^(ayuda|comandos|menu|men[uú]|opciones|help|hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal|qu[eé] tal)[!.\s]*$/.test(t)) {
      return '👋 *ASISTENTE URBIS* — escríbeme cualquiera de estas palabras:\n\n' +
        '📊 *PANORAMA*\n' +
        '• *resumen* — el día entero en una pantalla\n' +
        '• *lotes* — disponibles y precios por proyecto\n' +
        '• *entregados* — lotes ya entregados\n\n' +
        '💵 *DINERO*\n' +
        '• *vencidas* — cuotas vencidas por proyecto\n' +
        '• *cartera* — deuda total por cobrar\n' +
        '• *ingresos* — recaudado del mes\n' +
        '• *pagos de hoy* — lo que entró hoy\n' +
        '• *gastos* — del año por proyecto\n' +
        '• *comisiones* — por cobrar y por asesor\n\n' +
        '🏷️ *COMERCIAL*\n' +
        '• *ventas* — ventas y su estado\n' +
        '• *separaciones* — vigentes y vencidas\n' +
        '• *clientes* — cartera de clientes\n' +
        '• *leads* — embudo de prospectos\n' +
        '• *visitas* — próximas programadas\n' +
        '• *contratos* — ventas sin contrato firmado\n' +
        '• *top asesores* — ranking de vendedores\n\n' +
        '🔎 *BUSCAR* (escribe la palabra + el dato)\n' +
        '• *lote V-1* — ficha completa de un lote\n' +
        '• *cliente Percy* — estado de cuenta de un cliente\n\n' +
        '📋 *EQUIPO*\n' +
        '• *agenda* — el día del equipo (*mi agenda* = solo lo tuyo)\n' +
        '• *pendientes* — tareas sin cerrar\n' +
        '• *pendientes de Cami* — lo abierto de una persona\n' +
        '• *cumplimiento* — productividad del equipo\n' +
        '• *semanal* — el reporte de la semana (*semanal pasada* = la anterior)\n\n' +
        '📞 *SEGUIMIENTO*\n' +
        '• *llamadas* — prospectos y recontactos de hoy\n' +
        '• *leads sin atender* — por proyecto y sin vendedor\n' +
        '• *morosos de Praderas* — los atrasados de un proyecto' + PIE_COMANDO
    }

    // ---- B5 (28 nov 2026): agenda, pendientes de una persona, llamadas, leads sin atender, morosos ----
    const hoyC = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
    const ICO = { pendiente: '⏳', en_proceso: '◐', pausada: '⏸', no_hecha: '❌', sin_respuesta: '😶', hecha: '✅' }
    const lineaT = x => (ICO[x.status] || '⏳') + ' ' + (x.time ? String(x.time).slice(0, 5) + ' ' : '') + x.title + (x.arrastres ? ' ↪×' + x.arrastres : '')
    const ordenT = (a, b) => String(a.time || (a.slot === 'tarde' ? '13:00~' : '12:00~')).localeCompare(String(b.time || (b.slot === 'tarde' ? '13:00~' : '12:00~')))
    if (/^(mi\s+)?agenda(\s+de\s+hoy)?$|^qu[eé]\s+tengo\s+hoy$/.test(t)) {
      const yo = opts.phone ? await fichaPorTelefono(opts.phone) : null
      const soloYo = !ger || /^mi\s+agenda|^qu[eé]\s+tengo/.test(t)
      if (soloYo && !yo) return '📋 No figuras en Tareas del equipo.'
      let q = supabase.from('secretary_tasks').select('title, time, slot, status, arrastres, secretary_id, creada_por_sec, visibilidad, visible_para').eq('date', hoyC).neq('cancelada', true).neq('status', 'hecha')
      if (soloYo) q = q.eq('secretary_id', yo.id)
      let { data: tk } = await q
      if (!soloYo && opts.phone) { const v = await visorDe(opts.phone); tk = (tk || []).filter(x => puedeVerTarea(x, v)) }
      const { data: secsA } = await supabase.from('secretaries').select('id, full_name').eq('active', true)
      const { data: vis } = await supabase.from('visits').select('time, client_name, encargado_name, encargado_phone, project:projects(name)').eq('date', hoyC).eq('status', 'programada').eq('tipo', 'visita').order('time')
      const misVis = (vis || []).filter(v => !soloYo || (yo && soloDig(v.encargado_phone).slice(-9) === soloDig(yo.phone).slice(-9)))
      let out = '📋 *' + (soloYo ? 'TU AGENDA' : 'AGENDA DEL EQUIPO') + ' — HOY*\n'
      if (!(tk || []).length) out += '\nNada pendiente para hoy. 🎉\n'
      else if (soloYo) out += '\n' + tk.sort(ordenT).map(lineaT).join('\n') + '\n'
      else for (const s of (secsA || [])) { const ts = tk.filter(x => x.secretary_id === s.id).sort(ordenT); if (ts.length) out += '\n*' + s.full_name.split(' ')[0] + '* (' + ts.length + ')\n' + ts.map(lineaT).join('\n') + '\n' }
      if (misVis.length) out += '\n🚗 *VISITAS*\n' + misVis.map(v => '• ' + String(v.time).slice(0, 5) + ' ' + v.client_name + ' — ' + (v.project?.name || '')).join('\n')
      return out
    }
    const mPend = t.match(/^pendientes\s+de\s+(.{2,})$/)
    if (mPend) {
      const nombreB = mPend[1].trim().split(/\s+/)[0]
      const { data: cand } = await supabase.from('secretaries').select('id, full_name, phone').eq('active', true).ilike('full_name', '%' + nombreB + '%').limit(1)
      const s = (cand || [])[0]
      if (!s) return '🔎 No encontré a *' + mPend[1] + '* en Tareas del equipo.'
      if (!ger && soloDig(s.phone).slice(-9) !== soloDig(opts.phone).slice(-9)) return '🔒 Solo puedes ver tus propios pendientes. Escribe *pendientes*.'
      let { data: tk } = await supabase.from('secretary_tasks').select('title, time, slot, date, status, arrastres, motivo, reanudar_el, secretary_id, creada_por_sec, visibilidad, visible_para')
        .eq('secretary_id', s.id).in('status', ['pendiente', 'en_proceso', 'no_hecha', 'sin_respuesta', 'pausada']).neq('cancelada', true).or('date.is.null,date.lte.' + masDias(hoyC, 3)).order('date', { nullsFirst: false })
      if (opts.phone) { const v = await visorDe(opts.phone); tk = (tk || []).filter(x => puedeVerTarea(x, v)) }
      if (!(tk || []).length) return '📋 *' + s.full_name + '* no tiene pendientes. 🎉'
      const hoyT = tk.filter(x => x.date === hoyC && x.status !== 'pausada').sort(ordenT), luego = tk.filter(x => x.date > hoyC && x.status !== 'pausada')
      const atras = tk.filter(x => x.date && x.date < hoyC && x.status !== 'pausada')
      const paus = tk.filter(x => x.status === 'pausada'), sinF = tk.filter(x => !x.date && x.status !== 'pausada')
      let out = '📋 *PENDIENTES DE ' + s.full_name + '*\n'
      if (atras.length) out += '\n*Atrasadas, de días anteriores (' + atras.length + ')*\n' + atras.map(x => '⚠️ ' + ddmmE(x.date) + ' ' + x.title).join('\n') + '\n'
      if (hoyT.length) out += '\n*Hoy (' + hoyT.length + ')*\n' + hoyT.map(lineaT).join('\n') + '\n'
      if (luego.length) out += '\n*Próximos 3 días (' + luego.length + ')*\n' + luego.map(x => '• ' + diaCorto(x.date) + ' ' + x.title).join('\n') + '\n'
      if (paus.length) out += '\n*Pausadas (' + paus.length + ')*\n' + paus.map(x => '⏸ ' + x.title + ' (' + (x.motivo || '—') + (x.reanudar_el ? ' → ' + ddmmE(x.reanudar_el) : '') + ')').join('\n') + '\n'
      if (sinF.length) out += '\n*Sin fecha (' + sinF.length + ')*\n' + sinF.map(x => '📥 ' + x.title).join('\n')
      return out
    }
    if (/^llamadas(\s+pendientes)?(\s+de\s+hoy)?$|^a\s+qui[eé]n\s+(llamo|tengo que llamar)/.test(t)) {
      const { data: ls } = await supabase.from('leads').select('full_name, phone, project_id, next_action, next_action_date, next_action_time, next_action_tipo, intentos_sin_respuesta')
        .in('status', ABIERTOS_L).lte('next_action_date', hoyC).or('is_test.is.null,is_test.eq.false').order('next_action_date').order('next_action_time', { nullsFirst: true }).limit(25)
      const { data: rc } = await supabase.from('visits').select('client_name, client_phone, date, encargado_name, project:projects(name)').eq('tipo', 'recontacto').eq('status', 'programada').lte('date', hoyC).order('date').limit(15)
      // C4 (sql/250): lo que los clientes prometieron para hoy en una visita
      const { data: pm } = await supabase.from('visits').select('client_name, client_phone, promesa, encargado_name, project:projects(name)').eq('fecha_prometida', hoyC).limit(15)
      if (!(ls || []).length && !(rc || []).length && !(pm || []).length) return '📞 No hay llamadas pendientes para hoy. 🎉'
      const ICP = { llamada: '📞', videollamada: '🎥', whatsapp: '💬', visita: '🚗' }
      let out = '📞 *LLAMADAS PENDIENTES — HOY Y ATRASADAS*\n'
      if ((pm || []).length) out += '\n*🤝 Prometieron para hoy*\n' + pm.map(v => '• ' + v.client_name + (v.client_phone ? ' (+' + v.client_phone + ')' : '') + ' — ' + (v.promesa || 'PROMETIÓ VOLVER') + ' · ' + (v.project?.name || '') + (v.encargado_name ? ' · ' + v.encargado_name.split(' ')[0] : '')).join('\n') + '\n'
      if ((ls || []).length) out += '\n*Prospectos (siguiente paso vencido u hoy)*\n' + ls.map(l => '• ' + (ICP[l.next_action_tipo] ? ICP[l.next_action_tipo] + ' ' : '') + (l.next_action_date < hoyC ? '⚠️ ' + ddmmE(l.next_action_date) + ' ' : (l.next_action_time ? String(l.next_action_time).slice(0, 5) + ' ' : '')) + (l.full_name || 'SIN NOMBRE') + ' (+' + soloDig(l.phone) + ') — ' + nombreProy(l.project_id) + (l.next_action ? ' · ' + String(l.next_action).slice(0, 50) : '') + (l.intentos_sin_respuesta ? ' · 📵×' + l.intentos_sin_respuesta : '')).join('\n') + '\n'
      if ((rc || []).length) out += '\n*Recontactos de visitas*\n' + rc.map(r => '• ' + (r.date < hoyC ? '⚠️ ' + ddmmE(r.date) + ' ' : '') + r.client_name + (r.client_phone ? ' (+' + r.client_phone + ')' : '') + ' — ' + (r.project?.name || '') + (r.encargado_name ? ' · ' + r.encargado_name.split(' ')[0] : '')).join('\n')
      return out
    }
    if (/leads?\s+sin\s+atender|^sin\s+atender$/.test(t)) {
      const sinP = q => q.or('is_test.is.null,is_test.eq.false')
      const filas = await Promise.all((proys || []).map(async p => ({ p: p.name,
        n: (await sinP(supabase.from('leads').select('id', { count: 'exact', head: true }).eq('project_id', p.id).eq('status', 'nuevo').is('ultimo_contacto_at', null))).count || 0 })))
      const { count: sinV } = await sinP(supabase.from('leads').select('id', { count: 'exact', head: true }).in('status', ABIERTOS_L).is('assigned_to', null))
      const { count: tot } = await sinP(supabase.from('leads').select('id', { count: 'exact', head: true }).eq('status', 'nuevo').is('ultimo_contacto_at', null))
      const { data: viejos } = await sinP(supabase.from('leads').select('full_name, created_at, project_id').eq('status', 'nuevo').is('ultimo_contacto_at', null)).order('created_at').limit(8)
      const sinProy = (tot || 0) - filas.reduce((s, x) => s + x.n, 0)
      return '🙋 *LEADS SIN ATENDER* (en "nuevo", nadie los contactó)\nTotal: *' + (tot || 0) + '*\n' + filas.filter(x => x.n).sort((a, b) => b.n - a.n).map(x => '• ' + x.p + ': ' + x.n).join('\n')
        + (sinProy > 0 ? '\n• Sin proyecto: ' + sinProy : '')
        + '\n\n👤 Sin vendedor asignado: *' + (sinV ?? 0) + '* (se reparten en Prospectos)'
        + ((viejos || []).length ? '\n\n⏳ *Los que más esperan*\n' + viejos.map(l => '• ' + (l.full_name || 'SIN NOMBRE') + (l.project_id ? ' — ' + nombreProy(l.project_id) : '') + ' · hace ' + Math.floor((Date.now() - new Date(l.created_at)) / 86400000) + ' días').join('\n') : '')
    }
    const mMor = t.match(/^morosos?\s+de\s+(.{3,})$/)
    if (mMor) {
      const pq = mMor[1].trim()
      const p = (proys || []).find(x => x.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(pq))
      if (!p) return '🔎 No encontré el proyecto *' + pq + '*. Proyectos: ' + (proys || []).map(x => x.name).join(', ')
      const { data: qs } = await supabase.from('installments').select('amount, amount_paid, due_date, sales!inner(status, client:clients!sales_client_id_fkey(full_name, phone), lot:lots!inner(mz, lt, project_id))')
        .neq('status', 'pagado').lt('due_date', hoyC).eq('sales.status', 'en_proceso').eq('sales.lot.project_id', p.id).limit(1000)
      if (!(qs || []).length) return '✅ *' + p.name + '*: nadie tiene cuotas vencidas.'
      const porC = {}
      for (const q of qs) {
        const k = (q.sales?.client?.full_name || 'SIN NOMBRE') + '|' + (q.sales?.lot ? q.sales.lot.mz + '-' + q.sales.lot.lt : '')
        const c = porC[k] = porC[k] || { n: 0, s: 0, desde: q.due_date, phone: q.sales?.client?.phone }
        c.n++; c.s += Number(q.amount || 0) - Number(q.amount_paid || 0); if (q.due_date < c.desde) c.desde = q.due_date
      }
      const lista = Object.entries(porC).sort((a, b) => b[1].s - a[1].s)
      const tot = lista.reduce((s, [, c]) => s + c.s, 0)
      return '⚠️ *MOROSOS DE ' + p.name + '*\n' + lista.length + ' cliente(s) · ' + qs.length + ' cuota(s) · *' + soles(Math.round(tot)) + '*\n\n'
        + lista.slice(0, 20).map(([k, c]) => { const [n, l] = k.split('|'); return '• ' + n + (l ? ' (' + l + ')' : '') + ': ' + c.n + ' cuota(s) · ' + soles(Math.round(c.s)) + ' · desde ' + ddmmE(c.desde) }).join('\n')
        + (lista.length > 20 ? '\n… y ' + (lista.length - 20) + ' más (ver Deudores en el panel)' : '')
        + (qs.length >= 1000 ? '\n⚠️ Hay más de 1000 cuotas vencidas: el total puede quedarse corto, revísalo en el panel.' : '')
    }

    // ---- BUSCAR UN LOTE: "lote V-1", "lote mz V lt 1" ----
    const mLote = t.match(/^lote\s+(?:mz\s*)?([a-z0-9]+)[\s\-.]*(?:lt\s*)?(\d+)\s*$/)
    if (mLote) {
      const mz = mLote[1].toUpperCase(), lt = mLote[2]
      const { data: lots } = await supabase.from('lots')
        .select('id, mz, lt, status, area_m2, total_price, project_id').ilike('mz', mz).eq('lt', lt)
      if (!lots || !lots.length) return '🔎 No encontré el lote *' + mz + '-' + lt + '*.' + PIE_COMANDO
      let out = ''
      for (const L of lots) {
        out += (out ? '\n\n' : '') + '📍 *LOTE ' + L.mz + '-' + L.lt + '* — ' + nombreProy(L.project_id)
        out += '\nEstado: *' + String(L.status || '-').toUpperCase() + '* · ' + (L.area_m2 || '-') + ' m² · ' + soles(L.total_price)
        const { data: ss } = await supabase.from('sales')
          .select('id, status, total_sale_price, sale_date, client:clients!sales_client_id_fkey(full_name, phone)')
          .eq('lot_id', L.id).order('sale_date', { ascending: false })
        const venta = (ss || []).find(s => s.status !== 'expropiado')
        if (!venta) { out += '\n_Sin venta registrada._'; continue }
        out += '\n👤 ' + (venta.client?.full_name || '-') + (venta.client?.phone ? ' (+' + venta.client.phone + ')' : '')
        const { data: qs } = await supabase.from('installments')
          .select('installment_number, due_date, amount, amount_paid, status').eq('sale_id', venta.id).order('installment_number')
        const hoyS = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)
        let pagado = 0, saldo = 0, nVenc = 0
        for (const q of (qs || [])) {
          pagado += Number(q.amount_paid || 0)
          const falta = Number(q.amount) - Number(q.amount_paid)
          if (falta > 2) { saldo += falta; if (q.due_date && q.due_date < hoyS) nVenc++ }
        }
        const prox = (qs || []).find(q => (Number(q.amount) - Number(q.amount_paid)) > 2 && q.due_date >= hoyS)
        out += '\n💰 Pagado ' + soles(pagado) + ' · Saldo *' + soles(saldo) + '* (' + (qs || []).length + ' cuotas)'
        if (nVenc) out += '\n⚠️ *' + nVenc + ' cuota(s) vencida(s)*'
        if (prox) out += '\n📅 Próxima: cuota ' + prox.installment_number + ' el ' + String(prox.due_date).split('-').reverse().join('/') + ' — ' + soles(Number(prox.amount) - Number(prox.amount_paid))
      }
      return out + PIE_COMANDO
    }

    // ---- BUSCAR UN CLIENTE: "cliente Percy", "cliente 12345678" ----
    const mCli = t.match(/^cliente\s+(.{3,})$/)
    if (mCli) {
      const q = mCli[1].trim()
      const { data: cs } = await supabase.from('clients')
        .select('id, full_name, doc_number, phone').or(`full_name.ilike.%${q}%,doc_number.ilike.%${q}%`).limit(5)
      if (!cs || !cs.length) return '🔎 No encontré ningún cliente con *' + q + '*.' + PIE_COMANDO
      let out = ''
      for (const c of cs) {
        out += (out ? '\n\n' : '') + '👤 *' + c.full_name + '*' + (c.doc_number ? ' · DNI ' + c.doc_number : '') + (c.phone ? ' · +' + c.phone : '')
        const { data: ss } = await supabase.from('sales')
          .select('id, status, lot:lots(mz, lt, project_id)').eq('client_id', c.id).neq('status', 'expropiado')
        if (!ss || !ss.length) { out += '\n_Sin lotes registrados._'; continue }
        for (const s of ss) {
          const { data: qs } = await supabase.from('installments')
            .select('due_date, amount, amount_paid').eq('sale_id', s.id)
          const hoyS = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)
          let saldo = 0, nVenc = 0
          for (const q2 of (qs || [])) { const f = Number(q2.amount) - Number(q2.amount_paid); if (f > 2) { saldo += f; if (q2.due_date && q2.due_date < hoyS) nVenc++ } }
          out += '\n  • Lote *' + (s.lot?.mz || '?') + '-' + (s.lot?.lt || '?') + '* (' + nombreProy(s.lot?.project_id) + ') — saldo ' + soles(saldo) + (nVenc ? ' · ⚠️ ' + nVenc + ' vencida(s)' : ' · al día ✅')
        }
      }
      return out + PIE_COMANDO
    }

    // PostgREST entrega como MAXIMO 1000 filas por pedido. Sin paginar, un
    // proyecto con 4,000 cuotas se lee a medias y el reporte miente con cara de
    // seguro (decia "41 ventas sin cronograma" cuando eran 9). El .order() no es
    // adorno: sin orden explicito las paginas no son estables y se saltan filas.
    const todasLasFilas = async (tabla, columnas, filtrar, orden = 'id') => {
      const out = []
      for (let desde = 0; ; desde += 1000) {
        let q = supabase.from(tabla).select(columnas).order(orden).range(desde, desde + 999)
        const { data, error } = await filtrar(q)
        if (error || !data || !data.length) break
        out.push(...data)
        if (data.length < 1000) break
      }
      return out
    }

    // ---- ESTADO DE LA MIGRACION, PROYECTO POR PROYECTO ----
    // Cuando se carga un proyecto nuevo (Neshuya, Pucallpa...) siempre quedan
    // huecos: contratos ilegibles, cronogramas que no se pudieron leer, pagos que
    // entraron a caja sin venta. Esto los cuenta para saber por donde seguir, en
    // vez de tener que abrir el panel lote por lote.
    if (/migracion|migraci[oó]n|carga de datos|estado de la carga|que falta cargar|qu[eé] falta cargar/.test(t)) {
      let out = '🏗️ *ESTADO DE LA MIGRACIÓN*'
      for (const p of (proys || [])) {
        const [{ data: lots }, { data: sales }] = await Promise.all([
          supabase.from('lots').select('id, status').eq('project_id', p.id).neq('status', 'eliminado'),
          supabase.from('sales').select('id, status, signed_contract_url, lot:lots!inner(mz, lt, project_id)').eq('lot.project_id', p.id).in('status', ['en_proceso', 'pagado']),
        ])
        if (!lots?.length && !sales?.length) continue
        const idsVenta = (sales || []).map(s => s.id)
        // las cuotas SI hay que traerlas todas (se necesita saber que venta tiene
        // cronograma); los pagos se cuentan en la base, que es mas barato
        const cuotas = idsVenta.length ? await todasLasFilas('installments', 'sale_id', q => q.in('sale_id', idsVenta)) : []
        const [{ count: nPagos }, { data: sinVenta }, { count: nSinDueno }] = await Promise.all([
          supabase.from('daily_income').select('id', { count: 'exact', head: true }).eq('project_id', p.id),
          supabase.from('daily_income').select('amount').eq('project_id', p.id).is('sale_id', null),
          supabase.from('daily_income').select('id', { count: 'exact', head: true }).eq('project_id', p.id).is('client_id', null),
        ])
        const conCrono = new Set(cuotas.map(c => c.sale_id))
        // una venta PAGADA sin cronograma no es un hueco: es una venta al contado.
        // El problema son las que siguen en proceso, porque a esas hay que cobrarles
        // y sin cronograma no hay cuota que cobrar.
        const sinCrono = (sales || []).filter(s => s.status === 'en_proceso' && !conCrono.has(s.id))
        const vendidos = (lots || []).filter(l => ['vendido', 'entregado'].includes(l.status)).length
        const sinContrato = (sales || []).filter(s => !s.signed_contract_url).length
        const sinDueno = { length: nSinDueno || 0 }
        const plataSuelta = (sinVenta || []).reduce((s, x) => s + Number(x.amount || 0), 0)

        const faltas = []
        if (vendidos > (sales || []).length) faltas.push('🏷️ ' + (vendidos - (sales || []).length) + ' lote(s) marcados vendidos *sin venta creada*')
        if (sinCrono.length) faltas.push('📅 ' + sinCrono.length + ' venta(s) *sin cronograma*: ' + sinCrono.slice(0, 6).map(s => s.lot.mz + '-' + s.lot.lt).join(', ') + (sinCrono.length > 6 ? '…' : ''))
        if ((sinVenta || []).length) faltas.push('💸 ' + sinVenta.length + ' pago(s) por ' + soles(plataSuelta) + ' *sin venta asociada*')
        if (sinDueno.length) faltas.push('❓ ' + sinDueno.length + ' pago(s) *sin cliente*: no salen en el estado de cuenta de nadie')
        if (sinContrato) faltas.push('📄 ' + sinContrato + ' venta(s) sin contrato firmado subido')

        out += '\n\n*' + p.name + '*'
        out += '\n   ' + (lots || []).length + ' lotes · ' + (sales || []).length + ' ventas · ' + cuotas.length + ' cuotas · ' + (nPagos || 0) + ' pagos'
        out += faltas.length ? '\n   ' + faltas.join('\n   ') : '\n   ✅ Sin pendientes de carga'
      }
      return out + PIE_COMANDO
    }

    // ---- VENTAS SIN CONTRATO FIRMADO ----
    if (/contrato/.test(t)) {
      const { data: ss } = await supabase.from('sales')
        .select('signed_contract_url, sale_date, client:clients!sales_client_id_fkey(full_name), lot:lots(mz, lt, project_id)')
        .in('status', ['en_proceso', 'pagado'])
      const sin = (ss || []).filter(s => !s.signed_contract_url)
      if (!sin.length) return '📄 *CONTRATOS*\n¡Todas las ventas tienen su contrato firmado! ✅' + PIE_COMANDO
      const porProy = {}
      for (const s of sin) { const k = nombreProy(s.lot?.project_id); (porProy[k] = porProy[k] || []).push(s) }
      let out = '📄 *VENTAS SIN CONTRATO FIRMADO*: ' + sin.length + ' de ' + (ss || []).length
      for (const [p, arr] of Object.entries(porProy)) {
        out += '\n\n*' + p + '* (' + arr.length + ')'
        out += '\n' + arr.slice(0, 12).map(s => '• ' + (s.lot?.mz || '?') + '-' + (s.lot?.lt || '?') + ' — ' + (s.client?.full_name || '-')).join('\n')
        if (arr.length > 12) out += '\n  …y ' + (arr.length - 12) + ' más'
      }
      return out + PIE_COMANDO
    }

    // B3 (2.3): el reporte semanal a pedido (lunes a domingo de esta semana, o la pasada si es lunes temprano)
    if (ger && /^\/?((reporte|resumen)\s+(de la\s+)?)?semana(l)?\b/.test(t)) {
      const hoyL = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
      const dw = new Date(hoyL + 'T12:00:00').getDay()
      const lun = masDias(hoyL, -((dw + 6) % 7)), desde = /pasada|anterior/.test(t) ? masDias(lun, -7) : lun
      const partes = await armarSemanal(desde, masDias(desde, 6) < hoyL ? masDias(desde, 6) : hoyL, opts.phone ? await visorDe(opts.phone) : { superuser: false, gerencia: true, secId: null })
      if (opts.phone) for (const p of partes.slice(0, -1)) await enviar(opts.phone, p, { tipo: 'secretaria', interno: true })
      return partes[partes.length - 1] + PIE_COMANDO
    }
    if (/resumen|reporte|dashboard|panorama|balance|como vamos|c[oó]mo vamos/.test(t)) {
      const hoy = secHoy(), mes = hoy.slice(0, 7)
      const [{ data: lots }, { data: sales }, { data: venc }, { data: gastos }, { data: vis }] = await Promise.all([
        supabase.from('lots').select('status, project_id').neq('status', 'eliminado'),
        supabase.from('sales').select('status, lot:lots(project_id)'),
        supabase.from('installments').select('amount, amount_paid, sale:sales!inner(status, lot:lots(project_id))').eq('status', 'vencido'),
        supabase.from('expenses').select('amount, issue_date, project_id').gte('issue_date', mes + '-01'),
        supabase.from('visits').select('date, time, client_name, project_id, project:projects(name)').eq('status', 'programada').gte('date', hoy).order('date').order('time').limit(20),
      ])
      // un balde por proyecto: el total de todo junto no dice a quien hay que apretar
      const B = {}
      const b = pid => (B[pid || '—'] ||= { disp: 0, vend: 0, proc: 0, pag: 0, vN: 0, vS: 0, gas: 0, vis: 0 })
      for (const l of (lots || [])) { const x = b(l.project_id); if (l.status === 'disponible') x.disp++; if (['vendido', 'entregado'].includes(l.status)) x.vend++ }
      for (const s of (sales || [])) { const x = b(s.lot?.project_id); if (s.status === 'en_proceso') x.proc++; if (s.status === 'pagado') x.pag++ }
      for (const q of (venc || [])) {
        if (q.sale?.status !== 'en_proceso') continue
        const d = Number(q.amount) - Number(q.amount_paid)
        if (d > 0.05) { const x = b(q.sale?.lot?.project_id); x.vN++; x.vS += d }
      }
      for (const g of (gastos || [])) if (String(g.issue_date || '').slice(0, 7) === mes) b(g.project_id).gas += Number(g.amount || 0)
      for (const v of (vis || [])) b(v.project_id).vis++

      let out = '📊 *RESUMEN — ' + hoy.split('-').reverse().join('/') + '*'
      const T = { vS: 0, vN: 0, gas: 0 }
      for (const [pid, x] of Object.entries(B).sort((a, c) => c[1].vS - a[1].vS)) {
        T.vS += x.vS; T.vN += x.vN; T.gas += x.gas
        out += '\n\n*' + nombreProy(pid) + '*'
        out += '\n   🏘️ ' + x.disp + ' disponibles · ' + x.vend + ' vendidos'
        out += '\n   💰 ' + x.proc + ' ventas en proceso · ' + x.pag + ' pagadas'
        if (x.vN) out += '\n   ⚠️ *' + x.vN + ' cuotas vencidas · ' + soles(x.vS) + '*'
        if (x.gas && ger) out += '\n   💸 Gastos del mes: ' + soles(x.gas)
        if (x.vis) out += '\n   📅 ' + x.vis + ' visita(s) programada(s)'
      }
      const prox = (vis || [])[0]
      out += '\n\n━━━━━━━━━━'
      out += '\n⚠️ Vencido total: *' + soles(T.vS) + '* (' + T.vN + ' cuotas)'
      if (ger) {
        // las comisiones no son de un proyecto sino del asesor: van aparte, al final
        const { data: coms } = await supabase.from('commissions').select('amount').eq('status', 'pendiente')
        const comTot = (coms || []).reduce((s, c) => s + Number(c.amount || 0), 0)
        out += '\n💼 Comisiones por cobrar: *' + soles(comTot) + '*'
        out += '\n💸 Gastos del mes: *' + soles(T.gas) + '*'
      }
      if (prox) out += '\n📅 Próxima visita: ' + String(prox.date).split('-').reverse().join('/') + ' ' + String(prox.time || '').slice(0, 5) + ' — ' + (prox.client_name || '') + ' (' + (prox.project?.name || '—') + ')'
      return out + PIE_COMANDO
    }

    if (/\blotes?\b|disponibl|disponibilidad/.test(t)) {
      let out = '🏘️ *LOTES DISPONIBLES*\n'
      for (const p of (proys || [])) {
        const { data: lots } = await supabase.from('lots').select('status, total_price').eq('project_id', p.id).neq('status', 'eliminado')
        if (!(lots || []).length) continue   // el consorcio general (sql/257) no tiene lotes
        const disp = (lots || []).filter(l => l.status === 'disponible')
        const precios = disp.map(l => Number(l.total_price)).filter(n => n > 0)
        out += '\n*' + p.name + '*: ' + disp.length + ' de ' + (lots || []).length + ' lotes'
        if (precios.length) out += '\n   desde ' + soles(Math.min(...precios)) + ' a ' + soles(Math.max(...precios))
      }
      return out + PIE_COMANDO
    }

    if (/comision/.test(t)) {
      const { data: coms } = await supabase.from('commissions')
        .select('amount, advisor:advisors(code, full_name), sale:sales(lot:lots(project_id))').eq('status', 'pendiente')
      if (!coms || !coms.length) return '💼 *COMISIONES POR COBRAR*\nNo hay comisiones pendientes.' + PIE_COMANDO
      const tot = coms.reduce((s, c) => s + Number(c.amount || 0), 0)
      // por proyecto, y dentro de cada uno por asesor: asi se sabe a quien se le
      // debe y de que proyecto salio esa venta
      const agg = {}
      for (const c of coms) {
        const pid = c.sale?.lot?.project_id || '—'
        const quien = c.advisor?.full_name || c.advisor?.code || '—'
        const a = (agg[pid] ||= { tot: 0, n: 0, por: {} })
        a.tot += Number(c.amount || 0); a.n++
        a.por[quien] = (a.por[quien] || 0) + Number(c.amount || 0)
      }
      let out = '💼 *COMISIONES POR COBRAR*'
      for (const [pid, a] of Object.entries(agg).sort((x, y) => y[1].tot - x[1].tot)) {
        out += '\n\n*' + nombreProy(pid) + '* — ' + soles(a.tot) + ' (' + a.n + ')'
        out += '\n' + Object.entries(a.por).sort((x, y) => y[1] - x[1]).map(([k, v]) => '   • ' + k + ': ' + soles(v)).join('\n')
      }
      out += '\n\n━━━━━━━━━━\n*TOTAL: ' + soles(tot) + '* en ' + coms.length + ' comisiones'
      return out + PIE_COMANDO
    }

    if (/gastos?\b/.test(t)) {
      const anio = new Date().toISOString().slice(0, 4)
      const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']
      const mesIdx = meses.findIndex(m => t.includes(m) || t.includes(m.slice(0, 4)))
      const { data: gastos } = await supabase.from('expenses').select('project_id, issue_date, amount').gte('issue_date', anio + '-01-01')
      let filas = (gastos || [])
      if (mesIdx >= 0) filas = filas.filter(g => String(g.issue_date || '').slice(5, 7) === String(mesIdx + 1).padStart(2, '0'))
      if (!filas.length) return '💸 *GASTOS ' + anio + (mesIdx >= 0 ? ' — ' + meses[mesIdx].toUpperCase() : '') + '*\nSin gastos registrados.' + PIE_COMANDO
      const agg = {}
      for (const g of filas) { const k = g.project_id + '|' + String(g.issue_date || '').slice(0, 7); agg[k] = (agg[k] || 0) + Number(g.amount || 0) }
      const totGen = filas.reduce((s, g) => s + Number(g.amount || 0), 0)
      let out = '💸 *GASTOS ' + anio + (mesIdx >= 0 ? ' — ' + meses[mesIdx].toUpperCase() : '') + '*\nTotal: *' + soles(totGen) + '*\n'
      out += Object.entries(agg).sort().map(([k, v]) => { const [pid, m] = k.split('|'); return '• ' + nombreProy(pid) + ' ' + m + ': ' + soles(v) }).join('\n')
      return out + PIE_COMANDO
    }

    if (/visitas?\b/.test(t)) {
      const hoy = secHoy()
      const { data: vis } = await supabase.from('visits').select('date, time, client_name, project:projects(name)')
        .eq('status', 'programada').gte('date', hoy).order('date').order('time').limit(15)
      if (!vis || !vis.length) return '📅 *VISITAS PROGRAMADAS*\nNo hay visitas próximas.' + PIE_COMANDO
      let out = '📅 *VISITAS PROGRAMADAS (' + vis.length + ')*\n'
      out += vis.map(v => '• ' + String(v.date).split('-').reverse().join('/') + ' ' + String(v.time || '').slice(0, 5) + ' · ' + (v.client_name || '—') + ' · ' + (v.project?.name || '—')).join('\n')
      return out + PIE_COMANDO
    }

    if (/vencid|moros|cobranza/.test(t)) {
      const { data: venc } = await supabase.from('installments')
        .select('amount, amount_paid, sale:sales!inner(status, lot:lots!inner(project_id))').eq('status', 'vencido')
      const agg = {}
      for (const q of (venc || [])) {
        if (q.sale?.status !== 'en_proceso') continue
        const pid = q.sale?.lot?.project_id; const d = Number(q.amount) - Number(q.amount_paid)
        if (d > 0.05) { if (!agg[pid]) agg[pid] = { n: 0, s: 0 }; agg[pid].n++; agg[pid].s += d }
      }
      const ks = Object.keys(agg)
      if (!ks.length) return '⚠️ *CUOTAS VENCIDAS*\nNo hay cuotas vencidas. 🎉' + PIE_COMANDO
      const totN = ks.reduce((s, k) => s + agg[k].n, 0), totS = ks.reduce((s, k) => s + agg[k].s, 0)
      let out = '⚠️ *CUOTAS VENCIDAS*\nTotal: *' + totN + ' cuotas · ' + soles(totS) + '*\n'
      out += ks.map(pid => '• ' + nombreProy(pid) + ': ' + agg[pid].n + ' cuotas · ' + soles(agg[pid].s)).join('\n')
      return out + PIE_COMANDO
    }

    if (/\bventas?\b|vendid/.test(t)) {
      const { data: sales } = await supabase.from('sales').select('status, lot:lots(project_id)')
      const by = {}; for (const s of (sales || [])) by[s.status] = (by[s.status] || 0) + 1
      let out = '🏷️ *VENTAS*\nEn proceso: *' + (by.en_proceso || 0) + '* · Pagadas: *' + (by.pagado || 0) + '*' + (by.expropiado ? ' · Expropiadas: ' + by.expropiado : '')
      return out + PIE_COMANDO
    }
    if (/ingres|recaud|cobrado|caja/.test(t)) {
      const mes = new Date().toISOString().slice(0, 7)
      const { data: ing } = await supabase.from('daily_income').select('amount, date').gte('date', mes + '-01')
      const totMes = (ing || []).filter(x => String(x.date || '').slice(0, 7) === mes).reduce((s, x) => s + Number(x.amount || 0), 0)
      return '💵 *INGRESOS DEL MES (' + mes + ')*\nTotal recaudado: *' + soles(totMes) + '* en ' + (ing || []).length + ' pagos.' + PIE_COMANDO
    }
    if (/separacion|separad|apartad/.test(t)) {
      const { data: seps } = await supabase.from('separations')
        .select('amount, expiration_date, lot:lots(project_id)').eq('status', 'vigente')
      if (!seps || !seps.length) return '📝 *SEPARACIONES VIGENTES*\nNo hay lotes apartados.' + PIE_COMANDO
      const hoyS = secHoy()
      const agg = {}
      let tot = 0
      for (const s of seps) {
        const a = (agg[s.lot?.project_id || '—'] ||= { s: 0, n: 0, por_vencer: 0 })
        a.s += Number(s.amount || 0); a.n++; tot += Number(s.amount || 0)
        if (String(s.expiration_date || '') < hoyS) a.por_vencer++
      }
      let out = '📝 *SEPARACIONES VIGENTES*'
      for (const [pid, a] of Object.entries(agg).sort((x, y) => y[1].n - x[1].n)) {
        out += '\n\n*' + nombreProy(pid) + '*\n   ' + a.n + ' separaciones · ' + soles(a.s)
        if (a.por_vencer) out += '\n   🔒 ' + a.por_vencer + ' ya vencida(s), el lote queda bloqueado'
      }
      out += '\n\n━━━━━━━━━━\n*TOTAL: ' + seps.length + ' separaciones · ' + soles(tot) + '*'
      return out + PIE_COMANDO
    }
    if (/\bclientes?\b|comprador/.test(t)) {
      // por proyecto: un cliente puede tener lotes en varios, se cuenta en cada uno
      const { data: vs } = await supabase.from('sales')
        .select('client_id, lot:lots(project_id)').in('status', ['en_proceso', 'pagado'])
      const agg = {}
      for (const v of (vs || [])) {
        const pid = v.lot?.project_id || '—'
        ;(agg[pid] ||= new Set()).add(v.client_id)
      }
      const { count } = await supabase.from('clients').select('doc_number', { count: 'exact', head: true })
      let out = '👥 *CLIENTES CON LOTE*'
      for (const [pid, set] of Object.entries(agg).sort((x, y) => y[1].size - x[1].size))
        out += '\n\n*' + nombreProy(pid) + '*: ' + set.size + ' clientes'
      out += '\n\n━━━━━━━━━━\n*' + (count || 0) + '* registrados en total (incluye leads y separaciones)'
      return out + PIE_COMANDO
    }
    if (/cartera|deuda total|por cobrar|saldo total/.test(t)) {
      const { data: ins } = await supabase.from('installments')
        .select('amount, amount_paid, due_date, sale:sales!inner(status, lot:lots(project_id))').neq('status', 'pagado')
      const hoyC = secHoy()
      const agg = {}
      let tot = 0, n = 0
      for (const q of (ins || [])) {
        if (q.sale?.status !== 'en_proceso') continue
        const d = Number(q.amount) - Number(q.amount_paid)
        if (d <= 0.05) continue
        const a = (agg[q.sale?.lot?.project_id || '—'] ||= { s: 0, n: 0, vs: 0, vn: 0 })
        a.s += d; a.n++; tot += d; n++
        if (String(q.due_date || '') < hoyC) { a.vs += d; a.vn++ }   // ya vencida
      }
      if (!n) return '📊 *CARTERA POR COBRAR*\nNo hay saldo pendiente. ✅' + PIE_COMANDO
      let out = '📊 *CARTERA POR COBRAR*'
      for (const [pid, a] of Object.entries(agg).sort((x, y) => y[1].s - x[1].s)) {
        out += '\n\n*' + nombreProy(pid) + '*'
        out += '\n   Por cobrar: *' + soles(a.s) + '* en ' + a.n + ' cuotas'
        if (a.vn) out += '\n   ⚠️ Vencido: *' + soles(a.vs) + '* en ' + a.vn + ' cuotas'
      }
      out += '\n\n━━━━━━━━━━\n*TOTAL: ' + soles(tot) + '* · ' + n + ' cuotas'
      return out + PIE_COMANDO
    }
    if (/pipeline|\bleads?\b|prospecto|kanban/.test(t)) {
      const { data: lds } = await supabase.from('leads').select('status, project_id')
      if (!lds || !lds.length) return '📇 *PIPELINE DE LEADS*\nSin leads.' + PIE_COMANDO
      const orden = ['nuevo', 'contactado', 'interesado', 'visita_agendada', 'negociacion', 'ganado', 'perdido']
      const agg = {}
      for (const l of lds) { const a = (agg[l.project_id || '—'] ||= {}); a[l.status] = (a[l.status] || 0) + 1 }
      let out = '📇 *PIPELINE DE LEADS*'
      for (const [pid, by] of Object.entries(agg).sort((x, y) => Object.values(y[1]).reduce((s, v) => s + v, 0) - Object.values(x[1]).reduce((s, v) => s + v, 0))) {
        const tot = Object.values(by).reduce((s, v) => s + v, 0)
        out += '\n\n*' + (pid === '—' ? 'SIN PROYECTO ASIGNADO' : nombreProy(pid)) + '* (' + tot + ')'
        out += '\n' + orden.filter(k => by[k]).map(k => '   • ' + k.toUpperCase().replace('_', ' ') + ': ' + by[k]).join('\n')
      }
      return out + PIE_COMANDO
    }
    if (/pagos de hoy|ingresos de hoy|recaudado hoy/.test(t)) {
      const hoy = secHoy()
      const { data: ing } = await supabase.from('daily_income').select('amount, date').eq('date', hoy)
      return '💵 *PAGOS DE HOY*\n' + (ing || []).length + ' pagos · ' + soles((ing || []).reduce((s, x) => s + Number(x.amount || 0), 0)) + '.' + PIE_COMANDO
    }
    if (/entregad/.test(t)) {
      const { data: lots } = await supabase.from('lots').select('status').neq('status', 'eliminado')
      return '🏡 *LOTES ENTREGADOS*\nTotal entregados: *' + (lots || []).filter(l => l.status === 'entregado').length + '*.' + PIE_COMANDO
    }
    if (/top asesor|mejor asesor|ranking asesor/.test(t)) {
      const { data: coms } = await supabase.from('commissions').select('amount, advisor:advisors(code, full_name)').eq('status', 'pendiente')
      const by = {}; for (const c of (coms || [])) { const k = c.advisor?.full_name || c.advisor?.code || '—'; by[k] = (by[k] || 0) + Number(c.amount || 0) }
      const arr = Object.entries(by).sort((a, b) => b[1] - a[1])
      if (!arr.length) return '🏆 *TOP ASESOR*\nSin comisiones pendientes.' + PIE_COMANDO
      return '🏆 *TOP ASESOR (comisiones por cobrar)*\n' + arr.slice(0, 5).map(([k, val], i) => (i + 1) + '. ' + k + ': ' + soles(val)).join('\n') + PIE_COMANDO
    }
    if (/pendientes|tareas pend|checklist/.test(t)) {
      const hoyL = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
      let qTk = supabase.from('secretary_tasks').select('title, time, secretary_id, creada_por_sec, visibilidad, visible_para, secretary:secretaries!secretary_tasks_secretary_id_fkey(full_name)').eq('date', hoyL).in('status', ['pendiente', 'en_proceso']).neq('cancelada', true).order('time')
      // quien no es gerencia ve solo lo suyo (la agenda de los demás no es de su incumbencia)
      if (!ger) {
        const p9 = String(opts.phone || '').replace(/\D/g, '').slice(-9)
        const { data: yo } = p9.length === 9 ? await supabase.from('secretaries').select('id').ilike('phone', '%' + p9).limit(1) : { data: [] }
        if (!yo || !yo.length) return '📋 No figuras en Tareas del equipo, así que no tengo pendientes tuyos.'
        qTk = qTk.eq('secretary_id', yo[0].id)
      }
      let { data: tk } = await qTk
      // gerencia: también respeta la privacidad de cada tarea (el superusuario ve todo)
      if (ger && opts.phone) { const v = await visorDe(opts.phone); tk = (tk || []).filter(x => puedeVerTarea(x, v)) }
      if (!tk || !tk.length) return '📋 *PENDIENTES DE HOY*\nNo hay tareas pendientes. 🎉' + PIE_COMANDO
      const bySec = {}; for (const x of tk) { const k = x.secretary?.full_name || '—'; (bySec[k] = bySec[k] || []).push(x) }
      let out = '📋 *PENDIENTES DE HOY*\n'
      for (const [k, arr] of Object.entries(bySec)) out += '\n*' + k + '*:\n' + arr.map(x => '• ' + (x.time ? String(x.time).slice(0, 5) + ' ' : '') + x.title).join('\n') + '\n'
      return out + PIE_COMANDO
    }
    if (/cumplimiento|cumplieron|productividad|reporte sec/.test(t)) {
      const hoyL = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
      const { data: tk } = await supabase.from('secretary_tasks').select('status, secretary:secretaries!secretary_tasks_secretary_id_fkey(full_name)').eq('date', hoyL)
      if (!tk || !tk.length) return '📊 *CUMPLIMIENTO DE HOY*\nSin tareas registradas hoy.' + PIE_COMANDO
      const bySec = {}; for (const x of tk) { const k = x.secretary?.full_name || '—'; const s = bySec[k] = bySec[k] || { h: 0, t: 0 }; s.t++; if (x.status === 'hecha') s.h++ }
      let out = '📊 *CUMPLIMIENTO DE HOY*\n'
      for (const [k, s] of Object.entries(bySec)) out += '• ' + k + ': ' + s.h + '/' + s.t + ' (' + Math.round(s.h / s.t * 100) + '%)\n'
      return out + PIE_COMANDO
    }

    return null
  } catch (e) { log('COMANDO ERROR:', String(e.message || e)); return null }
}

// Atiende a gerencia/admin: primero intenta un comando gratis; si no, usa la IA (con costo).
async function atenderInterno(jid, phone, texto, quien) {
  const cmd = await comandoDirecto(texto, { phone })
  if (cmd) { await enviar(jid, cmd, { tipo: 'interno' }); log('COMANDO DIRECTO (gratis) a', quien, phone); return true }
  if (pareceConsulta(texto)) return await responderInternoIA(jid, phone, texto, quien)
  return false
}

// Crea una tarea para una secretaria a partir de "<nombre> <fecha/hora> <descripción>".
async function crearTareaSec(jid, resto) {
  const mt = String(resto).match(/^\s*(\S+)\s+([\s\S]+)/)
  if (!mt) { await enviar(jid, '❌ Usa: <palabra> <secretaria> <fecha/hora> <descripción>', { tipo: 'aviso_admin' }); return true }
  const { data: cands } = await supabase.from('secretaries').select('*').ilike('full_name', '%' + mt[1] + '%').eq('active', true).limit(1)
  const sec = (cands || [])[0]
  if (!sec) { await enviar(jid, '❌ No encontré a la secretaria "' + mt[1] + '".', { tipo: 'aviso_admin' }); return true }
  const fh = parseFechaHora(mt[2])
  let titulo = mt[2]
  if (fh.matchFecha) titulo = titulo.replace(new RegExp(fh.matchFecha.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
  if (fh.matchHora) titulo = titulo.replace(new RegExp(fh.matchHora.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
  titulo = titulo.replace(/\s+/g, ' ').replace(/^[,\s\-:]+|[,\s\-:]+$/g, '').trim()
  if (!titulo) { await enviar(jid, '❌ Falta la descripción de la tarea.', { tipo: 'aviso_admin' }); return true }
  const fecha = fh.date || secHoy()
  // A6 (28 nov 2026): queda quién la asignó; si es para otra persona, el agente le avisa y pide acuse
  const yo = await fichaPorTelefono(jid)
  const { error } = await supabase.from('secretary_tasks').insert({ secretary_id: sec.id, title: titulo.toUpperCase(), date: fecha, time: fh.time, slot: slotDeHora(fh.time),
    creada_por_sec: yo?.id || null, creada_por_nombre: yo?.full_name || 'GERENCIA (TELEGRAM)', category: yo?.tipo === 'gerencia' ? 'gerencia' : 'administrativa' })
  await enviar(jid, error ? '❌ ERROR: ' + error.message : '✅ Tarea creada para *' + sec.full_name + '*: ' + titulo.toUpperCase() + ' — ' + fmtFechaEs(fecha) + (fh.time ? ' a las ' + fh.time : ''), { tipo: 'aviso_admin' })
  return true
}
// Reprograma una tarea existente: "<nombre_sec> <parte del título> <nueva fecha/hora>".
async function reprogramarTareaSec(jid, resto) {
  const mt = String(resto).match(/^\s*(\S+)\s+([\s\S]+)/)
  if (!mt) { await enviar(jid, '❌ Usa: <palabra> <secretaria> <parte del título> <nueva fecha/hora>', { tipo: 'aviso_admin' }); return true }
  const { data: cands } = await supabase.from('secretaries').select('*').ilike('full_name', '%' + mt[1] + '%').eq('active', true).limit(1)
  const sec = (cands || [])[0]
  if (!sec) { await enviar(jid, '❌ No encontré a la secretaria "' + mt[1] + '".', { tipo: 'aviso_admin' }); return true }
  const fh = parseFechaHora(mt[2])
  if (!fh.date && !fh.time) { await enviar(jid, '❌ No entendí la nueva fecha/hora.', { tipo: 'aviso_admin' }); return true }
  let filtro = mt[2]
  if (fh.matchFecha) filtro = filtro.replace(new RegExp(fh.matchFecha.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
  if (fh.matchHora) filtro = filtro.replace(new RegExp(fh.matchHora.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
  filtro = filtro.replace(/\s+/g, ' ').trim().toUpperCase()
  const hoy = secHoy()
  const { data: tasks } = await supabase.from('secretary_tasks').select('*').eq('secretary_id', sec.id).gte('date', hoy).neq('status', 'hecha').order('date')
  const tarea = (tasks || []).find(t => filtro && String(t.title || '').toUpperCase().includes(filtro)) || (tasks || [])[0]
  if (!tarea) { await enviar(jid, '❌ ' + sec.full_name + ' no tiene esa tarea pendiente.', { tipo: 'aviso_admin' }); return true }
  const nd = fh.date || tarea.date
  await supabase.from('secretary_tasks').update({ date: nd, time: fh.time || tarea.time, slot: fh.time ? slotDeHora(fh.time) : tarea.slot, status: 'pendiente', ask_index: null, asked_at: null, reminded_at: null, answered_at: null, notified_at: null }).eq('id', tarea.id)
  await enviar(jid, '🔄 Reprogramada la tarea de *' + sec.full_name + '*: "' + tarea.title + '" para el ' + fmtFechaEs(nd) + (fh.time ? ' a las ' + fh.time : ''), { tipo: 'aviso_admin' })
  return true
}
// devuelve el texto tras la palabra clave (si el mensaje EMPIEZA con alguna), o null
function restoTrasClave(texto, claves) {
  const t = String(texto || '')
  for (const k of String(claves || '').split(',').map(x => x.trim()).filter(Boolean)) {
    const re = new RegExp('^\\s*' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b\\s*', 'i')
    if (re.test(t)) return t.replace(re, '').trim()
  }
  return null
}

// Comandos privilegiados (ADMIN y GERENCIA): "tarea <nombre> <fecha> <desc>" (palabra fija de fábrica).
async function comandosPrivilegiados(jid, phone, texto) {
  const mt = String(texto).match(/^\s*tarea\s+([\s\S]+)/i)
  if (mt) return await crearTareaSec(jid, mt[1])
  return false
}

// Comandos configurables de GERENCIA (bot_brains 'gerencia_cmd' = JSON):
// [{ claves, tipo:"consulta"|"texto"|"accion", consulta, texto, accion:"crear_tarea"|"reprogramar_tarea" }]
async function comandosGerencia(jid, phone, texto) {
  const cmds = parseJSON(await brain('gerencia_cmd'))
  if (!Array.isArray(cmds) || !cmds.length) return false
  // 1) ACCIONES: deben ir al inicio del mensaje ("<palabra> <argumentos>")
  for (const c of cmds) {
    if (c.tipo === 'accion') {
      const resto = restoTrasClave(texto, c.claves)
      if (resto !== null) return c.accion === 'reprogramar_tarea' ? await reprogramarTareaSec(jid, resto) : await crearTareaSec(jid, resto)
    }
  }
  // 2) CONSULTA / TEXTO: por coincidencia de palabra clave en cualquier parte
  const cmd = cmds.find(c => c.tipo !== 'accion' && matchClaves(c.claves, texto))
  if (!cmd) return false
  if (cmd.tipo === 'texto') { await enviar(jid, String(cmd.texto || '').trim() || '—', { tipo: 'interno' }); return true }
  const resp = await comandoDirecto(cmd.consulta || '')
  if (resp) { await enviar(jid, resp, { tipo: 'interno' }); return true }
  return false
}


async function enviar(phone, texto, meta = {}) {
  // meta.prueba: el agente de ventas dice explícitamente si es prueba (el teléfono
  // de la prueba) o real (false). Escribe con pausas largas: si dependiera de la
  // variable global, una prueba en paralelo se tragaría un mensaje real.
  const PRUEBA = meta.prueba !== undefined ? meta.prueba : TEST_ACTIVE
  // sesion por la que sale: la del chat > la del proyecto (meta.project_id) > corporativa
  const S = PRUEBA ? null : await sesionPara(phone, meta)
  // pausa natural entre mensajes del flujo (configurable), tanto en real como en la consola de prueba
  if (['lead_flujo', 'ia', 'auto_cliente'].includes(meta.tipo || '')) {
    if (!PRUEBA && S && S.sock) { try { await S.sock.sendPresenceUpdate('composing', String(phone).includes('@') ? String(phone) : jidDe(phone)) } catch (e) {} }
    await espera(PAUSA_MS)
  }
  // MODO PRUEBA: capturar todo bajo el teléfono de la sesión, sin tocar WhatsApp real.
  if (PRUEBA) {
    const rp = String(phone).includes('@') ? telDeJid(String(phone)) : String(phone).replace(/\D/g, '')
    const esSesion = rp.slice(-9) === String(PRUEBA).slice(-9)
    // la prueba también dice la verdad sobre Telegram: sin vincular, no le llega (y el aviso va al dueño)
    if (!esSesion && meta.soloTelegram && !(TGREG && await TGREG.chatDe(rp))) return false
    const body = esSesion ? texto : '📨 (aviso interno' + (meta.soloTelegram ? ' por Telegram' : '') + ' → +' + rp + '):\n' + texto
    await supabase.from('scheduled_messages').insert({
      recipient_phone: PRUEBA, body, tipo: 'test_' + (meta.tipo || 'msj'),
      lead_id: meta.lead_id || null, client_id: meta.client_id || null,
      scheduled_for: new Date().toISOString(), status: 'enviado', sent_at: new Date().toISOString(),
    })
    return true
  }
  if (process.env.SIMULACRO === '1') {
    const dig = String(phone).includes('@') ? telDeJid(String(phone)) : String(phone)
    log('[SIM] ' + dig + ' | ' + (meta.tipo || 'msj') + ' | ' + String(texto).replace(/\n+/g, ' ⏎ '))
    return true
  }
  // ---- CANAL INTERNO POR TELEGRAM ----
  // Si la persona (secretaria, gerencia, asesor, admin) tiene su Telegram vinculado,
  // sus avisos salen por ahí: gratis, sin gastar reputación del número y sin depender
  // de que WhatsApp esté conectado. Los clientes y leads NO pasan por aquí (no están
  // vinculados), así que su experiencia no cambia.
  // ...pero SOLO los avisos que el sistema INICIA (pases de lista, recordatorios,
  // reportes). Una respuesta a algo que la persona acaba de escribir por WhatsApp
  // vuelve por WhatsApp: contestar por otro canal desconcierta, y probando el bot
  // desde un número del equipo parece que no respondió.
  {
    const conversacional = meta.canal === 'whatsapp' || ['lead_flujo', 'ia', 'ia_ventas', 'auto_cliente'].includes(meta.tipo || '')
    const digTg = conversacional ? '' : (String(phone).includes('@') ? telDeJid(String(phone)) : String(phone).replace(/\D/g, ''))
    const chat = (TGREG && digTg) ? await TGREG.chatDe(digTg) : null
    if (chat) {
      // meta.botones: [[{ t, url }]] (p. ej. "✍ FIRMAR AHORA"); si Telegram no lo acepta, sale sin botón
      let ok = meta.botones ? !!(await TG.tgEnviarBotones(chat, texto, meta.botones)) : false
      if (!ok) ok = await TG.tgEnviar(chat, texto)
      await supabase.from('scheduled_messages').insert({
        recipient_phone: digTg, body: meta.registro ?? texto, tipo: meta.tipo || 'manual',
        installment_id: meta.installment_id || null, client_id: meta.client_id || null,
        lead_id: meta.lead_id || null, sale_id: meta.sale_id || null,
        scheduled_for: new Date().toISOString(),
        status: ok ? 'enviado' : 'fallido', sent_at: ok ? new Date().toISOString() : null,
        last_error: ok ? null : 'no se pudo entregar por Telegram',
      })
      log((ok ? 'TELEGRAM ✔' : 'TELEGRAM ✗') + ' [' + (meta.tipo || 'msj') + '] a', digTg)
      return ok
    }
    // Avisos que van SOLO por Telegram (los del agente de ventas al asesor): si la persona
    // no vinculó su Telegram, no salen por el WhatsApp del proyecto. Quien llama decide.
    if (meta.soloTelegram) { log('SOLO TELEGRAM: +' + (digTg || phone) + ' no tiene Telegram vinculado, no se envía [' + (meta.tipo || 'msj') + ']'); return false }
    // 27 nov 2026 (decisión del dueño): TODO el seguimiento interno va SOLO por Telegram.
    // Quien no vinculó su Telegram no recibe estos avisos por el WhatsApp de clientes: los
    // ve en el panel. Antes caían por WhatsApp y su respuesta el bot la tomaba como un lead.
    if (meta.interno && !conversacional && await seguimientoEnTelegram()) {
      log('SOLO TELEGRAM (seguimiento): +' + (digTg || phone) + ' no tiene Telegram vinculado, no se envía [' + (meta.tipo || 'msj') + ']')
      await supabase.from('scheduled_messages').insert({
        recipient_phone: digTg || String(phone).replace(/\D/g, ''), body: meta.registro ?? texto, tipo: meta.tipo || 'manual',
        scheduled_for: new Date().toISOString(), status: 'fallido', last_error: 'sin Telegram vinculado (el seguimiento va solo por Telegram)',
      }).then(() => {}, () => {})
      return false
    }
  }
  if (!S || !S.sock) { log('SIN SESION DE WHATSAPP CONECTADA, no se envia a', phone); espejo('⛔ SIN SESIÓN de WhatsApp: no se pudo enviar a +' + phone); return false }
  if (new Date().toDateString() !== diaActual) { diaActual = new Date().toDateString(); enviadosHoy = 0; for (const x of SESSIONS.values()) x.enviados = 0 }
  // ---- TOPE DIARIO ----
  // El tope existe para no quemar el chip mandando mensajes que NADIE pidio (una
  // cobranza masiva a 200 numeros es lo que hace que WhatsApp banee). Pero antes
  // contaba TODO por igual, y un solo lead consume ~30 mensajes: con el tope en
  // 40, el bot se quedaba mudo A MEDIA CONVERSACION despues del primer lead, sin
  // avisar a nadie. Contestarle a alguien que TE ESCRIBIO no tiene ese riesgo, asi
  // que esas respuestas ya no cuentan contra el tope.
  const CONVERSACION = ['lead_flujo', 'ia', 'ia_ventas', 'auto_cliente', 'redirige_cobranza', 'manual', 'aviso_admin', 'reporte', 'secretaria', 'interno']
  const cuentaParaTope = !CONVERSACION.includes(meta.tipo || '')
  if (cuentaParaTope && (S.enviados || 0) >= MAX_DIA && process.env.SIMULACRO !== '1') {
    log('TOPE DIARIO ALCANZADO en', S.row.label || 'PRINCIPAL', ', no se envia a', phone)
    espejo('⛔ TOPE DIARIO alcanzado: no salió el mensaje a +' + phone)
    // que no vuelva a pasar en silencio: se avisa UNA vez al dia
    try {
      const hoyTope = new Date().toISOString().slice(0, 10)
      if ((await ajuste('aviso_tope', '')) !== hoyTope) {
        await setAjuste('aviso_tope', hoyTope)
        if (ADMIN) enviar(ADMIN, '🛑 *TOPE DIARIO ALCANZADO* (' + MAX_DIA + ' envíos masivos) en ' + (S.row.label || 'PRINCIPAL')
          + '.\n\nLas respuestas a quien escribe SIGUEN saliendo normal; lo que se frena son los envíos masivos (cobranza y recordatorios).'
          + '\n\nPara subirlo: MAX_ENVIOS_DIA en el .env del droplet.', { tipo: 'reporte' })
      }
    } catch {}
    return false
  }
  const soloDig = String(phone).includes('@') ? telDeJid(String(phone)) : String(phone).replace(/\D/g, '')
  if (!ADMIN || soloDig !== String(ADMIN)) {
    const tnumEnv = await tipoNumero(soloDig)
    if (tnumEnv === 'silencio') { log('SILENCIO TOTAL, no se envia a', soloDig); return false }
    if (tnumEnv === 'desactivado' && !['secretaria', 'aviso_admin', 'reporte'].includes(meta.tipo || '')) { log('NUMERO ADMINISTRATIVO: solo avisos internos, no se envia a', soloDig); return false }
  }
  const destJid = String(phone).includes('@') ? String(phone) : jidDe(phone)
  try {
    const enviado = await S.sock.sendMessage(destJid, { text: texto })
    guardarMsg(enviado)
    // por la API de Meta, el id del mensaje: con él, el webhook marca si llegó o falló
    // (fuera de las 24 h Meta responde OK y después lo rechaza: 131047). 19 dic 2026.
    const wamid = S.sock.api && enviado?.key?.id && !String(enviado.key.id).startsWith('api-') ? enviado.key.id : null
    // meta.registro: lo que queda guardado en vez del texto (los códigos no se guardan legibles)
    const paraRegistro = meta.registro ?? texto
    espejo(['📤 *a +' + String(phone).replace(/\D/g, '') + '* [' + (meta.tipo || 'msj') + ']', String(paraRegistro).slice(0, 160)].join('\n'))
    // el contador solo sube con lo que cuenta para el tope: si sumara tambien las
    // respuestas del flujo, un par de leads volverian a dejar al chip sin cupo
    enviadosHoy++
    if (cuentaParaTope) S.enviados = (S.enviados || 0) + 1
    await supabase.from('scheduled_messages').insert({
      recipient_phone: String(phone).includes('@') ? telDeJid(String(phone)) : String(phone), body: paraRegistro, tipo: meta.tipo || 'manual',
      installment_id: meta.installment_id || null, client_id: meta.client_id || null,
      lead_id: meta.lead_id || null, sale_id: meta.sale_id || null, session_id: sesId(S),
      scheduled_for: new Date().toISOString(),
      status: 'enviado', sent_at: new Date().toISOString(),
      ...(wamid ? { wa_msg_id: wamid } : {}),
    })
    log('ENVIADO [' + (meta.tipo || 'msj') + '] a', phone, 'por', S.row.label || 'PRINCIPAL')
    return true
  } catch (e) {
    log('ERROR enviando a', phone, e.message)
    await supabase.from('scheduled_messages').insert({
      recipient_phone: String(phone).includes('@') ? telDeJid(String(phone)) : String(phone), body: meta.registro ?? texto, tipo: meta.tipo || 'manual',
      scheduled_for: new Date().toISOString(), status: 'fallido', last_error: e.message,
    })
    return false
  }
}

// 19 dic 2026: aviso INTERNO por WhatsApp con PLANTILLA (solo modo API). El 960 no deja
// mandar texto libre a quien no le escribió en las últimas 24 h (la socia nunca le
// escribe): para que le llegue, va la plantilla aprobada por Meta. Queda en
// scheduled_messages con el id de Meta, así el webhook marca si llegó, la leyó o falló.
async function plantillaInterna(tel, nombre, params, { tipo = 'aviso_admin', registro = '', imagen = null, lead_id = null } = {}) {
  const to = String(tel || '').replace(/\D/g, '')
  if (!WAAPI || to.length < 11) return { ok: false, error: 'sin API de WhatsApp o sin celular' }
  if (process.env.SIMULACRO === '1') { log('[SIM] ' + to + ' | plantilla ' + nombre + ' | ' + params.join(' · ')); return { ok: true } }
  let wamid = null, error = null
  try {
    const idioma = process.env.WA_PLANTILLA_IDIOMA || 'es'
    const r = imagen ? await WAAPI.enviarPlantillaFoto(to, nombre, params, imagen, idioma) : await WAAPI.enviarPlantilla(to, nombre, params, idioma)
    wamid = r?.messages?.[0]?.id || null
  } catch (e) { error = String(e.message || e).slice(0, 300) }
  const ahora = new Date().toISOString()
  await supabase.from('scheduled_messages').insert({
    recipient_phone: to, body: registro || ('[plantilla ' + nombre + '] ' + params.join(' · ')), tipo,
    scheduled_for: ahora, status: error ? 'fallido' : 'enviado', sent_at: error ? null : ahora,
    last_error: error, ...(wamid ? { wa_msg_id: wamid } : {}), ...(lead_id ? { lead_id } : {}),
  }).then(() => {}, () => {})
  return { ok: !error, error }
}

// ---------- MODULO 1: COBRANZA (4 NIVELES) ----------
// NIVEL A (al dia):            avisos a 5 y 3 dias antes, y el MISMO dia del vencimiento.
// NIVEL A-INSISTENCIA (1 venc): re-aviso a los 2 y 4 dias de vencida; luego pasa a GESTION HUMANA (alerta al admin).
// NIVEL B (2 vencidas):        recordatorio cada 3 dias hasta que se desactive del panel.
// NIVEL C (3+ vencidas):       mensaje severo cada 3 dias: comunicarse urgente, riesgo conforme a contrato (expropiacion/resolucion).
// El interruptor por venta es sales.auto_cobranza (se apaga desde el Mapa de lotes).

const diasEntre = (a, b) => Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000)

async function yaAvisado({ installment_id, sale_id, tipo, dias }) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString()
  let q = supabase.from('scheduled_messages').select('id').eq('tipo', tipo).eq('status', 'enviado').gte('sent_at', desde).limit(1)
  if (installment_id) q = q.eq('installment_id', installment_id)
  if (sale_id) q = q.eq('sale_id', sale_id)
  const { data } = await q
  return (data || []).length > 0
}

let CEREBRO_COB = ''
function seccionDe(md, tag) {
  if (!md) return null
  const partes = ('\n' + md).split(/\n##[ \t]*/)
  for (let i = 1; i < partes.length; i++) {
    const p = partes[i]
    const nl = p.indexOf('\n')
    if (nl < 0) continue
    const head = p.slice(0, nl).trim().split(/[\s(]+/)[0].toUpperCase()
    if (head === String(tag).toUpperCase()) { const cuerpo = p.slice(nl + 1).trim(); if (cuerpo) return cuerpo }
  }
  return null
}
function tpl(tag, vars) {
  let s = seccionDe(CEREBRO_COB, tag)
  if (!s) return null
  for (const [k, v] of Object.entries(vars)) s = s.split('{' + k + '}').join(v)
  return s
}
function msjA(nombre, lote, proy, q, deuda, cuando) {
  const p = tpl(cuando, { nombre, lote, proyecto: proy, cuota: q.installment_number, monto: soles(deuda), fecha: q.due_date })
  if (p) return p
  const base = `Hola ${nombre} 👋 le saludamos de *Urbis Group* — proyecto *${proy}*.\n\n`
  if (cuando === 'A5') return base + `Le recordamos con anticipación que su cuota N° ${q.installment_number} del lote *${lote}* por *${soles(deuda)}* vence en 5 días, el *${q.due_date}*. ¡Gracias por mantenerse al día! 🙌`
  if (cuando === 'A3') return base + `Su cuota N° ${q.installment_number} del lote *${lote}* por *${soles(deuda)}* vence en 3 días, el *${q.due_date}*. Puede pagar por transferencia o depósito. 🙌`
  return base + `*Hoy vence* su cuota N° ${q.installment_number} del lote *${lote}* por *${soles(deuda)}*.\n\nCuando realice el pago, envíe la *foto de su voucher por este mismo chat* y nuestro equipo lo registrará. ¡Gracias! 📄✅`
}
function msjInsist(nombre, lote, proy, q, deuda, dd) {
  const p = tpl('INSISTENCIA', { nombre, lote, proyecto: proy, cuota: q.installment_number, monto: soles(deuda), fecha: q.due_date, dias: dd })
  if (p) return p
  return `Hola ${nombre}, le saludamos de *Urbis Group* — proyecto *${proy}*.\n\nSu cuota N° ${q.installment_number} del lote *${lote}* por *${soles(deuda)}* venció hace ${dd} días.\n\nSi ya realizó el pago, envíenos el voucher por aquí; si tuvo un inconveniente, escríbanos para ayudarle a regularizar. 🙏`
}
function msjB(nombre, lote, proy, nVenc, deudaTotal) {
  const p = tpl('B', { nombre, lote, proyecto: proy, nvencidas: nVenc, deuda: soles(deudaTotal) })
  if (p) return p
  return `Hola ${nombre}, le saludamos de *Urbis Group* — proyecto *${proy}*.\n\nSu lote *${lote}* registra *${nVenc} cuotas vencidas* por un total de *${soles(deudaTotal)}*.\n\nLe pedimos regularizar sus pagos para evitar mayores penalidades por mora. Si necesita una reprogramación, escríbanos y lo coordinamos. 🙏`
}
function msjC(nombre, lote, proy, nVenc, deudaTotal) {
  const p = tpl('C', { nombre, lote, proyecto: proy, nvencidas: nVenc, deuda: soles(deudaTotal) })
  if (p) return p
  return `⚠️ *AVISO IMPORTANTE - URBIS GROUP* ⚠️\n\nSr(a). ${nombre}: su lote *${lote}* (${proy}) acumula *${nVenc} cuotas vencidas* por *${soles(deudaTotal)}*.\n\nConforme a su contrato, la acumulación de cuotas impagas es causal de resolución y puede derivar en la *pérdida/expropiación del lote* y de los montos pagados.\n\n*Es urgente que se comunique con nosotros HOY* para regularizar o llegar a un acuerdo por escrito. Estamos para ayudarle a conservar su inversión. 📞`
}

// ==================== SECRETARIAS (control de actividades) ====================
const SEC_TZ = { timeZone: 'America/Lima' }
const secHoy = () => new Date().toLocaleDateString('en-CA', SEC_TZ)
const secHora = () => new Date().toLocaleTimeString('en-GB', { ...SEC_TZ, hour: '2-digit', minute: '2-digit' })
const secDow = () => { const d = new Date(new Date().toLocaleString('en-US', SEC_TZ)).getDay(); return d === 0 ? 7 : d }
async function ajuste(k, def) { const { data } = await supabase.from('bot_settings').select('value').eq('key', k).maybeSingle(); return (data && data.value) || def }
async function setAjuste(k, v) { await supabase.from('bot_settings').upsert({ key: k, value: v, updated_at: new Date().toISOString() }) }

function parseFechaHora(txt) {
  const t = String(txt || '').toLowerCase()
  const hoy = new Date(new Date().toLocaleString('en-US', SEC_TZ))
  let d = null
  let matchFecha = ''
  const DSEM = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, 'miércoles': 3, jueves: 4, viernes: 5, sabado: 6, 'sábado': 6 }
  let m
  if ((m = t.match(/pasado\s*ma[ñn]ana/))) { d = new Date(hoy); d.setDate(d.getDate() + 2); matchFecha = m[0] }
  else if ((m = t.match(/ma[ñn]ana/))) { d = new Date(hoy); d.setDate(d.getDate() + 1); matchFecha = m[0] }
  else if ((m = t.match(/\bhoy\b/))) { d = new Date(hoy); matchFecha = m[0] }
  if (!d) for (const [k, v] of Object.entries(DSEM)) { const mm2 = t.match(new RegExp('(?:el\\s+)?' + k)); if (mm2) { d = new Date(hoy); let diff = (v - d.getDay() + 7) % 7; if (!diff) diff = 7; d.setDate(d.getDate() + diff); matchFecha = mm2[0]; break } }
  if (!d && (m = t.match(/\b(\d{1,2})\s*[\/\-]\s*(\d{1,2})\b/))) { d = new Date(hoy.getFullYear(), parseInt(m[2]) - 1, parseInt(m[1])); if (d < hoy && (hoy - d) > 86400000) d.setFullYear(d.getFullYear() + 1); matchFecha = m[0] }
  if (!d && (m = t.match(/(?:el|dia|día|fecha)\s+(\d{1,2})\b/))) { const dd = parseInt(m[1]); d = new Date(hoy.getFullYear(), hoy.getMonth() + (dd < hoy.getDate() ? 1 : 0), dd); matchFecha = m[0] }
  let time = null, matchHora = ''
  const h = t.match(/a\s*las?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|de la tarde|de la noche|de la ma[ñn]ana|hrs|h\b)?/)
  if (h) { let hh = parseInt(h[1]); const mi = h[2] || '00'; const suf = h[3] || ''; if (/(pm|tarde|noche)/.test(suf) && hh < 12) hh += 12; if (hh <= 23) { time = String(hh).padStart(2, '0') + ':' + mi; matchHora = h[0] } }
  return { date: d ? d.toLocaleDateString('en-CA') : null, time, matchFecha, matchHora }
}
const slotDeHora = hhmm => (!hhmm || hhmm < '13:00') ? 'manana' : 'tarde'
// Extrae una actividad EXTRA mencionada junto a la respuesta ("aparte de eso hice X").
// No aplica a preguntas (esas van al Q&A, no se registran como extra).
function extraerExtra(texto) {
  if (pareceConsulta(texto)) return null
  const m = String(texto || '').match(/\b(aparte(?:\s+de\s+eso)?|adem[aá]s|tambi[eé]n|tambien|extra|adicional(?:mente)?|de\s+paso)\b[:,]?\s+(.{6,})/i)
  if (!m) return null
  return m[2].trim().replace(/\s+/g, ' ').slice(0, 200)
}
const fmtFechaEs = iso => { const [y, mo, dd] = iso.split('-'); return dd + '/' + mo + '/' + y }

// LEER LA RESPUESTA A UN PASE DE LISTA (27 nov 2026). Antes los números ganaban siempre:
// "1 no" marcaba la tarea 1 como HECHA, y un "no" suelto dejaba todo como no hecho sin
// volver a preguntar. Ahora cada número toma el sí o el no que lo acompaña:
//   "1 listo, 2 todavía no" · "la 3 no" · "todas menos la 2" · "1 y 3 ya, el resto falta"
// Las fechas y horas no cuentan como números de tarea ("quedó en venir el 15 de diciembre",
// "a las 3"). Si no queda claro (dice sí y no sin números), NO adivina: pide los números.
// Devuelve { hechas: [tareas], faltan: [tareas], ambiguo: bool }.
const CK_SI = new Set(['listo', 'lista', 'listos', 'listas', 'hecho', 'hecha', 'hechos', 'hechas', 'ya', 'si', 'ok', 'okey', 'okay', 'completo', 'completa', 'completado', 'completada', 'completados', 'completadas', 'terminado', 'terminada', 'terminados', 'terminadas', 'realizado', 'realizada', 'realizados', 'realizadas', 'cumplido', 'cumplida', 'cumplidos', 'cumplidas', 'conforme'])
// "pausa", "suspendida": hasta que exista el estado PAUSADA cuentan como "todavía no"
const CK_NO = new Set(['no', 'aun', 'todavia', 'falta', 'faltan', 'pendiente', 'pendientes', 'nada', 'tampoco', 'nop', 'ninguna', 'ninguno', 'pausa', 'pausada', 'pausado', 'suspendida', 'suspendido', 'postergada', 'postergado'])
const CK_EXC = new Set(['menos', 'excepto', 'salvo'])
const CK_TODO = new Set(['todo', 'todas', 'todos', 'resto', 'demas', 'otras', 'otros'])
const CK_RELLENO = new Set(['la', 'el', 'las', 'los', 'tarea', 'tareas', 'numero', 'n', 'nro', 'y', 'e', 'de', 'del'])
const CK_MESES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|setiembre|septiembre|octubre|noviembre|diciembre'
function leerChecklist(texto, abiertas) {
  let s = String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  // fuera fechas, horas, montos y cantidades: no son números de tarea
  s = s.replace(/\b\d{1,2}\s*[\/\-]\s*\d{1,2}(?:\s*[\/\-]\s*\d{2,4})?\b/g, ' ')
    .replace(new RegExp('\\b\\d{1,2}\\s+de\\s+(?:' + CK_MESES + ')\\b', 'g'), ' ')
    .replace(/\ba\s+las?\s+\d{1,2}(?::\d{2})?\b/g, ' ').replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(/s\/\s*\d+(?:[.,]\d+)?/g, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:soles|am|pm|hrs?|horas?|min|minutos|dias|semanas|meses|m2|metros|lotes?|cuotas?|personas|unidades|de\s+\d+)\b/g, ' ')
  const tokens = s.match(/[a-z]+|\d+|[,;.\n]/g) || []
  const porIndice = new Map(abiertas.map(x => [x.ask_index, x]))
  const asignado = new Map()               // ask_index -> true (hecha) | false (falta)
  let pendientes = [], segPol = null, ultPol = null, invertir = null, segConPalabras = false
  let marcaTodo = false, polTodo = null, enSegTodo = false, haySi = false, hayNo = false, vioNumero = false
  const asignar = (nums, pol) => { for (const n of nums) if (porIndice.has(n) && !asignado.has(n)) asignado.set(n, pol) }
  const cerrarSegmento = () => {
    if (pendientes.length && segConPalabras) { asignar(pendientes, segPol ?? ultPol ?? true); pendientes = [] }
    if (enSegTodo) { polTodo = segPol ?? polTodo ?? true; enSegTodo = false }
    segPol = null; invertir = null; segConPalabras = false
  }
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i], sig = tokens[i + 1] || ''
    if (/^[,;.\n]$/.test(tk)) { cerrarSegmento(); continue }
    if (/^\d+$/.test(tk)) {
      const n = parseInt(tk)
      // "venir el 15", "el día 15" después de haber contestado otra tarea = una fecha.
      // "1 listo, el 3 no" y "la 2 y el 5" sí son tareas.
      const prev = tokens[i - 1] || '', prev2 = tokens[i - 2] || ''
      const esFecha = asignado.size > 0 && !pendientes.length && !CK_SI.has(sig) && !CK_NO.has(sig)
        && (prev === 'dia' || (prev === 'el' && prev2 && !/^[,;.\n]$/.test(prev2) && !CK_RELLENO.has(prev2)))
      if (esFecha) continue
      vioNumero = true
      if (invertir !== null) asignar([n], !invertir)
      else pendientes.push(n)
      continue
    }
    if (!CK_RELLENO.has(tk)) segConPalabras = true
    if (CK_EXC.has(tk)) { invertir = segPol ?? ultPol ?? true; continue }
    if (CK_TODO.has(tk)) { marcaTodo = true; enSegTodo = true; continue }
    let pol = null
    if (CK_SI.has(tk)) pol = CK_NO.has(sig) ? false : true        // "ya no" = no
    else if (CK_NO.has(tk)) pol = false                            // "no listo", "aún no" = no
    if (pol === null) continue
    if (pol) haySi = true; else hayNo = true
    if (CK_SI.has(sig) || CK_NO.has(sig)) i++                      // la palabra siguiente ya se leyó
    asignar(pendientes, pol); pendientes = []
    segPol = pol; ultPol = pol
  }
  cerrarSegmento()
  if (pendientes.length) asignar(pendientes, ultPol ?? true)
  // "el resto listo", "todas menos la 2": lo que no se nombró toma esa respuesta
  if (marcaTodo && asignado.size) for (const x of abiertas) if (!asignado.has(x.ask_index)) asignado.set(x.ask_index, polTodo ?? true)
  if (!asignado.size) {
    // nombró números que no están en la lista ("13 listo" con 5 tareas): no se marca todo
    if (vioNumero) return { hechas: [], faltan: [], ambiguo: true }
    if (haySi && hayNo) return { hechas: [], faltan: [], ambiguo: true }
    if (haySi || (marcaTodo && polTodo !== false)) return { hechas: [...abiertas], faltan: [], ambiguo: false }
    if (hayNo) return { hechas: [], faltan: [...abiertas], ambiguo: false }
    return { hechas: [], faltan: [], ambiguo: false }
  }
  const hechas = [], faltan = []
  for (const x of abiertas) if (asignado.has(x.ask_index)) (asignado.get(x.ask_index) ? hechas : faltan).push(x)
  return { hechas, faltan, ambiguo: false }
}
const AUN_NO = 'AÚN NO'   // así empieza la respuesta de una tarea que contestaron que falta
// LO QUE EL BOT PIDE, TAL CUAL (1 dic 2026): "LISTO", "todo listo", "1 y 3", "la 2 ya está". Son
// respuestas cerradas: las lee leerChecklist y no la IA, que con un "LISTO" suelto preguntaba
// "¿qué tarea terminaste?" y no cerraba nada. Con cualquier otra palabra o un "no" el mensaje
// sigue yendo a la IA.
const CK_CORTA = new Set([...CK_SI, ...CK_TODO, ...CK_RELLENO, ...CK_EXC, 'esta', 'estan', 'gracias'])   // "todas menos la 2" también
function respuestaCorta(texto) {
  const tk = String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]+|\d+/g) || []
  if (!tk.length || tk.length > 12) return false
  if (!tk.every(x => /^\d{1,2}$/.test(x) || CK_CORTA.has(x))) return false
  // "ok", "ya" o "sí" sueltos pueden ser pura cortesía: hace falta un número o una palabra de terminado
  return tk.some(x => /^\d/.test(x) || /^(list|hech|complet|terminad|realizad|cumplid)/.test(x))
}
// tareas de hoy que ya recibieron su aviso de la hora ("cuando esté, respóndeme LISTO") y
// todavía no entraron a un pase de lista
async function avisadasDe(secId, hoy) {
  const { data } = await supabase.from('secretary_tasks').select('*').eq('secretary_id', secId).eq('date', hoy).in('status', ['pendiente', 'en_proceso'])
    .is('answered_at', null).is('asked_at', null).not('notified_at', 'is', null).neq('cancelada', true).order('time')
  return data || []
}
// lo que ya se le preguntó hoy y no está hecho (aunque ya lo haya contestado)
async function preguntadasDe(secId, hoy) {
  const { data } = await supabase.from('secretary_tasks').select('*').eq('secretary_id', secId).eq('date', hoy)
    .in('status', ['pendiente', 'en_proceso', 'pausada', 'no_hecha', 'sin_respuesta']).not('asked_at', 'is', null).neq('cancelada', true).order('ask_index')
  return data || []
}
// ¿le avisé de una tarea en las últimas 3 horas y esto suena a que cuenta cómo le fue?
const SUENA_A_RESPUESTA = /\b(ya|termin|list[oa]|hice|hech[oa]|llam[eé]|habl[eé]|envi[eé]|mand[eé]|qued[oó]|quedamos|fui|entregu|cobr[eé]|complet|avanc|falta|no pude|no contest|no atiende|todav[ií]a|en pausa|posterg|reprogram|p[aá]sal[ao]|cancel)/i
async function contestaAviso(phone, texto) {
  if (/\?/.test(texto) || !SUENA_A_RESPUESTA.test(String(texto || ''))) return false
  const sec = await fichaPorTelefono(phone)
  if (!sec) return false
  return (await avisadasDe(sec.id, secHoy())).some(x => Date.now() - new Date(x.notified_at).getTime() < 3 * 3600e3)
}
async function esperaRespuestaCorta(phone) {
  const sec = await fichaPorTelefono(phone)
  return !!(sec && ((await avisadasDe(sec.id, secHoy())).length || (await preguntadasDe(sec.id, secHoy())).length))
}


function secTpl(md, tag, vars, def) {
  let s = seccionDe(md, tag) || def
  for (const [k, v] of Object.entries(vars)) s = s.split('{' + k + '}').join(v)
  return s
}

// manda el recordatorio de una visita al asesor y/o al cliente.
// tplCliente/tplAsesor: plantillas del panel (bot_settings). Vacío = texto por defecto.
// Variables: {cliente} {cliente_full} {proyecto} {hora} {fecha} {punto} {notas} {cuando} {asesor}
async function mandarRecordatorioVisita(v, fecha, recCliente, recAsesor, cuando, tplCliente, tplAsesor) {
  const hora = String(v.time).slice(0, 5)
  const proy = v.project ? v.project.name : 'el proyecto'
  const nomCli = (v.client_name || '').split(' ')[0]
  const vars = { cliente: nomCli, cliente_full: v.client_name || '', proyecto: proy, hora, fecha: fmtFechaEs(fecha), punto: v.meeting_point || '', notas: v.notes || '', cuando, asesor: (v.encargado_name || '').split(' ')[0] }
  const fill = t => String(t).replace(/\{(\w+)\}/g, (m, k) => vars[k] !== undefined ? vars[k] : m)
  const defAsesor = '📅 *VISITA ' + cuando.toUpperCase() + '* — ' + fmtFechaEs(fecha) + ' a las ' + hora + '\n\nCliente: *' + v.client_name + '*' + (v.client_phone ? ' (+' + v.client_phone + ')' : ' (sin celular)') + '\nProyecto: *' + proy + '*\nPunto de encuentro: ' + v.meeting_point + (v.notes ? '\nNotas: ' + v.notes : '') + '\n\n' + (v.client_phone ? 'Confirma con el cliente. 🙌' : 'Recuerda que el cliente no dejó celular. 🙌')
  // la empresa del proyecto (16 dic 2026): Las Praderas de Pucallpa es Century, nunca Urbis
  const marca = v.project && (v.project.empresa === 'CENTURY' || /century/i.test(v.project.fact_razon_social || '')) ? 'Century Proyectos Inmobiliarios' : 'Urbis Group'
  const defCliente = 'Hola ' + nomCli + ' 👋 le saludamos de *' + marca + '* 🌳\n\nLe recordamos su visita a *' + proy + '* programada para *' + cuando + '* (' + fmtFechaEs(fecha) + ') a las *' + hora + '*.\n\n📍 Punto de encuentro: ' + v.meeting_point + '\n\n¡Lo esperamos! Cualquier consulta, escríbanos por aquí. 🙌'
  const meta = { tipo: 'secretaria', project_id: v.project_id || null }
  // al asesor: aviso interno (solo Telegram). Al cliente: por WhatsApp, salvo que esa
  // visita tenga apagado el recordatorio (27 nov 2026: "apagar el recordatorio al cliente
  // en una visita puntual") o no tenga celular.
  if (recAsesor && v.encargado_phone) await enviar(v.encargado_phone, (tplAsesor && tplAsesor.trim()) ? fill(tplAsesor) : defAsesor, { ...meta, interno: true })
  if (recCliente && v.client_phone && v.recordar_cliente !== false) await enviar(v.client_phone, (tplCliente && tplCliente.trim()) ? fill(tplCliente) : defCliente, meta)
}

// Motor PROPIO de recordatorios de visita (independiente de las secretarias).
// Config en bot_settings: vis_activo, vis_dias_antes, vis_dias_hora,
// vis_horas_antes, vis_recordar_cliente, vis_recordar_asesor.
let _visBusy = false
async function visitasTick() {
  if (_visBusy) return
  _visBusy = true
  try {
    if (!(await flag('bot_activo'))) return
    if ((await ajuste('vis_activo', '1')) === '0') return
    const hoy = secHoy(), hhmm = secHora()
    const nowLima = new Date(new Date().toLocaleString('en-US', SEC_TZ))
    const diasAntes = Math.max(0, parseInt(await ajuste('vis_dias_antes', '1')) || 0)
    const diasHora = String(await ajuste('vis_dias_hora', '09:00')).slice(0, 5)
    const horasAntes = Math.max(0, parseInt(await ajuste('vis_horas_antes', '3')) || 0)
    const recCliente = (await ajuste('vis_recordar_cliente', '1')) !== '0'
    const recAsesor = (await ajuste('vis_recordar_asesor', '1')) !== '0'
    const tplCliente = await ajuste('vis_msg_cliente', '')
    const tplAsesor = await ajuste('vis_msg_asesor', '')

    // 1) recordatorio X DÍAS ANTES (a la hora configurada)
    if (diasAntes > 0 && hhmm >= diasHora) {
      const fobj = new Date(nowLima); fobj.setDate(fobj.getDate() + diasAntes)
      const fdia = fobj.toLocaleDateString('en-CA')
      const { data: vs } = await supabase.from('visits').select('*, project:projects(name, empresa, fact_razon_social)')
        .eq('date', fdia).eq('status', 'programada').eq('tipo', 'visita').is('reminded_dia_at', null)
      for (const v of (vs || [])) {
        await supabase.from('visits').update({ reminded_dia_at: new Date().toISOString() }).eq('id', v.id)
        await mandarRecordatorioVisita(v, fdia, recCliente, recAsesor, diasAntes === 1 ? 'mañana' : 'en ' + diasAntes + ' días', tplCliente, tplAsesor)
        log('RECORDATORIO visita (' + diasAntes + 'd antes):', v.client_name, fdia)
      }
    }

    // 2) recordatorio X HORAS ANTES (mismo día, al entrar en la ventana)
    if (horasAntes > 0) {
      const { data: vs } = await supabase.from('visits').select('*, project:projects(name, empresa, fact_razon_social)')
        .eq('date', hoy).eq('status', 'programada').eq('tipo', 'visita').is('reminded_hora_at', null)
      for (const v of (vs || [])) {
        const [vh, vm] = String(v.time).slice(0, 5).split(':').map(Number)
        const visitDt = new Date(nowLima); visitDt.setHours(vh, vm, 0, 0)
        const diffMin = (visitDt - nowLima) / 60000
        if (diffMin > 0 && diffMin <= horasAntes * 60) {
          await supabase.from('visits').update({ reminded_hora_at: new Date().toISOString() }).eq('id', v.id)
          await mandarRecordatorioVisita(v, hoy, recCliente, recAsesor, 'hoy a las ' + String(v.time).slice(0, 5), tplCliente, tplAsesor)
          log('RECORDATORIO visita (' + horasAntes + 'h antes):', v.client_name, hoy)
        }
      }
    }

    // 3) RECONTACTOS del día: el bot le recuerda al asesor que debe llamar
    if (hhmm >= diasHora) {
      const { data: recs } = await supabase.from('visits').select('*, project:projects(name)')
        .eq('date', hoy).eq('tipo', 'recontacto').eq('status', 'programada').is('reminded_dia_at', null)
      for (const r of (recs || [])) {
        await supabase.from('visits').update({ reminded_dia_at: new Date().toISOString() }).eq('id', r.id)
        if (r.encargado_phone) await enviar(r.encargado_phone, '📞 *RECONTACTAR HOY* — ' + fmtFechaEs(hoy) + '\n\nCliente: *' + r.client_name + '*' + (r.client_phone ? ' (+' + r.client_phone + ')' : ' (sin celular)') + '\nProyecto: *' + (r.project?.name || '-') + '*' + (r.notes ? '\n📝 ' + r.notes : '') + '\n\nQuedaste en contactarlo hoy. 🙌', { tipo: 'secretaria', project_id: r.project_id || null, interno: true })
        log('RECONTACTO recordado al asesor:', r.client_name, hoy)
      }
    }

    // 4) avisar al ADMIN de las visitas recién CERRADAS con resultado (desde el panel)
    if (ADMIN) {
      const RES_LBL = { pago_inicial: '💰 Pagó inicial', separacion: '🔖 Dio separación', interesado: '🤔 Interesado / lo pensará', no_interesado: '❌ No interesado', no_vino: '😶 No vino / sin respuesta', recontacto: '📅 Recontacto agendado' }
      const { data: cerradas } = await supabase.from('visits').select('*, project:projects(name)')
        .not('resultado', 'is', null).not('closed_at', 'is', null).is('admin_avisado_at', null).limit(20)
      for (const v of (cerradas || [])) {
        await supabase.from('visits').update({ admin_avisado_at: new Date().toISOString() }).eq('id', v.id)
        await enviar(ADMIN, '📋 *VISITA CERRADA*\nCliente: *' + v.client_name + '*\nProyecto: ' + (v.project?.name || '-') + '\nAsesor: ' + (v.encargado_name || (v.sin_acompanante ? 'sin acompañante' : '-')) + '\nResultado: *' + (RES_LBL[v.resultado] || v.resultado) + '*' + (v.resultado_note ? '\n📝 ' + v.resultado_note : '') + (v.recontacto_date ? '\n📅 Recontactar: ' + fmtFechaEs(v.recontacto_date) : ''), { tipo: 'reporte', interno: true })
        log('ADMIN avisado de visita cerrada:', v.client_name, v.resultado)
      }
    }
  } catch (e) { log('visitasTick:', String(e.message || e)) }
  finally { _visBusy = false }
}

// A3 (28 nov 2026): lo abierto de días pasados pasa a hoy; las pausadas con fecha vuelven.
const EST_TXT = { pendiente: 'pendiente', en_proceso: 'en proceso', no_hecha: 'no hecha', sin_respuesta: 'sin respuesta' }
async function arrastrarTareas(hoy) {
  const limpio = { ask_index: null, asked_at: null, reminded_at: null, answered_at: null, notified_at: null, answer: null }
  // pausadas cuya fecha para retomarlas ya llegó
  const { data: pausadas } = await supabase.from('secretary_tasks').select('id, date, motivo, reanudar_el').eq('status', 'pausada').not('reanudar_el', 'is', null).lte('reanudar_el', hoy)
  for (const t of (pausadas || [])) {
    const { error } = await supabase.from('secretary_tasks').update({ ...limpio, status: 'pendiente', date: hoy, motivo: null, reanudar_el: null }).eq('id', t.id).eq('status', 'pausada')
    if (!error) await supabase.from('tarea_notas').insert({ task_id: t.id, tipo: 'sistema', texto: 'Retomada hoy (estaba pausada' + (t.motivo ? ': ' + t.motivo : '') + ')', via: 'sistema' })
  }
  // lo abierto de días pasados (no rutinas, no extras). Solo de los últimos 14 días: al
  // estrenarlo (28 nov) había tareas abiertas desde julio que ya no aplican y habrían llenado
  // el pase de lista; lo más viejo queda en su día, a la vista en el panel.
  const desde = new Date(hoy + 'T12:00:00'); desde.setDate(desde.getDate() - 14)
  const { data: viejas } = await supabase.from('secretary_tasks').select('id, date, status, arrastres, fecha_original')
    .lt('date', hoy).gte('date', desde.toLocaleDateString('en-CA')).in('status', ['pendiente', 'en_proceso', 'no_hecha', 'sin_respuesta'])
    .neq('cancelada', true).is('routine_id', null).neq('category', 'extra').limit(2000)
  let n = 0
  for (const t of (viejas || [])) {
    const { error } = await supabase.from('secretary_tasks').update({
      ...limpio, date: hoy, arrastres: (t.arrastres || 0) + 1, fecha_original: t.fecha_original || t.date,
      status: t.status === 'en_proceso' ? 'en_proceso' : 'pendiente',
    }).eq('id', t.id).eq('date', t.date)
    if (error) { log('ARRASTRE ' + t.id + ':', error.message); continue }
    n++
    await supabase.from('tarea_notas').insert({ task_id: t.id, tipo: 'arrastre', texto: 'Pasó del ' + fmtFechaEs(t.date) + ' (quedó ' + (EST_TXT[t.status] || t.status) + ') · arrastre ' + ((t.arrastres || 0) + 1), via: 'sistema' })
  }
  log('ARRASTRE ' + hoy + ': ' + n + ' tarea(s) pasaron a hoy, ' + (pausadas || []).length + ' pausada(s) retomada(s)')
}
// ¿hay que resaltarla? 3+ arrastres o 3 días hábiles (lun-sáb) sin novedad, contados desde la
// última novedad o desde que la tarea VENCE (fecha_original), lo más reciente: una tarea
// creada hace una semana para hoy no está estancada.
function diasHabilesDesde(t, hoy) {
  const nov = t.ultima_novedad_at ? new Date(t.ultima_novedad_at).toLocaleDateString('en-CA', SEC_TZ) : null
  const desde = [nov, t.fecha_original || t.date].filter(Boolean).sort().pop()
  if (!desde) return 0
  let d = new Date(desde + 'T12:00:00'), n = 0
  const fin = new Date(hoy + 'T12:00:00')
  while (d < fin) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0) n++ }
  return n
}
const resaltada = (t, hoy) => (t.arrastres || 0) >= 3 || diasHabilesDesde(t, hoy) >= 3

// ---------------------------------------------------------------------------------------
// ENTREGA 1.2 (28 nov 2026): privacidad por tarea, delegar con acuse y ausencias (sql/247)
const soloDig = s => String(s || '').replace(/\D/g, '')
async function fichaPorTelefono(phone) {
  const p9 = soloDig(phone).slice(-9)
  if (p9.length < 9) return null
  const { data } = await supabase.from('secretaries').select('id, full_name, phone, tipo, user_id').ilike('phone', '%' + p9).eq('active', true).limit(1)
  return (data || [])[0] || null
}
// quién mira: REGLA DEL DUEÑO, el superusuario (y el ADMIN) ve todo
async function visorDe(phone) {
  const f = await fichaPorTelefono(phone)
  let superuser = !!(ADMIN && soloDig(phone).slice(-9) === ADMIN.slice(-9))
  if (!superuser && f?.user_id) { const { data: pr } = await supabase.from('profiles').select('role').eq('id', f.user_id).maybeSingle(); superuser = pr?.role === 'superuser' }
  return { superuser, secId: f?.id || null, gerencia: f?.tipo === 'gerencia' }
}
// la misma regla que puede_ver_tarea() en la base (el agente usa service_role y no pasa por ella)
function puedeVerTarea(t, v) {
  const vis = t.visibilidad || 'equipo'
  if (vis === 'equipo' || v.superuser) return true
  if (v.secId && (t.secretary_id === v.secId || t.creada_por_sec === v.secId || (t.visible_para || []).includes(v.secId))) return true
  return vis === 'gerencia' && v.gerencia
}

// ---- GRUPOS DE TELEGRAM (28 nov 2026, pedido del dueño): GERENCIA y ADMINISTRACIÓN ----
// Los crea el dueño en la app (un bot no puede crear grupos) y agrega a @UrbisAgenteBot.
// Un superusuario escribe en el grupo "/grupo gerencia" o "/grupo administracion" y el id
// queda en bot_settings: tg_grupo_gerencia / tg_grupo_administracion.
//  · GERENCIA (José, Alex, Víctor, César): el día del equipo 7:30, el cierre 18:00 con lo
//    comercial, el resumen 23:30, el reporte semanal del domingo, las subidas de precio y los
//    reclamos nuevos — EN LUGAR del privado a quien ya está en el grupo.
//  · ADMINISTRACIÓN (gerencia + el equipo): la agenda del equipo a las 7:30.
// Sin grupo puesto, o si Telegram no lo entrega, todo sigue por privado como antes.
// PRIVACIDAD: en los dos grupos hay quien no es superusuario → solo tareas 'equipo'.
// 19 dic 2026: CONTENIDO DIARIO = las historias y posts para publicar (contenido.js, sql/275).
const GRUPOS_TG = { gerencia: 'GERENCIA', administracion: 'ADMINISTRACIÓN', contenido: 'CONTENIDO DIARIO' }
const QUE_RECIBE = {
  gerencia: 'las subidas de precio aplicadas y cada reclamo nuevo del Libro de Reclamaciones.',
  administracion: 'por ahora nada automático: la agenda y las tareas van por privado a quien lleva seguimiento.',
  contenido: 'cada historia y post para publicar: la lista de mañana a las 20:00 y cada pieza 1 hora antes de su hora, en dos mensajes: la foto con el texto del estado y el original con sus datos y el botón «✅ Ya la publiqué».',
}
const VISOR_GRUPO = { superuser: false, secId: null, gerencia: false }
const notaPrivadas = n => n ? '\n🔒 ' + n + ' tarea(s) con privacidad no salen en el grupo (están en el panel).\n' : ''
async function grupoTg(cual) { const v = String(await ajuste('tg_grupo_' + cual, '') || '').trim(); return /^-\d+$/.test(v) ? v : null }
// 23 dic 2026 (pedido del dueño): los reportes de tareas, agenda y resumen ya NO van a los grupos;
// el Telegram queda para cosas puntuales. Lo de tareas le llega por privado solo a quien tiene
// "BOT: SÍ" en Tareas del equipo y a los de sec_resumen_destinos (hoy Alex y Dionne).
// Para volver a publicarlos en los grupos: bot_settings.tg_grupo_reportes = '1'.
async function aGrupoReporte(cual, texto) {
  return (await ajuste('tg_grupo_reportes', '0')) === '1' ? aGrupo(cual, texto) : null
}
async function destinosTareas() {
  let d = []
  try { const x = JSON.parse(await ajuste('sec_resumen_destinos', '[]')); if (Array.isArray(x)) d = x.map(n => soloDig(n)).filter(n => n.length >= 9) } catch {}
  return d.length ? d : (ADMIN ? [ADMIN] : [])
}
// lo que el equipo contesta de sus tareas: al ADMIN solo si está entre los destinatarios de tareas
async function avisarAdminTareas(texto) {
  if (!ADMIN || !(await destinosTareas()).some(d => d.slice(-9) === ADMIN.slice(-9))) return
  await enviar(ADMIN, texto, { tipo: 'aviso_admin', interno: true })
}
// publica en el grupo; devuelve el id del grupo si salió (null si no hay grupo o falló)
async function aGrupo(cual, texto) {
  if (!TG.activo() || !texto) return null
  const chat = await grupoTg(cual)
  if (!chat) return null
  const r = await TG.tgEnviarGrupo(chat, texto)
  if (r.chatId && String(r.chatId) !== chat) { await setAjuste('tg_grupo_' + cual, String(r.chatId)); log('GRUPO ' + GRUPOS_TG[cual] + ': ahora es supergrupo, id nuevo ' + r.chatId) }
  log((r.ok ? 'TELEGRAM ✔ al grupo ' : 'TELEGRAM ✗ al grupo ') + GRUPOS_TG[cual] + (r.ok ? '' : ' — ' + (r.error || '?') + ' (sigue por privado)'))
  // lo que el bot publica en GERENCIA también es parte de la charla ("¿qué opinas del cierre?")
  if (r.ok && cual === 'gerencia') anotarCharla('BOT (reporte publicado)', texto, true)
  return r.ok ? String(r.chatId || chat) : null
}

// ---- PREGUNTAS AL BOT EN EL GRUPO GERENCIA (1 dic 2026, pedido del dueño) ----
// Solo en GERENCIA y solo si lo ETIQUETAN (@UrbisAgenteBot …) o le responden a una
// respuesta suya. Contesta con los datos en vivo + la charla reciente del grupo, y puede
// OPINAR. Solo consulta: no cierra tareas, no aprueba, no cobra.
// La charla vive en memoria (al reiniciar el agente se pierde). Para que el bot vea toda
// la charla y no solo lo que lo etiqueta, tiene que ser ADMINISTRADOR del grupo GERENCIA.
const CHARLA_GER = []                       // { ts, quien, texto, bot }
const CHARLA_MAX = 60, CHARLA_MS = 24 * 3600e3
const RESPUESTAS_GER = new Set()            // message_id de las respuestas del bot (para seguir el hilo)
const TOPE_DIA_GER = Number(process.env.TOPE_PREGUNTAS_GRUPO || 80)
const usoGer = { dia: '', n: 0, ocupado: false }
function anotarCharla(quien, texto, bot = false) {
  const t = String(texto || '').trim()
  if (!t) return
  CHARLA_GER.push({ ts: Date.now(), quien: String(quien || 'Alguien'), texto: t.length > (bot ? 2500 : 800) ? t.slice(0, bot ? 2500 : 800) + '…' : t, bot })
  const corte = Date.now() - CHARLA_MS
  while (CHARLA_GER.length && (CHARLA_GER.length > CHARLA_MAX || CHARLA_GER[0].ts < corte)) CHARLA_GER.shift()
}
function charlaTexto() {
  const hh = ts => new Date(ts).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false })
  return CHARLA_GER.map(c => '[' + hh(c.ts) + '] ' + c.quien + ': ' + c.texto).join('\n')
}
// lo del día que no está en contextoInterno(): cobros y tareas del equipo (solo las 'equipo')
async function contextoDelDia() {
  const hoyL = secHoy(), mes = hoyL.slice(0, 7)
  const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE')
  let ctx = ''
  const [{ data: ing }, { data: tk }] = await Promise.all([
    supabase.from('daily_income').select('amount, date').gte('date', mes + '-01'),
    supabase.from('secretary_tasks').select('title, time, status, secretary_id, creada_por_sec, visibilidad, visible_para, secretary:secretaries!secretary_tasks_secretary_id_fkey(full_name)').eq('date', hoyL).neq('cancelada', true).order('time').limit(300),
  ])
  const hoyI = (ing || []).filter(x => x.date === hoyL)
  ctx += '\n=== COBROS (daily_income) ===\nHoy ' + hoyL + ': ' + hoyI.length + ' pagos · ' + soles(hoyI.reduce((s, x) => s + Number(x.amount || 0), 0))
    + '\nEn el mes ' + mes + ': ' + (ing || []).length + ' pagos · ' + soles((ing || []).reduce((s, x) => s + Number(x.amount || 0), 0)) + '\n'
  const vis = (tk || []).filter(x => puedeVerTarea(x, VISOR_GRUPO))
  const ocultas = (tk || []).length - vis.length
  if (vis.length) {
    const por = {}
    for (const x of vis) (por[x.secretary?.full_name || '—'] ||= []).push(x)
    ctx += '\n=== TAREAS DEL EQUIPO HOY (' + hoyL + ') ===\n' + Object.entries(por).map(([k, xs]) =>
      k + ' (' + xs.filter(x => x.status === 'hecha').length + '/' + xs.length + ' hechas):\n' + xs.map(x => '  - ' + String(x.time || '').slice(0, 5) + ' ' + x.title + ' [' + x.status + ']').join('\n')).join('\n') + '\n'
  } else ctx += '\n=== TAREAS DEL EQUIPO HOY ===\nNo hay tareas de equipo para hoy.\n'
  if (ocultas) ctx += '(' + ocultas + ' tarea(s) con privacidad: NO las menciones ni las cuentes en el grupo)\n'
  return ctx
}
async function responderGrupoGerencia(chat, g, charlaPrevia) {
  const dia = secHoy()
  if (usoGer.dia !== dia) { usoGer.dia = dia; usoGer.n = 0 }
  if (!IA_KEY) { await TG.tgResponder(chat, 'Ahora no tengo la IA disponible; pregúntame por privado con las palabras de siempre (*resumen*, *vencidas*, *lotes*…).', g.messageId); return }
  if (usoGer.n >= TOPE_DIA_GER) { log('GRUPO GERENCIA: tope de ' + TOPE_DIA_GER + ' preguntas del día'); await TG.tgResponder(chat, '⏸️ Llegamos al tope de preguntas de hoy en el grupo. Mañana sigo; por privado sí te respondo.', g.messageId); return }
  if (usoGer.ocupado) { await TG.tgResponder(chat, '⏳ Estoy terminando otra respuesta; vuelve a etiquetarme en un momento.', g.messageId); return }
  const pregunta = String(g.pregunta || '').trim()
  if (!pregunta && !g.citado) { await TG.tgResponder(chat, '👋 Aquí estoy. Etiquétame con la pregunta, por ejemplo: _@UrbisAgenteBot ¿cómo vamos con la cobranza este mes?_', g.messageId); return }
  usoGer.ocupado = true; usoGer.n++
  const escribe = setInterval(() => TG.tgEscribiendo(chat), 4500)
  TG.tgEscribiendo(chat)
  try {
    const [{ hoy, ctx }, delDia, conf] = await Promise.all([contextoInterno(), contextoDelDia(), brain('gerencia').catch(() => '')])
    const quien = g.nombre || 'alguien del grupo'
    let system = 'Eres el asistente interno de URBIS GROUP dentro del grupo de Telegram GERENCIA (los dueños y gerentes de la empresa). '
      + 'Alguien del grupo te etiquetó para preguntarte algo: responde ESA pregunta. '
      + 'Puedes dar tu OPINIÓN y recomendaciones cuando te la piden o cuando ayuda a decidir: sé franco, concreto y práctico, apóyate en los DATOS y en lo que se viene hablando en el grupo, y deja claro qué es dato y qué es tu opinión. '
      + 'NO inventes cifras ni hechos: si un dato no está abajo, dilo. '
      + 'Solo consultas y opinas: no cierras tareas, no apruebas gastos ni cobras; si te piden una acción, di que se hace en el panel o por privado. '
      + 'Las tareas con privacidad no existen para el grupo: no las menciones. '
      + 'Formato Telegram: en español, corto (máximo ~12 líneas salvo que pidan detalle), *negrita* con un asterisco, viñetas con •, sin tablas ni títulos con #. Háblales de tú. '
      + 'Quien pregunta: ' + quien + '.'
    if (String(conf || '').trim()) system += ' NOTAS INTERNAS DE GERENCIA (si aplica): ' + String(conf).replace(/\s+/g, ' ').trim() + '.'
    let user = ''
    if (charlaPrevia) user += 'CHARLA RECIENTE DEL GRUPO (de la más vieja a la más nueva):\n' + charlaPrevia + '\n\n'
    if (g.citado) user += 'Está respondiendo a este mensaje' + (g.citadoDe ? ' de ' + g.citadoDe : '') + ':\n"' + g.citado + '"\n\n'
    user += 'PREGUNTA de ' + quien + ':\n' + (pregunta || '(sin texto: opina sobre el mensaje citado)')
    const modelo = process.env.IA_MODEL_GRUPO || IA_MODEL
    const cuerpo = { model: modelo, max_tokens: 800,
      system: [
        { type: 'text', text: system },
        { type: 'text', text: 'DATOS INTERNOS EN VIVO (' + hoy + '):\n' + ctx + delDia, cache_control: { type: 'ephemeral' } },
      ],
      messages: [{ role: 'user', content: user.slice(-12000) }] }
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 45000)
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': IA_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(cuerpo),
    })
    clearTimeout(to)
    const j = await r.json()
    require('./uso_ia').registrar({ supabase, log }, { origen: 'interno', modelo: j?.model || modelo, usage: j?.usage, error: j?.error ? (j.error.message || j.error.type) : null, ref: 'grupo-gerencia' })
    const out = (j?.content || []).map(c => c.text || '').join('').trim()
    if (!out) { log('GRUPO GERENCIA IA sin texto:', JSON.stringify(j).slice(0, 200)); await TG.tgResponder(chat, 'No pude armar la respuesta ahora; vuelve a intentarlo en un rato.', g.messageId); return }
    const id = await TG.tgResponder(chat, out.slice(0, 3500), g.messageId)
    if (id) { RESPUESTAS_GER.add(id); if (RESPUESTAS_GER.size > 300) RESPUESTAS_GER.delete(RESPUESTAS_GER.values().next().value) }
    anotarCharla('BOT (tu respuesta)', out, true)
    log('GRUPO GERENCIA: respondí a ' + quien + ' (' + usoGer.n + '/' + TOPE_DIA_GER + ' hoy)')
  } catch (e) {
    log('GRUPO GERENCIA IA ERROR:', String(e.message || e))
    await TG.tgResponder(chat, 'No pude responder ahora (' + (/abort/i.test(String(e.message || e)) ? 'la IA tardó demasiado' : 'error') + '); vuelve a intentarlo en un rato.', g.messageId).catch(() => {})
  } finally { clearInterval(escribe); usoGer.ocupado = false }
}
// ¿esa persona ya lo vio en el grupo? (su chat privado con el bot = el id de su cuenta)
async function estaEnGrupo(grupo, phone) {
  if (!grupo || !TGREG || !phone) return false
  const uid = await TGREG.chatDe(soloDig(phone)).catch(() => null)
  return uid ? await TG.tgEsMiembro(grupo, uid) : false
}

// A6: el responsable recibe la tarea que le asignaron, con botones para confirmar y decir cuándo la entrega
function botonesAcuse(t) {
  const hoy = secHoy(), base = t.date && t.date >= hoy ? t.date : hoy
  const mas = n => { const d = new Date(base + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
  return [[{ t: '✅ Recibido · la entrego ' + (base === hoy ? 'hoy' : 'el ' + ddmmE(base)), d: 'ta:' + t.id + ':' + base }],
    [1, 2, 7].map(n => ({ t: '📅 ' + ddmmE(mas(n)), d: 'ta:' + t.id + ':' + mas(n) }))]
}
async function avisarAsignaciones() {
  const { data: tks } = await supabase.from('secretary_tasks').select('id, title, date, time, secretary_id, creada_por_nombre, reasignada_de')
    .is('asignada_aviso_at', null).is('acuse_at', null).in('status', ['pendiente', 'en_proceso']).neq('cancelada', true).limit(20)
  for (const t of (tks || [])) {
    const { data: ok } = await supabase.from('secretary_tasks').update({ asignada_aviso_at: new Date().toISOString() }).eq('id', t.id).is('asignada_aviso_at', null).select('id')
    if (!ok || !ok.length) continue   // otro ciclo ya lo avisó
    const { data: sec } = await supabase.from('secretaries').select('full_name, phone, active, seguimiento').eq('id', t.secretary_id).maybeSingle()
    if (!sec || !sec.active || sec.seguimiento === false) continue   // sin seguimiento: la ve en el panel
    const chat = TGREG ? await TGREG.chatDe(soloDig(sec.phone)) : null
    if (!chat) { log('ASIGNACIÓN: ' + sec.full_name + ' sin Telegram; la confirma en el panel'); continue }
    const quien = t.reasignada_de ? 'Te pasaron una tarea (reemplazo)' : (t.creada_por_nombre ? t.creada_por_nombre.split(' ')[0] : 'Gerencia') + ' te asignó una tarea'
    const cuando = t.date ? fmtFechaEs(t.date) + (t.time ? ' a las ' + String(t.time).slice(0, 5) : '') : 'sin fecha'
    await TG.tgEnviarBotones(chat, '📌 *' + quien + '*\n\n' + t.title + '\n🗓 ' + cuando + '\n\n¿La recibiste? Toca para cuándo la entregas:', botonesAcuse(t))
    log('ASIGNACIÓN avisada a ' + sec.full_name + ': ' + t.title.slice(0, 60))
  }
}
async function botonAcuse(chatId, dato, msgId, phone) {
  const [, id, fecha] = dato.split(':')
  const { data: t } = await supabase.from('secretary_tasks').select('id, title, date, secretary_id, creada_por_sec, acuse_at, sec:secretaries!secretary_tasks_secretary_id_fkey(full_name, phone)').eq('id', id).maybeSingle()
  if (!t) { await TG.tgEditar(chatId, msgId, '⚠️ Esa tarea ya no existe.', null); return }
  if (soloDig(t.sec?.phone).slice(-9) !== soloDig(phone).slice(-9)) { await TG.tgEnviar(chatId, '🔒 Esa tarea no es tuya.'); return }
  if (t.acuse_at) { await TG.tgEditar(chatId, msgId, '✅ Ya la habías confirmado: ' + t.title, null); return }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return
  // si se compromete para después de la fecha de la tarea (o no tenía fecha), la tarea pasa a ese día
  const mover = !t.date || fecha > t.date
  await supabase.from('secretary_tasks').update({ acuse_at: new Date().toISOString(), compromiso_fecha: fecha, ...(mover ? { date: fecha, ask_index: null, asked_at: null } : {}) }).eq('id', t.id)
  await supabase.from('tarea_notas').insert({ task_id: t.id, tipo: 'sistema', texto: 'Recibida · la entrega el ' + fmtFechaEs(fecha), autor_nombre: t.sec?.full_name || null, via: 'telegram' })
  await TG.tgEditar(chatId, msgId, '✅ *Recibida:* ' + t.title + '\n🗓 La entregas el ' + fmtFechaEs(fecha) + '. Te la recuerdo en el pase de lista.', null)
  // y quien la asignó se entera
  if (t.creada_por_sec && t.creada_por_sec !== t.secretary_id) {
    const { data: cr } = await supabase.from('secretaries').select('phone').eq('id', t.creada_por_sec).maybeSingle()
    if (cr?.phone) await enviar(cr.phone, '✅ *' + (t.sec?.full_name || '').split(' ')[0] + '* recibió: ' + t.title + ' · la entrega el ' + fmtFechaEs(fecha), { tipo: 'secretaria', interno: true })
  }
}

// A6: ausencias (viaje). Mientras dura, lo abierto de esa persona (de hoy en adelante y sin
// fecha) pasa a su reemplazo; al volver, lo que no se cerró regresa solo a su dueño.
let _ausVista = 0
async function aplicarAusencias(hoy) {
  if (Date.now() - _ausVista < 5 * 60000) return
  _ausVista = Date.now()
  const { data: aus } = await supabase.from('secretaries').select('id, full_name, ausente_desde, ausente_hasta, reemplazo_id').not('reemplazo_id', 'is', null)
  const abiertos = ['pendiente', 'en_proceso', 'no_hecha', 'sin_respuesta']
  for (const s of (aus || [])) {
    if (s.ausente_desde && s.ausente_desde <= hoy && (!s.ausente_hasta || s.ausente_hasta >= hoy) && s.reemplazo_id !== s.id) {
      let q = supabase.from('secretary_tasks').update({ secretary_id: s.reemplazo_id, reasignada_de: s.id }).eq('secretary_id', s.id).in('status', abiertos).neq('cancelada', true)
      q = s.ausente_hasta ? q.or('date.is.null,and(date.gte.' + hoy + ',date.lte.' + s.ausente_hasta + ')') : q.or('date.is.null,date.gte.' + hoy)
      const { data: movidas } = await q.select('id')
      if (movidas && movidas.length) log('AUSENCIA ' + s.full_name + ': ' + movidas.length + ' tarea(s) pasan a su reemplazo')
    } else if (s.ausente_hasta && s.ausente_hasta < hoy) {
      const { data: vuelven } = await supabase.from('secretary_tasks').update({ secretary_id: s.id, reasignada_de: null }).eq('reasignada_de', s.id).in('status', abiertos).select('id')
      // son suyas: no se le piden acuses otra vez
      if (vuelven && vuelven.length) await supabase.from('secretary_tasks').update({ acuse_at: new Date().toISOString(), asignada_aviso_at: new Date().toISOString() }).in('id', vuelven.map(x => x.id))
      await supabase.from('secretaries').update({ ausente_desde: null, ausente_hasta: null, reemplazo_id: null }).eq('id', s.id)
      log('AUSENCIA terminada ' + s.full_name + ': vuelven ' + (vuelven || []).length + ' tarea(s)')
    }
  }
}

// A10 (1.3): guarda en R2 (o, si no está, en el almacenamiento del servidor) el archivo que
// mandaron al bot y lo adjunta a la(s) tarea(s) de hoy cuyo número viene en el texto.
async function adjuntarDesdeTelegram(chatId, phone, texto, a) {
  const sec = await fichaPorTelefono(phone)
  if (!sec) { await TG.tgEnviar(chatId, '📎 No figuras en Tareas del equipo: no tengo dónde guardar el archivo.'); return false }
  const { data: deHoy } = await supabase.from('secretary_tasks').select('id, title, ask_index, time, status').eq('secretary_id', sec.id).eq('date', secHoy()).neq('cancelada', true)
    .order('ask_index', { ascending: true, nullsFirst: false }).order('time', { ascending: true, nullsFirst: false })
  let max = Math.max(0, ...(deHoy || []).map(x => x.ask_index || 0))
  const lst = (deHoy || []).map(x => ({ ...x, n: x.ask_index || ++max }))
  const nums = [...String(texto || '').matchAll(/\b(\d{1,2})\b/g)].map(m => +m[1]).filter(n => lst.some(x => x.n === n))
  let destino = lst.filter(x => nums.includes(x.n))
  if (!destino.length && lst.length === 1) destino = lst
  if (!destino.length) {
    await TG.tgEnviar(chatId, '📎 Recibí el archivo pero no sé de qué tarea es. Vuelve a mandarlo con el número en el texto, por ejemplo: *3 listo*.'
      + (lst.length ? '\n\nTus tareas de hoy:\n' + lst.slice(0, 15).map(x => x.n + '. ' + x.title).join('\n') : ''))
    return false
  }
  if ((a.tam || 0) > 19.5e6) { await TG.tgEnviar(chatId, '📎 El archivo pesa más de 20 MB y Telegram no me deja bajarlo. Súbelo desde el panel (📎 en la tarea).'); return false }
  const baj = await TG.tgBajarArchivo(a.file_id)
  if (baj.error) { log('EVIDENCIA TG: no se pudo bajar: ' + baj.error); await TG.tgEnviar(chatId, '⚠️ No pude bajar el archivo de Telegram. Inténtalo otra vez o súbelo desde el panel.'); return false }
  const ext = (String(baj.ruta).split('.').pop() || String(a.nombre).split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin'
  const R2 = require('./r2')
  const hechos = []
  for (const tk of destino) {
    const ruta = 'tareas/' + tk.id + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.' + ext
    let url = await R2.subirAR2(ruta, baj.buffer, a.mime, log)
    if (!url) {
      const { error } = await supabase.storage.from('urbis-files').upload(ruta, baj.buffer, { contentType: a.mime, upsert: true })
      if (!error) url = supabase.storage.from('urbis-files').getPublicUrl(ruta).data.publicUrl
    }
    if (!url) { log('EVIDENCIA TG: no se pudo guardar ' + ruta); continue }
    const { error } = await supabase.from('tarea_adjuntos').insert({ task_id: tk.id, url, nombre: a.nombre, tipo: a.tipo, via: 'telegram', autor_nombre: sec.full_name })
    if (!error) hechos.push(tk)
  }
  const que = { foto: '📷 Foto', pdf: '📄 PDF', audio: '🎙 Audio', video: '🎬 Video' }[a.tipo] || '📎 Archivo'
  await TG.tgEnviar(chatId, hechos.length ? que + (a.tipo === 'foto' ? ' guardada' : ' guardado') + ' como evidencia de ' + hechos.map(x => 'la ' + x.n + ' (' + x.title.slice(0, 50) + ')').join(' y ') + '.' : '⚠️ No pude guardar el archivo. Súbelo desde el panel.')
  // si el texto trae palabras ("3 listo"), sigue: también actualiza el estado de la tarea
  return hechos.length > 0 && /[a-záéíóúñ]{2,}/i.test(String(texto || ''))
}

// ---------------------------------------------------------------------------------------
// ENTREGA 1.3 (28 nov 2026): resumen de la mañana (B1), lo comercial del cierre (B2),
// dependencias (A8) y recursos.
const ABIERTOS_L = ['nuevo', 'contactado', 'interesado', 'visita_agendada', 'negociacion']
const desdeLima = dia => new Date(dia + 'T00:00:00-05:00').toISOString()
const masDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const DSEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const diaCorto = iso => DSEM[new Date(iso + 'T12:00:00').getDay()] + ' ' + ddmmE(iso)
// A8: tareas que esperan a otra que no está hecha (el bot no las pregunta)
async function bloqueadasDe(tareas) {
  const ids = [...new Set((tareas || []).map(t => t.depende_de).filter(Boolean))]
  if (!ids.length) return new Map()
  const { data } = await supabase.from('secretary_tasks').select('id, title, status').in('id', ids)
  const m = new Map(); for (const d of (data || [])) if (d.status !== 'hecha') m.set(d.id, d)
  return m
}
let _recursos = { t: 0, m: new Map() }
async function nombreRecurso(id) {
  if (!id) return ''
  if (Date.now() - _recursos.t > 300000) { const { data } = await supabase.from('recursos').select('id, nombre'); _recursos = { t: Date.now(), m: new Map((data || []).map(r => [r.id, r.nombre])) } }
  return _recursos.m.get(id) || ''
}

// B1: a las 7:30, a cada uno lo suyo (hoy por hora, lo urgente, lo que espera respuesta
// hace 3+ días hábiles, los próximos 3 días y lo sin fecha) y a gerencia el día del equipo.
async function resumenManana(secs, hoy, md) {
  const fin3 = masDias(hoy, 3)
  let [{ data: deHoy }, { data: prox }, { data: pausadas }, { data: sinAcuse }, { data: bandeja }, { data: visitas }] = await Promise.all([
    supabase.from('secretary_tasks').select('*').eq('date', hoy).in('status', ['pendiente', 'en_proceso']).neq('cancelada', true),
    supabase.from('secretary_tasks').select('id, title, date, time, secretary_id, creada_por_sec, visibilidad, visible_para').gt('date', hoy).lte('date', fin3).in('status', ['pendiente', 'en_proceso']).neq('cancelada', true),
    supabase.from('secretary_tasks').select('*').eq('status', 'pausada').neq('cancelada', true),
    supabase.from('secretary_tasks').select('id, title, secretary_id, creada_por_sec, creada_por_nombre, visibilidad, visible_para').is('acuse_at', null).in('status', ['pendiente', 'en_proceso']).neq('cancelada', true),
    supabase.from('secretary_tasks').select('id, secretary_id, creada_por_sec, visibilidad, visible_para').is('date', null).in('status', ['pendiente', 'en_proceso', 'pausada']).neq('cancelada', true),
    supabase.from('visits').select('time, client_name, encargado_name, project:projects(name)').eq('date', hoy).eq('status', 'programada').eq('tipo', 'visita').order('time'),
  ])
  // solo quienes tienen seguimiento (23 dic 2026)
  const conSeg = l => (l || []).filter(t => secs.some(s => s.id === t.secretary_id))
  deHoy = conSeg(deHoy); prox = conSeg(prox); pausadas = conSeg(pausadas); sinAcuse = conSeg(sinAcuse); bandeja = conSeg(bandeja)
  const bloq = await bloqueadasDe(deHoy)
  const espera = (pausadas || []).filter(t => /espera/i.test(t.motivo || '') && diasHabilesDesde(t, hoy) >= 3)
  const urgente = t => resaltada(t, hoy)
  const linea = async t => '• ' + (t.time ? String(t.time).slice(0, 5) + ' — ' : '') + t.title
    + (t.recurso_id ? ' 🚚 ' + await nombreRecurso(t.recurso_id) : '') + (t.depende_de && bloq.has(t.depende_de) ? ' ⛓ (espera: ' + bloq.get(t.depende_de).title.slice(0, 40) + ')' : '')
  const orden = (a, b) => String(a.time || (a.slot === 'tarde' ? '13:00~' : '12:00~')).localeCompare(String(b.time || (b.slot === 'tarde' ? '13:00~' : '12:00~')))
  // a cada persona, lo suyo
  for (const sec of secs) {
    const mias = (deHoy || []).filter(t => t.secretary_id === sec.id).sort(orden)
    const misEsp = espera.filter(t => t.secretary_id === sec.id)
    const misProx = (prox || []).filter(t => t.secretary_id === sec.id)
    const misAcuse = (sinAcuse || []).filter(t => t.secretary_id === sec.id && t.creada_por_sec !== t.secretary_id)
    const misBand = (bandeja || []).filter(t => t.secretary_id === sec.id).length
    if (!mias.length && !misEsp.length && !misProx.length && !misAcuse.length) continue   // nada: silencio
    const nombre = (sec.full_name || '').split(' ')[0]
    let lista = mias.length ? (await Promise.all(mias.map(linea))).join('\n') : '• Hoy no tienes nada programado.'
    const urg = mias.filter(urgente)
    if (urg.length || misAcuse.length) lista += '\n\n🔥 *URGENTE*\n' + [...urg.map(t => '• ' + t.title + (t.arrastres ? ' ↪×' + t.arrastres : ' ⚠️ sin novedad')), ...misAcuse.map(t => '• ' + t.title + ' 📭 falta tu "Recibido"')].join('\n')
    if (misEsp.length) lista += '\n\n⏳ *ESPERANDO RESPUESTA (3+ días)*\n' + misEsp.map(t => '• ' + t.title).join('\n')
    if (misProx.length) {
      const porDia = {}; for (const t of misProx) (porDia[t.date] = porDia[t.date] || []).push(t)
      const corto = s => s.length > 45 ? s.slice(0, 44).trim() + '…' : s
      lista += '\n\n📅 *PRÓXIMOS 3 DÍAS*\n' + Object.keys(porDia).sort().map(d => '• ' + diaCorto(d) + ': ' + porDia[d].map(t => corto(t.title)).join(' · ')).join('\n')
    }
    if (misBand) lista += '\n\n📥 Tienes ' + misBand + ' tarea(s) sin fecha en el panel.'
    await enviar(sec.phone, secTpl(md, 'SALUDO', { nombre, lista }, '¡Buenos días {nombre}! ☀️ Tu día:\n\n{lista}\n\n¡Que tengas un gran día! 💪'), { tipo: 'secretaria', interno: true })
  }
  // a gerencia (los mismos destinatarios del resumen de las 18:00), cada uno con lo que puede ver
  let destinos = []
  try { const d = JSON.parse(await ajuste('sec_resumen_destinos', '[]')); if (Array.isArray(d)) destinos = d.map(x => soloDig(x)).filter(x => x.length >= 9) } catch {}
  if (!destinos.length && ADMIN) destinos = [ADMIN]
  const nom = id => (secs.find(s => s.id === id)?.full_name || '').split(' ')[0]
  // el mismo mensaje, armado con lo que puede ver quien lo recibe ('' = nada que contar)
  const diaEquipo = ve => {
    const hoyV = (deHoy || []).filter(ve)
    if (!hoyV.length && !(sinAcuse || []).some(ve)) return ''
    let m = '☀️ *EL DÍA DEL EQUIPO — ' + diaCorto(hoy).toUpperCase() + '*\n'
    for (const sec of secs) {
      const ts = hoyV.filter(t => t.secretary_id === sec.id)
      if (ts.length) m += '\n• *' + nom(sec.id) + '*: ' + ts.length + ' tarea(s)' + (ts.filter(t => t.time).length ? ' · ' + ts.filter(t => t.time).length + ' con hora' : '') + (ts.filter(urgente).length ? ' · 🔥 ' + ts.filter(urgente).length : '')
    }
    const urg = hoyV.filter(urgente)
    if (urg.length) m += '\n\n🔥 *URGENTE (' + urg.length + ')*\n' + urg.slice(0, 15).map(t => '• ' + nom(t.secretary_id) + ': ' + t.title + (t.arrastres ? ' ↪×' + t.arrastres : '')).join('\n')
    const esp = espera.filter(ve)
    if (esp.length) m += '\n\n⏳ *ESPERANDO RESPUESTA 3+ DÍAS (' + esp.length + ')*\n' + esp.slice(0, 15).map(t => '• ' + nom(t.secretary_id) + ': ' + t.title).join('\n')
    const sa = (sinAcuse || []).filter(t => ve(t) && t.creada_por_sec !== t.secretary_id)
    if (sa.length) m += '\n\n📭 *SIN ACUSE (' + sa.length + ')*\n' + sa.slice(0, 15).map(t => '• ' + nom(t.secretary_id) + ': ' + t.title).join('\n')
    const pv = (prox || []).filter(ve)
    if (pv.length) { const c = {}; for (const t of pv) c[t.date] = (c[t.date] || 0) + 1; m += '\n\n📅 *PRÓXIMOS 3 DÍAS:* ' + [1, 2, 3].map(n => diaCorto(masDias(hoy, n)) + ': ' + (c[masDias(hoy, n)] || 0)).join(' · ') }
    if ((visitas || []).length) m += '\n\n🚗 *VISITAS DE HOY (' + visitas.length + ')*\n' + visitas.slice(0, 10).map(x => '• ' + String(x.time).slice(0, 5) + ' ' + x.client_name + ' — ' + (x.project?.name || '') + (x.encargado_name ? ' (' + x.encargado_name.split(' ')[0] + ')' : '')).join('\n')
    return m
  }
  // 28 nov 2026: al grupo GERENCIA (si está puesto) y por privado solo a quien no está en él
  const paraGrupo = diaEquipo(t => puedeVerTarea(t, VISOR_GRUPO))
  const enGrupo = paraGrupo ? await aGrupoReporte('gerencia', paraGrupo + notaPrivadas((deHoy || []).filter(t => !puedeVerTarea(t, VISOR_GRUPO)).length)) : null
  for (const dest of new Set(destinos)) {
    if (enGrupo && await estaEnGrupo(enGrupo, dest)) continue
    const v = await visorDe(dest)
    const m = diaEquipo(t => puedeVerTarea(t, v))
    if (m) await enviar(dest, m, { tipo: 'secretaria', interno: true })
  }
  // y al grupo ADMINISTRACIÓN, la agenda del equipo
  await agendaAdministracion(hoy, secs, deHoy, visitas).catch(e => log('AGENDA ADMINISTRACIÓN:', String(e.message || e)))
}

// 28 nov 2026: la agenda del equipo para el grupo ADMINISTRACIÓN, a las 7:30. Solo lo que
// todo el equipo puede ver: tareas 'equipo', visitas y llamadas de hoy. Sin montos.
async function agendaAdministracion(hoy, secs, deHoy, visitas) {
  if ((await ajuste('tg_grupo_reportes', '0')) !== '1' || !(await grupoTg('administracion'))) return
  const tareas = (deHoy || []).filter(t => puedeVerTarea(t, VISOR_GRUPO))
  const privadas = (deHoy || []).length - tareas.length
  const [{ data: ls }, { data: rc }, { data: perf }, { data: proys }] = await Promise.all([
    supabase.from('leads').select('full_name, project_id, next_action_date, next_action_time, next_action_tipo, assigned_to')
      .in('status', ABIERTOS_L).lte('next_action_date', hoy).or('is_test.is.null,is_test.eq.false').order('next_action_time', { nullsFirst: true }).limit(500),
    supabase.from('visits').select('client_name, date, encargado_name, project:projects(name)').eq('tipo', 'recontacto').eq('status', 'programada').lte('date', hoy).order('date').limit(100),
    supabase.from('advisors').select('id, full_name'),   // leads.assigned_to es el vendedor (advisors), no el usuario
    supabase.from('projects').select('id, name'),
  ])
  const llamHoy = (ls || []).filter(l => l.next_action_date === hoy), llamAtras = (ls || []).length - llamHoy.length
  const rcHoy = (rc || []).filter(r => r.date === hoy), rcAtras = (rc || []).length - rcHoy.length
  if (!tareas.length && !(visitas || []).length && !(ls || []).length && !(rc || []).length) return
  const primer = s => String(s || '').split(' ')[0]
  const quien = id => primer((perf || []).find(p => p.id === id)?.full_name)
  const proy = id => (proys || []).find(p => p.id === id)?.name || 'sin proyecto'
  const orden = (a, b) => String(a.time || (a.slot === 'tarde' ? '13:00~' : '12:00~')).localeCompare(String(b.time || (b.slot === 'tarde' ? '13:00~' : '12:00~')))
  let m = '📋 *AGENDA DEL EQUIPO — ' + diaCorto(hoy).toUpperCase() + '*\n'
  if (tareas.length) {
    m += '\n✅ *TAREAS (' + tareas.length + ')*\n'
    for (const sec of secs) {
      const ts = tareas.filter(t => t.secretary_id === sec.id).sort(orden)
      if (!ts.length) continue
      m += '\n*' + primer(sec.full_name) + '* (' + ts.length + ')\n' + ts.slice(0, 12).map(t => '• ' + (t.time ? String(t.time).slice(0, 5) + ' — ' : '') + t.title + (resaltada(t, hoy) ? ' 🔥' : '')).join('\n')
        + (ts.length > 12 ? '\n• … y ' + (ts.length - 12) + ' más' : '') + '\n'
    }
  }
  if ((visitas || []).length) m += '\n🚗 *VISITAS DE HOY (' + visitas.length + ')*\n' + visitas.slice(0, 15).map(x => '• ' + String(x.time).slice(0, 5) + ' ' + x.client_name + ' — ' + (x.project?.name || '') + (x.encargado_name ? ' (' + primer(x.encargado_name) + ')' : '')).join('\n') + '\n'
  if ((ls || []).length) {
    const ICP = { llamada: '📞', videollamada: '🎥', whatsapp: '💬', visita: '🚗' }
    m += '\n📞 *LLAMADAS DE HOY (' + llamHoy.length + ')*\n' + (llamHoy.length ? llamHoy.slice(0, 15).map(l => '• ' + (l.next_action_time ? String(l.next_action_time).slice(0, 5) + ' ' : '') + (ICP[l.next_action_tipo] ? ICP[l.next_action_tipo] + ' ' : '') + (l.full_name || 'SIN NOMBRE') + ' — ' + proy(l.project_id) + (l.assigned_to ? ' (' + quien(l.assigned_to) + ')' : ' (sin vendedor)')).join('\n') + (llamHoy.length > 15 ? '\n• … y ' + (llamHoy.length - 15) + ' más' : '') : '• Ninguna para hoy.') + '\n'
    if (llamAtras) m += '⚠️ Además ' + llamAtras + ' atrasada(s) de días anteriores.\n'
  }
  if ((rc || []).length) m += '\n🔁 *RECONTACTOS DE VISITAS:* ' + rcHoy.length + ' para hoy' + (rcAtras ? ' · ⚠️ ' + rcAtras + ' atrasado(s)' : '') + '\n'
  m += notaPrivadas(privadas)
  if ((ls || []).length || (rc || []).length) m += '\nLos teléfonos: escríbele *llamadas* al bot por privado.'
  await aGrupo('administracion', m)
}

// C5 (2.2, sql/251): las reservas VERBALES vencen solas (00:05) y se avisa el día antes (7:30)
async function quienReservo(r) {
  if (r.created_by) { const { data } = await supabase.from('secretaries').select('phone').eq('user_id', r.created_by).eq('active', true).limit(1); if (data && data[0]?.phone) return data[0].phone }
  return ADMIN || null
}
async function vencerReservas(hoy) {
  const { data: rs } = await supabase.from('reservas').select('id, cliente_nombre, vence, created_by, lot:lots(mz, lt, project:projects(name))').eq('estado', 'vigente').lt('vence', hoy)
  for (const r of (rs || [])) {
    const { data: ok } = await supabase.rpc('liberar_reserva', { p_reserva: r.id, p_estado: 'vencida' })
    if (!ok) continue
    const a = await quienReservo(r)
    if (a) await enviar(a, '🔖 *Venció la reserva* del lote ' + (r.lot ? r.lot.mz + '-' + r.lot.lt + ' (' + (r.lot.project?.name || '') + ')' : '') + ' a nombre de *' + r.cliente_nombre + '*. El lote volvió a quedar *disponible*.', { tipo: 'secretaria', interno: true })
  }
  if ((rs || []).length) log('RESERVAS: ' + rs.length + ' vencida(s), lotes liberados')
}
async function avisarReservasPorVencer(hoy) {
  const { data: rs } = await supabase.from('reservas').select('id, cliente_nombre, telefono, vence, created_by, lot:lots(mz, lt, project:projects(name))').eq('estado', 'vigente').eq('vence', hoy).is('aviso_previo_at', null)
  for (const r of (rs || [])) {
    await supabase.from('reservas').update({ aviso_previo_at: new Date().toISOString() }).eq('id', r.id)
    const a = await quienReservo(r)
    if (a) await enviar(a, '🔖 *Hoy vence la reserva* del lote ' + (r.lot ? r.lot.mz + '-' + r.lot.lt + ' (' + (r.lot.project?.name || '') + ')' : '') + ' a nombre de *' + r.cliente_nombre + '*' + (r.telefono ? ' (+' + r.telefono + ')' : '') + '. Si no se separa hoy, mañana el lote vuelve a quedar disponible.', { tipo: 'secretaria', interno: true })
  }
}
// D3 (3.1, sql/255): las subidas de precio programadas POR FECHA se aplican solas ese día (00:05)
// y se avisa a quien la programó (o al ADMIN) por Telegram. Las de meta de obra van con botón.
async function subidasDelDia(hoy) {
  const { data: ss } = await supabase.from('subidas_precio').select('id, nombre, created_by, project:projects(name)')
    .eq('estado', 'programada').eq('condicion', 'fecha').lte('fecha', hoy)
  for (const s of (ss || [])) {
    const { data: r, error } = await supabase.rpc('aplicar_subida', { p_subida: s.id })
    const a = await quienReservo({ created_by: s.created_by })
    if (error) { log('SUBIDA ' + s.nombre + ':', error.message); if (a) await enviar(a, '⚠️ No se pudo aplicar la subida de precios *' + s.nombre + '* (' + (s.project?.name || '') + '): ' + error.message, { tipo: 'secretaria', interno: true }); continue }
    log('SUBIDA DE PRECIOS aplicada: ' + s.nombre + ' · ' + (r?.lotes ?? 0) + ' lotes')
    const txt = '📈 *Subida de precios aplicada*: ' + s.nombre + ' (' + (s.project?.name || '') + ') · ' + (r?.lotes ?? 0) + ' lote(s) con el precio nuevo. El detalle y el historial: panel → Ventas → Precios y bonos.'
    const enGrupo = await aGrupo('gerencia', txt)   // 1 dic 2026: también al grupo GERENCIA
    if (a && !(enGrupo && await estaEnGrupo(enGrupo, a))) await enviar(a, txt, { tipo: 'secretaria', interno: true })
  }
}
// C6: ventas que llevan más de venta_alerta_dias sin avanzar (misma regla que el panel, AvanceVenta.jsx)
async function ventasDetenidas() {
  const alerta = parseInt(await ajuste('venta_alerta_dias', '7')) || 7
  let filas = []
  for (let desde = 0; ; desde += 1000) {
    const { data } = await supabase.from('ventas_avance').select('*').in('status', ['en_proceso', 'pagado']).range(desde, desde + 999)
    filas = filas.concat(data || []); if (!data || data.length < 1000) break
  }
  const completa = a => (a.venta_directa || a.separacion_at) && (a.contrato_generado_at || a.firmado_at) && a.firmado_at
    && (!a.comision_id || ((a.comision_solicitada_at || a.comision_pagada_at) && (a.hoja_firmada_at || a.comision_pagada_at) && a.comision_pagada_at))
  return { n: filas.filter(a => a.status !== 'expropiado' && !completa(a) && a.ultimo_paso_at && Math.floor((Date.now() - new Date(a.ultimo_paso_at)) / 86400000) > alerta).length, alerta }
}

// B3 (2.3, sql/254): el REPORTE SEMANAL para la reunión del lunes — lo arma reporte_semanal() en
// la base (sin el tope de 1000 filas). Sale el domingo en la noche (sec_semanal_hora, 20:00) a
// los destinatarios del resumen que sean gerencia o superusuario, y a pedido con "semanal".
// Las tareas arrastradas respetan la privacidad de cada una (el superusuario ve todo).
function partirMensaje(texto, max = 3800) {
  const partes = []; let cur = ''
  for (const bloque of String(texto).split('\n\n')) {
    if (cur && (cur.length + bloque.length + 2) > max) { partes.push(cur); cur = '' }
    cur += (cur ? '\n\n' : '') + (bloque.length > max ? bloque.slice(0, max - 2) + '…' : bloque)
  }
  if (cur) partes.push(cur)
  return partes
}
async function armarSemanal(desde, hasta, v) {
  const { data: r, error } = await supabase.rpc('reporte_semanal', { p_desde: desde, p_hasta: hasta })
  if (error) throw new Error(error.message)
  const soles = n => 'S/ ' + Math.round(Number(n || 0)).toLocaleString('es-PE')
  const corto = s => String(s || '').replace(/^(LAS|LOS|EL|LA)\s+/i, '')
  const suma = (l, k) => (l || []).reduce((s, x) => s + Number(x[k] || 0), 0)
  let m = '📆 *REPORTE SEMANAL* — ' + diaCorto(desde) + ' al ' + diaCorto(hasta)
  m += '\n\n✅ *CUMPLIMIENTO*\n' + ((r.tareas || []).length
    ? r.tareas.map(t => '• ' + t.persona.split(' ')[0] + ': ' + t.hechas + '/' + t.total + (t.total ? ' (' + Math.round(t.hechas / t.total * 100) + '%)' : '') + (t.pausadas ? ' · ' + t.pausadas + ' pausada(s)' : '') + (t.extras ? ' · ' + t.extras + ' extra(s)' : '')).join('\n')
    : 'Sin tareas esta semana.')
  const arr = (r.arrastradas || []).filter(t => puedeVerTarea(t, v))
  if (arr.length) m += '\n\n↪ *ARRASTRADAS 3+ VECES (' + arr.length + ')*\n' + arr.slice(0, 20).map(t => '• ' + t.persona.split(' ')[0] + ': ' + t.title + ' ↪×' + t.arrastres).join('\n') + (arr.length > 20 ? '\n…y ' + (arr.length - 20) + ' más' : '')
  m += '\n\n💼 *EMBUDO POR PROYECTO*\n_(leads nuevos · con seguimiento · visitas · separaciones · ventas)_\n' + ((r.embudo_proyecto || []).length
    ? r.embudo_proyecto.map(p => '• ' + corto(p.proyecto) + ': ' + [p.leads, p.contactados, p.visitas, p.separaciones, p.ventas].join(' · ')).join('\n')
    : 'Sin movimiento comercial.')
  if ((r.embudo_asesor || []).length) m += '\n\n🧑‍💼 *POR ASESOR*\n_(leads asignados · seguimientos · separaciones · ventas)_\n' + r.embudo_asesor.slice(0, 15).map(a => '• ' + a.asesor + ': ' + [a.asignados, a.seguimientos, a.separaciones, a.ventas].join(' · ')).join('\n')
  if ((r.cobranza || []).length) m += '\n\n💵 *COBRANZA*\n' + r.cobranza.map(c => '• ' + corto(c.proyecto) + ': cobrado ' + soles(c.cobrado) + (c.morosos ? ' · ' + c.morosos + ' con vencidas (' + soles(c.vencido) + ')' : '')).join('\n')
    + '\n*Total:* cobrado ' + soles(suma(r.cobranza, 'cobrado')) + ' · vencido ' + soles(suma(r.cobranza, 'vencido'))
  if ((r.gastos || []).length) m += '\n\n🧾 *GASTOS*\n' + r.gastos.map(g => '• ' + corto(g.proyecto) + ': ' + soles(g.pagado) + ' pagado' + (g.n_pagados ? ' (' + g.n_pagados + ')' : '') + (g.por_aprobar ? ' · ' + g.por_aprobar + ' por aprobar' : '')).join('\n')
    + '\n*Total pagado:* ' + soles(suma(r.gastos, 'pagado'))
  m += '\n\n📎 Detalle e impresión: panel → Más herramientas → Reporte semanal.'
  return partirMensaje(m)
}
async function enviarSemanal(hoy) {
  let destinos = []
  try { const d = JSON.parse(await ajuste('sec_resumen_destinos', '[]')); if (Array.isArray(d)) destinos = d.map(x => soloDig(x)).filter(x => x.length >= 9) } catch {}
  if (!destinos.length && ADMIN) destinos = [ADMIN]
  const desde = masDias(hoy, -6)
  let n = 0
  // 1 dic 2026: al grupo GERENCIA (si está puesto, solo tareas 'equipo') y por privado a quien no está en él
  const enGrupo = await aGrupoReporte('gerencia', (await armarSemanal(desde, hoy, VISOR_GRUPO)).join('\n\n'))
  for (const dest of new Set(destinos)) {
    if (enGrupo && await estaEnGrupo(enGrupo, dest)) continue
    const v = await visorDe(dest)
    if (!v.superuser && !v.gerencia) continue   // lleva montos: solo gerencia y superusuario
    for (const parte of await armarSemanal(desde, hoy, v)) await enviar(dest, parte, { tipo: 'secretaria', interno: true })
    n++
  }
  log('SEMANAL: reporte ' + desde + ' al ' + hoy + (enGrupo ? ' al grupo GERENCIA y' : '') + ' enviado a ' + n + ' persona(s)')
}

// B2: lo comercial del día para el cierre de las 18:00 (solo gerencia y superusuario)
async function comercialDelDia(hoy) {
  const desde = desdeLima(hoy)
  const sinPrueba = q => q.or('is_test.is.null,is_test.eq.false')
  const [proys, leadsHoy, sinAtender, sinVend, acts, cerradas, sinCerrar, seps, ventas, pagos, gastos] = await Promise.all([
    supabase.from('projects').select('id, name'),
    sinPrueba(supabase.from('leads').select('project_id').gte('created_at', desde)),
    sinPrueba(supabase.from('leads').select('id', { count: 'exact', head: true }).eq('status', 'nuevo').is('ultimo_contacto_at', null)),
    sinPrueba(supabase.from('leads').select('id', { count: 'exact', head: true }).in('status', ABIERTOS_L).is('assigned_to', null)),
    supabase.from('lead_activities').select('tipo').gte('created_at', desde).not('created_by', 'is', null),
    supabase.from('visits').select('resultado').gte('closed_at', desde),
    supabase.from('visits').select('id', { count: 'exact', head: true }).eq('status', 'programada').eq('tipo', 'visita').lt('date', hoy),
    supabase.from('separations').select('amount').gte('created_at', desde),
    supabase.from('sales').select('id').gte('created_at', desde).neq('status', 'anulado'),
    supabase.from('daily_income').select('amount').eq('origin', 'sistema').gte('created_at', desde),
    supabase.from('expenses').select('amount').eq('status', 'solicitado'),
  ])
  const soles = n => 'S/ ' + Math.round(Number(n || 0)).toLocaleString('es-PE')
  const suma = r => (r.data || []).reduce((s, x) => s + Number(x.amount || 0), 0)
  const porProy = {}; for (const l of (leadsHoy.data || [])) { const n = (proys.data || []).find(p => p.id === l.project_id)?.name || 'SIN PROYECTO'; porProy[n] = (porProy[n] || 0) + 1 }
  const tipos = {}; for (const a of (acts.data || [])) tipos[a.tipo || 'nota'] = (tipos[a.tipo || 'nota'] || 0) + 1
  const RES = { pago_inicial: 'pagó inicial', separacion: 'separó', interesado: 'interesado', recontacto: 'recontacto', no_interesado: 'no interesado', no_vino: 'no vino' }
  const res = {}; for (const v of (cerradas.data || [])) res[v.resultado] = (res[v.resultado] || 0) + 1
  return '\n💼 *LO COMERCIAL DE HOY*\n'
    + '• Leads nuevos: ' + (leadsHoy.data || []).length + (Object.keys(porProy).length ? ' (' + Object.entries(porProy).sort((a, b) => b[1] - a[1]).map(([k, n]) => k.split(' ').slice(-2).join(' ') + ' ' + n).join(', ') + ')' : '') + '\n'
    + '• Sin atender: ' + (sinAtender.count ?? 0) + ' en "nuevo" sin contacto · ' + (sinVend.count ?? 0) + ' sin vendedor\n'
    + '• Seguimiento registrado: ' + (Object.keys(tipos).length ? Object.entries(tipos).map(([k, n]) => n + ' ' + (k === 'nota' ? 'nota(s)' : k === 'llamada' ? 'llamada(s)' : k)).join(' · ') : 'nada') + '\n'
    + '• Visitas cerradas: ' + (cerradas.data || []).length + (Object.keys(res).length ? ' (' + Object.entries(res).map(([k, n]) => n + ' ' + (RES[k] || k)).join(', ') + ')' : '') + ((sinCerrar.count || 0) ? ' · ⚠️ ' + sinCerrar.count + ' pasada(s) sin cerrar' : '') + '\n'
    + '• Separaciones: ' + (seps.data || []).length + ((seps.data || []).length ? ' (' + soles(suma(seps)) + ')' : '') + ' · Ventas: ' + (ventas.data || []).length + '\n'
    + '• Pagos recibidos: ' + (pagos.data || []).length + ' por ' + soles(suma(pagos)) + '\n'
    + '• Gastos por aprobar: ' + (gastos.data || []).length + ((gastos.data || []).length ? ' por ' + soles(suma(gastos)) : '') + '\n'
    + await ventasDetenidas().then(v => v.n ? '• 🧾 Ventas detenidas (más de ' + v.alerta + ' días sin avanzar): ' + v.n + ' (Ventas y contratos → Detenidas)\n' : '', () => '')
}

async function secretariaTick() {
  try {
    if (!(await flag('bot_activo'))) return
    if (!(await flag('seguimiento_activo'))) return
    const hoy = secHoy(), hhmm = secHora(), dow = secDow()
    const md = await brain('secretaria')
    const { data: secs } = await supabase.from('secretaries').select('*').eq('active', true).neq('seguimiento', false)
    if (!secs || !secs.length) return

    // 0) ARRASTRE (28 nov 2026, A3): una vez al día, pasada la medianoche y ANTES del saludo,
    //    lo que quedó abierto en días anteriores pasa solo a hoy (con contador) y las pausadas
    //    cuya fecha llegó vuelven a pendiente. Las rutinas no se arrastran: se repiten solas.
    if (hhmm >= '00:05' && (await ajuste('sec_arrastre_fecha', '')) !== hoy) {
      await setAjuste('sec_arrastre_fecha', hoy)
      await arrastrarTareas(hoy).catch(e => log('ARRASTRE:', String(e.message || e)))
      await vencerReservas(hoy).catch(e => log('RESERVAS:', String(e.message || e)))
      await subidasDelDia(hoy).catch(e => log('SUBIDAS DE PRECIO:', String(e.message || e)))
    }
    // 0b) ausencias (cada 5 min) y aviso de tareas asignadas con su acuse (A6)
    await aplicarAusencias(hoy).catch(e => log('AUSENCIAS:', String(e.message || e)))
    await avisarAsignaciones().catch(e => log('ASIGNACIONES:', String(e.message || e)))

    // 1) generar tareas del dia desde las rutinas (idempotente)
    const { data: rutinas } = await supabase.from('secretary_routines').select('*').eq('active', true)
    for (const r of (rutinas || [])) {
      if (!(r.days || []).includes(dow)) continue
      if (!secs.find(s => s.id === r.secretary_id)) continue
      // si ya existe una fila para esta rutina en este día (aunque esté cancelada o editada), no regenerar
      const { data: ex } = await supabase.from('secretary_tasks').select('id').eq('routine_id', r.id).eq('date', hoy).limit(1)
      if (ex && ex.length) continue
      const { error } = await supabase.from('secretary_tasks').insert({ secretary_id: r.secretary_id, routine_id: r.id, title: r.title, date: hoy, slot: r.slot, category: r.category || 'administrativa' })
      if (error && !/duplicate|unique/i.test(error.message)) log('SEC gen:', error.message)
    }

    // 1b) SALUDO MATUTINO (default 07:30): buenos días con TODOS los pendientes del día y su hora
    if ((await ajuste('sec_saludo_activo', '1')) !== '0') {
      const saludoHora = String(await ajuste('sec_saludo_hora', '07:30')).slice(0, 5)
      if (hhmm >= saludoHora && (await ajuste('sec_saludo', '')) !== hoy) {
        await setAjuste('sec_saludo', hoy)
        // B1 (28 nov 2026): lo de hoy + urgente + esperando respuesta + próximos 3 días, y el día del equipo a gerencia
        await resumenManana(secs, hoy, md).catch(e => log('RESUMEN MAÑANA:', String(e.message || e)))
        await avisarReservasPorVencer(hoy).catch(e => log('RESERVAS POR VENCER:', String(e.message || e)))
      }
    }

    // 2) PASES DE LISTA configurables: a cada hora fijada (1 vez al día c/u), re-pregunta
    //    lo que sigue pendiente sin responder. Se configura desde el panel (cerebro Seguimiento).
    let checkins = ['11:00', '16:30']
    try { const c = JSON.parse(await ajuste('sec_checkins', '["11:00","16:30"]')); if (Array.isArray(c) && c.length) checkins = c } catch {}
    for (const horaRaw of checkins) {
      const hora = String(horaRaw).slice(0, 5)
      if (hhmm < hora) continue
      if ((await ajuste('sec_ci_' + hora, '')) === hoy) continue   // ya se hizo hoy a esa hora
      await setAjuste('sec_ci_' + hora, hoy)
      const { data: pend } = await supabase.from('secretary_tasks').select('*').eq('date', hoy).in('status', ['pendiente', 'en_proceso']).or('answered_at.is.null,status.eq.en_proceso').neq('cancelada', true)
      // el pase de la MAÑANA pregunta solo lo de la mañana (lo que dice la pantalla de Tareas:
      // 🌅 / 🌇 = cuándo pasa lista); desde la 1 p. m. pregunta todo lo que siga abierto
      const deTurno = tk => hora >= '13:00' || (tk.time ? String(tk.time).slice(0, 5) < '13:00' : tk.slot !== 'tarde')
      // A8 (1.3): lo que espera a otra tarea sin terminar no se pregunta todavía
      const bloqP = await bloqueadasDe(pend)
      const porSec = {}
      for (const tk of (pend || []).filter(deTurno).filter(tk => !(tk.depende_de && bloqP.has(tk.depende_de)))) (porSec[tk.secretary_id] = porSec[tk.secretary_id] || []).push(tk)
      const momento = hhmm < '12:00' ? 'la mañana' : hhmm < '18:00' ? 'la tarde' : 'hoy'
      for (const [sid, tareas] of Object.entries(porSec)) {
        const sec = secs.find(s => s.id === sid)
        if (!sec) continue
        tareas.sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')))
        let n = 0
        const lista = tareas.map(tk => { n++; tk.ask_index = n; return '*' + n + '.* ' + tk.title }).join('\n')
        await supabase.from('secretary_tasks').update({ ask_index: null }).eq('secretary_id', sid).eq('date', hoy)   // lo ya contestado suelta su número
        for (const tk of tareas) await supabase.from('secretary_tasks').update({ ask_index: tk.ask_index, asked_at: new Date().toISOString(), reminded_at: null, answered_at: null }).eq('id', tk.id)   // lo EN PROCESO se vuelve a preguntar
        const nombre = (sec.full_name || '').split(' ')[0]
        const msj = secTpl(md, 'PREGUNTA', { nombre, lista, momento }, 'Hola {nombre} 👋 ¿cómo va todo? Pasando lista de tus actividades de {momento}:\n\n{lista}\n\nRespóndeme *LISTO* si ya completaste todo, o los *números* de lo que ya está (ej: 1 y 3). 🙌')
        await enviar(sec.phone, msj, { tipo: 'secretaria', interno: true })
      }
    }

    // 2b) A9 (28 nov 2026): aviso X minutos ANTES de la hora de cada tarea (sec_aviso_antes_min,
    //     30 por defecto; 0 = a la hora exacta). Configurable: se puede apagar.
    const { data: conHora } = (await ajuste('sec_aviso_hora', '1')) === '0' ? { data: [] }
      : await supabase.from('secretary_tasks').select('*').eq('date', hoy).in('status', ['pendiente', 'en_proceso']).is('notified_at', null).not('time', 'is', null).neq('cancelada', true)
    const antes = Math.max(0, Math.min(240, parseInt(await ajuste('sec_aviso_antes_min', '30')) || 0))
    const aMin = h => { const [a, b] = String(h).slice(0, 5).split(':').map(Number); return a * 60 + b }
    const bloqH = await bloqueadasDe(conHora)
    for (const tk of (conHora || [])) {
      const faltan = aMin(tk.time) - aMin(hhmm)
      if (faltan > antes) continue
      if (tk.depende_de && bloqH.has(tk.depende_de)) continue   // A8: espera a otra tarea
      const sec = secs.find(s => s.id === tk.secretary_id)
      if (!sec) continue
      await supabase.from('secretary_tasks').update({ notified_at: new Date().toISOString() }).eq('id', tk.id)
      if (faltan < -60) continue   // la hora ya pasó hace rato (el agente estuvo caído): no se avisa tarde
      const nombre = (sec.full_name || '').split(' ')[0], hora = String(tk.time).slice(0, 5)
      const rec = tk.recurso_id ? await nombreRecurso(tk.recurso_id) : ''
      await enviar(sec.phone, secTpl(md, 'AVISO_HORA', { nombre, titulo: tk.title, hora, minutos: String(Math.max(0, faltan)) },
        (faltan > 0 ? '⏰ {nombre}, en {minutos} min: *{titulo}* ({hora})' : '📌 {nombre}, ahora: *{titulo}* ({hora})') + (rec ? ' · 🚚 ' + rec : '') + '. Cuando esté, respóndeme *LISTO*. 🙌'), { tipo: 'secretaria', interno: true })
    }

    // 3) recordatorio unico a los 45 min sin respuesta (configurable: se puede apagar)
    const lim = new Date(Date.now() - 45 * 60000).toISOString()
    const { data: sinResp } = (await ajuste('sec_recordatorio', '1')) === '0' ? { data: [] }
      : await supabase.from('secretary_tasks').select('*').eq('date', hoy).in('status', ['pendiente', 'en_proceso']).is('answered_at', null).is('reminded_at', null).not('asked_at', 'is', null).lt('asked_at', lim).neq('cancelada', true)
    const porSec2 = {}
    for (const tk of (sinResp || [])) (porSec2[tk.secretary_id] = porSec2[tk.secretary_id] || []).push(tk)
    for (const [sid, tareas] of Object.entries(porSec2)) {
      const sec = secs.find(s => s.id === sid)
      if (!sec) continue
      const lista = tareas.map(tk => '*' + tk.ask_index + '.* ' + tk.title).join('\n')
      const nombre = (sec.full_name || '').split(' ')[0]
      for (const tk of tareas) await supabase.from('secretary_tasks').update({ reminded_at: new Date().toISOString() }).eq('id', tk.id)
      await enviar(sec.phone, secTpl(md, 'RECORDATORIO', { nombre, lista }, 'Hola {nombre}, te reenvío el checklist pendiente:\n\n{lista}\n\n¿Cómo vamos? Respóndeme *LISTO* o los números de lo avanzado 💪'), { tipo: 'secretaria', interno: true })
    }

    // 3b) feedback de fin de dia: ¿hiciste algo extra? (configurable: se puede apagar)
    const hfeed = await ajuste('hora_feedback_sec', '17:30')
    if ((await ajuste('sec_feedback', '1')) !== '0' && hhmm >= hfeed && hhmm < String(await ajuste('hora_resumen_sec', '18:00')).slice(0, 5)) {
      // solo se pide feedback a quien SÍ tuvo actividades hoy (sin nada configurado = silencio)
      const { data: fdTasks } = await supabase.from('secretary_tasks').select('secretary_id, status, asked_at, answered_at, answer').eq('date', hoy).neq('cancelada', true)
      const secConTareas = new Set((fdTasks || []).map(t => t.secretary_id))
      // con la lista de la tarde sin contestar no se pregunta: su respuesta se leería como la de esas tareas
      const conListaAbierta = new Set((fdTasks || []).filter(t => ['pendiente', 'en_proceso'].includes(t.status) && t.asked_at && !t.answered_at && !String(t.answer || '').startsWith(AUN_NO)).map(t => t.secretary_id))
      for (const sec of secs) {
        if (!secConTareas.has(sec.id) || conListaAbierta.has(sec.id)) continue
        if (sec.feedback_asked === hoy) continue
        await supabase.from('secretaries').update({ feedback_asked: hoy }).eq('id', sec.id)
        const nombre = (sec.full_name || '').split(' ')[0]
        await enviar(sec.phone, secTpl(md, 'FEEDBACK', { nombre }, '{nombre}, antes de cerrar el día 📝 ¿hiciste hoy algo EXTRA fuera de tus actividades programadas? Si sí, cuéntame brevemente qué fue; si no, respóndeme *NO*. 🙌'), { tipo: 'secretaria', interno: true })
      }
    }

    // (los recordatorios de visita se movieron a visitasTick — motor propio, ya no dependen de secretarias)

    // 3d) separaciones: por vencer (<=2 dias) y vencidas (lote bloqueado) — un barrido al dia
    const hsep = await ajuste('hora_aviso_sep', '09:00')
    if (hhmm >= hsep && (await ajuste('sep_aviso_fecha', '')) !== hoy) {
      await setAjuste('sep_aviso_fecha', hoy)
      const { data: seps } = await supabase.from('separations').select('*, lot:lots(mz, lt), client:clients(full_name)').eq('status', 'vigente')
      const porVencer = [], vencidas = []
      // aviso puntual a quien la registró, tenga o no seguimiento de tareas
      const { data: registradores } = await supabase.from('secretaries').select('user_id, phone').eq('active', true).not('user_id', 'is', null)
      for (const sp of (seps || [])) {
        const lim = sp.extended_until || sp.expiration_date
        if (!lim) continue
        const dias = Math.round((new Date(lim + 'T12:00:00') - new Date(hoy + 'T12:00:00')) / 86400000)
        const item = { sp, lim, dias, lote: sp.lot ? 'Mz ' + sp.lot.mz + ' Lt ' + sp.lot.lt : 'lote', cli: (sp.client && sp.client.full_name) || 'cliente' }
        if (dias < 0) vencidas.push(item)
        else if (dias <= 2) porVencer.push(item)
      }
      const txtDias = d => d === 0 ? 'vence HOY' : d === 1 ? 'vence manana' : 'vence en ' + d + ' dias'
      // aviso individual a la secretaria que registro la separacion (una sola vez por etapa)
      for (const it of porVencer) {
        if (it.sp.aviso_previo_at || !it.sp.created_by) continue
        const creadora = (registradores || []).find(s => s.user_id === it.sp.created_by)
        if (!creadora) continue
        await supabase.from('separations').update({ aviso_previo_at: new Date().toISOString() }).eq('id', it.sp.id)
        await enviar(creadora.phone, '⏳ *SEPARACION POR VENCER* — ' + it.lote + '\nCliente: *' + it.cli + '*\nLimite: *' + fmtFechaEs(it.lim) + '* (' + txtDias(it.dias) + ')\n\nCoordina el pago de la inicial, o pide al administrador extender el plazo antes de que el lote se bloquee. 🙌', { tipo: 'secretaria', interno: true })
      }
      for (const it of vencidas) {
        if (it.sp.aviso_vencida_at) continue
        await supabase.from('separations').update({ aviso_vencida_at: new Date().toISOString() }).eq('id', it.sp.id)
        const creadora = it.sp.created_by ? (registradores || []).find(s => s.user_id === it.sp.created_by) : null
        if (creadora) await enviar(creadora.phone, '🔒 *SEPARACION VENCIDA* — ' + it.lote + '\nCliente: *' + it.cli + '*\nVencio el ' + fmtFechaEs(it.lim) + '.\n\nEl lote quedo BLOQUEADO (no se puede vender ni liberar) hasta que el administrador decida: extender el plazo o marcar perdida.', { tipo: 'secretaria', interno: true })
      }
      // resumen agrupado al administrador (se repite cada dia mientras haya vencidas sin resolver)
      if ((porVencer.length || vencidas.length) && ADMIN) {
        // SOLO SI CAMBIO ALGO. Antes se repetia identico todos los dias mientras
        // hubiera vencidas sin resolver: 28 separaciones viejas hicieron que el
        // aviso llegara igual durante meses, y un mensaje que se repite sin
        // cambios se deja de leer — justo el dia que traiga algo nuevo, nadie lo
        // va a mirar. Se guarda la huella de lo avisado y se calla si es lo mismo.
        const huella = [...vencidas, ...porVencer].map(it => it.sp.id).sort().join(',')
        const previa = await ajuste('sep_huella', '')
        if (huella && huella !== previa) {
          await setAjuste('sep_huella', huella)
          let m = '📌 *SEPARACIONES — ' + fmtFechaEs(hoy) + '*\n'
          if (vencidas.length) { m += '\n🔒 *VENCIDAS — lote bloqueado, decide extender o perdida (Mapa de lotes):*\n'; for (const it of vencidas) m += '• ' + it.lote + ' — ' + it.cli + ' (vencio ' + fmtFechaEs(it.lim) + ')\n' }
          if (porVencer.length) { m += '\n⏳ *POR VENCER:*\n'; for (const it of porVencer) m += '• ' + it.lote + ' — ' + it.cli + ' (' + txtDias(it.dias) + ', ' + fmtFechaEs(it.lim) + ')\n' }
          m += '\n_Este aviso solo vuelve cuando cambie la lista._'
          await enviar(ADMIN, m.trim(), { tipo: 'aviso_admin', interno: true })
        } else {
          log('separaciones: la lista no cambio, no se repite el aviso')
        }
      } else if (ADMIN) {
        await setAjuste('sep_huella', '')   // no queda ninguna: la proxima que aparezca vuelve a avisar
      }
    }

    // 3b) REPORTE SEMANAL (B3, 2.3): el domingo en la noche, para la reunión del lunes
    if (dow === 7 && (await ajuste('sec_semanal_activo', '1')) !== '0'
        && hhmm >= String(await ajuste('sec_semanal_hora', '20:00')).slice(0, 5) && (await ajuste('sec_semanal_fecha', '')) !== hoy) {
      await setAjuste('sec_semanal_fecha', hoy)
      await enviarSemanal(hoy).catch(e => log('SEMANAL:', String(e.message || e)))
    }

    // 4) resumen diario: al administrador o a quienes se elijan en el panel (27 nov 2026:
    //    "debe llegar a gerencia y ser configurable"). sec_resumen_destinos = ["51...", ...]
    const hres = await ajuste('hora_resumen_sec', '18:00')
    if (hhmm >= hres && (await ajuste('sec_resumen_fecha', '')) !== hoy) {
      await setAjuste('sec_resumen_fecha', hoy)
      const { data: delDia } = await supabase.from('secretary_tasks').select('*').eq('date', hoy).neq('cancelada', true)
      const todas = (delDia || []).filter(t => secs.some(s => s.id === t.secretary_id))   // solo quienes tienen seguimiento
      if (todas && todas.length) {
        // lo preguntado y sin cerrar: si contestó "todavía no" queda NO HECHA; si nunca contestó, SIN RESPUESTA
        for (const tk of todas) if (tk.status === 'pendiente' && tk.asked_at && !tk.answered_at) {
          tk.status = String(tk.answer || '').startsWith(AUN_NO) ? 'no_hecha' : 'sin_respuesta'
          await supabase.from('secretary_tasks').update({ status: tk.status, answered_at: tk.status === 'no_hecha' ? new Date().toISOString() : null }).eq('id', tk.id)
        }
        // 28 nov 2026 (entrega 1.2): cada destinatario recibe SOLO lo que puede ver (privacidad
        // por tarea); REGLA DEL DUEÑO: el superusuario ve todo. Más lo asignado sin acuse.
        const nomSec = id => (secs.find(s => s.id === id)?.full_name || '').split(' ')[0]
        const { data: sinAcuse0 } = await supabase.from('secretary_tasks').select('id, title, date, secretary_id, creada_por_sec, creada_por_nombre, visibilidad, visible_para, asignada_aviso_at')
          .is('acuse_at', null).not('asignada_aviso_at', 'is', null).lt('asignada_aviso_at', new Date(Date.now() - 24 * 3600e3).toISOString())
          .in('status', ['pendiente', 'en_proceso']).neq('cancelada', true).limit(50)
        const sinAcuse = (sinAcuse0 || []).filter(t => secs.some(s => s.id === t.secretary_id))
        const armarDetalle = lista => {
        let detalle = ''
        for (const sec of secs) {
          const ts = lista.filter(tk => tk.secretary_id === sec.id)
          if (!ts.length) continue
          const extras = ts.filter(tk => tk.category === 'extra').length
          const base = ts.filter(tk => tk.category !== 'extra')
          // 28 nov 2026: con los estados nuevos (en proceso, pausada con motivo) y lo arrastrado
          const cuenta = s => base.filter(tk => tk.status === s).length
          detalle += '\n*' + sec.full_name + '* — ' + cuenta('hecha') + '/' + base.length + ' cumplidas'
            + (cuenta('en_proceso') ? ' · ' + cuenta('en_proceso') + ' en proceso' : '') + (cuenta('pausada') ? ' · ' + cuenta('pausada') + ' pausada(s)' : '')
            + (extras ? ' · ' + extras + ' extra(s) 💪' : '') + '\n'
          const ICONO = { hecha: '✅', en_proceso: '◐', pausada: '⏸', no_hecha: '❌', sin_respuesta: '😶', pendiente: '⏳' }
          for (const tk of ts) detalle += '  ' + (ICONO[tk.status] || '⏳') + ' ' + (tk.visibilidad && tk.visibilidad !== 'equipo' ? '🔒' : '') + (tk.category === 'gerencia' ? '[G] ' : tk.category === 'extra' ? '[EXTRA] ' : '') + tk.title
            + (tk.status === 'en_proceso' && tk.avance_total ? ' (' + (tk.avance_hecho ?? 0) + ' de ' + tk.avance_total + ')' : '')
            + (tk.status === 'pausada' ? ' (' + (tk.motivo || 'sin motivo') + (tk.reanudar_el ? ' → ' + fmtFechaEs(tk.reanudar_el) : ', sin fecha') + ')' : '')
            + (tk.arrastres ? ' ↪×' + tk.arrastres : '') + (tk.status !== 'hecha' && resaltada(tk, hoy) ? ' ⚠️' : '') + '\n'
        }
        // A3: lo que se arrastró 3+ veces o lleva 3 días hábiles sin novedad entra aparte al resumen
        const ojo = lista.filter(tk => !['hecha', 'pausada'].includes(tk.status) && tk.category !== 'extra' && resaltada(tk, hoy))
        if (ojo.length) detalle += '\n⚠️ *PARA MIRAR* (arrastradas 3+ veces o 3 días hábiles sin novedad):\n'
          + ojo.map(tk => '  • ' + nomSec(tk.secretary_id) + ': ' + tk.title + (tk.arrastres ? ' ↪×' + tk.arrastres : '')).join('\n') + '\n'
        return detalle
        }
        let destinos = []
        try { const d = JSON.parse(await ajuste('sec_resumen_destinos', '[]')); if (Array.isArray(d)) destinos = d.map(x => String(x).replace(/\D/g, '')).filter(x => x.length >= 9) } catch {}
        if (!destinos.length && ADMIN) destinos = [ADMIN]
        // B2 (1.3): lo comercial del día, solo para gerencia y superusuario (lleva montos)
        const comercial = await comercialDelDia(hoy).catch(e => { log('COMERCIAL DEL DÍA:', String(e.message || e)); return '' })
        const bloqueAcuse = sa => sa.length ? '\n📭 *ASIGNADAS SIN ACUSE* (hace más de un día nadie confirmó que las recibió):\n'
          + sa.map(tk => '  • ' + nomSec(tk.secretary_id) + ': ' + tk.title + (tk.creada_por_nombre ? ' (de ' + tk.creada_por_nombre.split(' ')[0] + ')' : '')).join('\n') + '\n' : ''
        const resumenTxt = detalle => secTpl(md, 'RESUMEN', { detalle }, '📋 *RESUMEN DEL DÍA — SECRETARIAS*\n{detalle}')
        // 28 nov 2026: al grupo GERENCIA (con lo comercial) y por privado solo a quien no está en él
        const veG = tk => puedeVerTarea(tk, VISOR_GRUPO)
        const detG = armarDetalle(todas.filter(veG)) + comercial + bloqueAcuse((sinAcuse || []).filter(veG)) + notaPrivadas(todas.filter(tk => !veG(tk)).length)
        const enGrupo = await aGrupoReporte('gerencia', resumenTxt(detG))
        for (const dest of new Set(destinos)) {
          if (enGrupo && await estaEnGrupo(enGrupo, dest)) continue
          const v = await visorDe(dest)
          const detalle = armarDetalle(todas.filter(tk => puedeVerTarea(tk, v))) + ((v.superuser || v.gerencia) ? comercial : '')
            + bloqueAcuse((sinAcuse || []).filter(tk => puedeVerTarea(tk, v)))
          if (detalle) await enviar(dest, resumenTxt(detalle), { tipo: 'secretaria', interno: true })
        }
      }
    }
  } catch (e) { log('SEC tick:', e.message) }
}

async function manejarSecretaria(jid, phone, texto) {
  const { data: secsm } = await supabase.from('secretaries').select('*').ilike('phone', '%' + String(phone).slice(-9)).limit(1)
  const sec = (secsm || [])[0]
  if (!sec) return
  const hoy = secHoy()
  const md = await brain('secretaria')
  const nombre = (sec.full_name || '').split(' ')[0]
  const { data: abiertas } = await supabase.from('secretary_tasks').select('*').eq('secretary_id', sec.id).eq('date', hoy).in('status', ['pendiente', 'en_proceso']).is('answered_at', null).not('asked_at', 'is', null).order('ask_index')
  const conIA = SEG_IA.activa() && (await ajuste('seg_ia', '1')) !== '0'
  const corta = respuestaCorta(texto)
  // ¿contesta el aviso de la hora ("⏰ en 30 min… respóndeme LISTO")? Manda lo último que se le dijo
  const avisadas = await avisadasDe(sec.id, hoy)
  if (avisadas.length) {
    const ult = (l, c) => Math.max(0, ...l.map(x => new Date(x[c]).getTime() || 0))
    const primeroAviso = !abiertas || !abiertas.length || ult(avisadas, 'notified_at') > ult(abiertas, 'asked_at')
    if (corta && !/\d/.test(texto) && primeroAviso) {
      if (avisadas.length === 1) {
        await supabase.from('secretary_tasks').update({ status: 'hecha', answered_at: new Date().toISOString(), answer: String(texto).slice(0, 300) }).eq('id', avisadas[0].id)
        await enviar(jid, secTpl(md, 'CONFIRMACION', { nombre, resumen: 'marqué: ' + avisadas[0].title }, '✅ ¡Anotado, {nombre}! {resumen}. ¡Gracias! 🙌'), { tipo: 'secretaria', interno: true })
        return
      }
      // le avisé de varias: se numeran y se pregunta cuál
      let k = Math.max(0, ...(abiertas || []).map(x => x.ask_index || 0))
      for (const x of avisadas) { x.ask_index = ++k; await supabase.from('secretary_tasks').update({ ask_index: k, asked_at: new Date().toISOString(), reminded_at: new Date().toISOString() }).eq('id', x.id) }
      await enviar(jid, '🤔 ' + nombre + ', te avisé de varias. ¿Cuál terminaste? Respóndeme con los números:\n\n' + avisadas.map(x => '*' + x.ask_index + '.* ' + x.title).join('\n'), { tipo: 'secretaria', interno: true })
      return
    }
    if (!corta && conIA && (!abiertas || !abiertas.length) && await cierreConIA(jid, sec, texto, nombre, hoy, { sinLista: true })) return
  }
  // "anota llamar al notario el lunes" sin pase de lista abierto: la IA lo propone igual
  if (conIA && (!abiertas || !abiertas.length) && pideAnotar(texto)) {
    if (await cierreConIA(jid, sec, texto, nombre, hoy, { sinLista: true })) return
  }
  // ¿contesta el "¿algo extra?"? Vale también si de su lista ya dijo "todavía no" a todo (no es una lista sin contestar)
  const soloFalta = !!(abiertas && abiertas.length) && abiertas.every(x => String(x.answer || '').startsWith(AUN_NO))
  const esperaExtra = sec.feedback_asked === hoy && sec.feedback_done !== hoy
  const esDelExtra = soloFalta && esperaExtra && !/\d/.test(texto) && !corta
  if (!abiertas || !abiertas.length || esDelExtra) {
    // ya contestó su lista y ahora avisa un cambio: "1 listo", "ya terminé los letreros". Antes se
    // perdía: lo contestado a las 11:00 ya no figuraba como abierto y el mensaje caía en silencio
    const dichas = esDelExtra ? [] : await preguntadasDe(sec.id, hoy)
    if (dichas.length) {
      const todas = /\btod[oa]s?\b/i.test(texto)
      if (corta && (/\d/.test(texto) || todas)) {
        const { hechas } = leerChecklist(texto, todas && !/\d/.test(texto) ? dichas.filter(x => x.status !== 'pausada') : dichas.filter(x => x.ask_index))
        if (hechas.length) {
          for (const x of hechas) await supabase.from('secretary_tasks').update({ status: 'hecha', answered_at: new Date().toISOString(), answer: String(texto).slice(0, 300), motivo: null, reanudar_el: null }).eq('id', x.id)
          await enviar(jid, secTpl(md, 'CONFIRMACION', { nombre, resumen: 'marqué: ' + hechas.map(x => x.title).join(', ') }, '✅ ¡Anotado, {nombre}! {resumen}. ¡Gracias! 🙌'), { tipo: 'secretaria', interno: true })
          return
        }
      } else if (!corta && conIA && !(sec.feedback_asked === hoy && sec.feedback_done !== hoy)) {
        if (await cierreConIA(jid, sec, texto, nombre, hoy, { sinLista: true })) return
      }
    }
    // ¿esta pendiente su feedback del dia?
    if (sec.feedback_asked === hoy && sec.feedback_done !== hoy) {
      // si es una PREGUNTA no la tomes como "extra". Solo gerencia/admin la responden con datos.
      if (pareceConsulta(texto)) {
        if (await puedeQA(phone) && await atenderInterno(jid, phone, texto, 'GERENCIA')) return
        await enviar(jid, secTpl(md, 'NO_ENTENDI', { nombre }, 'Si hiciste algo EXTRA hoy, cuéntamelo sin forma de pregunta 🙌 (ej: "entregué documentos en la esquina").'), { tipo: 'secretaria', interno: true })
        return
      }
      const tf = (texto || '').toLowerCase().trim()
      await supabase.from('secretaries').update({ feedback_done: hoy }).eq('id', sec.id)
      if (/^(no|nada|ninguna|ninguno|no hice|nop|negativo)\b/.test(tf) || tf.length < 3) {
        await enviar(jid, secTpl(md, 'FEEDBACK_NO', { nombre }, '¡Perfecto {nombre}, día cerrado! Gracias por tu trabajo de hoy. 🙌'), { tipo: 'secretaria', interno: true })
      } else {
        await supabase.from('secretary_tasks').insert({ secretary_id: sec.id, title: String(texto).slice(0, 200).toUpperCase(), date: hoy, slot: 'tarde', category: 'extra', status: 'hecha', answered_at: new Date().toISOString(), answer: 'REPORTADO EN FEEDBACK DEL DIA' })
        await enviar(jid, secTpl(md, 'FEEDBACK_SI', { nombre }, '💪 ¡Anotado como EXTRA del día, {nombre}! Eso suma a tu productividad. ¡Gracias! 🙌'), { tipo: 'secretaria', interno: true })
        await avisarAdminTareas('💪 EXTRA reportado por *' + sec.full_name + '*: ' + String(texto).slice(0, 200))
      }
      return
    }
    return
  }
  // cortesía suelta ("ok", "ya", "sí", "gracias", 👍): no cierra nada, esté o no la IA
  if (/^\s*(ok|oki+|okey|okay|ya|s[ií]|gracias|muchas gracias|dale|bien|vale|👍|🙌|👌|🙏)[\s.!👍🙌👌🙏]*$/iu.test(String(texto || ''))) {
    if (!soloFalta) await enviar(jid, '🤔 ' + nombre + ', ¿cuáles terminaste? Respóndeme *LISTO* si fue todo, o los números (ej: *1 y 3*).', { tipo: 'secretaria', interno: true })
    return
  }
  // CIERRE CON IA (28 nov 2026, A4): entiende la respuesta como la escribe la persona.
  // Si la IA no está, falla o no devuelve nada útil, sigue la lectura por números de abajo.
  if (conIA && !corta && await cierreConIA(jid, sec, texto, nombre, hoy, { abiertas })) return
  // "listo" suelto cuando YA contestó parte de esta lista: puede ser un "ok, gracias". No se
  // cierra el resto por adivinar: se pregunta (con "todo listo" o los números sí se cierra)
  if (corta && !/\d|\btod[oa]s?\b/i.test(texto)) {
    const desde = Math.min(...abiertas.map(x => new Date(x.asked_at).getTime() || Date.now()))
    const { data: yaDijo } = await supabase.from('secretary_tasks').select('answered_at, answer').eq('secretary_id', sec.id).eq('date', hoy).not('asked_at', 'is', null)
    if ((yaDijo || []).some(x => (x.answered_at && new Date(x.answered_at).getTime() >= desde) || String(x.answer || '').startsWith(AUN_NO))) {
      await enviar(jid, nombre + ', ¿' + (abiertas.length === 1 ? 'esta también quedó' : 'estas también quedaron') + '?\n\n' + abiertas.map(x => '*' + x.ask_index + '.* ' + x.title).join('\n') + '\n\nRespóndeme *TODO LISTO* o los números.', { tipo: 'secretaria', interno: true })
      return
    }
  }
  const t = (texto || '').toLowerCase()

  // reprogramar: "mueve la 2 para mañana", "la 1 para el 15 a las 10", "cambia la 3 al viernes"
  if (/(reprogram|mueve|muev|cambia|pasa|posterga|para (el |ma[ñn]|pasado|hoy|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)|al (lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|\d))/.test(t)) {
    const fh = parseFechaHora(t)
    if (fh.date || fh.time) {
      const { data: deHoy } = await supabase.from('secretary_tasks').select('*').eq('secretary_id', sec.id).eq('date', hoy).not('ask_index', 'is', null).order('ask_index')
      let tarea = null
      const mi = t.replace(fh.matchFecha, ' ').replace(fh.matchHora, ' ').match(/(?:la|el|n[°º]?|tarea)?\s*(\d{1,2})\b/)
      if (mi) tarea = (deHoy || []).find(x => x.ask_index === parseInt(mi[1]))
      else if ((deHoy || []).filter(x => x.status === 'pendiente').length === 1) tarea = deHoy.find(x => x.status === 'pendiente')
      if (tarea) {
        const nd = fh.date || hoy
        await supabase.from('secretary_tasks').update({ date: nd, time: fh.time, slot: fh.time ? slotDeHora(fh.time) : tarea.slot, status: 'pendiente', ask_index: null, asked_at: null, reminded_at: null, answered_at: null, notified_at: null, answer: 'REPROGRAMADA POR CHAT: ' + String(texto).slice(0, 200) }).eq('id', tarea.id)
        await enviar(jid, secTpl(md, 'REPROGRAMADA', { nombre, titulo: tarea.title, fecha: fmtFechaEs(nd), hora: fh.time ? ' a las ' + fh.time : '' }, '🔄 Listo {nombre}, moví *{titulo}* para el {fecha}{hora}. Yo te lo recuerdo. 🙌'), { tipo: 'secretaria', interno: true })
        await avisarAdminTareas('🔄 *' + sec.full_name + '* reprogramó "' + tarea.title + '" para el ' + fmtFechaEs(nd) + (fh.time ? ' ' + fh.time : ''))
        return
      }
      await enviar(jid, secTpl(md, 'NO_ENTENDI', { nombre }, '{nombre}, no te entendí 😅 Para mover una tarea dime el número y la fecha, ej: *mueve la 2 para mañana a las 10*.'), { tipo: 'secretaria', interno: true })
      return
    }
  }

  // cada número con su sí o su no (ver leerChecklist). Lo que FALTA no se cierra como
  // "no hecha": sigue pendiente y se vuelve a preguntar en el próximo pase de lista
  // (el mensaje siempre dijo "quedan como pendientes"; ahora es verdad). Si al cierre
  // de las 18:00 sigue así, recién ahí queda NO HECHA (no "sin respuesta": sí contestó).
  const yaDichas = corta && /\d/.test(texto) ? (await preguntadasDe(sec.id, hoy)).filter(x => x.ask_index && !abiertas.some(a => a.id === x.id)) : []
  const leido = leerChecklist(texto, [...abiertas, ...yaDichas])
  const { hechas, ambiguo } = leido, faltan = leido.faltan.filter(x => abiertas.some(a => a.id === x.id))
  const ahora = new Date().toISOString()
  if (ambiguo) {
    await enviar(jid, '🤔 ' + nombre + ', no me quedó claro. Dime los números de lo que ya está y de lo que falta, ej: *1 y 3 listo, 2 todavía no*.', { tipo: 'secretaria', interno: true })
    return
  }
  if (!hechas.length && !faltan.length) {
    // ya contestó todo lo que se le preguntó ("gracias", "ok, ya voy"): no se insiste
    if (abiertas.every(x => String(x.answer || '').startsWith(AUN_NO))) { log('SEC: ' + sec.full_name + ' escribió sin números ni sí/no; ya había contestado, no se insiste'); return }
    await enviar(jid, secTpl(md, 'NO_ENTENDI', { nombre }, '{nombre}, no te entendí 😅 Respóndeme *LISTO* si completaste todo, o los números de lo que ya está (ej: 1 y 3).'), { tipo: 'secretaria', interno: true })
    return
  }
  for (const x of hechas) await supabase.from('secretary_tasks').update({ status: 'hecha', answered_at: ahora, answer: String(texto).slice(0, 300), motivo: null, reanudar_el: null }).eq('id', x.id)
  // lo que falta: queda pendiente, sin el recordatorio de los 45 min (ya contestó)
  for (const x of faltan) await supabase.from('secretary_tasks').update({ reminded_at: ahora, answer: (AUN_NO + ' · ' + secHora() + ' · ' + String(texto)).slice(0, 300) }).eq('id', x.id)
  // ¿mencionó una actividad EXTRA junto a la respuesta? -> registrarla en el calendario
  const ex = hechas.length ? extraerExtra(texto) : null
  if (ex) {
    await supabase.from('secretary_tasks').insert({ secretary_id: sec.id, title: ex.toUpperCase(), date: hoy, slot: slotDeHora(secHora()), category: 'extra', status: 'hecha', answered_at: ahora, answer: 'REPORTADO JUNTO AL CHECKLIST' })
    await avisarAdminTareas('💪 EXTRA de *' + sec.full_name + '*: ' + ex)
  }
  if (hechas.length) {
    const resumen = (abiertas.every(a => hechas.some(h => h.id === a.id)) ? 'todo tu checklist quedó al día' : 'marqué: ' + hechas.map(x => x.title).join(', '))
      + (faltan.length ? '. Siguen pendientes: ' + faltan.map(x => x.title).join(', ') + ' (te pregunto de nuevo en el próximo pase de lista)' : '')
      + (ex ? '. Y anoté como EXTRA: ' + ex : '')
    await enviar(jid, secTpl(md, 'CONFIRMACION', { nombre, resumen }, '✅ ¡Anotado, {nombre}! {resumen}. ¡Gracias! 🙌'), { tipo: 'secretaria', interno: true })
  } else {
    await enviar(jid, secTpl(md, 'PENDIENTE', { nombre }, 'Anotado {nombre}, quedan como pendientes. Cualquier avance escríbeme *LISTO* o los números. 💪'), { tipo: 'secretaria', interno: true })
  }
  if (faltan.length) await avisarAdminTareas('⚠️ *' + sec.full_name + '* reporta pendientes: ' + faltan.map(x => x.title).join(' | '))
}

// ---------------------------------------------------------------------------------------
// CIERRE DEL DÍA CON IA (28 nov 2026, pedido de gerencia A4) — ver seguimiento_ia.js.
// Devuelve true si atendió el mensaje; false = que siga la lectura por números.
const pideAnotar = t => /^\s*(anota|an[oó]tame|agenda|ag[eé]ndame|apunta|ap[uú]ntame|recu[eé]rdame|recordarme|hay que|tengo que)\b/i.test(String(t || ''))
// "anoté", "agendé", "apunté" (sin \b: en JavaScript la tilde corta la palabra y nunca coincidía)
const DICE_ANOTE = /(^|[^a-záéíóúñ])(anot|agend|apunt)[eé](?![a-záéíóúñ])/i
async function cierreConIA(jid, sec, texto, nombre, hoy, { abiertas = [], sinLista = false } = {}) {
  const { data: deHoy } = await supabase.from('secretary_tasks').select('*').eq('secretary_id', sec.id).eq('date', hoy).neq('cancelada', true)
    .in('status', ['pendiente', 'en_proceso', 'pausada', 'no_hecha', 'sin_respuesta'])
    .order('ask_index', { ascending: true, nullsFirst: false }).order('time', { ascending: true, nullsFirst: false })
  if ((!deHoy || !deHoy.length) && !sinLista) return false
  // la numeración es la del último pase de lista; lo que no se preguntó va después
  let max = Math.max(0, ...(deHoy || []).map(x => x.ask_index || 0))
  const tareas = (deHoy || []).map(x => ({ ...x, n: x.ask_index || ++max }))
  const porN = new Map(tareas.map(x => [x.n, x]))
  const r = await SEG_IA.interpretar({ nombre, hoy, hora: secHora(), tareas, texto })
  if (!r) return false
  if (!r.acciones.length && !r.nuevas.length) {
    // ya contestó lo que se le preguntó y escribe "gracias" / "ok": no se insiste
    if (abiertas.length && abiertas.every(x => String(x.answer || '').startsWith(AUN_NO))) { log('SEG IA: ' + sec.full_name + ' ya había contestado, no se insiste'); return true }
    if (sinLista) return false
    await enviar(jid, r.pregunta || r.respuesta || ('🤔 ' + nombre + ', no me quedó claro. ¿Qué pasó con tus tareas?'), { tipo: 'secretaria', interno: true })
    return true
  }
  const { hechas, propuestas } = await SEG_IA.aplicar({ sec, porN, r, texto, hoy, horaAhora: secHora(), slotDeHora, AUN_NO })
  // la respuesta de la IA solo si TODO lo que dijo quedó aplicado; si no, la arma el código
  // (y nunca si dice "anoté" habiendo tareas nuevas que todavía esperan el botón)
  const todoBien = !r.descartadas && hechas.length === r.acciones.length && !(r.nuevas.length && DICE_ANOTE.test(r.respuesta || ''))
  const msj = todoBien && r.respuesta ? r.respuesta : (SEG_IA.resumenCodigo(nombre, hechas) || (propuestas.length ? null : r.respuesta))
  if (msj) await enviar(jid, msj, { tipo: 'secretaria', interno: true })
  if (propuestas.length) await mandarPropuestas(sec, propuestas)
  return true
}

const ddmmE = f => f ? String(f).slice(8, 10) + '/' + String(f).slice(5, 7) : ''
function textoPropuestas(filas) {
  const ic = { propuesta: '•', anotada: '✅', descartada: '✖' }
  const pend = filas.filter(p => p.estado === 'propuesta').length
  return '📝 *Entendí ' + (filas.length === 1 ? 'esta tarea nueva' : 'estas tareas nuevas') + ':*\n'
    + filas.map(p => ic[p.estado] + ' ' + p.texto + ' — ' + (p.fecha ? ddmmE(p.fecha) : 'hoy') + (p.hora ? ' ' + String(p.hora).slice(0, 5) : '')).join('\n')
    + (pend ? '\n\n¿' + (filas.length === 1 ? 'La anoto' : 'Las anoto') + '?' : '\n\nListo 👍')
}
function botonesPropuestas(filas) {
  const pend = filas.filter(p => p.estado === 'propuesta')
  const b = pend.map((p, i) => [{ t: '✅ Anotar' + (filas.length > 1 ? ' ' + (filas.indexOf(p) + 1) : ''), d: 'tp:ok:' + p.id }, { t: '✖ No', d: 'tp:no:' + p.id }])
  if (pend.length > 1) b.push([{ t: '✅ Anotar todas', d: 'tp:all:' + pend[0].id }])
  return b
}
async function mandarPropuestas(sec, props) {
  const chat = TGREG ? await TGREG.chatDe(String(sec.phone || '').replace(/\D/g, '')) : null
  if (!chat) { log('SEG IA: ' + sec.full_name + ' sin Telegram, las propuestas quedan en el panel'); return }
  const filas = props.map(p => ({ ...p, estado: 'propuesta' }))
  await TG.tgEnviarBotones(chat, textoPropuestas(filas), botonesPropuestas(filas))
}
// botón ✅ / ✖ de una propuesta. Solo la persona dueña de la propuesta puede resolverla.
async function botonPropuesta(chatId, dato, msgId, phone) {
  const [, acc, id] = dato.split(':')
  const { data: p } = await supabase.from('tarea_propuestas').select('*, sec:secretaries(id, full_name, phone, tipo)').eq('id', id).maybeSingle()
  if (!p) { await TG.tgEditar(chatId, msgId, '⚠️ Esa propuesta ya no existe.', null); return }
  if (String(p.sec?.phone || '').replace(/\D/g, '').slice(-9) !== String(phone).slice(-9)) { await TG.tgEnviar(chatId, '🔒 Esa propuesta no es tuya.'); return }
  const t0 = new Date(new Date(p.created_at).getTime() - 120000).toISOString(), t1 = new Date(new Date(p.created_at).getTime() + 120000).toISOString()
  const lote = async () => (await supabase.from('tarea_propuestas').select('*').eq('secretary_id', p.secretary_id).eq('origen', p.origen).gte('created_at', t0).lte('created_at', t1).order('created_at')).data || [p]
  const antes = await lote()
  const objetivo = (acc === 'all' ? antes : antes.filter(x => x.id === p.id)).filter(x => x.estado === 'propuesta')
  const hoy = secHoy(), ahora = new Date().toISOString()
  for (const x of objetivo) {
    if (acc === 'no') { await supabase.from('tarea_propuestas').update({ estado: 'descartada', resuelta_at: ahora }).eq('id', x.id).eq('estado', 'propuesta'); continue }
    const hh = x.hora ? String(x.hora).slice(0, 5) : null
    const { data: tk, error } = await supabase.from('secretary_tasks').insert({
      secretary_id: x.secretary_id, title: x.texto, date: x.fecha || hoy, time: hh, slot: hh ? slotDeHora(hh) : 'manana',
      category: p.sec?.tipo === 'gerencia' ? 'gerencia' : 'administrativa', sigue_de: x.sigue_de || null, creada_por_sec: x.secretary_id,
    }).select('id').single()
    if (error) { log('SEG IA anotar:', error.message); continue }
    await supabase.from('tarea_propuestas').update({ estado: 'anotada', task_id: tk.id, resuelta_at: ahora }).eq('id', x.id)
    await supabase.from('tarea_notas').insert({ task_id: tk.id, tipo: 'sistema', texto: 'Anotada desde Telegram (lo entendió la IA de: "' + String(x.origen || '').slice(0, 200) + '")', autor_nombre: p.sec?.full_name || null, via: 'ia' })
  }
  const despues = await lote()
  const pend = despues.filter(x => x.estado === 'propuesta')
  await TG.tgEditar(chatId, msgId, textoPropuestas(despues), pend.length ? botonesPropuestas(despues) : null)
}

// Cobranza CONFIGURABLE por BUCKET de cuotas vencidas (bot_brains 'cobranza_cfg' = JSON):
// { al_dia:{avisos:[{dias,mensaje}]},           <- dias = días ANTES de vencer
//   v1:{avisos:[{dias,mensaje}], repetir:{cada_dias,mensaje}},   <- 1 vencida; dias = días DESPUÉS
//   v2:{...}, v3:{...}, v4:{...} }               <- 2, 3, 4+ vencidas
function tokensCob(msg, v) {
  return String(msg || '').split('{nombre}').join(v.nombre).split('{lote}').join(v.lote).split('{proyecto}').join(v.proy)
    .split('{cuota}').join(v.q?.installment_number ?? '').split('{monto}').join(soles(v.deuda)).split('{fecha}').join(v.q?.due_date ?? '')
    .split('{dias}').join(v.dias ?? '').split('{nvencidas}').join(v.nV ?? '').split('{deuda}').join(soles(v.deuda))
}
// ---- a que numero(s) del cliente escribe el bot ----
// Cada celular tiene su check en la ficha del cliente (phone_bot / phone2_bot) y su validacion.
// Solo se escribe a los que esten MARCADOS y VALIDADOS. Ninguno marcado = no se escribe nada.
function telefonosBot(c) {
  const out = []
  if (c?.phone && c.phone_valid && c.phone_bot !== false) out.push(c.phone)
  if (c?.phone2 && c.phone2_valid && c.phone2_bot) out.push(c.phone2)
  return out
}
async function enviarCliente(c, texto, opts) {
  for (const tel of telefonosBot(c)) await enviar(tel, texto, opts)
}

async function cobranzaVentaCfg(v, cfg, hoyISO) {
  const c = v.client
  const nombre = (c.full_name || '').split(' ')[0]
  const lote = `Mz ${v.lot.mz} Lt ${v.lot.lt}`
  const proy = v.lot.project?.name || 'su proyecto'
  const vencidas = (v.installments || []).filter(i => i.status === 'vencido').sort((a, b) => a.installment_number - b.installment_number)
  const pendientes = (v.installments || []).filter(i => i.status === 'pendiente').sort((a, b) => a.installment_number - b.installment_number)
  const nV = vencidas.length
  // AL DÍA (0 vencidas): avisos X días ANTES sobre la próxima cuota pendiente
  if (nV === 0) {
    const b = cfg.al_dia
    if (!b || !pendientes.length) return
    const q = pendientes[0], d = diasEntre(q.due_date, hoyISO), deuda = Number(q.amount) - Number(q.amount_paid)
    for (const r of (b.avisos || [])) {
      if (Number(r.dias) === d && (r.mensaje || '').trim() && !(await yaAvisado({ installment_id: q.id, tipo: 'cob_al' + d, dias: 25 }))) {
        await enviarCliente(c, tokensCob(r.mensaje, { nombre, lote, proy, q, deuda, nV, dias: d }), { tipo: 'cob_al' + d, installment_id: q.id, sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
        await espera(delayAleatorio())
      }
    }
    return
  }
  // 1/2/3/4+ vencidas: bucket correspondiente, sobre la cuota vencida más antigua (dias = días DESPUÉS)
  const key = nV >= 4 ? 'v4' : 'v' + nV
  const b = cfg[key]
  if (!b || !vencidas.length) return
  const q = vencidas[0], dd = diasEntre(hoyISO, q.due_date), deuda = Number(q.amount) - Number(q.amount_paid)
  const vars = { nombre, lote, proy, q, deuda, nV, dias: dd }
  let mando = false
  for (const r of (b.avisos || [])) {
    if (Number(r.dias) === dd && (r.mensaje || '').trim() && !(await yaAvisado({ installment_id: q.id, tipo: 'cob_' + key + '_' + dd, dias: 45 }))) {
      await enviarCliente(c, tokensCob(r.mensaje, vars), { tipo: 'cob_' + key, installment_id: q.id, sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
      await espera(delayAleatorio()); mando = true
    }
  }
  const rep = b.repetir
  if (!mando && rep && (rep.mensaje || '').trim() && Number(rep.cada_dias) > 0) {
    const base = Math.max(0, ...(b.avisos || []).map(r => Number(r.dias) || 0))
    const cada = Math.max(1, Number(rep.cada_dias) || 3)
    const over = dd - base
    if (over > 0 && over % cada === 0 && !(await yaAvisado({ installment_id: q.id, tipo: 'cob_' + key + '_rep' + dd, dias: 90 }))) {
      await enviarCliente(c, tokensCob(rep.mensaje, vars), { tipo: 'cob_' + key + '_rep', installment_id: q.id, sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
      await espera(delayAleatorio())
    }
  }
}

async function cobranza() {
  // Sep 2026: la cobranza ya NO sale por este bot. La atiende el agente con IA
  // por el numero oficial de Meta (cobranza.js, sql/76). Queda inerte A
  // PROPOSITO: si alguien volviera a prender cobranza_activa, cada cliente
  // recibiria el aviso dos veces, por dos numeros distintos.
  log('COBRANZA: ya no la hace este bot (ver cobranza.js)')
  if (true) return
  if (!(await flag('bot_activo')) || !(await flag('cobranza_activa'))) { log('COBRANZA DESACTIVADA desde el panel'); return }
  log('=== BARRIDO DE COBRANZA ===')
  CEREBRO_COB = await brain('cobranza')
  try { await supabase.rpc('mark_overdue_installments') } catch (e) { log('mark_overdue:', e.message) }
  // tolerancia de redondeo: cuotas con faltante <= S/2 se consideran pagadas (condonacion de residuo)
  try {
    const { data: casi } = await supabase.from('installments').select('id, amount, amount_paid').neq('status', 'pagado').gt('amount_paid', 0)
    let cur = 0
    for (const q of (casi || [])) {
      const falta = Number(q.amount) - Number(q.amount_paid)
      if (falta > 0 && falta <= 2) { await supabase.from('installments').update({ status: 'pagado', amount: q.amount_paid }).eq('id', q.id); cur++ }
    }
    if (cur) log('TOLERANCIA: ' + cur + ' cuotas con residuo <= S/2 marcadas como pagadas')
  } catch (e) { log('tolerancia:', String(e.message || e)) }
  const hoyISO = new Date().toISOString().slice(0, 10)

  const { data: ventas, error } = await supabase.from('sales')
    .select('id, auto_cobranza, client:clients!sales_client_id_fkey(id, full_name, phone, phone_valid, phone_bot, phone2, phone2_valid, phone2_bot), lot:lots!inner(mz, lt, project:projects(id, name)), installments(id, installment_number, amount, amount_paid, due_date, status)')
    .eq('status', 'en_proceso').eq('auto_cobranza', true)
  if (error) { log('ERROR consultando ventas:', error.message); return }

  const cfg = parseJSON(await brain('cobranza_cfg'))
  const usarCfg = cfg && (cfg.al_dia || cfg.v1 || cfg.v2 || cfg.v3 || cfg.v4)
  let alertasHumanas = []
  for (const v of ventas || []) {
    const c = v.client
    if (!telefonosBot(c).length) continue   // ningun celular marcado/validado = el bot no le escribe
    // COBRANZA por número: si la sesión del proyecto de este lote tiene la cobranza apagada, se salta
    const sCob = sesDeProyecto(v.lot?.project?.id) || sesCorporativa()
    if (sCob?.row && sCob.row.cobranza_activo === false) continue
    if (usarCfg) { await cobranzaVentaCfg(v, cfg, hoyISO); continue }   // reglas por días configurables
    const nombre = (c.full_name || '').split(' ')[0]
    const lote = `Mz ${v.lot.mz} Lt ${v.lot.lt}`
    const proy = v.lot.project?.name || 'su proyecto'
    const vencidas = (v.installments || []).filter(i => i.status === 'vencido').sort((a, b) => a.installment_number - b.installment_number)
    const pendientes = (v.installments || []).filter(i => i.status === 'pendiente').sort((a, b) => a.installment_number - b.installment_number)
    const nV = vencidas.length
    const deudaVenc = vencidas.reduce((s, i) => s + Number(i.amount) - Number(i.amount_paid), 0)

    if (nV >= 3) {
      // NIVEL C: severo cada 3 dias
      if (!(await yaAvisado({ sale_id: v.id, tipo: 'nivel_C', dias: 3 }))) {
        await enviarCliente(c, msjC(nombre, lote, proy, nV, deudaVenc), { tipo: 'nivel_C', sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
        await espera(delayAleatorio())
      }
    } else if (nV === 2) {
      // NIVEL B: cada 3 dias
      if (!(await yaAvisado({ sale_id: v.id, tipo: 'nivel_B', dias: 3 }))) {
        await enviarCliente(c, msjB(nombre, lote, proy, nV, deudaVenc), { tipo: 'nivel_B', sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
        await espera(delayAleatorio())
      }
    } else if (nV === 1) {
      // NIVEL A-INSISTENCIA: dias +2 y +4; al dia +5 alerta de gestion humana (una vez)
      const q = vencidas[0]
      const dd = diasEntre(hoyISO, q.due_date)
      const deuda = Number(q.amount) - Number(q.amount_paid)
      if (dd === 2 && !(await yaAvisado({ installment_id: q.id, tipo: 'insist_2', dias: 30 }))) {
        await enviarCliente(c, msjInsist(nombre, lote, proy, q, deuda, dd), { tipo: 'insist_2', installment_id: q.id, sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
        await espera(delayAleatorio())
      } else if (dd === 4 && !(await yaAvisado({ installment_id: q.id, tipo: 'insist_4', dias: 30 }))) {
        await enviarCliente(c, msjInsist(nombre, lote, proy, q, deuda, dd), { tipo: 'insist_4', installment_id: q.id, sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
        await espera(delayAleatorio())
      } else if (dd >= 5 && !(await yaAvisado({ sale_id: v.id, tipo: 'gestion_humana', dias: 45 }))) {
        await supabase.from('scheduled_messages').insert({
          recipient_phone: 'PANEL', body: 'PASA A GESTION HUMANA', tipo: 'gestion_humana',
          sale_id: v.id, client_id: c.id, scheduled_for: new Date().toISOString(), status: 'enviado', sent_at: new Date().toISOString(),
        })
        alertasHumanas.push(`• ${c.full_name} — ${lote} (${soles(deuda)}, venció ${q.due_date})`)
      }
    } else if (pendientes.length) {
      // NIVEL A: 5 / 3 / 0 dias antes del proximo vencimiento
      const q = pendientes[0]
      const d = diasEntre(q.due_date, hoyISO)
      const deuda = Number(q.amount) - Number(q.amount_paid)
      const mapa = { 5: 'A5', 3: 'A3', 0: 'A0' }
      const cuando = mapa[d]
      if (cuando && !(await yaAvisado({ installment_id: q.id, tipo: cuando, dias: 20 }))) {
        await enviarCliente(c, msjA(nombre, lote, proy, q, deuda, cuando), { tipo: cuando, installment_id: q.id, sale_id: v.id, client_id: c.id, project_id: v.lot.project?.id })
        await espera(delayAleatorio())
      }
    }
  }

  log('=== FIN BARRIDO (enviados hoy:', enviadosHoy, ') ===')
  if (ADMIN) {
    let rep = `🤖 AGENTE URBIS - Cobranza del día lista. Enviados hoy: ${enviadosHoy}.`
    if (alertasHumanas.length) rep += `\n\n🙋 *REQUIEREN GESTIÓN HUMANA* (1 cuota vencida, sin pago tras insistencias):\n` + alertasHumanas.join('\n')
    await enviar(ADMIN, rep, { tipo: 'reporte' })
  }
}

// ---------- MODULO 2: LEADS ENTRANTES ----------
// La conversacion ahora es por (telefono, sesion): el mismo numero puede chatear
// con el WhatsApp de Cashibo Y el de Pucallpa sin mezclarse. Sin sesion dada se
// usa la conversacion mas reciente del telefono (compatibilidad).
async function estadoConv(phone, ses) {
  let q = supabase.from('whatsapp_conversations').select('*').eq('phone', phone)
  const sid = sesId(ses)
  if (sid) q = q.eq('session_id', sid)
  const { data } = await q.order('last_message_at', { ascending: false, nullsFirst: false }).limit(1)
  return (data || [])[0] || null
}
async function setConv(phone, campos, ses) {
  const existe = await estadoConv(phone, ses)
  if (existe) { const { error } = await supabase.from('whatsapp_conversations').update({ ...campos, last_message_at: new Date().toISOString() }).eq('id', existe.id); if (error) log('DB conv upd:', error.message) }
  else {
    const S = (ses && ses.row) ? ses : sesCorporativa()
    const { error } = await supabase.from('whatsapp_conversations').insert({
      phone, session_id: sesId(S), project_id: (S && S.row && S.row.project_id) || null,
      ...campos, last_message_at: new Date().toISOString(),
    })
    if (error) log('DB conv ins:', error.message)
  }
}

// ===== FLUJO DE VENTAS GUIADO (sin IA / sin tokens) =====
async function detectarProyecto(texto) {
  // solo proyectos HABILITADOS para el bot (projects.bot_enabled). Los deshabilitados
  // no se detectan ni se listan; si queda uno solo, pedirProyecto lo usa directo.
  // lead_notify_phone viene desde aca para poder avisarle al asesor del proyecto
  // en cuanto entra el lead, sin tener que volver a consultar la tabla
  const { data: proys } = await supabase.from('projects').select('id, name, lead_notify_phone').eq('bot_enabled', true).order('created_at')
  const txt = String(texto || '').toLowerCase()
  // palabras genéricas que NO identifican un proyecto (ciudad/relleno). "Pucallpa" NO va aquí:
  // es lo que distingue "Las Praderas de Pucallpa" de "Las Praderas de Cashibo".
  const stop = ['las', 'los', 'del', 'de', 'la', 'el', 'y', 'en', 'sobre', 'info', 'informacion', 'información', 'proyecto', 'mas', 'más', 'lote', 'lotes', 'para', 'quiero', 'hola', 'buenas']
  // puntúa cada proyecto por cuántas de sus palabras distintivas aparecen en el texto
  const scored = (proys || []).map(p => {
    const words = p.name.toLowerCase().split(/\s+/).filter(w => w.length > 3 && !stop.includes(w))
    const hits = words.filter(w => txt.includes(w)).length
    return { p, hits }
  }).filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits)
  // un ganador claro (o único match); si hay empate al tope, es ambiguo -> null (se preguntará)
  let pr = null
  if (scored.length === 1) pr = scored[0].p
  else if (scored.length >= 2 && scored[0].hits > scored[1].hits) pr = scored[0].p
  return { proys: proys || [], pr }
}

// Deriva el lead a un asesor humano y corta la conversación automática.
async function pasarAsesor(ses, jid, phone, lead, motivo, sinSaludo) {
  // EXPERIMENTO (sql/91): de cada 10 que llegan aquí, algunos los atiende el agente
  // de ventas IA en vez del supervisor. Si algo falla, sigue el camino de siempre.
  let grupo = null
  try {
    grupo = await VIA.asignar(lead, { phone, motivo, esPrueba: !!TEST_ACTIVE })
    if (grupo === 'ia') { await entregarAlAgente(ses, jid, phone, lead, motivo, sinSaludo); return }
  } catch (e) { log('VENTAS IA reparto:', String(e.message || e)) }
  await setConv(phone, { flow_state: 'humano' }, ses)
  if (grupo === 'humano') await etiquetarExperimento(ses, phone, 'SUPERVISOR', true)
  await supabase.from('leads').update({ status: 'negociacion', temperature: 'caliente' }).eq('id', lead.id).then(() => {}).catch(() => {})
  if (!sinSaludo) await enviar(jid, textoPasoAsesor(lead), { tipo: 'lead_flujo', lead_id: lead.id, ses })
  const { data: l2 } = await supabase.from('leads').select('full_name, project:projects(name, lead_notify_phone)').eq('id', lead.id).maybeSingle()
  const msj = '📞 *LEAD PIDE ASESOR*\nProyecto: ' + (l2?.project?.name || '-') + '\nNombre: ' + (l2?.full_name || '-') + '\nTel: ' + phone + '\nMotivo: ' + motivo + '\n\n→ Está en el KANBAN, contáctalo pronto.'
  const asesor = String(l2?.project?.lead_notify_phone || '').replace(/\D/g, '')
  const destinos = new Set(); if (asesor.length >= 9) destinos.add(asesor)
  for (const x of AVISOS_EXTRA) destinos.add(x)
  if (ADMIN) destinos.delete(ADMIN)
  for (const d of destinos) await enviar(d, msj, { tipo: 'aviso_admin' })   // avisos internos: por su propio chat/corporativa
  // al admin: el tablero se RE-PUBLICA para que suene — hay un cliente esperando humano
  await tableroLeads(phone, { estado: 'asesor', nombre: l2?.full_name || '', proyecto: l2?.project?.name || '' }, msj)
}

// ============ AGENTE DE VENTAS IA (ventas_ia.js, sql/91) ============
// El lead del grupo IA sigue en ESTE chat: flow_state = 'ia'. El agente espera a
// que termine de escribir, "escribe" con pausas y manda mensajes cortos. Si una
// persona le escribe desde el panel o el celular, el chat pasa a modo humano y
// el agente se calla, igual que el bot.
// el MISMO mensaje para los dos grupos: el lead no puede notar a cuál le tocó
function textoPasoAsesor(lead) {
  const primer = (lead.full_name && lead.full_name !== 'POR CONFIRMAR') ? ', ' + lead.full_name.split(' ')[0] : ''
  return `¡Con gusto${primer}! 🙌 Te paso con un *asesor especializado* que te ayudará con precios, disponibilidad y a coordinar tu visita. Te escribe en breve. 🌳`
}
// Etiqueta visible en el celular del chip (WhatsApp Business) y en la bandeja del
// panel: quien tiene el celular sabe de un vistazo qué chats no le tocan.
async function etiquetarExperimento(ses, phone, etiqueta, soloSiVacio) {
  if (TEST_ACTIVE) return
  try {
    const conv = await estadoConv(phone, ses)
    if (!conv || conv.is_test || (soloSiVacio && conv.tag)) return
    await supabase.from('whatsapp_conversations').update({ tag: etiqueta }).eq('id', conv.id)
    const S = (ses && ses.sock) ? ses : await sesionPara(phone, {})
    if (S && S.sock) await aplicarLabelChat(S, conv, etiqueta)
  } catch (e) { log('VENTAS IA etiqueta:', String(e.message || e)) }
}

// Alguien escribió a mano (celular o panel) en un chat que atiende el agente. No se
// impide: si el cliente necesita a una persona, que la tenga, y el agente ya se
// calla por el modo humano. Pero ese lead deja de medir al agente: queda anotado
// (sql/92) y el dueño recibe UNA alarma por lead.
async function marcarIntervencion(conv, por, texto) {
  try {
    if (!conv?.lead_id || conv.flow_state !== 'ia') return
    const { data: v } = await supabase.from('ventas_ia_leads').select('grupo, es_prueba, intervenido_at, derivado_at, motivo').eq('lead_id', conv.lead_id).maybeSingle()
    if (!v || v.grupo !== 'ia' || v.es_prueba || v.derivado_at) return   // derivado = el agente lo pasó: escribirle es lo que corresponde
    const corto = String(texto || '[archivo]').slice(0, 300)
    await supabase.from('lead_activities').insert({ lead_id: conv.lead_id, note: ('UNA PERSONA ESCRIBIÓ (' + por + ') EN UN CHAT DEL AGENTE IA: ' + corto).toUpperCase().slice(0, 500) }).then(() => {}, () => {})
    // proyecto sin bot: no hay experimento que cuidar; que el asesor escriba es normal
    if (v.motivo === 'primer_mensaje' || v.intervenido_at) return
    const { error } = await supabase.from('ventas_ia_leads').update({ intervenido_at: new Date().toISOString(), intervenido_por: por, intervenido_texto: corto }).eq('lead_id', conv.lead_id)
    if (error) log('VENTAS IA intervención (¿falta sql/92?):', error.message)
    const cfg = await VIA.config()
    const { data: l } = await supabase.from('leads').select('full_name').eq('id', conv.lead_id).maybeSingle()
    if (cfg?.aviso_phone) await enviar(cfg.aviso_phone, '⚠️ *ALGUIEN ESCRIBIÓ A UN LEAD DE TU AGENTE*\nDesde: ' + (por === 'celular' ? 'el celular del chip' : 'el panel (' + por + ')') +
      '\nCliente: ' + (l?.full_name || '-') + '\nTel: +' + conv.phone + '\nEscribió: "' + corto + '"' +
      '\n\nEl agente se calló en ese chat y el lead queda como TOCADO en el experimento. Si fue un error: WhatsApp del panel → ese chat → "devolver al bot" y el agente sigue.',
      { tipo: 'aviso_admin', prueba: false })
    log('VENTAS IA: una persona escribió (' + por + ') en el chat del agente con', conv.phone)
  } catch (e) { log('VENTAS IA intervención:', String(e.message || e)) }
}

// ¿Este proyecto lo atiende el agente en vez del bot? Si algo falla, el bot de siempre.
async function agenteAtiende(projectId) {
  if (!projectId) return false
  const modo = await VIA.modoProyecto(projectId).catch(() => 'bot')
  return modo === 'agente' || (modo === 'prueba' && !!TEST_ACTIVE)
}

// Proyecto sin bot: el lead queda con el agente desde su primer mensaje. No hay "te paso
// con un asesor" ni aviso al dueño: el aviso de lead nuevo ya salió, y el agente le
// avisa al asesor cuando el lead está listo (pasar_a_asesor).
async function atenderConAgente(ses, jid, phone, lead) {
  // lead_id: el turno del agente busca al lead por el chat (sin esto se quedaba callado)
  await setConv(phone, { project_id: lead.project_id || null, flow_state: 'ia', flow_step: null, lead_id: lead.id }, ses)
  try { await VIA.asignar(lead, { phone, motivo: 'primer_mensaje', esPrueba: !!TEST_ACTIVE, directo: true }) }
  catch (e) { log('VENTAS IA registro:', String(e.message || e)) }
  await supabase.from('lead_activities').insert({ lead_id: lead.id, note: 'LO ATIENDE EL AGENTE DE VENTAS IA (PROYECTO SIN BOT)' }).then(() => {}, () => {})
  programarVentas(phone, !!TEST_ACTIVE, TEST_ACTIVE ? 1500 : undefined)
}

async function entregarAlAgente(ses, jid, phone, lead, motivo, sinSaludo) {
  await setConv(phone, { flow_state: 'ia', flow_step: null, lead_id: lead.id }, ses)
  await etiquetarExperimento(ses, phone, 'AGENTE IA')
  await supabase.from('leads').update({ status: 'negociacion', temperature: 'caliente' }).eq('id', lead.id).then(() => {}, () => {})
  if (!sinSaludo) await enviar(jid, textoPasoAsesor(lead), { tipo: 'lead_flujo', lead_id: lead.id, ses })
  await supabase.from('lead_activities').insert({ lead_id: lead.id, note: 'LO ATIENDE EL AGENTE DE VENTAS IA (' + String(motivo || '').toUpperCase() + ')' }).then(() => {}, () => {})
  // al supervisor NO se le avisa: es el grupo de comparación. Se entera el dueño.
  const cfg = await VIA.config()
  const { data: l2 } = await supabase.from('leads').select('full_name, project:projects(name)').eq('id', lead.id).maybeSingle()
  if (cfg?.aviso_phone) await enviar(cfg.aviso_phone, '🤖 *LEAD PARA TU AGENTE DE VENTAS*\nProyecto: ' + (l2?.project?.name || '-') + '\nNombre: ' + (l2?.full_name || '-') + '\nTel: +' + phone + '\nMotivo: ' + motivo +
    '\n\nLo atiende el agente. Si quieres tomarlo tú, escríbele desde el panel y el agente se calla.', { tipo: 'aviso_admin' })
  // un asesor de verdad no escribe al segundo de "te escribe en breve": entre 30 s y 75 s
  programarVentas(phone, !!TEST_ACTIVE, TEST_ACTIVE ? 1500 : 30000 + Math.random() * 45000)
}

const _ventasTimers = new Map()
const _ventasEnCurso = new Set()
// Espera a que el lead termine de escribir: cada mensaje nuevo reinicia la cuenta.
function programarVentas(phone, esPrueba, ms) {
  const tel = String(phone)
  clearTimeout(_ventasTimers.get(tel))
  _ventasTimers.set(tel, setTimeout(() => {
    _ventasTimers.delete(tel)
    turnoVentas(tel, esPrueba).catch(e => log('VENTAS IA turno:', String(e.message || e)))
  }, ms ?? VIA.esperaLectura(esPrueba)))
}

// "Escribiendo…" durante ms, refrescado: WhatsApp lo apaga solo a los ~25 s.
async function escribiendo(ses, phone, ms, esPrueba) {
  const fin = Date.now() + Math.max(0, ms)
  const S = esPrueba ? null : await sesionPara(phone, { ses })
  const jid = jidDe(phone)
  while (Date.now() < fin) {
    if (S && S.sock) { try { await S.sock.sendPresenceUpdate('composing', jid) } catch (e) {} }
    await espera(Math.min(8000, Math.max(0, fin - Date.now())))
  }
  if (S && S.sock) { try { await S.sock.sendPresenceUpdate('paused', jid) } catch (e) {} }
}

async function turnoVentas(phone, esPruebaProgramada, nota) {
  if (_ventasEnCurso.has(phone)) { programarVentas(phone, esPruebaProgramada, 5000); return }
  _ventasEnCurso.add(phone)
  let tomoMutex = false
  try {
    // si la persona habla con el agente en los dos números, se contesta en el chat
    // donde acaba de escribir (cada mensaje entrante renueva last_message_at);
    // sin el orden podía salir la respuesta por el otro número
    const { data: convs } = await supabase.from('whatsapp_conversations')
      .select('id, phone, lead_id, flow_state, modo, is_test, session_id').eq('phone', phone).eq('flow_state', 'ia')
      .order('last_message_at', { ascending: false, nullsFirst: false }).limit(1)
    const conv = convs && convs[0]
    // Cada salida sin contestar deja su motivo en el log: el 16 sep el agente se quedaba
    // callado sin rastro porque el chat no tenía el lead enganchado.
    const mudo = motivo => log('VENTAS IA: no contesta a', phone, '—', motivo)
    if (!conv) return mudo('el chat ya no está con el agente')
    if (conv.modo === 'humano') return mudo('lo atiende una persona')
    if (!conv.lead_id) {
      // chats que pasaron al agente antes de que se enganchara el lead: se busca el que registró el agente
      const { data: vl } = await supabase.from('ventas_ia_leads').select('lead_id').eq('phone', String(phone).replace(/\D/g, '')).order('asignado_at', { ascending: false }).limit(1)
      if (!vl || !vl[0]) return mudo('el chat no tiene lead y el agente no lo tiene registrado')
      conv.lead_id = vl[0].lead_id
      await supabase.from('whatsapp_conversations').update({ lead_id: conv.lead_id }).eq('id', conv.id).then(() => {}, () => {})
    }
    const { data: lead } = await supabase.from('leads').select('id, full_name, phone, project_id, source, budget_estimate, status, is_test').eq('id', conv.lead_id).maybeSingle()
    if (!lead) return mudo('no existe el lead ' + conv.lead_id)
    // una prueba NUNCA sale por WhatsApp real, venga por donde venga
    const esPrueba = !!(esPruebaProgramada || conv.is_test || lead.is_test)
    if (!(await flag('bot_activo')) || !(await flag('ia_activa'))) return mudo('el BOT o LEADS está apagado en el panel')
    const cfg = await VIA.config()
    if (!esPrueba && !VIA.enHorario(cfg)) return               // fuera de horario: lo retoma el barrido al abrir
    const ses = (conv.session_id && SESSIONS.get(conv.session_id)) || sesCorporativa()
    if (!esPrueba && ses?.row && ses.row.leads_activo === false) return
    // El NUMERO al que escribió manda (decisión del 25 sep): el agente atiende el
    // proyecto de ese número y no pregunta cuál. Un lead que venía de otro número, o
    // que quedó registrado sin proyecto, pasa al proyecto de este.
    const pidNumero = ses?.row?.project_id || null
    if (pidNumero && lead.project_id !== pidNumero && (await VIA.modoProyecto(pidNumero).catch(() => 'bot')) !== 'bot') {
      await supabase.from('leads').update({ project_id: pidNumero }).eq('id', lead.id).then(() => {}, () => {})
      await supabase.from('whatsapp_conversations').update({ project_id: pidNumero }).eq('id', conv.id).then(() => {}, () => {})
      lead.project_id = pidNumero
    }
    const jid = jidDe(phone)
    const factor = esPrueba ? 0.1 : 1
    const prueba = esPrueba ? phone : false                     // explícito: ver enviar()
    const ctx = {
      conv, lead, phone, esPrueba, nota,
      decir: async texto => {
        const burbujas = String(texto).split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)
        for (let i = 0; i < burbujas.length; i++) {
          const b = burbujas[i]
          // Solo ventas: 5–25 s de escritura según el largo, con variación.
          // Preparar la respuesta no descuenta este tiempo: cada burbuja se escribe.
          const tipeo = Math.min(25000, Math.max(5000, (3500 + b.length * 90) * (0.85 + Math.random() * 0.3))) * factor
          await escribiendo(ses, phone, tipeo, esPrueba)
          await enviar(phone, b, { tipo: 'ia_ventas', lead_id: lead.id, ses, prueba })
          await espera((3000 + Math.random() * 3000) * factor)
        }
      },
      mandarMaterial: async ids => {
        // enviarArchivo todavía mira la variable global: una media real espera a
        // que termine la prueba que esté corriendo
        if (!esPrueba) for (let i = 0; TEST_ACTIVE && i < 120; i++) await espera(500)
        const { data: proy } = await supabase.from('projects').select('*').eq('id', lead.project_id).maybeSingle()
        // sin el "Un gusto {nombre}" del bot viejo: el agente ya saludó y ese nombre es el apodo de WhatsApp
        const lib = ((parseFlowRaw(proy) || {}).media_lib || []).map(it => ({ ...it, desc: SEG.sinSaludo(it.desc) }))
        await enviarMediaLib(ses, jid, lib, ids, lead, proy)
      },
      avisar: async texto => { if (cfg?.aviso_phone) await enviar(cfg.aviso_phone, texto, { tipo: 'aviso_admin', prueba }) },
      // al asesor del proyecto (pases del agente, sql/94): solo por Telegram; false = no le llegó
      avisarA: async (tel, texto) => { const t = String(tel || '').replace(/\D/g, ''); return t.length >= 9 ? !!(await enviar(t, texto, { tipo: 'aviso_admin', prueba, soloTelegram: true })) : false },
      // una línea en la consola de Probar Bot (el agente no la ve: empieza con "(prueba)")
      notaPrueba: async texto => { if (esPrueba) await enviar(phone, '(prueba) ' + texto, { tipo: 'test', prueba }) },
      pasarAHumano: async () => { await setConv(phone, { flow_state: 'humano' }, ses) },
    }
    if (esPrueba) {
      // la consola de pruebas usa un candado propio: se espera turno
      for (let i = 0; _procPruebasBusy && i < 60; i++) await espera(2000)
      if (_procPruebasBusy) { programarVentas(phone, true, 5000); return }
      _procPruebasBusy = true; tomoMutex = true
      TEST_ACTIVE = phone
    }
    if (!esPrueba && ses?.sock) { try { await ses.sock.sendPresenceUpdate('composing', jid) } catch (e) {} }
    try {
      await VIA.responder(ctx)
    } catch (e) {
      // Sin esto el agente fallaba en silencio: en la prueba no aparecía nada, y con
      // un cliente real el barrido reintentaba cada 30 s sin contestarle nunca.
      const motivo = VIA.explicarError(e)
      log('VENTAS IA no pudo responder a', phone, ':', motivo)
      if (esPrueba) {
        await enviar(phone, '(prueba) ⚠ El agente no pudo responder: ' + motivo, { tipo: 'test', prueba })
        // turno dado por atendido: el barrido no repite el error cada 30 s, espera un mensaje nuevo
        await supabase.from('ventas_ia_leads').update({ ultimo_turno_at: new Date().toISOString() }).eq('lead_id', lead.id)
      } else {
        await ctx.pasarAHumano()
        await supabase.from('ventas_ia_leads').update({ derivado_at: new Date().toISOString(), derivado_motivo: 'error del agente: ' + motivo.slice(0, 200) }).eq('lead_id', lead.id)
        await ctx.avisar('⚠️ *TU AGENTE DE VENTAS NO PUDO RESPONDER*\nCliente: ' + (lead.full_name || '-') + '\nTel: +' + phone + '\nMotivo: ' + motivo + '\n\nEl chat quedó para una persona: escríbele tú.')
      }
    }
  } finally {
    if (tomoMutex) { TEST_ACTIVE = null; _procPruebasBusy = false }
    _ventasEnCurso.delete(phone)
  }
}

// Red de seguridad cada 30 s: mensajes que quedaron sin contestar (el proceso se
// reinició, llegaron de noche) y visitas que el dueño confirmó o canceló.
let _barriendoVentas = false
async function barridoVentas() {
  if (_barriendoVentas) return
  _barriendoVentas = true
  try {
    const cfg = await VIA.config()
    if (!cfg) return
    const hace7d = new Date(Date.now() - 7 * 86400e3).toISOString()
    const { data: convs } = await supabase.from('whatsapp_conversations')
      // los más recientes primero: sin bot, todos los leads de esos proyectos son del agente
      .select('id, phone, lead_id, modo, is_test').eq('flow_state', 'ia').gte('last_message_at', hace7d).order('last_message_at', { ascending: false }).limit(50)
    for (const c of (convs || [])) {
      if (c.modo === 'humano' || _ventasTimers.has(c.phone) || _ventasEnCurso.has(c.phone)) continue
      // sin lead enganchado (chats de antes del arreglo): por el teléfono que registró el agente
      const qv = supabase.from('ventas_ia_leads').select('asignado_at, ultimo_turno_at, primer_mensaje_at, es_prueba')
      const { data: v } = await (c.lead_id ? qv.eq('lead_id', c.lead_id) : qv.eq('phone', String(c.phone).replace(/\D/g, '')).order('asignado_at', { ascending: false }).limit(1)).maybeSingle()
      if (!v) continue
      const esPrueba = !!(c.is_test || v.es_prueba)
      if (!esPrueba && !VIA.enHorario(cfg)) continue
      if (!v.primer_mensaje_at && !v.ultimo_turno_at) { programarVentas(c.phone, esPrueba, 1000); continue }
      const { data: ult } = await supabase.from('whatsapp_messages').select('created_at').eq('conversation_id', c.id).eq('direction', 'in').order('created_at', { ascending: false }).limit(1)
      const ultimoIn = ult && ult[0] ? new Date(ult[0].created_at).getTime() : 0
      const atendido = new Date(v.ultimo_turno_at || v.asignado_at).getTime()
      if (ultimoIn > atendido && Date.now() - ultimoIn > 45000) programarVentas(c.phone, esPrueba, 1000)
    }
    const hace3d = new Date(Date.now() - 3 * 86400e3).toISOString()
    const { data: citas } = await supabase.from('ventas_ia_citas')
      .select('id, lead_id, fecha, hora, estado, cambio_hora, es_prueba').in('estado', ['confirmada', 'cancelada'])
      .is('aviso_cliente_at', null).gte('updated_at', hace3d).limit(10)
    for (const ci of (citas || [])) {
      if (!ci.es_prueba && !VIA.enHorario(cfg)) continue
      const { data: cv } = await supabase.from('whatsapp_conversations').select('phone, modo, flow_state').eq('lead_id', ci.lead_id).order('last_message_at', { ascending: false }).limit(1)
      const conv = cv && cv[0]
      if (conv && _ventasEnCurso.has(conv.phone)) continue          // está escribiendo: en la próxima vuelta
      // se marca ANTES de avisar: un aviso repetido es peor que uno perdido (queda en el panel)
      await supabase.from('ventas_ia_citas').update({ aviso_cliente_at: new Date().toISOString() }).eq('id', ci.id)
      if (!conv || conv.flow_state !== 'ia' || conv.modo === 'humano') continue
      await turnoVentas(conv.phone, ci.es_prueba, VIA.notaDeCita(ci)).catch(e => log('VENTAS IA cita:', String(e.message || e)))
    }
  } catch (e) { log('VENTAS IA barrido:', String(e.message || e)) }
  finally { _barriendoVentas = false }
}
setInterval(() => { barridoVentas() }, 30000)
setInterval(() => { VIA.latido() }, 300000)
setTimeout(() => { VIA.latido() }, 15000)

// DETIENE el flujo cuando el cliente no responde: NO avanza, NO le escribe nada
// al cliente, deja el chat para atención humana y avisa al asesor/admin.
async function detenerFlujoHumano(ses, jid, phone, lead) {
  await setConv(phone, { flow_state: 'humano' }, ses)   // el bot ya no responde en este chat
  await supabase.from('leads').update({ status: 'contactado', temperature: 'tibio' }).eq('id', lead.id).then(() => {}, () => {})
  const { data: l2 } = await supabase.from('leads').select('full_name, project:projects(name, lead_notify_phone)').eq('id', lead.id).maybeSingle()
  const msj = '⏳ *LEAD SIN RESPUESTA — requiere contacto HUMANO*\nProyecto: ' + (l2?.project?.name || '-') + '\nNombre: ' + (l2?.full_name || '-') + '\nTel: ' + phone + '\n\nEl cliente dejó de responder al bot. El flujo se detuvo aquí; contáctalo tú. 🙌'
  const asesor = String(l2?.project?.lead_notify_phone || '').replace(/\D/g, '')
  // sin las copias: a esos números solo les llega el lead nuevo y el pedido de asesor
  const destinos = new Set(); if (asesor.length >= 9) destinos.add(asesor)
  if (ADMIN) destinos.delete(ADMIN)
  for (const d of destinos) await enviar(d, msj, { tipo: 'aviso_admin' })
  await tableroLeads(phone, { estado: 'sin_respuesta', nombre: l2?.full_name || '', proyecto: l2?.project?.name || '' }, msj)
}


// ============ FLUJO CONFIGURABLE POR PROYECTO (projects.bot_flow) ============
// steps[]: { id, tipo:'mensaje'|'pregunta', texto, media[], pasar_asesor,
//            opciones[{label, claves, ir_a, pasar_asesor}] }
// Biblioteca de material del flujo: media_lib=[{id,tipo:'imagen'|'video'|'link',url,desc}]; los pasos
// y el bombardeo referencian por id. Envía cada item según su tipo.
async function enviarMediaLib(ses, jid, lib, ids, lead, proy) {
  if (!Array.isArray(ids) || !ids.length) return
  const byId = {}; for (const it of (lib || [])) byId[String(it.id)] = it
  for (const id of ids) {
    const it = byId[String(id)]
    if (!it || !it.url) continue
    // el pie de la foto tambien saluda por su nombre: sin esto la imagen salia
    // con "{nombre}" tal cual, aunque el cliente acababa de presentarse
    const pie = rellenar(it.desc || '', lead, proy)
    if (it.tipo === 'video') await enviarArchivo(jid, it.url, 'video', pie, ses)
    else if (it.tipo === 'pdf') await enviarArchivo(jid, it.url, 'documento', pie, ses)
    else if (it.tipo === 'link') await enviar(jid, (pie ? '*' + pie + '*\n' : '') + it.url, { tipo: 'lead_flujo', ses })
    else await enviarArchivo(jid, it.url, 'foto', pie, ses)
  }
}
function parseFlow(proy) {
  try { const f = proy?.bot_flow; const o = typeof f === 'string' ? JSON.parse(f) : f; return (o && Array.isArray(o.steps) && o.steps.length) ? o : null } catch { return null }
}
// bot_flow crudo (aunque no tenga pasos) — para los textos de bienvenida / pedir nombre
function parseFlowRaw(proy) { try { const f = proy?.bot_flow; return typeof f === 'string' ? JSON.parse(f) : (f || null) } catch { return null } }
// texto configurable del proyecto con fallback y variable {proyecto}
function textoFlujo(flow, key, def, proyName) {
  const t = (flow && flow[key] && String(flow[key]).trim()) ? String(flow[key]) : def
  return t.split('{proyecto}').join(proyName || 'nuestros proyectos')
}
const pasoPorId = (flow, id) => (flow.steps || []).find(s => String(s.id) === String(id))
const idxDePaso = (flow, id) => (flow.steps || []).findIndex(s => String(s.id) === String(id))
// ejecuta pasos desde un índice; envía mensajes+adjuntos y se detiene en la 1ª pregunta (o al final)
// CANDADO por persona. El flujo tarda ~30 segundos en correr (hay pausas entre
// mensajes para que no parezca un robot), y en ese rato pueden llegar otros
// mensajes del mismo cliente o dispararse un segundo flujo. Sin candado, los dos
// avanzan a la vez y el cliente recibe todo por duplicado. Es la red de
// seguridad: aunque falle la deteccion del LID, duplicado no va a haber.
const flujosCorriendo = new Set()

async function correrFlujo(ses, jid, phone, lead, proy, flow, idx) {
  const llave = String(phone)
  if (flujosCorriendo.has(llave)) { log('FLUJO YA EN CURSO para', phone, '- no se lanza otro'); return }
  flujosCorriendo.add(llave)
  try {
    return await correrFlujoInterno(ses, jid, phone, lead, proy, flow, idx)
  } finally {
    flujosCorriendo.delete(llave)
  }
}

async function correrFlujoInterno(ses, jid, phone, lead, proy, flow, idx) {
  const steps = flow.steps || []
  PAUSA_MS = Math.max(0, Math.round(Number(flow.pausa_seg ?? 3) * 1000))   // pausa entre mensajes de este flujo
  let guard = 0
  while (idx >= 0 && idx < steps.length && guard++ < 50) {
    const s = steps[idx]
    if (s.texto) {
      await enviar(jid, rellenar(s.texto, lead, proy), { tipo: 'lead_flujo', lead_id: lead.id, ses })
    }
    await enviarMediaLib(ses, jid, flow.media_lib || [], s.media, lead, proy)
    if (s.pasar_asesor) { await pasarAsesor(ses, jid, phone, lead, 'flujo'); return }
    if (s.tipo === 'pregunta') {
      // una pregunta SIEMPRE espera la respuesta del lead (tenga opciones cerradas o sea abierta)
      if ((s.opciones || []).length) {
        await enviar(jid, bloqueOpciones(s.opciones), { tipo: 'lead_flujo', lead_id: lead.id, ses })
      }
      // last_message_at se pone AQUI, en la misma fila donde se arma la pregunta:
      // el temporizador de "sin respuesta" lo lee de esta fila. Cuando un numero
      // tiene dos conversaciones (la del telefono y la del LID), los mensajes
      // entrantes refrescaban UNA y el flujo se armaba en la OTRA, con una fecha
      // vieja: el bot preguntaba el nombre y 15 s despues seguia solo como si
      // hubieran pasado los 5 minutos (7 sep 2026, "Un gusto CESAR" sin esperar).
      await setConv(phone, { flow_state: 'flow', flow_step: String(s.id), flow_reasks: 0, last_message_at: new Date().toISOString() }, ses)
      return
    }
    idx++
  }
  await supabase.from('leads').update({ status: 'interesado', temperature: 'caliente' }).eq('id', lead.id)
  await setConv(phone, { flow_state: 'completado', flow_step: null }, ses)
  await finalizarLead(ses, jid, phone, lead)
}
// arranca el flujo del proyecto (100% configurable desde el panel).
// Sin flujo configurado en el panel: no se inventa nada; se registra el lead y se avisa al asesor.
async function iniciarFlujoProyecto(ses, jid, phone, lead) {
  // Proyecto SIN BOT (sql/94, Agente de ventas → Proyectos): el agente atiende desde el
  // primer mensaje. En modo 'prueba' solo desde Probar Bot; los clientes siguen con el bot.
  if (await agenteAtiende(lead.project_id)) { await atenderConAgente(ses, jid, phone, lead); return }
  const { data: proy } = await supabase.from('projects').select('*').eq('id', lead.project_id).maybeSingle()
  await setConv(phone, { project_id: lead.project_id || null }, ses)   // el chat queda etiquetado con su proyecto
  const flow = parseFlow(proy)
  if (proy && flow) { await correrFlujo(ses, jid, phone, lead, proy, flow, 0); return }
  await setConv(phone, { flow_state: 'completado', flow_step: null }, ses)
  await finalizarLead(ses, jid, phone, lead)
}
// Único paso fijo aparte del reconocimiento automático: si no se identificó el proyecto, preguntar cuál.
// Con un solo proyecto no se pregunta; con varios, se listan y se elige por número o palabra clave.
// (Solo pasa en la sesión CORPORATIVA sin proyecto: en los números por proyecto nunca se pregunta.)
async function pedirProyecto(ses, jid, phone, lead, proys) {
  const lista = proys || []
  // ningún proyecto habilitado para el bot: no hay nada que ofrecer → a un asesor
  if (lista.length === 0) { await pasarAsesor(ses, jid, phone, lead, 'sin_proyectos_bot'); return }
  if (lista.length === 1) {
    await supabase.from('leads').update({ project_id: lista[0].id }).eq('id', lead.id)
    lead.project_id = lista[0].id
    await iniciarFlujoProyecto(ses, jid, phone, lead)
    return
  }
  await setConv(phone, { flow_state: 'espera_proyecto' }, ses)
  await enviar(jid, `¡Hola! 👋 ¿Sobre qué proyecto quieres información?${lista.map((p, i) => `\n${i + 1}. *${p.name}*`).join('')}\n\nRespóndeme con el número o el nombre.`, { tipo: 'lead_flujo', lead_id: lead.id, ses })
}
// respuesta del lead dentro de un flujo (número o palabra clave -> rama)
async function responderFlujo(ses, jid, phone, lead, conv, corto) {
  const { data: proy } = await supabase.from('projects').select('*').eq('id', lead.project_id).maybeSingle()
  const flow = parseFlow(proy)
  const step = flow ? pasoPorId(flow, conv.flow_step) : null
  if (!proy || !flow || !step) { await setConv(phone, { flow_state: 'completado', flow_step: null }, ses); await finalizarLead(ses, jid, phone, lead); return }
  const ops = step.opciones || []
  // pregunta ABIERTA (sin opciones): acepta cualquier respuesta, la guarda y avanza al siguiente paso
  if (!ops.length) {
    await supabase.from('lead_activities').insert({ lead_id: lead.id, note: ('P: ' + (step.texto || '') + ' → R: ' + corto).slice(0, 500) })
    // Si la pregunta era POR EL NOMBRE, hay que guardarlo en el lead. Antes la
    // respuesta solo quedaba como nota del historial: el lead seguia llamandose
    // como su perfil de WhatsApp (o "POR CONFIRMAR"), y por eso los {nombre} de
    // los pasos siguientes salian vacios aunque el cliente ya se habia
    // presentado. Se detecta por la casilla del panel o por la propia pregunta.
    if (step.guardar_nombre || /nombre|c[oó]mo te llamas|con qui[eé]n tengo/i.test(String(step.texto || ''))) {
      const limpio = String(corto || '').replace(/[^\p{L}\s'.-]/gu, ' ').replace(/\s+/g, ' ').trim()
      const palabras = limpio.split(' ').filter(Boolean)
      // se rechaza si TODAS las palabras son de cortesia: "ok gracias" no es un nombre
      const relleno = /^(si|s[ií]|no|ok|oka|okey|hola|buenas|buenos|dias|tardes|noches|gracias|listo|dale|ya|claro|porfa|por|favor|soy|me|llamo|mi|nombre|es)$/i
      const sirve = limpio.length >= 2 && limpio.length <= 60 && palabras.length <= 5 &&
        palabras.some(w => !relleno.test(w))
      // el cliente puede zafar de dar su nombre: eso NO es motivo para insistir
      const zafa = /^(info|informacion|informaci[oó]n|precio|precios|no|luego|despues|despu[eé]s)$/i.test(limpio)
      if (zafa) {
        log('LEAD', phone, 'prefirio no dar su nombre (' + limpio + ')')
      } else if (sirve) {
        const nombre = limpio.toUpperCase()
        await supabase.from('leads').update({ full_name: nombre }).eq('id', lead.id).then(() => {}, () => {})
        lead.full_name = nombre   // el flujo sigue en esta misma vuelta: sin esto, el paso de al lado seguiria sin nombre
        log('LEAD', phone, 'se presento como', nombre)
      } else {
        // Si contesto "si", "ok" o cualquier cosa que no es un nombre, se vuelve a
        // preguntar UNA vez. Antes se seguia de largo y todos los {nombre} de los
        // pasos siguientes quedaban vacios: el cliente veia "Un gusto ," y ya no
        // habia forma de recuperar su nombre en toda la conversacion.
        const intentos = Number(conv?.flow_reasks || 0) + 1
        if (intentos <= 1) {
          await setConv(phone, { flow_reasks: intentos }, ses)
          await enviar(jid, 'Perdón, no me quedó claro 😅 ¿Cómo te llamas? (o escribe *info* si prefieres saltarlo)', { tipo: 'lead_flujo', lead_id: lead.id, ses })
          return
        }
        log('LEAD', phone, 'no quiso dar su nombre, sigue el flujo sin el')
      }
    }
    if (step.pasar_asesor) { await pasarAsesor(ses, jid, phone, lead, 'flujo'); return }
    await correrFlujo(ses, jid, phone, lead, proy, flow, idxDePaso(flow, step.id) + 1)
    return
  }
  const elegida = elegirOpcion(corto, ops, CLAVES_SN)
  if (!elegida) {
    // No se entendio. Antes se repreguntaba SIN LIMITE: el lead que contestaba
    // algo fuera del libreto quedaba dando vueltas para siempre. A la segunda,
    // se lo pasa a un humano — si escribio algo que el bot no entiende, casi
    // siempre es una pregunta de verdad, y ahi lo quiere una persona.
    const intentos = Number(conv?.flow_reasks || 0) + 1
    await setConv(phone, { flow_reasks: intentos }, ses)
    if (intentos >= 2) {
      await enviar(jid, 'Mejor te comunico con un asesor para que te ayude 🙌', { tipo: 'lead_flujo', lead_id: lead.id, ses })
      await pasarAsesor(ses, jid, phone, lead, 'no_entendio')
      return
    }
    await enviar(jid, bloqueNoEntendi(ops), { tipo: 'lead_flujo', lead_id: lead.id, ses })
    return
  }
  await supabase.from('lead_activities').insert({ lead_id: lead.id, note: ('P: ' + (step.texto || '') + ' → R: ' + elegida.label).slice(0, 500) })
  // respuesta propia de la opcion: lo que el bot contesta SEGUN lo que eligio el
  // cliente ("¿te comunico con un asesor?" → No → "Sin problema, aqui estare").
  // Antes habia que inventar un paso entero para cada rama.
  const rtaPropia = (elegida.respuesta || '').trim()
  if (rtaPropia) await enviar(jid, rellenar(rtaPropia, lead, proy), { tipo: 'lead_flujo', lead_id: lead.id, ses })
  // Si la opcion ya trae su propia respuesta, esa MANDA: pasarAsesor no vuelve a
  // saludar. Antes el cliente recibia dos veces casi el mismo mensaje.
  if (elegida.pasar_asesor || step.pasar_asesor) { await pasarAsesor(ses, jid, phone, lead, 'flujo', !!rtaPropia); return }
  let nextIdx = elegida.ir_a ? idxDePaso(flow, elegida.ir_a) : (idxDePaso(flow, step.id) + 1)
  if (nextIdx < 0) nextIdx = idxDePaso(flow, step.id) + 1
  await correrFlujo(ses, jid, phone, lead, proy, flow, nextIdx)
}
async function finalizarLead(ses, jid, phone, lead) {
  // Sin mensaje de cierre fijo al cliente: si quieres una despedida, ponla como último paso del flujo (panel).
  // Aquí solo se registra y se avisa al asesor.
  const { data: acts } = await supabase.from('lead_activities').select('note').eq('lead_id', lead.id).order('created_at')
  const { data: l2 } = await supabase.from('leads').select('full_name, project:projects(name, lead_notify_phone)').eq('id', lead.id).maybeSingle()
  // Solo las RESPUESTAS de las preguntas cerradas (notas "P: <pregunta> → R: <respuesta>"),
  // sin PREFERENCIA ni ruido del chat. Se muestran como "pregunta → respuesta" para el asesor.
  const resp = (acts || [])
    .filter(a => /^P: /.test(a.note))
    .map(a => '• ' + a.note.replace(/^P:\s*/, '').replace(/\s*→\s*R:\s*/, ' → '))
    .join('\n')
  const msj = '🔥 *LEAD CALIFICADO*\nProyecto: ' + (l2?.project?.name || '-') + '\nNombre: ' + (l2?.full_name || '-') + '\nTel: ' + phone + (resp ? '\n\n📝 *Respuestas:*\n' + resp : '') + '\n\n→ Ya está en el KANBAN.'
  const asesor = String(l2?.project?.lead_notify_phone || '').replace(/\D/g, '')
  const destinos = new Set()
  if (ADMIN) destinos.add(ADMIN)
  if (asesor.length >= 9) destinos.add(asesor)            // asesor asignado del proyecto
  for (const d of destinos) await enviar(d, msj, { tipo: 'aviso_admin' })
}

async function manejarEntrante(ses, jid, jidPN, texto, pushName, media, waId, jidLid) {
  let phone = telDeJid(jidPN || jid)
  const lidDig = jidLid ? telDeJid(jidLid) : (String(jid).endsWith('@lid') ? telDeJid(jid) : '')
  const esLid = !!lidDig
  // LID sin numero real: recuperar el telefono verdadero de la pareja ya guardada
  if (!jidPN && lidDig) {
    const { data: cLid } = await supabase.from('whatsapp_conversations').select('phone')
      .ilike('wa_jid', '%' + lidDig + '%').not('phone', 'ilike', lidDig).limit(1)
    if (cLid && cLid[0] && cLid[0].phone) { phone = String(cLid[0].phone); log('LID', lidDig, 'resuelto a', phone) }
  }
  // WhatsApp esta migrando a LID (un id largo que no es el telefono). Si el primer
  // mensaje llega sin el numero real, se crea una conversacion con el LID como si
  // fuera un telefono; cuando despues llega otro CON el numero, nace una SEGUNDA
  // conversacion para la misma persona. Cada una con su propio paso del flujo: el
  // cliente termina recibiendo TODO por duplicado (paso con Sara Montoya, 18/8).
  // Al conocer el numero real, la conversacion fantasma del LID se calla.
  if (jidPN && lidDig && lidDig !== phone) {
    // 1) GUARDAR LA PAREJA: es lo que permite resolver un LID suelto mañana
    const { data: mia } = await supabase.from('whatsapp_conversations').select('id, wa_jid').eq('phone', phone).limit(1)
    if (mia && mia[0] && !String(mia[0].wa_jid || '').includes(lidDig)) {
      await supabase.from('whatsapp_conversations').update({ wa_jid: jidLid || jid }).eq('id', mia[0].id).then(() => {}, () => {})
      log('LID', lidDig, 'emparejado con', phone)
    }
    // 2) SILENCIAR EL FANTASMA: la conversacion que se creo con el LID como si
    //    fuera un telefono. Si tenia lead propio, se marca perdido para que no
    //    quede contado dos veces en el kanban.
    const { data: fantasma } = await supabase.from('whatsapp_conversations')
      .select('id, flow_state, lead_id').eq('phone', lidDig).limit(1)
    if (fantasma && fantasma[0] && fantasma[0].flow_state !== 'completado') {
      await supabase.from('whatsapp_conversations')
        .update({ flow_state: 'completado', flow_step: null, modo: 'humano' })
        .eq('id', fantasma[0].id).then(() => {}, () => {})
      if (fantasma[0].lead_id) {
        // leads no tiene columna de notas: el motivo va al historial del lead,
        // que es donde el asesor lo va a leer
        await supabase.from('leads').update({ status: 'perdido' }).eq('id', fantasma[0].lead_id).then(() => {}, () => {})
        await supabase.from('lead_activities').insert({
          lead_id: fantasma[0].lead_id,
          note: 'DUPLICADO POR IDENTIFICADOR DE WHATSAPP (LID ' + lidDig + '). EL BUENO ES +' + phone,
        }).then(() => {}, () => {})
      }
      log('LID duplicado silenciado:', lidDig, '-> el bueno es', phone)
    }
    jid = jidDe(phone)   // responder SIEMPRE al numero real, no al LID
  }
  if (!texto && !media) return
  const corto = String(texto || '').trim().slice(0, 400)
  log('ENTRANTE de', phone, 'por', ses?.row?.label || 'PRINCIPAL', ':', corto.slice(0, 60) || ('[' + (media?.tipo || 'media') + ']'))
  // registrar SIEMPRE la conversacion y el mensaje entrante (incluido el ADMIN, para verlo en el panel)
  let conv = await estadoConv(phone, ses)
  if (!conv) { await setConv(phone, { wa_jid: jid }, ses); conv = await estadoConv(phone, ses) }
  // wa_jid guarda el LID de la persona (su identidad nueva en WhatsApp). Es lo que
  // permite reconocerla cuando escribe sin numero, asi que NO se pisa con el jid
  // del telefono: eso borraria la pareja en el siguiente mensaje.
  else {
    const guardado = String(conv.wa_jid || '')
    const campos = { last_message_at: new Date().toISOString() }
    if (!guardado.endsWith('@lid')) campos.wa_jid = jidLid || jid
    await supabase.from('whatsapp_conversations').update(campos).eq('id', conv.id)
  }
  // Si todavia no sabemos su LID, se lo preguntamos a WhatsApp con el numero. Asi
  // la pareja queda armada desde el primer mensaje, sin esperar a que algun dia
  // lleguen los dos identificadores juntos — que es lo que hacia que la misma
  // persona entrara dos veces, una con numero y otra con identificador.
  if (conv && !String(conv.wa_jid || '').endsWith('@lid') && !lidDig && ses?.sock && /^\d{9,15}$/.test(String(phone))) {
    try {
      const r = await ses.sock.onWhatsApp(phone + '@s.whatsapp.net')
      const suLid = r && r[0] && r[0].lid
      if (suLid) {
        await supabase.from('whatsapp_conversations').update({ wa_jid: String(suLid) }).eq('id', conv.id).then(() => {}, () => {})
        conv.wa_jid = String(suLid)
        log('LID de', phone, 'averiguado:', suLid)
      }
    } catch (e) { log('no se pudo averiguar el LID de', phone, ':', String(e.message || e)) }
  }
  // tráfico REAL de WhatsApp sobre una conversación que quedó marcada como PRUEBA
  // (la marcó la consola de pruebas): promoverla a real, si no el auto-avance del
  // flujo enviaría en modo simulacro y el lead nunca recibiría los mensajes.
  if (!TEST_ACTIVE && conv?.is_test) {
    await supabase.from('whatsapp_conversations').update({ is_test: false }).eq('id', conv.id).then(() => {}, () => {})
    if (conv.lead_id) await supabase.from('leads').update({ is_test: false }).eq('id', conv.lead_id).then(() => {}, () => {})
    conv.is_test = false
    log('CONVERSACION real des-marcada de PRUEBA:', phone)
  }
  await supabase.from('whatsapp_messages').insert({
    conversation_id: conv?.id || null, direction: 'in', body: corto || null, delivery_status: 'recibido',
    media_url: media?.url || null, media_type: media?.tipo || null, media_name: media?.name || null,
    meta_message_id: waId ? String(waId) : null,   // id de WhatsApp: evita duplicar con el backup de historial
  }).then(() => {}).catch(() => {})
  _convSesCache.delete(phone)   // refrescar el cache de ruteo (la conv acaba de moverse/crearse)
  espejo(['📥 *de +' + phone + '*', String(corto || '[archivo]').slice(0, 160)].join('\n'))
  // solo media sin texto: queda registrada para verla en el panel; no hay nada que responder
  // (salvo que lo atienda el agente de ventas: una foto o un audio también se contestan)
  if (!corto) {
    if (conv?.flow_state === 'ia' && conv.modo !== 'humano' && media) programarVentas(phone, !!TEST_ACTIVE)
    return
  }

  // Lo INTERNO (gerencia y seguimiento) vive en Telegram desde ago 2026: en ese
  // caso los números de WhatsApp son solo comerciales y no interceptan a nadie —
  // así el propio ADMIN puede escribirle a un número de proyecto y probar el
  // flujo de leads igual que un cliente, sin recibir reportes.
  const internoAqui = !(await seguimientoEnTelegram())

  if (internoAqui && phone === ADMIN) {
    if (await comandosPrivilegiados(jid, phone, texto)) return
    // el ADMIN: comandos configurables, comando gratis o Q&A con IA (sin importar el checklist)
    if (await comandosGerencia(jid, phone, texto)) return
    if (await atenderInterno(jid, phone, texto, 'GERENCIA')) return
    // si el admin esta registrado en el control de actividades, sus respuestas tambien cuentan
    await manejarSecretaria(jid, phone, texto).catch(() => {})
    return
  }
  // PALABRA DE SEGURIDAD: "iniciourbis2026" reinicia el bot para este chat (modo prueba)
  // SOLO en el número donde se escribió (25 sep): escrita en el de Brisas reinicia
  // Brisas y el chat con Cashibo sigue igual, y al revés.
  if (corto.toLowerCase() === 'iniciourbis2026') {
    const sid = sesId(ses)
    // las conversaciones de ESTE número con esa persona (puede haber dos: la del
    // teléfono y la del LID). Antes borraba las de todos los números.
    let qc = supabase.from('whatsapp_conversations').select('id, lead_id').ilike('phone', `%${phone.slice(-9)}%`)
    qc = sid ? qc.eq('session_id', sid) : qc.is('session_id', null)
    const { data: convsR } = await qc
    for (const convR of (convsR || [])) {
      await supabase.from('whatsapp_messages').delete().eq('conversation_id', convR.id)
      const { error } = await supabase.from('whatsapp_conversations').delete().eq('id', convR.id)
      if (error) log('RESET conv', convR.id, ':', error.message)
    }
    _convSesCache.delete(phone)
    // El lead es uno por persona para todos los números. Si todavía conversa con el
    // otro número se queda, y aquí solo se borra lo del proyecto de este número
    // para que el agente empiece de cero; si no queda ningún chat, se borra entero
    // (primero los chats: whatsapp_conversations.lead_id no borra en cascada).
    const pidAqui = ses?.row?.project_id || null
    const { data: otras } = await supabase.from('whatsapp_conversations').select('id, project_id, lead_id')
      .ilike('phone', `%${phone.slice(-9)}%`).order('last_message_at', { ascending: false, nullsFirst: false })
    const { data: leadsR } = await supabase.from('leads').select('id').ilike('phone', `%${phone.slice(-9)}%`)
    for (const L of (leadsR || [])) {
      if ((otras || []).length) {
        await supabase.from('ventas_ia_leads').delete().eq('lead_id', L.id)
        if (pidAqui) {
          await supabase.from('ventas_ia_citas').delete().eq('lead_id', L.id).eq('project_id', pidAqui)
          await supabase.from('ventas_ia_pases').delete().eq('lead_id', L.id).eq('project_id', pidAqui)
        }
        const pidOtro = otras[0].project_id
        if (pidOtro) await supabase.from('leads').update({ project_id: pidOtro }).eq('id', L.id)
        continue
      }
      await supabase.from('lead_activities').delete().eq('lead_id', L.id)
      await supabase.from('scheduled_messages').update({ lead_id: null }).eq('lead_id', L.id)
      const { error } = await supabase.from('leads').delete().eq('id', L.id)
      if (error) log('RESET lead', L.id, ':', error.message)
    }
    // por el MISMO número: quien prueba necesita verla en el chat que acaba de reiniciar
    await enviar(jid, '🔄 BOT REINICIADO PARA ESTE CHAT (modo prueba). Escriba cualquier mensaje para comenzar de nuevo.', { tipo: 'reporte', canal: 'whatsapp', ses })
    log('RESET iniciourbis2026 para', phone, 'en', ses?.row?.label || sid || 'corporativo', (otras || []).length ? '(el chat con el otro número sigue)' : '')
    return
  }

  if (!(await flag('bot_activo'))) { log('BOT APAGADO: ignorando a', phone); return }
  const tnum = await tipoNumero(phone)
  if (tnum === 'silencio') { log('SILENCIO TOTAL: ignorando a', phone); return }
  if (tnum === 'desactivado') { log('NUMERO ADMINISTRATIVO: sin respuesta a', phone); return }
  if (internoAqui && (tnum === 'secretaria' || tnum === 'gerencia')) {
    // GERENCIA (Victor/Alex): comandos privilegiados (tarea/aprende), comandos gratis y Q&A;
    // las secretarias solo hacen su control de actividades. No se interrumpe un checklist con IA.
    if (tnum === 'gerencia') {
      if (await comandosPrivilegiados(jid, phone, texto)) return
      if (!(await tieneChecklistAbierto(phone))) {
        if (await comandosGerencia(jid, phone, texto)) return           // comandos configurables (palabra clave -> consulta o texto)
        if (await atenderInterno(jid, phone, texto, 'GERENCIA')) return  // comandos gratis + IA de respaldo
      }
    }
    await manejarSecretaria(jid, phone, texto).catch(e => log('SEC resp:', e.message)); return
  }

  // CHAT EN MODO HUMANO: alguien del panel atiende este chat — el bot se calla
  // por completo aquí (leads y clientes). Vuelve con el botón "Devolver al bot".
  if (conv && conv.modo === 'humano') {
    if (conv.lead_id) {
      await supabase.from('lead_activities').insert({ lead_id: conv.lead_id, note: ('WHATSAPP: ' + corto).toUpperCase().slice(0, 500) }).then(() => {}).catch(() => {})
      // ¿respuesta a un seguimiento automatico de campaña? (el chat esta en
      // manos de una persona, pero igual hay que cortar la secuencia y avisar)
      const { data: lc } = await supabase.from('leads').select('id, campaign_id, followup_step, replied_followup_at').eq('id', conv.lead_id).maybeSingle()
      if (lc) await respondioSeguimiento(ses, phone, lc, corto, 'persona')
    }
    log('MODO HUMANO: sin respuesta automatica a', phone)
    return
  }

  // ¿es cliente? EL REPARTO (quien_escribe.js, 27 oct 2026): si el telefono esta
  // en la ficha de un cliente de cualquier proyecto, lo atiende el agente de
  // cobranza por la API oficial EN ESTE MISMO NUMERO (coexistencia): este bot se
  // calla por completo. Ya no se manda el aviso "escribanos al 986" (ese numero
  // dejo de ser el de cobranzas). Su mensaje igual queda en el chat del panel.
  const p9 = phone.slice(-9)
  const cliente = await esClienteRegistrado(supabase, phone)
  if (tnum === 'cliente' && !cliente) return
  if (cliente) { log('CLIENTE', phone, ': lo atiende el agente de cobranza (API); este bot se calla'); return }

  // ¿lead existente o nuevo? — flujo guiado
  const { data: leadsEx } = await supabase.from('leads').select('id, full_name, status, project_id, campaign_id, followup_step, replied_followup_at').ilike('phone', `%${p9}%`).limit(1)
  let lead = (leadsEx || [])[0]
  const estado = conv?.flow_state || null

  // VENTAS apagado: el bot NO conversa con leads. Solo registra el nuevo en el Kanban
  // (sin responder) para no perderlo; los clientes y el equipo (arriba) sí se atienden.
  // LEADS por número: si el global LEADS está apagado O el de esta sesión, el
  // lead se registra en silencio (sin responderle) para no perderlo del Kanban.
  if (!(await flag('ia_activa')) || (ses?.row && ses.row.leads_activo === false)) {
    // Registro SILENCIOSO en el Kanban (sin avisar al admin, para no llenar de reportes).
    // Solo si parece un teléfono real (evita crear "leads" por LIDs de personas registradas).
    if (!lead && /^\d{9,13}$/.test(phone) && phone.length <= 13) {
      await supabase.from('leads').insert({
        full_name: (pushName || 'POR CONFIRMAR').toUpperCase(), phone, nombre_whatsapp: pushName || null,
        source: 'whatsapp', status: 'nuevo', optin_whatsapp: true, optin_date: new Date().toISOString(),
      }).then(() => {}).catch(() => {})
    }
    log('VENTAS APAGADO: no se atiende como lead', phone)
    return
  }

  // AGENTE DE VENTAS IA (sql/91): este lead es del grupo del agente. Se anota y se
  // espera a que termine de escribir; el agente contesta todo junto.
  if (lead && estado === 'ia') {
    await supabase.from('lead_activities').insert({ lead_id: lead.id, note: ('WHATSAPP: ' + corto).toUpperCase().slice(0, 500) }).then(() => {}, () => {})
    // "No, gracias" a un seguimiento: se le agradece y no se le escribe más. Otra respuesta corta la secuencia y sigue el agente.
    if (await respondioSeguimiento(ses, phone, lead, corto, 'agente') === 'rechazo') return
    programarVentas(phone, !!TEST_ACTIVE)
    return
  }

  // PROYECTO SIN BOT (sql/94): el lead que venía del bot viejo, a medio flujo o con el
  // flujo terminado, también pasa al agente (y si pide un asesor, lo resuelve el agente).
  if (lead?.project_id && (estado === 'flow' || estado === 'completado') && await agenteAtiende(lead.project_id)) {
    await atenderConAgente(ses, jid, phone, lead)
    return
  }

  // ESCALADA INMEDIATA: si en CUALQUIER momento pide asesor/humano, corta y lo deriva ya.
  if (lead && estado && estado !== 'humano' && estado !== 'completado' &&
      /\basesor|humano|persona real|hablar con (alguien|un)|que me llamen|ll[aá]men|vendedor|encargado|un agente/i.test(corto)) {
    await pasarAsesor(ses, jid, phone, lead, 'pidio_asesor')
    return
  }

  // Proyecto de ESTA sesión: en los números por proyecto el bot nunca pregunta
  // "¿qué proyecto?" — el número al que escribieron YA define el proyecto.
  const proyDeSesion = ses?.row?.project_id || null

  // 1) PRIMER CONTACTO: el número define el proyecto (o se reconoce del texto); luego corre el flujo del panel.
  if (!lead) {
    let pr = null, proys = []
    if (proyDeSesion) pr = { id: proyDeSesion, name: ses?.row?.label || '' }
    else { const d = await detectarProyecto(corto); pr = d.pr; proys = d.proys }
    // ATRIBUCION DE CAMPAÑA: si el primer mensaje trae la frase de una campaña
    // activa del proyecto (el texto prellenado del anuncio), el lead queda
    // etiquetado con ella. Sin esto todos entraban como 'whatsapp' a secas y
    // era imposible saber que anuncio trajo a quien.
    const camp = await campanaPorMensaje(pr?.id || null, corto)
    // 28 nov 2026: source es un enum (lead_source): 'campaña:<clave>' no entraba y el lead NO se
    // creaba. La campaña va en campaign_id; el origen es "anuncio" (ads). El nombre de
    // WhatsApp queda aparte del real (sql/250): full_name se confirma en el filtro.
    const { data: nuevoLead } = await supabase.from('leads').insert({
      full_name: (pushName || 'POR CONFIRMAR').toUpperCase(), phone, nombre_whatsapp: pushName || null,
      source: camp ? 'ads' : 'whatsapp', status: 'nuevo', project_id: pr?.id || null,
      campaign_id: camp ? camp.id : null,
      optin_whatsapp: true, optin_date: new Date().toISOString(),
    }).select().single()
    lead = nuevoLead
    if (camp) log('LEAD', phone, 'atribuido a la campaña', camp.name)
    // el lead nuevo le llega al admin, a los numeros en copia y al asesor del
    // proyecto: el que va a atenderlo tiene que enterarse primero que nadie
    {
      const avisoLead = `🤖 NUEVO LEAD: ${phone}${pr && pr.name ? ' · interesado en ' + pr.name : ''} ("${corto.slice(0, 50)}").`
      const aseLead = String(pr?.lead_notify_phone || '').replace(/\D/g, '')
      // el ADMIN lo ve en el tablero del dia (un mensaje que se edita, sin ruido);
      // el asesor y las copias siguen con su aviso individual: solo ven lo suyo
      const dests = new Set()
      for (const x of AVISOS_EXTRA) dests.add(x)
      if (aseLead.length >= 9) dests.add(aseLead)
      if (ADMIN) dests.delete(ADMIN)
      for (const d of dests) await enviar(d, avisoLead, { tipo: 'aviso_admin' })
      await tableroLeads(phone, { estado: 'nuevo', nombre: pushName || '', proyecto: pr?.name || '' }, avisoLead)
    }
    if (pr) { await iniciarFlujoProyecto(ses, jid, phone, lead); return }   // proyecto identificado → directo al flujo del panel
    await pedirProyecto(ses, jid, phone, lead, proys)                       // no identificado → pedir cuál (solo corporativa)
    return
  }

  // 2) PROYECTO (si no se detectó al inicio o quedó ambiguo — solo pasa en la corporativa)
  if (estado === 'espera_proyecto') {
    const { proys } = await detectarProyecto('')
    const n = parseInt(corto.replace(/\D/g, ''), 10)
    let pr = (!isNaN(n) && n >= 1 && n <= proys.length) ? proys[n - 1] : null
    if (!pr) pr = (await detectarProyecto(corto)).pr
    if (!pr) { await enviar(jid, 'No identifiqué el proyecto 🤔 Escríbeme el número de la lista, por favor.', { tipo: 'lead_flujo', lead_id: lead.id, ses }); return }
    await supabase.from('leads').update({ project_id: pr.id, status: 'interesado', temperature: 'tibio' }).eq('id', lead.id)
    lead.project_id = pr.id
    // Proyecto elegido → arranca directo el flujo del panel (sin pregunta INFO/ASESOR)
    await iniciarFlujoProyecto(ses, jid, phone, lead)
    return
  }

  // 3) DENTRO DEL FLUJO CONFIGURABLE DEL PROYECTO (pasos con ramas y palabras clave)
  if (estado === 'flow') {
    await responderFlujo(ses, jid, phone, lead, conv, corto)
    return
  }

  // 4) lead sin estado EN ESTA CONVERSACIÓN: si escribió al número de un proyecto,
  // ese proyecto manda (aunque antes haya preguntado por otro); si no, se re-reconoce.
  if (!estado && lead?.id) {
    if (proyDeSesion) {
      if (lead.project_id !== proyDeSesion) {
        await supabase.from('leads').update({ project_id: proyDeSesion }).eq('id', lead.id)
        lead.project_id = proyDeSesion
      }
      await iniciarFlujoProyecto(ses, jid, phone, lead)
      return
    }
    if (lead.project_id) { await iniciarFlujoProyecto(ses, jid, phone, lead); return }
    const { pr, proys } = await detectarProyecto(corto)
    if (pr) { await supabase.from('leads').update({ project_id: pr.id }).eq('id', lead.id); lead.project_id = pr.id; await iniciarFlujoProyecto(ses, jid, phone, lead); return }
    await pedirProyecto(ses, jid, phone, lead, proys)
    return
  }

  // 6) COMPLETADO / HUMANO (sin IA)
  if (estado === 'humano') {
    if (lead?.id) await supabase.from('lead_activities').insert({ lead_id: lead.id, note: ('WHATSAPP: ' + corto).toUpperCase().slice(0, 500) })
    // si venia de un seguimiento automatico de campaña, esto es una RESPUESTA:
    // se corta la secuencia y sube al tablero como urgente
    await respondioSeguimiento(ses, phone, lead, corto)
    return
  }
  if (lead?.id) {
    await supabase.from('lead_activities').insert({ lead_id: lead.id, note: ('WHATSAPP: ' + corto).toUpperCase().slice(0, 500) })
    const trivial = corto.length < 3 || /^(gracias|grasias|ok|okey|oki|ya|listo|dale|de acuerdo|👍|🙏)[.!\s]*$/i.test(corto)
    if (trivial) return
    if (/asesor|humano|persona real|hablar con alguien|que me llamen|llamen/i.test(corto)) {
      // también entra al reparto del experimento (sql/91)
      let grupo = null
      try {
        grupo = await VIA.asignar(lead, { phone, motivo: 'pidio_asesor', esPrueba: !!TEST_ACTIVE })
        if (grupo === 'ia') { await entregarAlAgente(ses, jid, phone, lead, 'pidio_asesor'); return }
      } catch (e) { log('VENTAS IA reparto:', String(e.message || e)) }
      await setConv(phone, { flow_state: 'humano' }, ses)
      if (grupo === 'humano') await etiquetarExperimento(ses, phone, 'SUPERVISOR', true)
      await enviar(jid, 'Claro 🙌 Le paso con un asesor de Urbis. Te escribe en breve.', { tipo: 'lead_flujo', lead_id: lead.id, ses })
      if (ADMIN) await enviar(ADMIN, '⚠️ PIDIÓ ASESOR\nTel: ' + phone + '\nNombre: ' + (lead.full_name || '-') + '\nÚltimo msj: ' + corto.slice(0, 120), { tipo: 'aviso_admin' })
      return
    }
    await enviar(jid, 'Gracias por tu mensaje 🙌 Un asesor de Urbis revisará tu consulta y te responderá pronto. Si es urgente escribe *ASESOR*.', { tipo: 'lead_flujo', lead_id: lead.id, ses })
  }
}

// ---------- CONEXION ----------
// extensión de archivo para la media entrante (según tipo y mimetype)
function extDe(tipo, mimetype, nombre) {
  const deNombre = String(nombre || '').split('.').pop()
  if (tipo === 'document' && deNombre && deNombre.length <= 5) return deNombre.toLowerCase()
  const sub = String(mimetype || '').split('/')[1] || ''
  if (sub) return sub.split(';')[0].replace('jpeg', 'jpg').replace('quicktime', 'mov').slice(0, 5) || 'bin'
  return tipo === 'image' ? 'jpg' : tipo === 'video' ? 'mp4' : tipo === 'audio' ? 'ogg' : tipo === 'sticker' ? 'webp' : 'bin'
}

// ---------- GUARDADO DE ARCHIVOS: Cloudflare R2 (con respaldo a Supabase) ----------
// Los archivos del sistema viven en R2 (10 GB gratis, sin costo de salida). El bot
// sube a través del Worker, identificándose con su clave. Si el Worker no responde,
// cae de vuelta a Supabase Storage para no perder la media de un cliente.
const R2_WORKER = (process.env.R2_WORKER || '').replace(/\/$/, '')
const R2_BOT_SECRET = process.env.R2_BOT_SECRET || ''
const R2_PUBLIC = (process.env.R2_PUBLIC_URL || '').replace(/\/$/, '')

async function guardarArchivo(ruta, buffer, mime) {
  // ¿ya está en R2? (dedup: la misma huella no se vuelve a subir)
  if (R2_PUBLIC) {
    try {
      const r = await fetch(R2_PUBLIC + '/' + ruta.split('/').map(encodeURIComponent).join('/'), { method: 'HEAD' })
      if (r.ok) return R2_PUBLIC + '/' + ruta.split('/').map(encodeURIComponent).join('/')
    } catch {}
  }
  if (R2_WORKER && R2_BOT_SECRET) {
    try {
      const fd = new FormData()
      fd.append('file', new Blob([buffer], { type: mime || 'application/octet-stream' }), ruta.split('/').pop())
      fd.append('ruta', ruta)
      const r = await fetch(R2_WORKER + '/subir', { method: 'POST', headers: { 'X-Urbis-Bot': R2_BOT_SECRET }, body: fd })
      if (r.ok) return (await r.json()).url
      log('R2 respondio ' + r.status + ': se guarda en Supabase como respaldo')
    } catch (e) { log('R2 no disponible (' + String(e.message || e) + '): se guarda en Supabase') }
  }
  const { data: ya } = await supabase.storage.from('urbis-files').list(ruta.split('/').slice(0, -1).join('/'), { search: ruta.split('/').pop(), limit: 1 })
  if (!ya || !ya.length) {
    const { error } = await supabase.storage.from('urbis-files').upload(ruta, buffer, { contentType: mime || undefined, upsert: true })
    if (error) { log('media (storage):', error.message); return null }
  }
  return supabase.storage.from('urbis-files').getPublicUrl(ruta).data.publicUrl
}

// media de un mensaje de WhatsApp (foto/video/audio/documento) → descarga a Storage
async function extraerMedia(sock, m, msg) {
  const mm = msg.imageMessage || msg.videoMessage || msg.documentMessage || msg.audioMessage || msg.stickerMessage
  if (!mm) return null
  const mtipo = msg.imageMessage ? 'image' : msg.videoMessage ? 'video' : msg.documentMessage ? 'document' : msg.audioMessage ? 'audio' : 'sticker'
  const media = { tipo: mtipo, name: msg.documentMessage?.fileName || null, caption: mm.caption || '' }
  try {
    // TOPE DE DESCARGA. Estaba en 50 MB, que era el limite de subida de Supabase
    // Storage — un numero heredado de cuando los archivos vivian ahi; hoy van a R2
    // y ya no pinta nada. Lo que si pinta es la memoria: el archivo se baja ENTERO
    // a un buffer y se vuelve a copiar para subirlo, asi que uno de 40 MB son ~80 MB
    // de pico en una maquina de 961 MB. El 18 y el 20 de julio de 2026 el kernel
    // mato al bot con 744 MB en las manos, y un proceso muerto a media escritura
    // corrompe el estado de cifrado de Baileys: de ahi salen los "Bad MAC" y, al
    // final, los dos dias de agosto sin recibir un solo lead.
    // Con 16 MB pasan las 828 imagenes y los documentos normales; lo que no pasa
    // deja su aviso en el chat (mas abajo), asi que no se pierde el rastro.
    if (Number(mm.fileLength || 0) <= 16 * 1024 * 1024) {
      const buff = await downloadMediaMessage(m, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage })
      // DEDUPLICACION por huella del contenido: el mismo archivo (la imagen del
      // flujo que el bot manda a cada lead, una foto reenviada, etc.) se guarda
      // UNA sola vez y todos los chats apuntan a esa copia. Antes cada envio
      // subia una copia nueva: 159 copias de un plano de 33 MB = 5.2 GB de mas.
      const huella = crypto.createHash('sha256').update(buff).digest('hex').slice(0, 32)
      const ruta = 'wa-chat/_unicos/' + huella + '.' + extDe(mtipo, mm.mimetype, media.name)
      media.url = await guardarArchivo(ruta, buff, mm.mimetype)
    } else log('media muy pesada, no se descarga (', mm.fileLength, 'bytes )')
  } catch (e) { log('media:', String(e.message || e)) }
  // sin URL (muy pesada o falló la descarga): dejar rastro en el chat para que se sepa que llegó algo
  if (!media.url && !media.caption) {
    const mb = Math.round(Number(mm.fileLength || 0) / 1024 / 1024)
    media.caption = '[' + (mtipo === 'video' ? '🎬 Video' : mtipo === 'image' ? '🖼️ Imagen' : mtipo === 'audio' ? '🎙️ Audio' : '📄 Archivo') + (mb ? ' de ' + mb + ' MB' : '') + ' recibido — muy pesado para verlo en el panel; revisar en el celular del chip]'
  }
  return media
}

// Mensaje tecleado desde el CELULAR del chip (fromMe que NO envió este proceso):
// se registra en el chat del panel como "📲 CELULAR" y el bot se calla en ese chat
// (mismo criterio que al responder desde el panel). Mensajes a números internos
// (secretarias/gerencia/admin) se registran pero no callan nada.
async function registrarDesdeCelular(S, m) {
  const jid = m.key.remoteJid || ''
  let phone = telDeJid(jid)
  if (jid.endsWith('@lid')) {
    const { data: cLid } = await supabase.from('whatsapp_conversations').select('phone').ilike('wa_jid', '%' + phone + '%').not('phone', 'ilike', phone).limit(1)
    if (cLid && cLid[0] && cLid[0].phone) phone = String(cLid[0].phone)
  }
  if (!phone) return
  const msg = m.message || {}
  const media = await extraerMedia(S.sock, m, msg)
  const texto = String(msg.conversation || msg.extendedTextMessage?.text || (media && media.caption) || '').trim().slice(0, 1000)
  if (!texto && !media) return
  let conv = await estadoConv(phone, S)
  if (!conv) { await setConv(phone, { wa_jid: jid }, S); conv = await estadoConv(phone, S) }
  else await supabase.from('whatsapp_conversations').update({ last_message_at: new Date().toISOString() }).eq('id', conv.id)
  await supabase.from('whatsapp_messages').insert({
    conversation_id: conv?.id || null, direction: 'out', body: texto || null, delivery_status: 'celular',
    media_url: media?.url || null, media_type: media?.tipo || null, media_name: media?.name || null,
    meta_message_id: m.key?.id ? String(m.key.id) : null,
  }).then(() => {}).catch(() => {})
  const tnum = await tipoNumero(phone)
  const esInterno = ['secretaria', 'gerencia', 'desactivado', 'silencio'].includes(tnum || '') || (ADMIN && phone.slice(-9) === ADMIN.slice(-9))
  // A un CLIENTE le contesta el agente de cobranza por la API (mismo numero): sus
  // respuestas llegan aqui como "desde otro dispositivo". No es una persona
  // interviniendo: se registra y nada mas (el modo humano de ese chat lo lleva cobranza.js).
  if (!esInterno && await esClienteRegistrado(supabase, phone)) { log('CELULAR/API -> registrado a', phone, '(cliente: lo lleva el agente de cobranza)'); return }
  if (conv && conv.modo !== 'humano' && !esInterno) {
    await supabase.from('whatsapp_conversations').update({ modo: 'humano', humano_desde: new Date().toISOString() }).eq('id', conv.id)
    log('CHAT EN MODO HUMANO (respuesta desde el celular):', phone)
  }
  if (conv && !esInterno) await marcarIntervencion(conv, 'celular', texto || (media ? '[' + (media.tipo || 'archivo') + ']' : ''))
  log('CELULAR -> registrado a', phone, 'por', S.row.label || 'PRINCIPAL')
}

// Agenda del chip: WhatsApp sincroniza los contactos del celular al agente
// (name = como está guardado en la agenda; notify = como se pone la persona).
// Se guardan en wa_contacts para que el panel muestre "📇 En el celular: X".
async function guardarContactos(S, cts) {
  try {
    const conNombre = [], soloPush = []
    for (const c of (cts || [])) {
      if (!c || !c.id || !String(c.id).endsWith('@s.whatsapp.net')) continue
      const phone = telDeJid(c.id)
      if (!phone || phone.length < 9) continue
      const base = { phone, session_id: sesId(S), updated_at: new Date().toISOString() }
      if (c.name) conNombre.push({ ...base, nombre: String(c.name).slice(0, 120), ...(c.notify ? { push_name: String(c.notify).slice(0, 120) } : {}) })
      else if (c.notify) soloPush.push({ ...base, push_name: String(c.notify).slice(0, 120) })
    }
    // upsert por lotes: solo pisa las columnas que vienen (no borra el nombre al llegar solo el push)
    for (let i = 0; i < conNombre.length; i += 200) await supabase.from('wa_contacts').upsert(conNombre.slice(i, i + 200))
    const push1 = soloPush.filter(x => x.push_name)
    for (let i = 0; i < push1.length; i += 200) await supabase.from('wa_contacts').upsert(push1.slice(i, i + 200))
    if (conNombre.length || push1.length) log('AGENDA [' + (S.row.label || 'PRINCIPAL') + ']: ' + conNombre.length + ' con nombre, ' + push1.length + ' solo alias')
  } catch (e) { log('contactos:', String(e.message || e)) }
}

// ---------- ETIQUETAS DE WHATSAPP BUSINESS (best-effort) ----------
// Solo funciona si el chip es WhatsApp Business. Con Baileys es inestable, así
// que TODO va con try/catch: si falla, se registra y no se rompe nada más.
const hashColor = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) & 0xffff; return h % 20 }

// catálogo de labels que existen en la cuenta (llega por el evento labels.edit)
async function guardarLabel(S, label) {
  if (!label || label.id === undefined || label.id === null) return
  try {
    await supabase.from('wa_labels').upsert({
      wa_id: String(label.id), session_id: sesId(S),
      name: label.name || null, color: typeof label.color === 'number' ? label.color : null,
      deleted: !!label.deleted, updated_at: new Date().toISOString(),
    }, { onConflict: 'wa_id,session_id' })
    // back-fill: chats que YA venían con esta label del celular pero sin nombre resuelto
    if (label.name && !label.deleted && sesId(S)) {
      await supabase.from('whatsapp_conversations').update({ tag: String(label.name).toUpperCase() })
        .eq('session_id', sesId(S)).eq('wa_label_id', String(label.id)).is('tag', null)
    }
  } catch (e) { log('label save:', String(e.message || e)) }
}

// una asociación chat↔label que YA existía en el celular → reflejarla en el panel (tag)
async function aplicarAsociacionLabel(S, assoc, tipo) {
  if (!assoc || assoc.type !== 'label_jid' || !assoc.chatId || !sesId(S)) return
  const jid = String(assoc.chatId)
  if (!jid.endsWith('@s.whatsapp.net')) return   // solo chats 1-a-1
  const phone = telDeJid(jid)
  if (!phone || phone.length < 9) return
  let conv = await estadoConv(phone, S)
  if (!conv) { await setConv(phone, { wa_jid: jid }, S); conv = await estadoConv(phone, S) }
  if (!conv) return
  if (tipo === 'remove') {
    if (String(conv.wa_label_id) === String(assoc.labelId)) await supabase.from('whatsapp_conversations').update({ tag: null, wa_label_id: null }).eq('id', conv.id)
    return
  }
  const { data: lab } = await supabase.from('wa_labels').select('name').eq('session_id', sesId(S)).eq('wa_id', String(assoc.labelId)).maybeSingle()
  const nombre = (lab && lab.name) ? String(lab.name).toUpperCase() : null
  await supabase.from('whatsapp_conversations').update({ wa_label_id: String(assoc.labelId), ...(nombre ? { tag: nombre } : {}) }).eq('id', conv.id)
  if (nombre) log('ETIQUETA previa del celular:', nombre, '→', phone)
}

// texto representativo de un mensaje histórico (sin descargar media) + su fecha
function extraerHistMsg(m) {
  const msg = m.message || {}
  let body = msg.conversation || msg.extendedTextMessage?.text || ''
  if (!body) {
    if (msg.imageMessage) body = msg.imageMessage.caption ? '🖼️ ' + msg.imageMessage.caption : '[🖼️ Imagen]'
    else if (msg.videoMessage) body = msg.videoMessage.caption ? '🎬 ' + msg.videoMessage.caption : '[🎬 Video]'
    else if (msg.documentMessage) body = '[📄 ' + (msg.documentMessage.fileName || 'Documento') + ']'
    else if (msg.audioMessage) body = '[🎙️ Audio]'
    else if (msg.stickerMessage) body = '[🩵 Sticker]'
    else if (msg.locationMessage) body = '[📍 Ubicación]'
    else if (msg.contactMessage || msg.contactsArrayMessage) body = '[📇 Contacto]'
  }
  let ts = m.messageTimestamp
  if (ts && typeof ts === 'object') ts = ts.low != null ? ts.low : (ts.toNumber ? ts.toNumber() : 0)   // Long
  const at = ts ? new Date(Number(ts) * 1000).toISOString() : new Date().toISOString()
  return { body, at }
}

// BACKUP: vuelca el historial que WhatsApp sincroniza al vincular (chats 1-a-1)
async function importarHistorial(S, h) {
  const msgs = h.messages || []
  if (!msgs.length || !sesId(S)) return
  try {
    // 1) agrupar mensajes por teléfono (solo chats 1-a-1; nada de grupos/estados)
    const porTel = new Map()
    for (const m of msgs) {
      const jid = m.key?.remoteJid || ''
      if (!jid.endsWith('@s.whatsapp.net')) continue
      const phone = telDeJid(jid)
      if (!phone || phone.length < 9) continue
      if (!porTel.has(phone)) porTel.set(phone, { jid, msgs: [] })
      porTel.get(phone).msgs.push(m)
    }
    if (!porTel.size) return
    const phones = [...porTel.keys()]
    // 2) conversaciones existentes de esta sesión
    const idPorTel = new Map()
    for (let i = 0; i < phones.length; i += 100) {
      const { data } = await supabase.from('whatsapp_conversations').select('id, phone').eq('session_id', sesId(S)).in('phone', phones.slice(i, i + 100))
      for (const c of (data || [])) idPorTel.set(c.phone, c.id)
    }
    // 3) crear las que faltan
    const faltan = phones.filter(p => !idPorTel.has(p))
    for (let i = 0; i < faltan.length; i += 100) {
      const nuevas = faltan.slice(i, i + 100).map(p => ({ phone: p, wa_jid: porTel.get(p).jid, session_id: sesId(S), project_id: S.row.project_id || null, last_message_at: new Date().toISOString() }))
      const { data } = await supabase.from('whatsapp_conversations').insert(nuevas).select('id, phone')
      for (const c of (data || [])) idPorTel.set(c.phone, c.id)
    }
    // 4) filas de mensajes (dedup por meta_message_id; solo lo RECIENTE para no
    //    inflar la base ni el egress — configurable con HIST_DIAS, 90 por defecto)
    const corte = Date.now() - HIST_DIAS * 86400000
    const rows = []
    for (const [phone, info] of porTel) {
      const cid = idPorTel.get(phone)
      if (!cid) continue
      for (const m of info.msgs) {
        if (!m.key?.id) continue
        const cont = extraerHistMsg(m)
        if (!cont.body) continue
        if (new Date(cont.at).getTime() < corte) continue   // más viejo que el corte: se omite
        rows.push({ conversation_id: cid, direction: m.key.fromMe ? 'out' : 'in', body: cont.body.slice(0, 1000), meta_message_id: String(m.key.id), delivery_status: 'historial', created_at: cont.at })
      }
    }
    let n = 0
    for (let i = 0; i < rows.length; i += 300) {
      const lote = rows.slice(i, i + 300)
      const { error } = await supabase.from('whatsapp_messages').upsert(lote, { onConflict: 'conversation_id,meta_message_id', ignoreDuplicates: true })
      if (!error) n += lote.length; else log('hist upsert:', error.message)
    }
    log('HISTORIAL [' + (S.row.label || 'PRINCIPAL') + ']: ' + porTel.size + ' chats, ' + rows.length + ' msjs' + (h.progress != null ? ' (' + h.progress + '%)' : '') + (h.isLatest ? ' [FIN]' : ''))
    supabase.from('wa_sessions').update({ hist_ultimo: new Date().toISOString() }).eq('id', S.row.id).then(() => {}, () => {})
  } catch (e) { log('historial:', String(e.message || e)) }
}

// refleja la etiqueta 🏷️ del panel como label de WhatsApp en el chat del celular
async function aplicarLabelChat(S, conv, etiqueta) {
  if (!S.sock || !sesId(S)) return
  const jid = conv.wa_jid || jidDe(conv.phone)
  // quitar la label anterior que puso el panel (para que el chat tenga solo una de estado)
  if (conv.wa_label_id) { try { await S.sock.removeChatLabel(jid, String(conv.wa_label_id)) } catch (e) { log('rm label:', String(e.message || e)) } }
  if (!etiqueta) { await supabase.from('whatsapp_conversations').update({ wa_label_id: null }).eq('id', conv.id); return }
  // ¿ya existe una label con ese nombre en la cuenta? (mapeo por nombre)
  const { data: exist } = await supabase.from('wa_labels').select('wa_id').eq('session_id', sesId(S)).eq('deleted', false).ilike('name', etiqueta).limit(1)
  let labelId = exist && exist[0] && exist[0].wa_id
  if (!labelId) {   // crearla
    const { data: all } = await supabase.from('wa_labels').select('wa_id').eq('session_id', sesId(S))
    const maxId = Math.max(5, ...(all || []).map(x => parseInt(x.wa_id, 10) || 0))
    labelId = String(maxId + 1)
    try {
      await S.sock.addLabel(jid, { id: labelId, name: etiqueta, color: hashColor(etiqueta) })
      await supabase.from('wa_labels').upsert({ wa_id: labelId, session_id: sesId(S), name: etiqueta, color: hashColor(etiqueta), deleted: false, updated_at: new Date().toISOString() }, { onConflict: 'wa_id,session_id' })
      log('LABEL creada:', etiqueta, '=', labelId)
    } catch (e) { log('crear label (¿el chip es WhatsApp Business?):', String(e.message || e)); return }
  }
  try {
    await S.sock.addChatLabel(jid, String(labelId))
    await supabase.from('whatsapp_conversations').update({ wa_label_id: String(labelId) }).eq('id', conv.id)
    log('LABEL', etiqueta, 'puesta a', conv.phone)
  } catch (e) { log('poner label:', String(e.message || e)) }
}

// levanta UNA sesión Baileys (una por número/fila de wa_sessions)
async function iniciarSesion(row) {
  if (MODO_API) { log('MODO API: no se levanta Baileys para', row.label || row.id); return }
  const prev = SESSIONS.get(row.id)
  if (prev && (prev.sock || prev.iniciando)) return
  const S = prev || { row, sock: null, enviados: 0 }
  S.row = row; S.iniciando = true
  SESSIONS.set(row.id, S)
  const authDir = authDirDe(row)
  try {
    _fsm.mkdirSync(AUTH_BASE, { recursive: true })
    // primera vez de la corporativa: heredar las credenciales viejas (./auth) sin re-escanear
    if (row.id !== 'legacy' && row.is_corporate && !_fsm.existsSync(authDir) && _fsm.existsSync('./auth')) {
      _fsm.renameSync('./auth', authDir)
      log('Credenciales ./auth migradas a', authDir, '(sesion corporativa)')
    }
  } catch (e) { log('migracion auth:', String(e.message || e)) }
  try {
    const { state, saveCreds } = await useMultiFileAuthState(authDir)
    const { version } = await fetchLatestBaileysVersion()
    const sock = makeWASocket({ version, auth: state, logger: pino({ level: 'silent' }), browser: ['URBIS ' + (row.label || 'AGENTE'), 'Chrome', '120.0'], getMessage: async key => msgStore.get(key && key.id) })
    S.sock = sock; S.iniciando = false

    sock.ev.on('creds.update', saveCreds)
    // agenda del chip → wa_contacts (sync inicial y cambios en caliente)
    sock.ev.on('contacts.upsert', cts => { guardarContactos(S, cts).catch(() => {}) })
    sock.ev.on('contacts.update', cts => { guardarContactos(S, cts).catch(() => {}) })
    // sync inicial al vincular: agenda + BACKUP del historial de chats
    sock.ev.on('messaging-history.set', h => {
      if (h?.contacts?.length) guardarContactos(S, h.contacts).catch(() => {})
      if (h?.messages?.length) importarHistorial(S, h).catch(() => {})
    })
    // etiquetas de WhatsApp Business del chip → wa_labels + asociaciones previas
    sock.ev.on('labels.edit', l => { guardarLabel(S, l).catch(() => {}) })
    sock.ev.on('labels.association', ev => { aplicarAsociacionLabel(S, ev?.association, ev?.type).catch(() => {}) })
    sock.ev.on('connection.update', async u => {
      if (u.qr) {
        console.log('\n============================================')
        console.log('  [' + (row.label || 'PRINCIPAL') + '] ESCANEA ESTE QR (el QR tambien sale en el panel)')
        console.log('============================================\n')
        qrcode.generate(u.qr, { small: true })
        setSes(row, { estado: 'esperando_qr', qr: u.qr }).catch(() => {})
      }
      if (u.connection === 'open') {
        const num = String(sock.user?.id || '').split(':')[0].replace(/\D/g, '')
        log('✅ [' + (row.label || 'PRINCIPAL') + '] CONECTADO A WHATSAPP' + (num ? ' (+' + num + ')' : ''))
        setSes(row, { estado: 'conectado', qr: '', latido: new Date().toISOString(), ...(num ? { phone: num } : {}) }).catch(() => {})
        // si habia un aviso de caida en Telegram, ese MISMO mensaje pasa a verde
        avisoResuelto('wa:' + String(row.id || row.label || 'principal'),
          '🟢 *WHATSAPP RECONECTADO* — ' + (row.label || 'PRINCIPAL') + (num ? ' +' + num : '') + ' · ' + horaLima()).catch(() => {})
        // aviso al admin como MÁXIMO 1 vez por hora y solo por la corporativa (evita spam)
        if (ADMIN && row.is_corporate) {
          try {
            const last = await ajuste('wa_aviso_conectado', '')
            if (!last || (Date.now() - new Date(last).getTime()) > 3600000) {
              await setAjuste('wa_aviso_conectado', new Date().toISOString())
              enviar(ADMIN, '🤖 AGENTE URBIS conectado y en servicio.', { tipo: 'reporte' })
            }
          } catch {}
        }
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode
        log('[' + (row.label || 'PRINCIPAL') + '] conexion cerrada, codigo', code)
        S.sock = null
        // Hay cierres que NO se arreglan reintentando: la credencial dejo de
        // servir y hace falta volver a escanear el QR. Antes solo se paraba con
        // loggedOut (401) y cualquier otro codigo entraba en bucle infinito.
        // Del 19 al 21 ago 2026 el numero de Cashibo se reconecto cada 50
        // minutos con codigo 500 (badSession) y estuvo DOS DIAS sin recibir ni
        // enviar nada, mientras el panel y el latido decian "conectado".
        const SIN_VUELTA = {
          [DisconnectReason.loggedOut]: 'la sesion se cerro desde el telefono',
          [DisconnectReason.badSession]: 'la credencial de la sesion ya no sirve (badSession)',
          [DisconnectReason.forbidden]: 'WhatsApp bloqueo el numero',
          [DisconnectReason.multideviceMismatch]: 'el telefono cambio de version multidispositivo',
        }
        const motivo = SIN_VUELTA[code]
        if (!motivo) { log('reconectando', row.label || 'PRINCIPAL', '...'); setTimeout(() => iniciarSesion(S.row).catch(() => {}), 5000); return }
        // El arreglo de agosto se paso de frenada: paraba A LA PRIMERA con 500,
        // y un badSession transitorio (pasa) dejaba el bot parado esperando a un
        // humano — "cada hora tengo que entrar a actualizar" (25 ago 2026).
        // Punto medio: 401 (cerrada desde el telefono) y 403 (bloqueo) paran ya,
        // porque re-intentar no las arregla nunca; 500 y 411 reintentan con la
        // misma credencial hasta 3 veces en 6 horas, y SOLO al tercer golpe se
        // declara muerta y se pide el QR. El zombi de julio (500 cada ~50 min)
        // igual queda atrapado: 3 golpes en ~2.5 h.
        const paraYa = code === DisconnectReason.loggedOut || code === DisconnectReason.forbidden
        const k = String(row.id || row.label || 'principal')
        if (!paraYa) {
          const golpes = (_golpesSesion.get(k) || []).filter(t => Date.now() - t < 6 * 3600 * 1000)
          golpes.push(Date.now())
          _golpesSesion.set(k, golpes)
          if (golpes.length < 3 && await reintentosOn()) {
            log('[' + (row.label || 'PRINCIPAL') + '] ' + motivo + ' (codigo ' + code + ') — reintento ' + golpes.length + '/3 en 60 s. Al tercero en 6 h pido re-vincular.')
            avisoDinamico('wa:' + k, [
              '🟠 *WHATSAPP SE CAYÓ — REINTENTANDO SOLO*',
              (row.label || 'PRINCIPAL') + (row.phone ? ' +' + row.phone : ''),
              '',
              motivo + ' (código ' + code + ') · intento ' + golpes.length + '/3 · ' + horaLima() + '.',
              'Si reconecta, este mensaje se pone 🟢 solo. Al 3er golpe en 6 h pido el QR.',
            ].join('\n'), [[{ t: '🔄 Reintentar ahora', d: 'wa_retry:' + k }]])
            setTimeout(() => iniciarSesion(S.row).catch(() => {}), 60000)
            return
          }
        }
        setSes(row, { estado: 'cerrado', qr: '' }).catch(() => {})
        S.ultimoCierre = code; S.ultimoMotivo = motivo
        log('[' + (row.label || 'PRINCIPAL') + '] ' + motivo.toUpperCase() + ' (codigo ' + code + '). Sesion CERRADA; aviso fuerte al admin.')
        // La escalada a ROJO tiene que SONAR: si se edita el mensaje naranja, la
        // notificacion es silenciosa y nadie se entera — paso el 25 ago: el bot
        // quedo sordo de madrugada y el aviso murio como edicion muda.
        avisarRevinculacion(row, code, motivo)
        // Parar DEL TODO ya costo dos veces dias de sordera. Salvo 401/403 (ahi
        // reintentar no arregla nada), se sigue probando en silencio cada 30 min:
        // si WhatsApp acepta la credencial otra vez, el aviso se pone verde solo.
        // (el vigia de 30 min ya lo cubre; respeta el interruptor de /control)
        if (!paraYa) setTimeout(async () => { if (await reintentosOn()) iniciarSesion(S.row).catch(() => {}) }, 30 * 60000)
      }
    })

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return
      // PRUEBA DE VIDA: si llegan mensajes de verdad, la sesion funciona — los
      // golpes de badSession se perdonan. El zombi de julio "conectaba" pero no
      // recibia NADA entre caida y caida: ese nunca se perdona y cae al 3er golpe.
      if (messages.some(m => !m.key?.fromMe)) _golpesSesion.delete(String(row.id || row.label || 'principal'))
      for (const m of messages) {
        try {
          const jid = m.key.remoteJid || ''
          if (jid.endsWith('@g.us') || jid === 'status@broadcast') continue
          if (m.key.fromMe) {
            // lo envió el propio bot (está en el store) → nada; si no, fue tecleado
            // desde el CELULAR del chip → registrarlo en el panel y callar al bot ahí
            if (!msgStore.has(m.key.id)) await registrarDesdeCelular(S, m).catch(e => log('celular:', String(e.message || e)))
            continue
          }
          const msg = m.message || {}
          // media entrante (foto/video/audio/documento): se descarga a Storage para verla en el panel
          const media = await extraerMedia(sock, m, msg)
          const texto = msg.conversation || msg.extendedTextMessage?.text || (media && media.caption) || ''
          const k = m.key || {}
          let alt = String(k.remoteJidAlt || k.participantAlt || k.senderPn || k.participantPn || '')
          if (alt && !alt.includes('@')) alt = alt + '@s.whatsapp.net'
          const jidPN = jid.endsWith('@s.whatsapp.net') ? jid : (alt.endsWith('@s.whatsapp.net') ? alt : null)
          // El LID (identidad nueva de WhatsApp) viaja al lado del telefono en casi
          // todos los mensajes, y hasta ahora se tiraba. Es la unica pista para saber
          // que "51915965814" y "227548021665821" son la MISMA persona: se guarda para
          // que el dia que llegue un mensaje SOLO con el LID, se pueda resolver.
          const jidLid = jid.endsWith('@lid') ? jid : (alt.endsWith('@lid') ? alt : null)
          if (!jidPN && !jidLid) log('AVISO: mensaje sin numero real ni LID. key=', JSON.stringify(k))
          try { await manejarEntrante(S, jid, jidPN, texto, m.pushName, media, m.key?.id, jidLid) } catch (e) { log('ERROR FLUJO:', e.message); log(e.stack || '') }
        } catch (e) { log('error procesando entrante:', e.message) }
      }
    })
  } catch (e) {
    S.iniciando = false
    log('ERROR iniciando sesion', row.label || row.id, ':', String(e.message || e))
    setTimeout(() => iniciarSesion(S.row).catch(() => {}), 15000)
  }
}

// vigila wa_sessions: levanta sesiones nuevas, apaga desactivadas y atiende relink/restart por sesión
async function supervisarSesiones() {
  if (MODO_API) return   // una sola sesion por la API; relink/restart no aplican
  let rows = []
  try {
    const { data, error } = await supabase.from('wa_sessions').select('*').eq('activo', true)
    if (error) return          // tabla aún no existe (sql/30 sin correr): seguir en modo compat
    rows = data || []
  } catch { return }
  if (!rows.length) return     // sin filas: el modo compat (legacy) sigue corriendo
  const vivos = new Set(rows.map(r => r.id))
  for (const [id, S] of SESSIONS) {
    if (!vivos.has(id)) {      // desactivada/borrada (o la legacy al aparecer filas reales)
      try { if (S.sock) S.sock.end?.(new Error('sesion desactivada')) } catch {}
      S.sock = null
      SESSIONS.delete(id)
      log('SESION APAGADA:', S.row.label || id)
    }
  }
  for (const r of rows) {
    const S = SESSIONS.get(r.id)
    if (S) S.row = r           // refrescar label/project_id/is_corporate en caliente
    if (r.relink) {            // re-vincular ESTE numero: borrar credenciales y pedir QR
      await supabase.from('wa_sessions').update({ relink: false, estado: 'esperando_qr', qr: '' }).eq('id', r.id)
      try { if (S && S.sock) await S.sock.logout().catch(() => {}) } catch {}
      try { _fsm.rmSync(authDirDe(r), { recursive: true, force: true }) } catch {}
      if (S) S.sock = null
      SESSIONS.delete(r.id)
      iniciarSesion({ ...r, relink: false }).catch(() => {})
      continue
    }
    if (r.restart) {           // reiniciar SOLO esta sesion (credenciales intactas)
      await supabase.from('wa_sessions').update({ restart: false }).eq('id', r.id)
      try { if (S && S.sock) S.sock.end?.(new Error('restart')) } catch {}
      if (S) S.sock = null
      SESSIONS.delete(r.id)
      iniciarSesion({ ...r, restart: false }).catch(() => {})
      continue
    }
    if (!S) iniciarSesion(r).catch(() => {})
  }
}

// ============ CANAL INTERNO POR TELEGRAM (entrada) ============
// Lo que el equipo escribe al bot entra por aquí y se atiende con los MISMOS
// ---------- LATIDO DE VIDA ----------
// Cada 30 min avisa que sigue vivo, con lo que hizo en ese rato. Un bot caido no
// puede avisar de si mismo: por eso el SILENCIO es la alarma. Sale por Telegram
// cuando esta vinculado (gratis y no gasta reputacion del chip).
// Desde el 8 sep 2026 el latido ya no es un mensaje nuevo cada media hora:
// es UN mensaje por BLOQUE DE 4 HORAS que se va editando — cada media hora
// suma su renglon (recibidos/enviados) al mismo mensaje, y al cambiar de bloque
// arranca otro. El silencio sigue siendo la alarma: si el mensaje deja de
// ACTUALIZARSE, el bot se cayo. /estado y el boton "Estado ahora" mandan un
// reporte suelto (modo directo), fuera del bloque.
// 29 oct 2026: con el número en la API de Meta (MODO_API) ya no hay sesión que
// se caiga ni oreja que se quede sorda: el latido es solo "SISTEMA EN PIE",
// sin números ni conteos. Lo crítico (aprobaciones, firmas, pide asesor) sale
// por sus propios avisos y no depende de esto.
async function latidoSimple(titulo, opts = {}) {
  const tg = TG.activo() ? TG.estadoEscucha() : null
  const sordo = !!tg && (!tg.arrancada || !tg.ultimoOk || Date.now() - tg.ultimoOk > 3 * 60000)
  const reloj = new Date().toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  const texto = [
    titulo || (sordo ? '⚠️ *SISTEMA EN PIE — Telegram no está recibiendo*' : '✅ *SISTEMA EN PIE*'),
    reloj,
    '',
    sordo ? '🔧 No te va a leer los comandos. Reinícialo desde el panel: *WhatsApp → Reiniciar bot*.'
      : '_Se actualiza cada 30 min. Si deja de actualizarse, algo se cayó._',
  ].join('\n')
  if (opts.directo) { await enviar(ADMIN, texto, { tipo: 'reporte' }); return }
  // un solo mensaje por día que se edita en silencio; un reinicio suena
  const clave = 'latido:' + new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  if (!_avisosTg.has(clave)) for (const k of [..._avisosTg.keys()]) if (k.startsWith('latido:')) _avisosTg.delete(k)
  if (titulo) await avisoSonoro(clave, texto)
  else await avisoDinamico(clave, texto)
}

const _latidoTicks = new Map()   // clave del bloque -> [{ hora, in, out, nota, alerta }]
async function latido(titulo, opts = {}) {
  if (!ADMIN) return
  if (MODO_API) return latidoSimple(titulo, opts)
  const desde = new Date(Date.now() - 30 * 60000).toISOString()
  const hoy0 = new Date().toISOString().slice(0, 10)
  const [{ count: recibidos }, { count: enviados }, { count: leadsHoy }, { data: sesiones }, { data: ultimoIn }] = await Promise.all([
    supabase.from('whatsapp_messages').select('id', { count: 'exact', head: true }).eq('direction', 'in').gte('created_at', desde),
    supabase.from('scheduled_messages').select('id', { count: 'exact', head: true }).eq('status', 'enviado').gte('sent_at', desde),
    supabase.from('leads').select('id', { count: 'exact', head: true }).gte('created_at', hoy0),
    supabase.from('wa_sessions').select('label, estado, phone'),
    // cuando entro el ULTIMO mensaje de WhatsApp: es lo que de verdad dice si el
    // numero esta atendiendo. Sin esto, el latido cantaba "EN LINEA" con dos
    // dias sin un solo mensaje.
    supabase.from('whatsapp_messages').select('created_at').eq('direction', 'in')
      .order('created_at', { ascending: false }).limit(1),
  ])
  const vivas = (sesiones || []).filter(x => x.estado === 'conectado')
  const caidas = (sesiones || []).filter(x => x.estado !== 'conectado')
  const reloj = new Date().toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  // ESTADO DE LA OREJA. "EN LÍNEA" solo decia que el proceso seguia prendido, no
  // que estuviera escuchando: el 20 ago 2026 estuvo 23 horas mandando este mismo
  // mensaje sin recibir nada. Si no escucha, este aviso tiene que gritarlo.
  // horas desde el ultimo mensaje entrante de WhatsApp (null si nunca hubo)
  const tsIn = ultimoIn && ultimoIn[0] ? new Date(ultimoIn[0].created_at).getTime() : null
  const hMudo = tsIn ? Math.floor((Date.now() - tsIn) / 3600000) : null
  // ...pero de madrugada NADIE escribe: alarmar a las 4 a.m. porque no entran
  // leads es el camino seguro a que nadie vuelva a mirar el aviso. Solo se
  // considera raro el silencio en horario de trabajo.
  const horaLima = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Lima', hour: '2-digit', hour12: false })) % 24
  const mudoRaro = hMudo !== null && hMudo >= 6 && horaLima >= 9 && horaLima < 21
  const tg = TG.activo() ? TG.estadoEscucha() : null
  const minSinOir = tg && tg.ultimoOk ? Math.round((Date.now() - tg.ultimoOk) / 60000) : null
  const sordo = !!tg && (!tg.arrancada || minSinOir === null || minSinOir > 3)
  const lineaTG = !tg ? null
    : sordo
      ? '   ⛔ Telegram: *NO ESTÁ RECIBIENDO*' + (minSinOir !== null ? ' (hace ' + minSinOir + ' min)' : '')
        + (tg.ultimoError ? '\n      ' + tg.ultimoError.slice(0, 120) : '')
      : '   🟢 Telegram: escuchando'
  const lineas = [
    titulo || (caidas.length || sordo || mudoRaro ? '⚠️ *AGENTE URBIS — ATENCIÓN*' : '✅ *AGENTE URBIS EN LÍNEA*'),
    reloj,
    '',
    '📱 Números: *' + vivas.length + '* conectado(s)',
    ...(sesiones || []).map(x => '   ' + (x.estado === 'conectado' ? '🟢' : '🔴') + ' ' + (x.label || 'PRINCIPAL')
      + (x.phone ? ' +' + x.phone : '') + (x.estado === 'conectado' ? '' : ' — ' + x.estado)),
    ...(lineaTG ? [lineaTG] : []),
    '',
    '📥 Recibidos (30 min): *' + (recibidos || 0) + '*' + (hMudo === null ? ''
      : mudoRaro ? '\n   ⛔ *' + hMudo + ' h sin un solo mensaje entrante* — revisa que el número siga vinculado'
      : hMudo >= 2 ? '   (el último entró hace ' + hMudo + ' h)' : ''),
    '📤 Enviados (30 min): *' + (enviados || 0) + '*',
    '🔥 Leads de hoy: *' + (leadsHoy || 0) + '*',
    '',
    // si está sordo, mandarle escribir */reiniciar* sería cruel: no puede leerlo
    sordo
      ? '🔧 No te va a leer los comandos. Reinícialo desde el panel: *WhatsApp → Reiniciar bot*.'
      : caidas.length
        ? '🔧 Para reintentar: */actualizar* (baja los cambios y reinicia) o */reiniciar* (solo reinicia).'
        : '_Si este mensaje deja de llegar, el bot se cayó._',
  ]
  // ---- modo DIRECTO (/estado, boton "Estado ahora"): reporte suelto, como siempre
  if (opts.directo) { await enviar(ADMIN, lineas.join('\n'), { tipo: 'reporte' }); return }

  // ---- modo BLOQUE: un mensaje por 4 horas que acumula sus medias horas
  const alerta = !!(caidas.length || sordo || mudoRaro)
  const diaLima = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  const bloque = Math.floor(horaLima / 4)                       // 0-3, 4-7, 8-11, 12-15, 16-19, 20-23
  const clave = 'latido:' + diaLima + ':' + bloque
  if (!_latidoTicks.has(clave)) { _latidoTicks.clear(); _latidoTicks.set(clave, []) }   // bloque nuevo: mensaje nuevo
  const ticks = _latidoTicks.get(clave)
  const anterior = ticks[ticks.length - 1]
  ticks.push({ hora: horaLima_(), in: recibidos || 0, out: enviados || 0, nota: titulo ? titulo.replace(/\*/g, '') : null, alerta })
  const rango = String(bloque * 4).padStart(2, '0') + ':00–' + String(bloque * 4 + 4).padStart(2, '0') + ':00'
  const estadoLinea = alerta ? '⚠️ *AGENTE URBIS — ATENCIÓN*' : '✅ *AGENTE URBIS EN LÍNEA*'
  const historial = ticks.map(t =>
    (t.alerta ? '⚠️' : '✓') + ' ' + t.hora + '  📥 ' + t.in + ' · 📤 ' + t.out + (t.nota ? '  — ' + t.nota : ''))
  const texto = [
    estadoLinea + ' · bloque ' + rango + ' (' + reloj.slice(0, 5) + ')',
    '',
    '📱 Números: *' + vivas.length + '* conectado(s)',
    ...(sesiones || []).map(x => '   ' + (x.estado === 'conectado' ? '🟢' : '🔴') + ' ' + (x.label || 'PRINCIPAL')
      + (x.phone ? ' +' + x.phone : '') + (x.estado === 'conectado' ? '' : ' — ' + x.estado)),
    ...(lineaTG ? [lineaTG] : []),
    '🔥 Leads de hoy: *' + (leadsHoy || 0) + '*'
      + (hMudo === null ? '' : mudoRaro ? '\n⛔ *' + hMudo + ' h sin un solo mensaje entrante* — revisa que el número siga vinculado' : hMudo >= 2 ? ' · último entrante hace ' + hMudo + ' h' : ''),
    '',
    '*Cada media hora* (recibidos · enviados):',
    ...historial,
    '',
    sordo ? '🔧 No te va a leer los comandos. Reinícialo desde el panel: *WhatsApp → Reiniciar bot*.'
      : caidas.length ? '🔧 Para reintentar: */actualizar* o */reiniciar*.'
      : '_Se actualiza cada 30 min. Si deja de actualizarse, el bot se cayó._',
  ].join('\n')
  // el bloque se edita en silencio; si el estado pasa de bien a ALERTA, suena
  if (alerta && !(anterior && anterior.alerta)) await avisoSonoro(clave, texto)
  else await avisoDinamico(clave, texto)
}
const horaLima_ = () => new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Lima' })

// ---------- RESUMEN DEL DÍA (23:30, solo al admin) ----------
// Pedido del dueño (29 oct 2026): cobros (secretaria y agente), leads y agente
// de ventas, horas ACTIVAS del equipo (sql/168: uso_diario, no la pestaña
// abierta) y lo que quedó pendiente. Solo lee; /resumen lo manda a cualquier hora.
const S_ = n => 'S/ ' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const hm_ = min => Math.floor(min / 60) + ' h ' + String(Math.round(min % 60)).padStart(2, '0')
const horaDe_ = iso => iso ? new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Lima' }) : '—'
async function resumenDelDia() {
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  const desde = dia + 'T00:00:00-05:00'
  const manana = new Date(Date.parse(desde) + 36 * 3600000).toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  const hace30 = new Date(Date.now() - 30 * 86400000).toISOString()
  const q = p => p.then(r => r, () => ({ data: null }))
  const [
    { data: pagos }, { data: reportados }, { data: perfiles }, { data: proys },
    { data: leads }, { data: campanas }, { data: citas }, { data: pases }, { data: pasesPend },
    { data: envios }, { data: msjsIn }, { count: msjsAgente }, { data: repHoy }, { count: repPend }, { count: promesas },
    { data: uso }, { data: acts },
    { data: gastos }, { count: gastosFirma }, { count: vouchersPend }, { count: cartasFirma }, { data: vencen },
  ] = await Promise.all([
    q(supabase.from('daily_income').select('id, amount, project_id, registered_by, cuenta:financial_accounts(name)').eq('origin', 'sistema').gte('created_at', desde)),
    q(supabase.from('cobranza_pagos_reportados').select('daily_income_ids').eq('es_prueba', false).not('daily_income_ids', 'is', null).gte('validado_at', new Date(Date.now() - 3 * 86400000).toISOString())),
    q(supabase.from('profiles').select('id, full_name, email, role')),
    q(supabase.from('projects').select('id, name, fact_activo')),
    q(supabase.from('leads').select('project_id, campaign_id').gte('created_at', desde).or('is_test.is.null,is_test.eq.false')),
    q(supabase.from('campaigns').select('id, name')),
    q(supabase.from('ventas_ia_citas').select('id').eq('es_prueba', false).gte('created_at', desde)),
    q(supabase.from('ventas_ia_pases').select('id').eq('es_prueba', false).gte('created_at', desde)),
    q(supabase.from('ventas_ia_pases').select('id').eq('es_prueba', false).eq('estado', 'pendiente')),
    q(supabase.from('cobranza_envios').select('estado').gte('created_at', desde)),
    q(supabase.from('cobranza_mensajes').select('chat_id').eq('direccion', 'in').gte('created_at', desde)),
    q(supabase.from('cobranza_mensajes').select('id', { count: 'exact', head: true }).eq('autor', 'agente').gte('created_at', desde)),
    q(supabase.from('cobranza_pagos_reportados').select('alerta').eq('es_prueba', false).gte('created_at', desde)),
    q(supabase.from('cobranza_pagos_reportados').select('id', { count: 'exact', head: true }).eq('es_prueba', false).eq('estado', 'pendiente')),
    q(supabase.from('cobranza_promesas').select('id', { count: 'exact', head: true }).eq('es_prueba', false).gte('created_at', desde)),
    q(supabase.from('uso_diario').select('user_id, minutos, primera, ultima, cierres').eq('dia', dia)),
    q(supabase.from('activity_log').select('user_id, action').gte('created_at', desde).limit(5000)),
    q(supabase.from('expenses').select('amount').gte('created_at', desde)),
    q(supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('status', 'solicitado')),
    q(supabase.from('voucher_aprobaciones').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente')),
    q(supabase.from('cartas').select('id', { count: 'exact', head: true }).is('firmado_at', null).is('anulada_at', null)),
    q(supabase.from('installments').select('amount, amount_paid').eq('due_date', manana)),
  ])
  const nombreP = Object.fromEntries((proys || []).map(p => [p.id, p.name]))
  const persona = Object.fromEntries((perfiles || []).map(p => [p.id, p.full_name || p.email || 'sin nombre']))
  const L = []
  const fechaBonita = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Lima' })
  L.push('📊 *RESUMEN DEL DÍA* — ' + fechaBonita, '_hasta las ' + horaLima_() + '_', '')

  // ---- COBROS
  const delAgente = new Set((reportados || []).flatMap(r => r.daily_income_ids || []))
  const total = (pagos || []).reduce((s, p) => s + Number(p.amount || 0), 0)
  const sumar = (filas, clave) => {
    const m = new Map()
    for (const p of filas) { const k = clave(p); const x = m.get(k) || { s: 0, n: 0 }; x.s += Number(p.amount || 0); x.n++; m.set(k, x) }
    return [...m.entries()].sort((a, b) => b[1].s - a[1].s)
  }
  L.push('💰 *COBRADO HOY: ' + S_(total) + '* (' + (pagos || []).length + ' pagos)')
  if ((pagos || []).length) {
    L.push('   _Por proyecto_')
    for (const [k, x] of sumar(pagos, p => nombreP[p.project_id] || 'sin proyecto')) L.push('   • ' + k + '  ' + S_(x.s) + ' (' + x.n + ')')
    L.push('   _Quién lo registró_')
    for (const [k, x] of sumar(pagos, p => delAgente.has(p.id) ? '🤖 Agente IA (voucher validado)' : (persona[p.registered_by] || 'sin registrar'))) L.push('   • ' + k + '  ' + S_(x.s) + ' (' + x.n + ')')
    L.push('   _Por medio:_ ' + sumar(pagos, p => p.cuenta?.name || 'sin cuenta').map(([k, x]) => k + ' ' + S_(x.s)).join(' · '))
  }
  const env = envios || []
  const respondieron = new Set((msjsIn || []).map(m => m.chat_id)).size
  L.push('   🤖 *Agente de cobranza:* ' + env.length + ' avisos enviados'
    + (env.filter(e => e.estado === 'fallido').length ? ' (' + env.filter(e => e.estado === 'fallido').length + ' fallidos)' : '')
    + ' · ' + respondieron + ' respondieron · ' + (msjsAgente || 0) + ' respuestas del agente')
  L.push('      ' + (repHoy || []).length + ' vouchers recibidos'
    + ((repHoy || []).filter(r => r.alerta).length ? ' (' + (repHoy || []).filter(r => r.alerta).length + ' con alerta)' : '')
    + ' · ' + (promesas || 0) + ' promesas de pago', '')

  // ---- LEADS
  const ld = leads || []
  L.push('🔥 *LEADS: ' + ld.length + ' nuevos*')
  if (ld.length) {
    const porP = sumar(ld.map(l => ({ ...l, amount: 1 })), l => nombreP[l.project_id] || 'sin proyecto')
    L.push('   • ' + porP.map(([k, x]) => k + ' ' + x.n).join(' · '))
    const camp = Object.fromEntries((campanas || []).map(c => [c.id, c.name]))
    const conCamp = ld.filter(l => l.campaign_id)
    if (conCamp.length) L.push('   • Por campaña: ' + sumar(conCamp.map(l => ({ ...l, amount: 1 })), l => camp[l.campaign_id] || 'campaña').map(([k, x]) => '"' + k + '" ' + x.n).join(' · ') + ' · sin campaña ' + (ld.length - conCamp.length))
  }
  L.push('   🤖 *Agente de ventas:* ' + (citas || []).length + ' visitas agendadas · ' + (pases || []).length + ' pases a asesor')
  if ((pasesPend || []).length) L.push('   ⏳ *' + pasesPend.length + ' pase(s) a asesor sin resolver*')
  L.push('')

  // ---- EQUIPO: horas activas (sql/168) + acciones del registro
  const accion = new Map(), cierresLog = new Map()
  for (const a of (acts || [])) {
    if (!a.user_id) continue
    if (a.action === 'CIERRE_INACTIVIDAD') { cierresLog.set(a.user_id, (cierresLog.get(a.user_id) || 0) + 1); continue }
    accion.set(a.user_id, (accion.get(a.user_id) || 0) + 1)
  }
  const ids = new Set([...(uso || []).map(u => u.user_id), ...accion.keys()])
  const usoDe = Object.fromEntries((uso || []).map(u => [u.user_id, u]))
  const filas = [...ids].map(id => ({ id, u: usoDe[id] || {}, n: accion.get(id) || 0 }))
    .sort((a, b) => (b.u.minutos || 0) - (a.u.minutos || 0))
  L.push('👥 *EQUIPO* (horas activas, no con la pestaña abierta)')
  if (!filas.length) L.push('   Nadie usó el panel hoy.')
  for (const f of filas) {
    const m = f.u.minutos || 0
    const tramo = f.u.primera && f.u.ultima ? Math.round((Date.parse(f.u.ultima) - Date.parse(f.u.primera)) / 60000) : 0
    L.push('   • *' + (persona[f.id] || 'sin nombre') + '*  '
      + (f.u.primera ? horaDe_(f.u.primera) + ' → ' + horaDe_(f.u.ultima) + ' · ' : '')
      + hm_(m) + ' activa'
      + (tramo > m + 15 ? ' · ' + hm_(tramo - m) + ' sin uso' : '')
      + ' · ' + f.n + ' acciones'
      + ((f.u.cierres || cierresLog.get(f.id)) ? ' · 🔒 ' + (f.u.cierres || cierresLog.get(f.id)) + ' cierre(s) por inactividad' : ''))
  }
  L.push('')

  // ---- GASTOS Y PENDIENTES
  const g = gastos || []
  const vn = (vencen || []).filter(c => Number(c.amount_paid || 0) < Number(c.amount || 0))
  // pagos sin boleta: solo proyectos con facturador, últimos 30 días
  const conFact = (proys || []).filter(p => p.fact_activo).map(p => p.id)
  let sinBoleta = 0
  if (conFact.length) {
    const { count } = await q(supabase.from('daily_income').select('id', { count: 'exact', head: true })
      .eq('origin', 'sistema').in('project_id', conFact).gte('created_at', hace30)
      .is('receipt_url', null).is('comprobante_id', null).or('receipt_na.is.null,receipt_na.eq.false'))
    sinBoleta = count || 0
  }
  L.push('🧾 *GASTOS Y PENDIENTES*')
  L.push('   • Gastos del día: ' + g.length + (g.length ? ' · ' + S_(g.reduce((s, x) => s + Number(x.amount || 0), 0)) : ''))
  L.push('   • Gastos esperando firma: ' + (gastosFirma || 0))
  L.push('   • Vouchers repetidos por aprobar: ' + (vouchersPend || 0))
  L.push('   • Vouchers del agente por validar: ' + (repPend || 0))
  L.push('   • Pagos sin boleta (30 días): ' + sinBoleta)
  L.push('   • Cartas por firmar: ' + (cartasFirma || 0))
  L.push('   • Mañana vencen ' + vn.length + ' cuotas (' + S_(vn.reduce((s, c) => s + Number(c.amount || 0) - Number(c.amount_paid || 0), 0)) + ')')
  // ---- CONSUMO DE META (29 oct): lo que se paga son las plantillas fuera de las
  // 24 h (REGULAR). El límite del número es de clientes DISTINTOS por 24 h.
  if (WAAPI && WAAPI.consumo) {
    try {
      const ini = Math.floor(Date.parse(dia.slice(0, 8) + '01T00:00:00-05:00') / 1000)
      const { tier, dias } = await WAAPI.consumo(ini, Math.floor(Date.now() / 1000))
      const pagadas = x => x.filter(d => d.tipo === 'REGULAR').reduce((s, d) => s + d.n, 0)
      const gratis = x => x.filter(d => d.tipo !== 'REGULAR').reduce((s, d) => s + d.n, 0)
      const deHoy = dias.filter(d => d.dia === dia)
      const { data: cfgC } = await q(supabase.from('cobranza_config').select('costo_plantilla_usd').eq('id', 1).maybeSingle())
      const usd = Number(cfgC?.costo_plantilla_usd || 0.02), tc = Number(process.env.TIPO_CAMBIO || 3.75)
      const { data: envHoy } = await q(supabase.from('cobranza_envios').select('phone').gte('created_at', desde).neq('estado', 'fallido'))
      const limite = Number(String(tier || '').replace(/\D/g, '')) || null
      const mes = pagadas(dias)
      L.push('', '📲 *CONSUMO DE WHATSAPP (Meta)*')
      L.push('   • Hoy: ' + pagadas(deHoy) + ' plantillas pagadas · ' + gratis(deHoy) + ' gratis')
      L.push('   • Clientes con aviso hoy: ' + new Set((envHoy || []).map(e => String(e.phone).slice(-9))).size + (limite ? ' de ' + limite + ' (límite del número)' : ''))
      L.push('   • En el mes: ' + mes + ' pagadas ≈ US$ ' + (mes * usd).toFixed(2) + ' (S/ ' + (mes * usd * tc).toFixed(2) + ')')
      L.push('   _Meta publica las cifras con unas horas de atraso._')
    } catch (e) { L.push('', '📲 Consumo de Meta: no pude leerlo (' + String(e.message || e).slice(0, 80) + ')') }
  }
  L.push('', '✅ Sistema en pie')
  const texto = L.join('\n')
  return texto.length > 4000 ? texto.slice(0, 3990) + '\n…' : texto
}

// ---------- VIGIA: cada minuto, y avisa EN EL ACTO ----------
// El latido de 30 minutos informa; no vigila. El 19 de agosto el numero se cayo
// a las 10:26 de la manana y el silencio duro dos dias. Esto comprueba el estado
// real cada minuto y escribe por Telegram apenas CAMBIA: no repite mientras siga
// igual (eso seria ruido que se aprende a ignorar) pero recuerda cada 30 min
// mientras el problema siga vivo, y avisa tambien cuando se recupera.
// Reinicio automatico: UN intento por hora, tres al dia. El contador vive en la
// base y NO en memoria — si viviera en memoria, cada reinicio lo pondria a cero
// y el tope no existiria: seria un bucle de reinicios disfrazado de limite.
async function intentarReinicio(motivo) {
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  let e = { dia, n: 0, ultima: 0 }
  try { e = { ...e, ...JSON.parse(await ajuste('vigia_reinicios', '{}')) } } catch {}
  if (e.dia !== dia) e = { dia, n: 0, ultima: 0 }
  if (Date.now() - (e.ultima || 0) < 60 * 60000) return false      // uno por hora
  if ((e.n || 0) >= 3) return false                                 // tres al dia
  e.n = (e.n || 0) + 1; e.ultima = Date.now()
  await setAjuste('vigia_reinicios', JSON.stringify(e))
  log('VIGIA: reinicio automatico (' + e.n + '/3 hoy) —', motivo.replace(/\n+/g, ' '))
  // mismo mensaje del vigia, editado (respeta el interruptor de avisos)
  await avisoDinamico('vigia', '🔧 *ME REINICIO SOLO* — intento ' + e.n + ' de 3 de hoy · ' + horaLima() + '\n\n' + motivo
    + '\n\n_Si en 2 minutos no te llega el "REINICIADO Y EN SERVICIO", el reinicio falló y hay que entrar al droplet._')
  setTimeout(() => process.exit(0), 2000)   // pm2 lo vuelve a levantar
  return true
}

let VIGIA = { mal: false, desde: 0, avisado: 0, ultimoTexto: '' }
const ARRANQUE = Date.now()
async function vigia() {
  if (!ADMIN) return
  // recien arrancado todavia se esta conectando: alarmar aqui seria dar un susto
  // en cada reinicio, y a los sustos falsos se les deja de hacer caso
  if (Date.now() - ARRANQUE < 3 * 60000) return
  // Cada falla dice si un REINICIO puede arreglarla. Es la distincion que importa:
  // el 19 de agosto se reinicio el bot varias veces y el numero siguio muerto,
  // porque la credencial rota (badSession) sigue rota al otro lado. Eso necesita
  // una persona con el celular y el QR; reintentar solo gasta el tiempo de todos.
  // Los interruptores de /control mandan. Con los avisos apagados el vigia
  // calla (el 3-4 sep siguio mandando "ALGO SE CAYO" con todo apagado); con los
  // reintentos apagados no se reinicia solo.
  if (!(await avisosOn())) return
  const puedeReiniciar = await reintentosOn()
  const fallas = []

  // 1) (quitado) las sesiones caidas ya las vigila la reconexion con sus propios
  //    avisos y botones (🟠→🟢/🔴): repetirlo aqui era el mismo susto dos veces.
  // 2) el propio canal de Telegram, sordo -> un reinicio suele arreglarlo
  const tg = TG.activo() ? TG.estadoEscucha() : null
  if (tg && (!tg.arrancada || !tg.ultimoOk || Date.now() - tg.ultimoOk > 5 * 60000)) {
    fallas.push({ humano: false, texto: '⛔ *Telegram dejó de recibir*' + (tg.ultimoError ? '\n   ' + tg.ultimoError.slice(0, 90) : '') })
  }
  // 3) silencio raro: en horario de trabajo, 3 horas sin un mensaje entrante.
  //    Solo si el bot ESTA ATENDIENDO (apagado a proposito, el silencio es
  //    normal). Y las horas se cuentan desde las 9:00 de HOY, no desde anoche:
  //    a las 9:00 en punto el vigia veia "14 h sin mensajes" (el ultimo era de
  //    las 18:32 de la vispera) y reiniciaba el bot cada manana sin motivo.
  //    En MODO_API no: el número no se cae y el silencio es solo un día flojo.
  const hLima = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Lima', hour: '2-digit', hour12: false })) % 24
  if (!MODO_API && hLima >= 9 && hLima < 21 && await flag('bot_activo') && await flag('ia_activa')) {
    const { data: ult } = await supabase.from('whatsapp_messages').select('created_at')
      .eq('direction', 'in').order('created_at', { ascending: false }).limit(1)
    const tsUlt = ult && ult[0] ? new Date(ult[0].created_at).getTime() : 0
    const hoy9 = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }) + 'T09:00:00-05:00').getTime()
    const desde = Math.max(tsUlt, hoy9)
    const h = Math.floor((Date.now() - desde) / 3600000)
    if (h >= 3) fallas.push({ humano: false, texto: '🔇 *' + h + ' h sin un solo mensaje entrante* en horario de trabajo (contando desde las 9:00)' })
  }

  const mal = fallas.length > 0
  const texto = fallas.map(f => f.texto).join('\n\n')
  const ahora = Date.now()

  // ¿puede intentar salvarse solo? Solo si NINGUNA falla necesita una persona
  // y los reintentos estan encendidos.
  if (mal && puedeReiniciar && fallas.every(f => !f.humano) && await intentarReinicio(texto)) return

  const topeGastado = puedeReiniciar && fallas.length > 0 && fallas.every(f => !f.humano)
  const cola = !puedeReiniciar
    ? '\n\n_Reintentos apagados desde /control: no me reinicio solo._'
    : topeGastado
      ? '\n\n_Ya me reinicié las 3 veces de hoy y no se arregló: esto necesita que alguien lo mire._'
      : '\n\n_Te aviso apenas vuelva._'
  const dur = () => { const min = Math.round((ahora - VIGIA.desde) / 60000); return min >= 60 ? Math.round(min / 60) + ' h' : min + ' min' }

  // UN solo mensaje del vigia: suena al romperse, se edita mientras siga (motivo
  // o duracion), y pasa a verde al volver. Antes cada paso era un mensaje nuevo.
  if (mal && !VIGIA.mal) {                          // acaba de romperse
    VIGIA = { mal: true, desde: ahora, avisado: ahora, ultimoTexto: texto }
    await avisoSonoro('vigia', '🚨 *ALGO SE CAYÓ* · ' + horaLima() + '\n\n' + texto + cola)
    return
  }
  if (mal && (texto !== VIGIA.ultimoTexto || ahora - VIGIA.avisado > 30 * 60000)) {   // sigue: se actualiza
    VIGIA.ultimoTexto = texto; VIGIA.avisado = ahora
    await avisoDinamico('vigia', '🚨 *SIGUE CAÍDO* (' + dur() + ') · ' + horaLima() + '\n\n' + texto + cola)
    return
  }
  if (!mal && VIGIA.mal) {                           // se recupero
    const d = dur()
    VIGIA = { mal: false, desde: 0, avisado: 0, ultimoTexto: '' }
    await avisoResuelto('vigia', '✅ *YA VOLVIÓ* — estuvo caído ' + d + ' · ' + horaLima())
  }
}

// Aviso de RE-VINCULACION: sale por Telegram, que sigue vivo aunque WhatsApp no.
// Se repite cada 6 h porque es una accion humana — nadie la va a hacer si el
// sistema no la pide, y callarse cuesta dias de silencio.
// ---------- AVISOS DINAMICOS EN TELEGRAM ----------
// Un aviso que cambia de estado (WhatsApp caido, chats sin respuesta) es UN
// mensaje que se EDITA con el estado actual, no una lluvia de mensajes nuevos.
// El primer envio suena en el celular; las ediciones son silenciosas. Cuando el
// problema se resuelve, el MISMO mensaje pasa a verde y la proxima incidencia
// estrena mensaje (y vuelve a sonar). Sin Telegram vinculado cae a WhatsApp.
// ---------- INTERRUPTORES DESDE TELEGRAM (/control) ----------
// Tres llaves en bot_settings (todas "encendidas" si no existen, por flag()):
//   ia_activa          ya existia: el bot atiende leads (0 = pausa: se guardan
//                      en el Kanban en silencio, sin responder)
//   avisos_activos     latido de 30 min, alarmas y tableros por Telegram
//   reintentos_activos insistir cuando WhatsApp se cae (60 s y vigia de 30 min)
// La PAUSA es ia_activa=0 + avisos_activos=0: el bot deja de hablar y de
// mandar "EN LINEA" a cada rato; se reanuda con un boton.
const avisosOn = () => flag('avisos_activos')
const reintentosOn = () => flag('reintentos_activos')

const _avisosTg = new Map()      // clave -> { chatId, msgId }
// golpes badSession/multidevice por sesion (ventana 6 h). OJO: no se limpia al
// conectar — el zombi de julio CONECTABA bien entre caida y caida, y limpiarlo
// ahi lo dejaria reintentando para siempre. La ventana deslizante lo decanta.
const _golpesSesion = new Map()  // sesion -> [timestamps]
const _avisoRelink = new Map()   // sesion -> cuando fue el ultimo aviso FUERTE (para repetirlo cada 6 h)
const horaLima = () => new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' })
async function avisoDinamico(clave, texto, botones) {
  try {
    if (!ADMIN) return
    if (!(await avisosOn())) return      // avisos apagados desde /control
    const chat = TGREG ? await TGREG.chatDe(ADMIN) : null
    if (!chat) { await enviar(ADMIN, texto, { tipo: 'reporte' }); return }
    const prev = _avisosTg.get(clave)
    if (prev && prev.chatId === chat && await TG.tgEditar(chat, prev.msgId, texto, botones)) return
    const msgId = await TG.tgEnviarBotones(chat, texto, botones)
    if (msgId) _avisosTg.set(clave, { chatId: chat, msgId })
  } catch (e) { log('aviso dinamico:', String(e.message || e)) }
}
// el aviso pasa a verde y se suelta la clave: la proxima caida vuelve a sonar
async function avisoResuelto(clave, texto) {
  const prev = _avisosTg.get(clave)
  if (!prev) return
  _avisosTg.delete(clave)
  try { await TG.tgEditar(prev.chatId, prev.msgId, texto, null) } catch {}
}

// re-SONAR un aviso: mensaje nuevo (Telegram notifica) y el anterior SE BORRA.
// En el chat siempre vive una sola copia de cada tablero — con campana cuando
// hace falta, sin cementerio de versiones viejas arriba.
async function avisoSonoro(clave, texto, botones) {
  const prev = _avisosTg.get(clave)
  _avisosTg.delete(clave)
  await avisoDinamico(clave, texto, botones)
  if (prev) TG.tgBorrar(prev.chatId, prev.msgId).catch(() => {})
}

// ---------- PANEL DE CONTROL (/control) ----------
// Un mensaje con los interruptores del bot, que muestra el estado y cambia al
// tocarlo. NO pasa por avisoDinamico: el dueño lo pidio, se muestra siempre —
// hasta con los avisos apagados (es justo como se vuelven a prender).
async function panelControl(chatId, msgId) {
  const [leads, botOn, avisos, reint, { data: ses }] = await Promise.all([
    flag('ia_activa'), flag('bot_activo'), avisosOn(), reintentosOn(),
    supabase.from('wa_sessions').select('label, estado, phone').eq('activo', true),
  ])
  const enPausa = !leads || !botOn
  const lineas = [
    '⚙️ *CONTROL DEL BOT* · ' + horaLima(),
    '',
    !botOn
      ? '⏸ *Bot: APAGADO desde el panel web* (interruptor BOT) — ignora todo lo que entra. Se prende desde el panel o con el botón de abajo.'
      : enPausa
        ? '⏸ *Bot: EN PAUSA* — no responde a leads; los que escriban se guardan en el Kanban en silencio.'
        : '▶️ *Bot: ATENDIENDO* — responde a los leads con el flujo del panel.',
    avisos
      ? '🔔 *Avisos: ENCENDIDOS* — "' + (MODO_API ? 'SISTEMA EN PIE' : 'EN LÍNEA') + '" cada 30 min, alarmas y tablero de leads.'
      : '🔕 *Avisos: APAGADOS* — Telegram en silencio. Ojo: si el bot se cae, no te vas a enterar.',
    reint
      ? '🔄 *Reintentos: ENCENDIDOS* — si WhatsApp se cae, insiste solo (60 s y cada 30 min).'
      : '⏹ *Reintentos: APAGADOS* — si WhatsApp se cae, se queda caído hasta que los prendas.',
    '',
    // en MODO_API el número vive en Meta: no hay sesión que mostrar
    ...(MODO_API ? [] : (ses || []).map(x => '📱 ' + (x.estado === 'conectado' ? '🟢' : '🔴') + ' ' + (x.label || 'PRINCIPAL')
      + (x.phone ? ' +' + x.phone : '') + (x.estado === 'conectado' ? ' conectado' : ' — ' + x.estado))),
    '',
    '_Toca un botón para cambiarlo. Este mensaje se actualiza solo._',
  ]
  const botones = [
    [enPausa ? { t: '▶️ Reanudar el bot', d: 'ctl:reanudar' } : { t: '⏸ Pausar el bot', d: 'ctl:pausar' }],
    [avisos ? { t: '🔕 Apagar avisos', d: 'ctl:avisos_off' } : { t: '🔔 Prender avisos', d: 'ctl:avisos_on' },
     reint ? { t: '⏹ Apagar reintentos', d: 'ctl:reint_off' } : { t: '🔄 Prender reintentos', d: 'ctl:reint_on' }],
    [{ t: '📊 Estado ahora', d: 'ctl:estado' }],
  ]
  const texto = lineas.join('\n')
  if (msgId && await TG.tgEditar(chatId, msgId, texto, botones)) return
  const prev = _avisosTg.get('control')
  const nuevo = await TG.tgEnviarBotones(chatId, texto, botones)
  if (nuevo) {
    _avisosTg.set('control', { chatId, msgId: nuevo })
    if (prev && prev.chatId === chatId) TG.tgBorrar(prev.chatId, prev.msgId).catch(() => {})
  }
}

// ---------- CAMPAÑAS (sql/72): atribucion + seguimiento automatico ----------
// La campaña se configura en el panel (Campañas). Aqui viven las dos piezas
// que corren solas:
//  · campanaPorMensaje: ¿el primer mensaje del lead trae la frase clave de una
//    campaña ACTIVA del proyecto? -> el lead nace etiquetado con ella.
//  · seguirCampanas: cada 10 min, a los leads de campañas activas que siguen
//    en 'nuevo' (nadie los trabajo) les manda el mensaje del dia que toque,
//    dentro del horario de la campaña. Un mensaje por ventana, nunca dos
//    seguidos sin respuesta; si el lead contesta, se detiene (ver
//    respondioSeguimiento) y pasa al tablero como "espera a una persona".
async function campanaPorMensaje(projectId, texto) {
  try {
    const t = String(texto || '').toLowerCase()
    if (!t) return null
    let q = supabase.from('campaigns').select('id, name, keyword, project_id').eq('status', 'activa')
    if (projectId) q = q.eq('project_id', projectId)
    const { data, error } = await q
    if (error || !data?.length) return null
    return data.find(c => c.keyword && t.includes(String(c.keyword).toLowerCase())) || null
  } catch { return null }
}

// La cuenta puede iniciar 250 conversaciones al día y cobranza usa las mismas: el
// seguimiento nunca toma más de 60.
const TOPE_SEGUIMIENTO = 60
const _segFallo = new Map(), _sinPlantilla = new Set()
async function topeSeguimiento() {
  const { count, error } = await supabase.from('leads').select('id', { count: 'exact', head: true }).gte('followup_at', new Date(Date.now() - 86400000).toISOString())
  return !!error || (count || 0) >= TOPE_SEGUIMIENTO
}
function avisarSinPlantilla(c, paso) {
  const k = c.id + ':' + paso
  if (_sinPlantilla.has(k)) return
  _sinPlantilla.add(k); log('CAMPAÑA', c.name, ': el mensaje', paso, 'no tiene plantilla y ya pasaron 24 h; no se envía')
}

async function seguirCampanas() {
  if (!(await flag('bot_activo')) || !(await flag('ia_activa'))) return
  const { data: camps, error } = await supabase.from('campaigns').select('*').eq('status', 'activa')
  if (error || !camps?.length) return      // sin tabla (sql/72 sin correr) o sin campañas: nada que hacer
  const ahoraLima = new Date(Date.now() - 5 * 3600 * 1000)
  const hhmm = ahoraLima.toISOString().slice(11, 16)
  for (const c of camps) {
    const seq = Array.isArray(c.sequence) ? c.sequence.filter(s => s && s.texto).sort((a, b) => Number(a.dia) - Number(b.dia)) : []
    if (!seq.length) continue
    if (hhmm < (c.attend_from || '08:00') || hhmm >= (c.attend_to || '20:00')) continue   // fuera de horario
    const { data: leads } = await supabase.from('leads')
      .select('id, phone, full_name, status, created_at, followup_step, followup_at, replied_followup_at, project_id, optin_whatsapp')
      .eq('campaign_id', c.id).eq('status', 'nuevo').is('replied_followup_at', null).lt('followup_step', seq.length).order('created_at', { ascending: false }).limit(200)
    if (!leads?.length) continue
    const { data: proy } = await supabase.from('projects').select('*').eq('id', c.project_id).maybeSingle()
    for (const l of leads) {
      try {
        const paso = seq[l.followup_step]
        if (Date.now() - (_segFallo.get(l.id) || 0) < 6 * 3600 * 1000) continue   // Meta lo rechazó: no insistir cada 10 min
        if (SEG.tocaPaso({ lead: l, paso }).por) continue          // barato primero: sin mirar el chat
        const { data: conv } = await supabase.from('whatsapp_conversations').select('id, modo, wa_jid').ilike('phone', '%' + String(l.phone).slice(-9) + '%').order('last_message_at', { ascending: false }).limit(1)
        const { data: ult } = conv?.[0] ? await supabase.from('whatsapp_messages').select('created_at').eq('conversation_id', conv[0].id).eq('direction', 'in').order('created_at', { ascending: false }).limit(1) : { data: [] }
        // ¿lo atiende una persona, es domingo, conversó hace poco? (reglas en seguimiento_ventas.js)
        const t = SEG.tocaPaso({ lead: l, paso, ultimoEntrante: ult?.[0]?.created_at, modo: conv?.[0]?.modo })
        if (!t.toca) continue
        if (await topeSeguimiento()) { log('CAMPAÑA: tope de seguimientos del día'); return }
        const ses = [...SESSIONS.values()].find(x => x.sock && x.row?.project_id === c.project_id) || sesCorporativa()
        if (!ses?.sock) continue
        const jid = conv?.[0]?.wa_jid || jidDe(l.phone)
        let texto = rellenar(String(paso.texto).replace(/\{proyecto\}/gi, proy?.name || ''), l, proy), ok
        if (MODO_API && !t.ventana) {
          // pasadas 24 h Meta solo deja pasar una plantilla aprobada; sin ella, no se intenta
          const p = SEG.plantilla(paso.plantilla)
          if (!p) { avisarSinPlantilla(c, l.followup_step + 1); continue }
          const params = p.variables.length ? await VIA.cuentaDeEjemplo(c.project_id) : []
          if (!params) { log('CAMPAÑA', c.name, ': no hay lote para la cuenta del seguimiento'); continue }
          const foto = p.media ? ((parseFlowRaw(proy) || {}).media_lib || []).find(m => String(m.id) === p.media)?.url : null
          if (p.media && !foto) { log('CAMPAÑA', c.name, ': falta la foto de', p.nombre); continue }
          texto = SEG.comoTexto(p, params)
          ok = (await plantillaInterna(l.phone, p.nombre, params, { tipo: 'lead_flujo', registro: texto, imagen: foto, lead_id: l.id })).ok
        } else ok = await enviar(jid, texto, { tipo: 'lead_flujo', lead_id: l.id, ses })
        if (!ok) { _segFallo.set(l.id, Date.now()); continue }
        await supabase.from('leads').update({ followup_step: l.followup_step + 1, followup_at: new Date().toISOString() }).eq('id', l.id)
        await supabase.from('lead_activities').insert({ lead_id: l.id, note: ('SEGUIMIENTO AUTOMÁTICO ' + (l.followup_step + 1) + ' (' + c.name + ', día ' + paso.dia + '): ' + texto).slice(0, 500) }).then(() => {}, () => {})
        log('CAMPAÑA', c.name, '→ seguimiento', l.followup_step + 1, 'a', l.phone)
      } catch (e) { log('seguimiento campaña:', String(e.message || e)) }
    }
  }
}
setInterval(() => { seguirCampanas().catch(e => log('seguirCampanas:', String(e.message || e))) }, 10 * 60000)

// ---------- APROBACION DE GASTOS (sql/73 + sql/74): avisos ----------
// La solicitud y las firmas viven en el panel. Aqui solo se AVISA, para que
// nadie tenga que acordarse de revisar. El orden de los avisos es el orden de
// las firmas — avisarle al socio antes de tiempo seria pedirle que apruebe algo
// que todavia no firmo quien lo pidio:
//  · a quien tiene que firmar la solicitud, cuando la secretaria la registra
//  · a los socios asignados al proyecto, cuando esa primera firma ya esta y el
//    proyecto exige la suya (projects.expense_approval)
//  · a quien la pidio, cuando el socio la aprueba o la rechaza
// enviar() la manda por Telegram si la persona lo tiene vinculado, si no por
// WhatsApp. El numero del socio esta registrado como 'desactivado': recibe
// avisos internos pero si escribe no se le responde como a un lead.
async function avisarAprobaciones() {
  // PANEL_URL en el .env solo si el panel cambia de direccion (sin barra final)
  const panel = (process.env.PANEL_URL || 'https://panel.urbisgroupinmobiliaria.com') + '/gastos'
  const sol = g => g.request_number ? 'SOL-' + String(g.request_number).padStart(5, '0') : ''
  const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })
  const dig = t => String(t || '').replace(/\D/g, '')

  // 0-1) quien pide y los socios: aviso apenas se registra, "ya puedes firmar" cuando
  // firma quien la pidió, y recordatorio por Telegram (cada 2 h de día si algo lleva más
  // de 24 h, si no cada 4 h) hasta que firmen; a los socios también por WhatsApp con
  // plantilla, y resumen diario al dueño y a quien pidió (avisos_firma.js, sql/135; 19 dic)
  await AVISOS_FIRMA.tick().catch(e => log('avisos de firma:', String(e.message || e)))
  // cartas de cobranza (sql/155): a la socia, las que tiene por firmar; a quien la creó, que ya está firmada
  await AVISOS_CARTAS.tick().catch(e => log('avisos de cartas:', String(e.message || e)))
  // vendedores: llegó la hora de un recordatorio, les asignaron leads o toca el resumen de las 8 (sql/191)
  await AVISOS_VENDEDORES.tick().catch(e => log('avisos a vendedores:', String(e.message || e)))
  // libro de reclamaciones: hoja nueva → Telegram al dueño (sql/230)
  await AVISOS_RECLAMOS.tick().catch(e => log('avisos del libro de reclamaciones:', String(e.message || e)))
  // vendedor registrado con el QR → Telegram al dueño (sql/284)
  await AVISOS_REGISTROS.tick().catch(e => log('avisos de registro de vendedores:', String(e.message || e)))

  // 2) decisiones -> a quien pidio el gasto (su Telegram/WhatsApp de seguimiento)
  const { data: dec } = await supabase.from('expenses')
    .select('id, request_number, amount, recipient, registered_by, approved_at, approved_name, approval_code, rejected_at, rejected_reason, project:projects(name)')
    .or('approved_at.not.is.null,rejected_at.not.is.null').is('decision_notified_at', null).limit(20)
  for (const g of (dec || [])) {
    let tel = ''
    if (g.registered_by) {
      const { data: sec } = await supabase.from('secretaries').select('phone').eq('user_id', g.registered_by).limit(1)
      tel = dig(sec?.[0]?.phone)
      if (!tel) {
        const { data: pr } = await supabase.from('profiles').select('phone').eq('id', g.registered_by).maybeSingle()
        tel = dig(pr?.phone)
      }
    }
    const cab = (g.project?.name || '') + ' · ' + sol(g) + '\n' + soles(g.amount) + ' → ' + (g.recipient || '-')
    const txt = g.approved_at
      ? '✅ *GASTO APROBADO*\n' + cab + '\nFirmó: ' + (g.approved_name || '-') + ' · código ' + (g.approval_code || '-')
        + '\n\nYa se puede entregar el dinero y confirmar el pago.'
      : '✖ *GASTO RECHAZADO*\n' + cab + '\nMotivo: ' + (g.rejected_reason || '-')
        + '\n\nCorrígelo con "editar" en el panel: al guardarlo vuelve al socio. ' + panel
    if (tel.length >= 11) await enviar(tel, txt, { tipo: 'aviso_admin' })
    else if (ADMIN) await enviar(ADMIN, txt, { tipo: 'aviso_admin' })
    await supabase.from('expenses').update({ decision_notified_at: new Date().toISOString() }).eq('id', g.id)
  }
}
setInterval(() => { avisarAprobaciones().catch(e => log('avisarAprobaciones:', String(e.message || e))) }, 60000)

// ---------- CODIGO PARA FIRMAR (sql/85) ----------
// Firmar un gasto pide, ademas de la contraseña, un codigo de 6 digitos que
// llega al celular de esa persona: asi no basta con saber la contraseña, hay que
// tener el telefono. El panel crea el codigo en firma_codigos y ESTE proceso lo
// entrega — Telegram si lo tiene vinculado, WhatsApp si no. La copia en claro se
// borra apenas sale: en la base queda solo su huella.
async function enviarCodigosFirma() {
  // carta_id: los códigos para firmar las cartas de cobranza (sql/155). Sin sql/155
  // la columna no existe: se piden sin ella, como antes.
  const pedir = cols => supabase.from('firma_codigos').select(cols)
    .is('enviado_at', null).not('codigo_plano', 'is', null)
    .gt('expira_at', new Date().toISOString()).limit(10)
  let { data: pend, error: ePend } = await pedir('id, expense_id, carta_id, accion, codigo_plano, destino')
  if (ePend) ({ data: pend } = await pedir('id, expense_id, accion, codigo_plano, destino'))
  for (const c of (pend || [])) {
    const dig = String(c.destino || '').replace(/\D/g, '')
    let detalle
    if (c.carta_id) {
      const { data: k } = await supabase.from('cartas')
        .select('numero, sale:sales(client:clients!sales_client_id_fkey(full_name), lot:lots(mz, lt))').eq('id', c.carta_id).maybeSingle()
      detalle = ['Carta de cobranza N° ' + (k?.numero || ''), k?.sale?.lot ? 'lote ' + k.sale.lot.mz + '-' + k.sale.lot.lt : '', k?.sale?.client?.full_name]
        .filter(Boolean).join(' · ') + '\nFirma de la socia'
    } else {
      const { data: g } = await supabase.from('expenses')
        .select('request_number, amount, recipient').eq('id', c.expense_id).maybeSingle()
      const sol = g?.request_number ? 'SOL-' + String(g.request_number).padStart(5, '0') : ''
      detalle = [sol, soles(g?.amount || 0), g?.recipient].filter(Boolean).join(' · ')
        + '\n' + (c.accion === 'aprobacion' ? 'Aprobación del socio' : 'Firma de quien pide el gasto')
    }
    const texto = '🔐 *Código para firmar*\n\n*' + c.codigo_plano + '*\n\n' + detalle
      + '\n\nVence en 5 minutos y sirve una sola vez. *No se lo pases a nadie.*'
    let por = null, err = null
    try {
      const chat = (TGREG && dig) ? await TGREG.chatDe(dig) : null
      if (chat) { por = (await TG.tgEnviar(chat, texto)) ? 'telegram' : null; if (!por) err = 'Telegram no entrego' }
      else if (dig) { por = (await enviar(dig, texto, { tipo: 'codigo_firma', registro: texto.replace(c.codigo_plano, '••••••') })) ? 'whatsapp' : null; if (!por) err = 'WhatsApp no entrego' }
      else err = 'sin celular registrado'
    } catch (e) { err = String(e.message || e).slice(0, 200) }
    await supabase.from('firma_codigos').update({
      enviado_at: por ? new Date().toISOString() : null,
      enviado_por: por, error: err,
      codigo_plano: por ? null : c.codigo_plano,   // si no salio, se reintenta hasta que venza
    }).eq('id', c.id)
    log(por ? 'CODIGO FIRMA ✔ por ' + por + ' a ' + dig : 'CODIGO FIRMA ✗ ' + err + ' a ' + dig)
  }
}
setInterval(() => { enviarCodigosFirma().catch(e => log('enviarCodigosFirma:', String(e.message || e))) }, 5000)
// comprobantes de pago que el panel pidió leer (la socia espera en pantalla: cada 3 s)
setInterval(() => { LECTOR.procesar().catch(e => log('lector comprobantes:', String(e.message || e))) }, 3000)
// DNI que el panel pidió leer (la secretaria espera con el formulario abierto: cada 2 s)
setInterval(() => { LECTOR_DNI.procesar().catch(e => log('lector dni:', String(e.message || e))) }, 2000)
setInterval(() => { LECTOR_BOLETAS.procesar().catch(e => log('lector boletas:', String(e.message || e))) }, 5000)
// el voucher se lee mientras la secretaria espera: se mira seguido
setInterval(() => { LECTOR_VOUCHERS.procesar().catch(e => log('lector vouchers:', String(e.message || e))) }, 1500)
setInterval(() => { LECTOR_VOUCHERS.enviarAprobaciones().catch(e => log('aprobaciones voucher:', String(e.message || e))) }, 5000)
// DNI / RUC que el panel pidió consultar (la secretaria espera con el formulario abierto: cada 1,5 s)
setInterval(() => { CONSULTA_DOC.procesar().catch(e => log('consulta doc:', String(e.message || e))) }, 1500)
// comprobantes que el panel pidió emitir (la secretaria espera con la ficha abierta: cada 4 s)
setInterval(() => { FACT.procesar().catch(e => log('facturador:', String(e.message || e))) }, 4000)
// lo que SUNAT contesta en diferido: resumen diario de boletas, bajas y sus tickets
setInterval(() => { FACT.diferidos().catch(e => log('facturador (diferidos):', String(e.message || e))) }, 10 * 60000)

// El lead contesto DESPUES de un seguimiento automatico: se corta la secuencia,
// se marca la respuesta, se avisa al asesor y sube al tablero como urgente.
// atiende: 'agente' (el agente de ventas sigue el chat: no se llama al asesor), 'persona'
// (chat tomado por alguien del equipo: aquí no se escribe nada) o vacío (bot terminado).
async function respondioSeguimiento(ses, phone, lead, corto, atiende = '') {
  try {
    if (!lead || !lead.campaign_id || !(lead.followup_step > 0) || lead.replied_followup_at) return false
    const ahora = new Date().toISOString()
    if (SEG.esRechazo(corto)) {
      await supabase.from('leads').update({ replied_followup_at: ahora, status: 'perdido', temperature: 'frio', lost_reason: 'NO LE INTERESA (RESPONDIÓ AL SEGUIMIENTO)', optin_whatsapp: false }).eq('id', lead.id)
      if (atiende !== 'persona') await enviar(jidDe(phone), 'Gracias por avisarnos. No le volveremos a escribir. Si más adelante necesita algo, por aquí lo atendemos.', { tipo: 'lead_flujo', lead_id: lead.id, ses })
      log('CAMPAÑA: lead', phone, 'pidió no seguir')
      return 'rechazo'
    }
    if (atiende === 'agente') {
      await supabase.from('leads').update({ replied_followup_at: ahora, status: 'contactado', temperature: 'tibio' }).eq('id', lead.id)
      log('CAMPAÑA: lead', phone, 'respondió al seguimiento; sigue el agente')
      return true
    }
    await supabase.from('leads').update({ replied_followup_at: new Date().toISOString(), status: 'negociacion', temperature: 'caliente' }).eq('id', lead.id)
    const { data: l2 } = await supabase.from('leads').select('full_name, project:projects(name, lead_notify_phone)').eq('id', lead.id).maybeSingle()
    const msj = '🔁 *RESPONDIÓ AL SEGUIMIENTO*\nProyecto: ' + (l2?.project?.name || '-') + '\nNombre: ' + (l2?.full_name || '-') + '\nTel: ' + phone + '\nDijo: "' + String(corto || '').slice(0, 120) + '"\n\n→ Está en el KANBAN, escríbele ahora.'
    const asesor = String(l2?.project?.lead_notify_phone || '').replace(/\D/g, '')
    if (asesor.length >= 9 && (!ADMIN || asesor.slice(-9) !== ADMIN.slice(-9))) await enviar(asesor, msj, { tipo: 'aviso_admin' })
    await tableroLeads(phone, { estado: 'asesor', nombre: l2?.full_name || '', proyecto: l2?.project?.name || '' }, msj)
    log('CAMPAÑA: lead', phone, 'respondió al seguimiento')
    return true
  } catch (e) { log('respondioSeguimiento:', String(e.message || e)); return false }
}

// ---------- TABLERO DE LEADS DEL DIA ----------
// Antes cada lead nuevo, cada "pide asesor" y cada "dejo de responder" era un
// mensaje mas al admin: un dia movido enterraba el Telegram. Ahora es UN solo
// mensaje que se edita con la lista del dia. Los leads nuevos se acumulan en
// silencio; cuando alguien PIDE HUMANO el tablero se re-publica para que SUENE
// (hay un cliente esperando). El asesor del proyecto y las copias siguen
// recibiendo su aviso individual: ellos solo ven lo suyo.
const _leadsHoy = { dia: '', items: new Map() }   // phone -> { nombre, proyecto, estado, hora }
const ICONO_LEAD = { nuevo: '🆕', asesor: '🙋', sin_respuesta: '⏳' }
async function tableroLeads(phone, datos, fallback) {
  if (!ADMIN) return
  const chat = TGREG ? await TGREG.chatDe(ADMIN).catch(() => null) : null
  // sin Telegram vinculado no hay tablero editable: va el aviso clasico y punto
  if (!chat) { if (fallback) await enviar(ADMIN, fallback, { tipo: 'aviso_admin' }); return }
  const dia = new Date().toLocaleDateString('es-PE', { timeZone: 'America/Lima' })
  if (_leadsHoy.dia !== dia) { _leadsHoy.dia = dia; _leadsHoy.items.clear(); _avisosTg.delete('leads') }
  const prev = _leadsHoy.items.get(phone) || {}
  _leadsHoy.items.set(phone, { ...prev, ...datos, hora: horaLima() })
  // la lista del dia entera, con lo URGENTE arriba: primero los que esperan a
  // una persona (eso es lo que hay que ver de un vistazo), debajo los que van
  // bien con el bot. Dentro de cada grupo, el mas reciente primero.
  const fila = ([tel, x]) =>
    (ICONO_LEAD[x.estado] || '•') + ' '
    + (x.nombre && x.nombre !== 'POR CONFIRMAR' ? '*' + x.nombre + '* · ' : '')
    + '+' + tel + (x.proyecto ? ' · ' + x.proyecto : '') + ' · ' + x.hora
    + (x.estado === 'asesor' ? ' — *PIDE ASESOR*' : x.estado === 'sin_respuesta' ? ' — dejó de responder' : '')
  const todos = [..._leadsHoy.items.entries()].reverse()
  const urgentes = todos.filter(([, x]) => x.estado !== 'nuevo').map(fila)
  const conBot = todos.filter(([, x]) => x.estado === 'nuevo').map(fila)
  const diaBonito = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', timeZone: 'America/Lima' })
  const partes = ['📋 *LEADS DE HOY* — ' + diaBonito + ' · ' + _leadsHoy.items.size + (_leadsHoy.items.size === 1 ? ' lead' : ' leads')]
  if (urgentes.length) partes.push('', '🚨 *ESPERAN A UNA PERSONA*', ...urgentes.slice(0, 10))
  if (conBot.length) {
    partes.push('', '🤖 *CON EL BOT*', ...conBot.slice(0, 10))
    if (conBot.length > 10) partes.push('… y ' + (conBot.length - 10) + ' más')
  }
  partes.push('', 'Actualizado ' + horaLima() + ' — este mensaje se actualiza solo.')
  const texto = partes.join('\n')
  const botones = [[{ t: '📊 Abrir el Kanban de leads', url: (process.env.PANEL_URL || 'https://panel.urbisgroupinmobiliaria.com') + '/leads' }]]
  // leads nuevos: el MISMO mensaje se edita en silencio. Alguien pide humano:
  // el tablero re-suena (y la copia anterior se borra — un solo tablero siempre).
  if (datos.estado === 'asesor' || datos.estado === 'sin_respuesta') await avisoSonoro('leads', texto, botones)
  else await avisoDinamico('leads', texto, botones)
}

async function avisarRevinculacion(row, code, motivo) {
  try {
    if (!ADMIN) return
    const k = String(row.id || row.label || 'principal')
    _avisoRelink.set(k, Date.now())
    await avisoSonoro('wa:' + k, [
      '🔴 *WHATSAPP CAÍDO — HAY QUE RE-VINCULAR*',
      (row.label || 'PRINCIPAL') + (row.phone ? ' +' + row.phone : ''),
      '',
      'Motivo: ' + motivo + ' (código ' + code + ') · ' + horaLima() + '.',
      '',
      'Este número *no recibe ni envía nada* hasta re-vincular.',
      'Panel → *Proyectos* → ficha del proyecto → *VINCULAR*, y escanea el QR con ese celular.',
      '',
      'Mientras siga caído lo repito cada 6 h. Sigo probando solo cada 30 min.',
    ].join('\n'), [[{ t: '🔄 Reintentar sin QR', d: 'wa_retry:' + k }, { t: '🔕 Silenciar 12 h', d: 'wa_mute:' + k }]])
  } catch (e) { log('aviso re-vinculacion:', String(e.message || e)) }
}

// ---------- VIGILANCIA: MENSAJES SIN RESPONDER ----------
// El latido dice "sigo prendido", y eso tiene un punto ciego enorme: hoy el bot
// estuvo vivo, conectado y con latido verde, pero mudo por el tope diario. Nadie
// se entero hasta que un humano lo noto.
// Esto vigila el SINTOMA, que es lo unico que importa: si a un cliente le
// contestamos o no. Cada minuto busca mensajes de hace mas de 2 minutos que
// quedaron sin respuesta y avisa AL ADMIN con el numero y el texto.
async function vigilarSinRespuesta() {
  if (!ADMIN) return
  // 29 oct 2026: en MODO_API el agente va por Meta y no se cae; esta alarma ya
  // solo daba sustos (el dueño la pidió fuera).
  if (MODO_API) return
  // bot APAGADO A PROPOSITO (interruptores del panel): los chats sin respuesta
  // son lo esperado — los atiende una persona. Gritar "no responde" seria
  // regañar al dueño por su propia decision.
  if (!(await flag('bot_activo')) || !(await flag('ia_activa'))) return
  const ahora = Date.now()
  const desde = new Date(ahora - 20 * 60000).toISOString()   // no se mira mas atras de 20 min
  const hasta = new Date(ahora - 2 * 60000).toISOString()    // tiene que llevar 2 min esperando
  const { data: entrantes } = await supabase.from('whatsapp_messages')
    .select('created_at, body, conv:whatsapp_conversations!inner(phone, modo, flow_state, lead_id, wa_jid)')
    .eq('direction', 'in').gte('created_at', desde).lte('created_at', hasta)
    .order('created_at', { ascending: false }).limit(60)
  if (!entrantes?.length) {
    // no hay nada esperando: si habia alarma abierta, ese mismo mensaje pasa a verde
    await avisoResuelto('sin_respuesta', '🟢 *TODOS LOS CHATS ATENDIDOS* · ' + horaLima())
    return
  }

  const vistos = new Set()
  const mudos = []
  for (const m of entrantes) {
    const tel = String(m.conv?.phone || '')
    if (!tel || vistos.has(tel)) continue        // solo el ultimo mensaje de cada chat
    vistos.add(tel)
    if (m.conv?.modo === 'humano' || m.conv?.flow_state === 'humano') continue   // lo atiende una persona
    if (ADMIN && tel.slice(-9) === ADMIN.slice(-9)) continue                      // pruebas del propio admin
    const tnum = await tipoNumero(tel)
    if (['secretaria', 'gerencia', 'desactivado', 'silencio'].includes(tnum || '')) continue
    // ¿Salió algo para esa persona DESPUÉS de que escribió? Hay que mirar sus DOS
    // identidades: si la conversación viene por LID, la respuesta queda guardada
    // bajo ese identificador y no bajo el teléfono. Sin esto la alarma gritaría
    // "no responde" en cada chat con LID, que es justo lo contrario de lo que pasa.
    const suyos = new Set([tel.replace(/\D/g, '')])
    const lid = String(m.conv?.wa_jid || '')
    if (lid.endsWith('@lid')) suyos.add(lid.split('@')[0].replace(/\D/g, ''))
    let contestado = false
    for (const quien of suyos) {
      const { count } = await supabase.from('scheduled_messages')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_phone', quien).eq('status', 'enviado').gt('sent_at', m.created_at)
      if (count) { contestado = true; break }
    }
    if (contestado) continue
    const min = Math.round((ahora - new Date(m.created_at).getTime()) / 60000)
    mudos.push('• +' + tel + ' (hace ' + min + ' min): "' + String(m.body || '[archivo]').slice(0, 60) + '"')
  }
  if (!mudos.length) {
    await avisoResuelto('sin_respuesta', '🟢 *TODOS LOS CHATS ATENDIDOS* · ' + horaLima())
    return
  }
  // UN solo mensaje que se edita con la foto actual. Antes era un mensaje nuevo
  // cada 30 min por chat: en una caida larga, el Telegram se llenaba de copias.
  // El primer aviso suena; las actualizaciones son silenciosas; al resolverse,
  // el mismo mensaje pasa a verde.
  await avisoDinamico('sin_respuesta', ['🚨 *EL BOT NO ESTÁ RESPONDIENDO*', '',
    'Escribieron y siguen sin respuesta:', ...mudos, '',
    'Actualizado ' + horaLima() + ' (se actualiza solo cada minuto).'].join('\n'),
    [[{ t: '🔄 Revisar ahora', d: 'sr_check' }]])
  log('ALARMA: ' + mudos.length + ' chat(s) sin respuesta')
}

// ---------- UNIFICAR CONVERSACIONES PARTIDAS (/unificar) ----------
// WhatsApp esta migrando de numeros a LID. Las conversaciones que se partieron
// ANTES del arreglo siguen partidas: la misma persona figura dos veces, el chat
// se corta en una y sigue en la otra, y para hacer seguimiento eso es inservible.
// Esto las junta: le pregunta a WhatsApp el LID de cada numero, y si existe una
// conversacion creada con ese LID como si fuera un telefono, se le pasan los
// mensajes y el lead a la de verdad, y la fantasma se elimina.
async function unificarConversaciones(avisar) {
  const ses = [...SESSIONS.values()].find(x => x.sock)
  if (!ses) { await avisar('⚠️ No hay ninguna sesión de WhatsApp conectada.'); return }
  const { data: convs } = await supabase.from('whatsapp_conversations')
    .select('id, phone, wa_jid, lead_id').order('last_message_at', { ascending: false })
  const reales = (convs || []).filter(c => /^\d{9,12}$/.test(String(c.phone || '')))
  const porLid = new Map()
  for (const c of (convs || [])) if (/^\d{13,}$/.test(String(c.phone || ''))) porLid.set(String(c.phone), c)
  await avisar('🔍 Revisando ' + reales.length + ' números contra ' + porLid.size + ' conversaciones con identificador…')

  let unidas = 0, mensajes = 0, sinPar = 0
  for (const c of reales) {
    let lid = String(c.wa_jid || '').endsWith('@lid') ? telDeJid(c.wa_jid) : null
    if (!lid) {
      try {
        const r = await ses.sock.onWhatsApp(c.phone + '@s.whatsapp.net')
        lid = r && r[0] && r[0].lid ? telDeJid(r[0].lid) : null
        if (lid) await supabase.from('whatsapp_conversations').update({ wa_jid: lid + '@lid' }).eq('id', c.id).then(() => {}, () => {})
      } catch { sinPar++; continue }
      await espera(250)   // sin apuro: consultar de golpe cientos de numeros irrita a WhatsApp
    }
    if (!lid) { sinPar++; continue }
    const fantasma = porLid.get(lid)
    if (!fantasma || fantasma.id === c.id) continue

    // los mensajes del fantasma pasan a la conversacion buena
    const { data: movidos } = await supabase.from('whatsapp_messages')
      .update({ conversation_id: c.id }).eq('conversation_id', fantasma.id).select('id')
    mensajes += (movidos || []).length
    // el lead: si la buena no tiene, hereda el del fantasma; si tiene, el otro se marca perdido
    if (fantasma.lead_id && !c.lead_id) {
      await supabase.from('whatsapp_conversations').update({ lead_id: fantasma.lead_id }).eq('id', c.id).then(() => {}, () => {})
    } else if (fantasma.lead_id) {
      await supabase.from('leads').update({ status: 'perdido' }).eq('id', fantasma.lead_id).then(() => {}, () => {})
      await supabase.from('lead_activities').insert({ lead_id: fantasma.lead_id, note: 'DUPLICADO POR IDENTIFICADOR DE WHATSAPP. EL BUENO ES +' + c.phone }).then(() => {}, () => {})
    }
    await supabase.from('whatsapp_conversations').delete().eq('id', fantasma.id)
    unidas++
    log('UNIFICADA:', fantasma.phone, '->', c.phone)
  }
  await avisar('✅ *LISTO*\n\nConversaciones unidas: *' + unidas + '*\nMensajes recuperados: *' + mensajes + '*'
    + (sinPar ? '\nSin identificador conocido: ' + sinPar : '')
    + '\n\nLas que se unieron ahora se ven como un solo chat.')
}

// ---------- SESION EN VIVO POR TELEGRAM (/vivo) ----------
// Reenvia al admin cada cosa que pasa, segun pasa, por 15 minutos. Se apaga solo
// para no convertirse en una lluvia de mensajes.
let ESPEJO = null   // { chatId, hasta }
function espejo(linea) {
  if (!ESPEJO || Date.now() > ESPEJO.hasta) { ESPEJO = null; return }
  TG.tgEnviar(ESPEJO.chatId, linea).catch(() => {})
}

// ---- BOTONES pulsados en los avisos dinamicos ----
// El boton evita el viaje al panel: "reintentar conexion" hace desde Telegram
// lo mismo que entrar y darle a actualizar, y el propio mensaje cuenta como va.
async function manejarBotonTg(chatId, dato, msgId) {
  if (!TGREG) return
  const phone = await TGREG.telDe(chatId).catch(() => null)
  if (!phone) { await TG.tgEnviar(chatId, '🔒 Primero vincúlate: toca *📱 Compartir mi número*.', TG.BOTON_NUMERO); return }
  const esAdmin = ADMIN && phone.slice(-9) === ADMIN.slice(-9)
  // ✅/❌ del voucher repetido (sql/154): solo el superusuario
  if (dato.startsWith('vap:')) { await LECTOR_VOUCHERS.boton(chatId, dato, msgId, phone); return }
  // ✅/✖ de las tareas nuevas que propuso la IA en el cierre del día (sql/246)
  if (dato.startsWith('tp:')) { await botonPropuesta(chatId, dato, msgId, phone); return }
  // ✅/📅 del acuse de una tarea asignada (sql/247)
  if (dato.startsWith('ta:')) { await botonAcuse(chatId, dato, msgId, phone); return }

  if (dato === 'sr_check') {
    // re-mira los chats sin respuesta AHORA y edita la alarma con la foto fresca
    await vigilarSinRespuesta().catch(e => log('sr_check:', String(e.message || e)))
    return
  }
  const mRetry = dato.match(/^wa_retry:(.+)$/)
  if (mRetry) {
    if (!esAdmin) { await TG.tgEnviar(chatId, '🔒 Ese botón es solo para gerencia.'); return }
    const k = mRetry[1]
    const S = SESSIONS.get(k) || [...SESSIONS.values()].find(x => String(x.row?.id || x.row?.label || 'principal') === k)
    if (S?.sock) {
      _avisosTg.delete('wa:' + k)
      await TG.tgEditar(chatId, msgId, '🟢 *YA ESTABA CONECTADO* — no hacía falta reintentar · ' + horaLima(), null)
      return
    }
    await TG.tgEditar(chatId, msgId, '⏳ *REINTENTANDO LA CONEXIÓN…* · ' + horaLima() + '\nSi conecta, este mensaje se pone 🟢 solo. Si vuelve a caer, aviso.', null)
    let row = S?.row
    if (!row && k !== 'legacy') {
      const r = await supabase.from('wa_sessions').select('*').eq('id', k).maybeSingle().then(x => x.data, () => null)
      row = r || null
    }
    if (!row && k === 'legacy') row = { id: 'legacy', is_corporate: true, label: 'PRINCIPAL', project_id: null, activo: true }
    if (row) iniciarSesion(row).catch(e => log('wa_retry:', String(e.message || e)))
    else await TG.tgEnviar(chatId, '⚠️ No encontré esa sesión. Revísala desde el panel.')
    return
  }
  // ---- interruptores del panel /control ----
  const mCtl = dato.match(/^ctl:(\w+)$/)
  if (mCtl) {
    if (!esAdmin) { await TG.tgEnviar(chatId, '🔒 El control del bot es solo para gerencia.'); return }
    const accion = mCtl[1]
    if (accion === 'pausar')      { await setAjuste('ia_activa', '0'); await setAjuste('avisos_activos', '0'); log('CONTROL: bot EN PAUSA (desde Telegram)') }
    if (accion === 'reanudar')    { await setAjuste('bot_activo', '1'); await setAjuste('ia_activa', '1'); await setAjuste('avisos_activos', '1'); log('CONTROL: bot REANUDADO (desde Telegram)') }
    if (accion === 'avisos_on')   await setAjuste('avisos_activos', '1')
    if (accion === 'avisos_off')  await setAjuste('avisos_activos', '0')
    if (accion === 'reint_on')    await setAjuste('reintentos_activos', '1')
    if (accion === 'reint_off')   await setAjuste('reintentos_activos', '0')
    if (accion === 'estado')      { await latido(undefined, { directo: true }); return }
    await panelControl(chatId, msgId)      // el mismo mensaje muestra el estado nuevo
    return
  }
  const mMute = dato.match(/^wa_mute:(.+)$/)
  if (mMute) {
    if (!esAdmin) { await TG.tgEnviar(chatId, '🔒 Ese botón es solo para gerencia.'); return }
    // corre el reloj del aviso fuerte 12 h hacia adelante; los reintentos
    // silenciosos de cada 30 min siguen — solo se calla la bocina
    _avisoRelink.set(mMute[1], Date.now() + 12 * 3600 * 1000)
    await TG.tgEditar(chatId, msgId, '🔕 *AVISOS SILENCIADOS 12 HORAS* · ' + horaLima() + '\nSigo reintentando cada 30 min; si conecta aviso en verde. Para re-vincular: panel → Proyectos → VINCULAR.', null)
    return
  }
  log('TG: boton desconocido "' + dato + '" de ' + chatId)
}

// ¿De quién es este número en el sistema? Para vincular Telegram: por los últimos 9
// dígitos, en el orden en que importa (Seguimiento primero, porque el pase de lista
// busca a la secretaria por el teléfono guardado). null = no es de nadie del equipo.
async function quienEsNumero(dig) {
  const p9 = String(dig || '').replace(/\D/g, '').slice(-9)
  if (p9.length < 9) return null
  const d = t => String(t || '').replace(/\D/g, '')
  const es = t => d(t).slice(-9) === p9
  const { data: sec } = await supabase.from('secretaries').select('full_name, phone').ilike('phone', `%${p9}%`).limit(1)
  if (sec && sec[0]) return { full_name: sec[0].full_name, phone: d(sec[0].phone), de: 'Seguimiento' }
  if (ADMIN && ADMIN.slice(-9) === p9) return { full_name: 'GERENCIA', phone: ADMIN, de: 'gerencia' }
  // usuarios del panel: celular de firma o de avisos
  const { data: pfs } = await supabase.from('profiles').select('full_name, email, phone, firma_phone, active').or(`firma_phone.ilike.*${p9}*,phone.ilike.*${p9}*`).limit(5)
  const pf = (pfs || []).find(x => x.active !== false)
  if (pf) return { full_name: pf.full_name || pf.email || '', phone: d(es(pf.firma_phone) ? pf.firma_phone : pf.phone), de: 'Usuarios' }
  // asesores que reciben los pases del agente de ventas o los avisos de leads
  const { data: vps } = await supabase.from('ventas_ia_proyectos').select('asesor_nombre, asesor_phone').ilike('asesor_phone', `%${p9}%`).limit(1)
  if (vps && vps[0]) return { full_name: vps[0].asesor_nombre || 'ASESOR', phone: d(vps[0].asesor_phone), de: 'asesor de ventas' }
  const { data: prs } = await supabase.from('projects').select('name, lead_notify_phone').ilike('lead_notify_phone', `%${p9}%`).limit(1)
  if (prs && prs[0]) return { full_name: 'ASESOR', phone: d(prs[0].lead_notify_phone), de: 'asesor de ' + prs[0].name }
  const { data: nums } = await supabase.from('whatsapp_numbers').select('*').ilike('phone', `%${p9}%`).eq('tipo', 'gerencia').limit(1)
  if (nums && nums[0]) return { full_name: nums[0].nombre || nums[0].label || 'GERENCIA', phone: d(nums[0].phone), de: 'gerencia' }
  return null
}

// Vínculos por "/soy <número>" esperando el código que salió por WhatsApp (en memoria:
// duran 5 minutos; si el bot se reinicia, se pide otro). chatId -> { quien, codigo, expira, intentos }
const VINCULOS_PEND = new Map()
const PEDIDOS_VINCULO = new Map()   // chatId -> [ms de cada código pedido]: máximo 3 por hora

async function terminarVinculo(chatId, quien, info, como) {
  const ok = await TGREG.vincular(chatId, quien.phone, info?.nombre)
  log('TG: ' + (ok ? 'vinculado' : 'NO se pudo vincular') + ' +' + quien.phone + ' (' + quien.full_name + ', ' + quien.de + ') al chat ' + chatId + ' con ' + como)
  await TG.tgEnviar(chatId, ok
    ? `✅ ¡Listo, ${String(quien.full_name || '').split(' ')[0] || 'bienvenido'}! Quedaste vinculado con el +${quien.phone}.\n\nDesde ahora te llegan por aquí tus avisos y los códigos para firmar. Escribe *hola* para ver lo que puedes consultar.`
    : '❌ No pude vincularte. Avísale al administrador.', TG.SIN_TECLADO)
}

// manejadores de siempre (checklist de secretarias, comandos de gerencia,
// consultas al sistema). Solo cambia por dónde llega el mensaje.
async function manejarTelegram(chatId, texto, info) {
  // ninguna de estas salidas puede ser muda: si el mensaje entra y no pasa nada,
  // tiene que quedar escrito POR QUE no paso nada
  if (!TGREG) { log('TG: llego un mensaje pero TGREG es null (sin TELEGRAM_BOT_TOKEN al arrancar)'); return }
  const t = texto.trim()
  let phone = null
  try { phone = await TGREG.telDe(chatId) }
  catch (e) { log('TG: no pude leer los vinculos:', String(e.message || e)); return }
  log('TG: chat ' + chatId + ' -> ' + (phone ? 'telefono ' + phone : 'SIN VINCULAR'))

  // ---- vinculación: la persona COMPARTE su número con el botón de Telegram ----
  // Antes bastaba escribir "/soy <número>": cualquiera podía vincular el número de
  // otro, quitarle el vínculo y recibir sus códigos para firmar. El contacto que llega
  // del botón lo confirma Telegram (es el número de la cuenta que escribe).
  if (!phone) {
    const OTRO_NUMERO = '\n\n¿En el sistema figuras con *otro número* que el de tu Telegram (por ejemplo, tu WhatsApp)? Escribe */soy* y ese número, así: */soy 51999888777*. Te mando un código por WhatsApp a ese número para confirmar que es tuyo.'
    const c = info?.contacto
    const mSoy = t.match(/^\/?soy\s+\+?([\d\s-]{9,20})$/i)
    const pend = VINCULOS_PEND.get(chatId)

    // A) el botón: Telegram confirma que el número es de esta cuenta
    if (c) {
      // un contacto reenviado (el de otra persona) trae otro user_id, o ninguno
      if (!c.user_id || String(c.user_id) !== String(info.from_id)) {
        log('TG: vinculación rechazada en chat ' + chatId + ': compartió un número que no es el suyo')
        await TG.tgEnviar(chatId, '❌ Ese no es tu número. Toca el botón *📱 Compartir mi número* para mandar el tuyo.', TG.BOTON_NUMERO)
        return
      }
      const dig = String(c.phone).replace(/\D/g, '')
      const quien = await quienEsNumero(dig)
      if (!quien) {
        log('TG: vinculación rechazada: +' + dig + ' no está en el sistema')
        await TG.tgEnviar(chatId, '❌ Tu número de Telegram +' + dig + ' no está registrado en el sistema.' + OTRO_NUMERO
          + '\n\nSi no figuras con ningún número, pídele al administrador que te agregue (en *Usuarios* o en *Seguimiento*).', TG.BOTON_NUMERO)
        return
      }
      await terminarVinculo(chatId, quien, info, 'botón')
      return
    }

    // B) "/soy <número del sistema>": el código va por WHATSAPP a ese número. Sirve cuando
    //    el Telegram está en otro chip. Sin el WhatsApp de ese número, nadie se vincula.
    if (mSoy) {
      const quien = await quienEsNumero(mSoy[1])
      if (!quien) {
        await TG.tgEnviar(chatId, '❌ El +' + mSoy[1].replace(/\D/g, '') + ' no está registrado en el sistema. Pídele al administrador que te agregue (en *Usuarios* o en *Seguimiento*).', TG.BOTON_NUMERO)
        return
      }
      const pedidos = (PEDIDOS_VINCULO.get(chatId) || []).filter(x => x > Date.now() - 3600e3)
      if (pedidos.length >= 3) { await TG.tgEnviar(chatId, '⏳ Ya pediste 3 códigos en la última hora. Espera un rato y vuelve a intentar.'); return }
      pedidos.push(Date.now()); PEDIDOS_VINCULO.set(chatId, pedidos)
      const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
      const cuenta = info?.nombre ? '«' + info.nombre + '»' : 'sin nombre'
      const salio = await enviar(quien.phone,
        '🔐 *Código para vincular Telegram*\n\n*' + codigo + '*\n\nSe pidió vincular la cuenta de Telegram ' + cuenta + ' a este número. Si fuiste tú, escríbelo en el chat del bot. Si no, ignora este mensaje: sin el código nadie se vincula.\n\nVence en 5 minutos.',
        { tipo: 'aviso_admin', canal: 'whatsapp', registro: '🔐 Código para vincular Telegram (oculto) · pedido por la cuenta ' + cuenta })
      log('TG: código de vínculo para +' + quien.phone + ' pedido desde el chat ' + chatId + ' (' + cuenta + ') → ' + (salio ? 'enviado por WhatsApp' : 'NO salió'))
      if (!salio) {
        await TG.tgEnviar(chatId, '❌ No pude mandarte el código por WhatsApp al •••• ' + quien.phone.slice(-3) + '. Puede que el WhatsApp de la empresa esté desconectado: intenta en unos minutos.')
        return
      }
      VINCULOS_PEND.set(chatId, { quien, codigo, expira: Date.now() + 5 * 60000, intentos: 0 })
      await TG.tgEnviar(chatId, '📲 Te mandé un código por *WhatsApp* al •••• ' + quien.phone.slice(-3) + '.\n\nEscríbelo aquí (son 6 números). Vence en 5 minutos.', TG.SIN_TECLADO)
      return
    }

    // C) el código que llegó por WhatsApp
    if (pend && /^\d{6}$/.test(t.replace(/\s/g, ''))) {
      if (Date.now() > pend.expira) {
        VINCULOS_PEND.delete(chatId)
        await TG.tgEnviar(chatId, '⌛ El código venció. Pide otro escribiendo */soy* y tu número.')
        return
      }
      if (t.replace(/\s/g, '') !== pend.codigo) {
        pend.intentos++
        if (pend.intentos >= 3) {
          VINCULOS_PEND.delete(chatId)
          log('TG: código de vínculo anulado por 3 intentos en el chat ' + chatId)
          await TG.tgEnviar(chatId, '❌ Código incorrecto. Se anuló por seguridad: pide otro escribiendo */soy* y tu número.')
        } else await TG.tgEnviar(chatId, '❌ Código incorrecto. Te queda' + (3 - pend.intentos === 1 ? ' 1 intento.' : 'n ' + (3 - pend.intentos) + ' intentos.'))
        return
      }
      VINCULOS_PEND.delete(chatId)
      await terminarVinculo(chatId, pend.quien, info, 'código por WhatsApp')
      return
    }

    await TG.tgEnviar(chatId, '👋 Hola, soy el asistente interno de *URBIS GROUP*.\n\nPara reconocerte, toca el botón *📱 Compartir mi número* que aparece abajo.' + OTRO_NUMERO, TG.BOTON_NUMERO)
    return
  }

  await supabase.from('telegram_links').update({ last_seen: new Date().toISOString() }).eq('chat_id', chatId).then(() => {}, () => {})
  // A10 (1.3): una foto, PDF o audio es EVIDENCIA de una tarea; el número va en el texto
  // ("3 listo"). Si además trae palabras, el texto sigue su camino y actualiza la tarea.
  if (info?.archivo) {
    const sigue = await adjuntarDesdeTelegram(chatId, phone, t, info.archivo).catch(e => { log('EVIDENCIA TG:', String(e.message || e)); return false })
    if (!sigue) return
  }
  // ---- MANTENIMIENTO desde Telegram: SOLO el admin ----
  // Nace del latido: si el aviso deja de llegar o avisa que un numero se cayo,
  // hay que poder actuar desde el celular, sin abrir una consola. `git pull` y
  // reinicio los hace pm2, que vuelve a levantar el proceso solo.
  // sin la barra, solo el admin: "resumen" o "pausa" de los demás es una consulta o una respuesta
  const esAdmin = ADMIN && String(phone).slice(-9) === ADMIN.slice(-9)
  if (/^\/?(actualizar|reiniciar|estado|vivo|apagar|unificar|control|bot|pausa|resumen)$/i.test(t) && (esAdmin || t.startsWith('/'))) {
    if (!esAdmin) { await TG.tgEnviar(chatId, '🔒 Ese comando es solo para el administrador.'); return }
    const cual = t.replace(/^\//, '').toLowerCase()

    if (cual === 'estado') { await latido(undefined, { directo: true }); return }
    // el resumen del día hasta este momento (el de las 23:30 sale solo)
    if (cual === 'resumen') { await TG.tgEnviar(chatId, await resumenDelDia().catch(e => '⚠️ No pude armar el resumen: ' + String(e.message || e))); return }
    // /control (o /bot, /pausa): los interruptores con botones
    if (cual === 'control' || cual === 'bot' || cual === 'pausa') { await panelControl(chatId); return }

    // SESION EN VIVO: durante 15 minutos se ve pasar todo lo que hace el bot
    if (cual === 'vivo') {
      ESPEJO = { chatId, hasta: Date.now() + 15 * 60000 }
      await TG.tgEnviar(chatId, '👁️ *SESIÓN EN VIVO ENCENDIDA — 15 minutos*\n\nVas a ver cada mensaje que entra (📥), cada uno que sale (📤) y lo que se bloquee (⛔), según pasa.\n\nEscribe */apagar* para cortarla antes.')
      return
    }
    if (cual === 'apagar') {
      ESPEJO = null
      await TG.tgEnviar(chatId, '👁️ Sesión en vivo apagada.')
      return
    }
    if (cual === 'unificar') {
      await unificarConversaciones(txt => TG.tgEnviar(chatId, txt).catch(() => {}))
      return
    }

    await TG.tgEnviar(chatId, cual === 'actualizar'
      ? '⏳ Bajando los cambios y reiniciando… te aviso en unos segundos.'
      : '⏳ Reiniciando el agente…')
    const { exec } = require('node:child_process')
    const cmd = cual === 'actualizar'
      ? 'cd /root/crm && git pull --ff-only 2>&1 | tail -6'
      : 'echo "solo reinicio"'
    exec(cmd, { timeout: 120000 }, async (err, salida) => {
      const detalle = String(salida || err?.message || '').trim().slice(0, 500)
      await TG.tgEnviar(chatId, (err ? '⚠️ Terminó con aviso:' : '✅ Listo:') + '\n```\n' + (detalle || 'sin salida') + '\n```\n'
        + 'Ahora reinicio. Si en 1 minuto no te llega el "EN LÍNEA", entra al droplet: el reinicio falló.')
      // pm2 vuelve a levantar el proceso: salir es la forma limpia de reiniciarse
      setTimeout(() => { log('REINICIO pedido por Telegram (' + cual + ')'); process.exit(0) }, 1500)
    })
    return
  }

  if (/^\/?(desvincular|salir)$/i.test(t)) {
    await TGREG.desvincular(chatId)
    await TG.tgEnviar(chatId, '🔌 Listo, te desvinculé. Cuando quieras volver, toca *📱 Compartir mi número*.', TG.BOTON_NUMERO)
    return
  }
  // ---- misma atención que por WhatsApp, según el tipo de número ----
  const tnum = await tipoNumero(phone)
  const esGerencia = tnum === 'gerencia' || phone === ADMIN || await esGerenciaSeguimiento(phone)

  // 1 dic 2026: el vendedor (rol asesor) ve solo lo suyo, también aquí. Sin este candado podía pedir
  // "cliente X" (DNI y saldo) o "llamadas" (celulares de los prospectos de todos).
  const soloAvisos = esGerencia ? false : await esSoloAvisos(phone)
  if (soloAvisos === 'facturacion') {      // 22 dic 2026: ve solo los proyectos de su socia, y aquí no se filtra por proyecto
    await TG.tgEnviar(chatId, '🔔 Por aquí te llegan tus avisos.\n\nTus lotes, pagos y comprobantes están en el panel: ' + (process.env.PANEL_URL || 'https://panel.urbisgroupinmobiliaria.com') + '\n\n🔌 */desvincular* para dejar de recibir avisos aquí.')
    return
  }
  if (soloAvisos === 'asesor') {
    await TG.tgEnviar(chatId, '🏷️ Por aquí te llegan tus avisos: prospectos asignados, recordatorios y tu saludo de la mañana.\n\nTus prospectos, los lotes con su precio y tu meta están en ' + (process.env.PANEL_URL || 'https://panel.urbisgroupinmobiliaria.com') + '/vendedores\n\n🔌 */desvincular* para dejar de recibir avisos aquí.')
    return
  }

  // Saludo o "menú": TODOS (también las secretarias) ven la lista de comandos.
  if (/^\/?(ayuda|help|start|comandos|menu|men[uú]|opciones|hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|hey|qu[eé] tal)[!.\s]*$/i.test(t)) {
    const menu = await comandoDirecto('hola', { gerencia: esGerencia, phone })
    await TG.tgEnviar(chatId, (menu || '🤖 *Asistente interno URBIS*') +
      '\n\n📋 Del pase de lista: responde *LISTO* o los *números* de lo que ya hiciste.'
      + (ADMIN && String(phone).slice(-9) === ADMIN.slice(-9)
        ? '\n\n🔧 *Mantenimiento (solo admin)*'
          + '\n*/estado* — cómo está el bot ahora'
          + '\n*/resumen* — el resumen del día hasta ahora'
          + '\n*/vivo* — ver toda la actividad en vivo, 15 min'
          + '\n*/unificar* — juntar los chats partidos en dos'
          + '\n*/apagar* — cortar la sesión en vivo'
          + '\n*/actualizar* — baja los cambios y reinicia'
          + '\n*/reiniciar* — solo reinicia'
        : '')
      + '\n\n🔌 */desvincular* para dejar de recibir avisos aquí.')
    return
  }

  // Comandos de consulta para el equipo. Los datos sensibles (dinero de la
  // empresa: comisiones, cartera, ingresos, gastos, ranking) quedan solo para
  // gerencia; el resto del equipo consulta lo operativo de su día a día.
  // ¿está respondiendo su pase de lista (o el "¿algo extra?")? Entonces el mensaje es para
  // el checklist aunque diga "lote", "cliente" o "caja": antes un comando o el candado de
  // datos sensibles se lo comía y la tarea nunca se marcaba. Solo lo que EMPIEZA con un
  // comando va a los comandos (también para gerencia, que antes no podía usarlos con el
  // checklist abierto).
  if (!empiezaConComando(t) && (await tieneChecklistAbierto(phone) || await feedbackPendiente(phone) || pideAnotar(t) || (respuestaCorta(t) && await esperaRespuestaCorta(phone)) || await contestaAviso(phone, t))) {
    log('TG: ' + phone + ' responde su pase de lista (' + (esGerencia ? 'gerencia' : tnum || 'sin tipo') + ')')
    await manejarSecretaria(phone, phone, t).catch(e => log('TG sec:', String(e.message || e)))
    return
  }

  if (!esGerencia) {
    const sensible = /comision|cartera|deuda total|por cobrar|saldo total|ingres|recaud|cobrado|caja|gastos?\b|top asesor|mejor asesor|ranking|pagos de hoy|cumplimiento|cumplieron|productividad|reporte sec/i.test(t)
    if (sensible) {
      await TG.tgEnviar(chatId, '🔒 Esa información es solo para gerencia. Escribe *hola* para ver lo que sí puedes consultar.')
      return
    }
    // el resumen, el menú y "pendientes" salen recortados para quien no es gerencia
    const resp = await comandoDirecto(t, { gerencia: false, phone })
    if (resp) { await TG.tgEnviar(chatId, resp); return }
  }

  if (esGerencia) {
    if (await comandosPrivilegiados(phone, phone, t)) return
    if (await comandosGerencia(phone, phone, t)) return
    if (await atenderInterno(phone, phone, t, 'GERENCIA')) return
  }
  // ultima parada: si manejarSecretaria tampoco reconoce el mensaje, no contesta
  // nada. Queda escrito para que "no responde" tenga una linea que lo explique.
  log('TG: ' + phone + ' cae en manejarSecretaria (' + (esGerencia ? 'gerencia' : tnum || 'sin tipo') + ')')
  await manejarSecretaria(phone, phone, t).catch(e => log('TG sec:', String(e.message || e)))
}

// ¿este número es SOLO de un vendedor o de la secretaria de la socia? (sin ficha en Tareas del
// equipo) → su rol: por Telegram recibe avisos, pero no consulta. false = consulta normal.
async function esSoloAvisos(phone) {
  if (await fichaPorTelefono(phone)) return false
  const p9 = soloDig(phone).slice(-9)
  if (p9.length < 9) return false
  const { data } = await supabase.from('profiles').select('role, phone, firma_phone, active').or(`phone.ilike.*${p9}*,firma_phone.ilike.*${p9}*`).limit(10)
  const act = (data || []).filter(x => x.active !== false)
  if (!act.length || !act.every(x => x.role === 'asesor' || x.role === 'facturacion')) return false
  return act.some(x => x.role === 'facturacion') ? 'facturacion' : 'asesor'
}

// GRUPOS (28 nov 2026): en un grupo el bot solo atiende /grupo y los avisos de servicio.
//   /grupo                  → qué recibe este grupo
//   /grupo gerencia         → este grupo recibe lo de gerencia (solo un superusuario)
//   /grupo administracion   → este grupo recibe la agenda del equipo
//   /grupo quitar           → deja de recibir; vuelve todo por privado
async function grupoDeChat(chatId) {
  for (const cual of Object.keys(GRUPOS_TG)) if ((await grupoTg(cual)) === String(chatId)) return cual
  return null
}
async function manejarGrupoTg(g) {
  const chat = String(g.chatId)
  // 19 dic 2026: el botón «✅ Ya la publiqué» de una pieza del grupo CONTENIDO
  if (g.boton) {
    if ((await grupoDeChat(chat)) === 'contenido') await CONTENIDO.boton({ chatId: chat, dato: g.boton, messageId: g.messageId, nombre: g.nombre })
    return
  }
  if (g.migrateTo) {
    const cual = await grupoDeChat(chat)
    if (cual) { await setAjuste('tg_grupo_' + cual, String(g.migrateTo)); log('GRUPO ' + GRUPOS_TG[cual] + ': pasó a supergrupo, id nuevo ' + g.migrateTo) }
    return
  }
  if (g.botSalio) {
    const cual = await grupoDeChat(chat)
    if (cual) { await setAjuste('tg_grupo_' + cual, ''); log('GRUPO ' + GRUPOS_TG[cual] + ': me sacaron de «' + g.titulo + '»; sus reportes vuelven por privado') }
    return
  }
  const AYUDA = 'Un superusuario con su Telegram vinculado al bot escribe aquí:\n'
    + '• */grupo gerencia* — ' + QUE_RECIBE.gerencia + '\n'
    + '• */grupo administracion* — ' + QUE_RECIBE.administracion + '\n'
    + '• */grupo contenido* — ' + QUE_RECIBE.contenido
  if (g.botAgregado) { await TG.tgEnviar(chat, '👋 Hola, soy el asistente interno de *URBIS GROUP*.\n\nPara que publique aquí los reportes:\n' + AYUDA); return }
  const m = String(g.texto || '').match(/^\/grupo(?:@\w+)?(?:\s+(.+))?$/i)
  if (!m) {
    // 19 dic 2026: /hoy y /manana en el grupo CONTENIDO
    if (String(g.texto || '').startsWith('/') && (await grupoDeChat(chat)) === 'contenido' && await CONTENIDO.comando(g, chat)) return
    if (String(g.texto || '').startsWith('/')) return   // otros comandos en el grupo: no son para mí
    // 1 dic 2026: la charla. Solo en GERENCIA se guarda y se contesta (si me etiquetan o
    // responden a una respuesta mía). En otro grupo, a una etiqueta le digo dónde preguntar.
    const cual = await grupoDeChat(chat)
    const paraMi = g.etiqueta || (g.respondeAlBot && g.citadoId && RESPUESTAS_GER.has(g.citadoId))
    if (cual === 'gerencia') {
      const previa = charlaTexto()
      if (!g.esBot) anotarCharla(g.nombre || 'Alguien', g.texto)
      // sin await: la IA tarda y la escucha de Telegram no puede quedarse esperando
      if (paraMi && !g.esBot) responderGrupoGerencia(chat, g, previa).catch(e => log('GRUPO GERENCIA:', String(e.message || e)))
    } else if (g.etiqueta && !g.esBot) {
      await TG.tgResponder(chat, 'En este grupo solo publico ' + (cual ? QUE_RECIBE[cual] : 'reportes') + '\n\nPara consultas escríbeme por privado.', g.messageId)
    }
    return
  }
  const arg = String(m[1] || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
  const actual = await grupoDeChat(chat)
  if (!arg) {
    await TG.tgEnviar(chat, actual ? '📣 Este grupo es *' + GRUPOS_TG[actual] + '*. Aquí publico ' + QUE_RECIBE[actual] : '📣 Este grupo todavía no recibe reportes.\n\n' + AYUDA)
    return
  }
  // elegir qué recibe el grupo: solo un superusuario (o el admin) con su Telegram vinculado
  const phone = (TGREG && g.from_id) ? await TGREG.telDe(g.from_id).catch(() => null) : null
  const esAdmin = !!(phone && ADMIN && soloDig(phone).slice(-9) === ADMIN.slice(-9))
  const v = phone ? await visorDe(phone) : null
  if (!esAdmin && !v?.superuser) {
    log('GRUPO: /grupo ' + arg + ' rechazado en ' + chat + ' (' + (g.nombre || '?') + (phone ? ', +' + phone + ' no es superusuario' : ', sin vincular') + ')')
    await TG.tgEnviar(chat, '🔒 Solo un superusuario con su Telegram vinculado al bot puede elegir qué recibe este grupo.')
    return
  }
  const cual = /^ger/.test(arg) ? 'gerencia' : /^adm/.test(arg) ? 'administracion' : /^cont/.test(arg) ? 'contenido' : /^(quitar|ninguno|nada|apagar|off)/.test(arg) ? 'quitar' : null
  if (!cual) { await TG.tgEnviar(chat, 'Escribe */grupo gerencia*, */grupo administracion*, */grupo contenido* o */grupo quitar*.'); return }
  if (cual === 'quitar') {
    if (actual) await setAjuste('tg_grupo_' + actual, '')
    log('GRUPO: «' + g.titulo + '» (' + chat + ') deja de recibir' + (actual ? ' lo de ' + GRUPOS_TG[actual] : '') + ', por +' + phone)
    await TG.tgEnviar(chat, actual ? '🔕 Listo: este grupo ya no recibe lo de *' + GRUPOS_TG[actual] + '*.' + (actual === 'contenido' ? ' Las piezas dejan de salir hasta que otro grupo escriba */grupo contenido*.' : ' Vuelve a llegar por privado.') : 'Este grupo no recibía reportes.')
    return
  }
  if (actual && actual !== cual) await setAjuste('tg_grupo_' + actual, '')   // un grupo, un papel
  const antes = await grupoTg(cual)
  await setAjuste('tg_grupo_' + cual, chat)
  log('GRUPO ' + GRUPOS_TG[cual] + ' = «' + g.titulo + '» (' + chat + '), puesto por +' + phone + (antes && antes !== chat ? ' (antes era ' + antes + ')' : ''))
  await TG.tgEnviar(chat, '✅ Listo: este grupo queda como *' + GRUPOS_TG[cual] + '*.\n\nAquí publico ' + QUE_RECIBE[cual]
    + (cual === 'gerencia' ? '\n\nQuien está en el grupo ya no lo recibe por privado.' : '')
    + (antes && antes !== chat ? '\n\n(Antes iba a otro grupo; ese dejó de recibirlo.)' : '')
    + (cual === 'contenido' ? '' : '\n\nSi algún día no puedo publicar aquí, llega por privado como antes.'))
  // CONTENIDO: cómo funciona + una muestra de cómo llega cada pieza, y arranca en el acto
  if (cual === 'contenido') await CONTENIDO.alConectar(chat)
}

function arrancarTelegram() {
  if (!TG.activo()) { log('TELEGRAM: sin TELEGRAM_BOT_TOKEN — el seguimiento sigue por WhatsApp'); return }
  // La carga de vinculos NO puede condicionar la escucha: antes iba dentro de un
  // .then() sin .catch(), asi que un fallo suelto de red al arrancar dejaba al bot
  // mandando latidos y sordo para siempre. Primero se escucha; los vinculos se
  // cargan aparte y se reintentan.
  const escuchando = () => TG.escuchar(
    (chatId, texto, info) => manejarTelegram(chatId, texto, info).catch(e => log('TG:', String(e.message || e))),
    (...a) => log(...a),
    (chatId, dato, msgId) => manejarBotonTg(chatId, dato, msgId).catch(e => log('TG boton:', String(e.message || e))),
    g => manejarGrupoTg(g).catch(e => log('TG grupo:', String(e.message || e))))
  escuchando()
  TGREG.cargar().catch(e => log('TG links (reintenta solo):', String(e.message || e)))
  // vigilante: si el bucle de escucha se murio, se vuelve a levantar
  setInterval(() => {
    const e = TG.estadoEscucha()
    if (!e.arrancada) { log('TELEGRAM: la escucha estaba caida, la levanto de nuevo'); escuchando() }
  }, 60000)
}

// ============================================================================
// MODO API: la unica "sesion" es el 960 por la Cloud API
// ----------------------------------------------------------------------------
// Se toma la fila de wa_sessions cuyo numero es el 960 (WA_NUMERO), para que las
// conversaciones, el proyecto por defecto (Praderas) y el panel sigan iguales.
// Lo que entra lo manda cobranza.js (que es quien recibe el webhook firmado):
// POST /entrante (mensaje de un lead) y POST /eco (lo que la secretaria escribio
// desde el celular), solo desde 127.0.0.1.
// ============================================================================
const _entrantesVistos = new Map()   // wamid -> ts (Meta reintenta los webhooks)
async function iniciarSesionAPI() {
  const numero = String(process.env.WA_NUMERO || '51960487000').replace(/\D/g, '')
  let row = null
  try {
    const { data } = await supabase.from('wa_sessions').select('*')
    row = (data || []).find(r => String(r.phone || '').replace(/\D/g, '').endsWith(numero.slice(-9))) || (data || []).find(r => r.is_corporate) || null
  } catch {}
  if (!row) row = { id: 'legacy', is_corporate: true, label: 'API ' + numero.slice(-9), project_id: null, activo: true }
  const S = { row: { ...row, is_corporate: true, activo: true }, sock: crearSockAPI({ WA: WAAPI, log: (...a) => log(...a), numero }), enviados: 0 }
  // 28 oct: whatsapp_conversations.wa_jid guarda el LID que dejó Baileys
  // (ej. 200575677366465@lid). La Cloud API no conoce los LID: los tomaba como
  // número y Meta contestaba 131026 "Message undeliverable" a todo lo que salía
  // del panel. Aquí, en UN solo lugar, un LID se cambia por el teléfono real del
  // chat antes de enviar (respuestas del panel, comprobantes, avisos, etc.).
  const _sendOriginal = S.sock.sendMessage.bind(S.sock)
  S.sock.sendMessage = async (jid, c, ...resto) => {
    let destino = String(jid || '')
    if (destino.endsWith('@lid')) {
      const { data } = await supabase.from('whatsapp_conversations').select('phone')
        .eq('wa_jid', destino).not('phone', 'is', null).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1)
      const tel = String(data?.[0]?.phone || '').replace(/\D/g, '')
      if (!/^\d{9,15}$/.test(tel)) throw new Error('chat sin teléfono: el LID ' + destino + ' no se puede usar por la API oficial')
      destino = jidDe(tel)
    }
    return _sendOriginal(destino, c, ...resto)
  }
  SESSIONS.set(row.id, S)
  await setSes(S.row, { estado: 'conectado', qr: '', latido: new Date().toISOString(), phone: numero }).catch(() => {})
  // las demas filas (Brisas, etc.) quedan sin levantar: Baileys esta apagado a proposito
  log('MODO API: sesion unica', S.row.label || row.id, 'por la Cloud API (+' + numero + '); Baileys apagado en todos los numeros')

  const http = require('http')
  const srv = http.createServer((req, res) => {
    const ip = String(req.socket.remoteAddress || '')
    if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ip) || req.method !== 'POST') { res.writeHead(403); res.end(); return }
    const trozos = []
    req.on('data', c => trozos.push(c))
    req.on('end', async () => {
      res.writeHead(200); res.end()
      let cuerpo = null
      try { cuerpo = JSON.parse(Buffer.concat(trozos).toString('utf8')) } catch { return }
      try {
        if (req.url === '/entrante') await entranteAPI(S, cuerpo.m || {}, cuerpo.v || {})
        else if (req.url === '/eco') await ecoAPI(S, cuerpo.e || {})
      } catch (e) { log('API entrante:', String(e.message || e)) }
    })
  })
  srv.listen(LEADS_PUERTO, '127.0.0.1', () => log('MODO API: escuchando los leads de cobranza.js en 127.0.0.1:' + LEADS_PUERTO))
}

// mensaje de WhatsApp (formato de la Cloud API) → manejarEntrante, igual que con Baileys
async function entranteAPI(S, m, v) {
  const phone = String(m.from || '').replace(/\D/g, '')
  if (!phone || m.type === 'reaction') return
  if (m.id) {
    if (_entrantesVistos.has(m.id)) return
    _entrantesVistos.set(m.id, Date.now())
    if (_entrantesVistos.size > 2000) for (const [k, t] of _entrantesVistos) { if (Date.now() - t > 3600e3) _entrantesVistos.delete(k) }
    S.sock.recordarEntrante(phone, m.id, v?.metadata?.phone_number_id || null)   // sql/166: se le contesta por el número al que escribió
  }
  const pushName = (v.contacts || []).find(c => String(c.wa_id || '').replace(/\D/g, '') === phone)?.profile?.name || ''
  let texto = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || ''
  const mm = m.image || m.document || m.video || m.audio || m.sticker
  let media = null
  if (mm) {
    const mtipo = m.image ? 'image' : m.document ? 'document' : m.video ? 'video' : m.audio ? 'audio' : 'sticker'
    media = { tipo: mtipo, name: m.document?.filename || null, caption: mm.caption || '' }
    try {
      const { buffer, mime } = await WAAPI.bajarMedia(mm.id)
      if (buffer.length <= 16 * 1024 * 1024) {
        const huella = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32)
        media.url = await guardarArchivo('wa-chat/_unicos/' + huella + '.' + extDe(mtipo, mm.mime_type || mime, media.name), buffer, mm.mime_type || mime)
      } else log('media muy pesada, no se descarga (', buffer.length, 'bytes )')
    } catch (e) { log('media (API):', String(e.message || e)) }
    if (!media.url && !media.caption) media.caption = '[' + (mtipo === 'video' ? '🎬 Video' : mtipo === 'image' ? '🖼️ Imagen' : mtipo === 'audio' ? '🎙️ Audio' : '📄 Archivo') + ' recibido — no se pudo guardar; revisar en el panel de C-Soft]'
  }
  // 28 oct: Meta manda type 'unsupported' sin el archivo cuando la persona usa algo
  // que la API no entrega (lo típico: una foto de "ver una sola vez", también
  // encuestas o mensajes editados). El archivo SOLO se ve en el celular del 960.
  // El texto queda claro para la secretaria y para el agente (que le pide reenviarlo).
  if (!texto && !media) texto = m.type === 'unsupported' || m.type === 'unknown'
    ? '[📎 Mandó un archivo que WhatsApp no deja ver por el sistema (por ejemplo una foto de "ver una sola vez"). Solo se ve en el celular del 960: hay que pedirle que lo reenvíe como foto normal.]'
    : '[' + (m.type || 'mensaje') + ' no soportado]'
  const jid = jidDe(phone)
  try { await manejarEntrante(S, jid, jid, texto, pushName, media, m.id, null) }
  catch (e) { log('ERROR FLUJO (API):', e.message); log(e.stack || '') }
}

// eco: la secretaria escribio desde el celular a un lead → se registra y el bot se calla ahi
async function ecoAPI(S, e) {
  const to = String(e.to || '').replace(/\D/g, '')
  if (!to) return
  const texto = e.text?.body || e.image?.caption || e.document?.caption || ''
  const m = { key: { remoteJid: jidDe(to), id: e.id || null, fromMe: true }, message: { conversation: texto || '[' + (e.type || 'mensaje') + ' enviado desde el celular]' } }
  await registrarDesdeCelular(S, m)
}

async function arrancar() {
  let rows = []
  if (MODO_API) {
    await iniciarSesionAPI()
    rows = [...SESSIONS.values()].map(s => s.row)
  } else {
  try {
    const { data, error } = await supabase.from('wa_sessions').select('*').eq('activo', true)
    if (!error) rows = data || []
  } catch {}
  if (!rows.length) {
    // sql/30 sin correr o sin filas: modo compatibilidad — una sola sesion en ./auth como siempre
    log('AVISO: sin wa_sessions (¿falta correr sql/30?). Modo single-sesion de compatibilidad.')
    rows = [{ id: 'legacy', is_corporate: true, label: 'PRINCIPAL', project_id: null, activo: true }]
  }
  for (const r of rows) iniciarSesion(r).catch(e => log('init', r.label || r.id, ':', String(e.message || e)))
  setInterval(() => { supervisarSesiones().catch(() => {}) }, 60000)
  }

  // VIGIA DE SESIONES CAIDAS: cada 30 min, lo que este caido se vuelve a
  // intentar (salvo 401/403, que solo se arreglan con QR o quitando el bloqueo)
  // y, si sigue caido, el aviso fuerte se REPITE cada 6 h como mensaje nuevo —
  // que suene. Un solo aviso editado en silencio ya costo un dia y medio sordo.
  setInterval(async () => {
    if (MODO_API) return
    const insistir = await reintentosOn().catch(() => true)
    for (const S of SESSIONS.values()) {
      if (S.sock || S.iniciando || S.row?.activo === false) continue
      const k = String(S.row?.id || S.row?.label || 'principal')
      const sinArreglo = S.ultimoCierre === DisconnectReason.loggedOut || S.ultimoCierre === DisconnectReason.forbidden
      if (!sinArreglo && insistir) {
        log('[vigia] reintento silencioso de', S.row?.label || k)
        iniciarSesion(S.row).catch(() => {})
      }
      if (Date.now() - (_avisoRelink.get(k) || 0) > 6 * 3600 * 1000) {
        avisarRevinculacion(S.row, S.ultimoCierre || '?', S.ultimoMotivo || 'la sesion sigue caida').catch(() => {})
      }
    }
  }, 30 * 60000)

  // crons GLOBALES (una sola vez, no por sesión). La cobranza diaria ya no se
  // programa aqui: la hace el agente con IA (cobranza.js).
  // LATIDO: cada 30 min avisa que sigue vivo, con lo que hizo en ese rato. Si el
  // mensaje deja de llegar, el bot se cayo — un bot caido no puede avisar de si
  // mismo, asi que el silencio ES la alarma. Sale por Telegram cuando esta
  // vinculado (gratis y no gasta reputacion del chip).
  // ...salvo que los avisos esten apagados desde /control (bot en pausa): ahi el
  // silencio es voluntario, no una alarma.
  cron.schedule('*/30 * * * *', async () => { if (await avisosOn()) latido().catch(e => log('latido:', String(e.message || e))) }, { timezone: 'America/Lima' })
  // Al ARRANCAR tambien avisa: es la confirmacion de que /actualizar salio bien.
  // Espera 25 segundos a que las sesiones de WhatsApp reconecten, si no reportaria
  // "0 conectados" con el bot perfectamente sano. Y se limita a 1 cada 10 minutos:
  // si el proceso entrara en bucle de caidas, pm2 lo reiniciaria sin parar y esto
  // se convertiria en una metralleta de mensajes.
  setTimeout(async () => {
    try {
      const ultimo = await ajuste('ultimo_arranque', '')
      if (ultimo && (Date.now() - new Date(ultimo).getTime()) < 10 * 60000) { log('arranque reciente: no repito el aviso'); return }
      await setAjuste('ultimo_arranque', new Date().toISOString())
      if (await avisosOn()) await latido('🔄 *REINICIADO Y EN SERVICIO*')
    } catch (e) { log('aviso de arranque:', String(e.message || e)) }
  }, 25000)
  // RESUMEN DEL DÍA a las 23:30, solo al admin (pedido del dueño, 29 oct 2026)
  // 28 nov 2026: va al grupo GERENCIA si está puesto; al admin por privado solo si no está en él
  cron.schedule('30 23 * * *', async () => {
    try {
      // 23 dic 2026: ya no sale solo; se pide con /resumen (resumen_dia_auto = '1' lo vuelve a encender)
      if ((await ajuste('resumen_dia_auto', '0')) !== '1') return
      const txt = await resumenDelDia()
      const enGrupo = await aGrupoReporte('gerencia', txt)
      if (ADMIN && !(enGrupo && await estaEnGrupo(enGrupo, ADMIN))) await enviar(ADMIN, txt, { tipo: 'reporte' })
    }
    catch (e) { log('resumen del dia:', String(e.message || e)) }
  }, { timezone: 'America/Lima' })
  // vigilancia del sintoma: cada minuto revisa si alguien quedo sin respuesta
  cron.schedule('* * * * *', () => vigilarSinRespuesta().catch(e => log('vigilancia:', String(e.message || e))), { timezone: 'America/Lima' })
  // VIGIA del canal: cada minuto, y avisa en el acto si algo se cayo o volvio
  cron.schedule('* * * * *', () => vigia().catch(e => log('vigia:', String(e.message || e))), { timezone: 'America/Lima' })
  cron.schedule('* * * * *', secretariaTick, { timezone: 'America/Lima' })
  cron.schedule('* * * * *', visitasTick, { timezone: 'America/Lima' })
  // CONTENIDO DIARIO (19 dic 2026): cada minuto mira qué pieza toca mandar al grupo
  cron.schedule('* * * * *', () => CONTENIDO.tick().catch(e => log('contenido:', String(e.message || e))), { timezone: 'America/Lima' })
  arrancarTelegram()
  log(`Agente iniciado (${rows.length} sesion(es)). La cobranza la atiende cobranza.js.`)

  if (process.env.RUN_NOW === '1') { await espera(8000); cobranza() }
}

if (process.env.SIMULACRO === '1') {
  (async () => {
    log('=== SIMULACRO DE COBRANZA (no se envia nada) ===')
    try { await cobranza() } catch (e) { log('ERROR simulacro:', String(e.message || e)) }
    log('=== FIN DEL SIMULACRO ===')
    process.exit(0)
  })()
} else {
  arrancar()
}


// ---------- SALIENTES DESDE EL PANEL ----------
// manual_panel: texto/adjuntos por la sesión del chat (y el chat pasa a MODO HUMANO).
// edit_panel:  edita un mensaje ya enviado (WhatsApp lo permite hasta 15 min).
// vcard_panel: manda la tarjeta del contacto al chat "Tú" del celular del chip,
//              para guardarlo en la agenda con 2 toques.
async function procesarSalientesPanel() {
  if (!SESSIONS.size) return
  const { data } = await supabase.from('scheduled_messages')
    .select('id, recipient_phone, body, media_url, media_type, media_name, session_id, conversation_id, sender_id, tipo, wa_msg_id')
    .in('tipo', ['manual_panel', 'edit_panel', 'vcard_panel', 'label_panel', 'comprobante_panel']).eq('status', 'pendiente').order('scheduled_for').limit(10)
  for (const m of (data || [])) {
    try {
      // --- boleta o factura al cliente (sql/123): sale SOLO por el WhatsApp de su
      //     proyecto (cada proyecto es independiente: nunca por el número de otro ni
      //     por el principal) y el chat NO pasa a modo humano: no es una persona
      //     atendiendo, es un documento ---
      if (m.tipo === 'comprobante_panel') {
        const num = String(m.recipient_phone || '').replace(/\D/g, '')
        const S = m.session_id ? SESSIONS.get(m.session_id) : null
        if (!S || !S.sock) throw new Error('el WhatsApp del proyecto no está conectado')
        let destJid = jidDe(num)
        // con chat en la bandeja (sql/152): al mismo contacto de ese chat (puede ser un LID)
        const { data: chat } = m.conversation_id
          ? await supabase.from('whatsapp_conversations').select('wa_jid').eq('id', m.conversation_id).maybeSingle()
          : { data: null }
        if (chat?.wa_jid) destJid = chat.wa_jid
        else {
          const r = await S.sock.onWhatsApp(num + '@s.whatsapp.net').catch(() => null)
          if (r && !(r[0] && r[0].exists)) throw new Error('ese número no tiene WhatsApp')
          if (r && r[0] && r[0].jid) destJid = r[0].jid
        }
        // el archivo se baja aquí, como navegador: R2 le da 403 a quien no lo parece.
        // La boleta que sube facturación (sql/148) puede ser foto o PDF.
        const resp = await fetch(m.media_url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36' } })
        if (!resp.ok) throw new Error('no se pudo bajar el archivo (' + resp.status + ')')
        const buf = Buffer.from(await resp.arrayBuffer())
        const caption = (m.body || '').trim() || undefined
        const nombre = m.media_name || 'COMPROBANTE.pdf'
        // 29 oct 2026: por la API el documento suelto solo llega si el cliente escribió
        // en las últimas 24 h (si no: "Re-engagement message"). Un PDF va por la
        // plantilla comprobante_de_pago (cobranza_meta.js crear_comprobante), que llega
        // siempre; dentro de la ventana Meta tampoco la cobra. Si la plantilla aún no
        // está aprobada, sale como antes. El nombre del archivo trae "CLIENTE - CUOTA N".
        // Pedido del dueño (29 oct): plantilla SOLO si hace falta. Si el cliente escribió
        // en las últimas 23,5 h (bandeja o chat de cobranza), va como mensaje normal con
        // la nota de la secretaria; la plantilla queda para fuera de la ventana.
        let ventana = false
        if (S.sock.sendTemplateDoc) {
          const desdeV = new Date(Date.now() - 23.5 * 3600e3).toISOString()
          const n9 = num.slice(-9)
          const [{ data: cc }, { data: wc }] = await Promise.all([
            supabase.from('cobranza_chats').select('id').ilike('phone', '%' + n9).gte('ultimo_entrante_at', desdeV).limit(1),
            supabase.from('whatsapp_messages').select('id, conv:whatsapp_conversations!inner(phone)').eq('direction', 'in')
              .ilike('conv.phone', '%' + n9).gte('created_at', desdeV).limit(1),
          ])
          ventana = !!((cc && cc.length) || (wc && wc.length))
        }
        let sentPl = null
        // (la foto de una boleta también va, como documento: el encabezado no admite imagen)
        if (S.sock.sendTemplateDoc && !ventana) {
          const base = nombre.replace(/\.[a-z0-9]+$/i, '')
          const [cli, ...resto] = base.split(' - ')
          const titulo = s => String(s || '').toLowerCase().replace(/(^|\s)\S/g, x => x.toUpperCase())
          const mime = /\.pdf$/i.test(nombre) ? 'application/pdf' : (resp.headers.get('content-type') || 'application/pdf').split(';')[0]
          const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
          try {
            sentPl = await S.sock.sendTemplateDoc(destJid, 'comprobante_de_pago',
              [titulo(cli) || 'cliente', resto.join(' - ').toLowerCase() || 'su pago'], buf, base + '.' + ext, mime)
          } catch (e) { log('COMPROBANTE: la plantilla no salió (' + String(e.message || e).slice(0, 140) + '); va como documento suelto') }
        }
        const sent = sentPl || (m.media_type === 'image'
          ? await S.sock.sendMessage(destJid, { image: buf, caption })
          : await S.sock.sendMessage(destJid, {
              document: buf, fileName: nombre, caption,
              mimetype: /\.pdf$/i.test(nombre) ? 'application/pdf' : (resp.headers.get('content-type') || 'application/octet-stream'),
            }))
        guardarMsg(sent)
        await supabase.from('scheduled_messages').update({ status: 'enviado', sent_at: new Date().toISOString(), session_id: sesId(S), wa_msg_id: sent?.key?.id || null }).eq('id', m.id)
        // el estado en comprobantes lo pone la base (sql/276), y lo corrige cuando Meta contesta
        log('PANEL -> COMPROBANTE', m.media_name || '', 'enviado a', num, 'por', S.row.label || 'PRINCIPAL', sentPl ? '(plantilla: fuera de las 24 h)' : ventana ? '(mensaje normal: escribió en las 24 h)' : '')
        continue
      }

      let conv = null
      if (m.conversation_id) {
        const { data: c } = await supabase.from('whatsapp_conversations').select('id, wa_jid, phone, session_id, modo, wa_label_id, lead_id, flow_state').eq('id', m.conversation_id).maybeSingle()
        conv = c || null
      }
      if (!conv) {
        const { data: c } = await supabase.from('whatsapp_conversations').select('id, wa_jid, phone, session_id, modo, wa_label_id, lead_id, flow_state')
          .eq('phone', m.recipient_phone).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1)
        conv = (c || [])[0] || null
      }
      const S = (m.session_id && SESSIONS.get(m.session_id)) || (conv?.session_id && SESSIONS.get(conv.session_id)) || sesCorporativa()
      if (!S || !S.sock) throw new Error('sin sesion de WhatsApp conectada')
      const destino = conv?.wa_jid || m.recipient_phone
      const destJid = String(destino).includes('@') ? destino : jidDe(destino)

      // --- etiqueta 🏷️ del panel → label de WhatsApp Business (best-effort) ---
      if (m.tipo === 'label_panel') {
        if (!conv) throw new Error('sin conversacion')
        await aplicarLabelChat(S, conv, (m.body || '').trim() || null)
        await supabase.from('scheduled_messages').update({ status: 'enviado', sent_at: new Date().toISOString(), session_id: sesId(S) }).eq('id', m.id)
        continue
      }

      // --- tarjeta de contacto al chat "Tú" del celular del chip ---
      if (m.tipo === 'vcard_panel') {
        const num = String(m.recipient_phone).replace(/\D/g, '')
        const nombre = (m.body || '').trim() || '+' + num
        const selfJid = jidDe(telDeJid(S.sock.user?.id || ''))
        const vcard = 'BEGIN:VCARD\nVERSION:3.0\nFN:' + nombre + '\nTEL;type=CELL;type=VOICE;waid=' + num + ':+' + num + '\nEND:VCARD'
        await S.sock.sendMessage(selfJid, { contacts: { displayName: nombre, contacts: [{ displayName: nombre, vcard }] } })
        await supabase.from('scheduled_messages').update({ status: 'enviado', sent_at: new Date().toISOString(), session_id: sesId(S) }).eq('id', m.id)
        log('PANEL -> CONTACTO "' + nombre + '" enviado al celular de', S.row.label || 'PRINCIPAL')
        continue
      }

      // --- edición de un mensaje ya enviado (wa_msg_id = id del original) ---
      if (m.tipo === 'edit_panel') {
        if (!m.wa_msg_id) throw new Error('sin id del mensaje a editar')
        await S.sock.sendMessage(destJid, { text: m.body || '', edit: { remoteJid: destJid, fromMe: true, id: m.wa_msg_id } })
        await supabase.from('scheduled_messages').update({ status: 'enviado', sent_at: new Date().toISOString(), session_id: sesId(S) }).eq('id', m.id)
        // el mensaje original muestra el texto nuevo y la marca de editado
        await supabase.from('scheduled_messages').update({ body: m.body || '', edited_at: new Date().toISOString() }).eq('wa_msg_id', m.wa_msg_id).eq('tipo', 'manual_panel')
        log('PANEL -> EDITADO mensaje', m.wa_msg_id, 'de', m.recipient_phone)
        continue
      }

      // --- mensaje normal (texto o adjunto) ---
      let sent = null
      if (m.media_url) {
        const cap = (m.body || '').trim() || undefined
        const mt = m.media_type || 'image'
        if (mt === 'video' && (await tamanoDe(m.media_url)) > VIDEO_MAX_MB * 1024 * 1024)
          sent = await S.sock.sendMessage(destJid, { document: { url: m.media_url }, fileName: m.media_name || 'VIDEO.mp4', mimetype: 'video/mp4', caption: cap })
        else if (mt === 'video') sent = await S.sock.sendMessage(destJid, { video: { url: m.media_url }, caption: cap })
        else if (mt === 'audio') sent = await S.sock.sendMessage(destJid, { audio: { url: m.media_url }, mimetype: 'audio/mpeg' })
        else if (mt === 'document') sent = await S.sock.sendMessage(destJid, { document: { url: m.media_url }, fileName: m.media_name || 'DOCUMENTO', mimetype: String(m.media_name || '').toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream', caption: cap })
        else sent = await S.sock.sendMessage(destJid, { image: { url: m.media_url }, caption: cap })
      } else {
        sent = await S.sock.sendMessage(destJid, { text: m.body })
      }
      guardarMsg(sent)
      await supabase.from('scheduled_messages').update({ status: 'enviado', sent_at: new Date().toISOString(), session_id: sesId(S), conversation_id: m.conversation_id || conv?.id || null, wa_msg_id: sent?.key?.id || null }).eq('id', m.id)
      // un humano respondió: el bot se calla en este chat hasta que lo devuelvan con el botón
      if (conv && conv.modo !== 'humano') {
        await supabase.from('whatsapp_conversations').update({ modo: 'humano', humano_por: m.sender_id || null, humano_desde: new Date().toISOString() }).eq('id', conv.id)
        log('CHAT EN MODO HUMANO:', conv.phone)
      }
      if (conv?.flow_state === 'ia') {
        const { data: quien } = m.sender_id ? await supabase.from('profiles').select('full_name').eq('id', m.sender_id).maybeSingle() : { data: null }
        await marcarIntervencion(conv, quien?.full_name || 'panel', m.body || (m.media_type ? '[' + m.media_type + ']' : ''))
      }
      log('PANEL -> ENVIADO a', m.recipient_phone, 'por', S.row.label || 'PRINCIPAL')
    } catch (e) {
      await supabase.from('scheduled_messages').update({ status: 'fallido', last_error: String(e.message || e) }).eq('id', m.id)
      log('PANEL -> ERROR a', m.recipient_phone, String(e.message || e))
    }
  }
}
// cada 20 s, no cada 5: un mensaje mandado desde el panel sale igual, y son
// 13.000 consultas menos al dia (ver el comentario de refrescarAjustes)
// 28 oct: además, AL INSTANTE. El panel avisa por realtime cuando guarda un mensaje
// en la cola y el agente lo manda en ese momento (antes esperaba hasta 20 s). Un
// candado evita que la vuelta por aviso y la de cada 20 s manden el mismo mensaje
// dos veces; si llega un aviso mientras se procesa, se da otra vuelta al terminar.
let _salientesCorriendo = false, _salientesOtraVez = false
async function salientesYa() {
  if (_salientesCorriendo) { _salientesOtraVez = true; return }
  _salientesCorriendo = true
  try {
    do { _salientesOtraVez = false; await procesarSalientesPanel().catch(() => {}) } while (_salientesOtraVez)
  } finally { _salientesCorriendo = false }
}
setInterval(() => { salientesYa() }, 20000)
try {
  supabase.channel('agente-salientes-panel')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'scheduled_messages' }, ({ new: m }) => {
      if (m && m.status === 'pendiente' && ['manual_panel', 'comprobante_panel'].includes(m.tipo)) salientesYa()
    })
    .subscribe(estado => { if (estado === 'SUBSCRIBED') log('PANEL: salientes al instante (realtime)'); else if (estado !== 'CLOSED') log('PANEL realtime:', estado, '— sigue la vuelta de cada 20 s') })
} catch (e) { log('PANEL realtime no disponible (queda la vuelta de cada 20 s):', String(e.message || e)) }

// ---------- AUTO-AVANZAR dentro del flujo: si el lead no responde en N seg/min, pasa al siguiente paso ----------
// (No hay re-insistencia; solo se espera el tiempo del paso y se ejecuta su acción: siguiente / mensaje / asesor.)
async function avanzarFlujo() {
  if (_procPruebasBusy) return                       // no solaparse con el procesamiento de pruebas
  _procPruebasBusy = true
  try {
    if (!(await flag('bot_activo')) || !(await flag('ia_activa'))) return
    const { data } = await supabase.from('whatsapp_conversations')
      .select('id, phone, wa_jid, lead_id, flow_step, last_message_at, is_test, session_id, modo')
      .eq('flow_state', 'flow').limit(30)
    for (const c of (data || [])) {
      try {
        if (c.modo === 'humano') continue                 // lo atiende una persona: el bot no avanza
        const ses = (c.session_id && SESSIONS.get(c.session_id)) || sesCorporativa()
        if (ses?.row && ses.row.leads_activo === false) continue   // leads de ese número apagado
        const { data: lead } = await supabase.from('leads').select('id, project_id, full_name').eq('id', c.lead_id).maybeSingle()
        if (!lead) continue
        const { data: proy } = await supabase.from('projects').select('*').eq('id', lead.project_id).maybeSingle()
        const flow = parseFlow(proy)
        if (!flow) continue
        const step = pasoPorId(flow, c.flow_step)
        if (!step) continue
        // tiempo de espera de este paso (o el global). 0/vacío = espera indefinida (no avanza solo).
        const num = Number(step.reask_min ?? flow.reask_min ?? 0)
        if (!num || num <= 0) continue
        const unit = step.reask_unit ?? flow.reask_unit ?? 'min'
        const reMs = num * (unit === 'seg' ? 1000 : 60000)
        // sin fecha = recien armado: NO se da por vencido (new Date(null) es 1970
        // y hacia avanzar el flujo en el primer tick)
        const desde = c.last_message_at ? new Date(c.last_message_at).getTime() : Date.now()
        if (Date.now() - desde < reMs) continue   // aún no vence el tiempo
        const jid = c.wa_jid || jidDe(c.phone)
        // acción cuando no responde: la del paso, o la global del flujo, o 'detener' (no seguir) por defecto
        const acc = step.sin_respuesta || flow.sin_respuesta_global || 'detener'
        const correr = async () => {
          if (acc === 'detener') { await detenerFlujoHumano(ses, jid, c.phone, lead); return }   // NO sigue: interviene el humano
          if (acc === 'asesor') { await pasarAsesor(ses, jid, c.phone, lead, 'sin_respuesta'); return }
          if (acc === 'mensaje' && (step.sin_respuesta_texto || '').trim()) await enviar(c.phone, step.sin_respuesta_texto.trim(), { tipo: 'lead_flujo', lead_id: c.lead_id, ses })
          await correrFlujo(ses, jid, c.phone, lead, proy, flow, idxDePaso(flow, step.id) + 1)   // avanza al siguiente paso
        }
        log('AVANZA FLUJO (sin respuesta en ' + num + unit + ') de', c.phone, '·', c.is_test ? '[PRUEBA: NO manda real]' : '[real]')
        if (c.is_test) { TEST_ACTIVE = c.phone; try { await correr() } finally { TEST_ACTIVE = null } }
        else await correr()
      } catch (e) { log('avanzar:', String(e.message || e)) }
    }
  } finally { _procPruebasBusy = false }
}
// 15 s en vez de 8: el paso siguiente del flujo se dispara por tiempo de espera
// (minutos), asi que mirar cada 8 segundos no lo hacia mas rapido
setInterval(() => { avanzarFlujo().catch(() => {}) }, 15000)

// ---------- CONSOLA DE PRUEBAS (chat virtual, sin WhatsApp real) ----------
async function purgarPruebas() {
  const { data: ls } = await supabase.from('leads').select('id').eq('is_test', true)
  for (const l of (ls || [])) {
    await supabase.from('lead_activities').delete().eq('lead_id', l.id)
    await supabase.from('scheduled_messages').update({ lead_id: null }).eq('lead_id', l.id)
    await supabase.from('leads').delete().eq('id', l.id)
  }
  const { data: cs } = await supabase.from('whatsapp_conversations').select('id, phone').eq('is_test', true)
  for (const c of (cs || [])) {
    await supabase.from('whatsapp_messages').delete().eq('conversation_id', c.id)
    await supabase.from('scheduled_messages').delete().eq('recipient_phone', c.phone)
    await supabase.from('whatsapp_conversations').delete().eq('id', c.id)
  }
  await supabase.from('clients').delete().eq('is_test', true)
  await supabase.from('bot_test_messages').delete().neq('status', 'pendiente')
  log('[TEST] datos de prueba purgados: leads=' + (ls || []).length + ' convs=' + (cs || []).length)
}

// Cobranza SCOPED a un solo cliente (para el botón "simular cobranza"): misma lógica
// de 4 niveles que la real, pero sin dedup (siempre muestra el mensaje que enviaría).
async function cobranzaTest(clientId, sessionPhone) {
  // la cobranza se mudo al agente con IA: se prueba en Cobranza IA → Probar agente
  await enviar(sessionPhone, '(prueba) La cobranza ya no la hace este bot. Pruébala en el panel: Cobranza IA → Probar agente.', { tipo: 'test' })
  if (true) return
  if (!clientId) { await enviar(sessionPhone, '(prueba) Elige un cliente para simular su cobranza.', { tipo: 'test' }); return }
  CEREBRO_COB = await brain('cobranza')
  const hoyISO = new Date().toISOString().slice(0, 10)
  const { data: ventas } = await supabase.from('sales')
    .select('id, client:clients!sales_client_id_fkey(id, full_name, phone), lot:lots!inner(mz, lt, project:projects(name)), installments(id, installment_number, amount, amount_paid, due_date, status)')
    .eq('client_id', clientId).eq('status', 'en_proceso')
  if (!ventas || !ventas.length) { await enviar(sessionPhone, '(prueba) Este cliente no tiene ventas en proceso; no hay cobranza que simular.', { tipo: 'test' }); return }
  for (const v of ventas) {
    const c = v.client
    const nombre = (c?.full_name || '').split(' ')[0]
    const lote = `Mz ${v.lot.mz} Lt ${v.lot.lt}`
    const proy = v.lot.project?.name || 'su proyecto'
    const vencidas = (v.installments || []).filter(i => i.status === 'vencido').sort((a, b) => a.installment_number - b.installment_number)
    const pendientes = (v.installments || []).filter(i => i.status === 'pendiente').sort((a, b) => a.installment_number - b.installment_number)
    const nV = vencidas.length
    const deudaVenc = vencidas.reduce((s, i) => s + Number(i.amount) - Number(i.amount_paid), 0)
    if (nV >= 3) await enviar(sessionPhone, msjC(nombre, lote, proy, nV, deudaVenc), { tipo: 'nivel_C', client_id: c.id })
    else if (nV === 2) await enviar(sessionPhone, msjB(nombre, lote, proy, nV, deudaVenc), { tipo: 'nivel_B', client_id: c.id })
    else if (nV === 1) { const q = vencidas[0]; await enviar(sessionPhone, msjInsist(nombre, lote, proy, q, Number(q.amount) - Number(q.amount_paid), diasEntre(hoyISO, q.due_date)), { tipo: 'insist', client_id: c.id }) }
    else if (pendientes.length) {
      const q = pendientes[0]; const d = diasEntre(q.due_date, hoyISO); const deuda = Number(q.amount) - Number(q.amount_paid)
      const cuando = d <= 0 ? 'A0' : d <= 3 ? 'A3' : 'A5'
      await enviar(sessionPhone, msjA(nombre, lote, proy, q, deuda, cuando) + (d > 5 ? '\n\n(prueba: en real este aviso recién sale a 5 días de vencer; hoy faltan ' + d + ')' : ''), { tipo: 'nivel_A', client_id: c.id })
    } else await enviar(sessionPhone, '(prueba) El lote ' + lote + ' no tiene cuotas pendientes.', { tipo: 'test' })
  }
}

// Pase de lista SCOPED a una secretaria (botón "pasar lista"): marca sus tareas de hoy
// como preguntadas para que sus respuestas (LISTO/números) se puedan probar.
async function pasarListaTest(secId, sessionPhone) {
  if (!secId) { await enviar(sessionPhone, '(prueba) Elige una secretaria para pasarle lista.', { tipo: 'test' }); return }
  const md = await brain('secretaria')
  const { data: sec } = await supabase.from('secretaries').select('*').eq('id', secId).maybeSingle()
  if (!sec) { await enviar(sessionPhone, '(prueba) No encontré esa secretaria.', { tipo: 'test' }); return }
  const nombre = (sec.full_name || '').split(' ')[0]
  const hoy = secHoy()
  const { data: pend } = await supabase.from('secretary_tasks').select('*').eq('secretary_id', secId).eq('date', hoy).eq('status', 'pendiente').is('answered_at', null).order('slot')
  if (!pend || !pend.length) { await enviar(sessionPhone, '(prueba) ' + nombre + ' no tiene actividades pendientes hoy. Asígnale tareas en Seguimiento (o con "tarea ' + nombre.toLowerCase() + ' …") y vuelve a pasar lista.', { tipo: 'test' }); return }
  let idx = 0
  for (const tk of pend) { idx++; tk.ask_index = idx; await supabase.from('secretary_tasks').update({ ask_index: idx, asked_at: new Date().toISOString(), reminded_at: null }).eq('id', tk.id) }
  const lista = pend.map(t => t.ask_index + '. ' + t.title).join('\n')
  await enviar(sessionPhone, secTpl(md, 'PREGUNTA', { nombre, lista, momento: 'hoy' }, 'Hola {nombre} 👋 ¿cómo va todo? Pasando lista de tus actividades de {momento}:\n\n{lista}\n\nRespóndeme *LISTO* si ya completaste todo, o los *números* de lo que ya está (ej: 1 y 3). 🙌'), { tipo: 'secretaria' })
}

// Un lead de prueba "escribe" al número del proyecto que nombra, como en real. Antes
// entraba por la corporativa o, si no estaba conectada, por el PRIMER número conectado
// (16 sep: Brisas), y ese proyecto se imponía al que decía el mensaje.
const SES_SIN_NUMERO = { row: { id: 'legacy', is_corporate: true, label: 'PRUEBA', project_id: null }, sock: null }
async function sesionDePruebaLead(ph, texto, pid) {
  // la conversación ya empezada sigue por el mismo número (si no, se partiría en dos chats)
  const { data: cv } = await supabase.from('whatsapp_conversations').select('session_id').eq('phone', ph).order('last_message_at', { ascending: false }).limit(1)
  if (cv && cv[0]) return (cv[0].session_id && SESSIONS.get(cv[0].session_id)) || SES_SIN_NUMERO
  // proyecto elegido en Probar Bot = se escribe a SU número
  if (pid) for (const s of SESSIONS.values()) if (s.row.project_id === pid) return s
  const { pr } = pid ? { pr: { id: pid } } : await detectarProyecto(texto)
  if (pr) for (const s of SESSIONS.values()) if (s.row.project_id === pr.id) return s
  for (const s of SESSIONS.values()) if (s.row.is_corporate) return s
  return SES_SIN_NUMERO                          // sin número de proyecto: el bot pregunta cuál
}

async function procesarPruebas() {
  const { data } = await supabase.from('bot_test_messages').select('*').eq('status', 'pendiente').order('created_at').limit(5)
  for (const t of (data || [])) {
    const ph = String(t.session_phone).replace(/\D/g, '')
    const d9 = ph.slice(-9)
    const prof = t.profile || 'lead'
    try {
      if (prof === 'purge') { await purgarPruebas(); await supabase.from('bot_test_messages').update({ status: 'procesado', processed_at: new Date().toISOString() }).eq('id', t.id); continue }

      TEST_ACTIVE = ph
      if (prof === 'cobranza_now') { TEST_PROFILES.set(d9, 'cliente'); await cobranzaTest(t.emulate_id, ph) }
      else if (prof === 'pasar_lista_now') { TEST_PROFILES.set(d9, 'secretaria'); await pasarListaTest(t.emulate_id, ph) }
      else {
        // lead nuevo: el proyecto elegido en Probar Bot es el NUMERO al que escribe, igual
        // que en WhatsApp real (cada proyecto tiene su número y ese número manda). Sin
        // proyecto elegido, se detecta del mensaje como en la corporativa.
        if (prof === 'lead') {
          const { data: exL } = await supabase.from('leads').select('id').ilike('phone', '%' + d9 + '%').limit(1)
          if (!exL || !exL.length) {
            const pr = t.project_id ? { id: t.project_id } : (await detectarProyecto(t.text || '')).pr
            await supabase.from('leads').insert({ full_name: 'POR CONFIRMAR', phone: ph, source: 'whatsapp', status: 'nuevo', project_id: pr?.id || null, is_test: true, optin_whatsapp: true, optin_date: new Date().toISOString() }).then(() => {}).catch(() => {})
          }
        }
        const tipo = prof === 'cliente' ? 'cliente' : prof === 'secretaria' ? 'secretaria' : prof === 'gerencia' ? 'gerencia' : null
        TEST_PROFILES.set(d9, tipo)
        const jid = jidDe(ph)
        // pseudo-sesión de prueba (TEST_ACTIVE evita tocar WhatsApp real de todos modos)
        const sesTest = prof === 'lead' ? await sesionDePruebaLead(ph, t.text || '', t.project_id) : (sesCorporativa() || SES_SIN_NUMERO)
        await manejarEntrante(sesTest, jid, jid, t.text || '', prof === 'lead' ? undefined : 'PRUEBA')
        // marcar como PRUEBA solo las sesiones sintéticas (lead/gerencia). Cliente/secretaria
        // usan el teléfono REAL de la entidad emulada, así que NO se marcan (son datos reales).
        if (prof === 'lead' || prof === 'gerencia') {
          await supabase.from('leads').update({ is_test: true }).ilike('phone', '%' + d9 + '%').eq('is_test', false).then(() => {}).catch(() => {})
          await supabase.from('whatsapp_conversations').update({ is_test: true }).eq('phone', ph).then(() => {}).catch(() => {})
        }
      }
      await supabase.from('bot_test_messages').update({ status: 'procesado', processed_at: new Date().toISOString() }).eq('id', t.id)
    } catch (e) {
      log('[TEST] error:', String(e.message || e))
      await supabase.from('bot_test_messages').update({ status: 'error', error: String(e.message || e) }).eq('id', t.id)
    } finally {
      TEST_ACTIVE = null
      TEST_PROFILES.delete(d9)
    }
  }
}
setInterval(async () => { if (_procPruebasBusy) return; _procPruebasBusy = true; try { await procesarPruebas() } catch (e) {} finally { _procPruebasBusy = false } }, 20000)
