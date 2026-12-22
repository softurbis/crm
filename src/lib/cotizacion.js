import { soles, textoCuotasVenta } from './plano'

// EL TEXTO DE LA COTIZACIÓN que se manda por WhatsApp (Panel del vendedor y su inicio).
export const nombreLote = l => l.mz + '-' + l.lt
export const frenteA = t => String(t || '').replace(/^(LA|EL)\s+/i, '')
// La oficina de la cotización es SIEMPRE la de Leguía (pedido del dueño, 5 nov 2026), la
// misma que da el agente de ventas (agente/ventas_ia.js): no la office_address del proyecto,
// que puede tener una dirección vieja.
const OFICINA = 'Jr. Augusto B. Leguía 482 - Callería (referencia: por el colegio bautista)'
const OFICINA_MAPA = 'https://maps.app.goo.gl/3nyCne6oFdQ3sGE86'

export function textoWhatsApp(proy, l, q, cfg) {
  const med = l.medidas || {}
  const lineas = [
    '*' + proy.name + '*',
    'Lote ' + nombreLote(l) + ' (Mz ' + l.mz + ' Lt ' + l.lt + ')',
    'Área: ' + Number(l.area_m2).toFixed(2) + ' m²' + (med.frente && med.fondo ? ' (' + med.frente.replace(' ml', '') + ' × ' + (med.derecha || med.fondo).replace(' ml', '') + ' m)' : '') + (l.frente ? ' · frente a ' + frenteA(l.frente) : ''),
    '',
    'Precio: ' + soles(q.precio),
    'Inicial: ' + soles(q.inicial),
    q.n ? q.n + ' meses sin intereses: ' + textoCuotasVenta(q) : '',
    q.n ? '(más o menos ' + soles(q.semanal) + ' por semana o ' + soles(q.diaria) + ' por día)' : '',
    q.contado ? 'Al contado: ' + soles(q.contado) + ' (' + q.dto + '% de descuento pagando todo de una vez)' : '',
    Number(cfg.separacion) > 0 ? 'Separa tu lote con ' + soles(cfg.separacion) + '.' : '',
    'Oficina: ' + OFICINA,
    'Cómo llegar: ' + OFICINA_MAPA,
  ]
  return lineas.filter((x, i) => x !== '' || i === 3).join('\n')
}
