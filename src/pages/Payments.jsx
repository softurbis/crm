import { Fragment, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useMsg } from '../lib/saveFx'
import { confirmar } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'
import { useProject, ProjectPicker } from '../context/ProjectContext'
import Paginador, { usePaginacion } from '../components/Paginador'
import { useLecturasBoleta, ChipLectura } from '../components/LecturaBoleta'
import DetallePago, { EstadoChip, DialogoEnviarRecibo } from '../components/DetallePago'
import BuscarLote from '../components/BuscarLote'
import LoteLink from '../components/LoteLink'
import { fechaPe, lotesConjuntos } from '../lib/lotes'
import { useComprobantes, comprobanteDeGrupo, estaVivo } from '../lib/comprobantes'
import PagosTabs from '../components/PagosTabs'
import DocsDeposito from '../components/DocsDeposito'
import { ComprobanteChip, EmitirComprobante, ComprobanteDetalle } from '../components/Comprobante'
import {
  soles, estadoDe, conceptoPago, agruparPagos, claveDeposito, depositosEnVariosLotes, COLS_PAGO as COLS, COLS_PAGO_NA as COLS_NA,
  subirDocPago, subirOtroDocPago, marcarNoAplica as marcarNA, quitarNoAplica as quitarNA, recalcularCascada,
} from '../lib/pagos'


// el mes de hoy en Perú, 'aaaa-mm'
const hoyMes = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 7)

export default function Payments() {
  const { profile, role, puedeCorregir } = useAuth()   // puedeCorregir = superusuario u operador
  const { pidOp, projects } = useProject()
  // boletas y facturas electrónicas del proyecto (sql/113)
  const proyFact = projects.find(p => p.id === pidOp)
  const comps = useComprobantes({ projectId: pidOp }, !!proyFact && 'fact_activo' in proyFact)
  const [emitirDe, setEmitirDe] = useState(null)
  const [verComp, setVerComp] = useState(null)
  const [enviarDe, setEnviarDe] = useState(null)   // depósito cuya boleta se manda al cliente
  // Desde la fase 2 (24 sep 2026) se cobra en la ficha del lote (CobroModal):
  // esta pantalla queda como historial y reporte de todos los pagos del
  // proyecto, con sus documentos y las correcciones.
  const [accounts, setAccounts] = useState([])
  const [pagos, setPagos] = useState([])
  const [msg, setMsg] = useMsg(null)

  const [fq, setFq] = useState('')
  const [ftipo, setFtipo] = useState('todos')
  const [fdoc, setFdoc] = useState('todos') // todos | sin_voucher | sin_comprobante
  const [fest, setFest] = useState('todos')
  const [view, setView] = useState(null)
  const [gruposAbiertos, setGruposAbiertos] = useState(new Set())
  const [repartoEdit, setRepartoEdit] = useState(null)
  const [repartoBusy, setRepartoBusy] = useState(false)
  const [naOk, setNaOk] = useState(true)   // false = sql/49 sin correr: sin "no aplica"
  const readOnly = ['manager', 'socio'].includes(role)

  // EXCEL DEL MES (24 nov 2026): superusuario y operador; cuotas que vencen en el mes
  // y pagos que entraron, con el link al voucher (lib/excelCuotasMes)
  const [exc, setExc] = useState(null)
  const [bajandoExc, setBajandoExc] = useState(false)
  async function excelMes() {
    const proys = exc.todos ? projects : projects.filter(p => p.id === pidOp)
    if (!proys.length) return
    setBajandoExc(true)
    try {
      const { descargarExcelCuotasMes } = await import('../lib/excelCuotasMes')
      const r = await descargarExcelCuotasMes({ mes: exc.mes, proyectos: proys, usuario: profile?.full_name || '' })
      setMsg({ ok: true, t: 'EXCEL DESCARGADO · ENTRÓ EN EL MES ' + soles(r.entro) + ' (' + r.pagos + ' pagos) · COBRADO DE LAS ' + r.cuotas + ' CUOTAS DEL MES ' + soles(r.cobrado) })
    } catch (e) { setMsg({ ok: false, t: 'No se pudo armar el Excel: ' + (e.message || e) }) } finally { setBajandoExc(false) }
  }

  // Trae TODOS los pagos del proyecto por paginas. Supabase corta en 1000 filas
  // por request, asi que sin esto en proyectos grandes (Pucallpa ~2200) el
  // historial salia incompleto: los mas antiguos (iniciales, lotes entregados)
  // se perdian y los filtros parecian rotos.
  // Pinta en cuanto llega la PRIMERA pagina y sigue trayendo el resto por
  // detras. Antes esperaba las 2.288 filas de Pucallpa (12 s con el servidor
  // solo, 62 s con cuatro secretarias a la vez) antes de mostrar nada — eso era
  // "la pantalla se queda sin cargar". `alPintar` recibe lo acumulado tras cada
  // pagina; el que llama decide que hacer con ello.
  async function traerPagos(alPintar) {
    const paso = 1000
    let desde = 0, todo = []
    // pagos_proyecto no trae `associated_to`: sin esto la venta conjunta (E-9+E-19+E-20
    // en una sola cuota) salía en la lista y en la boleta solo con su primer lote
    const conjuntas = supabase.from('lots').select('mz, lt, associated_to').eq('project_id', pidOp)
      .like('associated_to', 'VENTA CONJUNTA%')
      .then(({ data }) => new Map((data || []).map(l => [l.mz + '-' + l.lt, l.associated_to])))
    // 1) camino rapido: una sola consulta en Postgres con los joins ya hechos
    //    (sql/71). Si la funcion no existe todavia, cae al camino de siempre.
    let rapido = true
    for (let guard = 0; guard < 60 && rapido; guard++) {
      const { data, error } = await supabase.rpc('pagos_proyecto', { pid: pidOp, lim: paso, offs: desde })
      if (error) { rapido = false; break }
      const filas = Array.isArray(data) ? data : []
      const porLote = await conjuntas
      todo = todo.concat(filas.map(p => {
        const conj = p.lot && porLote.get(p.lot.mz + '-' + p.lot.lt)
        return conj ? { ...p, lot: { ...p.lot, associated_to: conj } } : p
      }))
      if (alPintar) alPintar(todo)
      if (filas.length < paso) return todo
      desde += paso
    }
    // 2) camino de siempre (PostgREST con las 5 tablas enlazadas)
    desde = 0; todo = []
    let cols = COLS + COLS_NA
    for (let guard = 0; guard < 60; guard++) {
      const { data, error } = await supabase.from('daily_income').select(cols)
        .eq('project_id', pidOp).order('date', { ascending: false }).order('created_at', { ascending: false })
        .range(desde, desde + paso - 1)
      // sql/49 todavia sin correr: se reintenta sin las columnas de "no aplica"
      // para que el historial siga funcionando (los botones se ocultan solos).
      if (error && cols !== COLS) { cols = COLS; setNaOk(false); continue }
      if (error || !data?.length) break
      todo = todo.concat(data)
      if (alPintar) alPintar(todo)
      if (data.length < paso) break
      desde += paso
    }
    return todo
  }

  async function loadBase() {
    // las cuentas van en paralelo con los pagos; los pagos se pintan pagina a
    // pagina (la primera aparece en ~1 s aunque el resto siga bajando)
    const [a] = await Promise.all([
      supabase.from('financial_accounts').select('id, name').eq('active', true).eq('project_id', pidOp),
      traerPagos(parcial => setPagos(parcial)),
    ])
    setAccounts(a.data || [])
  }
  useEffect(() => { if (pidOp) loadBase() }, [pidOp])

  // `filas`: todas las partes del depósito (el documento vale para todas)
  async function subirDoc(filas, file, campo) {
    try {
      const t = await subirDocPago(filas, file, campo, naOk)
      if (!t) return   // cancelo la nota: no se sube nada
      setMsg({ ok: true, t })
      loadBase()
    } catch (err) { setMsg({ ok: false, t: err.message }) }
  }
  async function subirOtro(g, file, campo) {
    try {
      const t = await subirOtroDocPago(g, file, campo, naOk)
      if (!t) return
      setMsg({ ok: true, t })
      loadBase()
    } catch (err) { setMsg({ ok: false, t: err.message }) }
  }

  // `filas` son todas las aplicaciones del mismo deposito: se marcan juntas (lib/pagos)
  async function marcarNoAplica(filas, campo) {
    const r = await marcarNA(filas, campo, { email: profile?.email, pidOp })
    if (!r) return
    setMsg(r)
    if (r.ok) loadBase()
  }

  async function quitarNoAplica(filas, campo) {
    const r = await quitarNA(filas, campo, { email: profile?.email, pidOp })
    if (!r) return
    setMsg(r)
    if (r.ok) loadBase()
  }

  function editarReparto(g) {
    setRepartoEdit({ key: g.key, valores: Object.fromEntries(g.items.map(p => [p.id, String(p.amount)])) })
    setGruposAbiertos(prev => new Set(prev).add(g.key))
  }

  async function guardarReparto(g) {
    if (!puedeCorregir || repartoEdit?.key !== g.key) return
    const cambios = g.items.map(p => ({ ...p, nuevo: Math.round(Number(repartoEdit.valores[p.id]) * 100) / 100 }))
    if (cambios.some(p => !Number.isFinite(p.nuevo) || p.nuevo < 0)) {
      setMsg({ ok: false, t: 'CADA APLICACIÓN DEBE TENER UN MONTO VÁLIDO MAYOR O IGUAL A CERO.' }); return
    }
    const totalNuevo = Math.round(cambios.reduce((s, p) => s + p.nuevo, 0) * 100) / 100
    if (Math.abs(totalNuevo - Number(g.total)) > 0.009) {
      setMsg({ ok: false, t: `EL REPARTO SUMA ${soles(totalNuevo)} Y DEBE SEGUIR SUMANDO ${soles(g.total)}, QUE ES EL MONTO DEL VOUCHER.` }); return
    }
    const deltas = new Map()
    for (const p of cambios) deltas.set(p.installment_id, (deltas.get(p.installment_id) || 0) + p.nuevo - Number(p.amount))
    const cuotaIds = [...deltas.keys()].filter(Boolean)
    setRepartoBusy(true); setMsg(null)
    try {
      const { data: cuotas, error: e0 } = await supabase.from('installments')
        .select('id, amount, amount_paid, status, paid_date').in('id', cuotaIds)
      if (e0) throw e0
      for (const q of (cuotas || [])) {
        const nuevoPagado = Math.round((Number(q.amount_paid) + (deltas.get(q.id) || 0)) * 100) / 100
        if (nuevoPagado < -0.009 || nuevoPagado > Number(q.amount) + 0.009) throw new Error('EL REPARTO EXCEDE O DEJA NEGATIVA UNA CUOTA.')
      }
      for (const p of cambios) {
        const { error } = await supabase.from('daily_income').update({ amount: p.nuevo }).eq('id', p.id)
        if (error) throw error
      }
      for (const q of (cuotas || [])) {
        const nuevoPagado = Math.max(0, Math.round((Number(q.amount_paid) + (deltas.get(q.id) || 0)) * 100) / 100)
        const pagada = nuevoPagado >= Number(q.amount) - 0.009
        const { error } = await supabase.from('installments').update({
          amount_paid: nuevoPagado,
          status: pagada ? 'pagado' : (q.status === 'vencido' ? 'vencido' : 'pendiente'),
          paid_date: pagada ? (q.paid_date || g.referencia.date) : null,
        }).eq('id', q.id)
        if (error) throw error
      }
      await supabase.from('activity_log').insert({
        action: 'UPDATE', entity_type: 'daily_income', user_email: profile?.email || null,
        details: { cambio: 'reparto_voucher', operacion: g.referencia.operation_number, lote: g.lotes, monto_voucher: g.total,
          antes: cambios.map(p => ({ cuota: p.installment?.installment_number, monto: p.amount })),
          despues: cambios.map(p => ({ cuota: p.installment?.installment_number, monto: p.nuevo })), project_id: pidOp },
      })
      setMsg({ ok: true, t: 'REPARTO ACTUALIZADO. EL MONTO TOTAL DEL VOUCHER SE CONSERVÓ.' })
      setRepartoEdit(null)
      await loadBase()
    } catch (err) {
      setMsg({ ok: false, t: 'NO SE PUDO ACTUALIZAR EL REPARTO: ' + (err.message || err) })
    } finally { setRepartoBusy(false) }
  }

  // Rehace la cascada desde un voucher: conserva cada monto/voucher, pero vuelve
  // a repartirlo de la cuota más antigua pendiente hacia adelante. Sirve cuando
  // se corrigió un reparto antiguo y los pagos posteriores quedaron desfasados.
  async function recalcularCascadaDesde(g) {
    if (!puedeCorregir || !g.referencia.sale_id) return
    if (!await confirmar(`¿Recalcular la cascada desde la operación ${g.referencia.operation_number}?\n\nSe conservarán los vouchers y sus montos; se corregirá únicamente a qué cuotas se aplican este pago y los posteriores.`)) return
    setRepartoBusy(true); setMsg(null)
    try {
      await recalcularCascada({ saleId: g.referencia.sale_id, desdeId: g.referencia.id })
      await supabase.from('activity_log').insert({
        action: 'UPDATE', entity_type: 'daily_income', user_email: profile?.email || null,
        details: { cambio: 'recalculo_cascada', desde_operacion: g.referencia.operation_number, lote: g.lotes, project_id: pidOp },
      })
      setRepartoEdit(null)
      setMsg({ ok: true, t: 'CASCADA RECALCULADA DESDE ESTE VOUCHER.' })
      await loadBase()
    } catch (err) {
      setMsg({ ok: false, t: 'NO SE PUDO RECALCULAR LA CASCADA: ' + (err.message || err) })
    } finally { setRepartoBusy(false) }
  }

  const pagosFiltrados = useMemo(() => {
    // busqueda avanzada: cada palabra puede ir en cualquier orden y contra
    // cualquier dato (lote, cliente, N operacion, concepto). "nilsson g7" o
    // "g7 cuota" encuentran igual.
    const terms = fq.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return pagos.filter(p => {
      if (ftipo !== 'todos' && p.income_type !== ftipo) return false
      // los marcados "no aplica" ya no son faltantes: no salen en estos filtros
      if (fdoc === 'sin_voucher' && (p.voucher_url || p.voucher_na)) return false
      if (fdoc === 'sin_comprobante' && (p.receipt_url || p.receipt_na)) return false
      if (fdoc === 'no_aplica' && !p.voucher_na && !p.receipt_na) return false
      if (fest !== 'todos' && estadoDe(p) !== fest) return false
      if (!terms.length) return true
      const heno = [
        p.lot ? `${p.lot.mz}${p.lot.lt} ${p.lot.mz}-${p.lot.lt} mz ${p.lot.mz} lt ${p.lot.lt}` : '',
        (lotesConjuntos(p.lot) || []).map(x => x + ' ' + x.replace('-', '')).join(' '),   // buscar E-19 encuentra la venta conjunta
        p.client?.full_name || '', p.operation_number || '',
        p.income_type || '', p.installment ? 'cuota ' + p.installment.installment_number : '',
      ].join(' ').toLowerCase()
      return terms.every(w => heno.includes(w))
    })
  }, [pagos, fq, ftipo, fdoc, fest])   // fest FALTABA: por eso el filtro de estado no reaccionaba
  const gruposHistorial = useMemo(() => agruparPagos(pagosFiltrados), [pagosFiltrados])
  const gruposTotales = useMemo(() => agruparPagos(pagos), [pagos])
  // un voucher que pagó dos lotes sale en una fila por lote, y cada una lo dice
  const compartidos = useMemo(() => depositosEnVariosLotes(pagos), [pagos])
  const pag = usePaginacion(gruposHistorial, 50)   // 50 depósitos por pagina, sin recargar
  // la lectura con IA de las boletas subidas (sql/151): ✓ / ⚠ al lado del VER
  const lecturas = useLecturasBoleta(useMemo(() => gruposHistorial.map(g => g.comprobanteUrl), [gruposHistorial]))

  const totalFiltrado = pagosFiltrados.reduce((s, p) => s + Number(p.amount), 0)
  const sinVoucher = gruposTotales.filter(g => !g.voucherUrl && !g.voucherNA).length
  const sinComprobante = gruposTotales.filter(g => !g.comprobanteUrl && !g.comprobanteNA).length
  const noAplica = gruposTotales.filter(g => g.voucherNA || g.comprobanteNA).length
  const hayFiltro = !!fq || ftipo !== 'todos' || fdoc !== 'todos' || fest !== 'todos'
  const limpiarFiltros = () => { setFq(''); setFtipo('todos'); setFdoc('todos'); setFest('todos') }
  const abrirPago = r => setView(r)
  // Celda de VOUCHER / COMPROBANTE del historial: el documento, o el boton para
  // subirlo, o la marca "no aplica" cuando ese pago no va a tener documento.
  function celdaDoc(g, campo) {
    const esVoucher = campo === 'voucher_url'
    const url = esVoucher ? g.voucherUrl : g.comprobanteUrl
    const na = esVoucher ? g.voucherNA : g.comprobanteNA
    const motivo = esVoucher ? g.voucherNAMotivo : g.comprobanteNAMotivo
    // el comprobante electrónico (sql/113) manda sobre el que se sube a mano
    const comp = esVoucher ? null : comprobanteDeGrupo(comps.porPago, g)
    if (estaVivo(comp)) return <ComprobanteChip c={comp} onClick={() => setVerComp(comp)} />
    // uno basta para todo el depósito; "+ otro" sube uno para una sola cuota
    if (url) return <>
      <DocsDeposito g={g} docs={esVoucher ? g.voucherDocs : g.comprobanteDocs} campo={campo} readOnly={readOnly}
        onOtro={file => subirOtro(g, file, campo)} />
      {/* la boleta o factura que subió facturación, al cliente por WhatsApp (sql/148) */}
      {!esVoucher && <ChipLectura l={lecturas.porUrl[url]} puedeRevisar={role === 'admin' || role === 'superuser'} onCambio={lecturas.recargar} />}
      {!esVoucher && !readOnly && role !== 'facturacion' &&
        <button type="button" className="cp-emitir" style={{ display: 'block', marginTop: 3 }}
          title="Enviar esta boleta o factura al cliente por WhatsApp" onClick={() => setEnviarDe(g)}>📲 Enviar</button>}
    </>
    if (na) return (
      <span className="st-chip st-na" title={'NO APLICA' + (motivo ? ' — ' + motivo : '')}>
        no aplica
        {!readOnly && <button className="link-btn u-ml-4 u-fs-11"
          title="Volver a pedir este documento" onClick={() => quitarNoAplica(g.items, campo)}>&#8634;</button>}
      </span>
    )
    if (readOnly) return <span className="muted">-</span>
    return (
      <>
        {!esVoucher && proyFact?.fact_activo && (
          <button type="button" className="cp-emitir" title="Emitir la boleta o factura electrónica de este pago"
            onClick={() => setEmitirDe(g)}>🧾 Emitir</button>
        )}
        {comp && <ComprobanteChip c={comp} onClick={() => setVerComp(comp)} />}
        <label className={!esVoucher && proyFact?.fact_activo ? 'upload-btn cp-mano' : 'upload-btn ' + (esVoucher ? 'warn' : 'bad')}
          data-ayuda={esVoucher ? 'Sube la foto o PDF del voucher del depósito. Queda guardado en este pago (y en todas sus aplicaciones) para revisarlo después.' : 'Sube la foto o PDF de la boleta o factura de este pago, si se hizo fuera del sistema. Queda guardada como su comprobante.'}>{esVoucher ? 'subir' : proyFact?.fact_activo ? 'subir a mano' : '⚠ falta'}
          <input type="file" accept="image/*,.pdf" hidden
            onChange={e => e.target.files[0] && subirDoc(g.items, e.target.files[0], campo)} />
        </label>
        {naOk && <button className="link-btn u-d-b u-fs-10 u-mt-2"
          title="Este pago nunca va a tener este documento (cascada, cuadre, canje). Se pide el motivo."
          onClick={() => marcarNoAplica(g.items, campo)}>no aplica</button>}
      </>
    )
  }

  const alternarGrupo = key => setGruposAbiertos(prev => {
    const next = new Set(prev)
    next.has(key) ? next.delete(key) : next.add(key)
    return next
  })

  return (
    <>
      <div className="toolbar">
        <h1 className="u-m0 u-f1">Pagos</h1>
        {puedeCorregir && <button className={exc ? 'btn-ghost' : 'btn-primary'} onClick={() => setExc(exc ? null : { mes: hoyMes(), todos: false })}
          title="Bajar en Excel las cuotas que vencen en un mes y los pagos que entraron, con el link de cada voucher">{exc ? '✕ Cerrar Excel' : '📥 Excel del mes'}</button>}
        <ProjectPicker />
      </div>
      <PagosTabs />

      {exc && (
        <div className="glass form-card" style={{ maxWidth: 'none', margin: '0 0 14px' }}>
          <p className="u-m-008"><b>📥 COBRANZA DEL MES EN EXCEL</b>
            <span className="muted small u-tt-n"> — trae dos cifras distintas y explica por qué no coinciden:</span></p>
          <ul className="small" style={{ margin: '0 0 10px', paddingLeft: 18, textTransform: 'none', lineHeight: 1.5 }}>
            <li><b>💰 Dinero que entró en el mes:</b> todo lo depositado ese mes (cuotas del mes, atrasadas, adelantos, iniciales y separaciones).</li>
            <li><b>✅ Cobrado de las cuotas que vencían en el mes:</b> lo pagado de esas cuotas en cualquier fecha (antes, en el mes o después con atraso).</li>
            <li className="muted">Hojas: Resumen · Leyenda · Cuotas del mes · Pagos del mes (con filtros ▼ y link al voucher y boleta).</li>
          </ul>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label>Mes<input type="month" data-ayuda="Elige el mes del Excel: trae las cuotas que vencen en ese mes y todo el dinero que entró ese mes." value={exc.mes} onChange={e => e.target.value && setExc(x => ({ ...x, mes: e.target.value }))} /></label>
            {projects.length > 1 && (
              <label>Proyecto<select data-ayuda="Elige si el Excel sale solo del proyecto que tienes abierto o de todos los proyectos juntos." value={exc.todos ? 'todos' : 'este'} onChange={e => setExc(x => ({ ...x, todos: e.target.value === 'todos' }))}>
                <option value="este">{proyFact?.name || 'Este proyecto'}</option>
                <option value="todos">Todos los proyectos ({projects.length})</option>
              </select></label>
            )}
            <button className="btn-primary" disabled={bajandoExc} onClick={excelMes}>{bajandoExc ? 'Armando…' : '📥 Descargar Excel'}</button>
          </div>
        </div>
      )}

      {!readOnly && (
        <div className="glass" style={{ padding: '12px 14px', margin: '0 0 14px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', borderLeft: '4px solid var(--accent)' }}>
          <span style={{ flex: '1 1 260px' }}>&#128181; <b>Para cobrar</b> (separación, inicial o cuota) abre la <b>ficha del lote</b>: ahí están el cronograma, los pagos y los documentos juntos.</span>
          <div style={{ flex: '1 1 320px', maxWidth: 460 }}><BuscarLote placeholder="Lote (G7), nombre, DNI o celular…" /></div>
        </div>
      )}

      {msg && <p className={msg.ok ? 'ok' : 'error'} style={{ margin: '0 0 8px' }}>{msg.t}</p>}
      <h2 className="sub">
        Historial ({gruposHistorial.length} pagos / {pagosFiltrados.length} aplicaciones de {pagos.length} | {soles(totalFiltrado)})
        {!readOnly && sinVoucher > 0 && <span className="warn"> | SIN VOUCHER: {sinVoucher}</span>}
        {!readOnly && sinComprobante > 0 && <span className="bad"> | FALTA COMPROBANTE: {sinComprobante}</span>}
        {!readOnly && noAplica > 0 && <span className="muted" style={{ fontWeight: 400 }}> | NO APLICA: {noAplica}</span>}
      </h2>
      <div className="filtros">
        <input className="search fx-search" placeholder="Buscar: lote (G7), cliente, N° operación… (varias palabras)"
          data-ayuda="Busca en el historial por lote (G7 o G-7), nombre del cliente, N° de operación o “cuota 5”. Puedes poner varias palabras en cualquier orden: salen los pagos que tengan todas."
          value={fq} onChange={e => setFq(e.target.value)} />
        <select className={`fx-sel ${ftipo !== 'todos' ? 'on' : ''}`} data-ayuda="Muestra solo un tipo de pago: cuotas del cronograma, iniciales o separaciones." value={ftipo} onChange={e => setFtipo(e.target.value)}>
          <option value="todos">🔖 Tipo: todos</option>
          <option value="cuota">Cuotas</option>
          <option value="inicial">Iniciales</option>
          <option value="separacion">Separaciones</option>
        </select>
        <select className={`fx-sel ${fdoc !== 'todos' ? 'on' : ''}`} data-ayuda="Sin voucher / sin comprobante: pagos a los que les falta ese documento (los marcados “no aplica” no salen). No aplica: los que nunca lo tendrán." value={fdoc} onChange={e => setFdoc(e.target.value)}>
          <option value="todos">📎 Docs: todos</option>
          <option value="sin_voucher">Sin voucher</option>
          <option value="sin_comprobante">Sin comprobante</option>
          {noAplica > 0 && <option value="no_aplica">Marcados "no aplica" ({noAplica})</option>}
        </select>
        <select className={`fx-sel ${fest !== 'todos' ? 'on' : ''}`} data-ayuda="Filtra por el estado del pago: aceptados (normales), expropiados o pérdidas." value={fest} onChange={e => setFest(e.target.value)}>
          <option value="todos">● Estado: todos</option>
          <option value="ACEPTADO">Aceptados</option>
          <option value="EXPROPIADO">Expropiados</option>
          <option value="PERDIDA">Pérdidas</option>
        </select>
        {hayFiltro && <button className="fx-clear" onClick={limpiarFiltros} title="Quitar todos los filtros">✕ Limpiar</button>}
      </div>

      <div className="glass table-wrap tarjetas-cel">
        <table>
          <thead><tr><th>Fecha</th><th>Lote</th><th>Concepto</th><th>Estado</th><th>Monto</th><th>Voucher</th><th>Comprobante</th><th>Cliente</th><th>N Op.</th><th>Banco</th></tr></thead>
          <tbody>
            {pag.pagina.map(g => {
              const expandible = g.items.length > 1
              const abierto = gruposAbiertos.has(g.key)
              const editando = repartoEdit?.key === g.key
              const puedeEditarReparto = puedeCorregir && g.items.every(p => p.installment_id)
              const totalEditado = editando
                ? Math.round(g.items.reduce((s, p) => s + Number(repartoEdit.valores[p.id] || 0), 0) * 100) / 100
                : g.total
              const r = g.referencia
              const comp2 = compartidos.get(claveDeposito(r))
              return (
                <Fragment key={g.key}>
                  <tr key={g.key} className={'row-' + estadoDe(r).toLowerCase()}>
                    <td>{fechaPe(r.date)}</td>
                    <td>{g.items.every(p => p.lot && p.lot.mz === r.lot?.mz && p.lot.lt === r.lot?.lt) ? <LoteLink lot={r.lot}>{estadoDe(r) !== 'EXPROPIADO' && lotesConjuntos(r.lot)?.join(' + ')}</LoteLink> : g.lotes}</td>
                    <td><button className="link-btn" title={expandible ? 'Ver cómo se distribuyó el pago' : 'Ver documentos'} onClick={() => expandible ? alternarGrupo(g.key) : abrirPago(r)}>
                      {expandible && (abierto ? '▾ ' : '▸ ')}{g.concepto}
                    </button>
                      {g.resto?.length > 0 && <div className="muted small u-tt-n">+ {g.resto.map(x => 'cuota ' + x.n + ' (' + soles(x.monto) + ')').join(' + ')}</div>}
                    </td>
                    <td><EstadoChip r={r} /></td>
                    <td><b>{soles(g.total)}</b>{expandible && <span className="muted small"> ({g.items.length} cuotas)</span>}
                      {puedeEditarReparto && <button className="link-btn u-ml-6 u-fs-11" title="Corregir directamente cómo se repartió este voucher" onClick={() => editando ? setRepartoEdit(null) : editarReparto(g)}>
                        {editando ? 'Cancelar edición' : '✎ Editar reparto'}
                      </button>}
                      {puedeEditarReparto && <button className="link-btn u-ml-6 u-fs-11" disabled={repartoBusy}
                        title="Reparte de nuevo este voucher y los posteriores, respetando el monto de cada cuota"
                        onClick={() => recalcularCascadaDesde(g)}>↻ Recalcular cascada</button>}
                      {comp2 && <div className="muted small u-tt-n" title="Un solo depósito pagó varios lotes. Cada lote se corrige, se elimina y lleva su boleta por separado.">
                        🔗 voucher de {soles(comp2.total)}: {comp2.lotes.map(x => x.lote + ' (' + soles(x.monto) + ')').join(' + ')}</div>}
                    </td>
                    <td>{celdaDoc(g, 'voucher_url')}</td>
                    <td>{celdaDoc(g, 'receipt_url')}</td>
                    <td>{g.clientes}</td>
                    <td>{r.operation_number}</td>
                    <td title="origen → destino">{r.banco_origen ? r.banco_origen + ' → ' : ''}{r.account?.name || '-'}</td>
                  </tr>
                  {abierto && g.items.map((p, i) => (
                    <tr key={p.id} style={{ background: 'rgba(255,255,255,.025)' }}>
                      <td></td>
                      <td><LoteLink lot={p.lot} /></td>
                      <td><button className="link-btn muted" title="Ver detalle de esta aplicación" onClick={() => abrirPago(p)}>↳ {conceptoPago(p)}</button></td>
                      <td><span className="muted small">aplicación</span></td>
                      <td>{editando
                        ? <input type="number" step="0.01" min="0" value={repartoEdit.valores[p.id] ?? ''} autoFocus={i === 0}
                            data-ayuda="Monto en soles que va a esta cuota. Entre todas deben sumar el monto del voucher; al guardar se recalcula lo pagado de cada cuota."
                            onChange={e => setRepartoEdit(x => ({ ...x, valores: { ...x.valores, [p.id]: e.target.value } }))}
                            style={{ width: 92, padding: '3px 5px' }} />
                        : soles(p.amount)}</td>
                      <td colSpan="5" className="muted small">{editando && i === g.items.length - 1 ? <>
                        Reparto: <b className={Math.abs(totalEditado - Number(g.total)) <= 0.009 ? 'ok' : 'bad'}>{soles(totalEditado)} de {soles(g.total)}</b>{' '}
                        <button className="btn-ghost u-fs-11" disabled={repartoBusy || Math.abs(totalEditado - Number(g.total)) > 0.009} onClick={() => guardarReparto(g)}>{repartoBusy ? 'Guardando...' : 'Guardar reparto'}</button>
                      </> : <>Parte del pago de {soles(g.total)} · operación {r.operation_number}</>}</td>
                    </tr>
                  ))}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <Paginador {...pag} />

      {view && (
        <DetallePago key={view.id} pago={view} pagos={pagos} accounts={accounts} naOk={naOk}
          onClose={() => setView(null)} onCambio={loadBase} />
      )}
      {emitirDe && (
        <EmitirComprobante grupo={emitirDe} proyecto={proyFact} lote={emitirDe.referencia.lot}
          ventaId={emitirDe.referencia.sale_id}
          onCerrar={() => { setEmitirDe(null); comps.recargar(); loadBase() }} onListo={() => comps.recargar()} />
      )}
      {enviarDe && <DialogoEnviarRecibo filas={enviarDe.items} onClose={() => setEnviarDe(null)} />}
      {verComp && (
        <ComprobanteDetalle comprobante={verComp} proyecto={proyFact}
          onCerrar={() => { setVerComp(null); comps.recargar(); loadBase() }} onCambio={() => comps.recargar()} />
      )}
    </>
  )
}
