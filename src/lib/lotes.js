// Estados de un lote: el mismo color y el mismo nombre en el mapa, en el
// buscador y en la ficha del lote.
// 28 nov 2026 (sql/251): RESERVADO = reserva verbal hasta una fecha o bloque apartado (sql/255,
// con motivo e institución); nadie más lo separa. APORTE = aporte o parque: no se vende (sql/255).
export const COLORS = {
  disponible: '#4caf72', reservado: '#c9b13a', separado: '#e0913f', vendido: '#4f83c2',
  entregado: '#3fb6a8', invadido: '#c94f4f', expropiado: '#9a6bc9',
  eliminado: '#6d6f74', aporte: '#7d9a6a',
}
export const LBL = {
  disponible: 'Disponible', reservado: 'Reservado', separado: 'Separado', vendido: 'Vendido',
  entregado: 'Entregado', invadido: 'Invadido', expropiado: 'Expropiado',
  eliminado: 'Eliminado', aporte: 'Aporte / parque',
}
// Un lote ELIMINADO ya no existe en el terreno (expropiacion, cambio de trazo o
// marcador de migracion). No se puede borrar de la base porque arrastra ventas y
// pagos reales, pero NO debe contar como lote: no suma en el total del proyecto ni
// aparece en el mapa. Queda accesible con su propio filtro para auditarlo.
export const esLote = l => l.status !== 'eliminado'
// VENTA CONJUNTA: varios lotes vendidos en UNA sola venta, con una sola cuota por todos
// ("VENTA CONJUNTA E-9+E-19+E-20 (…)" en associated_to). La venta y los pagos viven en el
// primero, y antes la boleta y Pagos nombraban solo ese (29 dic 2026).
// Devuelve ['E-9', 'E-19', 'E-20'], o null si el lote se vendió solo.
export const lotesConjuntos = l => {
  const m = String(l?.associated_to || '').match(/^VENTA CONJUNTA\s+([A-Z]+-\d+(?:\+[A-Z]+-\d+)+)/)
  const lista = m ? m[1].split('+') : null
  return lista?.includes(l.mz + '-' + l.lt) ? lista : null
}
// "MZ E LT 9" · "MZ E LT 9, 19 Y 20" · "MZ A LT 2 Y MZ B LT 5"
export const textoLotes = l => {
  if (!l) return ''
  const y = x => x.length <= 1 ? String(x[0] ?? '') : x.slice(0, -1).join(', ') + ' Y ' + x[x.length - 1]
  const porMz = new Map()
  for (const c of lotesConjuntos(l) || [l.mz + '-' + l.lt]) {
    const i = c.lastIndexOf('-'), mz = c.slice(0, i)
    porMz.set(mz, [...(porMz.get(mz) || []), c.slice(i + 1)])
  }
  return y([...porMz].map(([mz, lts]) => 'MZ ' + mz + ' LT ' + y(lts)))
}
export const EN_CARTERA = ['vendido', 'entregado']   // ya son de un cliente y siguen en cobranza

// fecha de hoy en Peru (UTC-5), para decidir que cuota ya vencio
export const hoyPeru = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)

// "2026-09-24" -> "24/09/2026"
export const fechaPe = f => f ? String(f).slice(0, 10).split('-').reverse().join('/') : '—'

// CUOTA VENCIDA: una sola definición para todo el panel (ficha, mapa, Hoy, Clientes,
// Dashboard). Ya pasó su fecha, no está pagada y le falta más de S/ 2 (lo de menos
// son redondeos de una cascada). Se calcula EN VIVO con la fecha: el estado
// 'vencido' guardado en la cuota solo se actualiza cuando alguien la toca, y por
// eso cada pantalla contaba distinto.
export const TOLERANCIA_CUOTA = 2
export const saldoCuota = q => Math.round((Number(q.amount || 0) - Number(q.amount_paid || 0)) * 100) / 100
export const cuotaVencida = (q, hoy = hoyPeru()) =>
  q.status !== 'pagado' && !!q.due_date && q.due_date < hoy && saldoCuota(q) > TOLERANCIA_CUOTA

// LO COBRADO DE UNA VENTA, con una sola fórmula para todas las listas: cuotas
// pagadas + inicial + separación (la separación sale del precio: precio − inicial −
// financiado). Es la misma cuenta de la ficha del lote. Antes la lista de Ventas no
// sumaba la separación y mostraba otro "cobrado" y otro "saldo" que la ficha.
export function cobradoDeVenta(v, cuotas = v.installments || []) {
  const r2 = n => Math.round(Number(n || 0) * 100) / 100
  const pagCuotas = cuotas.reduce((s, i) => s + Number(i.amount_paid || 0), 0)
  const separacion = Math.max(0, r2(Number(v.total_sale_price) - Number(v.initial_amount_paid) - Number(v.financed_amount)))
  const cobrado = r2(pagCuotas + Number(v.initial_amount_paid || 0) + separacion)
  return {
    cobrado,
    saldo: r2(Number(v.total_sale_price) - cobrado),
    cuotasPagadas: cuotas.filter(i => i.status === 'pagado').length,
  }
}

// Inicial y separación REALES de una venta: lo registrado en caja; si no hay, lo que
// dice la venta (30 dic 2026). La usan la ficha, Clientes y el estado de cuenta; el
// agente de cobranza lleva la misma regla en problemasDeCuadre: si se cambia, en los dos.
//   · una separación marcada PERDIDA no cuenta: ese dinero no es parte del precio
//   · si la separación en caja ya cubre la entrada (precio − financiado), el campo
//     "inicial" de la venta no se suma otra vez: es el mismo dinero
export const separacionPerdida = p => p.income_type === 'separacion' && (p.observation || '').toUpperCase().includes('PERDIDA')
export function entradaReal(v, pagos) {
  const r2 = n => Math.round(Number(n || 0) * 100) / 100
  const enCaja = tipo => r2(pagos.filter(p => p.income_type === tipo && !separacionPerdida(p)).reduce((s, p) => s + Number(p.amount), 0))
  const campo = r2(v.initial_amount_paid)
  const entrada = r2(Number(v.total_sale_price || 0) - Number(v.financed_amount || 0))
  const iniCaja = enCaja('inicial'), sepCaja = enCaja('separacion')
  const separacion = sepCaja > 0 ? sepCaja : Math.max(0, r2(entrada - campo))
  const inicial = iniCaja > 0 ? iniCaja : sepCaja > 0 ? Math.min(campo, Math.max(0, r2(entrada - sepCaja))) : campo
  return { inicial, separacion, sepEnCaja: sepCaja > 0 }
}
