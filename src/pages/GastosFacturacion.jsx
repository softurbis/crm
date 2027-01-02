import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useMsg, savedFx } from '../lib/saveFx'
import { upload } from '../lib/archivos'
import { pedir } from '../lib/dialogos'
import { useEsCelular } from '../lib/useEsCelular'
import { useAuth } from '../context/AuthContext'
import { filtrarGastos, nombreTipo, filtroInicial, MOTIVOS } from '../lib/buscarGastos'
import { descargarExcelGastos, pagadoEl } from '../lib/excelGastos'
import VisorDoc from '../components/VisorDoc'
import RegistrarPago from '../components/RegistrarPago'
import BuscadorGastos from '../components/BuscadorGastos'
import FichaGasto from '../components/FichaGasto'
import Paginador, { usePaginacion } from '../components/Paginador'
import { estadoGasto, numeroGasto, HojaConstancia, firmasEnPapelFaltan, hojaListaParaSubir } from '../components/ConstanciaGasto'
import { SubirHojaFirmada } from '../components/FirmaPapelGasto'
import AnexosGasto, { AnexosChip } from '../components/AnexosGasto'

// GASTOS PARA FACTURACIÓN (sql/145-146, 13 oct 2026): la secretaria de la socia ve TODO
// Gastos de sus proyectos (también los anteriores), busca, abre la ficha de cada gasto,
// imprime las constancias y sube el voucher de los pagos que hizo la socia (el gasto
// queda PAGADO, con la misma lectura de la IA que usa la socia). Nada más: no pide, no
// firma, no edita, no sube RH ni reposiciones. No lee tablas directo: todo llega por
// facturacion_gastos (el candado de sql/134).
const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fechaPe = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—'
const ESTADOS = [
  ['todos', 'Todos los estados'],
  ['pendientes', '⏳ Sin pagar'],
  ['por_pagar', '💸 Por pagar (falta el voucher o confirmarlo)'],
  ['por_firmar', 'Por firmar (quien lo pide)'],
  ['por_aprobar', 'Por aprobar (la socia)'],
  ['en_papel', '📄 Firma en papel (falta subir la hoja)'],
  ['pagados', '✔ Pagados'],
  ['falta_rh', 'Pagados sin RH / factura'],
  ['rechazados', 'Rechazados'],
]
// el día del pago (pagadoEl, en lib/excelGastos): si se pagó por el panel, cuándo se
// registró (hora de Lima); en los cargados de las constancias, la fecha de la constancia
const MAX_LOTE = 60   // imprimir de una vez: más hojas que esto se cuelga el navegador

export default function GastosFacturacion() {
  const { profile } = useAuth()
  const [msg, setMsg] = useMsg(null)
  const esCelular = useEsCelular()
  const [bajando, setBajando] = useState(false)
  const [datos, setDatos] = useState(null)        // { proyectos, gastos }
  const [proy, setProy] = useState('todos')
  const [fest, setFest] = useState('todos')        // de entrada TODOS, también los anteriores (13 oct)
  const [f, setF] = useState(filtroInicial)         // la búsqueda (components/BuscadorGastos)
  const [verDoc, setVerDoc] = useState(null)
  const [prt, setPrt] = useState(null)             // { lista } para imprimir
  const [ficha, setFicha] = useState(null)
  const [pagar, setPagar] = useState(null)
  const [hoja, setHoja] = useState(null)           // gasto al que se le sube la hoja firmada a mano (sql/183)
  const [anexosId, setAnexosId] = useState(null)   // ANEXOS (sql/234): ella también los ve y agrega

  async function cargar() {
    const { data, error } = await supabase.rpc('facturacion_gastos')
    if (error) { setMsg({ ok: false, t: /facturacion_gastos/.test(error.message) ? 'Falta correr sql/145 en el servidor.' : error.message }); setDatos({ proyectos: [], gastos: [] }); return }
    setDatos(data || { proyectos: [], gastos: [] })
  }
  useEffect(() => { cargar() }, [])

  const proyectos = datos?.proyectos || []
  const proyDe = useMemo(() => Object.fromEntries(proyectos.map(p => [p.id, p])), [proyectos])
  const todos = useMemo(() => (datos?.gastos || []).filter(g => proy === 'todos' || g.project_id === proy), [datos, proy])
  // aprobada y firmada por la socia, sin pagar todavía: le toca subir el voucher
  // (14 oct) también los que YA tienen voucher (subido antes de las firmas): falta confirmar el pago
  const porPagar = g => !!proyDe[g.project_id]?.expense_approval && estadoGasto(g) === 'aprobado'
  const botonPago = (g, st) => <button className="btn-primary" style={st || { fontSize: 12, whiteSpace: 'nowrap' }} onClick={() => setPagar(g)}>{g.voucher_url ? '✔ Confirmar pago' : '💸 Subir voucher'}</button>
  const listaPorPagar = todos.filter(porPagar)
  // FIRMA EN PAPEL (sql/183, 5 nov): ella también sube la hoja firmada a mano (ej. por José);
  // la foto subida pone la firma
  const hojaLista = g => estadoGasto(g) === 'en_papel' && hojaListaParaSubir(g)
  const botonHoja = (g, st) => <button className="btn-primary" style={st || { fontSize: 12, whiteSpace: 'nowrap' }} onClick={() => setHoja(g)}>📄 Subir hoja firmada</button>
  const listaHojas = todos.filter(hojaLista)

  // primero el estado, después la búsqueda (los motivos se cuentan sobre lo que deja el estado)
  const porEstado = useMemo(() => todos.filter(g => {
    const e = estadoGasto(g)
    if (fest === 'pendientes') return !['confirmado', 'rechazado'].includes(e)
    if (fest === 'por_pagar') return porPagar(g)
    if (fest === 'por_firmar') return e === 'por_firmar'
    if (fest === 'por_aprobar') return e === 'solicitado'
    if (fest === 'en_papel') return e === 'en_papel'
    if (fest === 'pagados') return e === 'confirmado'
    if (fest === 'falta_rh') return e === 'confirmado' && !g.receipt_url && !g.receipt_na
    if (fest === 'rechazados') return e === 'rechazado'
    return true
  }), [todos, fest, proyDe])
  const filtrada = useMemo(() => filtrarGastos(porEstado, f), [porEstado, f])
  const pag = usePaginacion(filtrada, 50)
  const suma = l => l.reduce((s, g) => s + Number(g.amount || 0), 0)
  // los totales de lo que se está viendo, por estado
  const resumen = [
    ['ok', '✔ Pagado', filtrada.filter(g => estadoGasto(g) === 'confirmado')],
    ['warn', '💸 Por pagar', filtrada.filter(porPagar)],
    ['warn', '⏳ Por firmar o aprobar', filtrada.filter(g => ['por_firmar', 'solicitado', 'en_papel'].includes(estadoGasto(g)))],
    ['bad', '✖ Rechazado', filtrada.filter(g => estadoGasto(g) === 'rechazado')],
  ].filter(([, , l]) => l.length)
  const verifDe = g => ({ valido: g.firma_valida, solicitud_valida: g.solicitud_valida })

  const estadoDe = g => {
    const e = estadoGasto(g)
    if (e === 'confirmado') { const d = pagadoEl(g); return <span className="ok">✔ PAGADO{d && <><br /><span className="muted small">{fechaPe(d)}</span></>}</span> }
    if (e === 'rechazado') return <span className="bad" title={g.rejected_reason || ''}>✖ RECHAZADO<br /><span className="muted small u-tt-n">{(g.rejected_reason || '').slice(0, 40)}</span></span>
    if (e === 'aprobado') return porPagar(g)
      ? <span className="warn">💸 POR PAGAR<br /><span className="muted small">aprobó {(g.approved_name || '').split(' ')[0]} · {g.voucher_url ? 'voucher subido, falta confirmar' : 'falta el voucher'}</span></span>
      : <span className="ok">✍ APROBADO</span>
    if (e === 'por_firmar') return <span className="warn">⏳ POR FIRMAR<br /><span className="muted small u-tt-n">{g.pedido_por_nombre ? 'firma ' + g.pedido_por_nombre.split(' ')[0] : 'firma quien lo pide'}</span></span>
    if (e === 'en_papel') return <span className="warn">📄 FIRMA EN PAPEL<br /><span className="muted small u-tt-n">falta la hoja de {firmasEnPapelFaltan(g).map(l => String((l === 'solicitud' ? g.recipient : g.sender) || '').split(' ')[0]).filter(Boolean).join(' y ') || 'quien firma'}</span></span>
    return <span className="warn">⏳ {proyDe[g.project_id]?.expense_approval ? 'POR APROBAR' : 'SOLICITADO'}{proyDe[g.project_id]?.expense_approval && <><br /><span className="muted small u-tt-n">firma la socia</span></>}</span>
  }
  const doc = (url, titulo, nota) => url
    ? <><button className="link-btn" onClick={() => setVerDoc({ url, titulo })}>VER</button>{nota && <div className="muted small u-tt-n">{nota}</div>}</>
    : null
  const docConstancia = g => <>
    <button className="link-btn" onClick={() => setPrt({ lista: [g] })}>🖨 imprimir</button>
    {g.request_doc_url && <> · {doc(g.request_doc_url, 'Constancia firmada · ' + numeroGasto(g))}</>}
    {hojaLista(g) && <div className="u-mt-4">{botonHoja(g)}</div>}
  </>
  // SUBIR LO QUE FALTA (sql/147, 14 oct): el RH o la factura (o uno más) y el voucher de un
  // gasto ya pagado que no lo tiene. Nunca reemplaza ni borra: eso es del superusuario.
  async function subirDoc(g, file, campo) {
    const nota = await pedir(campo === 'receipt_url' ? 'N° del RH o de la factura (opcional, ej.: E001-9):' : 'Nota del voucher (opcional, ej.: BCP · OP 123456):', { valor: '', ayudaMouse: 'Dato opcional que acompaña al archivo: el N° del RH o factura (ej. E001-9) o el banco y N° de operación del voucher. Se guarda en mayúsculas.' })
    if (nota === null) return
    try {
      const url = await upload((campo === 'receipt_url' ? 'gastos/rh/' : 'gastos/sustentos/') + g.id, file)
      const { error } = await supabase.rpc('facturacion_subir_doc_gasto', { p_eid: g.id, p_campo: campo, p_url: url, p_nota: nota.trim().toUpperCase() || null })
      if (error) throw new Error(/facturacion_subir_doc_gasto/.test(error.message) ? 'Falta correr sql/147 en el servidor.' : error.message)
      setMsg({ ok: true, t: (campo === 'receipt_url' ? 'RH / FACTURA SUBIDO · ' : 'VOUCHER SUBIDO · ') + numeroGasto(g) })
      savedFx(); cargar()
    } catch (e) { setMsg({ ok: false, t: e.message || String(e) }) }
  }
  const subirBtn = (g, campo, texto, cls) => (
    <label className={'upload-btn ' + (cls || '')} style={{ fontSize: 12 }}
      data-ayuda={campo === 'receipt_url'
        ? 'Sube el RH o la factura de quien recibió el dinero (foto o PDF). Te pide el N° del comprobante, opcional (ej. E001-9). Se agrega sin borrar lo ya subido.'
        : 'Sube el voucher del pago de este gasto ya pagado (foto o PDF). Te pide una nota opcional, ej. BCP · OP 123456.'}>{texto}
      <input type="file" accept="image/*,.pdf" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) subirDoc(g, f, campo) }} />
    </label>
  )
  const extrasRH = g => (Array.isArray(g.receipt_docs) ? g.receipt_docs : [])
  // ANEXOS (sql/234): opcionales; sin el SQL corrido el gasto no trae la columna y no sale
  const chipAnexos = g => 'anexos' in g && <AnexosChip g={g} puedeAgregar onClick={() => setAnexosId(g.id)} />
  const docRH = g => g.receipt_url ? <>
      {doc(g.receipt_url, 'RH / factura · ' + numeroGasto(g), g.receipt_note)}
      {extrasRH(g).map((d, i) => <div key={i} className="small"><button className="link-btn" onClick={() => setVerDoc({ url: d.url, titulo: 'RH ' + (i + 2) + ' · ' + numeroGasto(g) })}>VER RH {i + 2}</button>{d.note && <span className="muted"> {d.note}</span>}</div>)}
      {!g.rejected_at && extrasRH(g).length < 7 && <div>{subirBtn(g, 'receipt_url', '+ otro')}</div>}
    </>
    : g.rejected_at ? <span className="muted small">—</span>
    : <>{g.receipt_na && <div className="muted small">no aplica</div>}{subirBtn(g, 'receipt_url', '⬆ subir', estadoGasto(g) === 'confirmado' && !g.receipt_na ? 'warn' : '')}</>
  // el voucher: el del pago pendiente va por el botón de pago (queda PAGADO); el de un gasto
  // ya pagado que no lo tiene, se sube aquí; sin las dos firmas, nada (sql/147)
  const docVoucher = g => {
    if (g.voucher_url) return <>{doc(g.voucher_url, 'Voucher del pago · ' + numeroGasto(g), g.voucher_note)}{porPagar(g) && <div className="u-mt-4">{botonPago(g)}</div>}</>
    if (porPagar(g)) return botonPago(g)
    if (estadoGasto(g) === 'confirmado') return <>{g.voucher_na && <div className="muted small">no aplica</div>}{subirBtn(g, 'voucher_url', '⬆ subir', g.voucher_na ? '' : 'warn')}</>
    if (g.rejected_at) return <span className="muted small">—</span>
    return <span className="muted small u-tt-n">{proyDe[g.project_id]?.expense_approval ? 'después de las dos firmas' : '—'}</span>
  }
  const docRepo = g => g.reposicion
    ? <>{doc(g.reposicion.voucher_url, 'Reposición a ' + g.reposicion.persona)}<div className="muted small u-tt-n">a {g.reposicion.persona} · {fechaPe(g.reposicion.fecha)}</div></>
    : g.adelanto_por && !g.rejected_at ? <span className="warn small">falta reponer a {g.adelanto_por.split(' ')[0]}</span> : <span className="muted small">—</span>
  const nombreProy = g => proyDe[g.project_id]?.name || ''
  const abrirFicha = g => <button className="link-btn" title="Ver todo de este gasto" onClick={() => setFicha(g)}><b>{numeroGasto(g)}</b></button>

  function imprimirLista() {
    if (filtrada.length > MAX_LOTE) { setMsg({ ok: false, t: 'Son ' + filtrada.length + ' constancias: busca o filtra por fecha (máximo ' + MAX_LOTE + ' de una vez).' }); return }
    setPrt({ lista: filtrada })
  }

  // EXCEL (16 nov): baja lo que está viendo, con el proyecto, el estado y la búsqueda puestos
  async function excel() {
    if (!filtrada.length) return
    const sinIcono = t => String(t || '').replace(/^[^\p{L}]+/u, '')
    const filtro = [
      proy !== 'todos' && proyDe[proy]?.name,
      fest !== 'todos' && sinIcono(ESTADOS.find(e => e[0] === fest)?.[1]),
      f.tipos.map(k => sinIcono(nombreTipo(k))).join(' + '),
      f.q.trim() && 'búsqueda "' + f.q.trim() + '"',
      f.motivo && sinIcono(MOTIVOS.find(m => m.k === f.motivo)?.t || 'otros'),
      (f.desde || f.hasta) && 'del ' + (f.desde ? fechaPe(f.desde) : 'inicio') + ' al ' + (f.hasta ? fechaPe(f.hasta) : 'hoy'),
    ].filter(Boolean).join(' · ')
    setBajando(true)
    try {
      const r = await descargarExcelGastos(filtrada, { proyDe, usuario: profile?.full_name || '', filtro })
      setMsg({ ok: true, t: 'EXCEL DESCARGADO: ' + r.gastos + ' gasto' + (r.gastos === 1 ? '' : 's') + (r.faltan ? ' · ' + r.faltan + ' pagado' + (r.faltan === 1 ? '' : 's') + ' sin RH o sin voucher' : '') })
    } catch (e) { setMsg({ ok: false, t: 'No se pudo armar el Excel: ' + (e.message || e) }) }
    setBajando(false)
  }

  return (
    <>
      <div className="toolbar"><h1 className="u-m0 u-f1">Gastos</h1></div>
      <p className="muted small" style={{ margin: '-.4rem 0 .8rem', textTransform: 'none' }}>
        Todos los gastos de tus proyectos, también los anteriores. Toca el <b>N° de la solicitud</b> para ver todo el gasto.
        Cuando la socia ya aprobó y pagó un gasto, súbele el voucher del pago: el gasto queda <b>pagado</b>.
      </p>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}

      {/* LO QUE LE TOCA: los pagos que esperan su voucher, arriba y con su botón */}
      {listaPorPagar.length > 0 && (
        <div className="glass form-card u-mxw-n">
          <p className="u-m-008"><b>💸 FALTA SUBIR O CONFIRMAR EL VOUCHER ({listaPorPagar.length})</b>
            <span className="muted small u-tt-n"> — aprobados por la socia, esperan el voucher del pago (o confirmar el que ya está)</span></p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: esCelular ? 14 : 8 }}>
            {listaPorPagar.slice(0, 10).map(g => (
              <div key={g.id} style={{ display: 'flex', gap: esCelular ? 6 : 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ minWidth: 90 }}>{abrirFicha(g)}</span>
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{soles(g.amount)}</b>
                <span className="muted small" style={{ textTransform: 'none', flexBasis: esCelular ? '100%' : undefined }}>
                  {proyectos.length > 1 ? nombreProy(g) + ' · ' : ''}{g.recipient || '—'} · {(g.description || g.type || '').slice(0, 60)}
                </span>
                {botonPago(g, esCelular ? { width: '100%', padding: '.8rem' } : { fontSize: 12, marginLeft: 'auto', whiteSpace: 'nowrap' })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* LAS HOJAS FIRMADAS A MANO QUE FALTA SUBIR (sql/183) */}
      {listaHojas.length > 0 && (
        <div className="glass form-card u-mxw-n">
          <p className="u-m-008"><b>📄 HOJAS FIRMADAS POR SUBIR ({listaHojas.length})</b>
            <span className="muted small u-tt-n"> — se imprime la constancia, se firma a mano y se sube la foto: eso cuenta como la firma</span></p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: esCelular ? 14 : 8 }}>
            {listaHojas.slice(0, 10).map(g => (
              <div key={g.id} style={{ display: 'flex', gap: esCelular ? 6 : 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ minWidth: 90 }}>{abrirFicha(g)}</span>
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{soles(g.amount)}</b>
                <span className="muted small" style={{ textTransform: 'none', flexBasis: esCelular ? '100%' : undefined }}>
                  {proyectos.length > 1 ? nombreProy(g) + ' · ' : ''}firma a mano: {firmasEnPapelFaltan(g).map(l => l === 'solicitud' ? g.recipient : g.sender).filter(Boolean).join(' y ') || '—'}
                </span>
                <span style={{ marginLeft: esCelular ? 0 : 'auto', display: 'flex', gap: 6, width: esCelular ? '100%' : undefined }}>
                  <button className="btn-ghost" style={{ fontSize: 12, flex: esCelular ? 1 : undefined }} onClick={() => setPrt({ lista: [g] })}>🖨 Imprimir</button>
                  {botonHoja(g, { fontSize: 12, whiteSpace: 'nowrap', flex: esCelular ? 1 : undefined })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="toolbar">
        {proyectos.length > 1 && (
          <select value={proy} onChange={e => setProy(e.target.value)}
            data-ayuda="Filtra los gastos por proyecto. Con “todos mis proyectos” ves los gastos de todos los proyectos que tienes asignados.">
            <option value="todos">TODOS MIS PROYECTOS</option>
            {proyectos.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <select value={fest} onChange={e => setFest(e.target.value)}
          data-ayuda="Filtra por en qué va cada gasto: sin pagar, por pagar (falta el voucher), por firmar, por aprobar, hoja en papel por subir, pagados, pagados sin RH o rechazados.">
          {ESTADOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        {filtrada.length > 0 && <button className="btn-ghost" onClick={imprimirLista}>🖨 Imprimir {filtrada.length === 1 ? 'esta' : 'las ' + filtrada.length}</button>}
        {filtrada.length > 0 && <button className="btn-primary" disabled={bajando} onClick={excel}
          title="Baja en Excel los gastos que estás viendo: resumen por proyecto, tipo y mes; cada gasto con sus datos y montos; y los pagados sin RH o sin voucher (los documentos se ven solo en el sistema)">
          {bajando ? 'Armando…' : '📥 Excel (' + filtrada.length + ')'}</button>}
      </div>
      <BuscadorGastos base={porEstado} f={f} setF={setF} />

      {datos === null && <p className="muted">Cargando…</p>}
      {datos && (
        <p className="hint">
          {filtrada.length} gasto{filtrada.length === 1 ? '' : 's'} | TOTAL: <b>{soles(suma(filtrada))}</b>
          {resumen.map(([c, t, l]) => <span key={t} className={c}> | {t}: {soles(suma(l))} ({l.length})</span>)}
        </p>
      )}
      {datos && !filtrada.length && <p className="muted">No hay gastos con esta búsqueda.</p>}

      {!!filtrada.length && (esCelular ? (
        <div className="gastos-cards">
          {pag.pagina.map(g => (
            <div key={g.id} className="glass gasto-card">
              <div className="gc-top">{abrirFicha(g)}<span className="muted small">{fechaPe(g.issue_date || g.reception_date)}</span></div>
              {proyectos.length > 1 && <div className="muted small">{nombreProy(g)}</div>}
              <div>{estadoDe(g)}</div>
              <div className="gc-monto">{soles(g.amount)}</div>
              <div><b>{g.recipient || '—'}</b></div>
              <div className="muted small gc-motivo">{g.description || g.type}</div>
              <div className="gc-docs">
                <div className="gc-doc"><span className="muted">Constancia</span><span>{docConstancia(g)}</span></div>
                <div className="gc-doc"><span className="muted">RH / factura</span><span>{docRH(g)}</span></div>
                <div className="gc-doc"><span className="muted">Voucher del pago</span><span>{docVoucher(g)}</span></div>
                <div className="gc-doc"><span className="muted">Reposición</span><span>{docRepo(g)}</span></div>
                {'anexos' in g && <div className="gc-doc"><span className="muted">Anexos</span><span>{chipAnexos(g)}</span></div>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="glass table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Fecha</th>{proyectos.length > 1 && proy === 'todos' && <th>Proyecto</th>}<th>Estado</th><th>Tipo</th><th>Receptor · motivo</th><th className="u-ta-r">Monto</th><th>Constancia</th><th>RH / factura</th><th>Voucher del pago</th><th>Reposición</th></tr></thead>
            <tbody>
              {pag.pagina.map(g => (
                <tr key={g.id}>
                  <td>{abrirFicha(g)}</td>
                  <td className="u-nw">{fechaPe(g.issue_date || g.reception_date)}</td>
                  {proyectos.length > 1 && proy === 'todos' && <td className="small">{nombreProy(g)}</td>}
                  <td>{estadoDe(g)}</td>
                  <td className="small">{g.type}</td>
                  <td title={g.description}>{g.recipient || '—'}<div className="muted small u-tt-n">{(g.description || '').slice(0, 60)}</div></td>
                  <td className="u-ta-r u-nw"><b>{soles(g.amount)}</b></td>
                  <td>{docConstancia(g)}<div>{chipAnexos(g)}</div></td>
                  <td>{docRH(g)}</td>
                  <td>{docVoucher(g)}</td>
                  <td>{docRepo(g)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <Paginador {...pag} />

      {ficha && <FichaGasto g={ficha} proyecto={proyDe[ficha.project_id]} onCerrar={() => setFicha(null)}
        onImprimir={g => { setFicha(null); setPrt({ lista: [g] }) }} />}

      {/* IMPRIMIR: una constancia o la lista entera, cada una en su hoja */}
      {prt && (
        <div className="modal-bg" onClick={() => setPrt(null)}>
          <div className="glass modal print-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-head no-print">
              <h2>{prt.lista.length === 1 ? 'Constancia — ' + (prt.lista[0].recipient || numeroGasto(prt.lista[0])) : prt.lista.length + ' constancias (una por hoja)'}</h2>
              <button className="btn-primary" onClick={() => window.print()}>Imprimir / PDF</button>
              <button className="btn-ghost" onClick={() => setPrt(null)}>&#10005;</button>
            </div>
            <div className="print-area">
              {prt.lista.map(g => (
                <div key={g.id} className="contract hoja-gasto">
                  <HojaConstancia g={g} proyecto={proyDe[g.project_id]} verif={verifDe(g)} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {pagar && (
        <RegistrarPago gasto={pagar} proyecto={proyDe[pagar.project_id]} urlInicial={pagar.voucher_url || null}
          onCerrar={() => setPagar(null)}
          onHecho={t => { setPagar(null); setMsg({ ok: true, t }); savedFx(); cargar() }} />
      )}

      {hoja && (
        <SubirHojaFirmada gasto={hoja} onCerrar={() => setHoja(null)}
          onImprimir={g => { setHoja(null); setPrt({ lista: [g] }) }}
          onHecho={t => { setHoja(null); setMsg({ ok: true, t }); savedFx(); cargar() }} />
      )}

      {anexosId && (datos?.gastos || []).find(x => x.id === anexosId) && (
        <AnexosGasto g={datos.gastos.find(x => x.id === anexosId)} numero={numeroGasto(datos.gastos.find(x => x.id === anexosId))}
          puedeAgregar puedeQuitarTodo={false} miId={profile?.id}
          onCerrar={() => setAnexosId(null)} onCambio={cargar} />
      )}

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
