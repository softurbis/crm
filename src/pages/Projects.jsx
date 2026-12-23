import { useEffect, useState } from 'react'
import { EMPRESA_CONSORCIO } from '../lib/consorcio'
import { supabase } from '../lib/supabase'
import { upload } from '../lib/archivos'
import { useMsg } from '../lib/saveFx'
import { confirmar } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'
import { PALETA_PROYECTOS, useProject } from '../context/ProjectContext'
import { useMostrarAlAbrir } from '../lib/useMostrarAlAbrir'
import FacturadorProyecto from '../components/FacturadorProyecto'


const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })
const hoyISO = () => new Date().toISOString().slice(0, 10)

function diasPara(fecha) {
  if (!fecha) return null
  return Math.ceil((new Date(fecha + 'T12:00:00') - new Date(hoyISO() + 'T12:00:00')) / 86400000)
}


function LegalChip({ label, expiry, docUrl }) {
  const d = diasPara(expiry)
  if (!expiry || !docUrl) return <span className="chip-legal bad">&#9888; {label}: FALTA {!docUrl ? 'DOCUMENTO' : 'FECHA'}</span>
  if (d < 0) return <span className="chip-legal bad">&#9940; {label}: VENCIDA HACE {Math.abs(d)} DIAS</span>
  if (d <= 30) return <span className="chip-legal warn2">&#9888; {label}: VENCE EN {d} DIAS</span>
  return <span className="chip-legal ok2">&#10004; {label}: VIGENTE ({d} dias)</span>
}

export default function Projects() {
  const { role, puedeCorregir, esJefe } = useAuth()
  const canEdit = esJefe   // administrador, superusuario y operador: editan el proyecto y sus cuentas
  // quién factura y con qué RUC es configuración: no la toca el operador
  const configuraFact = ['admin', 'superuser'].includes(role)
  const { recargarProyectos } = useProject()
  // el estado del WhatsApp del proyecto y el interruptor del bot son configuración
  // de WhatsApp: el operador no los ve
  const configuraWsp = ['admin', 'superuser'].includes(role)
  const [migra, setMigra] = useState(false)
  const [projects, setProjects] = useState([])
  const [stats, setStats] = useState({})
  const [accounts, setAccounts] = useState([])
  const [edit, setEdit] = useState(null)       // id | 'nuevo' | null
  const refForm = useMostrarAlAbrir(edit)
  const [f, setF] = useState({})
  const [fLiteral, setFLiteral] = useState(null)
  const [fPoder, setFPoder] = useState(null)
  const [fPlano, setFPlano] = useState(null)
  const [fFoto1, setFFoto1] = useState(null)
  const [fFoto2, setFFoto2] = useState(null)
  const [fFoto3, setFFoto3] = useState(null)
  const [fVideo, setFVideo] = useState(null)
  const [fBrochure, setFBrochure] = useState(null)
  const [fLogo, setFLogo] = useState(null)
  const [na, setNa] = useState({})
  const [msg, setMsg] = useMsg(null)
  const [busy, setBusy] = useState(false)
  // números de WhatsApp (wa_sessions). Desde el 27 oct 2026 solo late el 960 por la
  // API oficial de Meta: ya no hay QR ni celular que vincular (Baileys apagado).
  const [sesiones, setSesiones] = useState([])

  // [columna, etiqueta, obligatorio, clase, ayuda al pasar el mouse]
  const CAMPOS = [
    ['name', 'Nombre del proyecto', true, '', 'Escribe el nombre comercial del proyecto, ej. LAS PRADERAS DE CASHIBO. Se guarda en mayúsculas y es el que sale en el menú, el selector, los contratos y la web.'],
    ['description', 'Descripcion del proyecto', true, 'span2', 'Escribe en pocas líneas qué es el proyecto (ubicación, servicios, atractivos). Sale en la tarjeta de esta pantalla y la usa el agente de ventas para presentarlo.'],
    ['how_to_arrive', 'Como llegar (referencia escrita)', true, 'span2', 'Escribe cómo llegar con referencias, ej. "Km 12 de la Federico Basadre, entrando por el grifo". Sale como COMO LLEGAR en la tarjeta del proyecto.'],
    ['latitude', 'Latitud (ej. -8.3456)', true, '', 'Latitud del proyecto en grados decimales, con signo menos (ej. -8.3456). Cópiala de Google Maps; si no hay link de Maps, con ella y la longitud se arma la ubicación.'],
    ['longitude', 'Longitud (ej. -74.5678)', true, '', 'Longitud del proyecto en grados decimales, con signo menos (ej. -74.5678). Cópiala de Google Maps junto con la latitud.'],
    ['maps_url', 'Link de Google Maps', true, '', 'Pega el link de Google Maps del terreno (Compartir → Copiar vínculo). El agente de ventas lo manda como ubicación y sale como 📍 MAPS en la tarjeta.'],
    ['facebook_url', 'Link de Facebook', false, '', 'Opcional. Pega el link de la página de Facebook del proyecto; sale como enlace FACEBOOK en la tarjeta.'],
    ['instagram_url', 'Link de Instagram', false, '', 'Opcional. Pega el link del perfil de Instagram del proyecto; sale como enlace INSTAGRAM en la tarjeta.'],
    ['partida_number', 'Partida registral N.', true, '', 'Escribe el número de partida registral (SUNARP) del terreno, tal como figura en la copia literal. Se cita en los contratos de compraventa.'],
    ['titular_name', 'Titular (vendedor en contratos)', true, '', 'Nombre completo del dueño del terreno, como en su DNI. Aparece como el vendedor en los contratos que genera el sistema.'],
    ['titular_dni', 'DNI del titular', true, '', 'DNI del titular del terreno (8 dígitos). Va junto a su nombre en los contratos.'],
    ['titular_phone', 'WhatsApp oficial', true, '', 'Número de WhatsApp oficial del proyecto, con código de país, ej. 51960487000. Se muestra en la ficha del contrato.'],
    ['vista360_url', 'Link vista 360 (tour virtual)', false, '', 'Opcional. Pega el link del recorrido 360° o tour virtual del proyecto para tenerlo a mano en su ficha.'],
    ['office_address', 'Direccion de oficina', true, 'span2', 'Dirección de la oficina de ventas. El agente de ventas la da como punto de encuentro para las visitas y sale en la tarjeta del proyecto.'],
  ]

  async function load() {
    const [p, l, i, g, a] = await Promise.all([
      supabase.from('projects').select('*').neq('empresa', EMPRESA_CONSORCIO).order('created_at'),
      supabase.from('lots').select('project_id, status').neq('status', 'eliminado'),   // eliminado = ya no existe, no cuenta
      supabase.from('daily_income').select('project_id, amount'),
      supabase.from('expenses').select('project_id, amount'),
      supabase.from('financial_accounts').select('*'),
    ])
    setProjects(p.data || []); setAccounts(a.data || [])
    const st = {}
    for (const pr of p.data || []) st[pr.id] = { lotes: {}, ingresos: 0, gastos: 0, total: 0 }
    for (const x of l.data || []) if (st[x.project_id]) { st[x.project_id].lotes[x.status] = (st[x.project_id].lotes[x.status] || 0) + 1; st[x.project_id].total++ }
    for (const x of i.data || []) if (st[x.project_id]) st[x.project_id].ingresos += Number(x.amount)
    for (const x of g.data || []) if (st[x.project_id]) st[x.project_id].gastos += Number(x.amount)
    setStats(st)
  }
  useEffect(() => { load() }, [])

  // ---- WHATSAPP DEL PROYECTO ----
  // Desde el 27 oct 2026 todo sale por el +51 960 487 000 (API oficial de Meta,
  // conectado por C-Soft). Ya no se vincula ningún celular: aquí solo se ve si el
  // número del proyecto es el oficial (en línea) o uno anterior (apagado, historial),
  // y el interruptor LEADS del número que sigue atendiendo.
  async function cargarSesiones() {
    const { data, error } = await supabase.from('wa_sessions')
      .select('id, label, phone, estado, project_id, latido, is_corporate, leads_activo')
    if (error) return   // sql/30 sin correr: la sección simplemente no aparece
    setSesiones(data || [])
  }
  useEffect(() => {
    if (!configuraWsp) return
    cargarSesiones()
    const t = setInterval(() => { if (!document.hidden) cargarSesiones() }, 60000)
    return () => clearInterval(t)
  }, [configuraWsp])

  const sesionDe = pid => sesiones.find(s => s.project_id === pid) || null
  const sesionViva = s => s && s.latido && (Date.now() - new Date(s.latido).getTime()) < 120000
  async function setSesion(id, campos) {
    const { error } = await supabase.from('wa_sessions').update(campos).eq('id', id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    cargarSesiones()
  }

  // habilitar/deshabilitar el proyecto para el bot de leads
  async function toggleBot(p) {
    const nuevo = p.bot_enabled === false   // si estaba NO -> SÍ, y viceversa
    setProjects(ps => ps.map(x => x.id === p.id ? { ...x, bot_enabled: nuevo } : x))  // optimista
    const { error } = await supabase.from('projects').update({ bot_enabled: nuevo }).eq('id', p.id)
    if (error) { setProjects(ps => ps.map(x => x.id === p.id ? { ...x, bot_enabled: !nuevo } : x)); setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    setMsg({ ok: true, t: 'EL BOT ' + (nuevo ? 'ATIENDE' : 'YA NO ATIENDE') + ' ' + p.name + ' — EFECTIVO EN MAX. 1 MIN' })
  }

  function abrirForm(p) {
    setEdit(p ? p.id : 'nuevo')
    const base = {}
    for (const [k] of CAMPOS) base[k] = p?.[k] ?? ''
    base.color = p?.color ?? ''
    base.empresa = p?.empresa ?? 'URBIS'
    base.copia_literal_expiry = p?.copia_literal_expiry ?? ''
    base.copia_literal_note = p?.copia_literal_note ?? ''
    base.bot_knowledge = p?.bot_knowledge ?? ''
    base.poder_expiry = p?.poder_expiry ?? ''
    base.carta_poder_note = p?.carta_poder_note ?? ''
    base.representante_nombre = p?.representante_nombre ?? ''
    base.representante_dni = p?.representante_dni ?? ''
    base.representante_texto = p?.representante_texto ?? ''
    setF(base); setFLiteral(null); setFPoder(null); setFPlano(null); setFFoto1(null); setFFoto2(null); setFFoto3(null); setFVideo(null); setFBrochure(null); setFLogo(null); setMsg(null)
  }

  async function guardar(e) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      const p = edit !== 'nuevo' ? projects.find(x => x.id === edit) : null
      if (!f.copia_literal_expiry) throw new Error('La fecha de vencimiento de la partida es obligatoria.')
      if (edit === 'nuevo' && !fLiteral) throw new Error('Debes subir la copia literal / partida registral (documento obligatorio).')
      if ((fPoder || p?.carta_poder_url) && !f.poder_expiry) throw new Error('Si hay carta poder, su vigencia es obligatoria.')

      let literalUrl = p?.copia_literal_url || null
      let poderUrl = p?.carta_poder_url || null
      if (fLiteral) literalUrl = await upload('legal/partida', fLiteral)
      if (fPoder) poderUrl = await upload('legal/poder', fPoder)

      let planoUrl = p?.plano_url || null
      let foto1 = p?.foto1_url || null, foto2 = p?.foto2_url || null, foto3 = p?.foto3_url || null
      let videoUrl = p?.video_url || null
      let brochureUrl = p?.brochure_url || null
      let logoUrl = p?.logo_url || null
      if (fLogo) logoUrl = await upload('brand/logo', fLogo)
      if (fBrochure) brochureUrl = await upload('bot/brochure', fBrochure)
      if (fPlano) planoUrl = await upload('bot/plano', fPlano)
      if (fFoto1) foto1 = await upload('bot/foto1', fFoto1)
      if (fFoto2) foto2 = await upload('bot/foto2', fFoto2)
      if (fFoto3) foto3 = await upload('bot/foto3', fFoto3)
      if (fVideo) {
        if (fVideo.size > 15 * 1024 * 1024) throw new Error('El video debe pesar maximo 15 MB para WhatsApp.')
        videoUrl = await upload('bot/video', fVideo)
      }

      const payload = {}
      for (const [k, , req] of CAMPOS) {
        const v = (String(f[k] ?? '')).trim()
        if (req && !v) throw new Error('Campo obligatorio: ' + k.replace(/_/g, ' '))
        payload[k] = k.includes('url') || k === 'latitude' || k === 'longitude' ? (v || null) : (v.toUpperCase() || null)
      }
      payload.latitude = f.latitude ? Number(f.latitude) : null
      payload.longitude = f.longitude ? Number(f.longitude) : null
      payload.color = f.color || null        // color identificador (menu y selector)
      // la empresa agrupa el selector (CENTURY / URBIS, sql/200): solo si la base ya la tiene
      if ('empresa' in (p || projects[0] || {})) {
        const emp = String(f.empresa || '').toUpperCase().trim() || 'URBIS'
        if (emp.length < 2 || emp.length > 40) throw new Error('La empresa debe tener entre 2 y 40 letras (URBIS, CENTURY…).')
        payload.empresa = emp
      }
      payload.copia_literal_url = literalUrl
      payload.copia_literal_expiry = f.copia_literal_expiry || null
      payload.copia_literal_note = (f.copia_literal_note || '').trim() || null
      payload.carta_poder_url = poderUrl
      payload.poder_expiry = f.poder_expiry || null
      payload.carta_poder_note = (f.carta_poder_note || '').trim() || null
      // el apoderado del contrato "con poder" (sql/150): sin nombre no se ofrece ese formato
      payload.representante_nombre = (f.representante_nombre || '').trim().toUpperCase() || null
      payload.representante_dni = (f.representante_dni || '').trim() || null
      payload.representante_texto = (f.representante_texto || '').trim() || null
      payload.bot_knowledge = f.bot_knowledge || null
      payload.plano_url = planoUrl
      payload.brochure_url = brochureUrl
      payload.logo_url = logoUrl
      payload.foto1_url = foto1
      payload.foto2_url = foto2
      payload.foto3_url = foto3
      payload.video_url = videoUrl

      const r = edit === 'nuevo'
        ? await supabase.from('projects').insert(payload)
        : await supabase.from('projects').update(payload).eq('id', edit)
      if (r.error) throw new Error(r.error.message)
      setMsg({ ok: true, t: edit === 'nuevo' ? 'PROYECTO CREADO' : 'PROYECTO ACTUALIZADO' })
      setEdit(null); load()
    } catch (err) { setMsg({ ok: false, t: 'ERROR: ' + err.message }) }
    setBusy(false)
  }

  async function agregarCuenta(pid) {
    if (!na.name) return
    const { error } = await supabase.from('financial_accounts').insert({
      project_id: pid, name: (na.name || '').toUpperCase(),
      type: na.type || 'bank', account_number: na.account_number || null,
      cci: na.cci || null, holder_name: (na.holder || '').toUpperCase() || null,
    })
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: 'CUENTA AGREGADA' })
    setNa({}); load()
  }

  const pcur = edit && edit !== 'nuevo' ? projects.find(x => x.id === edit) : null

  const FORM = (
    <form ref={refForm} className="glass form-card" onSubmit={guardar}>
      <p><b>{edit === 'nuevo' ? 'NUEVO PROYECTO' : 'EDITAR PROYECTO'}</b> — todos los campos marcados son obligatorios.</p>
      <div className="form-grid">
        {CAMPOS.map(([k, label, req, cls, ayuda]) => (
          <label key={k} className={cls || ''}>
            {label} {req && <b className="bad">*</b>}
            <input value={f[k] ?? ''} required={req} data-ayuda={ayuda}
              style={k.includes('url') ? { textTransform: 'none' } : {}}
              onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} />
          </label>
        ))}
        {/* color identificador: se ve en el menu izquierdo y en el selector de proyecto */}
        <label className="span2">Color del proyecto <span className="muted small">(lo distingue en el menu y en el selector)</span>
          <div className="color-pick">
            {PALETA_PROYECTOS.map(c => (
              <button type="button" key={c} title={c}
                className={`color-op ${(f.color || '').toLowerCase() === c.toLowerCase() ? 'on' : ''}`}
                style={{ '--co': c }} onClick={() => setF(x => ({ ...x, color: c }))} />
            ))}
            <input type="color" value={f.color || '#8fd16f'} data-ayuda="Elige un color distinto a los de la paleta. Ese color identifica al proyecto en el menú izquierdo y en el selector de proyecto."
              onChange={e => setF(x => ({ ...x, color: e.target.value }))} className="color-libre" />
            {f.color && <button type="button" className="link-btn" onClick={() => setF(x => ({ ...x, color: '' }))}>quitar</button>}
          </div>
        </label>
        {/* la empresa: separa la lista de proyectos del menú en CENTURY y URBIS (sql/200) */}
        {'empresa' in (pcur || projects[0] || {}) && (
          <label>Empresa <span className="muted small">(agrupa la lista de proyectos del menú)</span>
            <input list="empresas-proyecto" value={f.empresa || ''} placeholder="URBIS" data-ayuda="Escribe o elige la empresa dueña de la marca: URBIS o CENTURY. Agrupa la lista de proyectos del menú; entre 2 y 40 letras, si lo dejas vacío queda URBIS."
              onChange={e => setF(x => ({ ...x, empresa: e.target.value }))} />
            <datalist id="empresas-proyecto">
              {[...new Set(['URBIS', 'CENTURY', ...projects.map(x => x.empresa).filter(Boolean)])].map(e => <option key={e} value={e} />)}
            </datalist>
          </label>
        )}
        <label>Partida / copia literal (PDF o foto) {edit === 'nuevo' && <b className="bad">*</b>}
          <input type="file" accept="image/*,.pdf" data-ayuda="Sube la copia literal o partida registral vigente (PDF o foto). Es obligatoria al crear el proyecto; si subes otra, reemplaza a la anterior." onChange={e => setFLiteral(e.target.files[0] || null)} />
          <input className="u-tt-n u-mt-4" value={f.copia_literal_note || ''} placeholder="nota / comentario del documento" data-ayuda="Opcional. Anota algo sobre la partida, ej. de qué fecha es o qué falta tramitar."
            onChange={e => setF(x => ({ ...x, copia_literal_note: e.target.value }))} />
        </label>
        <label>Vencimiento de la partida <b className="bad">*</b>
          <input type="date" value={f.copia_literal_expiry || ''} required data-ayuda="Fecha en que vence la copia literal. Es obligatoria: con ella el chip PARTIDA se pone en ámbar 30 días antes y en rojo cuando ya venció."
            onChange={e => setF(x => ({ ...x, copia_literal_expiry: e.target.value }))} />
        </label>
        <label>Carta poder (si aplica)
          <input type="file" accept="image/*,.pdf" data-ayuda="Solo si alguien firma con poder del titular: sube la carta poder (PDF o foto). Si la subes, la vigencia del poder se vuelve obligatoria." onChange={e => setFPoder(e.target.files[0] || null)} />
          <input className="u-tt-n u-mt-4" value={f.carta_poder_note || ''} placeholder="nota / comentario del documento" data-ayuda="Opcional. Anota algo sobre la carta poder, ej. a quién se otorgó o ante qué notaría."
            onChange={e => setF(x => ({ ...x, carta_poder_note: e.target.value }))} />
        </label>
        <label>Vigencia del poder
          <input type="date" value={f.poder_expiry || ''} data-ayuda="Fecha hasta la que vale la carta poder. Obligatoria si hay carta poder; activa el chip PODER que avisa cuando está por vencer o vencido."
            onChange={e => setF(x => ({ ...x, poder_expiry: e.target.value }))} />
        </label>
        <p className="span2 u-m-800"><b>✍ CONTRATO CON PODER</b> — si se llena, al generar el contrato se elige: el de siempre (firma el titular) o el de su apoderado, que firma por él.</p>
        <label>Apoderado que firma (nombre)
          <input value={f.representante_nombre || ''} placeholder="ej. JOSE MACEDO SANCHEZ" data-ayuda="Nombre completo del apoderado que firma por el titular. Si lo llenas, al generar el contrato se podrá elegir el formato “con poder”; vacío, ese formato no se ofrece."
            onChange={e => setF(x => ({ ...x, representante_nombre: e.target.value }))} />
        </label>
        <label>DNI del apoderado
          <input value={f.representante_dni || ''} data-ayuda="DNI del apoderado (8 dígitos). Se usa en el contrato con poder."
            onChange={e => setF(x => ({ ...x, representante_dni: e.target.value }))} />
        </label>
        <label className="span2">Texto que va después de "debidamente representada por" (datos del apoderado y de su poder)
          <textarea className="u-tt-n" rows={3} value={f.representante_texto || ''} data-ayuda="Texto que se pega en el contrato con poder justo después de “debidamente representada por”: datos del apoderado, su DNI, domicilio y la escritura del poder."
            placeholder="el Sr. ..., peruano, identificado con DNI N.º ..., con domicilio en ..., según otorgamiento de poder por escritura pública N.º ..."
            onChange={e => setF(x => ({ ...x, representante_texto: e.target.value }))} />
        </label>
        <label>Logo del proyecto (para el contrato) {pcur?.logo_url && <a className="u-tt-n" href={pcur.logo_url} target="_blank" rel="noreferrer">ver actual</a>}
          <input type="file" accept="image/*" data-ayuda="Sube el logo del proyecto en imagen (PNG o JPG). Se usa en el encabezado del contrato." onChange={e => setFLogo(e.target.files[0] || null)} />
        </label>
        <p className="span2 u-m-800"><b>📎 MATERIAL DEL BOT (WhatsApp)</b> — el agente lo envía en la conversación cuando el cliente pide plano, fotos o video.</p>
        <label>Plano actualizado (imagen o PDF) {pcur?.plano_url && <a className="u-tt-n" href={pcur.plano_url} target="_blank" rel="noreferrer">ver actual</a>}
          <input type="file" accept="image/*,.pdf" data-ayuda="Sube el plano de lotes actualizado (imagen o PDF). El agente de WhatsApp lo envía cuando el cliente pide el plano." onChange={e => setFPlano(e.target.files[0] || null)} />
        </label>
        <label>Brochure (PDF o imagen) {pcur?.brochure_url && <a href={pcur.brochure_url} target="_blank" rel="noreferrer">ver actual</a>}
          <input type="file" accept="image/*,.pdf" data-ayuda="Sube el brochure del proyecto (PDF o imagen). El agente de WhatsApp lo comparte con los interesados." onChange={e => setFBrochure(e.target.files[0] || null)} />
        </label>
        <label>Foto 1 {pcur?.foto1_url && <a href={pcur.foto1_url} target="_blank" rel="noreferrer">ver</a>}
          <input type="file" accept="image/*" data-ayuda="Sube una foto del proyecto (JPG o PNG). El agente de WhatsApp la envía cuando el cliente pide fotos." onChange={e => setFFoto1(e.target.files[0] || null)} />
        </label>
        <label>Foto 2 {pcur?.foto2_url && <a href={pcur.foto2_url} target="_blank" rel="noreferrer">ver</a>}
          <input type="file" accept="image/*" data-ayuda="Sube una segunda foto del proyecto (JPG o PNG). El agente de WhatsApp la envía cuando el cliente pide fotos." onChange={e => setFFoto2(e.target.files[0] || null)} />
        </label>
        <label>Foto 3 {pcur?.foto3_url && <a href={pcur.foto3_url} target="_blank" rel="noreferrer">ver</a>}
          <input type="file" accept="image/*" data-ayuda="Sube una tercera foto del proyecto (JPG o PNG). El agente de WhatsApp la envía cuando el cliente pide fotos." onChange={e => setFFoto3(e.target.files[0] || null)} />
        </label>
        <label>Video (MP4, máx. 15 MB) {pcur?.video_url && <a href={pcur.video_url} target="_blank" rel="noreferrer">ver</a>}
          <input type="file" accept="video/mp4,video/*" data-ayuda="Sube un video corto del proyecto en MP4, de 15 MB como máximo (límite de WhatsApp). El agente lo comparte cuando el cliente pide video." onChange={e => setFVideo(e.target.files[0] || null)} />
        </label>
      </div>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}
      <div>
        <button className="btn-primary" disabled={busy}>{busy ? 'Guardando...' : 'Guardar proyecto'}</button>{' '}
        <button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Cancelar</button>
      </div>
    </form>
  )

  return (
    <>
      <div className="toolbar">
        <h1 className="u-m0 u-f1">Proyectos</h1>
        {puedeCorregir && <button className="btn-ghost" onClick={() => setMigra(!migra)}>&#128229; Migración masiva</button>}
        {canEdit && <button className="btn-primary" onClick={() => abrirForm(null)}>+ Nuevo proyecto</button>}
      </div>
      {msg && !edit && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}

      {migra && puedeCorregir && (
        <div className="glass form-card u-mxw-n">
          <p><b>&#128229; MIGRACION MASIVA DE UN PROYECTO</b> <span className="muted small">(cargar un proyecto que ya venia operando: lotes, clientes, ventas, cuotas y pagos historicos)</span></p>
          <p style={{ margin: '8px 0' }}>
            <a className="btn-primary btn-link" href={import.meta.env.BASE_URL + 'PLANTILLA-MIGRACION-PROYECTO.xlsx'} download>&#11015; Descargar formato Excel</a>
          </p>
          <div className="hint">
            <p><b>1.</b> Crea el proyecto aqui con "+ Nuevo proyecto" (nombre, titular, cuentas bancarias, tasa de mora).</p>
            <p><b>2.</b> Descarga el formato y llena las hojas EN ORDEN (la hoja LEEME trae todas las reglas): 1-LOTES &#8594; 2-CLIENTES &#8594; 3-VENDEDORES &#8594; 4-CUENTAS &#8594; 5-SEPARACIONES vigentes &#8594; 6-VENTAS &#8594; 7-PAGOS historicos &#8594; 8-GASTOS (opcional).</p>
            <p><b>3.</b> Entrega el Excel lleno en el chat de Claude (proyecto Sistema CRM): "genera el SQL de migracion de [nombre del proyecto]".</p>
            <p><b>4.</b> Se valida que todo cuadre (lotes vs ventas vs pagos) y se genera el script de carga para Supabase. El cronograma de cuotas y la aplicacion de pagos a las cuotas mas antiguas se calculan solos &#8212; igual que se migro Las Praderas de Cashibo.</p>
          </div>
        </div>
      )}
      {edit === 'nuevo' && FORM}

      {projects.map(p => {
        const s = stats[p.id] || { lotes: {}, ingresos: 0, gastos: 0, total: 0 }
        return (
          <div className="glass form-card" key={p.id}>
            <div className="modal-head">
              <h2>{p.name}</h2>
              {configuraWsp && <button className={`chip ${p.bot_enabled === false ? '' : 'on'}`} style={{ fontSize: 12 }}
                title={p.bot_enabled === false ? 'El bot NO atiende este proyecto: no lo detecta ni lo ofrece a los leads. Clic para activarlo.' : 'El bot atiende este proyecto. Clic para desactivarlo.'}
                onClick={() => toggleBot(p)}>{p.bot_enabled === false ? '🤖 Bot: NO' : '🤖 Bot: SÍ'}</button>}
              {canEdit && <button className="btn-ghost" onClick={() => edit === p.id ? setEdit(null) : abrirForm(p)}>{edit === p.id ? 'Cerrar' : 'Editar'}</button>}
            </div>

            <p>
              <LegalChip label="PARTIDA" expiry={p.copia_literal_expiry} docUrl={p.copia_literal_url} />{' '}
              {(p.carta_poder_url || p.poder_expiry) && <LegalChip label="PODER" expiry={p.poder_expiry} docUrl={p.carta_poder_url} />}
              {p.copia_literal_url && <> <a href={p.copia_literal_url} target="_blank" rel="noreferrer" className="small">VER PARTIDA</a></>}
              {p.carta_poder_url && <> | <a href={p.carta_poder_url} target="_blank" rel="noreferrer" className="small">VER PODER</a></>}
            </p>

            {/* WhatsApp del proyecto: desde el 27 oct todo va por el 960 oficial (Cloud API) */}
            {configuraWsp && (() => {
              const ses = sesionDe(p.id)
              const viva = sesionViva(ses)
              return (
                <div style={{ display: 'flex', gap: 9, alignItems: 'center', flexWrap: 'wrap', padding: '9px 0', borderTop: '1px solid rgba(255,255,255,.07)', borderBottom: '1px solid rgba(255,255,255,.07)', margin: '10px 0' }}>
                  <span className="u-fs-15">{viva ? '☁️' : '⏸'}</span>
                  <b className="u-fs-13">WhatsApp del proyecto:</b>
                  {viva ? (
                    <span className="muted u-fs-13">
                      🟢 <b>+51 960 487 000</b> · número oficial (API de Meta) · aquí entran leads y clientes de todos los proyectos
                    </span>
                  ) : (
                    <span className="muted u-fs-13">
                      sale por el <b>+51 960 487 000</b> (número oficial de todos los proyectos)
                      {ses?.phone ? ' · el número anterior +' + ses.phone + ' quedó apagado: sus chats siguen como historial' : ''}
                    </span>
                  )}
                  {viva && ses && (
                    <button className="btn-ghost" style={{ fontSize: 10, borderColor: ses.leads_activo !== false ? '#9ccb86' : '#8b95a1', color: ses.leads_activo !== false ? '#9ccb86' : '#8b95a1' }}
                      title={ses.leads_activo !== false ? 'El bot atiende a los interesados que escriban al 960. Clic para apagarlo (solo humano).' : 'El bot NO responde a interesados en el 960. Clic para encenderlo.'}
                      onClick={() => setSesion(ses.id, { leads_activo: !(ses.leads_activo !== false) })}>
                      🤖 LEADS {ses.leads_activo !== false ? 'ON' : 'OFF'}</button>
                  )}
                </div>
              )
            })()}

            {/* quién factura los cobros de este proyecto, con su marca (sql/113) */}
            <FacturadorProyecto proyecto={p} puedeEditar={configuraFact} setMsg={setMsg}
              onGuardado={() => { load(); recargarProyectos() }} />

            <div className="cards">
              <div className="card glass"><p className="muted">Recaudado</p><p className="kpi">{soles(s.ingresos)}</p></div>
              <div className="card glass"><p className="muted">Gastos</p><p className="kpi">{soles(s.gastos)}</p></div>
              <div className="card glass"><p className="muted">Balance</p><p className="kpi">{soles(s.ingresos - s.gastos)}</p></div>
              <div className="card glass"><p className="muted">Lotes</p><p className="kpi">{s.total}</p></div>
            </div>
            <p>
              <span className="ok">&#9679; {s.lotes.disponible || 0} disponibles</span>{' '}
              <span style={{ color: '#4f83c2' }}>&#9679; {s.lotes.vendido || 0} vendidos</span>{' '}
              <span className="warn">&#9679; {s.lotes.separado || 0} separados</span>{' '}
              <span style={{ color: '#9a6bc9' }}>&#9679; {s.lotes.expropiado || 0} expropiados</span>{' '}
              <span className="bad">&#9679; {s.lotes.invadido || 0} invadidos</span>
            </p>
            {p.description && <p className="muted small">{p.description}</p>}
            {p.how_to_arrive && <p className="muted small">COMO LLEGAR: {p.how_to_arrive}</p>}
            <p className="small">
              {p.maps_url && <a href={p.maps_url} target="_blank" rel="noreferrer">&#128205; MAPS</a>}
              {p.facebook_url && <> | <a href={p.facebook_url} target="_blank" rel="noreferrer">FACEBOOK</a></>}
              {p.instagram_url && <> | <a href={p.instagram_url} target="_blank" rel="noreferrer">INSTAGRAM</a></>}
              {p.latitude && <span className="muted"> | {p.latitude}, {p.longitude}</span>}
              {p.partida_number && <span className="muted"> | PARTIDA N. {p.partida_number}</span>}
            </p>
            <p className="muted small">TITULAR: {p.titular_name || '-'} (DNI {p.titular_dni || '-'}) | OFICINA: {p.office_address || '-'}</p>

            {edit === p.id && FORM}

            <hr />
            <p><b>CUENTAS DE COBRO:</b></p>
            {accounts.filter(a => a.project_id === p.id).map(a => (
              <p key={a.id} className={a.active ? '' : 'muted'}>
                &#127974; {a.name} {a.account_number ? `| CTA ${a.account_number}` : ''} {a.cci ? `| CCI ${a.cci}` : ''} {a.holder_name ? `| ${a.holder_name}` : ''}
                {!a.active && ' (INACTIVA)'}
                {canEdit && <button className="link-btn u-ml-8"
                  onClick={async () => { await supabase.from('financial_accounts').update({ active: !a.active }).eq('id', a.id); load() }}>
                  {a.active ? 'desactivar' : 'activar'}</button>}
              </p>
            ))}
            {canEdit && (
              <div className="form-grid">
                <label>Banco/billetera <input value={na.name || ''} data-ayuda="Escribe el banco o la billetera, ej. BCP, BBVA, YAPE. Sin este nombre la cuenta no se agrega; queda como cuenta de cobro del proyecto." onChange={e => setNa(x => ({ ...x, name: e.target.value }))} /></label>
                <label>Tipo
                  <select value={na.type || 'bank'} data-ayuda="Elige BANCO si es una cuenta bancaria o BILLETERA DIGITAL si es Yape, Plin u otra app de pagos." onChange={e => setNa(x => ({ ...x, type: e.target.value }))}>
                    <option value="bank">BANCO</option><option value="digital_wallet">BILLETERA DIGITAL</option>
                  </select>
                </label>
                <label>N cuenta <input value={na.account_number || ''} data-ayuda="Número de la cuenta o del celular de la billetera, tal como lo verá el cliente para depositar. Opcional." onChange={e => setNa(x => ({ ...x, account_number: e.target.value }))} /></label>
                <label>CCI <input value={na.cci || ''} data-ayuda="Código de cuenta interbancario (20 dígitos), para transferencias desde otros bancos. Opcional." onChange={e => setNa(x => ({ ...x, cci: e.target.value }))} /></label>
                <label>Titular <input value={na.holder || ''} data-ayuda="Nombre del titular de la cuenta, como figura en el banco. Se guarda en mayúsculas. Opcional." onChange={e => setNa(x => ({ ...x, holder: e.target.value }))} /></label>
                <div><button className="btn-ghost" type="button" onClick={() => agregarCuenta(p.id)}>+ Agregar cuenta</button></div>
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
