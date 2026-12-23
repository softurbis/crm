import { useEffect, useState } from 'react'
import { EMPRESA_CONSORCIO } from '../lib/consorcio'
import { supabase } from '../lib/supabase'
import { useMsg, savedFx } from '../lib/saveFx'
import { avisar, confirmar, pedir } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'
import { useEsCelular } from '../lib/useEsCelular'
import { useMostrarAlAbrir } from '../lib/useMostrarAlAbrir'

const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
const EST = {
  programada: { t: 'PROGRAMADA', c: '#7ba7f7', i: '📅' },
  realizada: { t: 'REALIZADA', c: '#6fdd9b', i: '✅' },
  cancelada: { t: 'CANCELADA', c: '#9daab6', i: '🚫' },
  no_asistio: { t: 'NO ASISTIÓ', c: '#ff8e7a', i: '😶' },
}
// resultados al CERRAR una visita (el bot avisa al admin de cada cierre)
const RESULTADOS = [
  { v: 'pago_inicial', t: '💰 Pagó inicial', c: '#6fdd9b' },
  { v: 'separacion', t: '🔖 Dio separación', c: '#b8a1d9' },
  { v: 'interesado', t: '🤔 Interesado / lo pensará', c: '#e0b34c' },
  { v: 'recontacto', t: '📅 Recontactar en fecha', c: '#7ba7f7', pideFecha: true },
  { v: 'no_interesado', t: '❌ No interesado', c: '#e07b7b' },
  { v: 'no_vino', t: '😶 No vino / sin respuesta', c: '#9daab6' },
]
const RES_LBL = Object.fromEntries(RESULTADOS.map(r => [r.v, r.t]))
const addDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
const lunesDe = iso => { const d = new Date(iso + 'T12:00:00'); const off = (d.getDay() + 6) % 7; return addDias(iso, -off) }

export default function Visitas() {
  const { role, profile, esJefe } = useAuth()   // esJefe = administrador, superusuario y operador
  const [visitas, setVisitas] = useState([])
  const [proys, setProys] = useState([])
  const [equipo, setEquipo] = useState([])
  const [semana, setSemana] = useState(lunesDe(hoyISO()))
  const [mes, setMes] = useState(hoyISO().slice(0, 7))
  const [vista, setVista] = useState('mes')   // 'mes' | 'semana'
  const celular = useEsCelular()   // el mes muestra cuántas visitas hay por día; al tocar el día se abre la semana
  const [form, setForm] = useState(null)
  const refForm = useMostrarAlAbrir(form && (form.id || 'nueva'))
  const [cerrar, setCerrar] = useState(null)  // visita que se está cerrando (modal de resultado)
  const [feedbackTxt, setFeedbackTxt] = useState('')
  // C4 (28 nov 2026, sql/250): lo que el cliente prometió y para cuándo (sale en "llamadas" del bot ese día)
  const [promesa, setPromesa] = useState({ fecha: '', texto: '' })
  const abrirCierre = v => { setFeedbackTxt(v.resultado_note || ''); setPromesa({ fecha: v.fecha_prometida || '', texto: v.promesa || '' }); setCerrar(v) }
  const [cfg, setCfg] = useState({ activo: true, diasAntes: 1, diasHora: '09:00', horasAntes: 3, recCliente: true, recAsesor: true, msgCliente: '', msgAsesor: '' })
  const [verCfg, setVerCfg] = useState(false)
  const [cfgMsg, setCfgMsg] = useMsg('')
  const hoy = hoyISO()
  // los recordatorios son ajustes del BOT (qué manda y cuándo): eso no es del operador
  const configuraBot = ['admin', 'superuser'].includes(role)

  const cargarCfg = async () => {
    const { data } = await supabase.from('bot_settings').select('key, value').like('key', 'vis_%')
    const kv = Object.fromEntries((data || []).map(r => [r.key, r.value]))
    setCfg({
      activo: kv.vis_activo !== '0',
      diasAntes: parseInt(kv.vis_dias_antes ?? '1') || 0,
      diasHora: (kv.vis_dias_hora || '09:00').slice(0, 5),
      horasAntes: parseInt(kv.vis_horas_antes ?? '3') || 0,
      recCliente: kv.vis_recordar_cliente !== '0',
      recAsesor: kv.vis_recordar_asesor !== '0',
      msgCliente: kv.vis_msg_cliente || '',
      msgAsesor: kv.vis_msg_asesor || '',
    })
  }
  const guardarCfg = async () => {
    setCfgMsg('GUARDANDO…')
    const now = new Date().toISOString()
    const rows = [
      { key: 'vis_activo', value: cfg.activo ? '1' : '0', updated_at: now },
      { key: 'vis_dias_antes', value: String(Math.max(0, cfg.diasAntes | 0)), updated_at: now },
      { key: 'vis_dias_hora', value: String(cfg.diasHora).slice(0, 5), updated_at: now },
      { key: 'vis_horas_antes', value: String(Math.max(0, cfg.horasAntes | 0)), updated_at: now },
      { key: 'vis_recordar_cliente', value: cfg.recCliente ? '1' : '0', updated_at: now },
      { key: 'vis_recordar_asesor', value: cfg.recAsesor ? '1' : '0', updated_at: now },
      { key: 'vis_msg_cliente', value: (cfg.msgCliente || '').trim(), updated_at: now },
      { key: 'vis_msg_asesor', value: (cfg.msgAsesor || '').trim(), updated_at: now },
    ]
    const { error } = await supabase.from('bot_settings').upsert(rows)
    setCfgMsg(error ? 'ERROR: ' + error.message : '✅ GUARDADO — el bot lo aplica en máx. 1 minuto')
  }

  const cargar = async () => {
    const md = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate()
    const d1 = [addDias(mes + '-01', -10), addDias(semana, -10)].sort()[0]
    const d2 = [addDias(mes + '-' + String(md).padStart(2, '0'), 10), addDias(semana, 17)].sort().reverse()[0]
    const [v, p, s] = await Promise.all([
      supabase.from('visits').select('*, project:projects(name)').gte('date', d1).lte('date', d2).order('date').order('time'),
      supabase.from('projects').select('id, name').neq('empresa', EMPRESA_CONSORCIO).order('name'),
      supabase.from('secretaries').select('id, full_name, phone').eq('active', true),
    ])
    setVisitas(v.data || []); setProys(p.data || []); setEquipo(s.data || [])
  }
  useEffect(() => { cargar() }, [semana, mes])
  useEffect(() => { cargarCfg() }, [])
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) cargar() }, 20000); return () => clearInterval(t) }, [semana, mes])

  if (!['admin', 'superuser', 'operador', 'secretary', 'manager'].includes(role)) return <div className="glass" style={{ padding: 24 }}>Sin acceso.</div>
  const puedeCrear = role !== 'manager'

  // 27 nov 2026 (pedido de gerencia): el celular del cliente es OPCIONAL (antes se ponía el
  // de gerencia para poder guardar), cada visita puede apagar el recordatorio al cliente, y
  // existe la visita SIN ACOMPAÑANTE (el cliente va solo: no hay encargado del equipo).
  const guardar = async () => {
    const cp = String(form.client_phone || '').replace(/\D/g, '')
    const ep = String(form.encargado_phone || '').replace(/\D/g, '')
    const sola = !!form.sin_acompanante
    if (!form.client_name?.trim() || !form.date || !form.time || !form.meeting_point?.trim() || (!sola && ep.length < 9)) {
      await avisar('Completa: cliente, fecha, hora y punto de encuentro' + (sola ? '.' : ', y el encargado con su celular (o marca "sin acompañante").')); return
    }
    if (cp && cp.length < 9) { await avisar('El celular del cliente tiene menos de 9 dígitos. Corrígelo o déjalo vacío: es opcional.'); return }
    const payload = {
      project_id: form.project_id || null,
      client_name: form.client_name.trim().toUpperCase(), client_phone: cp ? (cp.length === 9 ? '51' + cp : cp) : null,
      encargado_name: sola ? null : (form.encargado_name || '').trim().toUpperCase() || null,
      encargado_phone: sola ? null : (ep.length === 9 ? '51' + ep : ep),
      date: form.date, time: form.time, meeting_point: form.meeting_point.trim().toUpperCase(),
      notes: (form.notes || '').trim() || null,
      recordar_cliente: cp ? form.recordar_cliente !== false : false,
      sin_acompanante: sola,
    }
    const { error } = form.id
      ? await supabase.from('visits').update({ ...payload, reminded_at: null }).eq('id', form.id)
      : await supabase.from('visits').insert({ ...payload, created_by: profile?.id })
    if (error) { await avisar('ERROR: ' + error.message); return }
    setForm(null); savedFx(); cargar()
  }
  const setEstado = async (v, status) => { await supabase.from('visits').update({ status }).eq('id', v.id); cargar() }
  const borrar = async v => { if (await confirmar('¿Eliminar la visita de ' + v.client_name + '?', { peligro: true, aceptar: 'Sí, eliminar' })) { await supabase.from('visits').delete().eq('id', v.id); cargar() } }

  // CERRAR una visita con su resultado (el bot avisa al admin). recontacto = agenda otra entrada.
  const cerrarVisita = async (v, res) => {
    const meta = RESULTADOS.find(r => r.v === res)
    const nota = feedbackTxt   // viene de la caja de feedback del modal
    let recontactoDate = null
    if (meta.pideFecha) {
      const def = addDias(hoy, 3)
      const f = await pedir('📅 ¿Para qué fecha recontactar al cliente?\n\nEse día el bot le recuerda al asesor que debe llamar.', { tipo: 'fecha', valor: def, obligatorio: true, ayudaMouse: 'Día en que hay que volver a llamar al cliente; por defecto, en 3 días. Se agenda como recontacto en el calendario y el bot se lo recuerda al asesor.' })
      if (f === null) return
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.trim())) { await avisar('Fecha inválida.'); return }
      recontactoDate = f.trim()
      // agendar el recontacto en el calendario (tipo 'recontacto')
      const { error: eR } = await supabase.from('visits').insert({
        project_id: v.project_id || null, client_name: v.client_name, client_phone: v.client_phone,
        encargado_name: v.encargado_name, encargado_phone: v.encargado_phone,
        date: recontactoDate, time: '10:00', meeting_point: 'RECONTACTO (LLAMADA)',
        tipo: 'recontacto', notes: (nota.trim() || 'Recontactar al cliente'), status: 'programada', created_by: profile?.id,
      })
      if (eR) { await avisar('No se pudo agendar el recontacto: ' + eR.message); return }
    }
    const { error } = await supabase.from('visits').update({
      status: res === 'no_vino' ? 'no_asistio' : 'realizada',
      resultado: res, resultado_note: nota.trim() || null,
      recontacto_date: recontactoDate, closed_at: new Date().toISOString(), admin_avisado_at: null,
      fecha_prometida: promesa.fecha || null, promesa: (promesa.texto || '').trim().toUpperCase() || null,
    }).eq('id', v.id)
    if (error) { await avisar('ERROR: ' + error.message); return }
    setCerrar(null); savedFx(); cargar()
  }

  // guardar SOLO el feedback (sin cambiar el resultado ni el estado)
  const guardarFeedback = async (v, feedback) => {
    const { error } = await supabase.from('visits').update({ resultado_note: (feedback || '').trim() || null }).eq('id', v.id)
    if (error) { await avisar('ERROR: ' + error.message); return }
    setCerrar(null); savedFx(); cargar()
  }

  // reabrir una visita cerrada: vuelve a PROGRAMADA y borra su resultado
  const reabrirVisita = async v => {
    if (!await confirmar('¿Reabrir la visita de ' + v.client_name + '?\n\nVuelve a PROGRAMADA y se borra su resultado (cerrada por error / para volver a manejarla).')) return
    const { error } = await supabase.from('visits').update({
      status: 'programada', resultado: null, resultado_note: null,
      recontacto_date: null, closed_at: null, admin_avisado_at: null,
    }).eq('id', v.id)
    if (error) { await avisar('ERROR: ' + error.message); return }
    cargar()
  }

  // reenviar el recordatorio (resetea las marcas para que el bot lo vuelva a mandar)
  const reenviarRecordatorio = async v => {
    if (!await confirmar('¿Reenviar el recordatorio de esta visita?\n\nEl bot lo volverá a mandar al cliente y al asesor en el próximo ciclo (máx. 1 min).')) return
    await supabase.from('visits').update({ reminded_at: null, reminded_dia_at: null, reminded_hora_at: null }).eq('id', v.id)
    cargar()
  }
  const elegirEncargado = id => {
    const s = equipo.find(x => x.id === id)
    if (s) setForm(f => ({ ...f, encargado_name: s.full_name, encargado_phone: s.phone }))
  }

  const diasSemana = Array.from({ length: 7 }, (_, i) => addDias(semana, i))
  const delDia = iso => visitas.filter(v => v.date === iso)

  // mini mes
  const anio = Number(mes.slice(0, 4)), mnum = Number(mes.slice(5, 7))
  const nDias = new Date(anio, mnum, 0).getDate()
  const dow1 = (new Date(anio, mnum - 1, 1).getDay() + 6) % 7
  const celdas = [...Array(dow1).fill(null), ...Array.from({ length: nDias }, (_, i) => i + 1)]
  const cambiarMes = p => { const d = new Date(anio, mnum - 1 + p, 1); setMes(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')) }
  const irHoy = () => { setSemana(lunesDe(hoy)); setMes(hoy.slice(0, 7)) }
  const fmtCorta = iso => new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric' })

  // resumen
  const prog = arr => arr.filter(v => v.status === 'programada')
  const finSem = addDias(semana, 6)
  const visSem = visitas.filter(v => v.date >= semana && v.date <= finSem)
  const mesIni = mes + '-01', mesFin = mes + '-' + String(nDias).padStart(2, '0')
  const visMes = visitas.filter(v => v.date >= mesIni && v.date <= mesFin)
  const proxima = prog(visitas).filter(v => v.date >= hoy).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]
  const porProy = {}; prog(visMes).forEach(v => { const k = v.project?.name || 'Sin proyecto'; porProy[k] = (porProy[k] || 0) + 1 })
  const porEnc = {}; prog(visMes).forEach(v => { const k = v.encargado_name || '—'; porEnc[k] = (porEnc[k] || 0) + 1 })
  // visitas cuya hora YA pasó y siguen programadas → pendientes de cerrar con su resultado
  const ahoraHHMM = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' })
  const pendCerrar = visitas
    .filter(v => v.status === 'programada' && (v.date < hoy || (v.date === hoy && String(v.time).slice(0, 5) <= ahoraHHMM)))
    .sort((a, b) => (a.date + String(a.time)).localeCompare(b.date + String(b.time)))

  const Card = v => {
    const e = EST[v.status] || EST.programada
    const esRec = v.tipo === 'recontacto'
    const yaRec = v.reminded_at || v.reminded_dia_at || v.reminded_hora_at
    return (
      <div key={v.id} className="glass" style={{ padding: '8px 10px', borderLeft: `3px solid ${esRec ? '#7ba7f7' : e.c}`, marginBottom: 6 }}>
        <div className="u-d-f u-g-6 u-ai-c">
          <b className="u-fs-12 u-f1">{esRec ? '📞 RECONTACTO' : '🕐 ' + String(v.time).slice(0, 5)} · {v.client_name}</b>
          <span title={e.t}>{e.i}</span>
        </div>
        <p className="muted" style={{ fontSize: 10, margin: '2px 0' }}>{v.project?.name || 'SIN PROYECTO'}{!esRec && ' · 📍 ' + v.meeting_point}</p>
        <p className="muted" style={{ fontSize: 10, margin: '2px 0' }}>
          {v.sin_acompanante ? '🚶 SIN ACOMPAÑANTE' : '👤 ' + (v.encargado_name || 'ENCARGADO') + (v.encargado_phone ? ' · +' + v.encargado_phone : '')}
          {' · '}{v.client_phone ? 'CLIENTE +' + v.client_phone : 'CLIENTE SIN CELULAR'}
          {v.client_phone && v.recordar_cliente === false && !esRec ? ' · 🔕 SIN RECORDATORIO AL CLIENTE' : ''}{yaRec ? ' · 🔔 RECORDADO' : ''}
        </p>
        {v.notes && <p className="muted" style={{ fontSize: 10, margin: '2px 0', textTransform: 'none' }}>📝 {v.notes}</p>}
        {v.resultado && <p style={{ fontSize: 10, margin: '2px 0', color: (RESULTADOS.find(r => r.v === v.resultado)?.c) || '#9daab6', fontWeight: 700 }}>
          {RES_LBL[v.resultado] || v.resultado}{v.resultado_note ? <span className="muted" style={{ fontWeight: 400, textTransform: 'none' }}> · {v.resultado_note}</span> : ''}
          {v.recontacto_date && <span className="muted" style={{ fontWeight: 400 }}> · 📅 {v.recontacto_date}</span>}
          {v.fecha_prometida && <span style={{ fontWeight: 400, color: v.fecha_prometida <= hoy ? '#e0b34c' : undefined }} className={v.fecha_prometida <= hoy ? '' : 'muted'}> · 🤝 {v.promesa || 'PROMETIÓ'} el {v.fecha_prometida.split('-').reverse().slice(0, 2).join('/')}</span>}
        </p>}
        <div className="u-d-f u-g-4 u-fwr u-mt-4">
          {v.status === 'programada' && <>
            {puedeCrear && !esRec && <button className="btn-ghost" style={{ fontSize: 10, padding: '1px 7px', borderColor: 'rgba(126,167,247,.5)' }} onClick={() => abrirCierre(v)}>🏁 CERRAR</button>}
            {puedeCrear && esRec && <button className="btn-ghost u-fs-10 u-p-1-7" onClick={() => setEstado(v, 'realizada')}>✅ HECHO</button>}
            {puedeCrear && <button className="btn-ghost u-fs-10 u-p-1-7" title="Editar / reprogramar" onClick={() => setForm({ ...v, time: String(v.time).slice(0, 5) })}>✎</button>}
            {puedeCrear && !esRec && yaRec && <button className="btn-ghost u-fs-10 u-p-1-7" title="Reenviar recordatorio" onClick={() => reenviarRecordatorio(v)}>🔁</button>}
            <button className="btn-ghost u-fs-10 u-p-1-7" onClick={() => setEstado(v, 'cancelada')}>🚫</button>
          </>}
          {v.status !== 'programada' && puedeCrear && <button className="btn-ghost u-fs-10 u-p-1-7" title="Editar feedback de la visita" onClick={() => abrirCierre(v)}>📝 FEEDBACK</button>}
          {v.status !== 'programada' && puedeCrear && <button className="btn-ghost" style={{ fontSize: 10, padding: '1px 7px', borderColor: 'rgba(126,167,247,.5)', color: '#7ba7f7' }} title="Reabrir: vuelve a programada y borra el resultado" onClick={() => reabrirVisita(v)}>🔓 REABRIR</button>}
          {esJefe && <button className="btn-ghost u-fs-10 u-p-1-7" onClick={() => borrar(v)}>✕</button>}
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="page-head u-d-f u-jc-sb u-ai-c u-fwr u-g-10">
        <h1>Visitas</h1>
        <div className="u-d-f u-g-6 u-ai-c u-fwr">
          <button className={`chip ${vista === 'mes' ? 'on' : ''}`} onClick={() => setVista('mes')}>🗓️ MES</button>
          <button className={`chip ${vista === 'semana' ? 'on' : ''}`} onClick={() => setVista('semana')}>📅 SEMANA</button>
          <span style={{ width: 8 }} />
          {vista === 'mes' ? (<>
            <button className="btn-ghost" onClick={() => cambiarMes(-1)}>‹</button>
            <b style={{ minWidth: 130, textAlign: 'center' }}>{MESES[mnum - 1]} {anio}</b>
            <button className="btn-ghost" onClick={() => cambiarMes(1)}>›</button>
          </>) : (<>
            <button className="btn-ghost" onClick={() => setSemana(addDias(semana, -7))}>‹ SEM</button>
            <button className="btn-ghost" onClick={() => setSemana(addDias(semana, 7))}>SEM ›</button>
          </>)}
          <button className="btn-ghost" onClick={irHoy}>HOY</button>
          {configuraBot && <button className="btn-ghost" onClick={() => setVerCfg(!verCfg)} title="Configurar recordatorios de visita">🔔 RECORDATORIOS</button>}
          {puedeCrear && <button className="btn" onClick={() => setForm({ date: hoy, time: '10:00' })}>+ PROGRAMAR VISITA</button>}
        </div>
      </div>
      <p className="muted u-fs-12 u-mb-10">
        El bot recuerda cada visita al cliente y al asesor según la configuración de 🔔 RECORDATORIOS
        {cfg.activo ? <> (hoy: {cfg.diasAntes > 0 ? cfg.diasAntes + ' día(s) antes' : '—'}{cfg.horasAntes > 0 ? ' + ' + cfg.horasAntes + ' h antes' : ''}).</> : <> — <b className="bad">recordatorios APAGADOS</b>.</>}
      </p>

      {verCfg && configuraBot && (
        <div className="glass" style={{ padding: 14, marginBottom: 12, border: '1px solid rgba(126,167,247,.4)' }}>
          <b style={{ color: '#7ba7f7' }}>🔔 RECORDATORIOS DE VISITA</b>
          <p className="muted" style={{ fontSize: 11, margin: '4px 0 10px' }}>El bot recuerda cada visita al cliente y/o al asesor. Configura cuánto antes. (Los recontactos se avisan al asesor el día que toca.)</p>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
            <label className="u-d-f u-g-6 u-ai-c u-cp">
              <input data-ayuda="Prende o apaga todos los recordatorios de visitas que manda el bot por WhatsApp. Apagado no se manda ninguno, ni al cliente ni al asesor. Se aplica al pulsar Guardar." type="checkbox" checked={cfg.activo} onChange={e => setCfg(c => ({ ...c, activo: e.target.checked }))} /> <b>Recordatorios activos</b>
            </label>
            <span style={{ opacity: cfg.activo ? 1 : .4, display: 'flex', gap: 6, alignItems: 'center' }}>
              📅 <input data-ayuda="Cuántos días antes de la visita se manda el primer recordatorio (0 a 30). Pon 0 para no mandar este aviso." type="number" min="0" max="30" value={cfg.diasAntes} onChange={e => setCfg(c => ({ ...c, diasAntes: e.target.value | 0 }))} style={{ width: 50 }} /> día(s) antes, a las
              <input data-ayuda="A qué hora se manda el recordatorio de “días antes” (ej. 09:00)." type="time" value={cfg.diasHora} onChange={e => setCfg(c => ({ ...c, diasHora: e.target.value }))} style={{ fontSize: 12, padding: '3px 6px' }} />
            </span>
            <span style={{ opacity: cfg.activo ? 1 : .4, display: 'flex', gap: 6, alignItems: 'center' }}>
              ⏰ <input data-ayuda="Cuántas horas antes de la hora de la visita se manda el segundo recordatorio (0 a 48). Pon 0 para no mandarlo." type="number" min="0" max="48" value={cfg.horasAntes} onChange={e => setCfg(c => ({ ...c, horasAntes: e.target.value | 0 }))} style={{ width: 50 }} /> hora(s) antes de la visita
            </span>
            <span className="u-d-f u-g-12 u-ai-c">
              <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}><input data-ayuda="Marcado: el bot le manda los recordatorios al cliente por WhatsApp. Desmarcado: no le llegan a ningún cliente, aunque la visita lo tenga activado." type="checkbox" checked={cfg.recCliente} onChange={e => setCfg(c => ({ ...c, recCliente: e.target.checked }))} /> al cliente</label>
              <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}><input data-ayuda="Marcado: el bot también le recuerda la visita al encargado, a su celular. Desmarcado: el encargado no recibe estos avisos." type="checkbox" checked={cfg.recAsesor} onChange={e => setCfg(c => ({ ...c, recAsesor: e.target.checked }))} /> al asesor</label>
            </span>
          </div>
          <p className="muted" style={{ fontSize: 10, margin: '8px 0 4px' }}>0 = ese recordatorio no se manda. Ej: 1 día antes + 3 horas antes = dos avisos por visita.</p>

          <div style={{ borderTop: '1px dashed rgba(255,255,255,.14)', marginTop: 10, paddingTop: 10 }}>
            <b className="u-fs-12">✍️ MENSAJES (opcional — vacío = texto por defecto)</b>
            <p className="muted" style={{ fontSize: 10, margin: '2px 0 8px' }}>Variables: <span style={{ fontFamily: 'monospace' }}>{'{cliente} {proyecto} {hora} {fecha} {punto} {notas} {cuando} {asesor}'}</span> — se reemplazan solas.</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 10 }}>
              <label className="u-fs-12">Mensaje al CLIENTE
                <textarea data-ayuda="Texto del recordatorio que recibe el cliente. Las variables entre llaves ({cliente}, {fecha}, {hora}, {punto}…) se reemplazan solas. Vacío = el texto por defecto del bot." value={cfg.msgCliente} onChange={e => setCfg(c => ({ ...c, msgCliente: e.target.value }))}
                  placeholder="Ej: Hola {cliente} 👋 le recordamos su visita a {proyecto} el {fecha} a las {hora}. 📍 {punto}. ¡Lo esperamos!"
                  style={{ width: '100%', minHeight: 80, textTransform: 'none', fontSize: 12.5, marginTop: 3 }} />
              </label>
              <label className="u-fs-12">Mensaje al ASESOR
                <textarea data-ayuda="Texto del recordatorio que recibe el encargado de la visita. Puedes usar las mismas variables ({cliente}, {fecha}, {hora}, {cuando}…). Vacío = el texto por defecto del bot." value={cfg.msgAsesor} onChange={e => setCfg(c => ({ ...c, msgAsesor: e.target.value }))}
                  placeholder="Ej: 📅 VISITA {cuando} — {fecha} {hora}. Cliente: {cliente_full}. Proyecto: {proyecto}. Punto: {punto}. Confirma con el cliente."
                  style={{ width: '100%', minHeight: 80, textTransform: 'none', fontSize: 12.5, marginTop: 3 }} />
              </label>
            </div>
          </div>

          <div className="u-d-f u-g-8 u-ai-c u-mt-10">
            <button className="btn" onClick={guardarCfg}>💾 GUARDAR</button>
            {cfgMsg && <span className="u-fs-12">{cfgMsg}</span>}
          </div>
        </div>
      )}

      {cerrar && (
        <div className="modal-bg" onClick={() => setCerrar(null)}>
          <div className="glass" style={{ padding: 18, maxWidth: 480, width: '92%' }} onClick={e => e.stopPropagation()}>
            <b>🏁 {cerrar.status === 'programada' ? 'CERRAR VISITA' : 'VISITA'} — {cerrar.client_name}</b>
            <p className="muted" style={{ fontSize: 12, margin: '4px 0 8px' }}>Escribe el <b>feedback de la visita</b> y elige el resultado (el bot avisa al admin). O guarda solo el feedback.</p>
            <textarea data-ayuda="Qué pasó en la visita: cómo reaccionó el cliente, qué quedó pendiente. Se guarda al elegir un resultado o con “Solo guardar feedback”." value={feedbackTxt} onChange={e => setFeedbackTxt(e.target.value)}
              placeholder="📝 Feedback de la visita: qué pasó, cómo reaccionó el cliente, qué quedó pendiente, próximos pasos…"
              style={{ width: '100%', minHeight: 110, textTransform: 'none', fontSize: 13, marginBottom: 10 }} />
            <div className="u-d-f u-g-6 u-fwr u-ai-c u-mb-8">
              <span className="u-fs-11" style={{ color: '#e0b34c', fontWeight: 700 }}>🤝 ¿PROMETIÓ ALGO?</span>
              <input data-ayuda="Lo que el cliente prometió hacer (ej. traer la inicial, volver a separar). Se guarda en mayúsculas al elegir el resultado y sale en las llamadas del bot del día prometido." value={promesa.texto} onChange={e => setPromesa(p => ({ ...p, texto: e.target.value }))} placeholder="Volver a separar, traer la inicial…" style={{ flex: 1, minWidth: 160, fontSize: 12 }} />
              <input type="date" value={promesa.fecha} min={hoy} onChange={e => setPromesa(p => ({ ...p, fecha: e.target.value }))} data-ayuda="Para qué día lo prometió. Ese día sale en las llamadas del bot y la tarjeta de la visita lo resalta. Se guarda al elegir el resultado." style={{ fontSize: 12 }} />
            </div>
            <div style={{ fontSize: 11, color: '#e0b34c', fontWeight: 700, marginBottom: 5 }}>RESULTADO:</div>
            <div className="u-d-g u-g-6">
              {RESULTADOS.map(r => (
                <button key={r.v} className="btn-ghost" style={{ textAlign: 'left', borderColor: r.c + '77', color: r.c, padding: '8px 12px', fontSize: 13 }}
                  onClick={() => cerrarVisita(cerrar, r.v)}>{r.t}{cerrar.resultado === r.v ? '  ✓ (actual)' : ''}</button>
              ))}
            </div>
            <div className="u-d-f u-g-8 u-mt-12 u-fwr">
              <button className="btn-ghost" onClick={() => guardarFeedback(cerrar, feedbackTxt)}>💾 SOLO GUARDAR FEEDBACK</button>
              <button className="btn-ghost" onClick={() => setCerrar(null)}>CANCELAR</button>
            </div>
          </div>
        </div>
      )}

      <div className="glass" style={{ padding: '9px 14px', marginBottom: 12, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
        <span>📅 <b style={{ color: '#7ba7f7' }}>{prog(visSem).length}</b> esta semana</span>
        <span>🗓️ <b style={{ color: '#7ba7f7' }}>{prog(visMes).length}</b> del mes · ✅ {visMes.filter(v => v.status === 'realizada').length} realizadas</span>
        {proxima && <span>⏭️ Próxima: <b>{fmtCorta(proxima.date)} {String(proxima.time).slice(0, 5)}</b> · {proxima.client_name}{proxima.encargado_name ? ' · 👤 ' + proxima.encargado_name.split(' ')[0] : ''}</span>}
        {Object.keys(porProy).length > 0 && <span style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>🏗️ {Object.entries(porProy).map(([k, n]) => <span key={k} className="muted u-fs-11">{k.split(' ').slice(-1)[0]}:{n}</span>)}</span>}
        {Object.keys(porEnc).length > 0 && <span style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>👤 {Object.entries(porEnc).map(([k, n]) => <span key={k} className="muted u-fs-11">{k.split(' ')[0]}:{n}</span>)}</span>}
      </div>

      {/* VISITAS YA PASADAS SIN CERRAR — aquí están los botones de resultado */}
      {pendCerrar.length > 0 && (
        <div className="glass" style={{ padding: 12, marginBottom: 12, border: '1px solid rgba(224,179,76,.5)' }}>
          <b style={{ color: '#e0b34c' }}>🏁 PENDIENTES DE CERRAR ({pendCerrar.length})</b>
          <p className="muted" style={{ fontSize: 11, margin: '3px 0 8px' }}>Estas visitas ya pasaron y siguen abiertas. Ciérralas con su resultado (💰 pagó inicial, 🔖 separación, 🤔 interesado, 📅 recontactar…) para que quede registrado y el admin se entere.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
            {pendCerrar.map(v => (
              <div key={v.id} className="glass" style={{ padding: '8px 10px', borderLeft: '3px solid #e0b34c' }}>
                <b className="u-fs-12">{fmtCorta(v.date)} {String(v.time).slice(0, 5)} · {v.client_name}</b>
                <p className="muted" style={{ fontSize: 10, margin: '2px 0' }}>{v.project?.name || 'SIN PROYECTO'} · 👤 {(v.encargado_name || '').split(' ')[0] || 'ENCARGADO'}</p>
                {puedeCrear && (v.tipo === 'recontacto'
                  ? <button className="btn" style={{ fontSize: 11, padding: '3px 10px', marginTop: 2 }} onClick={() => setEstado(v, 'realizada')}>✅ MARCAR HECHO</button>
                  : <button className="btn" style={{ fontSize: 11, padding: '3px 10px', marginTop: 2 }} onClick={() => abrirCierre(v)}>🏁 CERRAR CON RESULTADO</button>)}
              </div>
            ))}
          </div>
        </div>
      )}

      {form && (
        <div ref={refForm} className="glass" style={{ padding: 14, marginBottom: 14 }}>
          <b>{form.id ? 'EDITAR VISITA' : 'NUEVA VISITA'}</b>
          <div className="form-grid u-mt-10">
            <label>Proyecto
              <select data-ayuda="El proyecto que va a visitar el cliente. Sale en la tarjeta del calendario y en los recordatorios como {proyecto}." value={form.project_id || ''} onChange={e => setForm({ ...form, project_id: e.target.value })}>
                <option value="">— ELEGIR —</option>
                {proys.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>Cliente <input data-ayuda="Nombre del cliente que hará la visita (obligatorio). Se guarda en mayúsculas." value={form.client_name || ''} onChange={e => setForm({ ...form, client_name: e.target.value })} /></label>
            <label>Celular del cliente (opcional) <input data-ayuda="Celular del cliente, 9 dígitos (ej. 987654321). Es opcional: si lo pones, el bot puede recordarle la visita por WhatsApp." value={form.client_phone || ''} onChange={e => setForm({ ...form, client_phone: e.target.value })} placeholder="9XXXXXXXX" /></label>
            <label className="span2 u-d-f u-g-6 u-ai-c" style={{ flexDirection: 'row', cursor: 'pointer', opacity: String(form.client_phone || '').replace(/\D/g, '').length >= 9 ? 1 : .5 }}
              title={cfg.recCliente ? '' : 'Los recordatorios al cliente están apagados para todas las visitas (⚙ RECORDATORIOS)'}>
              <input data-ayuda="Marcado: el bot le recuerda esta visita al cliente por WhatsApp. Solo se puede marcar si pusiste su celular. Desmárcalo si no quieres que le llegue el aviso." type="checkbox" disabled={String(form.client_phone || '').replace(/\D/g, '').length < 9}
                checked={String(form.client_phone || '').replace(/\D/g, '').length >= 9 && form.recordar_cliente !== false}
                onChange={e => setForm({ ...form, recordar_cliente: e.target.checked })} />
              🔔 Recordarle esta visita al cliente por WhatsApp{!cfg.recCliente && ' (hoy apagado para todas)'}
            </label>
            <label className="span2 u-d-f u-g-6 u-ai-c" style={{ flexDirection: 'row', cursor: 'pointer' }}>
              <input data-ayuda="Márcalo si el cliente va solo y nadie del equipo lo acompaña: ya no se piden el encargado ni su celular, y no hay a quién mandarle el recordatorio del asesor." type="checkbox" checked={!!form.sin_acompanante} onChange={e => setForm({ ...form, sin_acompanante: e.target.checked })} />
              🚶 Sin acompañante: el cliente va solo, nadie del equipo lo acompaña
            </label>
            {!form.sin_acompanante && <>
              <label>Encargado (del equipo)
                <select data-ayuda="Elige a alguien del equipo para llenar de una vez el nombre y el celular del encargado. También puedes escribirlos a mano en los campos de al lado." value="" onChange={e => elegirEncargado(e.target.value)}>
                  <option value="">— ELEGIR DEL EQUIPO —</option>
                  {equipo.map(s => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </label>
              <label>Nombre encargado <input data-ayuda="Nombre de la persona del equipo que acompaña al cliente en la visita. Se guarda en mayúsculas." value={form.encargado_name || ''} onChange={e => setForm({ ...form, encargado_name: e.target.value })} /></label>
              <label>Celular encargado <input data-ayuda="Celular del encargado, 9 dígitos (obligatorio si alguien acompaña). A ese número le llegan los recordatorios de la visita y del recontacto." value={form.encargado_phone || ''} onChange={e => setForm({ ...form, encargado_phone: e.target.value })} placeholder="9XXXXXXXX" /></label>
            </>}
            <label>Fecha <input data-ayuda="Día de la visita (obligatorio). Los recordatorios de “días antes” se cuentan desde esta fecha." type="date" value={form.date || ''} onChange={e => setForm({ ...form, date: e.target.value })} /></label>
            <label>Hora <input data-ayuda="Hora de la visita (obligatoria). Con ella se calcula el recordatorio de “horas antes”." type="time" value={form.time || ''} onChange={e => setForm({ ...form, time: e.target.value })} /></label>
            <label className="span2">Punto de encuentro <input data-ayuda="Dónde se encuentran con el cliente (obligatorio), ej. ingreso del proyecto km 10 u oficina Urbis. Se guarda en mayúsculas y va en el recordatorio como {punto}." value={form.meeting_point || ''} onChange={e => setForm({ ...form, meeting_point: e.target.value })} placeholder="EJ. INGRESO DEL PROYECTO KM 10 / OFICINA URBIS" /></label>
            <label className="span2">Notas <input data-ayuda="Opcional: algo que el equipo deba saber de esta visita (ej. va con su esposa, quiere lotes de esquina). Sale en la tarjeta y puede ir en el recordatorio como {notas}." value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
          </div>
          <div className="u-d-f u-g-8 u-mt-10">
            <button className="btn-primary" style={{ padding: '.5rem 1.2rem' }} onClick={guardar}>GUARDAR</button>
            <button className="btn-ghost" onClick={() => setForm(null)}>CANCELAR</button>
          </div>
        </div>
      )}

      {/* VISTA SEMANA (detalle) */}
      {vista === 'semana' && (
        <div className="cal-semana">
          {diasSemana.map(iso => {
            const d = new Date(iso + 'T12:00:00')
            const vs = delDia(iso)
            return (
              <div key={iso} className="glass cal-sem-dia" style={{ padding: 8, border: iso === hoy ? '1.5px solid rgba(156,203,134,.6)' : undefined }}>
                <div className="u-ta-c u-mb-6">
                  <div className="muted u-fs-10 u-fw-7">{d.toLocaleDateString('es-PE', { weekday: 'short' }).toUpperCase()}</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: iso === hoy ? '#9ccb86' : undefined }}>{d.getDate()}</div>
                </div>
                {vs.map(Card)}
                {puedeCrear && <button className="btn-ghost" style={{ width: '100%', fontSize: 10, padding: '3px 0' }} onClick={() => setForm({ date: iso, time: '10:00' })}>+ VISITA</button>}
              </div>
            )
          })}
        </div>
      )}

      {/* VISTA MES GRANDE (con las visitas dentro de cada día) */}
      {vista === 'mes' && (
        <div className="glass u-p-12">
          <div className="cal-mes" style={{ marginBottom: 5 }}>
            {['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'].map(d => <div key={d} className="muted u-fs-11 u-ta-c u-fw-7">{d}</div>)}
          </div>
          <div className="cal-mes">
            {celdas.map((n, i) => {
              if (!n) return <div key={i} />
              const iso = mes + '-' + String(n).padStart(2, '0')
              const vs = visitas.filter(v => v.date === iso).sort((a, b) => String(a.time).localeCompare(String(b.time)))
              return (
                <div key={i} className="cal-dia" onClick={celular ? () => { setSemana(lunesDe(iso)); setVista('semana') } : undefined} style={{ borderRadius: 8, border: iso === hoy ? '1.5px solid rgba(156,203,134,.6)' : '1px solid rgba(255,255,255,.07)', background: iso === hoy ? 'rgba(156,203,134,.06)' : 'rgba(255,255,255,.02)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div className="u-d-f u-jc-sb u-ai-c">
                    <span style={{ fontSize: 12, fontWeight: iso === hoy ? 800 : 600, color: iso === hoy ? '#9ccb86' : undefined }}>{n}</span>
                    {puedeCrear && !celular && <button className="btn-ghost" style={{ padding: '0 6px', fontSize: 12, lineHeight: 1.3 }} title="Nueva visita" onClick={() => setForm({ date: iso, time: '10:00' })}>+</button>}
                  </div>
                  {celular && vs.length > 0 && <b className="cal-n">{vs.length}</b>}
                  {!celular && vs.slice(0, 4).map(v => {
                    const e = EST[v.status] || EST.programada
                    return (
                      <button key={v.id} title={`${String(v.time).slice(0, 5)} · ${v.client_name} · ${v.project?.name || 'sin proyecto'} · ${v.encargado_name || ''} · ${e.t}`}
                        onClick={() => (v.status === 'programada' && puedeCrear) ? setForm({ ...v, time: String(v.time).slice(0, 5) }) : setVista('semana') || setSemana(lunesDe(iso))}
                        style={{ textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', background: e.c + '22', color: 'inherit', border: 'none', borderLeft: `2px solid ${e.c}`, borderRadius: 4, padding: '1px 5px', fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {e.i} {String(v.time).slice(0, 5)} {(v.client_name || '').split(' ')[0]}
                      </button>
                    )
                  })}
                  {!celular && vs.length > 4 && <button className="btn-ghost" style={{ fontSize: 9, padding: '0 4px' }} onClick={() => { setSemana(lunesDe(iso)); setVista('semana') }}>+{vs.length - 4} más</button>}
                </div>
              )
            })}
          </div>
          <p className="muted u-fs-10 u-mt-8">{celular ? 'Toca un día para ver sus visitas · ' : <>Clic en el <b>+</b> para agregar · clic en una visita para editarla · </>}<b>{prog(visMes).length}</b> programadas este mes.</p>
        </div>
      )}
    </div>
  )
}
