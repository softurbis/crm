// LA MARCA DE CADA PROYECTO (16 dic 2026, pedido del dueño): todo lo que sale hacia
// el cliente (estado de cuenta, impresiones, mensajes de WhatsApp, constancias) lleva
// la empresa de ESE proyecto. Las Praderas de Pucallpa es CENTURY PROYECTOS
// INMOBILIARIOS; los demás, URBIS GROUP. Nunca "Urbis Group" en algo de Century.
//
// La empresa sale de projects.empresa (sql/200); si no viene, de quien factura.
// Sin React: lo usan también los PDF (estadoCuentaPdf.js).

export const empresaDe = p => p?.empresa || (/century/i.test(p?.fact_razon_social || '') ? 'CENTURY' : 'URBIS')

const MARCAS = {
  URBIS: { nombre: 'Urbis Group', mayus: 'URBIS GROUP', rgb: [24, 57, 53], rgbTabla: [24, 57, 53], rgbFila: [243, 247, 246] },
  // Century: rojo #D71920 y gris (su logo)
  CENTURY: { nombre: 'Century Proyectos Inmobiliarios', mayus: 'CENTURY PROYECTOS INMOBILIARIOS', rgb: [215, 25, 32], rgbTabla: [77, 77, 77], rgbFila: [246, 244, 244] },
}

const hexARgb = h => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim())
  return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null
}

// { empresa, nombre, mayus, rgb, rgbTabla, rgbFila } del proyecto
export function marcaEmpresa(p) {
  const empresa = empresaDe(p)
  const fija = MARCAS[empresa]
  if (fija) return { empresa, ...fija }
  // otra empresa que se agregue luego: su razón social o el nombre de la empresa
  const nombre = String(p?.fact_razon_social || '').replace(/\s+S\.?A\.?C\.?$/i, '').trim() || empresa
  const rgb = hexARgb(p?.fact_color) || MARCAS.URBIS.rgb
  return { empresa, nombre, mayus: nombre.toUpperCase(), rgb, rgbTabla: rgb, rgbFila: MARCAS.URBIS.rgbFila }
}

// para algo que junta varios proyectos (el estado de cuenta de un cliente con lotes en
// dos empresas): las marcas distintas, en orden, unidas con " · "
export function marcaDeVarios(proyectos) {
  const vistas = new Map()
  for (const p of proyectos.filter(Boolean)) { const m = marcaEmpresa(p); if (!vistas.has(m.empresa)) vistas.set(m.empresa, m) }
  const lista = [...vistas.values()]
  if (!lista.length) return marcaEmpresa(null)
  if (lista.length === 1) return lista[0]
  return { ...lista[0], empresa: 'VARIAS', nombre: lista.map(m => m.nombre).join(' · '), mayus: lista.map(m => m.mayus).join(' · ') }
}
