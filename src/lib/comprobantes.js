// BOLETAS Y FACTURAS ELECTRÓNICAS DE LOS COBROS (sql/113)
// El panel nunca habla con SUNAT: pide el comprobante (pedir_comprobante) y lo emite
// el servidor con el RUC del proyecto. Aquí está lo que comparten la ficha del
// lote, Pagos y la pantalla Comprobantes: leerlos, saber en qué van y pedirlos.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { textoLotes } from './lotes'

export const COLS_COMPROBANTE = 'id, project_id, lot_id, sale_id, client_id, tipo, ruc, serie, numero, ambiente, fecha_emision, cliente_tipo_doc, cliente_numero, cliente_nombre, cliente_direccion, items, total, estado, codigo, mensaje, firma, pdf_url, xml_url, cdr_url, motivo_baja, intentos, proximo_intento, creado_at, emitido_at, ref_id, ref_tipo, ref_serie, ref_numero, motivo_codigo, nota_motivo, nota_id, wsp_a, wsp_at, wsp_estado, wsp_error'

// "Boleta", "Factura" o "Nota de crédito" (sql/191)
export const nombreTipo = c => c?.tipo === 'factura' ? 'Factura' : c?.tipo === 'nota_credito' ? 'Nota de crédito' : 'Boleta'
// Pasados 7 días SUNAT ya no acepta la baja: "Anular" emite una nota de crédito (sql/191)
export function anulaConNota(c) {
  if (!c || c.ambiente !== 'produccion' || c.numero == null || c.tipo === 'nota_credito') return false
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  const limite = new Date(hoy + 'T12:00:00Z'); limite.setUTCDate(limite.getUTCDate() - 7)
  return String(c.fecha_emision) < limite.toISOString().slice(0, 10)
}

// En qué va un comprobante, dicho para quien cobra (no para un contador)
export const ESTADOS = {
  pendiente:  { t: 'en cola',       c: 'cp-espera', ayuda: 'El servidor lo está por emitir.' },
  emitiendo:  { t: 'emitiendo…',    c: 'cp-espera', ayuda: 'Se está firmando y enviando.' },
  error:      { t: 'reintentando',  c: 'cp-aviso',  ayuda: 'No salió todavía. Se reintenta solo.' },
  firmado:    { t: 'emitida',       c: 'cp-ok',     ayuda: 'Boleta firmada y válida. Se informa a SUNAT en el resumen del día siguiente.' },
  en_sunat:   { t: 'en SUNAT',      c: 'cp-ok',     ayuda: 'Viaja en el resumen diario; SUNAT está por contestar.' },
  aceptado:   { t: 'aceptada',      c: 'cp-ok',     ayuda: 'Aceptada por SUNAT.' },
  por_anular: { t: 'anulando…',     c: 'cp-aviso',  ayuda: 'Se pidió anular: el servidor le informa la baja a SUNAT.' },
  anulado:    { t: 'anulada',       c: 'cp-gris',   ayuda: 'Dada de baja. El pago puede llevar otro comprobante.' },
  rechazado:  { t: 'rechazada',     c: 'cp-mal',    ayuda: 'SUNAT la rechazó: no vale. Hay que emitir otra.' },
}
// "vivo" = el pago ya tiene comprobante (o está saliendo): no se le emite otro
export const estaVivo = c => !!c && !['rechazado', 'anulado'].includes(c.estado)
// todavía puede cambiar solo: conviene seguir mirando
export const enCamino = c => !!c && ['pendiente', 'emitiendo', 'error', 'por_anular'].includes(c.estado)
export const nombreComprobante = c => c ? c.serie + (c.numero != null ? '-' + c.numero : '') : ''
export const esPrueba = c => !!c && c.ambiente === 'beta'
export const TIPO_DOC = { 1: 'DNI', 4: 'Carné de extranjería', 7: 'Pasaporte', 6: 'RUC', 0: 'Sin documento' }

// RUC peruano: 11 dígitos, empieza con 10, 15, 17 o 20 y el último es verificador
export function rucValido(ruc) {
  const r = String(ruc || '').trim()
  if (!/^(10|15|17|20)\d{9}$/.test(r)) return false
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const suma = pesos.reduce((s, p, i) => s + p * Number(r[i]), 0)
  const resto = 11 - (suma % 11)
  return (resto === 10 ? 0 : resto === 11 ? 1 : resto) === Number(r[10])
}

// La línea del comprobante que se propone para un pago (la secretaria la puede
// cambiar). Es la misma que arma la base si no se le manda ninguna.
// La línea del comprobante, corta y en el orden que pidió el dueño (11 nov 2026):
//   "CUOTA N° 12 - MZ B LT 16 DEL PROYECTO EL TRIUNFO DE NESHUYA"
// En una venta conjunta (una sola cuota por varios lotes) los nombra a todos:
//   "CUOTA N° 40 - MZ E LT 9, 19 Y 20 DEL PROYECTO LAS PRADERAS DE PUCALLPA"
// Sin el "DE 60" del total de cuotas: totalCuotas ya no se usa; queda en la firma por
// los que la llaman.
export function descripcionPago(p, lote, proyecto, totalCuotas) {   // eslint-disable-line no-unused-vars
  const n = p.installment?.installment_number
  const concepto = p.income_type === 'cuota' ? ('CUOTA N° ' + (n ?? '')).trim()
    : p.income_type === 'inicial' ? 'CUOTA INICIAL'
    : p.income_type === 'separacion' ? 'SEPARACIÓN'
    : p.income_type === 'mora' ? 'MORA' : 'PAGO'
  const l = lote || p.lot
  return (concepto + (l ? ' - ' + textoLotes(l) : '') + (proyecto?.name ? ' DEL PROYECTO ' + proyecto.name : '')).toUpperCase()
}

// "Una sola línea" por todo el depósito (sql/206). Un depósito que el sistema partió
// en dos (cierra la 36 y adelanta la 37) queda:
//   "CUOTAS N° 36 Y 37 - MZ H LT 10 DEL PROYECTO LAS PRADERAS DE PUCALLPA"
// Es solo lo que se propone: quien emite lo cambia como quiera.
export function descripcionJunta(pagos, lote, proyecto) {
  const lista = pagos || []
  const y = l => l.length <= 1 ? String(l[0] ?? '') : l.slice(0, -1).join(', ') + ' Y ' + l[l.length - 1]
  const nums = [...new Set(lista.filter(p => p.income_type === 'cuota' && p.installment?.installment_number != null)
    .map(p => Number(p.installment.installment_number)))].sort((a, b) => a - b)
  const partes = []
  // la separación es parte de la inicial: juntas son UNA "CUOTA INICIAL" por el total
  // (28 nov 2026: separa con 50, completa con 450 → boleta de la inicial de 500)
  if (lista.some(p => p.income_type === 'inicial')) partes.push('CUOTA INICIAL')
  else if (lista.some(p => p.income_type === 'separacion')) partes.push('SEPARACIÓN')
  if (nums.length) partes.push((nums.length > 1 ? 'CUOTAS N° ' : 'CUOTA N° ') + y(nums))
  if (lista.some(p => p.income_type === 'mora')) partes.push('MORA')
  if (!partes.length) partes.push('PAGO')
  const l = lote || lista.find(p => p.lot)?.lot
  return (y(partes) + (l ? ' - ' + textoLotes(l) : '') + (proyecto?.name ? ' DEL PROYECTO ' + proyecto.name : '')).toUpperCase()
}

// LA SEPARACIÓN NO LLEVA BOLETA SOLA (28 nov 2026): sale junto con la inicial. El
// cliente separa con S/ 50 y a la semana completa con S/ 450 en otro voucher: son dos
// depósitos de la misma venta y va UNA boleta por los S/ 500. Devuelve los otros pagos
// de separación o inicial de esa venta que todavía no tienen boleta (ni electrónica viva
// ni subida a mano). De un pago que es solo de cuotas no devuelve nada.
export const esDeInicial = p => p?.income_type === 'separacion' || p?.income_type === 'inicial'
// UNA CUOTA PAGADA EN DOS DEPÓSITOS (2 dic 2026): la cuota es de S/ 502, el cliente
// deposita 500 y luego 2 → son dos pagos de la MISMA cuota y va UNA boleta por 502.
// "Mismo concepto" = la misma cuota, o la inicial (la separación es parte de ella).
export const mismoConcepto = (a, b) => esDeInicial(a) ? esDeInicial(b)
  : !!a?.installment_id && a.installment_id === b?.installment_id
// Los pagos de OTRO concepto solo se ofrecen si son recientes (y no están en "no aplica"):
// una venta migrada puede tener decenas de pagos viejos sin boleta subida.
const DIAS_OTROS = 30
// Devuelve los otros pagos de esa venta que todavía no tienen boleta (ni electrónica
// viva ni subida a mano). Cada uno con `marcado`: los del mismo concepto (la misma
// cuota, o la inicial con la separación) van marcados de entrada; los demás pagos
// recientes de la venta se ofrecen sin marcar, por si se quieren juntar.
export async function pagosParaJuntar(items) {
  const propios = (items || []).map(p => p.id)
  if (!propios.length) return []
  const base = await supabase.from('daily_income').select('sale_id').in('id', propios)
  if (base.error) throw base.error
  const ventas = [...new Set((base.data || []).map(x => x.sale_id).filter(Boolean))]
  if (ventas.length !== 1) return []   // separación sin venta todavía: no hay con qué juntarla
  const { data, error } = await supabase.from('daily_income')
    .select('id, date, amount, operation_number, income_type, installment_id, voucher_url, receipt_na, sale_id, lot:lots(mz, lt, associated_to), installment:installments(installment_number), comprobante:comprobantes(estado)')
    .eq('sale_id', ventas[0]).eq('approved', true).is('receipt_url', null)
    .order('date').order('created_at')
  if (error) throw error
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  const desde = new Date(hoy + 'T12:00:00Z'); desde.setUTCDate(desde.getUTCDate() - DIAS_OTROS)
  const limite = desde.toISOString().slice(0, 10)
  return (data || [])
    .filter(p => !propios.includes(p.id) && !estaVivo(p.comprobante))
    .map(p => ({ ...p, marcado: items.some(i => mismoConcepto(i, p)) }))
    .filter(p => p.marcado || (!p.receipt_na && String(p.date || '') >= limite))
}

// Los pagos que cubre una línea: "pago_id" en la de siempre (una línea por pago);
// "pagos" en las líneas a elección (sql/206), que cubren todo el depósito.
export const pagosDeLinea = it => it?.pago_id ? [it.pago_id] : (it?.pagos || [])
export const pagosDeComprobante = c => [...new Set((c?.items || []).flatMap(pagosDeLinea))]

// De una lista de comprobantes, cuál le toca a cada pago: el vivo si lo hay, si no
// el último (para mostrar "rechazada" o "anulada" con su motivo).
export function comprobantePorPago(lista) {
  const m = new Map()
  for (const c of [...(lista || [])].sort((a, b) => String(a.creado_at).localeCompare(String(b.creado_at)))) {
    // la nota de crédito lleva las mismas líneas que el comprobante que anula, pero
    // no es el comprobante del pago
    if (c.tipo === 'nota_credito') continue
    for (const id of pagosDeComprobante(c)) {
      const antes = m.get(id)
      if (!antes || !estaVivo(antes) || estaVivo(c)) m.set(id, c)
    }
  }
  return m
}
export const comprobanteDeGrupo = (mapa, g) => {
  let ultimo = null
  for (const p of (g?.items || [])) {
    const c = mapa.get(p.id)
    if (estaVivo(c)) return c
    if (c) ultimo = c
  }
  return ultimo
}

const amable = e => {
  const m = String(e?.message || e || '')
  if (/PGRST20[25]|schema cache|does not exist|Could not find/i.test(m)) return 'El facturador todavía no está instalado en la base (falta correr sql/113).'
  return m
}

// fecha (sql/192): 'AAAA-MM-DD', hoy, ayer o anteayer y nunca antes del pago. Sin
// ella sale con la de hoy (y así funciona aunque sql/192 no esté corrido).
// lineas (sql/206): [{ descripcion, monto }] cuando no se emite "como se pagó"; la
// base revisa que sumen exacto lo cobrado. Sin ellas, una línea por pago, como antes
// (y así "como se pagó" funciona aunque sql/206 no esté corrido).
export async function pedirComprobante({ pagos, tipo, cliente, descripciones, fecha, lineas }) {
  const { data, error } = await supabase.rpc('pedir_comprobante', {
    p_pagos: pagos, p_tipo: tipo, p_cliente: cliente, p_descripciones: descripciones || null,
    ...(fecha ? { p_fecha: fecha } : {}),
    ...(lineas?.length ? { p_items: lineas.map(l => ({ descripcion: l.descripcion, monto: Number(l.monto).toFixed(2) })) } : {}),
  })
  if (error) {
    if (lineas?.length && /PGRST202|Could not find the function/i.test(String(error.code) + ' ' + String(error.message)))
      throw new Error('Para escribir las líneas a mano falta instalar sql/206 en la base. Mientras tanto se puede emitir con "Como se pagó".')
    throw new Error(amable(error))
  }
  return data
}
export async function anularComprobante(id, motivo) {
  const { data, error } = await supabase.rpc('anular_comprobante', { p_id: id, p_motivo: motivo })
  if (error) throw new Error(amable(error))
  return data   // 'cancelado' | 'anulado' | 'pedido' | 'nota' (sql/191: pasados los 7 días)
}
export async function reintentarComprobante(id) {
  const { error } = await supabase.rpc('reintentar_comprobante', { p_id: id })
  if (error) throw new Error(amable(error))
}

// ---- mandárselo al cliente por WhatsApp (sql/123) ----
// Dos caminos. Si el proyecto tiene SU WhatsApp conectado en el sistema, el panel
// solo lo pide y el PDF sale solo, desde el servidor. Si no lo tiene, se abre el
// WhatsApp de quien cobra con el mensaje y el enlace del PDF ya escritos. Nunca
// sale por el número de otro proyecto: cada proyecto es independiente.
export async function wspDelProyecto(projectId) {
  if (!projectId) return null
  const { data, error } = await supabase.rpc('wsp_del_proyecto', { p_project: projectId })
  return error ? null : (data || null)   // el número del proyecto, o null (también si sql/123 no está)
}
export function textoComprobanteWsp(c, proyecto) {
  const items = (c.items || []).map(i => i.descripcion).filter(Boolean)
  const detalle = items.slice(0, 3).join('; ') + (items.length > 3 ? ' y ' + (items.length - 3) + ' más' : '')
  const firma = proyecto?.fact_razon_social || proyecto?.name || ''
  return 'Buen día. Le enviamos su ' + (c.tipo === 'factura' ? 'factura electrónica ' : 'boleta de venta electrónica ')
    + c.serie + '-' + c.numero + ' por S/ ' + Number(c.total || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    + (detalle ? '\n' + detalle : '')
    + '\n\nPuede verla y descargarla aquí:\n' + c.pdf_url
    + '\n\nGracias por su pago.' + (firma ? '\n' + firma : '')
}
export const enlaceWsp = (tel, texto) => {
  const d = String(tel || '').replace(/\D/g, '')
  return 'https://wa.me/' + (d.length === 9 ? '51' + d : d) + '?text=' + encodeURIComponent(texto)
}
export async function enviarComprobanteWsp(id, telefono) {
  const { data, error } = await supabase.rpc('enviar_comprobante_wsp', { p_id: id, p_telefono: telefono })
  if (error) {
    const m = String(error.message || '')
    if (/PGRST20[25]|schema cache|does not exist|Could not find/i.test(m)) throw new Error('El envío por WhatsApp todavía no está instalado en la base (falta correr sql/123).')
    throw new Error(m)
  }
  return data   // el número al que va, ya con el código del país
}
// Lo que WhatsApp dice de cada envío (sql/276). 'enviado' = salió, pero Meta todavía no
// confirma que llegó: solo 'entregado' y 'leido' son de verdad.
export const ENVIO_WSP = {
  pendiente: { t: 'saliendo…',         c: 'cp-espera' },
  enviado:   { t: 'salió, sin confirmar', c: 'cp-aviso' },
  entregado: { t: 'le llegó',          c: 'cp-ok' },
  leido:     { t: 'lo leyó',           c: 'cp-ok' },
  fallido:   { t: 'no le llegó',       c: 'cp-mal' },
}
// El motivo de Meta viene en inglés y no dice qué hacer
export function motivoWsp(e) {
  const m = String(e || '')
  if (/eligib|payment/i.test(m)) return 'WhatsApp frenó los envíos por un pago pendiente con Meta. Al pagarse, se reenvía solo.'
  if (/undeliverable/i.test(m)) return 'WhatsApp no pudo entregar a ese número: lo más común es que no tenga WhatsApp. Confirma el celular con el cliente.'
  if (/engagement/i.test(m)) return 'el cliente no escribió en las últimas 24 h y salió sin plantilla. Vuelve a enviarlo.'
  return m.replace(/[.\s]+$/, '') + (m ? '.' : 'sin detalle.')
}
// En qué va el envío, solo, para mirarlo cada pocos segundos mientras sale.
export async function envioWsp(id) {
  const { data, error } = await supabase.from('comprobantes').select('wsp_a, wsp_at, wsp_estado, wsp_error').eq('id', id).maybeSingle()
  return error ? null : data
}
// Los celulares registrados de a quien se le emitió (el de la ficha del cliente)
export async function celularesDe(c) {
  let cli = null
  if (c?.client_id) cli = (await supabase.from('clients').select('phone, phone2').eq('id', c.client_id).maybeSingle()).data
  if (!cli && c?.sale_id) cli = (await supabase.from('sales').select('client:clients!sales_client_id_fkey(phone, phone2)').eq('id', c.sale_id).maybeSingle()).data?.client
  const limpio = t => { const d = String(t || '').replace(/\D/g, ''); return d.length === 11 && d.startsWith('51') ? d.slice(2) : d }
  return [...new Set([cli?.phone, cli?.phone2].map(limpio).filter(d => d.length >= 9))]
}
export const celularBonito = t => {
  const d = String(t || '').replace(/\D/g, '')
  const n = d.length === 11 && d.startsWith('51') ? d.slice(2) : d
  return n.length === 9 ? n.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : (d ? '+' + d : '')
}

// Los comprobantes de un lote o de un proyecto. Mientras alguno esté en camino se
// vuelve a mirar cada 3 segundos; si no, no se gasta ni una consulta de más.
// `filtro`: { lotId } o { projectId, desde }. Sin facturador en el proyecto, no consulta.
export function useComprobantes(filtro, activo = true) {
  const [lista, setLista] = useState([])
  const [cargando, setCargando] = useState(false)
  const clave = JSON.stringify(filtro || {})
  const vivo = useRef(true)
  const cargar = useCallback(async () => {
    const f = JSON.parse(clave)
    if (!activo || (!f.lotId && !f.projectId)) { setLista([]); return [] }
    let q = supabase.from('comprobantes').select(COLS_COMPROBANTE).order('creado_at', { ascending: false }).limit(f.limite || 1000)
    if (f.lotId) q = q.eq('lot_id', f.lotId)
    if (f.projectId) q = q.eq('project_id', f.projectId)
    if (f.desde) q = q.gte('fecha_emision', f.desde)
    const { data, error } = await q
    if (error || !vivo.current) return []   // sql/113 sin correr: como si no hubiera ninguno
    // las facturas que Victor/Alex le emiten al proyecto por un gasto (sql/233) no son
    // comprobantes de cobro: no van en Pagos, la ficha del lote ni Boletas y facturas
    const deCobro = (data || []).filter(c => !esDeGasto(c))
    setLista(deCobro)
    return deCobro
  }, [clave, activo])
  useEffect(() => {
    vivo.current = true
    setCargando(true)
    cargar().finally(() => vivo.current && setCargando(false))
    return () => { vivo.current = false }
  }, [cargar])
  const hayEnCamino = lista.some(enCamino)
  useEffect(() => {
    if (!hayEnCamino) return
    const t = setInterval(() => { if (!document.hidden) cargar() }, 3000)
    return () => clearInterval(t)
  }, [hayEnCamino, cargar])
  return { lista, cargando, recargar: cargar, porPago: comprobantePorPago(lista) }
}

// Lo que el servidor reporta de cada RUC cargado: ambiente (pruebas / real),
// cuándo vence el certificado y cuándo se le vio por última vez.
export async function emisorDelServidor(ruc) {
  if (!ruc) return null
  const { data, error } = await supabase.from('fact_emisores').select('*').eq('ruc', ruc).maybeSingle()
  if (error) return null
  return data
}
// más de 4 minutos sin noticias = el facturador del servidor no está corriendo
export const emisorVisto = e => !!e && (Date.now() - new Date(e.visto_at).getTime()) < 4 * 60000

// ---- LA FACTURA DEL GASTO (sql/233, 18 nov 2026) ----
// Los gastos que Urbis hace por un proyecto se sustentan a veces con una factura de
// Victor o de Alex (RUC 10) a nombre del dueño del proyecto. Sale por la misma cola
// que las boletas (comprobantes, origen 'gasto') y el gasto apunta a ella
// (expenses.comprobante_id). Cada línea guarda los gastos que cubre ("gastos"): así
// se reconoce aunque se lea sin la columna origen.
export const esDeGasto = c => c?.origen === 'gasto' || (c?.items || []).some(i => Array.isArray(i?.gastos))
export const COLS_FACTURA_GASTO = COLS_COMPROBANTE + ', origen'
export const gastosDeComprobante = c => [...new Set((c?.items || []).flatMap(i => i?.gastos || []))]

// Quién puede emitirlas (fact_emisores_gasto). null = sql/233 sin correr.
export async function emisoresGasto() {
  const { data, error } = await supabase.from('fact_emisores_gasto').select('*').order('nombre')
  return error ? null : (data || [])
}
export async function guardarEmisorGasto(datos) {
  const { data, error } = await supabase.rpc('guardar_emisor_gasto', { p: datos })
  if (error) throw new Error(/PGRST20[25]|Could not find/i.test(String(error.code) + ' ' + String(error.message)) ? 'Falta correr sql/233 en la base.' : error.message)
  return data
}

// La línea que se propone para un gasto (la misma que arma la base si no se le manda
// ninguna): "SERVICIO DE GESTIÓN DEL PROYECTO <proyecto> - <motivo> (<número>)"
export const numeroDeGasto = g => g?.request_number ? (g.voucher_grupo ? 'GAS-' : 'SOL-') + String(g.request_number).padStart(5, '0')
  : String(g?.id || '').slice(0, 8).toUpperCase()
export const descripcionGasto = (g, proyecto) => ('SERVICIO DE GESTIÓN DEL PROYECTO ' + (proyecto?.name || '') + ' - '
  + (String(g?.description || '').replace(/\s+/g, ' ').trim() || g?.type || '') + ' (' + numeroDeGasto(g) + ')').toUpperCase().slice(0, 240)

// gastos: ids · emisor: RUC · lineas: [{descripcion, monto}] (opcional; tienen que
// sumar exacto los gastos) · fecha: 'AAAA-MM-DD' hoy, ayer o anteayer (opcional)
export async function pedirFacturaGasto({ gastos, emisor, lineas, fecha }) {
  const { data, error } = await supabase.rpc('pedir_factura_gasto', {
    p_gastos: gastos, p_emisor: emisor,
    p_items: lineas?.length ? lineas.map(l => ({ descripcion: l.descripcion, monto: Number(l.monto).toFixed(2) })) : null,
    p_fecha: fecha || null,
  })
  if (error) throw new Error(/PGRST20[25]|Could not find/i.test(String(error.code) + ' ' + String(error.message)) ? 'La factura de gastos todavía no está instalada en la base (falta correr sql/233).' : error.message)
  return data
}

// ---- la boleta o factura que SUBIÓ facturación (daily_income.receipt_url, sql/148) ----
// Mismo camino que la electrónica: sale sola por el WhatsApp del proyecto; si el
// proyecto no lo tiene conectado, se abre el WhatsApp de quien la manda.
export async function reciboWspInfo(pagoId) {
  const { data, error } = await supabase.rpc('recibo_wsp_info', { p_id: pagoId })
  if (error && /PGRST20[25]|schema cache|does not exist|Could not find/i.test(String(error.code) + ' ' + String(error.message))) return { falta: true }
  return error ? null : (data || null)   // null: sin permiso o sin boleta · { falta }: sql/148 sin correr
}
export async function enviarReciboWsp(pagoId, telefono, tipo) {
  const { data, error } = await supabase.rpc('enviar_recibo_wsp', { p_id: pagoId, p_telefono: telefono, p_tipo: tipo })
  if (error) {
    const m = String(error.message || '')
    if (/PGRST20[25]|schema cache|does not exist|Could not find/i.test(m)) throw new Error('El envío todavía no está instalado en la base (falta correr sql/148).')
    throw new Error(m)
  }
  return data
}
