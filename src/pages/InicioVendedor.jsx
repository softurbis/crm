import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useProject } from '../context/ProjectContext'
import { categoriaDe, categoriasDe, cotizar } from '../lib/plano'
import { nombreLote, textoWhatsApp } from '../lib/cotizacion'
import AlertaTelegram from '../components/AlertaTelegram'
import EscenaVendedor from '../components/EscenaVendedor'
import '../styles/inicio-vendedor.css'

// EL INICIO DEL VENDEDOR (22 dic 2026, pedido del dueño: "un súper inicio"): al entrar ve su
// terreno (cada venta del mes prende una casa), a quién le toca llamar AHORA con el botón
// listo, y lotes para ofrecer con la cotización lista para WhatsApp. Lo abre el rol asesor y
// quien prende el Modo vendedor (AuthContext), que ve solo lo de su propia ficha.
const ABIERTOS = ['nuevo', 'contactado', 'interesado', 'visita_agendada', 'negociacion']
const ESTADO = { nuevo: 'Nuevo', contactado: 'Contactado', interesado: 'Interesado', visita_agendada: 'Visita agendada', negociacion: 'En negociación' }
const lima = o => new Date().toLocaleString('en-CA', { timeZone: 'America/Lima', ...o })
const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const plata = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: Number(n || 0) % 1 ? 2 : 0, maximumFractionDigits: 2 })
const titulo = s => String(s || '').toLowerCase().replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase()).replace(/ (De|Del|La|Las|Los|Y)(?= )/g, x => x.toLowerCase())
const primero = s => titulo(String(s || '').trim().split(/\s+/)[0])
const e164 = s => { const d = String(s || '').replace(/\D/g, ''); return d.length === 9 ? '51' + d : d }
const hora12 = h => { if (!h) return ''; const [a, b] = String(h).split(':').map(Number); return ((a % 12) || 12) + ':' + String(b).padStart(2, '0') + (a < 12 ? ' a. m.' : ' p. m.') }

// por qué se le llama: lo dice el siguiente paso; si no tiene, el estado en que quedó
function motivo(l, hoy) {
  if (l.next_action_date && l.next_action_date < hoy) {
    const d = Math.round((new Date(hoy) - new Date(l.next_action_date)) / 86400000)
    return { t: 'Atrasado ' + d + (d === 1 ? ' día' : ' días'), c: 'tarde' }
  }
  if (l.next_action_date === hoy) return { t: 'Hoy' + (l.next_action_time ? ' a las ' + hora12(l.next_action_time) : ''), c: 'hoy' }
  if (l.status === 'nuevo') return { t: 'Nuevo, sin contactar', c: 'nuevo' }
  return { t: 'Sin fecha para volver a llamar', c: 'sin' }
}

// el número sube hasta su valor la primera vez que se ve
function Sube({ n, de = v => v }) {
  const [v, setV] = useState(0)
  const desde = useRef(0)
  useEffect(() => {
    const a = desde.current, b = Number(n) || 0
    desde.current = b
    if (document.hidden || a === b || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(b); return }
    let c, t0
    const paso = t => { t0 ??= t; const k = Math.min(1, (t - t0) / 900); setV(k === 1 ? b : Math.round(a + (b - a) * (1 - Math.pow(1 - k, 3)))); if (k < 1) c = requestAnimationFrame(paso) }
    c = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(c)
  }, [n])
  return de(v)
}

// la forma REAL del lote (la del plano), con el color de su zona
function Forma({ lote, color }) {
  const p = lote.poligono
  if (!Array.isArray(p) || p.length < 3) return <svg viewBox="0 0 100 70" className="iv-forma"><rect x="22" y="10" width="56" height="50" rx="3" fill={color} /></svg>
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys)
  const w = Math.max(...xs) - x || 1, h = Math.max(...ys) - y || 1, e = Math.min(84 / w, 56 / h)
  const pts = p.map(([a, b]) => ((a - x) * e + (100 - w * e) / 2).toFixed(1) + ',' + ((b - y) * e + (70 - h * e) / 2).toFixed(1)).join(' ')
  return <svg viewBox="0 0 100 70" className="iv-forma" aria-hidden="true"><polygon points={pts} fill={color} /></svg>
}

export default function InicioVendedor() {
  const { profile, miFicha, soloFicha } = useAuth()
  const { projects, pidOp, select } = useProject()
  const irA = useNavigate()
  const hoy = hoyISO()
  const [hora, setHora] = useState(() => Number(lima({ hour: '2-digit', hour12: false }).slice(0, 2)) % 24)
  const [leads, setLeads] = useState(null)
  const [mes, setMes] = useState(null)
  const [error, setError] = useState('')
  const [turno, setTurno] = useState(0)
  const [panel, setPanel] = useState(null)       // { pid, datos } del proyecto elegido
  const nombre = primero(profile?.full_name)

  const cargar = useCallback(async () => {
    if (miFicha === undefined) return
    if (miFicha === null) { setLeads([]); setMes({}); return }
    let q = supabase.from('leads').select('id, full_name, phone, status, temperature, project_id, interes, next_action, next_action_date, next_action_time, created_at').or('is_test.is.null,is_test.eq.false')
    if (soloFicha) q = q.eq('assigned_to', soloFicha)
    const [l, m] = await Promise.all([q.limit(1000), supabase.rpc('avance_asesores', { p_mes: hoyISO().slice(0, 7) + '-01' })])
    setError(l.error ? 'No se pudieron leer tus prospectos. Revisa tu internet y vuelve a entrar.' : '')
    setLeads(l.data || [])
    setMes((m.data || []).find(f => f.advisor_id === miFicha) || {})
  }, [miFicha, soloFicha])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => {
    const volver = () => { if (!document.hidden) { cargar(); setHora(Number(lima({ hour: '2-digit', hour12: false }).slice(0, 2)) % 24) } }
    document.addEventListener('visibilitychange', volver)
    return () => document.removeEventListener('visibilitychange', volver)
  }, [cargar])
  useEffect(() => {
    if (!pidOp) return
    let vivo = true
    supabase.rpc('panel_vendedor', { p_proyecto: pidOp }).then(({ data, error }) => { if (vivo) setPanel({ pid: pidOp, datos: error ? null : data }) })
    return () => { vivo = false }
  }, [pidOp])

  const abiertos = (leads || []).filter(l => ABIERTOS.includes(l.status))
  // la fila de llamadas: lo vencido y lo de hoy primero; después los nuevos y los que quedaron sin fecha
  const fila = useMemo(() => {
    const peso = l => l.next_action_date && l.next_action_date <= hoy ? 0 : l.next_action_date ? 9 : l.status === 'nuevo' ? 1 : 2
    const calor = { caliente: 0, tibio: 1, frio: 2 }
    return (leads || []).filter(l => ABIERTOS.includes(l.status) && peso(l) < 9).sort((a, b) => peso(a) - peso(b)
      || String(a.next_action_date || '').localeCompare(String(b.next_action_date || '')) || String(a.next_action_time || '').localeCompare(String(b.next_action_time || ''))
      || (calor[a.temperature] ?? 3) - (calor[b.temperature] ?? 3) || String(b.created_at).localeCompare(String(a.created_at)))
  }, [leads, hoy])
  const tocan = fila.filter(l => l.next_action_date).length
  const actual = fila.length ? fila[turno % fila.length] : null
  const proyDe = id => projects.find(p => p.id === id)?.name

  // un lote por manzana, de la cuota más baja a la más alta
  const datos = panel?.pid === pidOp ? panel.datos : undefined
  const oferta = useMemo(() => {
    if (!datos) return []
    const cfg = datos.config || {}, no = new Set((cfg.no_ofrecer || []).map(s => String(s).toUpperCase()))
    const cats = categoriasDe(datos.plano, datos.lotes), vistas = new Set()
    return (datos.lotes || []).filter(l => l.status === 'disponible' && !l.associated_to && Number(l.total_price) > 0 && !no.has(nombreLote(l).toUpperCase()))
      .map(l => ({ l, q: cotizar(l.total_price, l.inicial, cfg.cuotas || 48, cfg.descuento_contado), color: categoriaDe(cats, l)?.color || '#9ccb86' }))
      .sort((a, b) => a.q.cuota - b.q.cuota)
      .filter(x => !vistas.has(x.l.mz) && vistas.add(x.l.mz)).slice(0, 8)
  }, [datos])

  const saludo = hora >= 5 && hora < 12 ? 'Buenos días' : hora >= 12 && hora < 19 ? 'Buenas tardes' : 'Buenas noches'
  const ventas = Number(mes?.ventas) || 0, meta = Number(mes?.meta_ventas) || 0
  const lema = meta && ventas >= meta ? '¡Meta cumplida! Cada casa de este terreno es una venta tuya.'
    : meta ? (ventas ? `Te ${meta - ventas === 1 ? 'falta 1 venta' : 'faltan ' + (meta - ventas) + ' ventas'} para tu meta del mes.` : `Tu meta de este mes: ${meta} ${meta === 1 ? 'lote' : 'lotes'}. Cada venta prende una casa.`)
      : ventas ? `Llevas ${ventas} ${ventas === 1 ? 'venta' : 'ventas'} este mes. ¿Prendemos otra casa?` : 'Cada venta de este mes prende una casa en tu terreno.'
  const saludoWsp = l => `Hola ${primero(l.full_name)}, le saluda ${nombre}.` + (proyDe(l.project_id) ? ` Le escribo por su consulta de ${titulo(proyDe(l.project_id))}.` : '') + ' ¿Tiene un momento para conversar?'
  const m = actual && motivo(actual, hoy)

  return (
    <div className="iv">
      <section className="iv-hero">
        <div className="iv-vista">
        <EscenaVendedor hora={hora} ventas={ventas} meta={meta} />
        <div className="iv-hero-txt">
          <p className="iv-fecha">{new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Lima' })}</p>
          <h1>{saludo}, {nombre || 'vendedor'}</h1>
          <p className="iv-lema">{mes === null ? ' ' : lema}</p>
        </div>
        </div>
        <div className="iv-datos">
          <button type="button" onClick={() => irA('/metas-asesores')} data-ayuda="Tus ventas de este mes. Toca para ver tu meta, tu comisión y tu bono.">
            <b><Sube n={ventas} />{meta > 0 && <small> de {meta}</small>}</b><span>{ventas === 1 && !meta ? 'venta del mes' : 'ventas del mes'}</span></button>
          <button type="button" onClick={() => irA('/prospectos')} data-ayuda="Los prospectos que tienes en seguimiento. Toca para ver la lista.">
            <b><Sube n={abiertos.length} /></b><span>en seguimiento</span></button>
          <button type="button" onClick={() => irA('/metas-asesores')} data-ayuda="La comisión de tus ventas que todavía no te pagan.">
            <b><Sube n={mes?.comision_pendiente} de={plata} /></b><span>comisión por cobrar</span></button>
        </div>
      </section>

      <AlertaTelegram />
      {miFicha === null && <p className="iv-nota">Tu usuario todavía no está unido a tu ficha de vendedor. Pídeselo al superusuario para ver tus prospectos y tus ventas.</p>}
      {error && <p className="error">{error}</p>}

      <section className="iv-sec">
        <header><h2>Lotes para ofrecer</h2><button type="button" className="iv-btn llama iv-cotizar" onClick={() => irA('/vendedor')}>Cotizar un lote</button></header>
        {projects.length > 1 && (
          <div className="iv-proys">{projects.map(p => <button key={p.id} type="button" aria-pressed={p.id === pidOp} className={p.id === pidOp ? 'on' : ''} onClick={() => select(p.id)}>{titulo(p.name)}</button>)}</div>
        )}
        {datos === undefined ? <div className="iv-lotes">{[1, 2, 3].map(i => <div key={i} className="iv-lote iv-espera" />)}</div>
          : !oferta.length ? <p className="iv-nota">{datos ? 'Este proyecto no tiene lotes disponibles por ahora. Elige otro.' : 'No se pudieron leer los lotes de este proyecto. Prueba con otro o vuelve a entrar.'}</p> : (
            <div className="iv-lotes">
              {oferta.map(({ l, q, color }, i) => (
                <article key={l.id} className="iv-lote" style={{ '--z': color, '--i': i }}>
                  <button type="button" className="iv-abrir" aria-label={'Cotizar el lote ' + nombreLote(l)} onClick={() => irA('/vendedor', { state: { lote: l.id } })} />
                  <div className="iv-lote-cab"><Forma lote={l} color={color} /><b>{nombreLote(l)}</b></div>
                  <p className="iv-cuota">{q.n ? <><b>{plata(q.cuota)}</b> al mes</> : <b>{plata(q.precio)}</b>}</p>
                  <p className="iv-det">Inicial {plata(q.inicial)}<br />{Number(l.area_m2).toFixed(0)} m² · {q.n ? q.n + ' meses' : 'al contado'}</p>
                  <a className="iv-btn wsp" target="_blank" rel="noopener noreferrer" aria-label={'Enviar la cotización del lote ' + nombreLote(l) + ' por WhatsApp'}
                    href={'https://wa.me/?text=' + encodeURIComponent(textoWhatsApp(datos.proyecto, l, q, datos.config || {}))}><span>Enviar<i> cotización</i></span></a>
                </article>
              ))}
            </div>
          )}
        {oferta.length > 0 && <button type="button" className="iv-todos" onClick={() => irA('/vendedor')}>Ver todos los lotes</button>}
      </section>

      <div className="iv-dos">
        <section className="iv-sec">
          <header><h2>{tocan ? (tocan === 1 ? 'Una persona espera tu llamada' : tocan + ' personas esperan tu llamada') : actual ? 'A quién llamar ahora' : leads?.length ? 'Estás al día' : 'Empieza por aquí'}</h2>
            {fila.length > 1 && <span className="iv-cuenta">{turno % fila.length + 1} de {fila.length}</span>}</header>
          {leads === null ? <div className="iv-llamar iv-espera" /> : actual ? (
            <article className="iv-llamar" key={actual.id}>
              <span className={'iv-motivo ' + m.c}>{m.t}</span>
              <h3>{titulo(actual.full_name) || 'Sin nombre'}</h3>
              <p className="iv-det">{[ESTADO[actual.status], titulo(proyDe(actual.project_id)), actual.temperature === 'caliente' && 'Muy interesado'].filter(Boolean).join(' · ')}</p>
              {(actual.next_action || actual.interes) && <p className="iv-recado">{actual.next_action || actual.interes}</p>}
              <div className="iv-acc">
                <a className="iv-btn llama" href={'tel:+' + e164(actual.phone)}>Llamar</a>
                <a className="iv-btn wsp" target="_blank" rel="noopener noreferrer" href={'https://wa.me/' + e164(actual.phone) + '?text=' + encodeURIComponent(saludoWsp(actual))}>WhatsApp</a>
              </div>
              <div className="iv-pie">
                <button type="button" onClick={() => irA('/prospectos', { state: { abrir: actual.id } })}>Anotar qué dijo</button>
                {fila.length > 1 && <button type="button" onClick={() => setTurno(t => t + 1)}>Ver el siguiente</button>}
              </div>
            </article>
          ) : leads.length ? (
            <div className="iv-llamar iv-vacio"><h3>No tienes llamadas pendientes hoy</h3><p>Buen momento para sumar a alguien nuevo o mandar una cotización.</p>
              <button type="button" className="iv-btn llama" onClick={() => irA('/prospectos', { state: { nuevo: true } })}>Registrar un prospecto</button></div>
          ) : (
            <div className="iv-llamar iv-vacio"><h3>Registra a tu primer prospecto</h3><p>Anota su nombre y su celular. Desde aquí te vamos a recordar cuándo llamarlo.</p>
              <button type="button" className="iv-btn llama" disabled={!miFicha} onClick={() => irA('/prospectos', { state: { nuevo: true } })}>Registrar un prospecto</button></div>
          )}
        </section>

        <nav className="iv-atajos" aria-label="Accesos rápidos">
          <button type="button" className="a1" onClick={() => irA('/prospectos', { state: { nuevo: true } })}><i>＋</i><b>Nuevo prospecto</b><span>Nombre y celular</span></button>
          <button type="button" className="a2" onClick={() => irA('/vendedor')}><i>🏷️</i><b>Cotizar un lote</b><span>Plano, inicial y cuota</span></button>
          <button type="button" className="a3" onClick={() => irA('/whatsapp')}><i>💬</i><b>Mis chats</b><span>Los que te asignaron</span></button>
          <button type="button" className="a4" onClick={() => irA('/metas-asesores')}><i>🏆</i><b>Mi meta</b><span>Comisión y bono</span></button>
        </nav>
      </div>

    </div>
  )
}
