import { useMemo } from 'react'
import { motivosDe, tiposDe, deTipos, filtrarGastos, rangoDe, hayFiltro, filtroInicial } from '../lib/buscarGastos'
import { soles } from '../lib/plano'

// EL PANEL DE BÚSQUEDA DE GASTOS (13 oct 2026): el mismo en Gastos y en la pantalla de
// facturación. `base` = los gastos sobre los que se busca (para contar tipos y motivos);
// `f` / `setF` = { q, tipos, motivo, desde, hasta } (lib/buscarGastos).
const ATAJOS_FECHA = [['anio', 'Este año'], ['anio_ant', 'Año pasado'], ['', 'Todos los años'], ['mes', 'Este mes'], ['mes_ant', 'Mes pasado']]

export default function BuscadorGastos({ base, f, setF }) {
  // el monto de cada tipo sigue a la búsqueda y las fechas (con “Este mes”: lo del mes por tipo)
  const tipos = useMemo(() => tiposDe(filtrarGastos(base, { ...f, tipos: [] }), f.tipos), [base, f])
  const motivos = useMemo(() => motivosDe(deTipos(base, f.tipos)), [base, f.tipos])
  const atajo = ATAJOS_FECHA.find(([k]) => { const r = rangoDe(k); return r.desde === f.desde && r.hasta === f.hasta })?.[0]
  const poner = cambios => setF(x => ({ ...x, ...cambios }))
  const marcar = k => setF(x => ({ ...x, motivo: '', tipos: x.tipos.includes(k) ? x.tipos.filter(t => t !== k) : [...x.tipos, k] }))
  return (
    <div className="glass bg-panel">
      <div className="bg-fila">
        <input className="search bg-q" value={f.q} onChange={e => poner({ q: e.target.value })}
          data-ayuda="Busca por motivo, tipo, quién recibe o entrega, DNI, N° de solicitud (SOL), lote (G4 o MZ G LT 4), monto exacto o notas. Con varias palabras, el gasto debe tener todas."
          placeholder="Buscar: motivo, quién recibe, SOL, lote (G4), monto… (varias palabras)" />
        {hayFiltro(f) && <button type="button" className="fx-clear" onClick={() => setF(filtroInicial())} title="Quitar la búsqueda y los filtros (vuelve a este año)">✕ Limpiar</button>}
      </div>
      {(tipos.length > 1 || f.tipos.length > 0) && (
        <div className="bg-chips" data-ayuda="Filtra por tipo de gasto. Puedes marcar varios a la vez; otro clic lo quita. El monto de cada botón respeta la búsqueda y las fechas.">
          <span className="muted small bg-lbl">Tipo</span>
          <button type="button" className={'chip' + (f.tipos.length ? '' : ' on')} aria-pressed={!f.tipos.length} onClick={() => poner({ tipos: [] })}>Todos</button>
          {tipos.map(t => (
            <button type="button" key={t.k} className={'chip' + (f.tipos.includes(t.k) ? ' on' : '')} aria-pressed={f.tipos.includes(t.k)}
              onClick={() => marcar(t.k)}>{t.t} <span className="bg-n">{t.n}</span> · {soles(t.total)}</button>
          ))}
        </div>
      )}
      {motivos.length > 1 && (
        <div className="bg-chips">
          <span className="muted small bg-lbl">Motivo</span>
          {motivos.map(m => (
            <button type="button" key={m.k} className={'chip' + (f.motivo === m.k ? ' on' : '')}
              onClick={() => poner({ motivo: f.motivo === m.k ? '' : m.k })}>{m.t} <span className="bg-n">{m.n}</span></button>
          ))}
        </div>
      )}
      <div className="bg-chips">
        <span className="muted small bg-lbl">Fecha</span>
        {ATAJOS_FECHA.map(([k, t]) => (
          <button type="button" key={k || 'todo'} className={'chip' + (atajo === k ? ' on' : '')} onClick={() => poner(rangoDe(k))}>{t}</button>
        ))}
        <label className="bg-fecha">desde <input type="date" value={f.desde} onChange={e => poner({ desde: e.target.value })} data-ayuda="Muestra solo los gastos con fecha desde este día (inclusive). Vacío: sin límite de inicio." /></label>
        <label className="bg-fecha">hasta <input type="date" value={f.hasta} onChange={e => poner({ hasta: e.target.value })} data-ayuda="Muestra solo los gastos con fecha hasta este día (inclusive). Vacío: sin límite de fin." /></label>
      </div>
    </div>
  )
}
