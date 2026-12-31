import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { useMsg, savedFx } from '../lib/saveFx'
import { avisar, pedir } from '../lib/dialogos'
import { useEsCelular } from '../lib/useEsCelular'
import CorreccionesProspecto, { corregir, EditorNota, TIPOS_NOTA, useLibre } from '../components/CorreccionesProspecto'

// PROSPECTOS (10 nov 2026, pedido del dueño): el panel de seguimiento del VENDEDOR.
// Cada vendedor (rol 'asesor') ve SOLO los leads que tiene asignados: sus números, sus
// notas, en qué va cada uno y cuándo le toca volver a contactarlo. Lo hace valer la
// base (sql/190), no esta pantalla. El resto del equipo ve todos; el superusuario, el
// administrador y el operador además los reparten.
// Los datos son la tabla `leads` de siempre (la que llena el bot) y `lead_activities`.

const ESTADOS = [
  ['nuevo', 'Nuevo', '#7ba7f7'],
  ['contactado', 'Contactado', '#56c7d6'],
  ['interesado', 'Interesado', '#e0b34c'],
  ['visita_agendada', 'Visita', '#b792e8'],
  ['negociacion', 'Negociación', '#f0a35c'],
  ['ganado', 'Ganado', '#6fdd9b'],
  ['perdido', 'Perdido', '#9daab6'],
]
const EST = Object.fromEntries(ESTADOS.map(([v, t, c]) => [v, { t, c }]))
const TEMPS = [['frio', '❄️ Frío', '#7ba7f7'], ['tibio', '🌤️ Tibio', '#e0b34c'], ['caliente', '🔥 Caliente', '#f2785c']]
const TEMP = Object.fromEntries(TEMPS.map(([v, t, c]) => [v, { t, c }]))
// C1 (28 nov 2026, sql/250): la lista completa de orígenes que pidió gerencia
const ORIGENES = [['ads', 'Anuncio'], ['red_social', 'Red social'], ['web', 'Página web'], ['whatsapp', 'WhatsApp'], ['letrero', 'Letrero'], ['volanteo', 'Volanteo'],
  ['perifoneo', 'Perifoneo'], ['radio', 'Radio'], ['activacion', 'Activación'], ['convenio', 'Convenio'], ['referido', 'Referido'], ['lista_espera', 'Lista de espera'],
  ['feria', 'Feria'], ['walk_in', 'Vino a la oficina'], ['otro', 'Otro']]
const ORIGEN = Object.fromEntries(ORIGENES)
// C3: qué tipo de contacto es el siguiente paso (la llamada o videollamada lleva hora pactada)
const TIPOS_PASO = [['llamada', '📞 Llamada'], ['videollamada', '🎥 Videollamada'], ['whatsapp', '💬 WhatsApp'], ['visita', '🚗 Visita'], ['otro', '• Otro']]
const ICONO_PASO = Object.fromEntries(TIPOS_PASO.map(([v, t]) => [v, t.split(' ')[0]]))
const ICONO_NOTA = { nota: '📝', llamada: '📞', whatsapp: '💬', visita: '🚗', sistema: '⚙️' }
const ABIERTOS = ['nuevo', 'contactado', 'interesado', 'visita_agendada', 'negociacion']

const COLS = 'id, full_name, phone, phone2, source, status, temperature, project_id, assigned_to, interes, budget_estimate, next_action, next_action_date, next_action_time, lost_reason, ultimo_contacto_at, asignado_at, created_at, client_id'
  + ', nombre_whatsapp, nombre_confirmado, ciudad, bono_vivienda, filtrado_at, proyectos_interes, next_action_tipo, intentos_sin_respuesta, cierre_motivo'
const PAGINA = typeof window !== 'undefined' && window.innerWidth <= 760 ? 20 : 150   // en el celular cada uno es una tarjeta

const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const dig = s => String(s || '').replace(/\D/g, '')
const cel = s => { const d = dig(s); return d.length === 11 && d.startsWith('51') ? d.slice(2).replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : d }
const fecha = iso => iso ? new Date(String(iso).length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', timeZone: 'America/Lima' }) : ''
const fechaHora = iso => iso ? new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' }) : ''
const hace = iso => {
  if (!iso) return ''
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : 'hace ' + d + ' días'
}
const falta190 = e => /phone2|interes|ultimo_contacto_at|asignado_at|next_action_time|prospecto_crear|asignar_leads|vendedores_lista|schema cache/i.test(e?.message || '')
const FALTA = 'Falta correr sql/190 y sql/191 (vendedores y recordatorios) en la base.'
// "15:30:00" -> "3:30 p. m."
const hora12 = h => { if (!h) return ''; const [hh, mm] = String(h).split(':').map(Number); return ((hh % 12) || 12) + ':' + String(mm).padStart(2, '0') + (hh < 12 ? ' a. m.' : ' p. m.') }

// ¿qué le toca hoy a este prospecto? vencido · hoy · sin siguiente paso
function alerta(l, hoy) {
  if (!ABIERTOS.includes(l.status)) return null
  if (!l.next_action_date) return { t: 'Sin siguiente paso', c: 'var(--muted)', k: 'sin' }
  if (l.next_action_date < hoy) return { t: 'Vencido · ' + fecha(l.next_action_date), c: '#ff8e7a', k: 'vencido' }
  const h = l.next_action_time ? ' · ' + hora12(l.next_action_time) : ''
  if (l.next_action_date === hoy) return { t: 'Hoy' + h, c: '#e0b34c', k: 'hoy' }
  return { t: fecha(l.next_action_date) + h, c: 'var(--muted)', k: 'luego' }
}

export default function Prospectos() {
  const { role, profile, esJefe, soloFicha } = useAuth()
  const pedido = useLocation().state          // desde el inicio del vendedor: { nuevo } o { abrir: id }
  const { projects } = useProject()
  const irA = useNavigate()
  const celular = useEsCelular()
  const esVendedor = role === 'asesor'
  const puedeRegistrar = esVendedor || esJefe || role === 'secretary'
  const hoy = hoyISO()

  const [filas, setFilas] = useState(null)
  const [total, setTotal] = useState(0)
  const [limite, setLimite] = useState(PAGINA)
  const [error, setError] = useState('')
  const [msg, setMsg] = useMsg(null)
  const [fEstado, setFEstado] = useState('abiertos')   // abiertos | toca | todos | <estado>
  const [fProy, setFProy] = useState('')
  const [fVend, setFVend] = useState('')               // '' todos · 'ninguno' · id
  const [fTemp, setFTemp] = useState('')
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [vendedores, setVendedores] = useState([])
  const [resumen, setResumen] = useState(null)         // solo el vendedor: cuántos tiene en cada estado
  const [tablero, setTablero] = useState(null)         // el equipo: cómo va cada vendedor (sql/191)
  const [marcados, setMarcados] = useState([])
  const [darA, setDarA] = useState('')
  const [abierto, setAbierto] = useState(null)         // id del prospecto con la ficha abierta
  const [nuevo, setNuevo] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    if (!pedido) return
    if (pedido.abrir) setAbierto(pedido.abrir)
    if (pedido.nuevo) setNuevo({ source: 'referido', project_id: projects.length === 1 ? projects[0].id : '' })
    irA('/prospectos', { replace: true, state: null })      // al volver atrás o recargar no se abre otra vez
  }, [pedido])   // eslint-disable-line

  // el texto se busca medio segundo después de dejar de escribir
  useEffect(() => { const t = setTimeout(() => setBuscar(texto.trim()), 400); return () => clearTimeout(t) }, [texto])

  // los filtros de la pantalla (los usan la lista y el Excel)
  const filtrar = useCallback(q => {
    q = q.or('is_test.is.null,is_test.eq.false')
    if (soloFicha) q = q.eq('assigned_to', soloFicha)      // Modo vendedor: solo los suyos
    if (fEstado === 'abiertos') q = q.in('status', ABIERTOS)
    else if (fEstado === 'toca') q = q.in('status', ABIERTOS).lte('next_action_date', hoy)
    else if (fEstado === 'filtrar') q = q.in('status', ABIERTOS).is('filtrado_at', null).is('assigned_to', null)   // C2
    else if (fEstado === 'silencio') q = q.in('status', ABIERTOS).gte('intentos_sin_respuesta', 3)                 // C3
    else if (fEstado !== 'todos') q = q.eq('status', fEstado)
    // C2: también los que tienen ese proyecto entre los que les interesan
    if (fProy) q = q.or('project_id.eq.' + fProy + ',proyectos_interes.cs.{' + fProy + '}')
    if (fVend === 'ninguno') q = q.is('assigned_to', null)
    else if (fVend) q = q.eq('assigned_to', fVend)
    if (fTemp) q = q.eq('temperature', fTemp)
    if (buscar) {
      const limpio = buscar.replace(/[,()%*]/g, ' ').trim()
      const d = dig(limpio)
      if (d.length >= 3 && d.length === limpio.replace(/\s/g, '').length) q = q.or(`phone.ilike.%${d}%,phone2.ilike.%${d}%`)
      else if (limpio) q = q.ilike('full_name', '%' + limpio + '%')
    }
    return q
  }, [fEstado, fProy, fVend, fTemp, buscar, hoy, soloFicha])

  const cargar = useCallback(async () => {
    let q = filtrar(supabase.from('leads').select(COLS, { count: 'exact' }))
    // el vendedor: primero lo que toca antes; el jefe: lo más nuevo arriba
    q = esVendedor || fEstado === 'toca'
      ? q.order('next_action_date', { ascending: true, nullsFirst: false }).order('next_action_time', { ascending: true, nullsFirst: true }).order('created_at', { ascending: false })
      : q.order('created_at', { ascending: false })
    const { data, error, count } = await q.range(0, limite - 1)
    if (error) { setError(falta190(error) ? FALTA : error.message); setFilas([]); return }
    setError(''); setFilas(data || []); setTotal(count || 0)
  }, [filtrar, fEstado, limite, esVendedor])

  const cargarResumen = useCallback(async () => {
    if (!esVendedor) return
    let q = supabase.from('leads').select('status, next_action_date').or('is_test.is.null,is_test.eq.false')
    if (soloFicha) q = q.eq('assigned_to', soloFicha)
    const { data } = await q.limit(1000)
    if (!data) return
    const r = { abiertos: 0, toca: 0, sin: 0 }
    for (const l of data) {
      r[l.status] = (r[l.status] || 0) + 1
      if (ABIERTOS.includes(l.status)) {
        r.abiertos++
        if (!l.next_action_date) r.sin++
        else if (l.next_action_date <= hoy) r.toca++
      }
    }
    setResumen(r)
  }, [esVendedor, hoy, soloFicha])

  const cargarTablero = useCallback(() => {
    if (esVendedor || !role) return
    supabase.rpc('vendedores_tablero').then(({ data, error }) => { if (!error && data) setTablero(data) })
  }, [esVendedor, role])

  useEffect(() => { cargar() }, [cargar])
  useEffect(() => { cargarResumen() }, [cargarResumen])
  useEffect(() => { cargarTablero() }, [cargarTablero])
  useEffect(() => {
    if (esVendedor || !role) return
    supabase.rpc('vendedores_lista').then(({ data, error }) => { if (!error) setVendedores((data || []).filter(v => v.activo)) })
  }, [esVendedor, role])
  useEffect(() => { setMarcados([]) }, [fEstado, fProy, fVend, fTemp, buscar])

  // el menú del vendedor vuelve a contar los que le tocan (Layout)
  const refrescar = () => { cargar(); cargarResumen(); cargarTablero(); window.dispatchEvent(new Event('urbis-prospectos')) }
  const nomProy = id => projects.find(p => p.id === id)?.name || ''
  const vend = id => vendedores.find(v => v.id === id)
  const nomVend = id => { const v = vend(id); return v ? (v.usuario || v.full_name || v.code) : '' }

  // EXCEL (27 nov 2026): lo que está filtrado, completo (no solo la página cargada)
  const [bajando, setBajando] = useState(false)
  async function bajarExcel() {
    setBajando(true)
    try {
      const { traerTodos, excelProspectos } = await import('../lib/excelProspectos')
      const todos = await traerTodos(() => filtrar(supabase.from('leads').select(COLS)).order('created_at', { ascending: false }).order('id'))
      // todos los vendedores, también los inactivos: sus prospectos no deben salir "sin vendedor"
      const { data: vs } = await supabase.rpc('vendedores_lista')
      const nomV = id => { const v = (vs || []).find(x => x.id === id); return v ? (v.usuario || v.full_name || v.code) : '' }
      const partes = [
        fEstado === 'abiertos' ? 'En seguimiento' : fEstado === 'toca' ? 'Toca hoy o vencido' : fEstado === 'todos' ? 'Todos los estados' : EST[fEstado]?.t,
        fProy && nomProy(fProy), fVend === 'ninguno' ? 'Sin vendedor' : fVend && nomV(fVend), fTemp && TEMP[fTemp]?.t, buscar && 'Búsqueda: ' + buscar,
      ].filter(Boolean)
      await excelProspectos({ filas: todos, nomProy, nomVend: nomV, filtro: partes.join(' · ') })
      setMsg({ ok: true, t: `Excel listo: ${todos.length} prospectos.` })
    } catch (e) {
      setMsg({ ok: false, t: 'No se pudo armar el Excel: ' + (e.message || e) })
    } finally { setBajando(false) }
  }

  async function repartir() {
    if (!marcados.length || !darA) return
    setOcupado(true)
    const { data, error } = await supabase.rpc('asignar_leads', { p_ids: marcados, p_vendedor: darA === 'ninguno' ? null : darA })
    setOcupado(false)
    if (error) { setMsg({ ok: false, t: falta190(error) ? FALTA : error.message }); return }
    setMsg({ ok: true, t: darA === 'ninguno' ? `${data} prospectos quedaron sin vendedor` : `${data} prospectos asignados a ${nomVend(darA)}` })
    setMarcados([]); refrescar()
    supabase.rpc('vendedores_lista').then(({ data }) => data && setVendedores(data.filter(v => v.activo)))
  }

  const chips = [
    ['abiertos', 'En seguimiento', resumen?.abiertos],
    ['toca', '⏰ Toca hoy o está vencido', resumen?.toca],
    ...(!esVendedor ? [['filtrar', '🧹 Por filtrar']] : []),          // C2: pasan el filtro antes de los asesores
    ['silencio', '📵 No responden (3+ intentos)'],                      // C3
    ...ESTADOS.map(([v, t]) => [v, t, resumen?.[v]]),
    ['todos', 'Todos'],
  ]
  const todosMarcados = filas?.length > 0 && filas.every(l => marcados.includes(l.id))

  return (
    <>
      <div className="toolbar u-ai-c">
        <h1 className="u-m0 u-f1">{esVendedor ? 'Mis prospectos' : 'Prospectos'}</h1>
        <button type="button" className="btn-ghost" onClick={() => irA('/vendedor')}>🏷️ Precios y cuotas</button>
        {esJefe && <button type="button" className="btn-ghost" disabled={bajando} title="Baja a Excel los prospectos con el filtro que tienes puesto (todos, no solo los de la pantalla)" onClick={bajarExcel}>{bajando ? 'Armando…' : '📥 Excel'}</button>}
        {puedeRegistrar && <button type="button" className="btn-primary" onClick={() => setNuevo({ source: 'referido', project_id: fProy || (projects.length === 1 ? projects[0].id : '') })}>＋ Nuevo prospecto</button>}
      </div>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}
      {error && <p className="error">{error}</p>}

      {(esJefe || puedeRegistrar) && <CorreccionesProspecto esJefe={esJefe} onAbrir={setAbierto} onCambio={refrescar} />}

      {esVendedor && resumen && (
        <div className="pr-kpis">
          <button type="button" className={'glass pr-kpi' + (fEstado === 'toca' ? ' on' : '')} style={{ '--kc': '#e0b34c' }} onClick={() => setFEstado('toca')}>
            <b>{resumen.toca}</b><span>te tocan hoy o están vencidos</span>
          </button>
          <button type="button" className={'glass pr-kpi' + (fEstado === 'abiertos' ? ' on' : '')} style={{ '--kc': '#9ccb86' }} onClick={() => setFEstado('abiertos')}>
            <b>{resumen.abiertos}</b><span>en seguimiento</span>
          </button>
          <div className="glass pr-kpi" style={{ '--kc': resumen.sin ? '#ff8e7a' : '#9daab6' }}>
            <b>{resumen.sin}</b><span>sin siguiente paso</span>
          </div>
          <button type="button" className={'glass pr-kpi' + (fEstado === 'ganado' ? ' on' : '')} style={{ '--kc': '#6fdd9b' }} onClick={() => setFEstado('ganado')}>
            <b>{resumen.ganado || 0}</b><span>ganados</span>
          </button>
        </div>
      )}

      {!esVendedor && tablero && (
        <div className="pr-tablero">
          <button type="button" className={'glass pr-vend' + (fVend === 'ninguno' ? ' on' : '')} style={{ '--kc': tablero.sin_vendedor ? '#f08fb0' : '#9daab6' }}
            onClick={() => { setFVend(fVend === 'ninguno' ? '' : 'ninguno'); setFEstado('abiertos') }} title="Leads en seguimiento que todavía no tienen vendedor">
            <span className="pr-vend-n">Sin vendedor</span>
            <b>{tablero.sin_vendedor}</b>
            <span className="pr-vend-d">por repartir</span>
          </button>
          {tablero.vendedores.map(v => (
            <button key={v.id} type="button" className={'glass pr-vend' + (fVend === v.id ? ' on' : '')} style={{ '--kc': v.vencidos ? '#ff8e7a' : '#9ccb86' }}
              onClick={() => { setFVend(fVend === v.id ? '' : v.id); setFEstado('abiertos') }}>
              <span className="pr-vend-n">{v.nombre}{!v.con_usuario && ' (sin usuario)'}</span>
              <b>{v.abiertos}</b>
              <span className="pr-vend-d">
                {v.hoy > 0 && <i style={{ color: '#e0b34c' }}>{v.hoy} hoy</i>}
                {v.vencidos > 0 && <i style={{ color: '#ff8e7a' }}>{v.vencidos} {v.vencidos === 1 ? 'vencido' : 'vencidos'}</i>}
                {v.sin_contactar > 0 && <i style={{ color: '#7ba7f7' }}>{v.sin_contactar} sin contactar</i>}
                {v.sin_paso > 0 && <i>{v.sin_paso} sin siguiente paso</i>}
                {!v.hoy && !v.vencidos && !v.sin_contactar && !v.sin_paso && <i>{v.abiertos ? 'al día' : 'sin prospectos'}</i>}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="pr-chips">
        {chips.map(([v, t, n]) => (
          <button key={v} type="button" className={'chip' + (fEstado === v ? ' on' : '')} onClick={() => { setFEstado(v); setLimite(PAGINA) }}>
            {EST[v] && <span className="dot" style={{ '--dot': EST[v].c }} />}{t}{n != null ? ' · ' + n : ''}
          </button>
        ))}
      </div>

      <div className="pv-ctrl glass">
        <label style={{ flex: '1 1 220px' }}>Buscar
          <input data-ayuda="Escribe parte del nombre o del celular. Si escribes solo números (3 o más) busca en el celular y en el otro celular; si no, busca en el nombre. Busca solo al dejar de escribir." className="u-w-100" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Nombre o celular" />
        </label>
        {projects.length > 1 && (
          <label>Proyecto
            <select data-ayuda="Muestra solo los prospectos de ese proyecto, incluidos los que lo tienen en “También le interesa”. “Todos” quita el filtro. El Excel también sale con este filtro." style={{ width: 170 }} value={fProy} onChange={e => setFProy(e.target.value)}>
              <option value="">Todos</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label>Temperatura
          <select data-ayuda="Filtra por qué tan interesado está el prospecto: frío, tibio o caliente. “Todas” muestra todos, incluso los que no tienen temperatura puesta." value={fTemp} onChange={e => setFTemp(e.target.value)}>
            <option value="">Todas</option>
            {TEMPS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        {!esVendedor && (
          <label>Vendedor
            <select data-ayuda="Muestra solo los prospectos asignados a ese vendedor (entre paréntesis, cuántos lleva en seguimiento). “Sin vendedor” muestra los que faltan repartir." style={{ width: 190 }} value={fVend} onChange={e => setFVend(e.target.value)}>
              <option value="">Todos</option>
              <option value="ninguno">— Sin vendedor —</option>
              {vendedores.map(v => <option key={v.id} value={v.id}>{v.usuario || v.full_name} ({v.abiertos})</option>)}
            </select>
          </label>
        )}
      </div>

      {esJefe && marcados.length > 0 && (
        <div className="glass pr-repartir">
          <b>{marcados.length} {marcados.length === 1 ? 'marcado' : 'marcados'}</b>
          <select data-ayuda="Elige a qué vendedor pasarle los prospectos marcados y pulsa Asignar. “Dejar sin vendedor” se los quita. “Lleva” es cuántos tiene en seguimiento ahora." value={darA} onChange={e => setDarA(e.target.value)}>
            <option value="">Asignar a…</option>
            {vendedores.map(v => <option key={v.id} value={v.id}>{v.usuario || v.full_name}{v.profile_id ? '' : ' (sin usuario)'} · lleva {v.abiertos}</option>)}
            <option value="ninguno">— Dejar sin vendedor —</option>
          </select>
          <button type="button" className="btn-primary" disabled={!darA || ocupado} onClick={repartir}>{ocupado ? 'Asignando…' : 'Asignar'}</button>
          <button type="button" className="btn-ghost" onClick={() => setMarcados([])}>Quitar marcas</button>
          {!vendedores.some(v => v.profile_id) && <span className="muted small">Ningún vendedor tiene usuario todavía: créalo en Usuarios con el rol VENDEDOR.</span>}
        </div>
      )}

      {filas === null ? <p className="muted">Cargando…</p>
        : !filas.length ? (
          <div className="glass" style={{ padding: '1.4rem' }}>
            <p className="muted u-m0">
              {esVendedor && fEstado === 'abiertos' && !buscar
                ? 'Todavía no tienes prospectos. Registra el primero con "Nuevo prospecto", o espera a que te asignen los que entran por WhatsApp.'
                : 'No hay prospectos con ese filtro.'}
            </p>
          </div>
        )
        : celular ? (
          <div className="pr-cards">
            {filas.map(l => {
              const a = alerta(l, hoy)
              return (
                <div key={l.id} role="button" tabIndex={0} className={'glass pr-card' + (marcados.includes(l.id) ? ' marcado' : '')} style={{ '--ec': EST[l.status]?.c }} onClick={() => setAbierto(l.id)}>
                  {esJefe && <input type="checkbox" className="pr-card-chk" checked={marcados.includes(l.id)} data-ayuda="Márcalo para asignarlo a un vendedor junto con los demás marcados; arriba aparece la barra para elegir a quién." onClick={e => e.stopPropagation()}
                    onChange={e => setMarcados(m => e.target.checked ? [...m, l.id] : m.filter(x => x !== l.id))} />}
                  <span className="pr-card-n">{l.full_name}{!l.nombre_confirmado && <span className="muted small" title="Nombre de WhatsApp, falta confirmar el real"> (WhatsApp)</span>}</span>
                  <span className="pr-card-e">{EST[l.status]?.t}{l.temperature && l.temperature !== 'frio' ? ' · ' + TEMP[l.temperature].t : ''}{l.intentos_sin_respuesta > 0 ? ' · 📵×' + l.intentos_sin_respuesta : ''}{!l.filtrado_at && !l.assigned_to && !esVendedor ? ' · 🧹' : ''}</span>
                  <span className="muted small">{cel(l.phone)}{nomProy(l.project_id) ? ' · ' + nomProy(l.project_id) : ''}</span>
                  {l.next_action && <span className="pr-card-a">{l.next_action}</span>}
                  {a && <span className="small" style={{ color: a.c, fontWeight: 600 }}>{a.k === 'luego' ? 'Próximo: ' : ''}{a.t}</span>}
                  {!esVendedor && <span className="muted small">{l.assigned_to ? '👤 ' + nomVend(l.assigned_to) : 'Sin vendedor'}</span>}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="glass table-wrap">
            <table>
              <thead><tr>
                {esJefe && <th style={{ width: 28 }}><input type="checkbox" checked={todosMarcados} data-ayuda="Marca o desmarca todos los prospectos que se ven en la lista, para asignarlos de una vez a un vendedor."
                  onChange={e => setMarcados(e.target.checked ? filas.map(l => l.id) : [])} /></th>}
                <th>Prospecto</th><th>Celular</th><th>Proyecto</th><th>Estado</th><th>Siguiente paso</th><th>Último contacto</th>
                {!esVendedor && <th>Vendedor</th>}
              </tr></thead>
              <tbody>
                {filas.map(l => {
                  const a = alerta(l, hoy)
                  return (
                    <tr key={l.id} className="pr-fila" onClick={() => setAbierto(l.id)}>
                      {esJefe && <td onClick={e => e.stopPropagation()}><input data-ayuda="Márcalo para asignarlo a un vendedor junto con los demás marcados; arriba aparece la barra para elegir a quién." type="checkbox" checked={marcados.includes(l.id)}
                        onChange={e => setMarcados(m => e.target.checked ? [...m, l.id] : m.filter(x => x !== l.id))} /></td>}
                      <td><b>{l.full_name}</b>{!l.nombre_confirmado && <span className="muted small" title="Nombre de WhatsApp, falta confirmar el real"> (WhatsApp)</span>}
                        {(l.intentos_sin_respuesta > 0 || (!l.filtrado_at && !l.assigned_to && !esVendedor)) && <div className="small">{l.intentos_sin_respuesta > 0 && <span style={{ color: '#ff8e7a' }}>📵 {l.intentos_sin_respuesta} sin respuesta </span>}{!l.filtrado_at && !l.assigned_to && !esVendedor && <span className="muted">🧹 por filtrar</span>}</div>}
                        {l.interes && <div className="muted small">{l.interes}</div>}</td>
                      <td className="u-nw">{cel(l.phone)}{l.phone2 && <div className="muted small">{cel(l.phone2)}</div>}</td>
                      <td>{nomProy(l.project_id) || <span className="muted">—</span>}</td>
                      <td className="u-nw">
                        <span className="pr-est" style={{ '--ec': EST[l.status]?.c }}>{EST[l.status]?.t || l.status}</span>
                        {l.temperature && l.temperature !== 'frio' && <span title={TEMP[l.temperature].t}> {TEMP[l.temperature].t.split(' ')[0]}</span>}
                      </td>
                      <td>
                        {l.next_action && <div>{l.next_action_tipo ? ICONO_PASO[l.next_action_tipo] + ' ' : ''}{l.next_action}</div>}
                        {a && <span className="small" style={{ color: a.c, fontWeight: a.k === 'luego' ? 400 : 700 }}>{a.t}</span>}
                        {l.status === 'perdido' && l.lost_reason && <span className="muted small">{l.lost_reason}</span>}
                      </td>
                      <td className="muted small u-nw">{l.ultimo_contacto_at ? hace(l.ultimo_contacto_at) : 'nunca'}</td>
                      {!esVendedor && <td>{l.assigned_to ? nomVend(l.assigned_to) || '…' : <span className="muted">Sin vendedor</span>}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      {filas && filas.length > 0 && (
        <p className="muted small" style={{ marginTop: '.6rem' }}>
          {filas.length < total ? `Se ven ${filas.length} de ${total}. ` : `${total} ${total === 1 ? 'prospecto' : 'prospectos'}. `}
          {filas.length < total && <button type="button" className="link-btn" onClick={() => setLimite(n => n + PAGINA)}>Ver más</button>}
        </p>
      )}

      {abierto && <Ficha id={abierto} onCerrar={() => setAbierto(null)} onCambio={refrescar}
        projects={projects} vendedores={vendedores} esVendedor={esVendedor} esJefe={esJefe} soloVer={role === 'manager'} profile={profile} />}
      {nuevo && <Nuevo datos={nuevo} projects={projects} vendedores={vendedores} esVendedor={esVendedor}
        onCerrar={() => setNuevo(null)} onListo={id => { setNuevo(null); refrescar(); setAbierto(id) }} />}
    </>
  )
}

// ---------------------------------------------------------------------------
// REGISTRAR UN PROSPECTO: la base avisa si el número ya está en el sistema
// ---------------------------------------------------------------------------
function Nuevo({ datos, projects, vendedores, esVendedor, onCerrar, onListo }) {
  const { soloFicha, miFicha } = useAuth()
  const [f, setF] = useState(datos)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))

  async function guardar(e) {
    e.preventDefault()
    if (soloFicha && !miFicha) { setAviso('Tu usuario todavía no está unido a una ficha de vendedor. Pídeselo al superusuario.'); return }
    setAviso(''); setOcupado(true)
    const { data, error } = await supabase.rpc('prospecto_crear', {
      p_nombre: f.nombre || '', p_phone: f.phone || '', p_phone2: f.phone2 || null, p_project: f.project_id || null,
      p_source: f.source || 'otro', p_interes: f.interes || null, p_nota: f.nota || null, p_vendedor: soloFicha ? miFicha : f.vendedor || null,
    })
    setOcupado(false)
    if (error) { setAviso(falta190(error) && !/dígitos|nombre|proyecto|vendedor/i.test(error.message) ? FALTA : error.message); return }
    if (data?.ok) {
      if (data.ya_estaba) await avisar('Ese número ya estaba entre ' + (esVendedor ? 'tus prospectos' : 'los prospectos') + ': se abre su ficha.')
      else savedFx()
      onListo(data.id); return
    }
    setAviso(data?.motivo === 'otro_vendedor'
      ? `Ese número ya lo atiende ${data.vendedor || 'otro vendedor'} (${data.nombre}). Manda quien lo registró primero.`
      : data?.motivo === 'sin_asignar'
        ? `Ese número ya escribió a la empresa (${data.nombre}) y todavía no tiene vendedor. Pide que te lo asignen.`
        : 'No se pudo registrar.')
  }

  return (
    <div className="modal-bg" onClick={onCerrar}>
      <form className="glass modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()} onSubmit={guardar}>
        <div className="modal-head"><h2>Nuevo prospecto</h2><button type="button" className="btn-ghost" onClick={onCerrar}>✕</button></div>
        <div className="form-grid">
          <label>Nombre <input data-ayuda="Nombre y apellido del prospecto (obligatorio). Es como aparecerá en la lista y en su ficha." value={f.nombre || ''} onChange={e => set('nombre', e.target.value)} required autoFocus /></label>
          <label>Celular <input data-ayuda="Su celular de 9 dígitos, sin +51 (obligatorio). Si ese número ya está en el sistema, te abre la ficha que ya existe o te dice qué vendedor lo atiende." inputMode="numeric" value={f.phone || ''} onChange={e => set('phone', e.target.value)} placeholder="9 dígitos" required /></label>
          <label>Otro celular (opcional) <input data-ayuda="Opcional: un segundo número del prospecto (9 dígitos). La búsqueda también lo encuentra por este número." inputMode="numeric" value={f.phone2 || ''} onChange={e => set('phone2', e.target.value)} /></label>
          <label>Proyecto
            <select data-ayuda="El proyecto que le interesa. Deja “Aún no sabe” si todavía no lo decide; puedes cambiarlo después en su ficha." value={f.project_id || ''} onChange={e => set('project_id', e.target.value)}>
              <option value="">— Aún no sabe —</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>¿De dónde salió?
            <select data-ayuda="Por dónde llegó el prospecto (anuncio, letrero, referido, feria, vino a la oficina…). Sirve para medir qué canal trae más clientes." value={f.source} onChange={e => set('source', e.target.value)}>
              {ORIGENES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label>Qué le interesa <input data-ayuda="Qué busca el prospecto: tipo de lote, ubicación, cuánto puede pagar al mes. Se ve debajo de su nombre en la lista." value={f.interes || ''} onChange={e => set('interes', e.target.value)} placeholder="Lote en esquina, hasta S/ 300 al mes…" /></label>
          {!esVendedor && (
            <label>Vendedor
              <select data-ayuda="A qué vendedor se le asigna desde ya. Si lo dejas “Sin vendedor por ahora”, queda en la lista para repartirlo después." value={f.vendedor || ''} onChange={e => set('vendedor', e.target.value)}>
                <option value="">— Sin vendedor por ahora —</option>
                {vendedores.map(v => <option key={v.id} value={v.id}>{v.usuario || v.full_name}</option>)}
              </select>
            </label>
          )}
        </div>
        <label style={{ display: 'block', marginTop: '.9rem' }}>Primera nota (opcional)
          <textarea data-ayuda="Opcional: lo que conversaste o lo que quedó pendiente. Se guarda como la primera nota de su historial." className="u-w-100 u-tt-n" rows={2} value={f.nota || ''} onChange={e => set('nota', e.target.value)} />
        </label>
        {aviso && <p className="error u-tt-n">{aviso}</p>}
        <div className="modal-pie" style={{ display: 'flex', gap: 8 }}>
          <button className="btn-primary" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar prospecto'}</button>
          <button type="button" className="btn-ghost" onClick={onCerrar}>Cancelar</button>
        </div>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------------------
// LA FICHA: datos, en qué va, siguiente paso y el historial de notas
// ---------------------------------------------------------------------------
function Ficha({ id, onCerrar, onCambio, projects, vendedores, esVendedor, esJefe, soloVer, profile }) {
  const irA = useNavigate()
  const { rolReal, esJefeReal } = useAuth()
  const libre = useLibre()
  const [l, setL] = useState(null)
  const [pedidos, setPedidos] = useState([])        // correcciones que esperan permiso (sql/309)
  const [editando, setEditando] = useState(null)    // id de la nota que se está corrigiendo
  const [notas, setNotas] = useState([])
  const [chats, setChats] = useState([])
  const [gente, setGente] = useState({})
  const [nota, setNota] = useState('')
  const [tipo, setTipo] = useState('nota')
  const [verAuto, setVerAuto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [pidePaso, setPidePaso] = useState(false)   // acaba de anotar y no tiene siguiente paso a futuro
  const [resultado, setResultado] = useState(null)  // C3: ¿respondió? (llamada / WhatsApp / visita)
  const [cfgSil, setCfgSil] = useState({ max: 5, secuencia: [1, 2, 3, 5, 7] })
  const hoy = hoyISO()
  useEffect(() => {
    supabase.from('bot_settings').select('key, value').in('key', ['lead_intentos_max', 'lead_secuencia']).then(({ data }) => {
      const kv = Object.fromEntries((data || []).map(r => [r.key, r.value]))
      let sec = [1, 2, 3, 5, 7]; try { const s = JSON.parse(kv.lead_secuencia || '[]'); if (Array.isArray(s) && s.length) sec = s.map(Number).filter(n => n > 0) } catch { /* por defecto */ }
      setCfgSil({ max: parseInt(kv.lead_intentos_max) || 5, secuencia: sec })
    })
  }, [])
  const masDias = n => { const d = new Date(hoy + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }

  const cargar = useCallback(async () => {
    const [a, b, c, d] = await Promise.all([
      supabase.from('leads').select(COLS).eq('id', id).maybeSingle(),
      supabase.from('lead_activities').select('*').eq('lead_id', id).order('created_at', { ascending: false }).limit(300),
      supabase.from('whatsapp_conversations').select('id, phone, last_message_at').eq('lead_id', id).order('last_message_at', { ascending: false }).limit(3),
      supabase.from('prospecto_correcciones').select('id, actividad_id, despues, motivo, pedido_por').eq('lead_id', id).eq('estado', 'pendiente'),
    ])
    if (a.error) { setError(falta190(a.error) ? FALTA : a.error.message); return }
    if (!a.data) { setError('Este prospecto ya no está entre los tuyos.'); return }
    setL(a.data); setNotas(b.data || []); setChats(c.data || []); setPedidos(d.data || [])
    const ids = [...new Set((b.data || []).map(n => n.created_by).filter(Boolean))]
    if (ids.length) supabase.from('profiles').select('id, full_name').in('id', ids).then(({ data }) => setGente(Object.fromEntries((data || []).map(p => [p.id, p.full_name]))))
  }, [id])
  useEffect(() => { cargar() }, [cargar])

  // guarda un cambio y lo deja ver al instante
  async function guardar(patch) {
    if (soloVer) return
    const antes = l
    setL(x => ({ ...x, ...patch }))
    const { error } = await supabase.from('leads').update(patch).eq('id', id)
    if (error) { setL(antes); avisar('No se guardó: ' + error.message); return }
    savedFx(); onCambio()
  }
  async function cambiarEstado(st) {
    if (st === l.status) return
    if (st === 'perdido') {
      const motivo = await pedir('¿Por qué se perdió?\n\nSirve para saber qué está fallando: precio, ubicación, no contesta, compró en otro lado…', { valor: l.lost_reason || '', obligatorio: true, titulo: 'Marcar como perdido', ayudaMouse: 'Por qué no compró este prospecto, ej. precio, ubicación o no contesta. Es obligatorio, se guarda en mayúsculas y se borra su próxima acción.' })
      if (motivo === null) return
      return guardar({ status: st, lost_reason: String(motivo).trim().toUpperCase(), next_action: null, next_action_date: null, next_action_time: null })
    }
    guardar({ status: st })
  }
  async function agregarNota() {
    const t = nota.trim() || (resultado === 'no_respondio' ? 'NO RESPONDIÓ' : '')
    if (!t) return
    setOcupado(true)
    const res = tipo !== 'nota' ? resultado : null
    const { error } = await supabase.from('lead_activities').insert({ lead_id: id, note: t, created_by: profile.id, tipo, resultado: res })
    setOcupado(false)
    if (error) { avisar('No se guardó la nota: ' + (falta190(error) ? FALTA : error.message)); return }
    setNota(''); setTipo('nota'); setResultado(null); savedFx()
    // C3: si no respondió, el próximo intento se agenda solo según la secuencia (1, 2, 3, 5, 7 días…)
    if (res === 'no_respondio' && ABIERTOS.includes(l.status)) {
      const n = (l.intentos_sin_respuesta || 0) + 1
      const dias = cfgSil.secuencia[Math.min(n - 1, cfgSil.secuencia.length - 1)] || 2
      await supabase.from('leads').update({ next_action: 'VOLVER A INTENTAR (' + n + '° SIN RESPUESTA)', next_action_date: masDias(dias), next_action_tipo: tipo === 'whatsapp' ? 'whatsapp' : 'llamada', aviso_enviado_at: null }).eq('id', id)
      cargar(); onCambio(); return
    }
    // ningún prospecto se queda sin siguiente paso: si no tiene uno a futuro, se le pide
    if (ABIERTOS.includes(l.status) && (!l.next_action_date || l.next_action_date <= hoy)) {
      setPidePaso(true)
      document.getElementById('pr-paso')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    // quien recién le habló a un "nuevo" ya lo contactó
    if (l.status === 'nuevo' && tipo !== 'nota') await supabase.from('leads').update({ status: 'contactado' }).eq('id', id)
    cargar(); onCambio()
  }
  // CORREGIR LO REGISTRADO (sql/309): 24 horas libres, después con permiso de un jefe
  const corrige = ['superuser', 'admin', 'operador', 'secretary', 'asesor'].includes(rolReal)
  const puedeTocar = n => corrige && n.created_by && n.tipo !== 'sistema' && (esJefeReal || n.created_by === profile.id)
  const pedidoDe = nid => pedidos.find(p => p.actividad_id === nid)
  const listoCorreccion = async r => {
    setEditando(null); cargar(); onCambio()
    if (r === 'pendiente') await avisar('Tu corrección espera el permiso del administrador. Cuando la apruebe se aplica sola; la respuesta te sale en Prospectos.', { titulo: 'Pedido enviado', tono: 'ok' })
  }
  async function corregirCelular() {
    const nuevo = await pedir('Escribe el celular correcto de ' + l.full_name + '.', { titulo: 'Corregir celular', valor: cel(l.phone), tipo: 'numero', obligatorio: true, aceptar: 'Continuar', ayudaMouse: 'El celular correcto, 9 dígitos sin +51. Si ya es de otro prospecto no se cambia y te dice de quién es.' })
    if (nuevo === null) return
    let motivo = null
    if (!libre(l.created_by, l.created_at)) {
      motivo = await pedir('¿Por qué hay que cambiarlo?\n\nLo registrado hace más de 24 horas, o por otra persona, se cambia con permiso del administrador.', { titulo: 'Pedir permiso', obligatorio: true, tipo: 'largo', aceptar: 'Pedir permiso', ayudaMouse: 'Lo lee quien da el permiso. Al aprobarlo, el celular se cambia solo; mientras tanto sigue el de antes.' })
      if (motivo === null) return
    }
    const r = await corregir(id, null, { phone: nuevo }, motivo)
    if (r === 'pide_permiso') avisar('Ya pasaron 24 horas desde que lo registraste: vuelve a intentarlo y te pedirá el motivo.')
    else if (r) listoCorreccion(r)
  }
  // C3: cierre después de N intentos sin respuesta — se despidió · lo pensará · no responde
  async function cerrarSilencio(motivo) {
    if (motivo === 'pensara') {
      await guardar({ temperature: 'frio', cierre_motivo: 'LO PENSARÁ', intentos_sin_respuesta: 0, next_action: 'VOLVER A ESCRIBIRLE (LO PENSARÁ)', next_action_tipo: 'whatsapp', next_action_date: masDias(30), next_action_time: null })
    } else {
      const txt = motivo === 'despidio' ? 'SE DESPIDIÓ' : 'NO RESPONDE (' + (l.intentos_sin_respuesta || 0) + ' INTENTOS)'
      await guardar({ status: 'perdido', lost_reason: txt, cierre_motivo: txt, next_action: null, next_action_date: null, next_action_time: null })
    }
    await supabase.from('lead_activities').insert({ lead_id: id, note: 'CIERRE TRAS ' + (l.intentos_sin_respuesta || 0) + ' INTENTOS SIN RESPUESTA: ' + (motivo === 'pensara' ? 'LO PENSARÁ (se le vuelve a escribir en 30 días)' : motivo === 'despidio' ? 'SE DESPIDIÓ' : 'NO RESPONDE'), created_by: profile.id, tipo: 'nota' })
    cargar()
  }
  // C2: el filtro antes de los asesores — nombre real, proyecto y temperatura
  async function pasarFiltro() {
    const falta = [!l.nombre_confirmado && 'confirmar su nombre real', !l.project_id && 'el proyecto', !l.temperature && 'la temperatura'].filter(Boolean)
    if (falta.length) { avisar('Para pasar el filtro falta: ' + falta.join(', ') + '.'); return }
    await guardar({ filtrado_at: new Date().toISOString(), filtrado_por: profile.id })
  }
  async function reasignar(v) {
    const { error } = await supabase.rpc('asignar_leads', { p_ids: [id], p_vendedor: v || null })
    if (error) { avisar(error.message); return }
    savedFx(); cargar(); onCambio()
  }

  const visibles = verAuto ? notas : notas.filter(n => n.created_by)
  const automaticas = notas.length - notas.filter(n => n.created_by).length
  const wa = n => 'https://wa.me/' + dig(n)
  const a = l && alerta(l, hoy)

  return (
    <div className="modal-bg" onClick={onCerrar}>
      <div className="glass modal pr-ficha" onClick={e => e.stopPropagation()}>
        {error ? <><p className="error">{error}</p><button type="button" className="btn-ghost" onClick={onCerrar}>Cerrar</button></>
          : !l ? <p className="muted">Cargando…</p> : (
            <>
              <div className="modal-head">
                <input className="pr-nombre" defaultValue={l.full_name} readOnly={soloVer} data-ayuda="Su nombre real, no el de WhatsApp. Al salir del campo se guarda en mayúsculas y queda marcado como nombre confirmado."
                  onBlur={e => { const v = e.target.value.trim().toUpperCase(); if (v && v !== l.full_name) guardar({ full_name: v, nombre_confirmado: true }) }} />
                <button type="button" className="btn-ghost" onClick={onCerrar}>✕</button>
              </div>
              {/* C1: el nombre real aparte del de WhatsApp */}
              <p className="muted small u-tt-n" style={{ margin: '-.2rem 0 .5rem' }}>
                {l.nombre_whatsapp ? 'En WhatsApp: «' + l.nombre_whatsapp + '» · ' : ''}
                {l.nombre_confirmado ? '✔ nombre real confirmado'
                  : <>⚠️ falta confirmar su nombre real {!soloVer && <button type="button" className="link-btn" onClick={() => guardar({ nombre_confirmado: true })}>es este, confirmar</button>}</>}
              </p>
              {/* C2: el filtro antes de llegar a los asesores */}
              {!esVendedor && !soloVer && !l.filtrado_at && ABIERTOS.includes(l.status) && (
                <div className="glass u-p-8 u-mb-8 u-d-f u-g-8 u-ai-c u-fwr" style={{ borderLeft: '3px solid #e0b34c' }}>
                  <span className="small u-f1">🧹 <b>Por filtrar:</b> confirma su nombre real, el proyecto y qué tan interesado está antes de pasárselo a un vendedor.</span>
                  <button type="button" className="btn-act" onClick={pasarFiltro}>✅ Pasa el filtro</button>
                </div>
              )}
              {/* C3: muchos intentos sin respuesta → se propone cerrarlo con motivo */}
              {!soloVer && ABIERTOS.includes(l.status) && (l.intentos_sin_respuesta || 0) >= cfgSil.max && (
                <div className="glass u-p-8 u-mb-8" style={{ borderLeft: '3px solid #ff8e7a' }}>
                  <p className="small u-m0">📵 <b>{l.intentos_sin_respuesta} intentos seguidos sin respuesta.</b> ¿Cómo lo cerramos?</p>
                  <div className="pr-chips u-mt-4 u-m0">
                    <button type="button" className="chip" onClick={() => cerrarSilencio('despidio')}>👋 Se despidió</button>
                    <button type="button" className="chip" onClick={() => cerrarSilencio('pensara')}>🤔 Lo pensará (volver en 30 días)</button>
                    <button type="button" className="chip" onClick={() => cerrarSilencio('no_responde')}>📵 No responde</button>
                  </div>
                </div>
              )}

              <div className="pr-tel">
                {[l.phone, l.phone2].filter(Boolean).map(n => (
                  <span key={n} className="pr-tel-n">
                    <b>{cel(n)}</b>
                    <a className="btn-act" href={'tel:+' + dig(n)}>📞 Llamar</a>
                    <a className="btn-act" href={wa(n)} target="_blank" rel="noreferrer">💬 WhatsApp</a>
                  </span>
                ))}
                {corrige && <button type="button" className="btn-act alt" onClick={corregirCelular}>✏️ Corregir celular</button>}
                {chats[0] && <button type="button" className="btn-act alt" onClick={() => irA('/whatsapp?chat=' + chats[0].id)} title="El chat de este prospecto con el número de la empresa">Abrir su chat en la Bandeja</button>}
                <button type="button" className="btn-act alt" onClick={() => irA('/vendedor')}>🏷️ Cotizarle un lote</button>
              </div>
              {pedidoDe(null) && <p className="pr-espera">⏳ Esperando permiso para cambiar el celular a {cel(pedidoDe(null).despues.phone)}</p>}

              <p className="pr-sub">En qué va</p>
              <div className="pr-chips">
                {ESTADOS.map(([v, t, c]) => (
                  <button key={v} type="button" disabled={soloVer} className={'chip' + (l.status === v ? ' on' : '')} onClick={() => cambiarEstado(v)}>
                    <span className="dot" style={{ '--dot': c }} />{t}
                  </button>
                ))}
              </div>
              {l.status === 'perdido' && l.lost_reason && <p className="muted small">Motivo: {l.lost_reason}</p>}
              <div className="pr-chips">
                {TEMPS.map(([v, t]) => (
                  <button key={v} type="button" disabled={soloVer} className={'chip' + (l.temperature === v ? ' on' : '')} onClick={() => guardar({ temperature: v })}>{t}</button>
                ))}
              </div>

              <p className="pr-sub" id="pr-paso">Siguiente paso {a && a.k !== 'luego' && <span style={{ color: a.c }}>· {a.t}</span>}</p>
              {pidePaso && <p className="pr-pide">Nota guardada. ¿Cuándo lo vuelves a contactar? Ponle fecha y hora y te llega el aviso por Telegram.</p>}
              <div className={'pr-paso' + (pidePaso ? ' pide' : '')}>
                <select value={l.next_action_tipo || ''} disabled={soloVer} data-ayuda="Qué tipo de contacto toca: llamada, videollamada, WhatsApp, visita u otro. Se guarda al elegirlo y su ícono sale junto al siguiente paso en la lista." onChange={e => guardar({ next_action_tipo: e.target.value || null })}>
                  <option value="">— Tipo —</option>
                  {TIPOS_PASO.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
                <input data-ayuda="Qué vas a hacer con este prospecto (ej. llamarlo, mandarle el plano, llevarlo al terreno). Se guarda en mayúsculas al salir del campo y sale en la lista como siguiente paso." defaultValue={l.next_action || ''} key={'na' + (l.next_action || '')} readOnly={soloVer} placeholder="Llamarlo, mandarle el plano, llevarlo al terreno…"
                  onBlur={e => { const v = e.target.value.trim().toUpperCase() || null; if (v !== (l.next_action || null)) guardar({ next_action: v }) }} />
                <input type="date" value={l.next_action_date || ''} readOnly={soloVer} min={hoy} data-ayuda="Qué día toca el siguiente paso. Ese día te llega el aviso por Telegram y sale en “Toca hoy”; si pasa la fecha, queda como vencido. Si la borras, también se borra la hora."
                  onChange={e => { setPidePaso(false); guardar({ next_action_date: e.target.value || null, ...(e.target.value ? {} : { next_action_time: null }) }) }} />
                <input type="time" value={(l.next_action_time || '').slice(0, 5)} readOnly={soloVer} disabled={!l.next_action_date} data-ayuda="A qué hora quedaste en contactarlo. El aviso por Telegram llega 30 min antes; si lo dejas vacío, llega a las 9:00 a. m. Primero pon la fecha."
                  onChange={e => guardar({ next_action_time: e.target.value || null })} />
                {!soloVer && [['Mañana', 1], ['3 días', 3], ['1 semana', 7]].map(([t, n]) => (
                  <button key={t} type="button" className="chip" onClick={() => { const d = new Date(hoy + 'T12:00:00'); d.setDate(d.getDate() + n); setPidePaso(false); guardar({ next_action_date: d.toLocaleDateString('en-CA') }) }}>{t}</button>
                ))}
              </div>
              {!soloVer && l.next_action_date && <p className="muted small" style={{ margin: '.4rem 0 0', textTransform: 'none' }}>⏰ Aviso por Telegram el {fecha(l.next_action_date)} {l.next_action_time ? '30 min antes de las ' + hora12(l.next_action_time) + ' (la hora pactada)' : 'a las ' + hora12('09:00')}</p>}

              <p className="pr-sub">Sus datos</p>
              <div className="form-grid">
                <label>Proyecto
                  <select data-ayuda="El proyecto que le interesa; se guarda al elegirlo. Deja “Aún no sabe” si no lo decide. Es uno de los datos que pide el filtro antes de pasárselo a un vendedor." value={l.project_id || ''} disabled={soloVer} onChange={e => guardar({ project_id: e.target.value || null })}>
                    <option value="">— Aún no sabe —</option>
                    {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    {l.project_id && !projects.some(p => p.id === l.project_id) && <option value={l.project_id}>Otro proyecto</option>}
                  </select>
                </label>
                <label>Qué le interesa
                  <input data-ayuda="Qué busca: tipo de lote, ubicación, forma de pago. Se guarda al salir del campo y se ve debajo de su nombre en la lista." defaultValue={l.interes || ''} readOnly={soloVer}
                    onBlur={e => { const v = e.target.value.trim() || null; if (v !== (l.interes || null)) guardar({ interes: v }) }} />
                </label>
                <label>Puede pagar (S/)
                  <input data-ayuda="Cuánto dice que puede pagar, en soles, solo el número (ej. 300). Se guarda al salir del campo; déjalo vacío si no lo sabes." type="number" min="0" defaultValue={l.budget_estimate ?? ''} readOnly={soloVer}
                    onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== (l.budget_estimate ?? null)) guardar({ budget_estimate: v }) }} />
                </label>
                <label>Otro celular
                  <input data-ayuda="Un segundo celular de 9 dígitos. Se guarda al salir del campo; si tiene menos dígitos no se guarda y te avisa. Bórralo para quitarlo." inputMode="numeric" defaultValue={cel(l.phone2)} readOnly={soloVer}
                    onBlur={e => {
                      let d = dig(e.target.value); if (d.length === 9) d = '51' + d
                      if (d && d.length < 11) { avisar('El celular tiene que tener 9 dígitos.'); return }
                      if ((d || null) !== (l.phone2 || null)) guardar({ phone2: d || null })
                    }} />
                </label>
                {/* C1: origen, ciudad y bono de vivienda */}
                <label>Cómo llegó
                  <select data-ayuda="Por dónde llegó el prospecto (anuncio, letrero, referido, feria…). Se guarda al elegirlo y sirve para medir qué canal trae más clientes." value={l.source || 'otro'} disabled={soloVer} onChange={e => guardar({ source: e.target.value })}>
                    {ORIGENES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
                <label>De qué ciudad viene
                  <input data-ayuda="La ciudad donde vive o de donde viene (ej. Pucallpa, Lima, Aguaytía). Se guarda en mayúsculas al salir del campo." defaultValue={l.ciudad || ''} readOnly={soloVer} placeholder="Pucallpa, Lima, Aguaytía…"
                    onBlur={e => { const v = e.target.value.trim().toUpperCase() || null; if (v !== (l.ciudad || null)) guardar({ ciudad: v }) }} />
                </label>
                <label>¿Bono de vivienda?
                  <select data-ayuda="Si podría usar un bono de vivienda para comprar: “Podría calificar”, “No califica” o “No se sabe” si aún no lo averiguas. Se guarda al elegirlo." value={l.bono_vivienda || ''} disabled={soloVer} onChange={e => guardar({ bono_vivienda: e.target.value || null })}>
                    <option value="">No se sabe</option><option value="posible">Podría calificar</option><option value="no">No califica</option>
                  </select>
                </label>
                {esJefe && (
                  <label>Vendedor
                    <select data-ayuda="A qué vendedor le toca este prospecto. Al cambiarlo se reasigna al instante; “Sin vendedor” lo devuelve a la lista por repartir." value={l.assigned_to || ''} onChange={e => reasignar(e.target.value)}>
                      <option value="">— Sin vendedor —</option>
                      {vendedores.map(v => <option key={v.id} value={v.id}>{v.usuario || v.full_name}{v.profile_id ? '' : ' (sin usuario)'}</option>)}
                    </select>
                  </label>
                )}
              </div>
              {/* C2: proyectos parecidos que también le interesan (ej. Praderas y Brisas) */}
              {projects.length > 1 && (
                <div className="u-mt-8">
                  <span className="muted small">También le interesa: </span>
                  <span className="pr-chips u-m0" style={{ display: 'inline-flex' }}>
                    {projects.filter(p => p.id !== l.project_id).map(p => {
                      const on = (l.proyectos_interes || []).includes(p.id)
                      return <button key={p.id} type="button" disabled={soloVer} className={'chip' + (on ? ' on' : '')}
                        onClick={() => guardar({ proyectos_interes: on ? l.proyectos_interes.filter(x => x !== p.id) : [...(l.proyectos_interes || []), p.id] })}>{p.name}</button>
                    })}
                  </span>
                </div>
              )}
              <p className="muted small" style={{ marginTop: '.5rem' }}>
                {ORIGEN[l.source] || 'Otro'} · registrado el {fecha(l.created_at)}{l.filtrado_at ? ' · filtrado el ' + fecha(l.filtrado_at) : ''}{l.cierre_motivo ? ' · ' + l.cierre_motivo : ''}
                {l.asignado_at ? ' · asignado el ' + fecha(l.asignado_at) : ''}
                {l.client_id ? ' · ya es cliente' : ''}
              </p>

              <p className="pr-sub">Notas</p>
              {!soloVer && (
                <div className="pr-nota-nueva">
                  <div className="pr-chips u-m0">
                    {TIPOS_NOTA.map(([v, t]) => <button key={v} type="button" className={'chip' + (tipo === v ? ' on' : '')} onClick={() => setTipo(v)}>{t}</button>)}
                  </div>
                  {/* C3: ¿respondió? cuenta los intentos seguidos sin respuesta */}
                  {tipo !== 'nota' && (
                    <div className="pr-chips u-m0">
                      <button type="button" className={'chip' + (resultado === 'respondio' ? ' on' : '')} onClick={() => setResultado(resultado === 'respondio' ? null : 'respondio')}>✅ Respondió</button>
                      <button type="button" className={'chip' + (resultado === 'no_respondio' ? ' on' : '')} onClick={() => setResultado(resultado === 'no_respondio' ? null : 'no_respondio')}>📵 No respondió{l.intentos_sin_respuesta ? ' (' + (l.intentos_sin_respuesta + 1) + '° seguido)' : ''}</button>
                    </div>
                  )}
                  <textarea data-ayuda="Qué pasó en el contacto, qué dijo, qué quedó pendiente. Elige arriba el tipo (nota, llamada…). Ctrl+Enter guarda. Si no tiene siguiente paso a futuro, te pide uno." rows={2} value={nota} onChange={e => setNota(e.target.value)} placeholder={resultado === 'no_respondio' ? 'Opcional: apagado, buzón, lo dejó en visto…' : 'Qué pasó, qué dijo, qué quedó pendiente…'}
                    onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) agregarNota() }} />
                  <button type="button" className="btn-primary" disabled={ocupado || (!nota.trim() && resultado !== 'no_respondio')} onClick={agregarNota}>{ocupado ? 'Guardando…' : 'Guardar nota'}</button>
                </div>
              )}
              <div className="pr-notas">
                {visibles.map(n => editando === n.id ? (
                  <EditorNota key={n.id} lead={id} nota={n} pedido={pedidos.find(p => p.actividad_id === n.id && p.pedido_por === profile.id)} onListo={listoCorreccion} onCerrar={() => setEditando(null)} />
                ) : (
                  <div key={n.id} className={'pr-nota' + (n.created_by ? '' : ' auto')}>
                    <span className="pr-nota-cab">
                      {ICONO_NOTA[n.tipo] || '📝'} {n.created_by ? (n.created_by === profile.id ? 'Tú' : gente[n.created_by] || 'Equipo') : 'Automático'} · {fechaHora(n.created_at)}
                      {n.resultado && (n.resultado === 'respondio' ? ' · respondió' : ' · no respondió')}{n.editada_at && ' · corregida'}
                      {puedeTocar(n) && <button type="button" className="link-btn pr-corrige" onClick={() => setEditando(n.id)}>✏️ {libre(n.created_by, n.created_at) ? 'Editar' : pedidoDe(n.id) ? 'Cambiar pedido' : 'Pedir corrección'}</button>}
                    </span>
                    <span className="pr-nota-txt">{n.note}</span>
                    {pedidoDe(n.id) && <span className="pr-espera">⏳ Corrección esperando permiso</span>}
                  </div>
                ))}
                {!visibles.length && <p className="muted small">Todavía no hay notas tuyas.</p>}
                {automaticas > 0 && (
                  <button type="button" className="link-btn" onClick={() => setVerAuto(v => !v)}>
                    {verAuto ? 'Ocultar' : 'Ver'} las {automaticas} del bot (lo que respondió por WhatsApp)
                  </button>
                )}
              </div>
            </>
          )}
      </div>
    </div>
  )
}
