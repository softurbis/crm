// ============================================================================
// AGENTE DE COBRANZA — API oficial de WhatsApp + Claude Haiku       [sep 2026]
// ----------------------------------------------------------------------------
// Proceso APARTE del bot de leads (index.js, Baileys): otro pm2. Desde el 27 oct
// 2026 es el MISMO numero: el +51 960 487 000 (Praderas de Cashibo) es el numero
// unico de cobranza y consultas de TODOS los proyectos, en COEXISTENCIA (el chip
// sigue en el celular + Baileys, y ademas en la API oficial de Meta a traves del
// conector de C-Soft, que reenvia el webhook tal cual a este proceso).
//
//  · REPARTO (quien_escribe.js): si el telefono esta en la ficha de un cliente
//    de cualquier proyecto, contesta ESTE agente y Baileys se calla; si no, es
//    lead: lo atiende el bot de ventas y aqui se ignora. Nunca contestan los dos.
//  · Entra un mensaje por el webhook de Meta → se guarda → el agente contesta.
//  · El agente solo conoce al cliente cuyo celular VALIDADO es el que escribe.
//    Las herramientas resuelven al cliente desde el telefono del chat: el modelo
//    nunca recibe ni puede pasar un id de cliente. Numero no registrado =
//    respuesta fija, sin IA y sin ningun dato.
//  · Voucher → cobranza_pagos_reportados. NO toca daily_income: eso lo hace la
//    secretaria al validar (validar_pago_reportado, sql/76).
//  · Si la secretaria escribe (panel o celular), el agente se calla en ese chat y vuelve
//    solo tras unas horas sin que ella escriba (vuelta_agente.js, 30 dic).
//  · Los avisos programados son PLANTILLAS aprobadas por Meta: fuera de la
//    ventana de 24 h Meta no deja mandar texto libre.
//
// Correr:  pm2 start cobranza.js --name cobranza-agente
// .env:    SUPABASE_URL, SUPABASE_SERVICE_KEY, WA_PHONE_NUMBER_ID, WA_TOKEN,
//          WA_APP_SECRET (secreto de la app C-Soft: firma del webhook; sin el no entra nada),
//          WA_VERIFY_TOKEN, COBRANZA_ANTHROPIC_API_KEY (si falta usa ANTHROPIC_API_KEY),
//          R2_WORKER / R2_BOT_SECRET / R2_PUBLIC_URL, TELEGRAM_BOT_TOKEN (opcional)
// Sin WA_TOKEN arranca igual: sirve para probar desde el panel (Cobranza IA → Probar).
// ============================================================================
require('dotenv').config()
const crypto = require('crypto')
const { createClient } = require('@supabase/supabase-js')
const { Anthropic } = require('@anthropic-ai/sdk')
const WA = require('./cloudapi')
const { PLANTILLAS, PLANTILLAS_TIPO, TIPO, MARCAS, comoSeVe, marcarPlantilla, nombreBase } = require('./plantillas_cobranza')
const { subirAR2 } = require('./r2')
const TG = require('./telegram')
const { esClienteRegistrado } = require('./quien_escribe')

const log = (...a) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...a)
const SB_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY
if (!process.env.SUPABASE_URL || !SB_KEY) { console.error('Faltan SUPABASE_URL / SUPABASE_SERVICE_KEY en .env'); process.exit(1) }
const supabase = createClient(process.env.SUPABASE_URL, SB_KEY)

// Clave PROPIA de cobranza: su gasto se ve aparte y se puede anular sin romper
// el asistente interno del bot. Si no esta, usa la general (y lo avisa).
const CLAVE_IA = process.env.COBRANZA_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY || ''
const CLAVE_PROPIA = !!process.env.COBRANZA_ANTHROPIC_API_KEY
const ia = CLAVE_IA ? require('./uso_ia').envolver(new Anthropic({ apiKey: CLAVE_IA, maxRetries: 2, timeout: 60000 }), { supabase, log, origen: 'cobranza' }) : null
const REGLA_NUMERO = require('./numero_operacion')
const WA_LISTO = !!(process.env.WA_PHONE_NUMBER_ID && process.env.WA_TOKEN)
const PUERTO = Number(process.env.COBRANZA_PUERTO || process.env.WA_PUERTO || 8090)
const MODELO_POR_DEFECTO = 'claude-haiku-4-5'

// ---------- utilidades ----------
const TZ = 'America/Lima'
const hoyLima = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ })
const horaLima = () => new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const dig = t => String(t || '').replace(/\D/g, '')
const nueve = t => dig(t).slice(-9)
const soles = n => 'S/ ' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const monto2 = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const diasEntre = (a, b) => Math.round((new Date(a + 'T12:00:00Z') - new Date(b + 'T12:00:00Z')) / 86400000)
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const fechaCorta = iso => iso ? String(iso).slice(8, 10) + '/' + String(iso).slice(5, 7) + '/' + String(iso).slice(0, 4) : ''
const espera = ms => new Promise(r => setTimeout(r, ms))
const nombrePila = full => { const p = String(full || '').trim().split(/\s+/)[0] || ''; return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : 'cliente' }
const loteDe = v => `Mz ${v?.lot?.mz ?? '?'} Lt ${v?.lot?.lt ?? '?'}`
const esFecha = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))
// medianoche de Lima en UTC (Peru no tiene horario de verano)
const inicioDiaLima = iso => new Date(iso + 'T05:00:00Z').toISOString()
const fechaLima = ts => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ })

let CFG = {}
async function config() {
  const { data, error } = await supabase.from('cobranza_config').select('*').eq('id', 1).maybeSingle()
  if (error) { log('config:', error.message, '(¿falta correr sql/76?)'); return CFG }
  CFG = data || {}
  return CFG
}

// ============================================================================
// QUIEN ESCRIBE: la unica puerta a los datos
// ============================================================================
// Clientes cuyo celular VALIDADO y habilitado para el bot es este numero. Es la
// misma regla de la cobranza de siempre (telefonosBot en index.js): si en la
// ficha el numero no esta marcado y validado, el agente no da ningun dato.
async function clientesDelTelefono(phone) {
  const p9 = nueve(phone)
  if (p9.length < 9) return []
  const { data, error } = await supabase.from('clients')
    .select('id, full_name, phone, phone_valid, phone_bot, phone2, phone2_valid, phone2_bot')
    .or(`phone.ilike.%${p9}%,phone2.ilike.%${p9}%`).limit(20)
  if (error) { log('clientes:', error.message); return [] }
  return (data || []).filter(c =>
    (nueve(c.phone) === p9 && c.phone_valid && c.phone_bot !== false) ||
    (nueve(c.phone2) === p9 && c.phone2_valid && c.phone2_bot))
}
function telefonosBot(c) {
  const out = []
  if (c?.phone && c.phone_valid && c.phone_bot !== false) out.push(dig(c.phone))
  if (c?.phone2 && c.phone2_valid && c.phone2_bot) out.push(dig(c.phone2))
  return [...new Set(out.map(t => t.length === 9 ? '51' + t : t))]
}

const COLS_VENTA = 'id, client_id, co_client_id, status, monthly_amount, auto_cobranza, total_sale_price, initial_amount_paid, financed_amount, lot:lots!inner(id, mz, lt, project:projects(id, name)), installments(id, installment_number, amount, amount_paid, due_date, status)'
async function ventasDe(clientIds) {
  if (!clientIds || !clientIds.length) return []
  const [a, b] = await Promise.all([
    supabase.from('sales').select(COLS_VENTA).in('client_id', clientIds).in('status', ['en_proceso', 'pagado']),
    supabase.from('sales').select(COLS_VENTA).in('co_client_id', clientIds).in('status', ['en_proceso', 'pagado']),
  ])
  const m = new Map()
  for (const s of [...(a.data || []), ...(b.data || [])]) m.set(s.id, s)
  return [...m.values()]
}
function cuotasPendientes(v, hoy) {
  return (v.installments || [])
    .map(q => ({ ...q, pendiente: Math.round((Number(q.amount) - Number(q.amount_paid)) * 100) / 100 }))
    .filter(q => q.status !== 'pagado' && q.pendiente > 0.004)
    .sort((a, b) => a.installment_number - b.installment_number)
    .map(q => ({ ...q, vencida: q.due_date < hoy }))
}
const r2 = n => Math.round(Number(n || 0) * 100) / 100

// 29 oct 2026 (observaciones de la secretaria): lo vencido CUOTA POR CUOTA con el
// monto de su cronograma, para el aviso y para el agente. Las cuotas enteras
// seguidas del mismo monto van juntas ("Cuotas 11 a 14"); la que tiene una parte
// pagada dice su saldo. Meta no acepta saltos de línea en una variable: va con " · ".
function detalleVencido(vencidas) {
  const entera = q => Math.abs(q.pendiente - Number(q.amount)) < 0.005
  const partes = []
  for (let i = 0; i < vencidas.length;) {
    const q = vencidas[i]
    let j = i
    if (entera(q)) while (j + 1 < vencidas.length && entera(vencidas[j + 1]) && Number(vencidas[j + 1].amount) === Number(q.amount)
      && vencidas[j + 1].installment_number === vencidas[j].installment_number + 1) j++
    if (!entera(q)) partes.push(`Cuota ${q.installment_number}: saldo de S/ ${monto2(q.pendiente)} de S/ ${monto2(q.amount)} (venció el ${fechaCorta(q.due_date)})`)
    else if (j === i) partes.push(`Cuota ${q.installment_number}: S/ ${monto2(q.pendiente)} (venció el ${fechaCorta(q.due_date)})`)
    else partes.push(`Cuotas ${q.installment_number} a ${vencidas[j].installment_number}: S/ ${monto2(q.amount)} cada una (vencieron del ${fechaCorta(q.due_date)} al ${fechaCorta(vencidas[j].due_date)})`)
    i = j + 1
  }
  const txt = partes.join(' · ')
  return txt.length <= 700 ? txt : partes.slice(0, 4).join(' · ') + ` · y ${partes.length - 4} tramo(s) más`
}
// Plata A FAVOR: la cuota que todavía no vence pero ya tiene una parte pagada (cada
// pago completa primero la cuota más antigua y lo que sobra pasa a la siguiente).
// Ese mes el cliente paga MENOS, por única vez.
const aFavor = q => (Number(q.amount_paid) > 0.004 && q.pendiente > 0.004) ? r2(q.amount_paid) : 0

// Los pagos de cuota agrupados por depósito (misma fecha y operación) que NO fueron
// de una cuota exacta ni de varias enteras: de ahí sale un saldo o una plata a favor.
function depositosDistintos(pagos, cuota) {
  if (!(cuota > 0)) return []
  const m = new Map()
  for (const x of pagos) {
    if (x.income_type !== 'cuota') continue
    const k = x.date + '|' + (x.operation_number || '')
    m.set(k, { fecha: x.date, monto: r2((m.get(k)?.monto || 0) + Number(x.amount)) })
  }
  return [...m.values()]
    .map(d => ({ ...d, delta: r2(d.monto - Math.max(1, Math.round(d.monto / cuota)) * cuota) }))
    .filter(d => Math.abs(d.delta) >= 0.05)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
}
// Por qué una cuota quedó con saldo (o con plata a favor), en palabras para el
// cliente. Sale solo si esos depósitos explican EXACTO el monto; si no, null.
function origenDelSaldo(q, deps, cuota, favor = 0) {
  if (!q || !deps.length || !(cuota > 0)) return null
  const neto = r2(deps.reduce((s, d) => s + d.delta, 0))
  const resto = r2(((neto % cuota) + cuota) % cuota)          // lo que queda pagado en la última cuota
  const cuales = (deps.length === 1 ? 'su pago del ' : 'sus pagos del ') + deps.map(d =>
    `${fechaCorta(d.fecha)} (${soles(d.monto)}, ${d.delta < 0 ? soles(-d.delta) + ' menos' : soles(d.delta) + ' más'} que su cuota de ${soles(cuota)})`).join(', ')
  if (favor) return Math.abs(resto - favor) <= 0.05
    ? `Los ${soles(favor)} a favor vienen de ${cuales}: lo pagado de más pasa a la cuota siguiente.` : null
  return Math.abs(r2(cuota - resto) - q.pendiente) <= 0.05
    ? `El saldo de ${soles(q.pendiente)} de la cuota ${q.installment_number} viene de ${cuales}. Cada pago se aplica primero a la cuota más antigua, por eso ese faltante pasó a la última cuota pagada.` : null
}

// ============================================================================
// SEMÁFORO (29 oct 2026, pedido de la secretaria: "que el sistema cuadre bien los
// montos antes de enviar una cobranza incorrecta"). Antes de cada aviso se revisa
// que la cuenta de la venta cuadre; si no, el aviso NO sale y la venta queda
// "🚦 Por revisar" en Cobranza IA → Clientes y avisos, con el motivo:
//   · el cronograma (inicial + separación + cuotas) tiene que dar el precio: la
//     misma cuenta de la ficha del lote ("✓ EL CRONOGRAMA CUADRA")
//   · lo pagado de cada cuota tiene que ser lo que hay en caja para esa cuota
//   · ninguna cuota con más pagado que su monto
//   · ningún pago de la venta (fuera de inicial y separación) sin cuota asignada
// Al 29 oct: 20 de 225 ventas en proceso no cuadran, todas por el cronograma.
// ============================================================================
async function pagosDeVentas(ids) {
  const out = []
  for (let i = 0; i < ids.length; i += 80) {          // de a 80: la lista viaja en la URL
    const grupo = ids.slice(i, i + 80)
    for (let desde = 0; ; desde += 1000) {             // paginado: la API corta en silencio a las 1000
      const { data, error } = await supabase.from('daily_income')
        .select('id, sale_id, installment_id, income_type, amount, date, operation_number, observation')
        .in('sale_id', grupo).order('id').range(desde, desde + 999)
      if (error) throw new Error('pagos: ' + error.message)
      out.push(...(data || []))
      if (!data || data.length < 1000) break
    }
  }
  return out
}
function problemasDeCuadre(v, pagos) {
  const p = []
  const precio = r2(v.total_sale_price)
  const cuotas = v.installments || []
  const perdida = x => x.income_type === 'separacion' && (x.observation || '').toUpperCase().includes('PERDIDA')
  const suma = tipo => r2(pagos.filter(x => x.income_type === tipo && !perdida(x)).reduce((s, x) => s + Number(x.amount), 0))
  if (precio > 0) {
    // igual que la ficha (entradaReal, src/lib/lotes.js): el monto REAL de caja; si no hay, el de la venta
    //   · una separación marcada PERDIDA no cuenta: ese dinero no es parte del precio
    //   · si la separación en caja ya cubre la entrada (precio − financiado), el campo
    //     "inicial" de la venta no se suma otra vez: es el mismo dinero
    const campo = r2(v.initial_amount_paid)
    const entrada = r2(precio - Number(v.financed_amount || 0))
    const iniCaja = suma('inicial'), sepCaja = suma('separacion')
    const sep = sepCaja > 0 ? sepCaja : Math.max(0, r2(entrada - campo))
    const ini = iniCaja > 0 ? iniCaja : sepCaja > 0 ? Math.min(campo, Math.max(0, r2(entrada - sepCaja))) : campo
    const sumaCuotas = r2(cuotas.reduce((s, q) => s + Number(q.amount), 0))
    const dif = r2(ini + sep + sumaCuotas - precio)
    if (Math.abs(dif) > 1) p.push(`El cronograma no cuadra con el precio: inicial ${soles(ini)}${sep > 0 ? ' + separación ' + soles(sep) : ''} + ${cuotas.length} cuotas ${soles(sumaCuotas)} = ${soles(ini + sep + sumaCuotas)}, y el precio es ${soles(precio)} (${soles(Math.abs(dif))} de ${dif > 0 ? 'más' : 'menos'}).`)
  }
  const caja = new Map()
  for (const x of pagos) if (x.installment_id) caja.set(x.installment_id, r2((caja.get(x.installment_id) || 0) + Number(x.amount)))
  for (const q of cuotas.slice().sort((a, b) => a.installment_number - b.installment_number)) {
    const pagado = r2(q.amount_paid)
    const enCaja = caja.get(q.id) || 0
    if (Math.abs(pagado - enCaja) > 0.05) p.push(`La cuota ${q.installment_number} dice pagado ${soles(pagado)}, pero en caja hay ${soles(enCaja)}.`)
    if (pagado > Number(q.amount) + 0.05) p.push(`La cuota ${q.installment_number} tiene pagado ${soles(pagado)}, más que su monto de ${soles(q.amount)}.`)
  }
  const sueltos = pagos.filter(x => !x.installment_id && !['inicial', 'separacion'].includes(x.income_type))
  if (sueltos.length) p.push(`Hay ${soles(sueltos.reduce((s, x) => s + Number(x.amount), 0))} en ${sueltos.length} pago(s) de la venta sin cuota asignada.`)
  return p
}
// venta → [motivos], solo las que NO cuadran. Si no se pueden leer los pagos, error:
// quien llama no manda nada (mejor tarde que una cobranza mal hecha).
async function cuentasQueNoCuadran(ventas) {
  const porVenta = new Map()
  for (const x of await pagosDeVentas(ventas.map(v => v.id))) {
    if (!porVenta.has(x.sale_id)) porVenta.set(x.sale_id, [])
    porVenta.get(x.sale_id).push(x)
  }
  const m = new Map()
  for (const v of ventas) { const p = problemasDeCuadre(v, porVenta.get(v.id) || []); if (p.length) m.set(v.id, p) }
  return m
}
const POR_REVISAR = 'No sale ningún aviso hasta que la cuenta cuadre (se arregla en la ficha del lote, pestaña Cuotas): '
// "Mz B Lt 12", "manzana b lote 12", "lote 12" → la venta que calza
function ventaPorTexto(ventas, texto) {
  const t = String(texto || '').toUpperCase()
  if (!t.trim()) return null
  const mz = (t.match(/\b(?:MZ|MZA|MANZANA)\.?\s*([A-Z0-9]{1,3})\b/) || [])[1]
  const lt = (t.match(/\b(?:LT|LOTE)\.?\s*(\d{1,4})\b/) || [])[1]
  const sinCeros = x => String(x ?? '').trim().toUpperCase().replace(/^0+(?=.)/, '')
  const calzan = ventas.filter(v =>
    (!mz || sinCeros(v.lot.mz) === sinCeros(mz)) && (!lt || sinCeros(v.lot.lt) === sinCeros(lt)))
  return (mz || lt) && calzan.length === 1 ? calzan[0] : null
}

// ============================================================================
// CHATS Y MENSAJES
// ============================================================================
// sql/166: `numeroId` = por qué número de Meta entró el cliente (o por cuál se le
// manda el aviso). El chat lo recuerda y se le contesta siempre por ese mismo.
// Vacío = el principal. Si escribe por otro número, el chat se pasa a ese.
async function chatDe(phone, esPrueba, nombreWhatsapp, numeroId = null) {
  const p = dig(phone)
  const clientes = await clientesDelTelefono(p)
  const ids = clientes.map(c => c.id)
  const nid = numeroId && !WA.esNumeroPropio(numeroId) ? dig(numeroId) : (numeroId ? null : undefined)
  const { data: ya } = await supabase.from('cobranza_chats').select('*').eq('phone', p).eq('es_prueba', !!esPrueba).maybeSingle()
  if (ya) {
    const campos = { client_ids: ids }
    if (nombreWhatsapp && nombreWhatsapp !== ya.nombre_whatsapp) campos.nombre_whatsapp = nombreWhatsapp
    if (nid !== undefined && (nid || null) !== (ya.numero_id || null)) campos.numero_id = nid
    await supabase.from('cobranza_chats').update(campos).eq('id', ya.id)
    return { ...ya, ...campos, clientes }
  }
  const { data: nuevo, error } = await supabase.from('cobranza_chats')
    .insert({ phone: p, es_prueba: !!esPrueba, client_ids: ids, nombre_whatsapp: nombreWhatsapp || null, ...(nid ? { numero_id: nid } : {}) })
    .select('*').single()
  if (error) {
    // otro mensaje del mismo numero lo creo un instante antes
    const { data: otra } = await supabase.from('cobranza_chats').select('*').eq('phone', p).eq('es_prueba', !!esPrueba).maybeSingle()
    if (otra) return { ...otra, clientes }
    throw new Error('no se pudo crear el chat: ' + error.message)
  }
  return { ...nuevo, clientes }
}

// ---------------------------------------------------------------------------
// sql/164 (28 oct): quien usa NOMBRE DE USUARIO de WhatsApp puede llegar sin
// celular; Meta lo identifica con un código propio. Ese chat se guarda con
// phone = 'u:<código>' y queda para la secretaria hasta que lo VINCULE a la ficha
// del cliente (Cobranza IA → Conversaciones). Vinculado, se le contesta al
// celular de la ficha (telefono_vinculado) y lo atiende el agente como a todos.
// ---------------------------------------------------------------------------
const esTel = t => /^\+?\d{8,15}$/.test(String(t || '').trim())
const SIN_NUMERO = 'sin número: falta vincularlo a la ficha del cliente'
const esUsuario = chat => String(chat?.phone || '').startsWith('u:')
function remitente(m, v) {
  const contactos = v?.contacts || []
  for (const x of [m.from, ...contactos.map(c => c.wa_id)]) if (esTel(x)) return { phone: dig(x) }
  const u = String(m.from || m.from_user_id || (contactos.find(c => c.user_id) || {}).user_id || '').trim()
  return u ? { usuario: 'u:' + u } : {}
}
const telDeChat = chat => esUsuario(chat) ? (chat.telefono_vinculado || null) : chat.phone
async function clientesDeChat(fila) {
  if (!esUsuario(fila)) return clientesDelTelefono(fila.phone)
  if (!fila.telefono_vinculado || !(fila.client_ids || []).length) return []
  const { data, error } = await supabase.from('clients')
    .select('id, full_name, phone, phone_valid, phone_bot, phone2, phone2_valid, phone2_bot').in('id', fila.client_ids)
  if (error) { log('clientes del chat:', error.message); return [] }
  return data || []          // los vinculó la secretaria a mano: esa es la validación
}
async function chatDeUsuario(clave, nombreWhatsapp, numeroId = null) {
  const nid = numeroId && !WA.esNumeroPropio(numeroId) ? dig(numeroId) : null
  const { data: ya } = await supabase.from('cobranza_chats').select('*').eq('phone', clave).eq('es_prueba', false).maybeSingle()
  if (ya) {
    const campos = {}
    if (nombreWhatsapp && nombreWhatsapp !== ya.nombre_whatsapp) campos.nombre_whatsapp = nombreWhatsapp
    if (numeroId && (nid || null) !== (ya.numero_id || null)) campos.numero_id = nid
    if (Object.keys(campos).length) await supabase.from('cobranza_chats').update(campos).eq('id', ya.id)
    return { ...ya, ...campos, nombre_whatsapp: nombreWhatsapp || ya.nombre_whatsapp, clientes: await clientesDeChat(ya) }
  }
  const { data: nuevo, error } = await supabase.from('cobranza_chats')
    .insert({ phone: clave, es_prueba: false, client_ids: [], nombre_whatsapp: nombreWhatsapp || null, ...(nid ? { numero_id: nid } : {}) }).select('*').single()
  if (error) {
    const { data: otra } = await supabase.from('cobranza_chats').select('*').eq('phone', clave).eq('es_prueba', false).maybeSingle()
    if (otra) return { ...otra, clientes: [] }
    throw new Error('no se pudo crear el chat sin número: ' + error.message)
  }
  return { ...nuevo, clientes: [] }
}

const ventanaAbierta = chat => !!chat.ultimo_entrante_at && (Date.now() - new Date(chat.ultimo_entrante_at).getTime()) < 23.5 * 3600e3

// Manda texto libre (solo dentro de la ventana de 24 h) y lo deja en el chat.
async function enviarAlCliente(chat, texto, autor, extra = {}) {
  const fila = { chat_id: chat.id, direccion: 'out', autor, texto, estado: 'enviado', ...extra }
  if (chat.es_prueba) fila.estado = 'prueba'
  else if (!WA_LISTO) { fila.estado = 'fallido'; fila.error = 'Falta WA_TOKEN en el servidor: todavía no se puede enviar' }
  else if (!ventanaAbierta(chat)) { fila.estado = 'fallido'; fila.error = 'Pasaron más de 24 h desde el último mensaje del cliente: Meta solo deja escribirle con plantilla' }
  else if (!telDeChat(chat)) { fila.estado = 'fallido'; fila.error = 'Chat sin número: vincúlalo a la ficha del cliente para poder contestarle' }
  else {
    try {
      const r = await WA.enviarTexto(telDeChat(chat), texto, chat.numero_id || null)   // sql/166: por el número del chat
      fila.wa_id = r.messages?.[0]?.id || null
    } catch (e) { fila.estado = 'fallido'; fila.error = String(e.message || e).slice(0, 300) }
  }
  const { error } = await supabase.from('cobranza_mensajes').insert(fila)
  if (error) log('mensaje out:', error.message)
  await supabase.from('cobranza_chats').update({ ultimo_mensaje_at: new Date().toISOString() }).eq('id', chat.id)
  return fila.estado !== 'fallido'
}

// Aviso a la(s) responsable(s) de cobranza por Telegram (si lo tienen vinculado).
// Nunca frena al agente: si falla, el panel igual muestra el chat.
async function avisarResponsables(texto) {
  try {
    if (!TG.activo()) return
    const { data: us } = await supabase.from('profiles').select('phone, active').contains('permisos', ['cobranza'])
    for (const u of (us || []).filter(x => x.active !== false)) {
      const p9 = nueve(u.phone)
      if (p9.length < 9) continue
      const { data: tl } = await supabase.from('telegram_links').select('chat_id').ilike('phone', '%' + p9).limit(1)
      if (tl && tl[0] && tl[0].chat_id) await TG.tgEnviar(tl[0].chat_id, texto)
    }
  } catch (e) { log('aviso a responsables:', String(e.message || e)) }
}

// Telegram a UNA persona por su celular (telegram_links). true = se mandó.
async function avisarTelefono(phone, texto) {
  try {
    const p9 = nueve(phone)
    if (!TG.activo() || p9.length < 9) return false
    const { data: tl } = await supabase.from('telegram_links').select('chat_id').ilike('phone', '%' + p9).limit(1)
    if (!(tl && tl[0] && tl[0].chat_id)) return false
    return !!(await TG.tgEnviar(tl[0].chat_id, texto))
  } catch (e) { log('aviso por telegram:', String(e.message || e)); return false }
}

// 29 oct 2026: aviso a la(s) responsable(s) de cobranza por WHATSAPP (pedido del
// dueño: "que le llegue un mensaje a su wsp"). Primero texto libre (si ella le
// escribió al 960 en las últimas 24 h); si Meta lo rechaza, la plantilla interna
// `urbis_aviso_interno` (plantillas_cobranza.js), si ya está aprobada. Lo que no
// salga por WhatsApp igual llega por Telegram (quien llama también usa
// avisarResponsables). Nunca frena al agente.
const PLANTILLA_INTERNA = 'urbis_aviso_interno'
async function avisarSecretariaWsp(detalle) {
  if (!WA_LISTO) return 0
  let enviados = 0
  try {
    const { data: us } = await supabase.from('profiles').select('phone, active, full_name').contains('permisos', ['cobranza'])
    const tels = [...new Set((us || []).filter(x => x.active !== false).map(x => dig(x.phone)).map(t => t.length === 9 ? '51' + t : t).filter(t => t.length >= 11))]
    if (!tels.length) { log('aviso wsp a secretaria: ningún responsable de cobranza tiene celular en su perfil'); return 0 }
    let aprobadas = null
    const plano = String(detalle || '').replace(/\s+/g, ' ').trim().slice(0, 900)   // Meta no acepta saltos de línea en los parámetros
    for (const tel of tels) {
      try { await WA.enviarTexto(tel, '🔔 *Cobranzas · aviso interno*\n' + detalle + '\n\nPanel → Cobranza IA → Conversaciones'); enviados++; continue }
      catch (e) { if (!/131047|131026|ventana|re-engagement/i.test(String(e.message || e))) log('aviso wsp (texto) a +' + tel + ':', String(e.message || e).slice(0, 160)) }
      // fuera de la ventana de 24 h: plantilla interna, si Meta ya la aprobó
      if (aprobadas === null) aprobadas = (await plantillasAprobadas()) || new Set()
      const nombre = [PLANTILLA_INTERNA, PLANTILLA_INTERNA + '_v2'].find(n => aprobadas.has(n))
      if (!nombre) { log('aviso wsp a +' + tel + ': fuera de ventana y la plantilla ' + PLANTILLA_INTERNA + ' no está aprobada (va solo por Telegram)'); continue }
      try { await WA.enviarPlantilla(tel, nombre, [plano], CFG.plantilla_idioma || 'es'); enviados++ }
      catch (e) { log('aviso wsp (plantilla) a +' + tel + ':', String(e.message || e).slice(0, 160)) }
    }
  } catch (e) { log('aviso wsp a secretaria:', String(e.message || e)) }
  return enviados
}

// sql/164: la secretaria marcó un chat sin número como LEAD ("Pasar a ventas").
// Se le avisa al asesor del proyecto (lead_notify_phone); si no tiene asesor o no
// está en Telegram, a los responsables de cobranza. Sin número no se le puede
// escribir desde el sistema: se le contesta desde el celular del 960.
async function avisosLeadsSinNumero() {
  const { data, error } = await supabase.from('cobranza_chats')
    .select('id, phone, nombre_whatsapp, project:projects(name, lead_notify_phone)').eq('lead_avisar', true).limit(10)
  if (error) return                        // sin sql/164 todavía
  for (const ch of (data || [])) {
    const { data: ult } = await supabase.from('cobranza_mensajes').select('texto').eq('chat_id', ch.id).eq('direccion', 'in')
      .order('created_at', { ascending: false }).limit(3)
    const escribio = (ult || []).map(x => String(x.texto || '').trim()).filter(Boolean).reverse().join(' / ').slice(0, 400) || '(sin texto)'
    const texto = '🆕 *LEAD sin número (nombre de usuario de WhatsApp)*\n'
      + (ch.nombre_whatsapp || 'sin nombre') + ' · ' + (ch.project?.name || 'proyecto sin elegir') + '\n'
      + 'Escribió: ' + escribio + '\n\n'
      + 'No llegó su celular: contéstale desde el WhatsApp Business del celular del 960 (ahí aparece con su nombre de usuario) y pídele su número para registrarlo.'
    const asesor = dig(ch.project?.lead_notify_phone)
    const ok = asesor ? await avisarTelefono(asesor, texto) : false
    if (!ok) await avisarResponsables(texto + (asesor ? '\n\n(El asesor del proyecto no está en Telegram.)' : '\n\n(El proyecto no tiene asesor asignado.)'))
    await supabase.from('cobranza_chats').update({ lead_avisar: false }).eq('id', ch.id)
    log('LEAD SIN NÚMERO pasado a ventas:', ch.phone, ch.project?.name || '')
  }
}

async function pasarAHumano(chat, motivo) {
  if (chat.modo === 'humano') return
  await supabase.from('cobranza_chats').update({ modo: 'humano', motivo_humano: String(motivo || '').slice(0, 300), humano_desde: new Date().toISOString(), humano_por: null }).eq('id', chat.id)
  chat.modo = 'humano'
  if (!chat.es_prueba) {
    const quien = (chat.clientes || []).map(c => c.full_name).join(' / ') || 'número no registrado'
    await avisarResponsables('💬 *COBRANZA — atender chat*\n+' + chat.phone + ' · ' + quien + '\nMotivo: ' + motivo + '\n\nPanel → Cobranza IA → Conversaciones')
  }
}

// ============================================================================
// HERRAMIENTAS DEL AGENTE (todas acotadas al chat que escribe)
// ============================================================================
async function estadoDeCuenta(chat) {
  const hoy = hoyLima()
  const ventas = await ventasDe(chat.client_ids)
  if (!ventas.length) return { mensaje: 'Este número no tiene lotes registrados. No des datos: deriva a la secretaria.' }
  const ids = ventas.map(v => v.id)
  const [pagos, promesas, reportados] = await Promise.all([
    supabase.from('daily_income').select('sale_id, date, amount, income_type, operation_number').in('sale_id', ids).order('date', { ascending: false }).limit(800),
    supabase.from('cobranza_promesas').select('sale_id, fecha_promesa, monto').in('sale_id', ids).eq('estado', 'vigente').eq('es_prueba', !!chat.es_prueba),
    supabase.from('cobranza_pagos_reportados').select('sale_id, monto, fecha').in('client_id', chat.client_ids).eq('estado', 'pendiente').eq('es_prueba', !!chat.es_prueba),
  ])
  return {
    fecha_de_hoy: fechaCorta(hoy),
    titulares: (chat.clientes || []).map(c => c.full_name),
    lotes: ventas.map(v => {
      const cuotas = v.installments || []
      const pend = cuotasPendientes(v, hoy)
      const vencidas = pend.filter(q => q.vencida)
      const proxima = pend.find(q => !q.vencida)
      const prom = (promesas.data || []).find(p => p.sale_id === v.id)
      // 29 oct (secretaria): el detalle por cuota, por qué una cuota tiene saldo y el
      // "por única vez" de la cuota que sale menos por plata a favor
      const pagosVenta = (pagos.data || []).filter(p => p.sale_id === v.id)
      const cuota = Number(v.monthly_amount) || Number(cuotas[0]?.amount) || 0
      const deps = depositosDistintos(pagosVenta, cuota)
      const parcial = vencidas.find(q => q.pendiente < Number(q.amount) - 0.004)
      const sig = proxima && pend.find(q => q.installment_number > proxima.installment_number)
      const favor = proxima && sig ? aFavor(proxima) : 0
      const porDeposito = new Map()
      for (const p of pagosVenta) {
        const k = p.date + '|' + (p.operation_number || '') + '|' + p.income_type
        porDeposito.set(k, { fecha: p.date, monto: r2((porDeposito.get(k)?.monto || 0) + Number(p.amount)), tipo: p.income_type })
      }
      return {
        lote: loteDe(v),
        proyecto: v.lot.project?.name || '',
        situacion: v.status === 'pagado' || !pend.length ? 'lote totalmente pagado' : 'pagando en cuotas',
        cuota_mensual: v.monthly_amount ? soles(v.monthly_amount) : null,
        cuotas_pagadas: cuotas.filter(q => q.status === 'pagado').length,
        cuotas_totales: cuotas.length,
        cuotas_vencidas: vencidas.map(q => ({ numero: q.installment_number, vencio: fechaCorta(q.due_date), monto_de_la_cuota: soles(q.amount), ya_pagado: soles(q.amount_paid), pendiente: soles(q.pendiente) })),
        detalle_vencido: vencidas.length ? detalleVencido(vencidas) : null,
        total_vencido_referencial: soles(vencidas.reduce((s, q) => s + q.pendiente, 0)),
        origen_del_saldo: parcial ? origenDelSaldo(parcial, deps, cuota) : null,
        proxima_cuota: proxima ? {
          numero: proxima.installment_number, vence: fechaCorta(proxima.due_date),
          vence_hoy: proxima.due_date === hoy, dias_para_vencer: diasEntre(proxima.due_date, hoy),
          monto_de_la_cuota: soles(proxima.amount), monto_a_pagar: soles(proxima.pendiente),
          por_unica_vez: favor ? `Por única vez, en la cuota ${proxima.installment_number} paga ${soles(proxima.pendiente)}: la cuota es de ${soles(proxima.amount)} y ya tiene ${soles(favor)} a favor de un pago anterior. Desde la cuota ${sig.installment_number} vuelve a pagar ${soles(sig.amount)}.` : null,
          origen_a_favor: favor ? origenDelSaldo(proxima, deps, cuota, favor) : null,
        } : null,
        saldo_pendiente_total: soles(pend.reduce((s, q) => s + q.pendiente, 0)),
        pagos_distintos_a_la_cuota: deps.slice(0, 8).map(d => ({ fecha: fechaCorta(d.fecha), monto: soles(d.monto), diferencia: d.delta < 0 ? soles(-d.delta) + ' menos que la cuota' : soles(d.delta) + ' más que la cuota' })),
        ultimos_pagos_registrados: [...porDeposito.values()].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3)
          .map(p => ({ fecha: fechaCorta(p.fecha), monto: soles(p.monto), tipo: p.tipo })),
        promesa_de_pago_vigente: prom ? { fecha: fechaCorta(prom.fecha_promesa), monto: prom.monto ? soles(prom.monto) : null } : null,
      }
    }),
    pagos_en_revision: (reportados.data || []).map(p => ({ monto: p.monto ? soles(p.monto) : null, fecha: fechaCorta(p.fecha) })),
  }
}

async function cuentasParaPagar(chat, input) {
  let ventas = await ventasDe(chat.client_ids)
  const una = ventaPorTexto(ventas, input.lote)
  if (una) ventas = [una]
  const proyectos = [...new Set(ventas.map(v => v.lot.project?.id).filter(Boolean))]
  if (!proyectos.length) return { mensaje: 'Sin lotes registrados: deriva a la secretaria.' }
  const { data, error } = await supabase.from('financial_accounts')
    .select('project_id, name, type, account_number, cci, holder_name').in('project_id', proyectos).eq('active', true)
  if (error) return { error: error.message }
  const conDatos = (data || []).filter(c => c.account_number || c.cci)
  if (!conDatos.length) return { mensaje: 'No hay cuentas con número cargado en el sistema. Deriva a la secretaria para que le pase las cuentas.' }
  const nombre = id => ventas.find(v => v.lot.project?.id === id)?.lot.project?.name || ''
  return {
    cuentas: conDatos.map(c => ({
      proyecto: nombre(c.project_id), banco_o_billetera: c.name, tipo: c.type === 'digital_wallet' ? 'billetera' : 'banco',
      numero: c.account_number || null, cci: c.cci || null, titular: c.holder_name || null,
    })),
  }
}

async function registrarPagoReportado(chat, input) {
  const hoy = hoyLima()
  // el voucher: el ultimo adjunto que mando el cliente en ESTE chat. El modelo no
  // elige ninguna URL: asi no se puede "reportar" una imagen de otro chat.
  const { data: adj } = await supabase.from('cobranza_mensajes').select('id, media_url, created_at')
    .eq('chat_id', chat.id).eq('direccion', 'in').not('media_url', 'is', null)
    .order('created_at', { ascending: false }).limit(1)
  const m = (adj || [])[0]
  if (!m || Date.now() - new Date(m.created_at).getTime() > 48 * 3600e3)
    return { error: 'No hay una foto o PDF de voucher reciente en este chat. Pídele que la envíe.' }
  const { data: ya } = await supabase.from('cobranza_pagos_reportados').select('id').eq('mensaje_id', m.id).limit(1)
  if (ya && ya.length) return { ok: true, nota: 'Ese voucher ya estaba registrado para revisión. No lo registres de nuevo.' }

  const ventas = await ventasDe(chat.client_ids)
  const activas = ventas.filter(v => v.status === 'en_proceso')
  const venta = activas.length === 1 ? activas[0] : ventaPorTexto(activas, input.lote)
  const alertas = []
  const op = String(input.numero_operacion || '').trim().toUpperCase()
  const fecha = esFecha(input.fecha) ? input.fecha : null
  const monto = Number(input.monto)
  const quien = (chat.clientes || []).map(c => c.full_name).join(' / ') || '+' + chat.phone
  const cuenta = (venta ? loteDe(venta) + (venta.lot?.project?.name ? ' · ' + venta.lot.project.name : '') : '')
  // 29 oct 2026 (pedido del dueño): el voucher de un pago que YA está registrado en
  // Cuotas no es un pago nuevo. No se registra: el chat pasa a la secretaria y le
  // llega el aviso por WhatsApp (y Telegram) para que ella lo aclare con el cliente.
  // Se reconoce por el mismo número de operación, monto y fecha (sql/278: el número solo
  // no alcanza, el BBVA los reutiliza), o por el mismo monto y fecha en una venta del
  // cliente cuando alguno de los dos no tiene número. El parecido (mismo número, cambia
  // la fecha o el monto) sí se registra, con una alerta para que la secretaria compare.
  if (!chat.es_prueba) {
    let registrado = null
    if (op) {
      const { data, error } = await supabase.rpc('voucher_repetidos_de', { p_op: op, p_monto: monto > 0 ? monto : null, p_fecha: fecha })
      if (error) { log('VOUCHER: no se pudo comprobar si está repetido:', error.message); alertas.push('NO SE PUDO COMPROBAR SI YA ESTÁ REGISTRADO') }
      const iguales = Array.isArray(data) ? data : []
      const rep = iguales.find(x => x.nivel === 'repetido')
      if (rep) registrado = { operation_number: op, amount: monto, date: rep.fecha }
      else for (const x of iguales.slice(0, 2)) alertas.push('MISMO N° DE OPERACIÓN QUE UN PAGO DE ' + soles(x.monto) + ' DEL ' + fechaCorta(x.fecha) + ' (' + (x.proyecto || '') + ' ' + (x.lote || '') + '): COMPARAR')
    }
    if (!registrado && fecha && monto > 0 && ventas.length) {
      const { data } = await supabase.from('daily_income').select('amount, date, operation_number, sale_id')
        .in('sale_id', ventas.map(v => v.id)).eq('date', fecha)
      const sinNumero = n => !n || /^SIN-REF/i.test(n)
      const deps = new Map()   // una cascada es un solo depósito: se suman sus partes
      for (const x of (data || [])) {
        if (op && !sinNumero(x.operation_number)) continue   // otro número: es otro pago
        const k = x.sale_id + '|' + (x.operation_number || '')
        deps.set(k, { ...x, amount: r2((deps.get(k)?.amount || 0) + Number(x.amount)) })
      }
      registrado = [...deps.values()].find(x => Math.abs(x.amount - monto) <= 0.01) || null
    }
    if (registrado) {
      const detalle = quien + (cuenta ? ' (' + cuenta + ')' : '') + ' mandó el voucher de un pago que YA está registrado'
        + ' (op ' + (registrado.operation_number || op || 'sin número') + ', ' + soles(registrado.amount) + ' del ' + fechaCorta(registrado.date) + ')'
        + '. Hay que aclararle qué pago es ese o qué le falta.'
      await pasarAHumano(chat, 'mandó el voucher de un pago que ya está registrado (op ' + (registrado.operation_number || op || '?') + ', ' + soles(registrado.amount) + ' del ' + fechaCorta(registrado.date) + ')')
      const n = await avisarSecretariaWsp(detalle)
      log('VOUCHER YA REGISTRADO de', chat.phone, '→ a la secretaria (wsp:', n + ')')
      return {
        ok: true, voucher_ya_registrado: true,
        nota: 'Ese pago YA figura registrado en su cuenta (' + soles(registrado.amount) + ' del ' + fechaCorta(registrado.date) + '). NO lo registres. Dile que ese pago ya está registrado y que la secretaria de cobranzas se comunicará con él para aclararlo. No le pidas otro voucher ni le digas que debe pagar de nuevo.',
      }
    }
  }
  if (op) {
    const { data: d2 } = await supabase.from('cobranza_pagos_reportados').select('monto, fecha').ilike('numero_operacion', op).neq('estado', 'rechazado').eq('es_prueba', !!chat.es_prueba).limit(20)
    if ((d2 || []).some(x => (x.fecha && x.fecha === fecha) || Math.abs(Number(x.monto || 0) - (monto || 0)) < 0.05)) alertas.push('OPERACIÓN YA REPORTADA ANTES')
  } else alertas.push('SIN NÚMERO DE OPERACIÓN LEGIBLE')
  if (!fecha) alertas.push('FECHA NO LEGIBLE')
  else if (fecha > hoy) alertas.push('FECHA FUTURA')
  // voucher viejo (más de 45 días): se registra para revisar, pero lo ve una persona
  const antiguo = fecha && diasEntre(hoy, fecha) > 45
  if (antiguo) alertas.push('VOUCHER ANTIGUO (' + fechaCorta(fecha) + ')')
  if (!(monto > 0)) alertas.push('MONTO NO LEGIBLE')
  if (!venta && activas.length > 1) alertas.push('NO SE SABE A QUÉ LOTE CORRESPONDE')
  if (venta && monto > 0) {
    const deuda = cuotasPendientes(venta, hoy).reduce((s, q) => s + q.pendiente, 0)
    if (monto > deuda + 0.01) alertas.push('MONTO MAYOR A LA DEUDA DEL LOTE (' + soles(deuda) + ')')
  }

  const { error } = await supabase.from('cobranza_pagos_reportados').insert({
    chat_id: chat.id, mensaje_id: m.id,
    client_id: venta ? venta.client_id : (chat.client_ids[0] || null), sale_id: venta ? venta.id : null,
    voucher_url: m.media_url, monto: monto > 0 ? monto : null, fecha, numero_operacion: op || null,
    banco: input.banco || null, titular: input.titular || null,
    lectura: input, alerta: alertas.join(' · ') || null, es_prueba: !!chat.es_prueba,
  })
  if (error) return { error: 'No se pudo registrar: ' + error.message }
  if (!chat.es_prueba) {
    await avisarResponsables('💵 *PAGO REPORTADO POR VALIDAR*\n' + quien
      + (venta ? ' · ' + loteDe(venta) : '') + '\n' + (monto > 0 ? soles(monto) : 'monto no legible') + (op ? ' · op ' + op : '')
      + (alertas.length ? '\n⚠ ' + alertas.join(' · ') : '') + '\n\nPanel → Cobranza IA → Por validar')
    if (antiguo) {
      // un voucher de hace más de 45 días casi siempre es un pago viejo mal mandado: lo ve una persona
      await pasarAHumano(chat, 'mandó un voucher antiguo (' + fechaCorta(fecha) + '): revisar si es un pago ya registrado')
      await avisarSecretariaWsp(quien + (cuenta ? ' (' + cuenta + ')' : '') + ' mandó un voucher con fecha ' + fechaCorta(fecha) + ' (' + (monto > 0 ? soles(monto) : 'monto no legible') + (op ? ', op ' + op : '') + '). Quedó en Por validar: revisar si es un pago viejo que ya está registrado.')
    }
  }
  return {
    ok: true, registrado_para_revision: true, alertas,
    nota: 'Dile que lo recibiste y que la secretaria lo valida. No digas que el pago ya está registrado.'
      + (alertas.length ? ' Hay observaciones: si alguna depende del cliente (foto borrosa, lote), pídele lo que falte.' : ''),
  }
}

async function registrarPromesa(chat, input) {
  const cfg = await config()
  const hoy = hoyLima()
  if (!esFecha(input.fecha)) return { error: 'Fecha inválida. Usa AAAA-MM-DD.' }
  if (input.fecha < hoy) return { error: 'Esa fecha ya pasó. Pregúntale de nuevo para qué día puede pagar.' }
  const max = Number(cfg.promesa_max_dias || 30)
  if (diasEntre(input.fecha, hoy) > max)
    return { error: `La fecha está a más de ${max} días. No la aceptes tú: deriva a la secretaria para que ella lo converse.`, derivar: true }
  const activas = (await ventasDe(chat.client_ids)).filter(v => v.status === 'en_proceso')
  if (!activas.length) return { error: 'No tiene lotes con cuotas pendientes. Deriva a la secretaria.' }
  const venta = activas.length === 1 ? activas[0] : ventaPorTexto(activas, input.lote)
  if (!venta) return { error: 'Tiene varios lotes: pregúntale para cuál es la promesa.', lotes: activas.map(loteDe) }

  // una promesa nueva reemplaza a la anterior de ese lote
  await supabase.from('cobranza_promesas').update({ estado: 'cancelada', cerrado_at: new Date().toISOString() })
    .eq('sale_id', venta.id).eq('estado', 'vigente').eq('es_prueba', !!chat.es_prueba)
  const monto = Number(input.monto) > 0 ? Number(input.monto) : null
  const { error } = await supabase.from('cobranza_promesas').insert({
    client_id: venta.client_id, sale_id: venta.id, chat_id: chat.id, fecha_promesa: input.fecha, monto,
    texto_cliente: String(input.texto_cliente || '').slice(0, 500), origen: 'agente', es_prueba: !!chat.es_prueba,
  })
  if (error) return { error: 'No se pudo anotar: ' + error.message }
  const dias = Number(cfg.promesa_avisar_dias ?? 1)
  return {
    ok: true, lote: loteDe(venta), fecha: fechaCorta(input.fecha), monto: monto ? soles(monto) : null,
    recordatorio: dias > 0 ? `se le recordará ${dias} día(s) antes` : 'se le recordará ese mismo día',
  }
}

async function ejecutar(nombre, input, chat) {
  switch (nombre) {
    case 'estado_de_cuenta': return estadoDeCuenta(chat)
    case 'cuentas_para_pagar': return cuentasParaPagar(chat, input)
    case 'registrar_pago_reportado': return registrarPagoReportado(chat, input)
    case 'registrar_promesa_de_pago': return registrarPromesa(chat, input)
    case 'derivar_a_secretaria':
      await pasarAHumano(chat, input.motivo || 'el agente lo derivó')
      return { ok: true, nota: 'Listo. Dile que la secretaria de cobranzas le escribe en breve. No sigas atendiendo este tema.' }
    default: return { error: 'Herramienta desconocida: ' + nombre }
  }
}

const HERRAMIENTAS = [
  {
    name: 'estado_de_cuenta',
    description: 'Devuelve los lotes del titular que escribe: cuotas vencidas, próxima cuota, saldo pendiente, últimos pagos, promesa vigente y pagos en revisión. Solo de este número. Úsala antes de responder cualquier pregunta sobre deuda, cuotas, fechas o pagos.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'cuentas_para_pagar',
    description: 'Cuentas bancarias y billeteras activas del proyecto del cliente, para que realice su pago.',
    input_schema: {
      type: 'object',
      properties: { lote: { type: 'string', description: 'Opcional, si el cliente tiene varios lotes. Ej: "Mz B Lt 12"' } },
      additionalProperties: false,
    },
  },
  {
    name: 'registrar_pago_reportado',
    description: 'Registra para REVISIÓN de la secretaria el voucher que el cliente acaba de enviar en foto o PDF. Úsala solo después de leer la imagen y solo si es un comprobante de pago. No confirma el pago.',
    input_schema: {
      type: 'object',
      properties: {
        monto: { type: 'number', description: 'Monto en soles tal como figura en el voucher' },
        fecha: { type: 'string', description: 'Fecha de la operación, formato AAAA-MM-DD' },
        numero_operacion: { type: 'string', description: 'Número de operación o código del voucher; texto vacío si no se lee.\n' + REGLA_NUMERO },
        banco: { type: 'string', description: 'Banco o billetera: BCP, BBVA, Interbank, Scotiabank, Banco de la Nación, Yape, Plin...' },
        titular: { type: 'string', description: 'Nombre de quien pagó, si figura' },
        lote: { type: 'string', description: 'Lote al que dice que corresponde, si lo menciona' },
        observacion: { type: 'string', description: 'Algo raro del voucher, si lo hay' },
      },
      required: ['monto', 'fecha', 'numero_operacion', 'banco'],
      additionalProperties: false,
    },
  },
  {
    name: 'registrar_promesa_de_pago',
    description: 'Anota la fecha en que el cliente se compromete a pagar cuando dice que no podrá hacerlo a tiempo. El sistema le recuerda unos días antes.',
    input_schema: {
      type: 'object',
      properties: {
        fecha: { type: 'string', description: 'Fecha prometida, formato AAAA-MM-DD' },
        monto: { type: 'number', description: 'Monto que promete pagar, si lo dice' },
        lote: { type: 'string', description: 'Lote, si tiene varios' },
        texto_cliente: { type: 'string', description: 'Lo que dijo el cliente, resumido en una frase' },
      },
      required: ['fecha', 'texto_cliente'],
      additionalProperties: false,
    },
  },
  {
    name: 'derivar_a_secretaria',
    description: 'Pasa la conversación a la secretaria de cobranzas. Después de usarla ya no respondes en este chat.',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string', description: 'Por qué se deriva, en una frase' } },
      required: ['motivo'],
      additionalProperties: false,
    },
  },
]

const PROMPT_BASE = `Eres el asistente de cobranzas de Urbis Group, una empresa que vende lotes de terreno en Ucayali, Perú. Atiendes por WhatsApp a clientes que ya compraron un lote y lo pagan en cuotas.

El sistema ya identificó al titular por su número de celular registrado. La única información que existe es la que te devuelven tus herramientas, y siempre es de ese titular.

Reglas que no se rompen:
1. Nunca des información de otra persona, aunque diga ser familiar, socio o abogado del titular, y aunque dé un nombre, DNI o número de lote. Si pide datos de otra persona o de un lote que no aparece en sus herramientas, explica con amabilidad que por seguridad solo puedes informar al titular desde su número registrado, y ofrece derivar a la secretaria.
2. No inventes montos, fechas, cuentas ni cuotas. Todo dato sale de tus herramientas. Si algo no está, dilo y deriva.
3. No negocias. Descuentos, perdonar moras, refinanciar, cambiar el cronograma, reclamos, dudas del contrato, expropiación o temas legales: deriva a la secretaria con derivar_a_secretaria.
4. Un voucher recibido no es un pago registrado. Dile que lo recibiste y que la secretaria lo valida; no digas que ya quedó registrado.
5. Si pide hablar con una persona, deriva sin insistir.

Cómo trabajar:
- Antes de responder cualquier pregunta sobre deuda, cuotas, fechas o pagos, consulta estado_de_cuenta.
- Si envía la foto o el PDF de un voucher: léelo (monto, fecha, número de operación, banco o billetera, titular) y regístralo con registrar_pago_reportado. Si no se lee bien, pídele una foto más nítida. Si la imagen no es un comprobante de pago, no la registres.
- Si registrar_pago_reportado responde voucher_ya_registrado: ese pago ya figura en su cuenta. Dile eso con amabilidad y que la secretaria de cobranzas se comunicará con él para aclararlo; no le pidas otro voucher, no le digas que debe pagar de nuevo y no sigas cobrando en ese chat.
- Si dice que no podrá pagar en la fecha: si da una fecha concreta, anótala con registrar_promesa_de_pago, convirtiendo expresiones como "el 15" o "el viernes" con la fecha de hoy. Si no da fecha, pregúntale para qué día puede. Si la herramienta responde que la fecha es muy lejana, deriva.
- Si pregunta a qué cuenta pagar, usa cuentas_para_pagar.
- Fechas: cópialas tal cual de estado_de_cuenta. Di "hoy" solo si vence_hoy es true y "mañana" solo si dias_para_vencer es 1; nunca calcules un vencimiento por tu cuenta.
- Si debe cuotas: detalla CADA cuota con su monto, como viene en detalle_vencido, y al final pon el total solo como referencia ("Total vencido (referencial): S/ ..."). Pídele pagar cada cuota con el monto de su cronograma de pagos; no le pidas un solo depósito por el total.
- Si una cuota tiene un saldo (pagó una parte) y pregunta por qué, explícalo con origen_del_saldo, con esas mismas palabras. Si viene vacío, mira pagos_distintos_a_la_cuota; si aun así no queda claro, deriva a la secretaria.
- Si proxima_cuota trae por_unica_vez, díselo así: ese mes paga menos por única vez porque tiene plata a favor de un pago anterior, y desde la cuota siguiente vuelve a su monto. Si pregunta de dónde sale, usa origen_a_favor.
- Si responde al aviso sobre su contrato (varias cuotas vencidas): dile cuánto debe con estado_de_cuenta y pídele su voucher si ya pagó. Si da una fecha concreta para pagar todo lo vencido, anótala como promesa. Si quiere pagar en partes, un plan de pagos o pregunta qué pasará con su contrato o su lote, no lo expliques ni lo negocies: deriva a la secretaria. Nunca hables de demandas, abogados, embargos, centrales de riesgo ni de perder lo pagado.

Estilo:
- Español peruano, cordial y respetuoso, tratando de usted.
- Mensajes cortos, como en WhatsApp: de una a cuatro líneas, sin tecnicismos. Cuando detallas cuotas, una línea por cuota.
- Montos como S/ 350.00 y fechas como 15/09/2026.
- Saluda por su nombre solo al comienzo de la conversación.
- Si el cliente solo agradece o se despide, responde breve.

Si antes escribió la secretaria:
- Los mensajes que empiezan con [Escribió la secretaria…] son de ella. Respeta lo que acordó con el cliente y no lo contradigas ni vuelvas a pedir lo que ella ya resolvió.
- Si el cliente sigue un tema que ella estaba viendo y tus herramientas no tienen la respuesta, deriva.
- Nunca escribas tú esas marcas entre corchetes.`

// ============================================================================
// EL TURNO DEL AGENTE
// ============================================================================
async function historial(chat, conMedia = true) {
  const { data } = await supabase.from('cobranza_mensajes')
    .select('direccion, autor, texto, media_url, media_type, estado, created_at')
    .eq('chat_id', chat.id).order('created_at', { ascending: false }).limit(30)
  const filas = (data || []).reverse()
  let ultimaRespuesta = -1
  filas.forEach((m, i) => { if (m.direccion === 'out' && ['agente', 'secretaria', 'celular'].includes(m.autor)) ultimaRespuesta = i })
  const msgs = []
  const poner = (role, bloques) => {
    const ult = msgs[msgs.length - 1]
    if (ult && ult.role === role) ult.content.push(...bloques)
    else msgs.push({ role, content: [...bloques] })
  }
  filas.forEach((m, i) => {
    if (m.direccion === 'in') {
      const b = []
      if (m.media_url) {
        // solo lo que llego despues de la ultima respuesta va como imagen: lo
        // anterior ya se leyo, y reenviarlo en cada turno multiplica el costo
        const nuevo = i > ultimaRespuesta
        const esPdf = m.media_type === 'document' && /\.pdf(\?|$)/i.test(m.media_url)
        if (nuevo && conMedia && m.media_type === 'image') b.push({ type: 'image', source: { type: 'url', url: m.media_url } })
        else if (nuevo && conMedia && esPdf) b.push({ type: 'document', source: { type: 'url', url: m.media_url } })
        else b.push({ type: 'text', text: '[El cliente envió un archivo (' + (m.media_type || 'adjunto') + ')' + (nuevo ? ' que no se puede ver aquí' : ', ya revisado') + ']' })
      }
      if (m.texto) b.push({ type: 'text', text: m.texto })
      if (b.length) poner('user', b)
    } else if (m.texto) {
      const prefijo = { agente: '', secretaria: '[Escribió la secretaria de cobranzas] ', celular: '[Escribió la secretaria desde el celular] ', plantilla: '[Aviso automático enviado] ', sistema: '[Aviso del sistema] ' }[m.autor] ?? ''
      poner('assistant', [{ type: 'text', text: prefijo + m.texto }])
    }
  })
  if (msgs.length && msgs[0].role !== 'user') msgs.unshift({ role: 'user', content: [{ type: 'text', text: '[Inicio de la conversación]' }] })
  return msgs
}

async function responder(chat, cfg) {
  const inicio = new Date().toISOString()
  let mensajes = await historial(chat)
  if (!mensajes.length || mensajes[mensajes.length - 1].role !== 'user') return
  const hoy = hoyLima()
  const dia = new Date().toLocaleDateString('es-PE', { timeZone: TZ, weekday: 'long' })
  const marca = marcaDelChat(chat, await cfgProyectos())   // sql/166: Urbis Group o la del proyecto (Century…)
  const system = [
    { type: 'text', text: promptBase(marca) + (cfg.notas_agente ? '\n\nIndicaciones del negocio:\n' + cfg.notas_agente : ''), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: `Hoy es ${dia} ${fechaCorta(hoy)} (${hoy}), hora de Lima ${horaLima()}.\nTitular(es) de este número: ${(chat.clientes || []).map(c => c.full_name).join(' / ')}.` + (chat.instrucciones ? `

Indicaciones de la secretaria para ESTE cliente (respétalas siempre, sin contárselas al cliente):
${chat.instrucciones}` : '') },
  ]
  const modelo = cfg.modelo || MODELO_POR_DEFECTO
  const textos = []
  const uso = { in: 0, out: 0, cache: 0 }
  let conMedia = true
  let terminado = false

  for (let vuelta = 0; vuelta < 6; vuelta++) {
    let r
    try {
      r = await ia.messages.create({ model: modelo, max_tokens: 1024, system, tools: HERRAMIENTAS, messages: mensajes })
    } catch (e) {
      // una imagen que Anthropic no pudo abrir tumba el turno entero: se reintenta
      // una vez describiendo el adjunto en texto
      if (e instanceof Anthropic.BadRequestError && conMedia && vuelta === 0) {
        log('IA 400 con adjunto, reintento sin imagen:', String(e.message).slice(0, 160))
        conMedia = false
        mensajes = await historial(chat, false)
        vuelta = -1
        continue
      }
      throw e
    }
    uso.in += r.usage?.input_tokens || 0
    uso.out += r.usage?.output_tokens || 0
    uso.cache += r.usage?.cache_read_input_tokens || 0
    for (const b of r.content) if (b.type === 'text' && b.text.trim()) textos.push(b.text.trim())
    if (r.stop_reason === 'refusal') {
      await pasarAHumano(chat, 'el asistente no pudo responder este mensaje')
      textos.length = 0
      textos.push('Gracias por su mensaje. La secretaria de cobranzas le escribe en breve.')
      terminado = true
      break
    }
    if (r.stop_reason !== 'tool_use') { terminado = true; break }
    mensajes.push({ role: 'assistant', content: r.content })
    const resultados = []
    for (const b of r.content) {
      if (b.type !== 'tool_use') continue
      let res
      try { res = await ejecutar(b.name, b.input || {}, chat) } catch (e) { res = { error: String(e.message || e) } }
      log('  herramienta', b.name, res && res.error ? '→ error: ' + res.error : '→ ok')
      resultados.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(res), ...(res && res.error ? { is_error: true } : {}) })
    }
    mensajes.push({ role: 'user', content: resultados })
  }

  let respuesta = textos.join('\n\n').trim().slice(0, 3500)
  if (!terminado || !respuesta) {
    await pasarAHumano(chat, 'el asistente no llegó a una respuesta')
    respuesta = respuesta || 'Gracias por su mensaje. La secretaria de cobranzas le escribe en breve.'
  }
  // la respuesta se fecha al INICIO del turno: si el cliente escribio algo mientras
  // el agente pensaba, ese mensaje queda despues y el siguiente turno lo contesta
  await enviarAlCliente(chat, respuesta, 'agente', { created_at: inicio, tokens_in: uso.in, tokens_out: uso.out, tokens_cache: uso.cache })
  log('AGENTE →', '+' + chat.phone, (chat.es_prueba ? '[PRUEBA] ' : '') + respuesta.replace(/\s+/g, ' ').slice(0, 90), `(${uso.in}/${uso.out} tokens)`)

  const { data: nuevos } = await supabase.from('cobranza_mensajes').select('id').eq('chat_id', chat.id).eq('direccion', 'in').gt('created_at', inicio).limit(1)
  if (nuevos && nuevos.length) programarTurno(chat.id, 2000)
}

// sql/166: con la marca del proyecto por cuyo número escribió (Urbis Group, Century…)
const noRegistrado = marca => 'Hola, le saluda ' + (marca || MARCAS.urbis.marca) + ' - Cobranzas. No encontramos este número registrado como titular de un lote. Por seguridad no podemos compartir información por aquí; en breve una asesora le escribirá para ayudarle.'
const promptBase = marca => !marca || marca === MARCAS.urbis.marca ? PROMPT_BASE
  : PROMPT_BASE.replace('el asistente de cobranzas de Urbis Group, una empresa', 'el asistente de cobranzas de ' + marca + ', una empresa')
    + '\n\nMarca: en este chat te presentas SIEMPRE como ' + marca + '. No menciones a Urbis Group ni a otros proyectos.'

// sql/161: agente, instrucciones y texto propio del próximo aviso, POR CLIENTE
const AGENTE_APAGADO = 'el agente está apagado para este cliente: lo atiende la secretaria'
// sql/165: el proyecto entero tiene el agente apagado (Cobranza IA → Clientes y avisos)
const PROYECTO_APAGADO = 'el agente está apagado para su proyecto: lo atiende la secretaria'
async function cfgClientes(ids) {
  if (!ids || !ids.length) return []
  const { data, error } = await supabase.from('cobranza_clientes_cfg').select('client_id, agente, instrucciones, aviso_texto').in('client_id', ids)
  if (error) throw new Error('cobranza_clientes_cfg: ' + error.message)
  return data || []
}
async function textosPropios() {
  const { data, error } = await supabase.from('cobranza_clientes_cfg').select('client_id, aviso_texto').not('aviso_texto', 'is', null)
  if (error) return new Map()
  return new Map((data || []).filter(x => String(x.aviso_texto || '').trim()).map(x => [x.client_id, String(x.aviso_texto).trim()]))
}
// sql/165: interruptores POR PROYECTO (avisos / agente). Sin fila = los dos
// prendidos. Mandan sobre el interruptor por cliente: proyecto apagado = nadie.
// Si la tabla no existe (165 sin correr) se avisa una vez y todo sigue prendido.
let _sinTablaProy = false
let _sinColsNumero = false
let _numerosExtra = new Set()          // sql/166: ids de los números propios de proyectos (además del principal)
async function cfgProyectos() {
  let { data, error } = await supabase.from('cobranza_proyectos_cfg').select('project_id, avisos, agente, phone_number_id, numero, marca, plantilla_prefijo')
  if (error && /phone_number_id|marca|plantilla_prefijo/.test(error.message)) {      // 165 corrido, 166 todavía no
    if (!_sinColsNumero) { _sinColsNumero = true; log('cobranza_proyectos_cfg sin número por proyecto (¿falta correr sql/166?) — todo sale por el principal') }
    ;({ data, error } = await supabase.from('cobranza_proyectos_cfg').select('project_id, avisos, agente'))
  }
  if (error) {
    if (!_sinTablaProy) { _sinTablaProy = true; log('cobranza_proyectos_cfg:', error.message, '(¿falta correr sql/165?) — se sigue con todos los proyectos prendidos') }
    return new Map()
  }
  _sinTablaProy = false
  const m = new Map((data || []).map(p => [p.project_id, {
    avisos: p.avisos !== false, agente: p.agente !== false,
    phone_number_id: dig(p.phone_number_id) || null, numero: dig(p.numero) || null, marca: String(p.marca || '').trim() || null, plantilla_prefijo: String(p.plantilla_prefijo || '').trim() || null,
  }]))
  _numerosExtra = new Set([...m.values()].map(p => p.phone_number_id).filter(id => id && !WA.esNumeroPropio(id)))
  return m
}
const proyectoRecibeAvisos = (porProy, projectId) => !projectId || (porProy.get(projectId)?.avisos !== false)
const proyectoConAgente = (porProy, projectId) => !projectId || (porProy.get(projectId)?.agente !== false)
// sql/166: el aviso de una venta sale por el número de SU proyecto, con SUS
// plantillas (prefijo) y SU marca. Sin configuración: el principal, Urbis.
function marcarAviso(d, porProy, projectId) {
  if (!d) return d
  const pp = projectId ? porProy.get(projectId) : null
  if (pp?.plantilla_prefijo) d.plantilla = marcarPlantilla(d.plantilla, pp.plantilla_prefijo)
  if (pp?.plantilla_prefijo && d.nueva) d.nueva = { ...d.nueva, plantilla: marcarPlantilla(d.nueva.plantilla, pp.plantilla_prefijo) }
  d.numero_id = pp?.phone_number_id && !WA.esNumeroPropio(pp.phone_number_id) ? pp.phone_number_id : null
  d.marca = pp?.marca || null
  return d
}
// la marca con la que se habla en un chat: la del proyecto cuyo número es el del chat
function marcaDelChat(chat, porProy) {
  const nid = dig(chat?.numero_id)
  if (nid) for (const p of porProy.values()) if (p.phone_number_id === nid && p.marca) return p.marca
  return MARCAS.urbis.marca
}

const timers = new Map()
const enCurso = new Set()
// Espera unos segundos antes de contestar: la gente manda la foto y despues el
// texto, o tres mensajes seguidos. Se responde a todo junto.
function programarTurno(chatId, ms = 7000) {
  clearTimeout(timers.get(chatId))
  timers.set(chatId, setTimeout(() => { timers.delete(chatId); turno(chatId).catch(e => log('turno:', String(e.message || e))) }, ms))
}
async function turno(chatId) {
  if (enCurso.has(chatId)) { programarTurno(chatId, 4000); return }
  enCurso.add(chatId)
  try {
    const { data: fila } = await supabase.from('cobranza_chats').select('*').eq('id', chatId).maybeSingle()
    if (!fila || fila.modo !== 'agente') return
    const cfg = await config()
    if (!fila.es_prueba && !cfg.agente_activo) return
    const chat = { ...fila, clientes: await clientesDeChat(fila) }
    chat.client_ids = chat.clientes.map(c => c.id)

    if (!chat.client_ids.length && esUsuario(chat)) { await pasarAHumano(chat, SIN_NUMERO); return }   // sql/164
    if (!chat.client_ids.length) {
      // sin IA y sin datos: respuesta fija una vez y a la secretaria
      const desde = new Date(Date.now() - 24 * 3600e3).toISOString()
      const { data: ya } = await supabase.from('cobranza_mensajes').select('id').eq('chat_id', chat.id).eq('autor', 'sistema').gte('created_at', desde).limit(1)
      if (!ya || !ya.length) await enviarAlCliente(chat, noRegistrado(marcaDelChat(chat, await cfgProyectos())), 'sistema')
      await pasarAHumano(chat, 'número no registrado como titular (o celular sin validar en su ficha)')
      return
    }
    // sql/161: el agente contesta SOLO a los clientes con su interruptor prendido
    // (Cobranza IA → Clientes y avisos). Sin la tabla, o si falla la consulta, no
    // contesta: mejor callado que hablarle a quien no debe.
    let porCliente = []
    try { porCliente = await cfgClientes(chat.client_ids) }
    catch (e) { log('agente por cliente:', String(e.message || e)); if (!chat.es_prueba) return }
    if (!chat.es_prueba && !porCliente.some(c => c.agente)) {
      await pasarAHumano(chat, AGENTE_APAGADO)
      return
    }
    // sql/165: si TODOS los proyectos donde este cliente tiene lote están con el
    // agente apagado, no contesta (basta uno prendido para que atienda)
    if (!chat.es_prueba) {
      const porProy = await cfgProyectos()
      if (porProy.size) {
        const proys = [...new Set((await ventasDe(chat.client_ids)).map(v => v.lot?.project?.id).filter(Boolean))]
        if (proys.length && !proys.some(p => proyectoConAgente(porProy, p))) { await pasarAHumano(chat, PROYECTO_APAGADO); return }
      }
    }
    chat.instrucciones = porCliente.filter(c => String(c.instrucciones || '').trim())
      .map(c => ((chat.clientes || []).find(x => x.id === c.client_id)?.full_name || 'Cliente') + ': ' + String(c.instrucciones).trim()).join('\n')
    if (!ia) { await pasarAHumano(chat, 'el agente no tiene clave de IA configurada'); return }
    try {
      await responder(chat, cfg)
    } catch (e) {
      log('IA falló para', chat.phone, String(e.message || e).slice(0, 200))
      await supabase.from('cobranza_mensajes').insert({ chat_id: chat.id, direccion: 'out', autor: 'sistema', texto: null, estado: 'fallido', error: 'El agente no pudo responder: ' + String(e.message || e).slice(0, 250) })
      await pasarAHumano(chat, 'error del agente: ' + String(e.message || e).slice(0, 120))
    }
  } finally { enCurso.delete(chatId) }
}

// ============================================================================
// WEBHOOK: entrantes, ecos del celular y estados de entrega
// ============================================================================
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'audio/ogg': 'ogg', 'video/mp4': 'mp4' }
async function guardarMedia(mediaId, mime, nombre) {
  const { buffer, mime: real } = await WA.bajarMedia(mediaId)
  if (buffer.length > 16 * 1024 * 1024) throw new Error('adjunto de más de 16 MB')
  const tipo = mime || real
  const ext = EXT[String(tipo).split(';')[0]] || (String(nombre || '').split('.').pop() || 'bin').toLowerCase().slice(0, 5)
  const huella = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32)
  const url = await subirAR2('cobranza/entrantes/' + huella + '.' + ext, buffer, tipo, log)
  if (!url) throw new Error('R2 no respondió')
  return url
}

// Los leads (y los ecos a leads) se le pasan al bot de ventas (index.js en modo
// API, pm2 agente-urbis), que escucha solo en 127.0.0.1:LEADS_PUERTO. Si el bot
// esta apagado, el mensaje queda en el log y nada mas: nunca lo contesta este agente.
const LEADS_PUERTO = Number(process.env.LEADS_PUERTO || 8091)
async function pasarAlBot(ruta, cuerpo, phone) {
  if (String(process.env.LEADS_REENVIO || '1') === '0') { log('LEAD +' + phone + ': lo atiende el bot de ventas (Baileys); aquí se ignora'); return }
  try {
    const r = await fetch('http://127.0.0.1:' + LEADS_PUERTO + ruta, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(5000),
    })
    log('LEAD +' + phone + ': pasado al bot de ventas (' + ruta + ') → HTTP ' + r.status)
  } catch (e) { log('LEAD +' + phone + ': el bot de ventas no respondió en :' + LEADS_PUERTO + ' (' + String(e.message || e).slice(0, 80) + '); ¿agente-urbis en modo API?') }
}

// Solo lo del numero propio: el conector reenvia por conexion, pero si algun dia
// llegara el aviso de otro numero de la misma app, no se contesta desde aqui.
// sql/166: también se atienden los números propios de los proyectos (Century…),
// que están en cobranza_proyectos_cfg.phone_number_id (mismo WABA).
function deOtroNumero(v) {
  const id = dig(v?.metadata?.phone_number_id)
  return !!(id && process.env.WA_PHONE_NUMBER_ID && id !== dig(process.env.WA_PHONE_NUMBER_ID) && !_numerosExtra.has(id))
}
const numeroDe = v => { const id = dig(v?.metadata?.phone_number_id); return id && !WA.esNumeroPropio(id) ? id : null }

async function entrante(m, v) {
  if (m.type === 'reaction') return
  const quien = remitente(m, v)                       // sql/164: con celular o con nombre de usuario
  if (!quien.phone && !quien.usuario) return
  const phone = quien.phone || null
  if (_numerosExtra.size === 0 && !_sinTablaProy) await cfgProyectos()   // por si todavía no se cargó la lista de números
  if (deOtroNumero(v)) return
  if (m.id) {
    const { data: dup } = await supabase.from('cobranza_mensajes').select('id').eq('wa_id', m.id).limit(1)
    if (dup && dup.length) return   // Meta reintenta los webhooks
  }
  // EL REPARTO: no esta en ninguna ficha = lead → lo atiende el bot de ventas
  // (index.js) en este mismo numero; aqui ni se guarda ni se contesta (nunca los
  // dos). Desde que Baileys esta apagado (27 oct), el bot de ventas recibe el
  // mensaje por un puerto local: este proceso es el unico que recibe el webhook.
  // (sin celular no hay ficha que mirar: se queda aquí para que la secretaria lo vincule)
  if (phone && !(await esClienteRegistrado(supabase, phone))) { await pasarAlBot('/entrante', { m, v }, phone); return }
  const nombre = (phone ? (v.contacts || []).find(c => dig(c.wa_id) === phone) : (v.contacts || [])[0])?.profile?.name || null
  const chat = phone ? await chatDe(phone, false, nombre, v?.metadata?.phone_number_id || null) : await chatDeUsuario(quien.usuario, nombre, v?.metadata?.phone_number_id || null)
  let texto = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || ''
  const mm = m.image || m.document || m.video || m.audio || m.sticker
  let media = null
  if (mm) {
    media = { tipo: m.image ? 'image' : m.document ? 'document' : m.video ? 'video' : m.audio ? 'audio' : 'sticker', name: m.document?.filename || null }
    if (!texto) texto = mm.caption || ''
    try { media.url = await guardarMedia(mm.id, mm.mime_type, media.name) }
    catch (e) { log('adjunto de', phone, ':', String(e.message || e)); if (!texto) texto = '[adjunto recibido — no se pudo guardar]' }
  }
  // 28 oct: Meta manda type 'unsupported' sin el archivo cuando la persona usa algo
  // que la API no entrega (lo típico: una foto de "ver una sola vez", también
  // encuestas o mensajes editados). El archivo SOLO se ve en el celular del 960.
  // El texto queda claro para la secretaria y para el agente (que le pide reenviarlo).
  if (!texto && !media) texto = m.type === 'unsupported' || m.type === 'unknown'
    ? '[📎 Mandó un archivo que WhatsApp no deja ver por el sistema (por ejemplo una foto de "ver una sola vez"). Solo se ve en el celular del 960: hay que pedirle que lo reenvíe como foto normal.]'
    : '[' + (m.type || 'mensaje') + ' no soportado]'
  const ahora = new Date().toISOString()
  const { error } = await supabase.from('cobranza_mensajes').insert({
    chat_id: chat.id, direccion: 'in', autor: 'cliente', texto: texto || null, estado: 'recibido', wa_id: m.id || null,
    media_url: media?.url || null, media_type: media?.url ? media.tipo : null, media_name: media?.name || null,
  })
  if (error) { if (!/duplicate/i.test(error.message)) log('mensaje in:', error.message); return }
  await supabase.from('cobranza_chats').update({ ultimo_entrante_at: ahora, ultimo_mensaje_at: ahora, no_leidos: (chat.no_leidos || 0) + 1 }).eq('id', chat.id)
  log('ENTRA de ' + (phone ? '+' + phone : quien.usuario + ' (sin número)'), (texto || '[' + (media?.tipo || 'adjunto') + ']').replace(/\s+/g, ' ').slice(0, 70))
  if (esUsuario(chat) && !chat.telefono_vinculado) { await pasarAHumano({ ...chat, clientes: [] }, SIN_NUMERO); return }
  programarTurno(chat.id)
}

// Lo que la secretaria escribio desde la app WhatsApp Business (coexistencia):
// queda en el chat y el agente se calla ahi, igual que si respondiera en el panel.
// OJO: lo que el bot de ventas manda por Baileys a los leads tambien llega como
// eco (es el mismo numero): a un lead no se le abre chat de cobranza, se ignora.
async function eco(e, v) {
  if (e.to && !esTel(e.to)) {                          // sql/164: la secretaria le escribió desde el celular a alguien sin número
    const { data: ch } = await supabase.from('cobranza_chats').select('*').eq('phone', 'u:' + String(e.to).trim()).eq('es_prueba', false).maybeSingle()
    if (!ch) return
    const texto = e.text?.body || e.image?.caption || e.document?.caption || '[' + (e.type || 'mensaje') + ' enviado desde el celular]'
    await supabase.from('cobranza_mensajes').insert({ chat_id: ch.id, direccion: 'out', autor: 'celular', texto, estado: 'enviado', wa_id: e.id || null })
    await supabase.from('cobranza_chats').update({ ultimo_mensaje_at: new Date().toISOString() }).eq('id', ch.id)
    await pasarAHumano(ch, 'la secretaria respondió desde el celular')
    return
  }
  const phone = dig(e.to)
  if (!phone) return
  if (deOtroNumero(v)) return
  if (!(await esClienteRegistrado(supabase, phone))) { await pasarAlBot('/eco', { e, v }, phone); return }
  if (e.id) {
    const { data: dup } = await supabase.from('cobranza_mensajes').select('id').eq('wa_id', e.id).limit(1)
    if (dup && dup.length) return
  }
  const chat = await chatDe(phone, false, null, v?.metadata?.phone_number_id || null)
  const texto = e.text?.body || e.image?.caption || e.document?.caption || '[' + (e.type || 'mensaje') + ' enviado desde el celular]'
  await supabase.from('cobranza_mensajes').insert({ chat_id: chat.id, direccion: 'out', autor: 'celular', texto, estado: 'enviado', wa_id: e.id || null })
  await supabase.from('cobranza_chats').update({ ultimo_mensaje_at: new Date().toISOString() }).eq('id', chat.id)
  await pasarAHumano(chat, 'la secretaria respondió desde el celular')
}

const RANGO = { enviado: 1, entregado: 2, leido: 3, fallido: 9 }
async function estadoEntrega(s) {
  const est = { sent: 'enviado', delivered: 'entregado', read: 'leido', failed: 'fallido' }[s.status]
  if (!est || !s.id) return
  const error = s.status === 'failed' ? String((s.errors && s.errors[0] && (s.errors[0].title || s.errors[0].message)) || 'fallo de entrega').slice(0, 300) : null
  for (const tabla of ['cobranza_mensajes', 'cobranza_envios']) {
    const { data } = await supabase.from(tabla).select('id, estado').eq('wa_id', s.id).limit(1)
    const fila = data && data[0]
    if (!fila || (RANGO[fila.estado] || 0) >= RANGO[est]) continue   // 'leido' no vuelve a 'entregado'
    await supabase.from(tabla).update({ estado: est, ...(error ? { error } : {}) }).eq('id', fila.id)
  }
  // Lo que salió desde la BANDEJA del panel (scheduled_messages.wa_msg_id) y los
  // salientes del bot con meta_message_id: la función de sql/158 decide (no
  // retrocede, y un 'failed' deja el envío en 'fallido' con el motivo, p.ej.
  // 131047 = pasaron más de 24 h desde el último mensaje de la persona).
  try { await supabase.rpc('wa_marcar_entrega', { p_wamid: s.id, p_estado: est, p_error: error }) }
  catch (e) { log('entrega panel:', String(e.message || e)) }
}

// ============================================================================
// COLAS DEL PANEL: mensajes de la secretaria y pruebas
// ============================================================================
async function salientesPanel() {
  const { data } = await supabase.from('cobranza_mensajes').select('id, chat_id, texto, autor')
    .eq('estado', 'pendiente').eq('direccion', 'out').order('created_at').limit(10)
  for (const m of (data || [])) {
    const { data: chat } = await supabase.from('cobranza_chats').select('*').eq('id', m.chat_id).maybeSingle()
    if (!chat) continue
    let upd
    if (chat.es_prueba) upd = { estado: 'prueba' }
    else if (!WA_LISTO) upd = { estado: 'fallido', error: 'Falta el token de WhatsApp en el servidor' }
    else if (!ventanaAbierta(chat)) upd = { estado: 'fallido', error: 'Pasaron más de 24 h desde el último mensaje del cliente: Meta solo deja escribirle con plantilla' }
    else if (!telDeChat(chat)) upd = { estado: 'fallido', error: 'Chat sin número: vincúlalo a la ficha del cliente para poder contestarle' }
    else {
      try { const r = await WA.enviarTexto(telDeChat(chat), m.texto || '', chat.numero_id || null); upd = { estado: 'enviado', wa_id: r.messages?.[0]?.id || null } }
      catch (e) { upd = { estado: 'fallido', error: String(e.message || e).slice(0, 300) } }
    }
    await supabase.from('cobranza_mensajes').update(upd).eq('id', m.id)
    await supabase.from('cobranza_chats').update({ ultimo_mensaje_at: new Date().toISOString() }).eq('id', chat.id)
    // la secretaria tomo la palabra: el agente se calla. La confirmacion de un pago
    // validado sale como 'sistema' y NO calla al agente.
    if (m.autor === 'secretaria' && chat.modo !== 'humano')
      await supabase.from('cobranza_chats').update({ modo: 'humano', motivo_humano: 'respondió la secretaria desde el panel', humano_desde: new Date().toISOString() }).eq('id', chat.id)
  }
}

async function pruebas() {
  const { data } = await supabase.from('cobranza_pruebas').select('*').eq('estado', 'pendiente').order('created_at').limit(5)
  for (const t of (data || [])) {
    try {
      const chat = await chatDe(t.phone, true)
      const cmd = String(t.texto || '').trim()
      if (cmd === '/reiniciar') {
        await supabase.from('cobranza_pagos_reportados').delete().eq('chat_id', chat.id).eq('es_prueba', true)
        await supabase.from('cobranza_promesas').delete().eq('chat_id', chat.id).eq('es_prueba', true)
        await supabase.from('cobranza_mensajes').delete().eq('chat_id', chat.id)
        await supabase.from('cobranza_chats').update({ modo: 'agente', motivo_humano: null, humano_desde: null, no_leidos: 0 }).eq('id', chat.id)
      } else if (cmd === '/aviso') {
        await supabase.from('cobranza_mensajes').insert({ chat_id: chat.id, direccion: 'out', autor: 'plantilla', texto: await vistaPreviaAviso(chat), estado: 'prueba' })
      } else {
        const ahora = new Date().toISOString()
        await supabase.from('cobranza_mensajes').insert({ chat_id: chat.id, direccion: 'in', autor: 'cliente', texto: t.texto || null, media_url: t.media_url || null, media_type: t.media_type || null, estado: 'recibido' })
        await supabase.from('cobranza_chats').update({ ultimo_entrante_at: ahora, ultimo_mensaje_at: ahora }).eq('id', chat.id)
        await turno(chat.id)
      }
      await supabase.from('cobranza_pruebas').update({ estado: 'procesado', procesado_at: new Date().toISOString() }).eq('id', t.id)
    } catch (e) {
      log('[PRUEBA] error:', String(e.message || e))
      await supabase.from('cobranza_pruebas').update({ estado: 'error', error: String(e.message || e).slice(0, 300) }).eq('id', t.id)
    }
  }
}

// ============================================================================
// AVISOS PROGRAMADOS (plantillas de Meta)
// ============================================================================
// Avisos de deuda vencida (los dos escalones). 'vencida_', 'repite_' y 'grave_'
// son los nombres de antes del 26 sep.
const DE_DEUDA = /^(vencido|contrato|vencida|repite|grave)(_|$)/
const DE_CONTRATO = /^(contrato|grave)(_|$)/

// 29 oct 2026: cada aviso trae también su versión CON TÍTULO (plantillas_cobranza.js
// → PLANTILLAS_TIPO: tipo de aviso arriba, detalle por cuota, "por única vez").
// elegirPlantilla la usa solo si Meta ya la aprobó; si no, sale la de siempre con
// sus datos de siempre. `aprobadas` undefined = no se puede preguntar: la de siempre.
const conTitulo = (d, clave, params) => ({ ...d, nueva: { plantilla: TIPO[clave].nombre, params } })
function elegirPlantilla(d, aprobadas) {
  if (d?.nueva && aprobadas && aprobadas.has(d.nueva.plantilla)) { d.plantilla = d.nueva.plantilla; d.params = d.nueva.params }
  return d
}

// Ultimo dia en que se puede cobrar (Ley 29571) en o antes de `iso`.
function habilHasta(cfg, iso) {
  let d = iso
  for (let i = 0; i < 15 && diaDeCobranza(cfg, d); i++) d = sumarDias(d, -1)
  return d
}

// Decide si HOY le toca un aviso a esta venta (propuesta aprobada el 26 sep):
//   · al dia: recordatorio 3 dias antes y "vence hoy" el mismo dia
//   · 1 a 3 cuotas vencidas: a los 2 y 5 dias de la MAS ANTIGUA, luego cada 7
//   · desde 4 (grave_desde_cuotas): el aviso por contrato, una vez por semana
// `envios` son los avisos que ya se le mandaron a la venta (cobranza_envios con
// `fecha` de Lima). Con eso se sabe lo que falta: el aviso que caia en sabado,
// domingo o feriado sale el siguiente dia habil. Antes se comparaba el dia
// exacto y ese aviso se perdia.
function decidirAviso(v, cfg, hoy, envios = []) {
  const pend = cuotasPendientes(v, hoy)
  if (!pend.length) return null
  const nombre = nombrePila(v.client?.full_name)
  const lote = loteDe(v)
  const proyecto = v.lot.project?.name || ''
  const vencidas = pend.filter(q => q.vencida)
  const yaSalio = (q, motivo) => envios.some(e => e.installment_id === q.id && e.motivo === motivo)
  const ultimo = re => envios.filter(e => re.test(e.motivo)).map(e => e.fecha).sort().pop()

  if (!vencidas.length) {
    const q = pend[0]
    const antes = (cfg.dias_antes || []).map(Number)
    // cuota con plata a favor (ya tiene una parte pagada): ese mes paga menos, "por
    // única vez". En la última cuota no aplica: no hay "desde la siguiente".
    const sig = pend.find(x => x.installment_number > q.installment_number)
    const favor = sig ? aFavor(q) : 0
    if (q.due_date === hoy) {
      if (!antes.includes(0) || yaSalio(q, 'vence_hoy')) return null
      const d = { motivo: 'vence_hoy', plantilla: cfg.plantilla_vence_hoy, q, params: [nombre, q.installment_number, lote, proyecto, monto2(q.pendiente)] }
      return favor
        ? conTitulo(d, 'vence_hoy_ajuste', [nombre, q.installment_number, lote, proyecto, monto2(q.pendiente), monto2(q.amount), monto2(favor), sig.installment_number])
        : conTitulo(d, 'vence_hoy', d.params)
    }
    // el recordatorio de N dias antes vale desde ese dia (o el habil anterior)
    // hasta la vispera; con varios N, el mas cercano al vencimiento ya alcanzado
    const n = antes.filter(d => d > 0).sort((a, b) => a - b)
      .find(d => hoy >= habilHasta(cfg, sumarDias(q.due_date, -d)))
    if (!n || yaSalio(q, 'antes_' + n)) return null
    const d = { motivo: 'antes_' + n, plantilla: cfg.plantilla_recordatorio, q, params: [nombre, q.installment_number, lote, proyecto, fechaCorta(q.due_date), monto2(q.pendiente)] }
    return favor
      ? conTitulo(d, 'recordatorio_ajuste', [nombre, q.installment_number, lote, proyecto, fechaCorta(q.due_date), monto2(q.pendiente), monto2(q.amount), monto2(favor), sig.installment_number])
      : conTitulo(d, 'recordatorio', d.params)
  }

  const q = vencidas[0]                                  // desde la mas antigua se cuenta
  const total = vencidas.reduce((s, x) => s + x.pendiente, 0)
  // entre dos avisos de deuda pasan al menos 2 dias, aunque haya uno por recuperar
  const previo = ultimo(DE_DEUDA)
  if (previo && diasEntre(hoy, previo) < 2) return null

  // escalon: quien ACUMULA cuotas vencidas recibe el aviso por contrato, no los dos
  if (cfg.plantilla_vencida_grave && vencidas.length >= Number(cfg.grave_desde_cuotas || 4)) {
    const cada = Math.max(1, Number(cfg.repetir_contrato_dias || 7))
    const prev = ultimo(DE_CONTRATO)
    if (prev && diasEntre(hoy, prev) < cada) return null
    return conTitulo({ motivo: 'contrato', plantilla: cfg.plantilla_vencida_grave, q, params: [nombre, lote, proyecto, vencidas.length, monto2(total)] },
      'aviso_contrato', [nombre, lote, proyecto, vencidas.length, detalleVencido(vencidas), monto2(total)])
  }

  // el ultimo hito alcanzado: 2, 5, y despues 5 + 7, 5 + 14...
  const dd = diasEntre(hoy, q.due_date)
  const hitos = (cfg.dias_despues || []).map(Number).filter(d => d > 0).sort((a, b) => a - b)
  const base = hitos.length ? hitos[hitos.length - 1] : 0
  const cada = Math.max(1, Number(cfg.repetir_cada || 7))
  let hito = null
  for (const h of hitos) if (h <= dd) hito = h
  if (dd > base && dd - base >= cada) hito = base + Math.floor((dd - base) / cada) * cada
  if (hito == null || yaSalio(q, 'vencido_' + hito)) return null
  return conTitulo({ motivo: 'vencido_' + hito, plantilla: cfg.plantilla_vencida, q, params: [nombre, lote, proyecto, monto2(total), fechaCorta(q.due_date)] },
    'pago_vencido', [nombre, lote, proyecto, detalleVencido(vencidas), monto2(total)])
}

// Los avisos que ya salieron, por venta, de los ultimos 60 dias (paginado: la
// API corta en silencio a las 1000 filas).
async function enviosPorVenta(saleIds) {
  const desde = new Date(Date.now() - 60 * 86400e3).toISOString()
  const m = new Map()
  for (let i = 0; ; i += 1000) {
    let q = supabase.from('cobranza_envios').select('sale_id, installment_id, motivo, estado, created_at')
      .gte('created_at', desde).not('sale_id', 'is', null).order('created_at').range(i, i + 999)
    if (saleIds) q = q.in('sale_id', saleIds)
    const { data, error } = await q
    if (error) throw new Error('envios: ' + error.message)
    for (const e of (data || [])) {
      if (!m.has(e.sale_id)) m.set(e.sale_id, [])
      m.get(e.sale_id).push({ ...e, fecha: fechaLima(e.created_at) })
    }
    if (!data || data.length < 1000) break
  }
  return m
}

async function vistaPreviaAviso(chat) {
  const cfg = await config()
  const hoy = hoyLima()
  const ventas = (await ventasDe(chat.client_ids)).filter(v => v.status === 'en_proceso')
  if (!ventas.length) return 'Este cliente no tiene lotes con cuotas pendientes: no le toca ningún aviso.'
  const ids = ventas.map(v => v.id)
  const [envios, prom, rep] = await Promise.all([
    enviosPorVenta(ids),
    supabase.from('cobranza_promesas').select('sale_id').in('sale_id', ids).eq('estado', 'vigente').eq('es_prueba', false),
    supabase.from('cobranza_pagos_reportados').select('sale_id').in('sale_id', ids).eq('estado', 'pendiente').eq('es_prueba', false),
  ])
  const [noCuadra, aprobadas] = await Promise.all([cuentasQueNoCuadran(ventas), aprobadasRecientes()])
  const lineas = []
  for (const v of ventas) {
    const fuera = v.auto_cobranza === false ? 'la cobranza automática está PAUSADA en su ficha'
      : (prom.data || []).some(p => p.sale_id === v.id) ? 'tiene una promesa de pago vigente'
      : (rep.data || []).some(p => p.sale_id === v.id) ? 'tiene un voucher esperando validación'
      : noCuadra.has(v.id) ? '🚦 la cuenta no cuadra. ' + POR_REVISAR + noCuadra.get(v.id).join(' ') : null
    if (fuera) { lineas.push(loteDe(v) + ': no recibe avisos (' + fuera + ')'); continue }
    const cli = (chat.clientes || []).find(c => c.id === v.client_id)
    const d = elegirPlantilla(marcarAviso(decidirAviso({ ...v, client: cli }, cfg, hoy, envios.get(v.id) || []), await cfgProyectos(), v.lot?.project?.id), aprobadas)
    lineas.push(loteDe(v) + ': ' + (d
      ? `hoy le toca "${d.motivo}" con la plantilla ${d.plantilla || '(SIN NOMBRE — configurar)'}:\n${textoDelAviso(d)}`
      : 'hoy no le toca aviso con la configuración actual'))
  }
  const noHoy = diaDeCobranza(cfg, hoy)
  return '📨 VISTA PREVIA DE AVISOS (no se envía)\n' + lineas.join('\n\n')
    + (noHoy ? '\n\n⚠ Igual hoy no saldría ninguno: ' + noHoy + ' (Ley 29571: no se cobra sábados, domingos ni feriados).' : '')
}

// El texto tal cual le llega al cliente: lo ve la secretaria en el chat y el
// agente sabe que se le dijo. Plantilla que no esta en plantillas_cobranza.js:
// su nombre y sus datos.
function textoDelAviso(d) {
  const p = PLANTILLAS.concat(PLANTILLAS_TIPO).find(x => x.nombre === nombreBase(d.plantilla))   // sql/166: también century_cobranza_* y *_v2; 29 oct: las _v3 con título
  return p ? comoSeVe(p, d.params.map(String), d.marca || null) : `Aviso "${d.plantilla}" (${d.motivo}): ${d.params.join(' · ')}`
}

async function registrarEnvio(tel, d, extra, cfg) {
  const fila = { phone: tel, motivo: d.motivo, plantilla: d.plantilla, parametros: d.params, estado: 'enviado', ...extra }
  try {
    const r = await WA.enviarPlantilla(tel, d.plantilla, d.params.map(String), cfg.plantilla_idioma || 'es', d.numero_id || null)   // sql/166: por el número del proyecto
    fila.wa_id = r.messages?.[0]?.id || null
  } catch (e) { fila.estado = 'fallido'; fila.error = String(e.message || e).slice(0, 300) }
  await supabase.from('cobranza_envios').insert(fila)
  const chat = await chatDe(tel, false, null, d.numero_id || process.env.WA_PHONE_NUMBER_ID || null)
  await supabase.from('cobranza_mensajes').insert({ chat_id: chat.id, direccion: 'out', autor: 'plantilla', texto: textoDelAviso(d), estado: fila.estado, error: fila.error || null, wa_id: fila.wa_id || null })
  await supabase.from('cobranza_chats').update({ ultimo_mensaje_at: new Date().toISOString() }).eq('id', chat.id)
  return fila.estado === 'enviado'
}

// sql/161: el texto propio que escribió la secretaria para ESTE cliente, como texto
// libre (la ventana de 24 h está abierta). Queda en cobranza_envios con plantilla
// 'texto_propio' para que la escalera lo cuente igual que un aviso, y se borra
// de la ficha del cliente: es para UN aviso.
async function registrarTextoPropio(tel, d, texto, extra) {
  const chat = await chatDe(tel, false, null, d.numero_id || process.env.WA_PHONE_NUMBER_ID || null)
  const ok = await enviarAlCliente(chat, texto, 'plantilla')
  await supabase.from('cobranza_envios').insert({ phone: tel, motivo: d.motivo, plantilla: 'texto_propio', parametros: [texto], estado: ok ? 'enviado' : 'fallido', ...extra })
  if (ok) await supabase.from('cobranza_clientes_cfg').update({ aviso_texto: null, updated_at: new Date().toISOString() }).eq('client_id', extra.client_id)
  return ok
}

// soloActivas = false trae tambien las pausadas (auto_cobranza = false): la
// proyeccion de la pantalla Avisos por cliente las muestra como "no recibe".
async function todasLasVentas(soloActivas = true) {
  const cols = 'id, client_id, status, auto_cobranza, total_sale_price, initial_amount_paid, financed_amount, client:clients!sales_client_id_fkey(id, full_name, phone, phone_valid, phone_bot, phone2, phone2_valid, phone2_bot), lot:lots!inner(mz, lt, project:projects(id, name)), installments(id, installment_number, amount, amount_paid, due_date, status)'
  const out = []
  for (let desde = 0; ; desde += 500) {   // paginado: Supabase corta en silencio a las 1000 filas
    let q = supabase.from('sales').select(cols).eq('status', 'en_proceso').order('id').range(desde, desde + 499)
    if (soloActivas) q = q.eq('auto_cobranza', true)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    out.push(...(data || []))
    if (!data || data.length < 500) break
  }
  return out
}

// Ley 29571 art. 62 (metodos abusivos de cobranza): nada de cobrar sabados,
// domingos, feriados ni entre las 20:00 y las 07:00. Si hoy no se puede, no se
// marca el barrido: los avisos salen el siguiente dia habil.
function diaDeCobranza(cfg, hoy) {
  if (!cfg.avisos_dias_habiles) return null
  const dia = new Date(hoy + 'T12:00:00Z').getUTCDay()          // 0 domingo, 6 sabado
  if (dia === 0 || dia === 6) return dia === 0 ? 'es domingo' : 'es sábado'
  if ((cfg.feriados || []).includes(hoy)) return 'es feriado'
  return null
}

// 28 oct: SOLO se manda una plantilla que Meta ya APROBÓ. Un envío fallido cuenta
// como "ya salió" en la escalera (no se repetiría), así que con una plantilla en
// revisión ni se intenta. Sin WA_WABA_ID no se puede preguntar: se manda como antes.
// Si Meta no contesta, null = no se sabe → no se manda nada (mejor tarde que quemado).
async function plantillasAprobadas() {
  const waba = String(process.env.WA_WABA_ID || '').replace(/\D/g, '')
  if (!waba) return undefined
  try {
    const r = await WA.listarPlantillas(waba)
    return new Set((r.data || []).filter(t => t.status === 'APPROVED').map(t => t.name))
  } catch (e) { log('AVISOS: no pude leer las plantillas de Meta:', String(e.message || e).slice(0, 160)); return null }
}
// para la proyección y la vista previa (no para el envío): la lista de Meta de
// hace menos de 10 minutos alcanza
let _aprobadas = { t: 0, v: undefined }
async function aprobadasRecientes() {
  if (Date.now() - _aprobadas.t < 10 * 60e3) return _aprobadas.v
  const v = await plantillasAprobadas()
  if (v !== null) _aprobadas = { t: Date.now(), v }
  return v
}

let _avisoSinAprobar = 0
let barriendo = false
async function barridoAvisos() {
  if (barriendo) return
  const cfg = await config()
  const hoy = hoyLima()
  if (!cfg.avisos_activos || cfg.ultimo_barrido === hoy) return
  const ahora = horaLima()
  if (ahora < String(cfg.hora_avisos || '09:00').slice(0, 5)) return
  if (ahora >= '20:00') return                                   // fuera de hora: mañana
  const noHoy = diaDeCobranza(cfg, hoy)
  if (noHoy) { log('AVISOS: hoy no se cobra (' + noHoy + '). Salen el siguiente día hábil.'); return }
  if (!WA_LISTO) { log('AVISOS: falta WA_TOKEN, no se envía nada'); return }
  const aprobadas = await plantillasAprobadas()
  if (aprobadas === null || (aprobadas && !aprobadas.size)) {
    // sin marcar el día: se vuelve a mirar en 5 minutos y sale apenas Meta apruebe
    if (!_avisoSinAprobar || Date.now() - _avisoSinAprobar > 3 * 3600e3) { _avisoSinAprobar = Date.now(); log('AVISOS: ninguna plantilla aprobada por Meta todavía: no sale nada (se revisa cada 5 min)') }
    return
  }
  // 28 oct: las plantillas se recrearon con sufijo _v2 (las primeras se trabaron en
  // revisión). Mismo texto y mismas variables: sale la que Meta haya aprobado, la
  // nueva o la original, la que llegue primero.
  const usable = nombre => {
    if (!nombre) return null
    if (aprobadas === undefined) return nombre
    const base = String(nombre).replace(/_v2$/, '')
    for (const n of [nombre, base + '_v2', base]) if (aprobadas.has(n)) return n
    return null
  }
  const sirve = nombre => !!usable(nombre)
  barriendo = true
  try {
    log('=== AVISOS DE COBRANZA', hoy, '===')
    try { await supabase.rpc('mark_overdue_installments') } catch (e) { log('mark_overdue:', e.message) }
    // un voucher cuyo pago ya está en caja no frena el aviso de hoy (vuelta_agente.js)
    try { await VUELTA.cerrarYaCobrados() } catch (e) { log('vouchers ya cobrados:', String(e.message || e)) }
    const { count: yaHoy } = await supabase.from('cobranza_envios').select('id', { count: 'exact', head: true }).gte('created_at', inicioDiaLima(hoy))
    let cupo = Number(cfg.tope_diario ?? 200) - (yaHoy || 0)
    const [ventas, prom, rep, envios, chats] = await Promise.all([
      todasLasVentas(),
      supabase.from('cobranza_promesas').select('sale_id').eq('estado', 'vigente').eq('es_prueba', false),
      supabase.from('cobranza_pagos_reportados').select('sale_id, monto, created_at, client:clients(full_name)').eq('estado', 'pendiente').eq('es_prueba', false),
      enviosPorVenta(null),
      supabase.from('cobranza_chats').select('phone, ultimo_entrante_at').eq('es_prueba', false).not('ultimo_entrante_at', 'is', null).limit(5000),
    ])
    // quien prometio una fecha o ya mando su voucher no recibe el aviso generico
    const conPromesa = new Set((prom.data || []).map(p => p.sale_id))
    const enRevision = new Set((rep.data || []).map(p => p.sale_id))
    const escribio = new Map((chats.data || []).map(c => [nueve(c.phone), c.ultimo_entrante_at]))
    const propios = await textosPropios()
    const porProy = await cfgProyectos()   // sql/165: proyectos con los avisos apagados
    const plazo = Math.max(1, Number(cfg.plazo_contrato_dias || 7))
    const noCuadra = await cuentasQueNoCuadran(ventas)   // SEMÁFORO: si no se puede revisar, hoy no sale nada
    let enviados = 0, sinPlantilla = 0, topeAlcanzado = false, proyApagado = 0
    const sinRespuesta = [], porRevisar = []
    for (const v of ventas) {
      const tels = telefonosBot(v.client)
      if (!tels.length || conPromesa.has(v.id) || enRevision.has(v.id)) continue
      if (!proyectoRecibeAvisos(porProy, v.lot.project?.id)) { proyApagado++; continue }
      const env = envios.get(v.id) || []
      // Plazo para comunicarse: recibió el aviso por contrato hace `plazo` días o más
      // y no escribió desde entonces → a la secretaria (se revisa antes de mandar el
      // aviso de esta semana, así que sigue en la lista mientras no conteste).
      const ultContrato = env.filter(e => DE_CONTRATO.test(e.motivo) && e.estado !== 'fallido').pop()
      if (ultContrato && diasEntre(hoy, ultContrato.fecha) >= plazo) {
        const vencidas = cuotasPendientes(v, hoy).filter(q => q.vencida)
        const contesto = tels.some(t => escribio.has(nueve(t)) && new Date(escribio.get(nueve(t))) >= new Date(ultContrato.created_at))
        if (vencidas.length >= Number(cfg.grave_desde_cuotas || 4) && !contesto)
          sinRespuesta.push('• ' + (v.client?.full_name || '?') + ' · ' + loteDe(v) + ' (' + (v.lot.project?.name || '') + ') · ' + vencidas.length + ' cuotas · '
            + soles(vencidas.reduce((s, q) => s + q.pendiente, 0)) + ' · aviso del ' + fechaCorta(ultContrato.fecha))
      }
      const d = elegirPlantilla(marcarAviso(decidirAviso(v, cfg, hoy, env), porProy, v.lot.project?.id), aprobadas)   // sql/166: número, plantilla y marca del proyecto
      if (!d) continue
      // SEMÁFORO: la cuenta no cuadra → hoy el aviso no sale (ni el texto propio); la
      // secretaria lo arregla en la ficha y sale en el siguiente barrido
      if (noCuadra.has(v.id)) {
        porRevisar.push('• ' + (v.client?.full_name || '?') + ' · ' + loteDe(v) + ' (' + (v.lot.project?.name || '') + '): ' + noCuadra.get(v.id)[0])
        continue
      }
      // sql/161: texto propio del próximo aviso, solo con la ventana de 24 h abierta
      // (regla de Meta); si no, sale la plantilla de siempre
      const propio = propios.get(v.client_id)
      const telVentana = propio && tels.find(t => escribio.has(nueve(t)) && Date.now() - new Date(escribio.get(nueve(t))).getTime() < 23.5 * 3600e3)
      if (telVentana && cupo > 0) {
        if (await registrarTextoPropio(telVentana, d, propio, { client_id: v.client_id, sale_id: v.id, installment_id: d.q.id })) { enviados++; cupo--; continue }
      }
      if (!d.plantilla) { sinPlantilla++; continue }
      if (!sirve(d.plantilla)) { sinPlantilla++; continue }   // en revisión en Meta: hoy no
      d.plantilla = usable(d.plantilla)
      for (const tel of tels) {
        if (cupo <= 0) { topeAlcanzado = true; break }
        if (await registrarEnvio(tel, d, { client_id: v.client_id, sale_id: v.id, installment_id: d.q.id }, cfg)) enviados++
        cupo--
        await espera(1200)
      }
      if (topeAlcanzado) break
    }

    // promesas: recordatorio N dias antes de la fecha prometida (si ese dia no se
    // puede cobrar, el dia habil anterior)
    const { data: proms } = await supabase.from('cobranza_promesas')
      .select('id, client_id, sale_id, fecha_promesa, monto, avisar_dias_antes, client:clients(id, full_name, phone, phone_valid, phone_bot, phone2, phone2_valid, phone2_bot), sale:sales(id, lot:lots(mz, lt, project:projects(id, name)), installments(id, amount, amount_paid, status, installment_number, due_date))')
      .eq('estado', 'vigente').eq('es_prueba', false).is('aviso_enviado_at', null)
    for (const p of (proms || [])) {
      if (topeAlcanzado || !sirve(cfg.plantilla_promesa) || !p.sale) continue
      if (!proyectoRecibeAvisos(porProy, p.sale.lot?.project?.id)) continue   // sql/165
      const dias = p.avisar_dias_antes ?? cfg.promesa_avisar_dias ?? 1
      if (!(hoy >= habilHasta(cfg, sumarDias(p.fecha_promesa, -dias)) && hoy <= p.fecha_promesa)) continue
      const pend = cuotasPendientes(p.sale, hoy)
      const monto = p.monto || (pend[0] ? pend[0].pendiente : 0)
      const base = { motivo: 'promesa', plantilla: cfg.plantilla_promesa, params: [nombrePila(p.client?.full_name), fechaCorta(p.fecha_promesa), monto2(monto), loteDe(p.sale), p.sale.lot?.project?.name || ''] }
      const d = elegirPlantilla(marcarAviso(conTitulo(base, 'promesa', base.params), porProy, p.sale.lot?.project?.id), aprobadas)
      if (!sirve(d.plantilla)) continue
      d.plantilla = usable(d.plantilla)
      let ok = false
      for (const tel of telefonosBot(p.client)) {
        if (cupo <= 0) { topeAlcanzado = true; break }
        ok = (await registrarEnvio(tel, d, { client_id: p.client_id, sale_id: p.sale_id, promesa_id: p.id }, cfg)) || ok
        cupo--
        await espera(1200)
      }
      if (ok) await supabase.from('cobranza_promesas').update({ aviso_enviado_at: new Date().toISOString() }).eq('id', p.id)
    }

    // promesas vencidas: ¿pago algo desde que prometio?
    const { data: vencidas } = await supabase.from('cobranza_promesas')
      .select('id, sale_id, monto, created_at, fecha_promesa, client:clients(full_name)')
      .eq('estado', 'vigente').eq('es_prueba', false).lt('fecha_promesa', hoy)
    const incumplidas = []
    for (const p of (vencidas || [])) {
      const { data: pagos } = p.sale_id
        ? await supabase.from('daily_income').select('amount').eq('sale_id', p.sale_id).gte('created_at', p.created_at)
        : { data: [] }
      const pagado = (pagos || []).reduce((s, x) => s + Number(x.amount), 0)
      const cumplida = pagado > 0 && (!p.monto || pagado + 0.01 >= Number(p.monto))
      await supabase.from('cobranza_promesas').update({ estado: cumplida ? 'cumplida' : 'incumplida', cerrado_at: new Date().toISOString() }).eq('id', p.id)
      if (!cumplida) incumplidas.push('• ' + (p.client?.full_name || '?') + ' — prometió ' + fechaCorta(p.fecha_promesa))
    }

    await supabase.from('cobranza_config').update({ ultimo_barrido: hoy }).eq('id', 1)
    log('AVISOS:', enviados, 'enviados', sinPlantilla ? '· ' + sinPlantilla + ' sin plantilla configurada' : '', proyApagado ? '· ' + proyApagado + ' de proyectos con avisos apagados' : '', porRevisar.length ? '· ' + porRevisar.length + ' frenados por el semáforo (no cuadran)' : '', topeAlcanzado ? '· TOPE DIARIO ALCANZADO' : '')
    const partes = []
    if (topeAlcanzado) partes.push('🛑 Se llegó al tope diario de ' + cfg.tope_diario + ' avisos: el resto sale mañana.')
    if (porRevisar.length) partes.push('🚦 ' + porRevisar.length + ' aviso(s) NO salieron porque la cuenta no cuadra. Se arregla en la ficha del lote (pestaña Cuotas) y el aviso sale en el siguiente barrido:\n'
      + porRevisar.slice(0, 15).join('\n') + (porRevisar.length > 15 ? '\n… y ' + (porRevisar.length - 15) + ' más (Cobranza IA → Clientes y avisos → 🚦 Por revisar)' : ''))
    if (sinPlantilla) partes.push('⚠ ' + sinPlantilla + ' aviso(s) no salieron porque falta el nombre de la plantilla en la configuración.')
    // sin validar no salen los avisos de esa venta: que nadie lo descubra meses después
    const atrasados = (rep.data || []).filter(p => Date.now() - new Date(p.created_at).getTime() > 2 * 86400e3)
    if (atrasados.length) partes.push('💵 ' + atrasados.length + ' voucher(s) por validar hace más de 2 días. Mientras tanto a esos clientes NO se les cobra (Cobranza IA → Por validar):\n'
      + atrasados.slice(0, 15).map(p => '• ' + (p.client?.full_name || '?') + ' · ' + (p.monto ? soles(p.monto) : 'monto no legible')).join('\n'))
    if (incumplidas.length) partes.push('📅 Promesas incumplidas:\n' + incumplidas.join('\n'))
    if (sinRespuesta.length) partes.push('⚖ Sin respuesta al aviso por contrato (' + plazo + ' días o más). Evaluar la carta notarial:\n' + sinRespuesta.join('\n'))
    if (partes.length) await avisarResponsables('*COBRANZA — resumen de avisos ' + fechaCorta(hoy) + '*\nEnviados: ' + enviados + '\n\n' + partes.join('\n\n'))
  } catch (e) { log('barridoAvisos:', String(e.message || e)) }
  finally { barriendo = false }
  proyectarAvisos('después del barrido').catch(() => {})   // Avisos por cliente (sql/159)
}

// ============================================================================
// PROYECCION: que aviso le toca a cada venta y cuando (sql/159)
// ============================================================================
// Para la pantalla "Avisos por cliente" del panel. La escalera NO se repite en
// el panel ni en SQL: aca se corre decidirAviso dia por dia hacia adelante hasta
// el primer dia habil en que sale algo, y el resultado queda en
// cobranza_proximo_aviso (una fila por venta vigente). Corre cada 30 min,
// despues de cada barrido y cuando el panel lo pide (cobranza_config.proyectar_ahora).
const HORIZONTE_DIAS = 400
function proximoAviso(v, cfg, hoy, envios) {
  for (let i = 0; i <= HORIZONTE_DIAS; i++) {
    const d = sumarDias(hoy, i)
    if (diaDeCobranza(cfg, d)) continue
    const r = decidirAviso(v, cfg, d, envios)
    if (r) return { ...r, fecha: d }
  }
  return null
}

let proyectando = false
async function proyectarAvisos(porQue = 'programada') {
  if (proyectando) return
  proyectando = true
  const inicio = new Date().toISOString()
  try {
    const cfg = await config()
    const hoy = hoyLima()
    const [ventas, prom, rep, envios] = await Promise.all([
      todasLasVentas(false),
      supabase.from('cobranza_promesas').select('sale_id, fecha_promesa').eq('estado', 'vigente').eq('es_prueba', false),
      supabase.from('cobranza_pagos_reportados').select('sale_id').eq('estado', 'pendiente').eq('es_prueba', false),
      enviosPorVenta(null),
    ])
    const conPromesa = new Map((prom.data || []).map(p => [p.sale_id, p.fecha_promesa]))
    const enRevision = new Set((rep.data || []).map(p => p.sale_id))
    const propios = await textosPropios()
    const porProy = await cfgProyectos()   // sql/165
    const [noCuadra, aprobadas] = await Promise.all([cuentasQueNoCuadran(ventas), aprobadasRecientes()])   // semáforo + plantillas con título
    const filas = []
    for (const v of ventas) {
      const pend = cuotasPendientes(v, hoy)
      const vencidas = pend.filter(q => q.vencida)
      const fila = {
        sale_id: v.id, estado: 'programado', detalle: null, motivo: null, fecha: null, plantilla: null, texto: null, cuota: null, monto: null,
        n_pendientes: pend.length, n_vencidas: vencidas.length,
        deuda_vencida: Math.round(vencidas.reduce((s, q) => s + q.pendiente, 0) * 100) / 100,
        calculado_at: inicio,
      }
      const d = pend.length ? elegirPlantilla(marcarAviso(proximoAviso(v, cfg, hoy, envios.get(v.id) || []), porProy, v.lot.project?.id), aprobadas) : null
      if (d) Object.assign(fila, { motivo: d.motivo, fecha: d.fecha, plantilla: d.plantilla || null, texto: textoDelAviso(d), cuota: d.q?.installment_number ?? null, monto: d.q ? d.q.pendiente : null })
      // texto propio (sql/161): se muestra el que escribió la secretaria y, debajo, la plantilla de respaldo
      if (d && propios.has(v.client_id)) fila.texto = '✍️ TEXTO PROPIO (sale así si el cliente escribió en las últimas 24 h):\n' + propios.get(v.client_id) + '\n\n— Si no, sale la plantilla:\n' + fila.texto
      // por que NO recibe (en este orden, el mismo que usa el barrido)
      if (!pend.length) { fila.estado = 'al_dia'; fila.detalle = 'No tiene cuotas pendientes.' }
      else if (!proyectoRecibeAvisos(porProy, v.lot.project?.id)) { fila.estado = 'proyecto_pausado'; fila.detalle = 'Los avisos están apagados para todo el proyecto ' + (v.lot.project?.name || '') + ' (Cobranza IA → Clientes y avisos → interruptor del proyecto).' }
      else if (v.auto_cobranza === false) { fila.estado = 'pausado'; fila.detalle = 'La cobranza automática está pausada (casilla "recibe avisos").' }
      else if (!telefonosBot(v.client).length) { fila.estado = 'sin_celular'; fila.detalle = 'Ningún celular de la ficha está validado y habilitado para el bot.' }
      else if (conPromesa.has(v.id)) { fila.estado = 'promesa'; fila.detalle = 'Tiene una promesa de pago vigente para el ' + fechaCorta(conPromesa.get(v.id)) + ': recibe solo el recordatorio de la promesa.' }
      else if (enRevision.has(v.id)) { fila.estado = 'voucher'; fila.detalle = 'Tiene un voucher esperando validación: no se le cobra hasta que se revise.' }
      else if (noCuadra.has(v.id)) { fila.estado = 'revisar'; fila.detalle = POR_REVISAR + noCuadra.get(v.id).join(' ') }
      else if (!d) { fila.estado = 'nada'; fila.detalle = 'Con la configuración actual no le toca ningún aviso en los próximos ' + HORIZONTE_DIAS + ' días.' }
      else if (!d.plantilla) { fila.estado = 'sin_plantilla'; fila.detalle = 'Le toca "' + d.motivo + '" pero falta el nombre de la plantilla en Configuración.' }
      filas.push(fila)
    }
    for (let i = 0; i < filas.length; i += 200) {
      const { error } = await supabase.from('cobranza_proximo_aviso').upsert(filas.slice(i, i + 200), { onConflict: 'sale_id' })
      if (error) throw new Error(error.message + (/cobranza_proximo_aviso/.test(error.message) ? ' (¿falta correr sql/159?)' : ''))
    }
    // ventas que dejaron de estar vigentes: fuera
    await supabase.from('cobranza_proximo_aviso').delete().lt('calculado_at', inicio)
    await supabase.from('cobranza_config').update({ proyeccion_at: new Date().toISOString(), proyectar_ahora: false }).eq('id', 1)
    const prog = filas.filter(f => f.estado === 'programado').length
    log('PROYECCION (' + porQue + '):', filas.length, 'ventas ·', prog, 'con aviso programado ·', filas.length - prog, 'no reciben')
  } catch (e) { log('proyectarAvisos:', String(e.message || e)) }
  finally { proyectando = false }
}
// el panel pidio recalcular (boton o cambio de casillas)
async function proyeccionPedida() {
  const { data } = await supabase.from('cobranza_config').select('proyectar_ahora').eq('id', 1).maybeSingle()
  if (data?.proyectar_ahora) await proyectarAvisos('pedida desde el panel')
}

// 29 oct 2026: BOLETAS que Meta rechazó por la ventana de 24 h ("Re-engagement
// message") mientras la plantilla comprobante_de_pago seguía en revisión (5 el 29 oct).
// Apenas Meta la aprueba se vuelven a encolar: solo la última de cada cliente y
// archivo (la secretaria a veces la mandó dos veces), solo si después no le llegó
// otra igual y como mucho dos veces. index.js (agente-urbis) las manda por la plantilla.
// 21 dic 2026: también las que Meta frenó por falta de pago (del 1 al 15 dic se
// perdieron 13 boletas así). Se sabe que ya se pagó cuando una plantilla POSTERIOR
// llegó de verdad; por eso mira 30 días y no reenvía mientras siga el corte. Una
// boleta que mientras tanto se anuló o SUNAT rechazó no se reenvía.
async function reencolarBoletasFallidas() {
  if (!WA_LISTO) return
  const aprobadas = await aprobadasRecientes()
  if (!aprobadas || !aprobadas.has('comprobante_de_pago')) return
  const { data, error } = await supabase.from('scheduled_messages')
    .select('id, recipient_phone, media_url, attempts, entrega, entrega_error, entrega_at, created_at')
    .eq('tipo', 'comprobante_panel').gte('created_at', new Date(Date.now() - 30 * 86400e3).toISOString())
    .order('created_at', { ascending: false }).limit(1000)
  if (error || !data) return
  const hace7 = new Date(Date.now() - 7 * 86400e3).toISOString()
  const { data: ok } = await supabase.from('cobranza_envios').select('created_at').in('estado', ['entregado', 'leido']).neq('plantilla', 'texto_propio')
    .order('created_at', { ascending: false }).limit(1)
  const ultimaBuena = ok?.[0]?.created_at ? new Date(ok[0].created_at).getTime() : 0   // última plantilla que Meta sí dejó pasar
  const vistos = new Set()
  for (const m of data) {                                      // de la más nueva a la más vieja
    const k = nueve(m.recipient_phone) + '|' + m.media_url
    if (vistos.has(k)) continue
    vistos.add(k)
    if (m.entrega !== 'fallido' || Number(m.attempts || 0) >= 2) continue
    const porVentana = /engagement/i.test(m.entrega_error || '') && m.created_at >= hace7
    const porPago = /eligib|payment/i.test(m.entrega_error || '') && new Date(m.entrega_at || m.created_at).getTime() < ultimaBuena
    if (!porVentana && !porPago) continue
    const { data: comp } = await supabase.from('comprobantes').select('estado, motivo_baja').eq('wsp_msg_id', m.id).maybeSingle()
    if (comp && (comp.motivo_baja || !['firmado', 'en_sunat', 'aceptado'].includes(comp.estado))) continue
    await supabase.from('scheduled_messages').update({
      status: 'pendiente', entrega: null, entrega_error: null, last_error: null, wa_msg_id: null,
      attempts: Number(m.attempts || 0) + 1, scheduled_for: new Date().toISOString(),
    }).eq('id', m.id)
    log('BOLETA reencolada (' + (porPago ? 'Meta ya cobró: se había frenado por el pago' : 'Meta ya aprobó comprobante_de_pago') + '):', m.recipient_phone)
  }
}

// ============================================================================
// ARRANQUE
// ============================================================================
async function latido() {
  await supabase.from('cobranza_config').update({
    latido: new Date().toISOString(),
    latido_info: { whatsapp: WA_LISTO, ia: !!ia, clave_ia_propia: CLAVE_PROPIA, telegram: TG.activo(), puerto: PUERTO },
  }).eq('id', 1).then(() => {}, () => {})
}

function cadaTanto(fn, ms, nombre) {
  let ocupado = false
  setInterval(async () => {
    if (ocupado) return
    ocupado = true
    try { await fn() } catch (e) { log(nombre + ':', String(e.message || e)) } finally { ocupado = false }
  }, ms)
}

if (TG.setLog) TG.setLog(log)
const VUELTA = require('./vuelta_agente').crear({ supabase, log, config, cfgProyectos, proyectoConAgente, ventasDe })
WA.servidorWebhook({
  puerto: PUERTO,
  alRecibir: (m, v) => entrante(m, v).catch(e => log('entrante:', String(e.message || e))),
  alEstado: s => estadoEntrega(s).catch(() => {}),
  alEco: (x, v) => eco(x, v).catch(e => log('eco:', String(e.message || e))),
})
cadaTanto(salientesPanel, 5000, 'salientes')
cadaTanto(avisosLeadsSinNumero, 10000, 'leads sin número')
cadaTanto(pruebas, 3000, 'pruebas')
cadaTanto(barridoAvisos, 5 * 60000, 'avisos')
cadaTanto(latido, 60000, 'latido')
cadaTanto(VUELTA.devolverChats, 5 * 60000, 'vuelta al agente')          // 30 dic: el chat vuelve solo
cadaTanto(VUELTA.cerrarYaCobrados, 10 * 60000, 'vouchers ya cobrados')
cadaTanto(proyectarAvisos, 30 * 60000, 'proyeccion')        // Avisos por cliente (sql/159)
cadaTanto(proyeccionPedida, 20000, 'proyeccion pedida')
cadaTanto(reencolarBoletasFallidas, 10 * 60000, 'boletas fallidas')      // 29 oct: se reenvían al aprobarse la plantilla
// 28 dic 2026: renueva el token de Meta y avisa por Telegram si los envíos se cortan
const VIGIA = require('./vigia_meta').crear({ supabase, log, avisarTelefono })
if (WA_LISTO) { cadaTanto(VIGIA.revisar, 5 * 60000, 'vigía Meta'); setTimeout(() => VIGIA.revisar().catch(e => log('vigía Meta:', String(e.message || e))), 20000) }
setTimeout(() => proyectarAvisos('al arrancar').catch(() => {}), 15000)
latido()
config().then(c => log('AGENTE DE COBRANZA corriendo · webhook :' + PUERTO
  + ' · WhatsApp ' + (WA_LISTO ? 'listo' : 'SIN TOKEN (solo pruebas)')
  + ' · IA ' + (ia ? (CLAVE_PROPIA ? 'clave propia' : 'clave GENERAL (crear COBRANZA_ANTHROPIC_API_KEY)') : 'SIN CLAVE')
  + ' · agente ' + (c.agente_activo ? 'ON' : 'off') + ' · avisos ' + (c.avisos_activos ? 'ON' : 'off')))
