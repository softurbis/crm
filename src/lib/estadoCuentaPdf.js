import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { marcaEmpresa } from './marca'

const cents = n => Math.round(Number(n || 0) * 100)
const money = n => 'S/ ' + (n / 100).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fecha = s => s ? s.slice(0, 10).split('-').reverse().join('/') : '-'
export const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export const loteCuenta = v => (v.lot?.associated_to || '').startsWith('VENTA CONJUNTA')
  ? v.lot.associated_to.split(' (')[0] : `Mz. ${v.lot?.mz || '-'} / Lt. ${v.lot?.lt || '-'}`

export function resumenCuenta(v, pagos, corte) {
  const rows = [...(v.installments || [])].sort((a, b) => a.installment_number - b.installment_number).map(i => {
    const saldo = Math.max(0, cents(i.amount) - cents(i.amount_paid))
    return { ...i, saldo, estado: !saldo ? 'Pagada' : i.due_date && i.due_date < corte ? 'Vencida' : cents(i.amount_paid) > 0 ? 'Parcial' : 'Pendiente' }
  })
  const propios = pagos.filter(p => p.sale_id === v.id)
  const iniciales = propios.filter(p => p.income_type === 'inicial')
  const separaciones = propios.filter(p => p.income_type === 'separacion')
  const inicial = iniciales.length ? iniciales.reduce((s, p) => s + cents(p.amount), 0) : cents(v.initial_amount_paid)
  const separacion = separaciones.length ? separaciones.reduce((s, p) => s + cents(p.amount), 0)
    : v.financed_amount == null ? 0 : Math.max(0, cents(v.total_sale_price) - cents(v.initial_amount_paid) - cents(v.financed_amount))
  const pagado = inicial + separacion + rows.reduce((s, i) => s + cents(i.amount_paid), 0)
  const vencidas = rows.filter(i => i.estado === 'Vencida')
  const proxima = rows.filter(i => i.saldo && i.due_date >= corte).sort((a, b) => a.due_date.localeCompare(b.due_date))[0]
  return { rows, propios, inicial, separacion, pagado, saldo: cents(v.total_sale_price) - pagado, vencidas,
    vencido: vencidas.reduce((s, i) => s + i.saldo, 0), proxima }
}

// `logos`: { project_id: { dataUrl, w, h } } ya cargados (ver cargarLogos). Con logo, el
// encabezado va en blanco con el logo a la izquierda y una raya del color de la marca
// (el logo de Century es rojo sobre blanco: en la franja roja no se veía).
export function crearEstadoCuentaPdf({ cliente, ventas, pagos, proyectos = [], logos = {}, corte = hoyLima() }) {
  if (!ventas.length) throw new Error('No hay ventas para exportar.')
  const doc = new jsPDF()
  let y = 0
  const texto = (value, size = 10, bold = false) => {
    if (bold && y > 250) { doc.addPage(); y = 22 }
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size)
    const lines = doc.splitTextToSize(String(value), 178)
    for (const line of lines) {
      if (y > 273) { doc.addPage(); y = 22 }
      doc.text(line, 16, y); y += size * 0.45 + 2
    }
  }
  // cada venta con la marca de SU proyecto (Praderas de Pucallpa = Century); el pie de
  // cada hoja dice de quién es la venta que va en esa hoja
  let marca = marcaEmpresa(null)
  const marcaPorHoja = []
  const tabla = (head, body, options = {}) => {
    autoTable(doc, { startY: y + 2, margin: { left: 16, right: 16, top: 20, bottom: 20 },
      head: [head], body, theme: 'striped', styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
      headStyles: { fillColor: marca.rgbTabla }, alternateRowStyles: { fillColor: marca.rgbFila },
      rowPageBreak: 'avoid', ...options })
    y = doc.lastAutoTable.finalY + 9
  }
  ventas.forEach((v, index) => {
    if (index) doc.addPage()
    const proyecto = proyectos.find(p => p.id === v.lot?.project_id)
    marca = marcaEmpresa(proyecto)
    marcaPorHoja[doc.getNumberOfPages()] = marca
    const logo = logos[v.lot?.project_id]
    if (logo) {
      const h = 21, w = Math.min(h * logo.w / logo.h, 70)
      doc.addImage(logo.dataUrl, 'PNG', 16, 5.5, w, h)
      doc.setTextColor(50); doc.setFont('helvetica', 'bold'); doc.setFontSize(12)
      doc.text('ESTADO DE CUENTA Y CRONOGRAMA', 194, 13, { align: 'right' })
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(90)
      const empresa = [(proyecto?.fact_razon_social || marca.mayus).trim(), proyecto?.fact_ruc ? 'RUC ' + proyecto.fact_ruc : ''].filter(Boolean)
      empresa.forEach((t, i) => doc.text(t, 194, 19 + i * 4.5, { align: 'right' }))
      doc.setFillColor(...marca.rgb); doc.rect(0, 29, 210, 1.8, 'F')
    } else {
      doc.setFillColor(...marca.rgb); doc.rect(0, 0, 210, 30, 'F')
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(marca.mayus.length > 34 ? 14 : 18); doc.text(marca.mayus, 16, 15)
      doc.setFontSize(9); doc.text('ESTADO DE CUENTA Y CRONOGRAMA', 16, 23)
    }
    doc.setTextColor(35); y = 41
    texto(cliente.full_name || 'Cliente', 14, true)
    texto(`${cliente.doc_type || 'Documento'}: ${cliente.doc_number || '-'}    |    Fecha de corte: ${fecha(corte)}`)
    texto(`${proyecto?.name || 'Proyecto'} - ${loteCuenta(v)}`, 11, true)
    const estadoVenta = { en_proceso: 'En proceso', pagado: 'Pagada', expropiado: 'Expropiada', anulado: 'Anulada' }[v.status] || v.status || '-'
    texto(`Estado de la venta: ${estadoVenta}    |    Fecha de venta: ${fecha(v.sale_date)}`, 9)
    const r = resumenCuenta(v, pagos, corte)
    tabla(['Precio de venta', 'Separación', 'Inicial', 'Total pagado', r.saldo < 0 ? 'Saldo a favor' : 'Saldo pendiente'],
      [[money(cents(v.total_sale_price)), money(r.separacion), money(r.inicial), money(r.pagado), money(Math.abs(r.saldo))]])
    const activa = ['en_proceso', 'pagado'].includes(v.status)
    if (activa) {
      texto(`Deuda vencida: ${money(r.vencido)} (${r.vencidas.length} cuotas)`, 11, true)
      texto(r.proxima ? `Próximo vencimiento: ${fecha(r.proxima.due_date)} - Cuota ${r.proxima.installment_number} - Saldo ${money(r.proxima.saldo)}` : 'Sin próximos vencimientos pendientes.')
    } else texto('Venta no vigente: cronograma histórico; los saldos no constituyen una liquidación de cobro.', 10, true)
    texto(`Cuotas: ${r.rows.filter(i => !i.saldo).length} pagadas / ${r.rows.filter(i => i.saldo).length} con saldo / ${r.rows.length} en total`, 9)
    texto('Cronograma de cuotas', 12, true)
    if (r.rows.length) tabla(['N°', 'Vencimiento', 'Importe', 'Abonado', 'Saldo', 'Estado'], r.rows.map(i =>
      [i.installment_number, fecha(i.due_date), money(cents(i.amount)), money(cents(i.amount_paid)), money(i.saldo), i.estado]))
    else texto('Esta venta no tiene cuotas registradas.')
    texto('Historial de pagos registrados', 12, true)
    if (r.propios.length) tabla(['Fecha', 'Concepto', 'N° de operación', 'Monto'], [...r.propios].sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(p =>
      [fecha(p.date), `${p.income_type || 'Pago'}${p.installment?.installment_number ? ' / cuota ' + p.installment.installment_number : ''}`, p.operation_number || '-', money(cents(p.amount))]))
    else texto('No hay movimientos de caja registrados para esta venta.')
    texto('Los abonos del cronograma reflejan su aplicación a las cuotas. Un depósito puede aparecer distribuido en varios movimientos. El total pagado incluye separación e inicial registradas o informadas en la venta.', 8)
    texto('Documento informativo emitido con los registros disponibles a la fecha de corte. No sustituye un comprobante de pago.', 8)
  })
  const count = doc.getNumberOfPages()
  let deHoja = marcaEmpresa(null)
  for (let i = 1; i <= count; i++) {
    deHoja = marcaPorHoja[i] || deHoja   // una venta larga sigue en la hoja siguiente con su misma marca
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100)
    doc.text(`${deHoja.mayus} | Corte: ${fecha(corte)}`, 16, 287)
    doc.text(`${i} / ${count}`, 194, 287, { align: 'right' })
  }
  return doc
}

// El logo de cada empresa que no es Urbis (hoy: Century, Praderas de Pucallpa), como
// PNG para el PDF. Se pide sin la copia del navegador (esa copia no trae el permiso
// CORS, ver logoPng en contratoArchivos). Si no carga, el PDF sale con la franja de color.
async function logoPng(url) {
  let src = null
  try {
    const r = await fetch(url, { mode: 'cors', cache: 'no-store' })
    if (!r.ok) throw new Error(String(r.status))
    src = URL.createObjectURL(await r.blob())
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src })
    const h = 240, w = Math.min(Math.round((img.naturalWidth / img.naturalHeight || 1) * h), h * 4)
    const cv = document.createElement('canvas')
    cv.width = w; cv.height = h
    const ctx = cv.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    return { dataUrl: cv.toDataURL('image/png'), w, h }
  } catch { return null } finally { if (src) URL.revokeObjectURL(src) }
}
export async function cargarLogos(ventas, proyectos) {
  const logos = {}
  const ids = [...new Set(ventas.map(v => v.lot?.project_id).filter(Boolean))]
  await Promise.all(ids.map(async id => {
    const p = proyectos.find(x => x.id === id)
    const url = p?.fact_logo_url || p?.logo_url
    if (!url || marcaEmpresa(p).empresa === 'URBIS') return
    const logo = await logoPng(url)
    if (logo) logos[id] = logo
  }))
  return logos
}

export async function descargarEstadoCuenta(datos) {
  const logos = await cargarLogos(datos.ventas, datos.proyectos || [])
  const doc = crearEstadoCuentaPdf({ ...datos, logos })
  const nombre = (datos.cliente.full_name || 'cliente').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').slice(0, 70)
  doc.save(`Estado-de-cuenta-${nombre}-${hoyLima()}.pdf`)
}
