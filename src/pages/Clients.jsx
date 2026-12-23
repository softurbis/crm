import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EMPRESA_CONSORCIO } from '../lib/consorcio'
import { supabase } from '../lib/supabase'
import { aplicarDni } from '../lib/leerDni'
import { buscarPorDocumento, subirDniCliente } from '../lib/cobros'
import { useLecturaDni, AvisoLecturaDni, SubirDni } from '../components/LecturaDni'
import { useMsg } from '../lib/saveFx'
import { confirmar } from '../lib/dialogos'
import Paginador, { usePaginacion } from '../components/Paginador'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { PARENTESCOS } from '../components/FormPersona'
import EstadoCuentaDownload from '../components/EstadoCuentaDownload'
import { marcaDeVarios, marcaEmpresa } from '../lib/marca'
import { cuotaVencida } from '../lib/lotes'

// 'phone' se maneja aparte (abajo): son 2 celulares, cada uno con nota y check de bot.
// [campo, etiqueta, ayuda al pasar el mouse]
const CAMPOS = [
  ['doc_number', 'DNI / Documento', 'Escribe el número del documento (DNI: 8 dígitos). Es obligatorio e identifica al cliente en todo el sistema; si subes el DNI, la IA lo llena sola.'],
  ['full_name', 'Nombres completos', 'Escribe nombres y apellidos completos tal como figuran en el DNI. Se guarda en mayúsculas y sale así en el contrato y el estado de cuenta.'],
  ['address', 'Direccion', 'Escribe el domicilio del cliente (calle o AA.HH., manzana y lote). Sale impreso en el contrato como su dirección legal.'],
  ['address_reference', 'Referencia del domicilio', 'Escribe cómo ubicar la casa (ej. frente al colegio, a media cuadra del mercado). Sale en el contrato después de la dirección: «y cuya referencia es…».'],
  ['district', 'Distrito', 'Escribe el distrito del domicilio (ej. Callería, Yarinacocha, Manantay). Completa la dirección que sale en el contrato.'],
  ['province', 'Provincia', 'Escribe la provincia del domicilio (ej. Coronel Portillo). Completa la dirección que sale en el contrato.'],
  ['department', 'Departamento', 'Escribe el departamento del domicilio (ej. Ucayali). Completa la dirección que sale en el contrato.'],
  ['civil_status', 'Estado civil', 'Escribe el estado civil según el DNI (ej. SOLTERO(A), CASADO(A), CONVIVIENTE). Sale impreso en el contrato.'],
]
// [campo del numero, campo de la nota, campo del check de bot, etiqueta]
const CELULARES = [
  ['phone', 'phone_note', 'phone_bot', 'Celular principal', 'Escribe el celular principal (9 dígitos, ej. 961234567). Si tiene menos de 9 dígitos queda como inválido y el bot de WhatsApp no le escribe.'],
  ['phone2', 'phone2_note', 'phone2_bot', 'Celular 2 (opcional)', 'Opcional: otro celular de contacto (9 dígitos). Solo recibe mensajes del bot si marcas «usa el bot» a su lado.'],
]
const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })

export default function Clients() {
  const { role, puedeCorregir } = useAuth()   // puedeCorregir = superusuario u operador
  const { projects } = useProject()
  const readOnly = ['manager', 'socio'].includes(role)
  const allowed = useMemo(() => new Set(projects.map(p => p.id)), [projects])
  const nombreProy = id => projects.find(p => p.id === id)?.name || 'OTRO PROYECTO'
  const [allProjects, setAllProjects] = useState([])
  const [list, setList] = useState([])
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [form, setForm] = useState({})
  const [msg, setMsg] = useMsg(null)
  const [nuevo, setNuevo] = useState(false)
  const [busy, setBusy] = useState(false)
  const [docType, setDocType] = useState('DNI')
  const [fDni, setFDni] = useState(null)              // null o 1-2 archivos (ver SubirDni)
  const [yaRegistrado, setYaRegistrado] = useState(null)  // el DNI leído era de una ficha que ya existía
  const [cta, setCta] = useState(null)       // cliente del estado de cuenta
  const [ctaData, setCtaData] = useState(null)
  const [ctaVenta, setCtaVenta] = useState('')
  const [fproj, setFproj] = useState('todos') // filtro por proyecto
  const [falta, setFalta] = useState('todos')
  const [deletingId, setDeletingId] = useState(null)
  const dniIA = useLecturaDni()
  const formActual = useRef(form)          // el formulario al momento de llegar la lectura del DNI
  formActual.current = form

  async function load() {
    const [{ data, error }, prj] = await Promise.all([
      supabase.from('clients')
        .select('*, sales!sales_client_id_fkey(id, status, lot:lots(id, mz, lt, project_id)), co_sales:sales!sales_co_client_id_fkey(id, status, lot:lots(id, mz, lt, project_id)), separations(id, status, lot:lots(id, mz, lt, project_id))')
        .order('full_name'),
      supabase.from('projects').select('id, name').neq('empresa', EMPRESA_CONSORCIO).order('created_at'),
    ])
    if (error) setMsg({ ok: false, t: 'Error al listar: ' + error.message })
    setList(data || [])
    setAllProjects(prj.data || [])
  }

  // proyectos a los que esta vinculado un cliente (ventas + separaciones vigentes)
  function ventasDe(c) {
    return [...(c.sales || []), ...(c.co_sales || [])]
  }
  function proysDe(c) {
    const ids = new Set()
    for (const s of ventasDe(c)) if (s.lot?.project_id) ids.add(s.lot.project_id)
    for (const sp of (c.separations || [])) if (sp.status === 'vigente' && sp.lot?.project_id) ids.add(sp.lot.project_id)
    return [...ids]
  }
  const nombreProyFull = id => allProjects.find(p => p.id === id)?.name || 'PROYECTO'
  // lotes del cliente agrupados por proyecto: { project_id: [{ id, txt: 'G-7' }, { id, txt: 'H-3 ⚠' }] }
  function lotesDe(c) {
    const m = {}
    for (const s of ventasDe(c)) {
      const pid = s.lot?.project_id
      if (!pid || !s.lot?.mz) continue
      ;(m[pid] = m[pid] || []).push({ id: s.lot.id, txt: `${s.lot.mz}-${s.lot.lt}` + (s.status === 'expropiado' ? ' ⚠' : '') })
    }
    return m
  }

  // No se borra un cliente que forme parte de una venta o separación, aunque el
  // lote hoy figure como expropiado: ese vínculo es necesario para el historial.
  function puedeEliminarCliente(c) {
    return !ventasDe(c).length && !(c.separations || []).length
  }

  async function borrarCliente(c) {
    if (!puedeCorregir) return
    if (!puedeEliminarCliente(c)) {
      setMsg({ ok: false, t: 'NO SE PUEDE ELIMINAR: el cliente tiene ventas, separaciones o historial asociado.' })
      return
    }
    if (!await confirmar(`¿Eliminar definitivamente a ${c.full_name}? Esta acción no se puede deshacer.`, { peligro: true, aceptar: 'Sí, eliminar' })) return
    setDeletingId(c.id)
    setMsg(null)
    try {
      const { error } = await supabase.from('clients').delete().eq('id', c.id)
      if (error) throw error
      setMsg({ ok: true, t: `${c.full_name} fue eliminado.` })
      if (sel?.id === c.id) setSel(null)
      await load()
    } catch (err) {
      setMsg({ ok: false, t: 'NO SE PUDO ELIMINAR: este cliente tiene registros relacionados que deben conservarse como historial.' })
    } finally {
      setDeletingId(null)
    }
  }
  useEffect(() => { load() }, [])

  // ?cliente=<id> abre su ficha directo (se llega asi desde la ficha del lote)
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    const cid = searchParams.get('cliente')
    if (!cid || !list.length) return
    const c = list.find(x => x.id === cid)
    // la lista viene cortada en 1000 filas por el servidor: si no esta, se pide sola
    if (c) abrir(c)
    else supabase.from('clients').select('*').eq('id', cid).maybeSingle().then(({ data }) => data && abrir(data))
    setSearchParams({}, { replace: true })
  }, [list])

  // ---- estado de cuenta: ventas + cuotas + pagos con voucher ----
  useEffect(() => {
    setCtaVenta('')
    setCtaData(null)
    let cancelled = false
    if (!cta) { setCtaData(null); return }
    async function loadCta() {
      const [v, p] = await Promise.all([
        supabase.from('sales')
          .select('id, total_sale_price, initial_amount_paid, financed_amount, status, sale_date, installments_count, lot:lots(mz,lt,project_id,associated_to), installments(installment_number, due_date, amount, amount_paid, status)')
          .eq('client_id', cta.id).order('sale_date'),
        supabase.from('daily_income')
          .select('date, amount, income_type, operation_number, voucher_url, observation, sale_id, lot:lots(mz,lt,project_id), installment:installments(installment_number)')
          .eq('client_id', cta.id).order('date'),
      ])
      const ventas = (v.data || []).filter(x => x.lot?.project_id && allowed.has(x.lot.project_id))
      const pagos = (p.data || []).filter(x => !x.lot?.project_id || allowed.has(x.lot.project_id))
      if (!cancelled) setCtaData({ ventas, pagos, ocultas: (v.data || []).length - ventas.length })
    }
    loadCta()
    return () => { cancelled = true }
  }, [cta, allowed])

  const filtrada = useMemo(() => {
    const t = q.trim().toLowerCase()
    return list.filter(c => {
      if (fproj !== 'todos' && !proysDe(c).includes(fproj)) return false
      const dniCompleto = !!(c.dni_url || (c.dni_front_url && c.dni_back_url))
      if (falta === 'sin_celular' && c.phone_valid) return false
      if (falta === 'sin_dni' && dniCompleto) return false
      if (falta === 'dni_pendiente' && c.doc_type !== 'PEND') return false
      if (!t) return true
      // lotes del cliente en varias formas: "G7", "G-7", "mz g lt 7"
      const lotes = (c.sales || []).map(s => s.lot?.mz
        ? `${s.lot.mz}${s.lot.lt} ${s.lot.mz}-${s.lot.lt} mz ${s.lot.mz} lt ${s.lot.lt}` : '').join(' ').toLowerCase()
      return c.full_name?.toLowerCase().includes(t) ||
        c.doc_number?.toLowerCase().includes(t) ||
        lotes.includes(t) ||
        (c.phone || '').replace(/\s/g, '').includes(t.replace(/\s/g, ''))
    })
  }, [list, q, fproj, falta])
  const pag = usePaginacion(filtrada, 50)

  const pendientes = list.filter(c => c.doc_type === 'PEND').length
  const telInvalidos = list.filter(c => !c.phone_valid).length
  const dniIncompletos = list.filter(c => !(c.dni_url || (c.dni_front_url && c.dni_back_url))).length

  const formDe = c => ({
    ...Object.fromEntries(CAMPOS.map(([k]) => [k, c[k] || ''])),
    phone: c.phone || '', phone_note: c.phone_note || '', phone_bot: c.phone_bot !== false,
    phone2: c.phone2 || '', phone2_note: c.phone2_note || '', phone2_relation: c.phone2_relation || '', phone2_bot: !!c.phone2_bot,
    dni_front_note: c.dni_front_note || '', dni_back_note: c.dni_back_note || '',
    dni_note: c.dni_note || '', nationality: c.nationality || '',
  })
  const tipoDe = c => ['DNI', 'CE', 'PASAPORTE', 'RUC'].includes(c.doc_type) ? c.doc_type : 'DNI'

  function abrir(c) {
    setSel(c); setNuevo(!c.id)
    setForm(formDe(c))
    dniIA.limpiar()
    setDocType(tipoDe(c))
    setFDni(null); setYaRegistrado(null); setMsg(null)
  }

  // Lo que leyó la IA del DNI va al formulario (se revisa antes de guardar). Si es
  // un cliente nuevo y ese documento ya tiene ficha, es la misma persona: se pasa
  // a esa ficha con todos sus datos (celulares, notas) y encima va lo del DNI, en
  // vez de chocar al guardar con el documento repetido.
  async function aplicarLectura(L) {
    let base = formActual.current
    const doc = L?.es_documento ? L.numero_documento : null
    const ficha = nuevo && doc ? await buscarPorDocumento(L.tipo_documento === 'CE' ? 'CE' : 'DNI', doc) : null
    if (ficha) {
      const vacio = v => !String(v ?? '').trim() || v === true || v === false
      base = formDe(ficha)
      // lo que ya se había escrito aquí (un celular, por ejemplo) completa lo que la ficha no tenga
      for (const [k, v] of Object.entries(formActual.current)) if (!vacio(v) && vacio(base[k])) base[k] = v
      setSel(ficha); setNuevo(false); setDocType(tipoDe(ficha)); setYaRegistrado(ficha)
    }
    const r = aplicarDni(base, L, [...CAMPOS.map(([k]) => k), 'nationality'])
    setForm(r.nuevo)
    const docCambio = r.puestos.includes('doc_number') || r.cambios.some(c => c.campo === 'doc_number')
    if (docCambio && ['DNI', 'CE'].includes(r.nuevo.doc_type)) setDocType(r.nuevo.doc_type)
    return r
  }
  const dniSubido = sel ? (sel.dni_url ? [sel.dni_url] : [sel.dni_front_url, sel.dni_back_url].filter(Boolean)) : []
  // notas del DNI: una si es un solo documento, dos si va en frente y reverso
  const dosPartes = fDni ? fDni.length === 2 : !!(sel && !sel.dni_url && (sel.dni_front_url || sel.dni_back_url))

  async function guardar(e) {
    e.preventDefault()
    // DNI obligatorio al crear: una foto con las dos caras, el PDF o las dos fotos
    if (nuevo && !fDni) { setMsg({ ok: false, t: 'OBLIGATORIO: sube el DNI (las 2 fotos, una foto con las dos caras o el PDF).' }); return }
    setBusy(true); setMsg(null)
    try {
      const doc = form.doc_number.trim().toUpperCase()
      let dni
      try { dni = await subirDniCliente(fDni, doc) }
      catch (e) { throw new Error('No se pudo subir el DNI: ' + e.message) }
      const front = 'dni_front_url' in dni ? dni.dni_front_url : (sel?.dni_front_url || null)
      const back = 'dni_back_url' in dni ? dni.dni_back_url : (sel?.dni_back_url || null)
      const unico = 'dni_url' in dni ? dni.dni_url : (sel?.dni_url || null)
      const valido = v => { const t = (v || '').replace(/\D/g, ''); return t.length >= 9 && !t.includes('999999999') }
      const payload = {}
      for (const [k] of CAMPOS) payload[k] = (form[k] || '').toUpperCase().trim() || null
      Object.assign(payload, {
        doc_number: doc,
        nationality: (form.nationality || '').toUpperCase().trim() || null,
        dni_url: unico, dni_note: (form.dni_note || '').trim() || null,
        dni_front_url: front, dni_back_url: back,
        dni_front_note: (form.dni_front_note || '').trim() || null,
        dni_back_note: (form.dni_back_note || '').trim() || null,
        phone: form.phone || null,
        phone_valid: valido(form.phone),
        phone_note: (form.phone_note || '').trim() || null,
        phone_bot: form.phone_bot !== false,
        phone2: form.phone2 || null,
        phone2_valid: valido(form.phone2),
        phone2_note: (form.phone2_note || '').trim() || null,
        phone2_relation: (form.phone2_relation || '').toUpperCase().trim() || null,
        phone2_bot: !!form.phone2_bot,
        doc_type: doc.startsWith('PEND') ? 'PEND' : docType,
      })
      const r = nuevo
        ? await supabase.from('clients').insert(payload)
        : await supabase.from('clients').update(payload).eq('id', sel.id)
      if (r.error) throw new Error(r.error.message)
      setMsg({ ok: true, t: 'GUARDADO CORRECTAMENTE' })
      await load()
      if (nuevo) setSel(null)
    } catch (err) { setMsg({ ok: false, t: err.message }) }
    setBusy(false)
  }

  return (
    <>
      <h1>Clientes</h1>

      <div className="filtros">
        <input className="search fx-search" placeholder="Buscar por nombre, DNI, celular o lote (G-7)..."
          value={q} onChange={e => setQ(e.target.value)}
          data-ayuda="Filtra la lista por nombre, número de documento, celular principal o lote del cliente (se acepta G7, G-7 o «mz g lt 7»)." />
        <select className={`fx-sel ${fproj !== 'todos' ? 'on' : ''}`} value={fproj} onChange={e => setFproj(e.target.value)}
          data-ayuda="Muestra solo los clientes que tienen una venta en el proyecto elegido; en la columna Lotes se ven solo los de ese proyecto. «Todos» quita el filtro.">
          <option value="todos">🏗️ Proyecto: todos</option>
          {allProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {(q || fproj !== 'todos' || falta !== 'todos') && <button className="fx-clear" onClick={() => { setQ(''); setFproj('todos'); setFalta('todos') }} title="Quitar filtros">✕ Limpiar</button>}
        {!readOnly && <button className="btn-primary u-ml-a" onClick={() => abrir({})}>+ Nuevo cliente</button>}
      </div>
      <div className="chips u-m-0010">
        <span className="muted small" style={{ alignSelf: 'center' }}>Ver:</span>
        <button className={`chip ${falta === 'todos' ? 'on' : ''}`} onClick={() => setFalta('todos')}>Todos ({list.length})</button>
        <button className={`chip ${falta === 'sin_celular' ? 'on' : ''}`} onClick={() => setFalta('sin_celular')}>📵 Sin celular válido ({telInvalidos})</button>
        <button className={`chip ${falta === 'sin_dni' ? 'on' : ''}`} onClick={() => setFalta('sin_dni')}>🪪 DNI incompleto ({dniIncompletos})</button>
        <button className={`chip ${falta === 'dni_pendiente' ? 'on' : ''}`} onClick={() => setFalta('dni_pendiente')}>⚠ DNI pendiente ({pendientes})</button>
      </div>
      <p className="muted small u-m-0010">{filtrada.length} de {list.length} clientes{fproj !== 'todos' ? ' en ' + nombreProyFull(fproj) : ''}</p>

      {(pendientes > 0 || telInvalidos > 0) && (
        <p className="hint">
          {pendientes > 0 && <>&#9888; {pendientes} con DNI pendiente. </>}
          {telInvalidos > 0 && <>&#128245; {telInvalidos} sin celular valido (WhatsApp bloqueado).</>}
        </p>
      )}

      <div className="glass table-wrap tarjetas-cel">
        <table>
          <thead><tr><th>Documento</th><th>Nombres</th><th>Celular</th><th>DNI foto</th><th>Proyectos</th><th>Lotes</th><th></th></tr></thead>
          <tbody>
            {pag.pagina.map(c => (
              <tr key={c.id}>
                <td>{c.doc_type === 'PEND' ? <span className="bad">&#9888; {c.doc_number}</span> : c.doc_number}</td>
                <td>{c.full_name}
                  {ventasDe(c).some(s => s.status === 'expropiado') &&
                    <span className="bad" style={{ marginLeft: 6, fontSize: '.66rem', fontWeight: 700 }}>&#9888; EXPROPIADO</span>}
                </td>
                <td>{c.phone_valid ? c.phone : <span className="bad">{c.phone || 'sin celular'}</span>}</td>
                <td>{c.dni_url || (c.dni_front_url && c.dni_back_url) ? <span className="ok">completo</span> : <span className="warn">falta</span>}</td>
                <td>
                  {proysDe(c).length === 0 ? <span className="muted">-</span> : proysDe(c).map(pid => (
                    <span key={pid} className="st-chip" title={allowed.has(pid) ? nombreProyFull(pid) : nombreProyFull(pid) + ' (no asignado a tu usuario: solo referencia)'}
                      style={{ marginRight: 4, marginBottom: 2, display: 'inline-block', fontSize: '.68rem', opacity: allowed.has(pid) ? 1 : .45 }}>
                      {!allowed.has(pid) && <>&#128274; </>}{nombreProyFull(pid)}
                    </span>
                  ))}
                </td>
                <td>{(() => {
                  const porProy = lotesDe(c)
                  // con filtro activo: solo los lotes de ese proyecto; sin filtro: todos, agrupados
                  const entradas = fproj !== 'todos'
                    ? (porProy[fproj] ? [[fproj, porProy[fproj]]] : [])
                    : Object.entries(porProy)
                  if (!entradas.length) return <span className="muted">-</span>
                  return entradas.map(([pid, lotes]) => (
                    <span key={pid} style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 3, marginRight: 6 }} title={nombreProyFull(pid)}>
                      {/* cada lote lleva a su ficha */}
                      {lotes.map((l, i) => l.id
                        ? <Link key={i} className="lote-chip" to={`/lotes/${l.id}`} title="Abrir la ficha del lote">{l.txt}</Link>
                        : <span key={i} className="lote-chip">{l.txt}</span>)}
                    </span>
                  ))
                })()}</td>
                <td>
                  <div className="acc-row">
                    <button className="btn-act" onClick={() => abrir(c)}>{readOnly ? '👁️ Ver' : '✏️ Editar'}</button>
                    {(c.sales?.length || 0) > 0 &&
                      <button className="btn-act alt" onClick={() => setCta(c)}>📄 Estado de cuenta</button>}
                    {puedeCorregir && (
                      <button className="btn-act alt" onClick={() => borrarCliente(c)}
                        disabled={!puedeEliminarCliente(c) || deletingId === c.id}
                        title={puedeEliminarCliente(c)
                          ? 'Eliminar cliente sin ventas ni separaciones'
                          : 'No se elimina porque conserva ventas, separaciones o historial'}
                        style={!puedeEliminarCliente(c) ? { opacity: .45, cursor: 'not-allowed' } : { color: '#ff8e7a' }}>
                        {deletingId === c.id ? 'Eliminando...' : '🗑 Borrar'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Paginador {...pag} />

      {/* ------- modal editar / nuevo ------- */}
      {sel !== null && (
        <div className="modal-bg" onClick={() => !busy && setSel(null)}>
          <div className="glass modal" onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <h2>{nuevo ? 'Nuevo cliente' : sel.full_name}</h2>
              <button className="btn-ghost" onClick={() => setSel(null)}>&#10005;</button>
            </div>
            <form onSubmit={guardar}>
              <div className="form-grid">
              {/* DNI: va primero. Se eligen juntas las 2 fotos (o una con las dos
                  caras, o el PDF) y la IA lee ambas caras y llena los datos de abajo. */}
              <div className="span2">
                <div className="u-d-f u-g-6 u-ai-c u-fwr u-mb-6">
                  <span className="muted small" style={{ marginRight: 4 }}>DOCUMENTO (DNI) · la IA lo lee y llena los datos</span>
                  {!readOnly && !fDni && dniSubido.length > 0 && !dniIA.leyendo && (
                    <button type="button" className="link-btn" onClick={() => dniIA.leer(dniSubido, aplicarLectura)}>&#128269; leer los datos del DNI subido</button>
                  )}
                </div>
                {!readOnly && <SubirDni archivos={fDni} setArchivos={setFDni} dniIA={dniIA} aplicar={aplicarLectura} obligatorio={nuevo} />}
                {!fDni && dniSubido.length > 0 && (
                  <div className="u-d-f u-g-8 u-fwr u-mt-6">
                    {dniSubido.map((u, i) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer" title="Abrir en alta calidad">
                        <img className="thumb" src={u} alt={dniSubido.length === 2 ? (i ? 'DNI reverso' : 'DNI frente') : 'DNI'} />
                      </a>
                    ))}
                  </div>
                )}
                {!readOnly && (dosPartes ? (
                  <div className="form-grid u-m-600">
                    <input className="u-tt-n" value={form.dni_front_note || ''} placeholder="nota / comentario del frente"
                      data-ayuda="Opcional: un comentario sobre la foto del frente del DNI (ej. «borrosa», «DNI vencido»). Se guarda en la ficha del cliente."
                      onChange={e => setForm(f => ({ ...f, dni_front_note: e.target.value }))} />
                    <input className="u-tt-n" value={form.dni_back_note || ''} placeholder="nota / comentario del reverso"
                      data-ayuda="Opcional: un comentario sobre la foto del reverso del DNI (ej. «falta la dirección»). Se guarda en la ficha del cliente."
                      onChange={e => setForm(f => ({ ...f, dni_back_note: e.target.value }))} />
                  </div>
                ) : (
                  <input className="u-tt-n u-mt-6" value={form.dni_note || ''} placeholder="nota / comentario del documento"
                    data-ayuda="Opcional: un comentario sobre el documento subido (ej. «DNI vencido», «es carné de extranjería»). Se guarda en la ficha del cliente."
                    onChange={e => setForm(f => ({ ...f, dni_note: e.target.value }))} />
                ))}
                <AvisoLecturaDni estado={dniIA.estado} />
                {yaRegistrado && (
                  <p className="hint small u-m-600">
                    &#128279; Ese DNI ya estaba registrado a nombre de <b>{yaRegistrado.full_name}</b>: se abrió su ficha
                    con todos sus datos y encima va lo leído del DNI. Al guardar se actualiza esa ficha (no queda duplicada).
                  </p>
                )}
              </div>
              <label>Tipo de documento
                <select value={docType} onChange={e => setDocType(e.target.value)}
                  data-ayuda="Elige el documento de identidad: DNI (peruano, 8 dígitos), carné de extranjería, pasaporte o RUC. Sale impreso en el contrato junto al número.">
                  <option value="DNI">DNI</option>
                  <option value="CE">CARNET DE EXTRANJERIA</option>
                  <option value="PASAPORTE">PASAPORTE</option>
                  <option value="RUC">RUC</option>
                </select>
              </label>
              {CAMPOS.map(([k, label, ayuda]) => (
                <label key={k} className={['full_name', 'address', 'address_reference'].includes(k) ? 'span2' : ''}>
                  {label}
                  <input value={form[k] || ''} required={['doc_number', 'full_name'].includes(k)} disabled={readOnly} data-ayuda={ayuda}
                    onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
                </label>
              ))}
              {/* 2 celulares: cada uno con su comentario y su check de "lo usa el bot" */}
              <div className="span2" style={{ border: '1px solid rgba(255,255,255,.12)', borderRadius: 8, padding: '8px 10px' }}>
                <span className="muted small">CELULARES — marca cual(es) usa el bot de WhatsApp para cobranza. Un numero sin marcar (o invalido) no recibe nada del bot.</span>
                {CELULARES.map(([kp, kn, kb, label, ayuda]) => (
                  <div key={kp} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 8 }}>
                    <label style={{ flex: '0 1 150px' }}>{label}
                      <input value={form[kp] || ''} disabled={readOnly} data-ayuda={ayuda}
                        onChange={e => setForm(f => ({ ...f, [kp]: e.target.value }))} />
                    </label>
                    {kp === 'phone2' && (
                      <label style={{ flex: '1 1 160px' }}>¿De quién es?
                        <input value={form.phone2_relation || ''} disabled={readOnly} list="parentescos-cli" placeholder="ej: MADRE"
                          data-ayuda="Escribe o elige de quién es el celular 2: MADRE, PADRE, ESPOSA, HIJO… Puedes agregar el nombre. Sale en el contrato junto al número de contacto secundario."
                          onChange={e => setForm(f => ({ ...f, phone2_relation: e.target.value }))} />
                        <datalist id="parentescos-cli">{PARENTESCOS.map(v => <option key={v} value={v} />)}</datalist>
                      </label>
                    )}
                    <label style={{ flex: '1 1 200px' }}>Comentario
                      <input className="u-tt-n" value={form[kn] || ''} disabled={readOnly} placeholder="ej: es el celular de la esposa"
                        data-ayuda="Opcional: de quién es este número o cuándo llamar (ej. «es el celular de la esposa»). Es solo una nota interna."
                        onChange={e => setForm(f => ({ ...f, [kn]: e.target.value }))} />
                    </label>
                    <label style={{ flex: '0 0 auto', display: 'flex', gap: 4, alignItems: 'center', cursor: 'pointer', paddingBottom: 7, whiteSpace: 'nowrap' }}>
                      <input type="checkbox" checked={!!form[kb]} disabled={readOnly}
                        data-ayuda="Márcalo para que el bot de WhatsApp de cobranza use este número. Si no está marcado (o el número es inválido), no recibe mensajes del bot."
                        onChange={e => setForm(f => ({ ...f, [kb]: e.target.checked }))} /> usa el bot
                    </label>
                  </div>
                ))}
              </div>
              </div>
              <div className="modal-pie">
                {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}
                {!readOnly && <button className="btn-primary" disabled={busy || dniIA.leyendo}>{busy ? 'Guardando...' : dniIA.leyendo ? 'Leyendo el DNI…' : 'Guardar'}</button>}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ------- estado de cuenta (imprimible / PDF) ------- */}
      {cta && (
        <div className="modal-bg" onClick={() => setCta(null)}>
          <div className="glass modal print-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-head no-print">
              <h2>Estado de cuenta</h2>
              <select aria-label="Ventas a incluir en el PDF" value={ctaVenta} onChange={e => setCtaVenta(e.target.value)}
                data-ayuda="Elige qué ventas entran en el PDF del estado de cuenta: todas las del cliente o solo la de un lote (proyecto, manzana y lote).">
                <option value="">Todas las ventas</option>
                {(ctaData?.ventas || []).map(v => <option key={v.id} value={v.id}>{nombreProyFull(v.lot?.project_id)} · Mz {v.lot?.mz} Lt {v.lot?.lt}</option>)}
              </select>
              <EstadoCuentaDownload key={cta.id + ctaVenta} cliente={cta} saleId={ctaVenta || undefined} />
              <button className="btn-ghost" onClick={() => setCta(null)}>&#10005;</button>
            </div>

            <div className="print-area">
              {/* la empresa del proyecto de cada venta: Praderas de Pucallpa = Century.
                  Una empresa que no es Urbis va con su logo, razón social y RUC, y la raya
                  de su color debajo (igual que el PDF) */}
              {(() => {
                const proys = [...new Map((ctaData?.ventas || []).map(v => projects.find(p => p.id === v.lot?.project_id)).filter(Boolean).map(p => [p.id, p])).values()]
                const marca = marcaDeVarios(proys)
                const conLogo = proys.filter(p => marcaEmpresa(p).empresa !== 'URBIS' && (p.fact_logo_url || p.logo_url))
                if (!conLogo.length || marca.empresa === 'VARIAS') return <h2>{marca.mayus} - ESTADO DE CUENTA</h2>
                const p = conLogo[0]
                return (
                  <div className="ec-cab" style={{ borderBottomColor: 'rgb(' + marca.rgb.join(',') + ')' }}>
                    <img src={p.fact_logo_url || p.logo_url} alt={marca.nombre} />
                    <div>
                      <h2>ESTADO DE CUENTA</h2>
                      <div className="small">{p.fact_razon_social || marca.mayus}{p.fact_ruc ? <><br />RUC {p.fact_ruc}</> : null}</div>
                    </div>
                  </div>
                )
              })()}
              <p><b>{cta.full_name}</b> | {cta.doc_type} {cta.doc_number} | CEL: {cta.phone || '-'}</p>
              <p className="small">EMITIDO: {new Date().toLocaleDateString('es-PE')}{ctaData && ctaData.ventas.length > 0 && <> - {[...new Set(ctaData.ventas.map(v => v.lot?.project_id).filter(Boolean))].map(nombreProyFull).join(' / ')}</>}</p>
              {ctaData && ctaData.ocultas > 0 && (
                <p className="hint no-print">&#128274; Este cliente tiene {ctaData.ocultas} venta(s) en proyectos NO asignados a tu usuario — no se muestran aqui.</p>
              )}

              {!ctaData ? <p>Cargando...</p> : ctaData.ventas.map(v => {
                const cuotasPag = v.installments.filter(i => i.status === 'pagado').length
                const pagadoCuotas = v.installments.reduce((s, i) => s + Number(i.amount_paid), 0)
                // separación/inicial REALES desde caja (mismo criterio que el desglosado del lote):
                // se prefiere el pago registrado; si no hay, la separación se deriva y la inicial usa el campo.
                const pagosV = (ctaData.pagos || []).filter(p => p.sale_id === v.id)
                const sepPagos = pagosV.filter(p => (p.income_type || '') === 'separacion')
                const iniPagos = pagosV.filter(p => (p.income_type || '') === 'inicial')
                const sepDeriv = Math.max(0, Math.round((Number(v.total_sale_price) - Number(v.initial_amount_paid) - Number(v.financed_amount || 0)) * 100) / 100)
                const sepReal = sepPagos.length ? sepPagos.reduce((s, p) => s + Number(p.amount), 0) : sepDeriv
                const iniReal = iniPagos.length ? iniPagos.reduce((s, p) => s + Number(p.amount), 0) : Number(v.initial_amount_paid)
                const totalPagado = Math.round((pagadoCuotas + iniReal + sepReal) * 100) / 100
                const saldo = Math.round((Number(v.total_sale_price) - totalPagado) * 100) / 100
                // en vivo, con la fecha: el estado guardado se queda atrás si nadie toca la cuota
                const vencidas = v.installments.filter(i => cuotaVencida(i))
                const fFecha = f => f ? f.split('-').reverse().join('/') : '-'
                return (
                  <div key={v.id}>
                    <hr />
                    <h3>{(v.lot?.associated_to || '').startsWith('VENTA CONJUNTA')
                      ? v.lot.associated_to.split(' (')[0]
                      : `LOTE MZ ${v.lot?.mz} LT ${v.lot?.lt}`} ({v.status})</h3>
                    <p>
                      PRECIO: <b>{soles(v.total_sale_price)}</b> | SEPARACIÓN: {soles(sepReal)} | INICIAL: {soles(iniReal)} |
                      PAGADO: <b>{soles(totalPagado)}</b> | SALDO: <b>{soles(saldo)}</b>
                    </p>
                    <p>
                      CUOTAS: {cuotasPag} pagadas de {v.installments_count}
                      {vencidas.length > 0 && <b> | {vencidas.length} VENCIDAS ({soles(vencidas.reduce((s, i) => s + Number(i.amount) - Number(i.amount_paid), 0))})</b>}
                    </p>
                    <table>
                      <thead><tr><th>N</th><th>Vence</th><th>Monto</th><th>Pagado</th><th>Estado</th></tr></thead>
                      <tbody>
                        {/* fila de SEPARACIÓN (pago real, o el derivado si no hay registro) */}
                        {(sepPagos.length ? sepPagos.map((p, k) => ({ k: 'sep' + k, f: p.date, m: p.amount })) : (sepReal > 0 ? [{ k: 'sep', f: null, m: sepReal }] : [])).map(r => (
                          <tr key={r.k} style={{ background: 'rgba(80,160,120,.10)' }}>
                            <td><b>SEP.</b></td><td>{fFecha(r.f)}</td><td>{soles(r.m)}</td><td>{soles(r.m)}</td><td>PAGADO</td>
                          </tr>
                        ))}
                        {/* fila de INICIAL */}
                        {(iniPagos.length ? iniPagos.map((p, k) => ({ k: 'ini' + k, f: p.date, m: p.amount })) : (iniReal > 0 ? [{ k: 'ini', f: null, m: iniReal }] : [])).map(r => (
                          <tr key={r.k} style={{ background: 'rgba(80,160,120,.10)' }}>
                            <td><b>INICIAL</b></td><td>{fFecha(r.f)}</td><td>{soles(r.m)}</td><td>{soles(r.m)}</td><td>PAGADO</td>
                          </tr>
                        ))}
                        {v.installments.sort((a, b) => a.installment_number - b.installment_number).map(i => (
                          <tr key={i.installment_number}>
                            <td>{i.installment_number}</td>
                            <td>{i.due_date}</td>
                            <td>{soles(i.amount)}</td>
                            <td>{Number(i.amount_paid) > 0 ? soles(i.amount_paid) : '-'}</td>
                            <td>{i.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })}

              {ctaData && ctaData.pagos.length > 0 && (<>
                <hr />
                <h3>HISTORIAL DE PAGOS ({ctaData.pagos.length})</h3>
                <table>
                  <thead><tr><th>Fecha</th><th>Lote</th><th>Concepto</th><th>N Operacion</th><th>Monto</th><th>Voucher</th></tr></thead>
                  <tbody>
                    {ctaData.pagos.map((p, i) => (
                      <tr key={i}>
                        <td>{p.date}</td>
                        <td>{p.lot ? `${p.lot.mz}-${p.lot.lt}` : '-'}</td>
                        <td>{p.income_type}{p.installment ? ' N' + p.installment.installment_number : ''}</td>
                        <td>{p.operation_number}</td>
                        <td>{soles(p.amount)}</td>
                        <td>{p.voucher_url ? <a href={p.voucher_url} target="_blank" rel="noreferrer">VER</a> : <span className="no-print">pendiente</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p><b>TOTAL PAGADO: {soles(ctaData.pagos.reduce((s, p) => s + Number(p.amount), 0))}</b></p>
              </>)}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
