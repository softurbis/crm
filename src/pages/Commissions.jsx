import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { subirRuta } from '../lib/archivos'
import { useMsg } from '../lib/saveFx'
import { confirmar, avisar, pedirDatos } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'
import { useProject, ProjectPicker } from '../context/ProjectContext'
import LoteLink from '../components/LoteLink'
import { fechaPe } from '../lib/lotes'

const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })
const hoy = () => new Date().toISOString().slice(0, 10)

async function subirRH(id, file) {
  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase()
  const path = `rh/${id}-${Date.now()}.${ext}`
  try { return await subirRuta(path, file) }
  catch (e) { throw new Error('Error al subir RH: ' + e.message) }
}

export default function Commissions() {
  const { role, puedeCorregir, esJefe } = useAuth()   // puedeCorregir = superusuario u operador
  const { pidOp } = useProject()
  const canEdit = esJefe   // administrador, superusuario y operador
  const canPay = esJefe || role === 'secretary'
  const [rows, setRows] = useState([])
  const [gastosCom, setGastosCom] = useState([])   // C6: gastos PAGO DE COMISIÓN del proyecto (sql/251)
  const [ventasSin, setVentasSin] = useState([])
  const [advisors, setAdvisors] = useState([])
  const [msg, setMsg] = useMsg(null)
  const [busy, setBusy] = useState(false)

  const [q, setQ] = useState('')
  const [fEst, setFEst] = useState('todos')
  const [fAdv, setFAdv] = useState('todos')

  const [advOpen, setAdvOpen] = useState(false)
  const [nCode, setNCode] = useState('')
  const [nName, setNName] = useState('')
  const [advEdit, setAdvEdit] = useState(null)

  const [pay, setPay] = useState(null)
  const [payExtra, setPayExtra] = useState([])
  const [rhNum, setRhNum] = useState('')
  const [rhFile, setRhFile] = useState(null)
  const [payDate, setPayDate] = useState(hoy())

  const [amtEdit, setAmtEdit] = useState(null)
  const [addSale, setAddSale] = useState(null)
  const [addMonto, setAddMonto] = useState('')
  const [addUrbis, setAddUrbis] = useState('')

  async function load() {
    const [c, a] = await Promise.all([
      pidOp
        ? supabase.from('commissions')
            .select('*, advisor:advisors(id, code, full_name), sale:sales!inner(id, sale_date, total_sale_price, client:clients!sales_client_id_fkey(full_name), lot:lots!inner(mz, lt, project_id))')
            .eq('sale.lot.project_id', pidOp)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      supabase.from('advisors').select('*').order('code'),
    ])
    setRows(c.data || [])
    // C6 (28 nov 2026, sql/251): los gastos PAGO DE COMISIÓN del proyecto, para ligar cada comisión con el suyo
    if (pidOp) supabase.from('expenses').select('id, request_number, amount, recipient, issue_date, created_at, approved_at, status').eq('project_id', pidOp).ilike('type', 'PAGO DE COMISI%').order('created_at', { ascending: false }).limit(400)
      .then(({ data }) => setGastosCom(data || []), () => {})
    setAdvisors(a.data || [])
    if (pidOp) {
      const ids = (c.data || []).map(x => x.sale_id)
      const { data: v } = await supabase.from('sales')
        .select('id, sale_date, total_sale_price, advisor_id, advisor:advisors(code), client:clients!sales_client_id_fkey(full_name), lot:lots!inner(mz, lt, project_id)')
        .eq('lot.project_id', pidOp).in('status', ['en_proceso', 'pagado'])
        .order('sale_date', { ascending: false })
      setVentasSin((v || []).filter(s => !ids.includes(s.id)))
    }
  }
  useEffect(() => { load() }, [pidOp])

  const filtradas = useMemo(() => {
    const t = q.trim().toLowerCase()
    return rows.filter(r => {
      if (fEst !== 'todos' && r.status !== fEst) return false
      if (fAdv !== 'todos' && r.advisor?.id !== fAdv) return false
      if (!t) return true
      const lote = r.sale?.lot ? `${r.sale.lot.mz}-${r.sale.lot.lt}`.toLowerCase() : ''
      return lote.includes(t) ||
        (r.sale?.client?.full_name || '').toLowerCase().includes(t) ||
        (r.advisor?.code || '').toLowerCase().includes(t) ||
        (r.rh_number || '').toLowerCase().includes(t)
    })
  }, [rows, q, fEst, fAdv])

  const totPend = filtradas.filter(r => r.status === 'pendiente').reduce((s, r) => s + Number(r.amount), 0)
  const totPag = filtradas.filter(r => r.status === 'pagado').reduce((s, r) => s + Number(r.amount), 0)
  const totUrbis = filtradas.reduce((s, r) => s + Number(r.urbis_amount || 0), 0)

  const porAsesor = useMemo(() => {
    const m = {}
    for (const r of rows) {
      const k = r.advisor?.code || 'SIN ASESOR'
      m[k] = m[k] || { n: 0, total: 0, pend: 0, pag: 0, urbis: 0 }
      m[k].n++
      m[k].total += Number(r.amount)
      m[k].urbis += Number(r.urbis_amount || 0)
      if (r.status === 'pagado') m[k].pag += Number(r.amount)
      else m[k].pend += Number(r.amount)
    }
    return Object.entries(m).sort((x, y) => y[1].total - x[1].total)
  }, [rows])

  async function crearAsesor(e) {
    e.preventDefault()
    if (!nCode.trim()) return
    const { error } = await supabase.from('advisors').insert({ code: nCode.trim().toUpperCase(), full_name: (nName.trim() || nCode.trim()).toUpperCase(), active: true })
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'ASESOR CREADO' })
    setNCode(''); setNName(''); load()
  }

  async function guardarAsesor() {
    const { error } = await supabase.from('advisors').update({ code: advEdit.code.trim().toUpperCase(), full_name: (advEdit.full_name || '').trim().toUpperCase() }).eq('id', advEdit.id)
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'ASESOR ACTUALIZADO' })
    setAdvEdit(null); load()
  }

  async function toggleAsesor(a) {
    await supabase.from('advisors').update({ active: !a.active }).eq('id', a.id)
    load()
  }

  async function borrarAsesor(a) {
    if (!await confirmar(`Eliminar al asesor ${a.code}? Solo se puede si no tiene ventas ni leads asociados.`, { peligro: true, aceptar: 'Sí, eliminar' })) return
    const { error } = await supabase.from('advisors').delete().eq('id', a.id)
    setMsg(error
      ? { ok: false, t: 'NO SE PUDO ELIMINAR (tiene registros asociados). Puedes DESACTIVARLO.' }
      : { ok: true, t: 'ASESOR ELIMINADO' })
    load()
  }

  async function marcarPagada(e) {
    e.preventDefault()
    if (!rhNum.trim()) { setMsg({ ok: false, t: 'INGRESA EL NUMERO DE RH (RECIBO POR HONORARIOS).' }); return }
    setBusy(true)
    try {
      let url = pay.rh_url || null
      if (rhFile) url = await subirRH(pay.id, rhFile)
      const ids = [pay.id, ...payExtra]
      const { error } = await supabase.from('commissions').update({
        status: 'pagado', rh_number: rhNum.trim().toUpperCase(), rh_url: url, paid_date: payDate,
      }).in('id', ids)
      if (error) throw error
      setMsg({ ok: true, t: ids.length > 1 ? ids.length + ' COMISIONES PAGADAS CON EL MISMO RH' : 'COMISION MARCADA COMO PAGADA' })
      setPay(null); setPayExtra([]); setRhNum(''); setRhFile(null); load()
    } catch (err) { setMsg({ ok: false, t: 'ERROR: ' + (err.message || err) }) }
    setBusy(false)
  }

  // C6: la comisión queda ligada al gasto que la paga → la venta muestra "comisión solicitada" y "hoja firmada"
  async function ligarGasto(r) {
    const usados = new Set(rows.filter(x => x.gasto_id && x.id !== r.id).map(x => x.gasto_id))
    const libres = gastosCom.filter(g => !usados.has(g.id))
    if (!libres.length) { await avisar('No hay gastos PAGO DE COMISIÓN de este proyecto sin ligar. Primero regístralo en Gastos.'); return }
    const sol = g => (g.request_number ? 'SOL-' + g.request_number : 'GASTO') + ' · S/ ' + Number(g.amount || 0).toFixed(2) + ' · ' + (g.recipient || '') + ' · ' + String(g.issue_date || g.created_at || '').slice(0, 10)
    const d = await pedirDatos({ titulo: '🔗 LIGAR EL GASTO DE ESTA COMISIÓN', aceptar: 'Ligar',
      mensaje: (r.advisor?.code || '') + ' · ' + (r.sale?.lot ? r.sale.lot.mz + '-' + r.sale.lot.lt : '') + ' · comisión S/ ' + Number(r.amount || 0).toFixed(2),
      campos: [{ clave: 'g', etiqueta: 'Gasto PAGO DE COMISIÓN', tipo: 'opcion', valor: r.gasto_id || '', opciones: [{ valor: '', etiqueta: '— Sin ligar —' }, ...libres.map(g => ({ valor: g.id, etiqueta: sol(g) }))], ayudaMouse: 'Elige el gasto PAGO DE COMISIÓN con el que se paga esta comisión. Solo salen los que aún no están ligados; elige Sin ligar para soltarla.' }] })
    if (!d) return
    const { error } = await supabase.from('commissions').update({ gasto_id: d.g || null }).eq('id', r.id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    setMsg({ ok: true, t: d.g ? 'GASTO LIGADO A LA COMISIÓN' : 'GASTO DESLIGADO' }); load()
  }

  async function volverPendiente(r) {
    if (!await confirmar('Volver esta comision a PENDIENTE? Se conserva el RH registrado.')) return
    await supabase.from('commissions').update({ status: 'pendiente', paid_date: null }).eq('id', r.id)
    load()
  }

  async function guardarMonto() {
    let { error } = await supabase.from('commissions').update({ amount: Number(amtEdit.amount || 0), urbis_amount: Number(amtEdit.urbis || 0) }).eq('id', amtEdit.id)
    if (error && /urbis_amount/i.test(error.message)) ({ error } = await supabase.from('commissions').update({ amount: Number(amtEdit.amount || 0) }).eq('id', amtEdit.id))
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'MONTOS ACTUALIZADOS' })
    setAmtEdit(null); load()
  }

  async function agregarComision(e) {
    e.preventDefault()
    const fila = {
      sale_id: addSale.id, advisor_id: addSale.advisor_id || null,
      amount: Number(addMonto || 0), urbis_amount: Number(addUrbis || 0), status: 'pendiente',
    }
    let { error } = await supabase.from('commissions').insert(fila)
    if (error && /urbis_amount/i.test(error.message)) {
      const { urbis_amount, ...f2 } = fila
      ;({ error } = await supabase.from('commissions').insert(f2))
    }
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'COMISION REGISTRADA' })
    setAddSale(null); setAddMonto(''); setAddUrbis(''); load()
  }

  return (
    <>
      <div className="toolbar">
        <h1 className="u-m0 u-f1">Comisiones</h1>
        <ProjectPicker />
        {canEdit && (
          <button className="btn-ghost" onClick={() => setAdvOpen(!advOpen)}>
            {advOpen ? 'Cerrar asesores' : 'Vendedores / asesores'}
          </button>
        )}
      </div>

      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}

      {advOpen && canEdit && (
        <div className="glass form-card u-mxw-n">
          <p><b>VENDEDORES / ASESORES</b> <span className="muted small">(no necesitan usuario del sistema, solo el nombre)</span></p>
          <form onSubmit={crearAsesor} className="form-grid">
            <label>Codigo corto <input data-ayuda="Código corto del asesor, como lo reconoce el equipo (ej. JUAN). Es obligatorio, se guarda en mayúsculas y es lo que sale en la tabla de comisiones y en el filtro." value={nCode} onChange={e => setNCode(e.target.value)} placeholder="EJ: JUAN" required /></label>
            <label>Nombre completo <input data-ayuda="Nombre completo del asesor (ej. JUAN PEREZ RIOS). Si lo dejas vacío se usa el código. Se guarda en mayúsculas." value={nName} onChange={e => setNName(e.target.value)} placeholder="EJ: JUAN PEREZ RIOS" /></label>
            <div style={{ alignSelf: 'end' }}><button className="btn-primary">+ Agregar asesor</button></div>
          </form>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Codigo</th><th>Nombre</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                {advisors.map(a => (
                  <tr key={a.id} style={a.active ? {} : { opacity: .45 }}>
                    {advEdit?.id === a.id ? (<>
                      <td><input data-ayuda="Corrige el código corto del asesor. Se guarda en mayúsculas al pulsar Guardar y cambia en todas sus comisiones." value={advEdit.code} onChange={e => setAdvEdit({ ...advEdit, code: e.target.value })} style={{ width: '7em' }} /></td>
                      <td><input data-ayuda="Corrige el nombre completo del asesor. Se guarda en mayúsculas al pulsar Guardar." value={advEdit.full_name || ''} onChange={e => setAdvEdit({ ...advEdit, full_name: e.target.value })} /></td>
                      <td colSpan="2">
                        <button className="btn-primary" onClick={guardarAsesor}>Guardar</button>{' '}
                        <button className="btn-ghost" onClick={() => setAdvEdit(null)}>Cancelar</button>
                      </td>
                    </>) : (<>
                      <td><b>{a.code}</b></td>
                      <td>{a.full_name}</td>
                      <td>{a.active ? <span className="ok">ACTIVO</span> : <span className="muted">INACTIVO</span>}</td>
                      <td className="u-nw">
                        <button className="link-btn" onClick={() => setAdvEdit({ ...a })}>editar</button>{' | '}
                        <button className="link-btn" onClick={() => toggleAsesor(a)}>{a.active ? 'desactivar' : 'activar'}</button>{' | '}
                        <button className="link-btn bad" onClick={() => borrarAsesor(a)}>eliminar</button>
                      </td>
                    </>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="chips">
        <span className="chip on">ASESOR PENDIENTE: {soles(totPend)}</span>
        <span className="chip">ASESOR PAGADO: {soles(totPag)}</span>
        <span className="chip">COMISION URBIS: {soles(totUrbis)}</span>
      </div>

      <div className="toolbar">
        <input data-ayuda="Busca por lote (ej. A-12), nombre del cliente, código del asesor o número de RH. Filtra la tabla y los totales de arriba." className="search" placeholder="Buscar por lote, cliente, asesor o RH..." value={q} onChange={e => setQ(e.target.value)} />
        <select data-ayuda="Muestra todas las comisiones, solo las pendientes de pago o solo las pagadas. También cambia los totales de arriba." value={fEst} onChange={e => setFEst(e.target.value)}>
          <option value="todos">ESTADO: TODOS</option>
          <option value="pendiente">PENDIENTES</option>
          <option value="pagado">PAGADAS</option>
        </select>
        <select data-ayuda="Muestra solo las comisiones de ese asesor (por su código). También cambia los totales de arriba." value={fAdv} onChange={e => setFAdv(e.target.value)}>
          <option value="todos">ASESOR: TODOS</option>
          {advisors.map(a => <option key={a.id} value={a.id}>{a.code}</option>)}
        </select>
      </div>

      <div className="glass table-wrap tarjetas-cel">
        <table>
          <thead><tr><th>Asesor</th><th>Lote</th><th>Cliente</th><th>Fecha venta</th><th>Venta</th><th>Com. asesor</th><th>Com. Urbis</th><th>Estado</th><th>RH</th><th></th></tr></thead>
          <tbody>
            {filtradas.map(r => (
              <tr key={r.id}>
                <td><b>{r.advisor?.code || '-'}</b></td>
                <td><LoteLink lot={r.sale?.lot} /></td>
                <td>{r.sale?.client?.full_name || '-'}</td>
                <td>{fechaPe(r.sale?.sale_date)}</td>
                <td>{soles(r.sale?.total_sale_price)}</td>
                <td>
                  {amtEdit?.id === r.id ? (
                    <span className="u-nw">
                      <input data-ayuda="Comisión del asesor por esta venta, en soles (ej. 500.00). Se guarda al pulsar ok, junto con la comisión Urbis." type="number" step="0.01" value={amtEdit.amount} onChange={e => setAmtEdit({ ...amtEdit, amount: e.target.value })} style={{ width: '6.5em' }} />{' '}
                      <button className="link-btn ok" onClick={guardarMonto}>ok</button>{' '}
                      <button className="link-btn" onClick={() => setAmtEdit(null)}>x</button>
                    </span>
                  ) : (<>
                    <b>{soles(r.amount)}</b>
                    {canEdit && r.status !== 'pagado' && <>{' '}<button className="link-btn muted" onClick={() => setAmtEdit({ id: r.id, amount: r.amount, urbis: r.urbis_amount || 0 })}>editar</button></>}
                  </>)}
                </td>
                <td>
                  {amtEdit?.id === r.id
                    ? <input type="number" step="0.01" value={amtEdit.urbis} onChange={e => setAmtEdit({ ...amtEdit, urbis: e.target.value })} style={{ width: '6.5em' }} data-ayuda="Comisión que le toca a Urbis por esta venta, en soles. Se guarda al pulsar ok, junto con la del asesor." />
                    : soles(r.urbis_amount || 0)}
                </td>
                <td>{r.status === 'pagado' ? <span className="st-chip st-ok">PAGADA</span> : <span className="st-chip st-per">PENDIENTE</span>}</td>
                <td>
                  {r.rh_number ? <>
                    {r.rh_number}{' '}
                    {r.rh_url
                      ? <a href={r.rh_url} target="_blank" rel="noreferrer">VER</a>
                      : canPay && <label data-ayuda="Sube la foto o el PDF del recibo por honorarios (RH) de esta comisión ya pagada. Queda guardado y en su lugar aparece VER para abrirlo." className="upload-btn warn">subir archivo
                          <input type="file" accept="image/*,.pdf" hidden onChange={async e => {
                            const f = e.target.files[0]; if (!f) return
                            try {
                              const url = await subirRH(r.id, f)
                              await supabase.from('commissions').update({ rh_url: url }).eq('id', r.id)
                              setMsg({ ok: true, t: 'ARCHIVO DEL RH SUBIDO' }); load()
                            } catch (err) { setMsg({ ok: false, t: 'ERROR: ' + err.message }) }
                          }} />
                        </label>}
                    <br /><span className="muted small">{r.paid_date || ''}</span>
                  </> : r.status === 'pagado' && canPay
                    ? <button className="link-btn warn" onClick={() => { setPay(r); setPayExtra([]); setRhNum(''); setPayDate(r.paid_date || hoy()) }}>&#9888; registrar RH</button>
                    : '-'}
                </td>
                <td className="u-nw">
                  {canPay && <button className="link-btn" title="El gasto PAGO DE COMISIÓN que paga esta comisión" onClick={() => ligarGasto(r)}>{r.gasto_id ? '🔗 ' + ((gastosCom.find(g => g.id === r.gasto_id)?.request_number && 'SOL-' + gastosCom.find(g => g.id === r.gasto_id).request_number) || 'gasto ligado') : '🔗 ligar gasto'}</button>}{' '}
                  {canPay && r.status !== 'pagado' &&
                    <button className="btn-ghost" onClick={() => { setPay(r); setPayExtra([]); setRhNum(r.rh_number || ''); setPayDate(hoy()) }}>Marcar pagada</button>}
                  {puedeCorregir && r.status === 'pagado' &&
                    <button className="link-btn muted" onClick={() => volverPendiente(r)}>volver a pendiente</button>}
                </td>
              </tr>
            ))}
            {filtradas.length === 0 && <tr><td colSpan="10" className="muted">Sin comisiones registradas en este proyecto.</td></tr>}
          </tbody>
        </table>
      </div>

      {canEdit && ventasSin.length > 0 && (
        <div className="glass form-card u-mxw-n">
          <p><b>&#9888; VENTAS SIN COMISION REGISTRADA ({ventasSin.length})</b> <span className="muted small">Ventas antiguas: registra su comision aqui.</span></p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Lote</th><th>Cliente</th><th>Fecha</th><th>Asesor</th><th>Venta</th><th></th></tr></thead>
              <tbody>
                {ventasSin.slice(0, 50).map(s => (
                  <tr key={s.id}>
                    <td><LoteLink lot={s.lot} /></td>
                    <td>{s.client?.full_name}</td>
                    <td>{fechaPe(s.sale_date)}</td>
                    <td>{s.advisor?.code || <span className="muted">sin asesor</span>}</td>
                    <td>{soles(s.total_sale_price)}</td>
                    <td><button className="btn-ghost" onClick={() => { setAddSale(s); setAddMonto(''); setAddUrbis('') }}>+ Registrar comision</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <h2 className="sub">Resumen por asesor</h2>
      <div className="glass table-wrap tarjetas-cel">
        <table>
          <thead><tr><th>Asesor</th><th>Ventas</th><th>Com. asesor</th><th>Pendiente</th><th>Pagado</th><th>Com. Urbis</th></tr></thead>
          <tbody>
            {porAsesor.map(([k, v]) => (
              <tr key={k}><td><b>{k}</b></td><td>{v.n}</td><td>{soles(v.total)}</td><td className={v.pend > 0 ? 'warn' : ''}>{soles(v.pend)}</td><td className="ok">{soles(v.pag)}</td><td>{soles(v.urbis)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      {pay && (
        <div className="modal-bg" onClick={() => setPay(null)}>
          <form className="glass modal" onClick={e => e.stopPropagation()} onSubmit={marcarPagada}>
            <div className="modal-head">
              <h2>Pagar comision - {pay.advisor?.code}</h2>
              <button type="button" className="btn-ghost" onClick={() => setPay(null)}>&#10005;</button>
            </div>
            <p className="muted">Lote {pay.sale?.lot?.mz}-{pay.sale?.lot?.lt} | {pay.sale?.client?.full_name} | Comision: <b className="accent">{soles(pay.amount)}</b></p>
            {(() => {
              const otras = rows.filter(x => x.id !== pay.id && x.status !== 'pagado' && x.advisor?.id && x.advisor?.id === pay.advisor?.id)
              if (!otras.length) return null
              const totalSel = Number(pay.amount) + otras.filter(o => payExtra.includes(o.id)).reduce((s, o) => s + Number(o.amount), 0)
              return (
                <div className="hint u-mb-8">
                  <p><b>&#128206; ESTE MISMO RH CUBRE TAMBIEN:</b> <span className="muted small">(marca las otras comisiones pendientes de {pay.advisor?.code} que entran en este recibo)</span></p>
                  {otras.map(o => (
                    <label key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 400, margin: '2px 0' }}>
                      <input data-ayuda="Márcala si este mismo RH también paga esta comisión. Al confirmar, todas las marcadas quedan pagadas con el mismo número de RH, la misma fecha y el mismo archivo." type="checkbox" checked={payExtra.includes(o.id)}
                        onChange={e => setPayExtra(ids => e.target.checked ? [...ids, o.id] : ids.filter(x => x !== o.id))} />
                      Lote {o.sale?.lot?.mz}-{o.sale?.lot?.lt} — {o.sale?.client?.full_name || '-'} — <b>{soles(o.amount)}</b>
                    </label>
                  ))}
                  {payExtra.length > 0 && <p className="u-mt-4">TOTAL DEL RH ({payExtra.length + 1} comisiones): <b className="accent">{soles(totalSel)}</b></p>}
                </div>
              )
            })()}
            <div className="form-grid">
              <label>N de RH (recibo por honorarios) <input data-ayuda="Número del recibo por honorarios que emitió el asesor (ej. E001-123). Es obligatorio, se guarda en mayúsculas y luego sirve para buscar la comisión." value={rhNum} onChange={e => setRhNum(e.target.value)} placeholder="E001-123" required /></label>
              <label>Fecha de pago <input data-ayuda="Día en que se le pagó la comisión al asesor. Queda como fecha de pago debajo del número de RH." type="date" value={payDate} onChange={e => setPayDate(e.target.value)} required /></label>
              <label className="span2">Archivo del RH (foto o PDF, recomendado)
                <input data-ayuda="Foto o PDF del recibo por honorarios (recomendado). Se sube al confirmar el pago y luego se abre con VER en la columna RH." type="file" accept="image/*,.pdf" onChange={e => setRhFile(e.target.files[0] || null)} />
              </label>
            </div>
            <button className="btn-primary" disabled={busy}>{busy ? 'Guardando...' : payExtra.length > 0 ? 'Confirmar pago de ' + (payExtra.length + 1) + ' comisiones con este RH' : 'Confirmar pago de comision'}</button>
          </form>
        </div>
      )}

      {addSale && (
        <div className="modal-bg" onClick={() => setAddSale(null)}>
          <form className="glass modal" onClick={e => e.stopPropagation()} onSubmit={agregarComision}>
            <div className="modal-head">
              <h2>Comision - Lote {addSale.lot?.mz}-{addSale.lot?.lt}</h2>
              <button type="button" className="btn-ghost" onClick={() => setAddSale(null)}>&#10005;</button>
            </div>
            <p className="muted">{addSale.client?.full_name} | Venta: {soles(addSale.total_sale_price)} | Asesor: {addSale.advisor?.code || 'SIN ASESOR'}</p>
            <div className="form-grid">
              <label>Comision del asesor S/ <input data-ayuda="Comisión que le corresponde al asesor por esta venta, en soles (ej. 500). Queda registrada como pendiente de pago." type="number" step="0.01" min="0" value={addMonto} onChange={e => setAddMonto(e.target.value)} required autoFocus /></label>
              <label>Comision Urbis S/ <input data-ayuda="Comisión que le toca a Urbis por esta venta, en soles. Opcional: vacío cuenta como 0." type="number" step="0.01" min="0" value={addUrbis} onChange={e => setAddUrbis(e.target.value)} placeholder="0.00" /></label>
            </div>
            <button className="btn-primary">Registrar comision pendiente</button>
          </form>
        </div>
      )}
    </>
  )
}
