// ============================================================================
// VERIFICAR Y ARMAR META DESDE EL DROPLET — sin mostrar ningun token
// ----------------------------------------------------------------------------
//   node cobranza_meta.js listo               TODO de una: numero, cuenta, webhook, plantillas y Claude
//   node cobranza_meta.js verificar           estado del numero (¿coexistencia?)
//   node cobranza_meta.js waba                encuentra el id de la cuenta de WhatsApp
//   node cobranza_meta.js crear_plantillas    crea en Meta las 5 plantillas de cobranza
//   node cobranza_meta.js crear_plantilla_firma  crea el aviso de firma de gastos a la socia (19 dic)
//   node cobranza_meta.js crear_plantillas_seguimiento <url foto 1> <url foto 3>  seguimiento a leads (MARKETING, 28 dic)
//   node cobranza_meta.js plantillas [WABA]   plantillas y si Meta ya las aprobo
//   node cobranza_meta.js suscribir [WABA]    conecta la app a la cuenta (webhook)
//   node cobranza_meta.js sincronizar         coexistencia: suscribe y pide contactos + historial (24 h)
//   node cobranza_meta.js textos              los textos, para pegarlos a mano
//   node cobranza_meta.js ia                  prueba la clave de Claude (cuesta centesimas de centavo)
// Lee el .env de esta carpeta. Nada de esto le envia mensajes a un cliente.
// ============================================================================
require('dotenv').config()
const WA = require('./cloudapi')
const { PLANTILLAS, PLANTILLAS_TIPO, plantillasTipoDe, PLANTILLA_COMPROBANTE, paraMetaComprobante, PLANTILLA_FIRMA, MARCAS, comoSeVe, paraMeta, plantillasDe } = require('./plantillas_cobranza')

const [, , cmd, arg] = process.argv
const ok = t => console.log('✅ ' + t)
const mal = t => console.log('❌ ' + t)
const nota = t => console.log('   ' + t)
const titulo = t => console.log('\n=== ' + t + ' ===')
const IDIOMA = process.env.WA_PLANTILLA_IDIOMA || 'es'

function hayToken() {
  if (process.env.WA_PHONE_NUMBER_ID && process.env.WA_TOKEN) return true
  mal('Faltan WA_PHONE_NUMBER_ID o WA_TOKEN en el .env')
  return false
}

async function verificar() {
  if (!hayToken()) return
  let d
  try { d = await WA.infoNumero() }
  catch (e) {
    // algunos campos solo existen para ciertas cuentas: se reintenta con lo basico
    nota('(reintento con campos basicos: ' + e.message.slice(0, 120) + ')')
    d = await WA.infoNumero('display_phone_number,verified_name,name_status,quality_rating,status')
  }
  ok('El token funciona y ve el numero ' + (d.display_phone_number || '?'))
  nota('Nombre visible: ' + (d.verified_name || '?') + '  (' + (d.name_status || 'sin dato') + ')')
  nota('Estado: ' + (d.status || '?') + ' · calidad: ' + (d.quality_rating || 'sin calificacion') + ' · plataforma: ' + (d.platform_type || '?'))
  if (d.is_on_biz_app === true && d.platform_type === 'CLOUD_API') ok('COEXISTENCIA: la app del celular y la API conviven en este numero. La secretaria sigue usando su app.')
  else if (d.is_on_biz_app === false) nota('No esta en coexistencia: el numero solo funciona por la API (no en una app de celular).')
  else nota('Meta no informo si hay coexistencia (is_on_biz_app): avisale a Claude con esta salida.')
  if (d.throughput) nota('Velocidad maxima: ' + JSON.stringify(d.throughput))
}

// Devuelve el id de la cuenta de WhatsApp: el del argumento, el del .env o el que encuentre solo.
async function cuenta(silencioso = false) {
  // el argumento es el id de la WABA solo si es un número: `crear_plantillas century` lo usa como marca
  if (arg && /^\d+$/.test(String(arg).trim())) return String(arg).trim()
  const r = await WA.buscarWaba()
  if (r.id) { if (!silencioso) ok('Cuenta de WhatsApp (WABA): ' + r.id + '   [la encontro por ' + r.via + ']'); return r.id }
  if (r.varias) {
    mal('Este token alcanza VARIAS cuentas de WhatsApp: ' + r.varias.join(', '))
    nota('Elige una y pasala: node cobranza_meta.js ' + (cmd || 'plantillas') + ' ' + r.varias[0])
    return null
  }
  mal('No pude averiguar el id de la cuenta de WhatsApp')
  for (const i of r.intentos) nota('· ' + i)
  nota('Sacalo de Administrador de WhatsApp → Configuracion de la cuenta (o del asset_id= de la URL) y pasalo:')
  nota('node cobranza_meta.js ' + (cmd || 'plantillas') + ' EL_ID')
  return null
}

async function waba() {
  if (!hayToken()) return
  const id = await cuenta()
  if (!id) return
  try {
    const c = await WA.infoCuenta(id)
    nota('Nombre de la cuenta: ' + (c.name || '?'))
  } catch (e) { nota('(no pude leer el nombre de la cuenta: ' + e.message.slice(0, 90) + ')') }
  try {
    const n = await WA.numerosDe(id)
    const propio = (n.data || []).some(x => String(x.id) === String(process.env.WA_PHONE_NUMBER_ID))
    nota('Numeros de la cuenta: ' + (n.data || []).map(x => x.display_phone_number + ' (id ' + x.id + ')').join(', '))
    if (propio) ok('El numero del .env pertenece a esta cuenta')
    else mal('OJO: el numero del .env NO figura en esta cuenta. Revisa WA_PHONE_NUMBER_ID.')
  } catch (e) { nota('(no pude listar los numeros: ' + e.message.slice(0, 90) + ')') }
  nota('Para no volver a buscarlo, en el .env: WA_WABA_ID=' + id)
}

async function suscribir() {
  if (!hayToken()) return
  const id = await cuenta()
  if (!id) return
  const r = await WA.suscribirApp(id)
  if (r.success) ok('La app quedo suscrita a la cuenta ' + id + ': Meta ya manda los mensajes al webhook')
  const l = await WA.appsSuscritas(id)
  nota('Apps suscritas: ' + ((l.data || []).map(a => (a.whatsapp_business_api_data?.name || a.name || '?')).join(', ') || 'ninguna'))
}

// Coexistencia (el numero en el celular Y en la API): Meta exige, dentro de las 24 h
// de conectarlo, pedir la copia de los contactos y del historial del celular; si no,
// hay que desconectarlo y empezar de nuevo. Lo corre el script 11 al estrenar numero.
async function sincronizar() {
  if (!hayToken()) return
  let d = {}
  try { d = await WA.infoNumero('display_phone_number,platform_type,is_on_biz_app') }
  catch (e) { nota('(no pude leer el numero: ' + e.message.slice(0, 120) + ')') }
  if (d.is_on_biz_app === false) { nota('El numero no esta en coexistencia (solo API): no hay nada que sincronizar.'); return }
  const id = await cuenta()
  if (id) {
    try { const r = await WA.suscribirApp(id); if (r.success) ok('App suscrita a la cuenta ' + id + ': los mensajes de los clientes llegan al webhook') }
    catch (e) { mal('suscribir la app: ' + e.message.slice(0, 200)) }
  }
  for (const [tipo, que] of [['smb_app_state_sync', 'los contactos'], ['history', 'el historial de chats']]) {
    try { await WA.sincronizarApp(tipo); ok('Meta empezo a copiar ' + que + ' del celular') }
    catch (e) { mal(que + ': ' + e.message.slice(0, 220)) }
  }
  nota('Si el historial da error porque se eligio NO compartirlo, no pasa nada: el agente no lo usa.')
}

const icono = s => s === 'APPROVED' ? '✅' : s === 'REJECTED' ? '❌' : s === 'PAUSED' || s === 'DISABLED' ? '🛑' : '⏳'

async function plantillas() {
  if (!hayToken()) return
  const id = await cuenta()
  if (!id) return
  const lista = (await WA.listarPlantillas(id)).data || []
  const nuestras = PLANTILLAS.map(p => p.nombre)
  if (!lista.length) { nota('No hay plantillas creadas todavia. Creaalas con: node cobranza_meta.js crear_plantillas'); return }
  for (const p of lista.filter(x => nuestras.includes(x.name)).concat(lista.filter(x => !nuestras.includes(x.name))))
    console.log(icono(p.status) + ' ' + p.name + ' · ' + p.status + ' · ' + p.category + ' · ' + p.language
      + (p.rejected_reason && p.rejected_reason !== 'NONE' ? ' · motivo: ' + p.rejected_reason : '')
      + (nuestras.includes(p.name) ? '' : '   (no es de cobranza)'))
  const faltan = nuestras.filter(n => !lista.some(x => x.name === n))
  if (faltan.length) nota('FALTAN por crear: ' + faltan.join(', '))
  const aprobadas = lista.filter(x => nuestras.includes(x.name) && x.status === 'APPROVED')
  if (aprobadas.length === nuestras.length) ok('Las ' + nuestras.length + ' plantillas de cobranza estan aprobadas. Sus nombres ya estan en el panel (sql/107): se pueden prender los avisos.')
  else if (!faltan.length) nota('Meta todavia esta revisando alguna. Suele tardar de minutos a 24 h.')
}

async function crearPlantillas(conTitulo = false) {
  if (!hayToken()) return
  const id = await cuenta()
  if (!id) return
  let ya = []
  try { ya = (await WA.listarPlantillas(id)).data || [] } catch (e) { nota('(no pude leer las existentes: ' + e.message.slice(0, 90) + ')') }
  // sql/166: `crear_plantillas century` crea las copias con la marca de esa clave
  // (plantillas_cobranza.js → MARCAS). Sin argumento: las de Urbis + la interna.
  // 29 oct: `crear_plantillas_titulo [marca]` crea solo las nuevas CON TÍTULO
  // (PLANTILLAS_TIPO); el agente las usa apenas Meta las aprueba.
  let lista = conTitulo ? PLANTILLAS_TIPO : PLANTILLAS
  if (arg) {
    const m = MARCAS[String(arg).toLowerCase()]
    if (!m) { mal('Marca desconocida: ' + arg + '. Conocidas: ' + Object.keys(MARCAS).join(', ')); return }
    lista = conTitulo ? plantillasTipoDe(m.prefijo, m.marca) : plantillasDe(m.prefijo, m.marca)
    nota('Plantillas de ' + m.marca + ' (prefijo ' + m.prefijo + ')')
  }
  for (const p of lista) {
    const existe = ya.find(x => x.name === p.nombre && x.language === IDIOMA)
    if (existe) { nota(icono(existe.status) + ' ' + p.nombre + ' ya existe (' + existe.status + '): no se toca') ; continue }
    try {
      const r = await WA.crearPlantilla(id, paraMeta(p, IDIOMA))
      ok(p.nombre + ' creada · ' + (r.status || 'PENDING') + (r.category ? ' · ' + r.category : ''))
      if (r.category && r.category !== 'UTILITY') nota('   ⚠ Meta la puso en ' + r.category + ' y no en Utilidad: avisale a Claude.')
    } catch (e) { mal(p.nombre + ': ' + e.message.slice(0, 220)) }
  }
  console.log('')
  nota('Meta las revisa sola (de minutos a 24 h). Para ver como van:')
  nota('node cobranza_meta.js plantillas')
}

// 29 oct 2026: la plantilla de la boleta al cliente (con el PDF de encabezado).
// Meta exige un archivo de ejemplo: se arma aquí un PDF mínimo de una página.
function pdfEjemplo() {
  const txt = 'BT /F1 18 Tf 72 720 Td (COMPROBANTE DE PAGO - EJEMPLO) Tj ET'
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + txt.length + ' >>\nstream\n' + txt + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const pos = []
  objs.forEach((o, i) => { pos.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n' })
  const xref = out.length
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'
  return Buffer.from(out, 'latin1')
}
async function crearComprobante() {
  if (!hayToken()) return
  const id = await cuenta()
  if (!id) return
  const p = PLANTILLA_COMPROBANTE
  try {
    const ya = ((await WA.listarPlantillas(id)).data || []).find(x => x.name === p.nombre && x.language === IDIOMA)
    if (ya) { nota(icono(ya.status) + ' ' + p.nombre + ' ya existe (' + ya.status + '): no se toca'); return }
  } catch (e) { nota('(no pude leer las existentes: ' + e.message.slice(0, 90) + ')') }
  try {
    const h = await WA.subirEjemploPlantilla(pdfEjemplo(), 'application/pdf', 'comprobante_ejemplo.pdf')
    const r = await WA.crearPlantilla(id, paraMetaComprobante(h, IDIOMA))
    ok(p.nombre + ' creada · ' + (r.status || 'PENDING') + (r.category ? ' · ' + r.category : ''))
    if (r.category && r.category !== 'UTILITY') nota('   ⚠ Meta la puso en ' + r.category + ' y no en Utilidad: avisale a Claude.')
    nota('Así le llega al cliente (con el PDF arriba):\n' + comoSeVe(p))
  } catch (e) { mal(p.nombre + ': ' + e.message.slice(0, 300)) }
}

// 19 dic 2026: la plantilla del aviso de firma de gastos a la socia (avisos_firma.js)
// Las tres de seguimiento a leads. Llevan foto de ejemplo: se pasan los enlaces de las
// fotos del proyecto en el orden de las plantillas que la usan. No le escribe a nadie.
async function crearPlantillasSeguimiento() {
  if (!hayToken()) return
  const SEG = require('./seguimiento_ventas')
  const fotos = process.argv.slice(3)
  const conFoto = SEG.PLANTILLAS_SEGUIMIENTO.filter(p => p.media)
  if (fotos.length !== conFoto.length || fotos.some(f => !/^https:/.test(f))) { mal('Faltan los enlaces de las ' + conFoto.length + ' fotos'); return }
  const id = process.env.WA_WABA_ID || (await WA.buscarWaba()).id
  if (!id) { mal('No encontré la cuenta de WhatsApp'); return }
  const ya = (await WA.listarPlantillas(id)).data || []
  for (const p of SEG.PLANTILLAS_SEGUIMIENTO) {
    const existe = ya.find(x => x.name === p.nombre && x.language === IDIOMA)
    if (existe) { nota(icono(existe.status) + ' ' + p.nombre + ' ya existe (' + existe.status + '): no se toca'); continue }
    try {
      let handle = null
      if (p.media) {
        const r = await fetch(fotos[conFoto.indexOf(p)])
        if (!r.ok) throw new Error('no pude bajar la foto (' + r.status + ')')
        handle = await WA.subirEjemploPlantilla(Buffer.from(await r.arrayBuffer()), 'image/jpeg', p.nombre + '.jpg')
      }
      const r = await WA.crearPlantilla(id, SEG.paraMeta(p, IDIOMA, handle))
      ok(p.nombre + ' creada · ' + (r.status || 'PENDING') + (r.category ? ' · ' + r.category : ''))
    } catch (e) { mal(p.nombre + ': ' + e.message.slice(0, 220)) }
  }
}

async function crearPlantillaFirma() {
  if (!hayToken()) return
  const id = await cuenta()
  if (!id) return
  const p = PLANTILLA_FIRMA
  try {
    const ya = ((await WA.listarPlantillas(id)).data || []).find(x => x.name === p.nombre && x.language === IDIOMA)
    if (ya) { nota(icono(ya.status) + ' ' + p.nombre + ' ya existe (' + ya.status + (ya.rejected_reason && ya.rejected_reason !== 'NONE' ? ' · motivo: ' + ya.rejected_reason : '') + '): no se toca'); return }
  } catch (e) { nota('(no pude leer las existentes: ' + e.message.slice(0, 90) + ')') }
  try {
    const r = await WA.crearPlantilla(id, paraMeta(p, IDIOMA))
    ok(p.nombre + ' creada · ' + (r.status || 'PENDING') + (r.category ? ' · ' + r.category : ''))
    if (r.category && r.category !== 'UTILITY') nota('   ⚠ Meta la puso en ' + r.category + ' y no en Utilidad: avisale a Claude.')
    nota('Así le llega a la socia:\n' + comoSeVe(p))
    nota('Meta la revisa sola (de minutos a 24 h). Para ver cómo va: node cobranza_meta.js plantillas')
  } catch (e) { mal(p.nombre + ': ' + e.message.slice(0, 300)) }
}

function textos() {
  for (const p of (arg === 'titulo' ? PLANTILLAS_TIPO : PLANTILLAS)) {
    titulo(p.nombre)
    console.log('Cuando sale: ' + p.cuando)
    console.log('Categoria: Utilidad · Idioma: Español · sin encabezado, sin pie, sin botones (la linea en cursiva va dentro del cuerpo)')
    console.log('\nCUERPO (pegar tal cual):\n' + p.cuerpo)
    console.log('\nEJEMPLOS: ' + p.ejemplo.map((e, i) => '{{' + (i + 1) + '}} ' + e).join(' · '))
    console.log('ASI LE LLEGA AL CLIENTE:\n' + comoSeVe(p))
  }
}

async function probarIA() {
  const clave = process.env.COBRANZA_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY
  if (!clave) { mal('No hay COBRANZA_ANTHROPIC_API_KEY ni ANTHROPIC_API_KEY en el .env'); return }
  if (!process.env.COBRANZA_ANTHROPIC_API_KEY) nota('Ojo: se esta usando la clave GENERAL. Lo recomendado es COBRANZA_ANTHROPIC_API_KEY.')
  const { Anthropic } = require('@anthropic-ai/sdk')
  const ia = new Anthropic({ apiKey: clave })
  try {
    const r = await ia.messages.create({ model: 'claude-haiku-4-5', max_tokens: 5, messages: [{ role: 'user', content: 'Responde solo: ok' }] })
    ok('La clave de Claude funciona (' + r.model + ')')
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) mal('La clave es invalida o fue anulada')
    else if (e instanceof Anthropic.PermissionDeniedError) mal('La clave no tiene permiso (¿workspace sin credito o con limite alcanzado?)')
    else if (e instanceof Anthropic.RateLimitError) mal('Limite alcanzado: revisa el limite de gasto del workspace')
    else mal('Error de Claude: ' + (e.status || '') + ' ' + String(e.message).slice(0, 200))
  }
}

// Todo el chequeo de una sola vez: es la salida que se le pasa a Claude.
async function listo() {
  const paso = async (t, f) => { titulo(t); try { await f() } catch (e) { mal(String(e.message || e).slice(0, 300)) } }
  await paso('NUMERO', verificar)
  await paso('CUENTA DE WHATSAPP', waba)
  await paso('WEBHOOK (apps suscritas)', async () => {
    if (!hayToken()) return
    const id = await cuenta(true)
    if (!id) return
    const l = await WA.appsSuscritas(id)
    const apps = (l.data || []).map(a => (a.whatsapp_business_api_data?.name || a.name || '?'))
    if (apps.length) ok('Suscritas: ' + apps.join(', '))
    else mal('Ninguna app suscrita: los mensajes de los clientes NO llegan. Corre: node cobranza_meta.js suscribir')
  })
  await paso('PLANTILLAS', plantillas)
  await paso('CLAUDE', probarIA)
  titulo('FIN')
  nota('Copia todo esto y pegaselo a Claude.')
}

const cmds = { listo, verificar, waba, suscribir, sincronizar, plantillas, crear_plantillas: () => crearPlantillas(false), crear_plantillas_titulo: () => crearPlantillas(true), crear_comprobante: crearComprobante, crear_plantilla_firma: crearPlantillaFirma, crear_plantillas_seguimiento: crearPlantillasSeguimiento, textos, ia: probarIA }
if (!cmds[cmd]) {
  console.log('Uso: node cobranza_meta.js listo | verificar | waba | crear_plantillas [marca] | crear_plantillas_titulo [marca] | crear_plantilla_firma | plantillas [WABA] | suscribir [WABA] | sincronizar | textos [titulo] | ia')
  process.exit(1)
}
Promise.resolve(cmds[cmd]()).catch(e => { mal(String(e.message || e).slice(0, 400)); process.exit(1) })
