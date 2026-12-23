import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { upload } from '../lib/archivos'
import { useMsg, savedFx } from '../lib/saveFx'
import { useAuth } from '../context/AuthContext'
import { hoyPe } from '../lib/cobros'
import { fechaPe } from '../lib/lotes'
import VisorDoc from '../components/VisorDoc'
import BuscarLote from '../components/BuscarLote'
import EstadoCuentaLote from '../components/EstadoCuentaLote'
import { useLecturasBoleta, ChipLectura } from '../components/LecturaBoleta'
import { descargarExcelPagos } from '../lib/excelPagos'

// COMPROBANTES POR SUBIR (sql/133-134, 9 oct 2026): la pantalla del rol FACTURACIÓN,
// la secretaria de la otra empresa que hace las boletas y facturas en su propio
// sistema. Ve SOLO los pagos de los proyectos que el superusuario le asignó, con
// su voucher, y lo único que hace es subir el comprobante de cada pago (uno por
// pago). No lee tablas directo: todo pasa por facturacion_pagos / facturacion_subir.
const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const finDeMes = m => { const [y, mm] = m.split('-').map(Number); return m + '-' + String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0') }
const TIPO = { cuota: 'CUOTA', inicial: 'INICIAL', separacion: 'SEPARACIÓN', mora: 'MORA', otro: 'OTRO' }
// los lotes de sus proyectos para el buscador (sql/146): ella no lee las tablas
const cargarLotes = async () => { const { data, error } = await supabase.rpc('facturacion_lotes'); return error ? [] : (data || []) }

// las partes de un mismo depósito (una cascada lo reparte en varias cuotas): un pago
export function agruparDepositos(filas) {
  const m = new Map()
  for (const f of filas || []) {
    const op = String(f.operation_number || '').trim().toUpperCase()
    const k = !op || op === 'SIN-REF' ? 'fila:' + f.id : [f.project_id, f.date, op, f.financial_account_id || ''].join('|')
    if (!m.has(k)) m.set(k, { key: k, items: [] })
    m.get(k).items.push(f)
  }
  return [...m.values()].map(g => {
    const r = g.items[0]
    const cuotas = g.items.filter(x => x.tipo === 'cuota' && x.cuota).map(x => x.cuota).sort((a, b) => a - b)
    // repartido en varias cuotas: se nombra por la que recibió más (igual que en Pagos, 12 oct)
    const piezas = g.items.filter(x => x.tipo === 'cuota' && x.cuota).sort((a, b) => a.cuota - b.cuota)
    const mayor = piezas.reduce((a, b) => (a && Number(a.amount) + 0.004 >= Number(b.amount) ? a : b), null)
    const tipos = [...new Set(g.items.map(x => x.tipo))]
    const comprobante = g.items.find(x => x.receipt_url) || null
    const electronico = g.items.find(x => x.ce_estado && !['rechazado', 'anulado', 'error'].includes(x.ce_estado)) || null
    const noAplica = g.items.every(x => x.receipt_na)
    return {
      ...g, r,
      total: Math.round(g.items.reduce((s, x) => s + Number(x.amount || 0), 0) * 100) / 100,
      concepto: cuotas.length === g.items.length
        ? 'CUOTA N ' + (cuotas.length > 1 ? mayor.cuota + ' (+ ' + piezas.filter(x => x !== mayor).map(x => 'cuota ' + x.cuota + ' S/ ' + Number(x.amount).toFixed(2)).join(', ') + ')' : cuotas[0])
        : tipos.map(t => TIPO[t] || t.toUpperCase()).join(' + '),
      // un comprobante basta para todo el depósito (12 oct): pendiente solo si no tiene ninguno
      pendiente: !comprobante && !electronico && !noAplica,
      comprobante, electronico, noAplica,
      esMio: g.items.some(x => x.es_mio),
    }
  })
}

export default function Facturacion() {
  const { profile } = useAuth()
  const [msg, setMsg] = useMsg(null)
  const [vista, setVista] = useState('pendientes')
  const [mes, setMes] = useState(() => hoyPe().slice(0, 7))
  const [proy, setProy] = useState('todos')
  const [filas, setFilas] = useState(null)
  const [verDoc, setVerDoc] = useState(null)
  const [subiendo, setSubiendo] = useState(null)
  const [loteVer, setLoteVer] = useState(null)   // estado de cuenta de un lote (sql/146), solo leer
  const [exp, setExp] = useState(null)           // EXCEL (16 nov): { desde, hasta } mientras el panel está abierto
  const [bajando, setBajando] = useState(false)

  async function cargar() {
    setFilas(null)
    const args = vista === 'pendientes' ? { p_solo_pendientes: true } : { p_desde: mes + '-01', p_hasta: finDeMes(mes) }
    const { data, error } = await supabase.rpc('facturacion_pagos', args)
    if (error) { setMsg({ ok: false, t: /facturacion_pagos/.test(error.message) ? 'Falta correr sql/134 en el servidor.' : error.message }); setFilas([]); return }
    setFilas(data || [])
  }
  useEffect(() => { cargar() }, [vista, mes])

  const grupos = useMemo(() => agruparDepositos(filas), [filas])
  const proyectos = useMemo(() => [...new Set(grupos.map(g => g.r.proyecto))].sort(), [grupos])
  const vistaGrupos = grupos.filter(g => proy === 'todos' || g.r.proyecto === proy)
  // al subirla, la IA la lee y la compara con el pago (sql/151)
  const lecturas = useLecturasBoleta(useMemo(() => grupos.map(g => g.comprobante?.receipt_url), [grupos]))
  const pendPorProy = useMemo(() => {
    const m = {}
    for (const g of grupos) if (g.pendiente) m[g.r.proyecto] = (m[g.r.proyecto] || 0) + 1
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [grupos])

  async function subir(g, file) {
    // el N° ya no se pregunta: lo lee la IA y queda como nota del comprobante (sql/151)
    const nota = ''
    setSubiendo(g.key)
    try {
      const url = await upload('comprobantes/' + g.items[0].id, file)
      const { error } = await supabase.rpc('facturacion_subir', { p_ids: g.items.map(x => x.id), p_url: url, p_nota: nota.trim().toUpperCase() || null })
      if (error) throw error
      setMsg({ ok: true, t: 'COMPROBANTE SUBIDO, LA IA LO ESTÁ LEYENDO: ' + g.r.proyecto + ' · ' + (g.r.mz ? 'MZ ' + g.r.mz + ' LT ' + g.r.lt + ' · ' : '') + soles(g.total) })
      savedFx(); cargar()
    } catch (e) { setMsg({ ok: false, t: e.message || String(e) }) }
    setSubiendo(null)
  }

  const meses = useMemo(() => {
    const out = [], d = new Date(Date.UTC(Number(hoyPe().slice(0, 4)), Number(hoyPe().slice(5, 7)) - 1, 1))
    for (let i = 0; i < 18; i++) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1) }
    return out
  }, [])
  const totalPend = pendPorProy.reduce((s, [, n]) => s + n, 0)

  // EXCEL DE PAGOS (16 nov): un rango de fechas libre, el proyecto que tenga elegido
  const hoy = hoyPe()
  const atajos = useMemo(() => {
    const y = hoy.slice(0, 4), m = hoy.slice(0, 7)
    const d = new Date(Date.UTC(Number(y), Number(hoy.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7)
    return [['Este mes', m + '-01', hoy], ['Mes pasado', d + '-01', finDeMes(d)], ['Este año', y + '-01-01', hoy], ['Todo', '', '']]
  }, [hoy])
  const abrirExcel = () => setExp(exp ? null : vista === 'mes' ? { desde: mes + '-01', hasta: finDeMes(mes) < hoy ? finDeMes(mes) : hoy } : { desde: hoy.slice(0, 7) + '-01', hasta: hoy })
  async function excel() {
    if (exp.desde && exp.hasta && exp.desde > exp.hasta) { setMsg({ ok: false, t: 'La fecha DESDE es posterior a HASTA.' }); return }
    setBajando(true)
    try {
      const { data, error } = await supabase.rpc('facturacion_pagos', { p_desde: exp.desde || null, p_hasta: exp.hasta || null })
      if (error) throw error
      const gs = agruparDepositos(data || []).filter(g => proy === 'todos' || g.r.proyecto === proy)
      if (!gs.length) { setMsg({ ok: false, t: 'No hay pagos en ese rango' + (proy !== 'todos' ? ' en ' + proy : '') + '.' }); return }
      const r = await descargarExcelPagos(gs, { ...exp, usuario: profile?.full_name || '', proyecto: proy !== 'todos' ? proy : '' })
      setMsg({ ok: true, t: 'EXCEL DESCARGADO: ' + r.pagos + ' pago' + (r.pagos === 1 ? '' : 's') + ' · ' + r.pendientes + ' sin boleta o factura' })
    } catch (e) { setMsg({ ok: false, t: 'No se pudo armar el Excel: ' + (e.message || e) }) } finally { setBajando(false) }
  }

  return (
    <>
      <div className="toolbar">
        <h1 className="u-m0 u-f1">Comprobantes por subir</h1>
        <button className={exp ? 'btn-ghost' : 'btn-primary'} onClick={abrirExcel} title="Bajar los pagos de un rango de fechas en Excel">{exp ? '✕ Cerrar Excel' : '📥 Excel'}</button>
      </div>
      <p className="muted small" style={{ margin: '-.4rem 0 .8rem' }}>
        Los pagos de tus proyectos. A cada pago súbele su boleta o factura (una por pago). {profile?.full_name ? 'Usuario: ' + profile.full_name + '.' : ''}
      </p>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}

      {exp && (
        <div className="glass form-card u-mxw-n">
          <p className="u-m-008"><b>📥 PAGOS EN EXCEL</b>
            <span className="muted small u-tt-n"> — cada pago con su fecha, cliente, lote, concepto y monto, el resumen por proyecto y mes, y los que faltan de boleta o factura (los documentos se ven solo aquí en el sistema)</span></p>
          <div className="chips">
            {atajos.map(([t, d, h]) => <button key={t} className={`chip ${exp.desde === d && exp.hasta === h ? 'on' : ''}`} onClick={() => setExp({ desde: d, hasta: h })}>{t}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label>Desde<input type="date" data-ayuda="Primer día de los pagos que entran al Excel (por fecha del pago). Vacío: desde el primer pago." value={exp.desde} max={exp.hasta || hoy} onChange={e => setExp(x => ({ ...x, desde: e.target.value }))} /></label>
            <label>Hasta<input type="date" data-ayuda="Último día de los pagos que entran al Excel. Vacío: hasta hoy." value={exp.hasta} min={exp.desde || undefined} max={hoy} onChange={e => setExp(x => ({ ...x, hasta: e.target.value }))} /></label>
            {proyectos.length > 1 && (
              <label>Proyecto<select value={proy} onChange={e => setProy(e.target.value)} data-ayuda="Elige de qué proyecto salen los pagos del Excel, o todos los tuyos juntos. También filtra la lista de abajo.">
                <option value="todos">Todos los proyectos</option>
                {proyectos.map(p => <option key={p} value={p}>{p}</option>)}
              </select></label>
            )}
            <button className="btn-primary" disabled={bajando} onClick={excel}>{bajando ? 'Armando…' : '📥 Descargar Excel'}</button>
          </div>
          <p className="muted small u-m-800 u-tt-n">
            {exp.desde || exp.hasta ? 'Del ' + (exp.desde ? fechaPe(exp.desde) : 'inicio') + ' al ' + (exp.hasta ? fechaPe(exp.hasta) : 'hoy') : 'Todos los pagos, desde el primero'}
            {' · '}{proy === 'todos' ? 'todos tus proyectos' : proy}.
          </p>
        </div>
      )}

      {/* ESTADO DE CUENTA DE UN LOTE (13 oct): el cliente con su documento y dirección, la
          venta, el cronograma y los pagos, para emitir la boleta con los datos correctos */}
      <div className="glass" style={{ padding: '10px 14px', margin: '0 0 12px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', borderLeft: '4px solid var(--accent)' }}>
        <span style={{ flex: '1 1 240px', textTransform: 'none' }}>📄 <b>Estado de cuenta de un lote</b>: el cliente, la venta, el cronograma y los pagos.</span>
        <div style={{ flex: '1 1 320px', maxWidth: 460 }}>
          <BuscarLote cargar={cargarLotes} onElegir={l => setLoteVer(l.id)} placeholder="Lote (A1, G-7), nombre o DNI…" />
        </div>
      </div>

      <div className="chips">
        <button className={`chip ${vista === 'pendientes' ? 'on' : ''}`} onClick={() => setVista('pendientes')}>⏳ Pendientes{vista === 'pendientes' && filas ? ' (' + totalPend + ')' : ''}</button>
        <button className={`chip ${vista === 'mes' ? 'on' : ''}`} onClick={() => setVista('mes')}>📅 Todos los pagos del mes</button>
        {vista === 'mes' && (
          <select value={mes} onChange={e => setMes(e.target.value)} data-ayuda="Mes del que se listan todos los pagos, tengan o no su boleta o factura.">
            {meses.map(m => <option key={m} value={m}>{m.slice(5, 7)}/{m.slice(0, 4)}</option>)}
          </select>
        )}
        {proyectos.length > 1 && (
          <select value={proy} onChange={e => setProy(e.target.value)} data-ayuda="Muestra solo los pagos de un proyecto, o de todos tus proyectos juntos.">
            <option value="todos">Todos los proyectos</option>
            {proyectos.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
      </div>

      {vista === 'pendientes' && filas && (totalPend
        ? <p className="hint">⏳ Tienes <b>{totalPend}</b> pago(s) sin boleta o factura: {pendPorProy.map(([p, n]) => p + ' ' + n).join(' · ')}.</p>
        : <p className="ok">✅ No tienes pagos pendientes de comprobante.</p>)}

      {filas === null && <p className="muted">Cargando…</p>}
      {filas && !vistaGrupos.length && vista === 'mes' && <p className="muted">No hay pagos en ese mes.</p>}
      {!!vistaGrupos.length && (
        <div className="glass table-wrap tarjetas-cel">
          <table>
            <thead><tr><th>Fecha</th><th>Proyecto · lote</th><th>Cliente</th><th>Concepto</th><th className="u-ta-r">Monto</th><th>Operación</th><th>Voucher</th><th>Boleta / factura</th></tr></thead>
            <tbody>
              {vistaGrupos.map(g => (
                <tr key={g.key}>
                  <td className="u-nw">{fechaPe(g.r.date)}</td>
                  <td className="small" style={{ whiteSpace: 'normal', minWidth: 130 }}>{g.r.proyecto}<div>{g.r.mz
                    ? (g.r.lot_id ? <button className="link-btn" title="Ver el estado de cuenta de este lote" onClick={() => setLoteVer(g.r.lot_id)}><b>MZ {g.r.mz} LT {g.r.lt}</b></button> : <b>MZ {g.r.mz} LT {g.r.lt}</b>)
                    : <b>—</b>}</div></td>
                  <td className="small" style={{ textTransform: 'none', whiteSpace: 'normal', minWidth: 160 }}>{g.r.cliente || '—'}
                    {g.r.doc_number && <div className="muted">{g.r.doc_type || 'DOC'} {g.r.doc_number}</div>}</td>
                  <td className="small" style={{ whiteSpace: 'normal', minWidth: 110 }}>{g.concepto}{g.r.venta_estado === 'expropiado' && <div className="warn">venta expropiada</div>}</td>
                  <td className="u-ta-r u-nw"><b>{soles(g.total)}</b></td>
                  <td className="small u-tt-n">{g.r.operation_number}<div className="muted">{g.r.banco || ''}</div></td>
                  <td>{g.r.voucher_url
                    ? <button className="link-btn" onClick={() => setVerDoc({ url: g.items.find(x => x.voucher_url).voucher_url, titulo: 'Voucher · ' + fechaPe(g.r.date) + ' · ' + soles(g.total) })}>VER</button>
                    : <span className="muted small">sin voucher</span>}</td>
                  <td>
                    {g.comprobante ? (<>
                      <button className="link-btn" onClick={() => setVerDoc({ url: g.comprobante.receipt_url, titulo: 'Comprobante · ' + (g.comprobante.receipt_note || fechaPe(g.r.date)) })}>VER</button>
                      {g.comprobante.receipt_note && <span className="muted small"> {g.comprobante.receipt_note}</span>}
                      {' '}<ChipLectura l={lecturas.porUrl[g.comprobante.receipt_url]} puedeRevisar onCambio={lecturas.recargar} />
                      {g.esMio && <label className="link-btn small u-ml-6" data-ayuda="Reemplaza la boleta o factura que subiste por otra imagen o PDF. La IA la vuelve a leer.">cambiar
                        <input type="file" accept="image/*,.pdf" hidden onChange={e => e.target.files[0] && subir(g, e.target.files[0])} /></label>}
                    </>) : g.electronico ? (
                      g.electronico.ce_pdf
                        ? <button className="link-btn" onClick={() => setVerDoc({ url: g.electronico.ce_pdf, titulo: g.electronico.ce_serie + '-' + (g.electronico.ce_numero || '') })}>{g.electronico.ce_serie}-{g.electronico.ce_numero || '…'}</button>
                        : <span className="muted small">{g.electronico.ce_serie} en proceso</span>
                    ) : g.noAplica ? <span className="muted small">no aplica</span>
                      : <label className={'upload-btn ' + (subiendo === g.key ? '' : 'warn')} data-ayuda="Sube la foto o PDF de la boleta o factura de este pago (una por pago). La IA la lee y su número queda como nota del comprobante.">{subiendo === g.key ? 'Subiendo…' : '⬆ Subir'}
                          <input type="file" accept="image/*,.pdf" hidden disabled={!!subiendo} onChange={e => e.target.files[0] && subir(g, e.target.files[0])} /></label>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {loteVer && <EstadoCuentaLote lotId={loteVer} onCerrar={() => setLoteVer(null)} />}

      {verDoc && (
        <div className="modal-bg" onClick={() => setVerDoc(null)}>
          <div className="glass modal docs-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-head"><h2>{verDoc.titulo}</h2><button className="btn-ghost" onClick={() => setVerDoc(null)}>&#10005;</button></div>
            <p className="muted small"><a href={verDoc.url} target="_blank" rel="noreferrer">abrir aparte</a></p>
            <VisorDoc url={verDoc.url} titulo={verDoc.titulo} />
          </div>
        </div>
      )}
    </>
  )
}
