import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useChatCelular } from '../lib/useChatCelular'
import { EMPRESA_CONSORCIO } from '../lib/consorcio'
import { supabase } from '../lib/supabase'
import { subirRuta } from '../lib/archivos'
import { useMsg, savedFx } from '../lib/saveFx'
import { avisar, confirmar, pedir } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'
import BrainMap from '../components/BrainMap'

const FLOW = {
  espera_nombre:   { t: 'ESPERANDO NOMBRE',  c: '#e0b34c' },
  espera_proyecto: { t: 'ELIGIENDO PROYECTO', c: '#7ec8e3' },
  completado:      { t: 'CALIFICADO',         c: '#7fbf7f' },
  ia:              { t: '🤖 AGENTE IA',       c: '#8ab4f8' },   // lo atiende el agente de ventas (sql/91)
}
const TIPOS = [
  { v: 'desactivado', t: 'ADMINISTRATIVO (el bot no le responde; si recibe avisos internos)', s: 'ADMINISTRATIVO', c: '#e07b7b' },
  { v: 'bot',         t: 'BOT (flujo de leads)',                    s: 'BOT', c: '#9ccb86' },
  { v: 'cliente',     t: 'CLIENTE (el bot le pasa el número de cobranzas)', s: 'CLIENTE', c: '#b8a1d9' },
  { v: 'secretaria',  t: 'SECRETARIA (seguimiento de actividades)', s: 'SECRETARIA', c: '#7ec8e3' },
  { v: 'gerencia',    t: 'GERENCIA (seguimiento de actividades)',   s: '\u{1F454} GERENCIA', c: '#e7c15a' },
  { v: 'silencio',    t: 'SILENCIO TOTAL (nunca responde ni escribe)', s: '\u{1F507} SILENCIO TOTAL', c: '#8b95a1' },
]
const fh = iso => iso ? new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
// material adjuntable en cada paso del flujo (clave que entiende el agente -> etiqueta)
const MEDIA_OPTS = [['foto1', 'Foto 1'], ['foto2', 'Foto 2'], ['foto3', 'Foto 3'], ['video', 'Video'], ['maps', 'Maps'], ['vista360', 'Tour 360°'], ['plano', 'Plano'], ['brochure', 'Brochure']]
const nuevoPasoId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now() + Math.random().toString(36).slice(2, 6))
// tarjetas del seguimiento — se guardan como texto con "## TAG"
const SEC_CARDS = [['SALUDO', 'Saludo matutino (buenos días + pendientes)', '{nombre} {lista}'], ['PREGUNTA', 'Pase de lista', '{nombre} {lista} {momento}'], ['RECORDATORIO', 'Recordatorio', '{nombre} {lista}'], ['CONFIRMACION', 'Confirmación', '{nombre} {resumen}'], ['PENDIENTE', 'Quedan pendientes', '{nombre}'], ['NO_ENTENDI', 'No entendí', '{nombre}'], ['RESUMEN', 'Resumen al admin', '{detalle}'], ['FEEDBACK', '¿Algo extra? (pregunta)', '{nombre}'], ['AVISO_HORA', 'Aviso por hora de tarea', '{nombre} {titulo} {hora}']]
const parseSecc = txt => { const o = {}; ('\n' + String(txt || '')).split(/\n##[ \t]*/).slice(1).forEach(p => { const nl = p.indexOf('\n'); if (nl < 0) { const tag = p.trim().split(/[\s(]+/)[0].toUpperCase(); if (tag) o[tag] = ''; return } const tag = p.slice(0, nl).trim().split(/[\s(]+/)[0].toUpperCase(); if (tag) o[tag] = p.slice(nl + 1).trim() }); return o }
const armarSecc = (obj, order) => order.filter(([k]) => (obj[k] || '').trim()).map(([k]) => '## ' + k + '\n' + (obj[k] || '').trim()).join('\n\n')
const parseArr = s => { try { const o = JSON.parse(String(s || '')); return Array.isArray(o) ? o : [] } catch { return [] } }
// consultas que puede mapear un comando de gerencia (reutilizan las plantillas gratis del bot)
const CONSULTAS_GER = [['resumen', 'Resumen del día'], ['lotes', 'Lotes disponibles y precios'], ['comisiones', 'Comisiones por cobrar'], ['vencidas', 'Cuotas vencidas'], ['gastos', 'Gastos del año/mes'], ['visitas', 'Visitas programadas'], ['ventas', 'Ventas (en proceso/pagadas)'], ['ingresos', 'Ingresos del mes'], ['separaciones', 'Separaciones vigentes'], ['clientes', 'Total de clientes'], ['cartera', 'Cartera por cobrar (total)'], ['pipeline', 'Pipeline de leads'], ['pagos de hoy', 'Pagos de hoy'], ['entregados', 'Lotes entregados'], ['top asesor', 'Top asesor (comisiones)'], ['pendientes', 'Pendientes de secretarias (hoy)'], ['cumplimiento', 'Cumplimiento de secretarias (hoy)']]
// acciones de seguimiento configurables en gerencia (programar / reprogramar)
const ACCIONES_GER = [['crear_tarea', 'Crear/programar tarea'], ['reprogramar_tarea', 'Reprogramar tarea']]

// mime → tipo de media que entiende el agente
const tipoDeArchivo = f => f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'document'
const MEDIA_ICON = { image: '🖼️', video: '🎬', audio: '🎙️', document: '📄', sticker: '🩵' }
// color del proyecto (#rrggbb) → rgba con transparencia; null si no hay color válido
const rgbaDe = (hex, a) => {
  const h = String(hex || '').replace('#', '')
  if (h.length !== 6 || isNaN(parseInt(h, 16))) return null
  const n = parseInt(h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}
// Etiquetas del chat: PROPIAS del CRM (tabla wa_etiquetas, sql/158). No se sincronizan con
// WhatsApp: la Cloud API no tiene etiquetas. Paleta para las que se creen desde el panel.
const TAG_PALETA = ['#e8975a', '#6fd0c9', '#e07b7b', '#9ccb86', '#c58ae0', '#7ba7f7', '#e6a4d0', '#e7c15a']
// color por número: se usa el color de su proyecto; si no tiene, uno de esta paleta por orden
const SES_PALETA = ['#6fdd9b', '#7ba7f7', '#e6a4d0', '#e8975a', '#6fd0c9', '#c58ae0', '#e7c15a', '#e07b7b']
const cap = s => s ? s[0] + s.slice(1).toLowerCase() : ''
// El número oficial (Cloud API de Meta, 27 oct 2026): por aquí sale TODO lo que se escribe desde el panel.
const NUM_OFICIAL = '51960487000'
// VENTANA DE 24 H de Meta: texto libre y adjuntos solo mientras no pasen 24 h del último
// mensaje de la persona (whatsapp_conversations.ultimo_entrante_at, sql/158). Después, solo plantilla.
const VENTANA_MS = 24 * 3600e3
const ventanaDe = c => { const t = c?.ultimo_entrante_at ? new Date(c.ultimo_entrante_at).getTime() : 0; const resta = t ? t + VENTANA_MS - Date.now() : -1; return { abierta: resta > 0, resta, desde: t } }
const durCorta = ms => { const m = Math.max(0, Math.round(ms / 60000)); if (m < 60) return m + ' min'; const h = Math.floor(m / 60); if (h < 48) return h + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); return Math.floor(h / 24) + ' días' }
// Estado de entrega que avisa Meta por el webhook (statuses) → palomitas, como en el celular
const TICKS = { enviado: ['✓', '#9daab6', 'Enviado (una palomita)'], entregado: ['✓✓', '#9daab6', 'Entregado al celular'], leido: ['✓✓', '#53bdeb', 'Leído'], fallido: ['⚠️', '#e07b7b', 'No se entregó'] }
// BANDEJA ÚNICA (sql/165, 29 oct 2026): los chats de COBRANZA (cobranza_chats, los atiende el
// agente de Cobranza IA por el mismo 960) entran a la lista como un chat más, id 'cob:<uuid>'.
// Quién escribió cada burbuja de un chat de cobranza (cobranza_mensajes.autor):
const AUTOR_COB = { plantilla: '📨 AVISO (PLANTILLA)', agente: '🤖 AGENTE IA', secretaria: '👩 PANEL', celular: '📲 CELULAR', sistema: '⚙️ SISTEMA', cliente: '' }
const nueveDe = p => String(p || '').replace(/\D/g, '').slice(-9)

// Responder en un chat de COBRANZA: va a cobranza_mensajes (el agente lo manda por la API en
// segundos y se calla en ese chat). Solo texto, dentro de la ventana de 24 h.
function CobReplyBox({ chat, userId, onSent, ventana }) {
  const cerrada = !!ventana && !ventana.abierta
  const [txt, setTxt] = useState('')
  const [mandando, setMandando] = useState(false)
  const enviarMsg = async () => {
    const t = txt.trim()
    if (!t) return
    if (cerrada) { await avisar('Pasaron más de 24 h desde el último mensaje del cliente.\n\nMeta solo deja escribirle con una PLANTILLA: el texto libre no sale. Los avisos con plantilla los manda el agente desde Cobranza IA.', { tono: 'error' }); return }
    setMandando(true)
    const { error } = await supabase.from('cobranza_mensajes').insert({ chat_id: chat.cob_id, direccion: 'out', autor: 'secretaria', texto: t, estado: 'pendiente', enviado_por: userId || null })
    setMandando(false)
    if (error) { await avisar('No se pudo enviar: ' + (/row-level security|permission/i.test(error.message) ? 'solo la responsable de cobranza (permiso en Usuarios) puede escribirle a un cliente de cobranza.' : error.message)); return }
    setTxt(''); onSent && onSent({ body: t })
  }
  return (
    <div className={cerrada ? 'chat-cerrada' : undefined}>
      {cerrada && (
        <div style={{ fontSize: 12, padding: '6px 10px', borderRadius: 8, border: '1px solid #e8975a', color: '#e8975a', marginBottom: 4, textTransform: 'none' }}>
          🔒 <b>Ventana de 24 h cerrada</b><span className="chat-largo">{ventana.desde ? ' (su último mensaje fue hace ' + durCorta(-ventana.resta + VENTANA_MS) + ')' : ' (este cliente todavía no escribió al 960)'}.
          Meta solo deja escribirle con una <b>plantilla</b>: el agente se la manda a su hora desde <b>Cobranza IA</b>. Cuando el cliente conteste, se abre otra vez.</span>
          <span className="chat-corto">: solo sale una plantilla, desde Cobranza IA. Se abre cuando el cliente conteste.</span>
        </div>
      )}
      <div className="wa-reply" style={cerrada ? { opacity: .5 } : undefined}>
        <input value={txt} disabled={cerrada} onChange={e => setTxt(e.target.value)}
          data-ayuda="Escribe la respuesta al cliente de cobranza y pulsa Enter o ➤ ENVIAR. Sale por el 960 y el agente de cobranza deja de contestar en este chat. Solo texto y solo con la ventana de 24 h abierta."
          placeholder={cerrada ? 'Ventana de 24 h cerrada: solo plantilla' : 'Escribir al cliente (sale por el 960; el agente de cobranza se calla en este chat)…'}
          onKeyDown={e => { if (e.key === 'Enter') enviarMsg() }} />
        <button className="wa-btn wa-solid" aria-label="Enviar" disabled={mandando || cerrada} onClick={enviarMsg}>{mandando ? '…' : <>➤<span className="chat-largo"> ENVIAR</span></>}</button>
      </div>
    </div>
  )
}

function ReplyBox({ conv, userId, onSent, quicks = [], vars = {}, esAdmin, onQuicks, ventana }) {
  const cerrada = !!ventana && !ventana.abierta
  const [txt, setTxt] = useState('')
  const [mandando, setMandando] = useState(false)
  const [adj, setAdj] = useState(null)          // { file, tipo } pendiente de enviar
  const [editQ, setEditQ] = useState(false)     // modo borrar respuestas rápidas
  // {nombre} y {proyecto} se reemplazan con los datos del chat
  const aplicarVars = q => String(q).split('{nombre}').join(vars.nombre || '').split('{proyecto}').join(vars.proyecto || '').replace(/ {2,}/g, ' ').trim()
  const agregarQuick = async () => {
    const q = await pedir('Texto de la respuesta rápida (puedes usar {nombre} y {proyecto}):', { ayudaMouse: 'Mensaje que quedará guardado como respuesta rápida. Escribe {nombre} y {proyecto} donde quieras que vayan el nombre del contacto y el proyecto del chat.' })
    if (q && q.trim() && onQuicks) onQuicks([...quicks, q.trim()])
  }
  const elegirArchivo = e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    const tipo = tipoDeArchivo(f)
    const lim = (tipo === 'video' || tipo === 'document') ? 95 : 30    // el tope real lo pone Supabase Storage
    if (f.size > lim * 1024 * 1024) {
      avisar('Máximo ' + lim + ' MB para este tipo de archivo.\n\nTip: comprime el video (WhatsApp igual lo comprime) o compártelo como link de Drive/YouTube en el mensaje.', { tono: 'error' })
      return
    }
    setAdj({ file: f, tipo })
  }
  const enviarMsg = async () => {
    const body = txt.trim()
    if (!body && !adj) return
    if (cerrada) { await avisar('Pasaron más de 24 h desde el último mensaje de esta persona.\n\nMeta solo deja escribirle con una PLANTILLA aprobada: el texto libre no sale. Cuando la persona vuelva a escribir, la ventana se abre otra vez por 24 h.', { tono: 'error' }); return }
    setMandando(true)
    let media = {}
    if (adj) {
      const ext = (adj.file.name.split('.').pop() || 'bin').toLowerCase()
      const ruta = 'wa-chat/panel/' + conv.id + '/' + Date.now() + '.' + ext
      let urlAdj
      try { urlAdj = await subirRuta(ruta, adj.file) }
      catch (err) {
        await avisar('No se pudo subir el archivo: ' + err.message)
        setMandando(false); return
      }
      media = { media_url: urlAdj, media_type: adj.tipo, media_name: adj.file.name }
    }
    const { error } = await supabase.from('scheduled_messages').insert({
      recipient_phone: conv.phone, body: body || null, tipo: 'manual_panel', status: 'pendiente',
      scheduled_for: new Date().toISOString(), conversation_id: conv.id,
      session_id: conv.session_id || null, sender_id: userId || null, ...media,
    })
    if (error) { await avisar('No se pudo enviar: ' + error.message); setMandando(false); return }
    const enviado = { body: body || null, media_type: media.media_type || null, media_url: media.media_url || null, media_name: media.media_name || null }
    setTxt(''); setAdj(null); setMandando(false); onSent && onSent(enviado)
  }
  return (
    <div className={cerrada ? 'chat-cerrada' : undefined}>
      {(quicks.length > 0 || esAdmin) && (
        <div className="chat-fila" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0 4px', alignItems: 'center' }}>
          {quicks.map((q, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <button className="btn-ghost" title={aplicarVars(q)} onClick={() => setTxt(aplicarVars(q))}
                style={{ fontSize: 11, textTransform: 'none', padding: '3px 11px', borderRadius: 16 }}>⚡ {q.slice(0, 36)}{q.length > 36 ? '…' : ''}</button>
              {editQ && <button className="btn-ghost" style={{ padding: '1px 6px' }} onClick={() => onQuicks && onQuicks(quicks.filter((_, j) => j !== i))}>✕</button>}
            </span>
          ))}
          {esAdmin && <button className="btn-ghost" style={{ fontSize: 11, padding: '3px 8px', borderRadius: 16 }} title="Crear respuesta rápida" onClick={agregarQuick}>➕</button>}
          {esAdmin && quicks.length > 0 && <button className="btn-ghost" style={{ fontSize: 11, padding: '3px 8px', borderRadius: 16 }} title="Quitar respuestas rápidas" onClick={() => setEditQ(!editQ)}>{editQ ? '✔ LISTO' : '✎'}</button>}
        </div>
      )}
      {adj && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, padding: '4px 8px', border: '1px dashed rgba(255,255,255,.25)', borderRadius: 8, marginBottom: 4 }}>
          {MEDIA_ICON[adj.tipo]} <span style={{ textTransform: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{adj.file.name}</span>
          <span className="muted">{(adj.file.size / 1024 / 1024).toFixed(1)} MB</span>
          <button className="btn-ghost" onClick={() => setAdj(null)}>✕</button>
        </div>
      )}
      {cerrada && (
        <div style={{ fontSize: 12, padding: '6px 10px', borderRadius: 8, border: '1px solid #e8975a', color: '#e8975a', marginBottom: 4, textTransform: 'none' }}>
          🔒 <b>Ventana de 24 h cerrada</b><span className="chat-corto">: solo sale una plantilla aprobada. Se abre cuando la persona vuelva a escribir.</span>
          <span className="chat-largo">{ventana.desde ? ' (su último mensaje fue hace ' + durCorta(-ventana.resta + VENTANA_MS) + ')' : ' (esta persona nunca escribió al número oficial)'}.
          Meta solo deja escribirle con una <b>plantilla aprobada</b>; el texto libre y los archivos no salen.
          Si vuelve a escribir, la ventana se abre otra vez. Si es cliente, el agente de cobranza puede mandarle una plantilla desde <b>Cobranza IA</b>.</span>
        </div>
      )}
      <div className="wa-reply" style={cerrada ? { opacity: .5 } : undefined}>
        <label className="wa-btn" data-ayuda={cerrada ? 'Ventana de 24 h cerrada: no se pueden mandar archivos hasta que la persona vuelva a escribir.' : 'Adjunta una imagen, video, audio o documento (PDF, Word, Excel). Máximo 30 MB, o 95 MB si es video o documento. Se envía al pulsar ➤ ENVIAR.'} style={{ cursor: cerrada ? 'not-allowed' : 'pointer' }}>
          📎<input className="u-d-n" type="file" disabled={cerrada} accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx" onChange={elegirArchivo} />
        </label>
        <input value={txt} disabled={cerrada} onChange={e => setTxt(e.target.value)}
          data-ayuda="Escribe el mensaje y pulsa Enter o ➤ ENVIAR: sale por el número oficial +51 960 487 000 y el bot deja de contestar en este chat. Si adjuntaste un archivo, este texto va con él."
          placeholder={cerrada ? 'Ventana de 24 h cerrada: solo plantilla' : adj ? 'Texto que acompaña al archivo (opcional)…' : 'Escribe y sale por el +51 960 487 000 (número oficial)… el bot se calla al responder tú'}
          onKeyDown={e => { if (e.key === 'Enter') enviarMsg() }} />
        <button className="wa-btn wa-solid" aria-label="Enviar" disabled={mandando || cerrada} onClick={enviarMsg}>{mandando ? '…' : <>➤<span className="chat-largo"> ENVIAR</span></>}</button>
      </div>
    </div>
  )
}

export default function Whatsapp() {
  const { role, profile, esOperador, modoVend } = useAuth()
  // Modo vendedor: solo los chats asignados a esta persona, como los ve un vendedor
  const soloMios = q => modoVend ? q.eq('assigned_to', profile.id) : q
  const esAdminW = ['admin', 'superuser'].includes(role)      // gestiona bot, números y cerebros
  // El OPERADOR trabaja la BANDEJA como jefe (cambia el proyecto del chat, lo asigna,
  // arma etiquetas y respuestas rápidas) pero NO configura: interruptores del bot,
  // números, directorio y cerebros siguen colgando de esAdminW, que no lo incluye.
  const jefeBandeja = esAdminW || esOperador
  const puedeEscribir = ['admin', 'superuser', 'operador', 'secretary', 'asesor'].includes(role)
  const [convs, setConvs] = useState([])
  const [sel, setSel] = useState(null)
  // chat del agente de ventas: ¿es del experimento (nadie escribe) o de un proyecto sin
  // bot (el asesor escribe cuando el agente le pasa el lead)? Sin sql/94: experimento.
  const [iaExperimento, setIaExperimento] = useState(true)
  const [msgs, setMsgs] = useState([])
  const [msgsDe, setMsgsDe] = useState(null)                  // de qué chat son los mensajes ya bajados
  const [verDatos, setVerDatos] = useState(false)             // celular: proyecto, etiquetas y quién atiende
  const volver = useChatCelular(!!sel, () => setSel(null))
  const [busca, setBusca] = useState('')
  const [vista, setVista] = useState('lista')
  const [filtro, setFiltro] = useState('todos')
  const [filtroProy, setFiltroProy] = useState('')            // '' = todos los proyectos
  const [filtroTag, setFiltroTag] = useState('')              // '' = todas las etiquetas
  const [filtroSes, setFiltroSes] = useState('')              // '' = todos los números
  const [sesiones, setSesiones] = useState([])                // wa_sessions (números vinculados)
  const [verOpc, setVerOpc] = useState(false)                 // celular: los controles de arriba, plegados
  const [verSes, setVerSes] = useState(false)                 // gestor de números por proyecto
  const [usuarios, setUsuarios] = useState([])                // para asignar chats
  const [reenvio, setReenvio] = useState(null)                // mensaje elegido para reenviar
  const [tags, setTags] = useState([])                        // etiquetas propias del CRM (wa_etiquetas, sql/158)
  // teléfonos (9 dígitos finales) que están en alguna FICHA de cliente: la regla de
  // agente/quien_escribe.js. Teléfono en una ficha = cliente; si no, lead.
  const [telsClientes, setTelsClientes] = useState(() => new Set())
  const cargarTelsClientes = async () => {
    const { data, error } = await supabase.rpc('wa_telefonos_clientes')
    if (!error && Array.isArray(data)) setTelsClientes(new Set(data))
  }
  const esClienteTel = phone => telsClientes.has(String(phone || '').replace(/\D/g, '').slice(-9))
  const esClienteDe = c => !!c?.cob || !!c?.clients || esClienteTel(c?.phone)
  // ---- BANDEJA ÚNICA (sql/165): los chats de cobranza, con la cara de un chat más ----
  const [cobChats, setCobChats] = useState([])
  const cobRef = useRef([])
  const abrirDeUrl = useRef(new URLSearchParams(window.location.search).get('chat') || '')
  const cargarCob = async () => {
    if (modoVend) { setCobChats([]); cobRef.current = []; return }
    const { data, error } = await supabase.rpc('wa_chats_cobranza', { p_limit: 400 })
    if (error) return                      // sin sql/165, o sin permiso de cobranza: la bandeja sigue con los del bot
    const lista = (data || []).map(c => ({
      id: 'cob:' + c.id, cob: true, cob_id: c.id, phone: c.phone, conv_id: c.conv_id,
      last_message_at: c.ultimo_mensaje_at, ultimo_entrante_at: c.ultimo_entrante_at,
      project_id: c.project_id, projects: c.project_id ? { name: c.project_name, color: c.project_color } : null,
      clients: c.nombre || c.nombre_whatsapp ? { full_name: c.nombre || c.nombre_whatsapp } : null, client_ids: c.client_ids || [],
      modo: c.modo, motivo_humano: c.motivo_humano, humano_desde: c.humano_desde, no_leidos: c.no_leidos || 0,
      es_lead: c.es_lead, telefono_vinculado: c.telefono_vinculado, ultimo_texto: c.ultimo_texto, ultimo_autor: c.ultimo_autor,
      etiquetas: [], tag: null, flow_state: null, session_id: null, assigned_to: null,
    }))
    setCobChats(lista); cobRef.current = lista
    // llegado desde "Envíos del día" (Cobranza IA): ?chat=cob:<id> abre ese chat
    if (abrirDeUrl.current) { const c = lista.find(x => x.id === abrirDeUrl.current); if (c) { abrirDeUrl.current = ''; setSel(c) } }
  }
  const notificarEntranteCob = m => {
    if (modoVend) return
    const abierto = selRef.current?.cob && selRef.current.cob_id === m.chat_id && document.hasFocus()
    if (abierto) return
    beep()
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const conv = cobRef.current.find(c => c.cob_id === m.chat_id)
        new Notification('📩 ' + (conv?.clients?.full_name || '+' + (conv?.phone || '')), { body: (m.texto || '📎 Adjunto').slice(0, 90), tag: 'cob-' + m.chat_id })
      }
    } catch {}
  }
  // los mensajes de un chat de cobranza + el historial del chat viejo (Baileys) del mismo celular
  const cargarMsgsCob = async c => {
    const [cm, ins, outs] = await Promise.all([
      supabase.from('cobranza_mensajes').select('id, direccion, autor, texto, media_url, media_type, media_name, estado, error, created_at, wa_id, enviado_por').eq('chat_id', c.cob_id).order('created_at', { ascending: false }).limit(200),
      c.conv_id ? supabase.from('whatsapp_messages').select('id, body, created_at, direction, media_url, media_type, media_name').eq('conversation_id', c.conv_id).order('created_at', { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
      c.conv_id ? supabase.from('scheduled_messages').select('body, sent_at, scheduled_for, status, tipo, media_url, media_type, media_name, sender_id').or(`conversation_id.eq.${c.conv_id},and(conversation_id.is.null,recipient_phone.eq.${c.phone})`).in('status', ['enviado', 'fallido']).order('scheduled_for', { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    ])
    const a = (cm.data || []).map(m => ({ cob: true, body: m.texto, at: m.created_at, dir: m.direccion, autor: m.autor, media_url: m.media_url, media_type: m.media_type, media_name: m.media_name, pend: m.estado === 'pendiente', fallo: m.estado === 'fallido', err: m.error, entrega: TICKS[m.estado] ? m.estado : null, wa_msg_id: m.wa_id, sender_id: m.enviado_por, cel: m.autor === 'celular' }))
    const b = (ins.data || []).map(m => ({ hist: true, body: m.body, at: m.created_at, dir: m.direction || 'in', media_url: m.media_url, media_type: m.media_type, media_name: m.media_name }))
    const d = (outs.data || []).filter(m => !['edit_panel', 'vcard_panel'].includes(m.tipo)).map(m => ({ hist: true, body: m.body, at: m.sent_at || m.scheduled_for, dir: 'out', tipo: m.tipo, media_url: m.media_url, media_type: m.media_type, media_name: m.media_name, sender_id: m.sender_id }))
    if (selRef.current?.id !== c.id) return   // ya se abrió otro chat mientras llegaba
    setMsgsDe(c.id)
    setMsgs([...a, ...b, ...d].filter(x => x.body || x.media_url || (x.fallo && x.err)).sort((x, y) => new Date(x.at) - new Date(y.at)))
  }
  const cobModo = async (c, modo) => {
    const campos = modo === 'humano'
      ? { modo: 'humano', motivo_humano: 'la tomó la secretaria desde la bandeja', humano_desde: new Date().toISOString(), humano_por: profile?.id || null }
      : { modo: 'agente', motivo_humano: null, humano_desde: null, humano_por: null }
    const { error } = await supabase.from('cobranza_chats').update(campos).eq('id', c.cob_id)
    if (error) { await avisar('No se pudo: ' + error.message); return }
    savedFx(); cargarCob(); setSel(x => x && x.id === c.id ? { ...x, ...campos } : x)
  }
  const [quicks, setQuicks] = useState([])                    // respuestas rápidas (burbujas)
  // 📊 conteo de chats por etiqueta / proyecto / asesor (clic = filtrar)
  const [verConteo, setVerConteo] = useState(false)
  const verConteoRef = useRef(false)
  const [conteoRaw, setConteoRaw] = useState(null)
  const [filtroAsig, setFiltroAsig] = useState('')            // '' = todos los asesores
  const cargarConteo = async () => {
    // query aparte (la bandeja corta en 300): cuenta TODO lo visible para este usuario
    const { data } = await soloMios(supabase.from('whatsapp_conversations').select('etiquetas, project_id, assigned_to')).limit(5000)
    setConteoRaw(data || [])
  }
  // (un chat con varias etiquetas cuenta en cada una; sin etiquetas cuenta en "SIN ETIQUETA")
  const agrupar = (rows, key) => {
    const m = new Map()
    rows.forEach(r => { const v = r[key]; const ks = Array.isArray(v) ? (v.length ? v : ['']) : [v || '']; ks.forEach(k => m.set(k, (m.get(k) || 0) + 1)) })
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  // --- fluidez: no-leídos (localStorage por usuario), sonido, optimista, búsqueda global ---
  const readKey = 'wa_unread_' + (profile?.id || 'anon')
  const [noLeidos, setNoLeidos] = useState({})            // { conversation_id: nº de entrantes sin ver }
  const [optimistas, setOptimistas] = useState([])        // mensajes recién enviados desde ESTE panel
  const [globales, setGlobales] = useState([])            // resultados de búsqueda global (fuera de las 300)
  const [buscandoG, setBuscandoG] = useState(false)
  const audioRef = useRef(null)
  const noLeidosRef = useRef({})
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(readKey) || '{}'); setNoLeidos(s); noLeidosRef.current = s } catch {} }, [readKey])
  const persistNoLeidos = obj => { noLeidosRef.current = obj; setNoLeidos(obj); try { localStorage.setItem(readKey, JSON.stringify(obj)) } catch {} }
  const marcarLeido = c => { if (!c) return; const o = { ...noLeidosRef.current }; if (o[c.id]) { delete o[c.id]; persistNoLeidos(o) } }
  const beep = () => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) return
      const ctx = audioRef.current || (audioRef.current = new AC())
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.connect(g); g.connect(ctx.destination)
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.001
      o.start(); g.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25); o.stop(ctx.currentTime + 0.26)
    } catch {}
  }
  const notificarEntrante = (msg, conv) => {
    if (modoVend && !conv) return
    const abierto = selRef.current && msg.conversation_id === selRef.current.id && document.hasFocus()
    if (abierto) { marcarLeido(selRef.current); return }
    if (msg.conversation_id) { const o = { ...noLeidosRef.current }; o[msg.conversation_id] = (o[msg.conversation_id] || 0) + 1; persistNoLeidos(o) }
    beep()
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const quien = conv ? (conv.clients?.full_name || conv.leads?.full_name || '+' + conv.phone) : 'Nuevo mensaje'
        new Notification('📩 ' + quien, { body: (msg.body || '📎 Adjunto').slice(0, 90), tag: 'wa-' + msg.conversation_id })
      }
    } catch {}
  }
  // Etiquetas: catálogo propio del CRM (wa_etiquetas). Respuestas rápidas: bot_brains.quick_replies.
  const cargarExtras = async () => {
    const [{ data: et }, { data: qr }] = await Promise.all([
      supabase.from('wa_etiquetas').select('nombre, color, orden').order('orden').order('nombre'),
      supabase.from('bot_brains').select('content').eq('key', 'quick_replies').maybeSingle(),
    ])
    setTags((et || []).map(t => ({ n: t.nombre, c: t.color })))
    setQuicks(parseArr(qr?.content).filter(x => typeof x === 'string' && x.trim()))
  }
  const guardarQuicks = async next => { setQuicks(next); await supabase.from('bot_brains').upsert({ key: 'quick_replies', content: JSON.stringify(next), updated_at: new Date().toISOString() }) }
  const crearTag = async () => {
    const n = await pedir('Nombre de la etiqueta nueva (ej. SEPARÓ, NO CONTESTA, VISITÓ):', { ayudaMouse: 'Nombre corto de la etiqueta para clasificar chats, ej. NO CONTESTA. Se guarda en mayúsculas; si ya existe, no se repite.' })
    if (!n || !n.trim()) return null
    const nombre = n.trim().toUpperCase()
    if (!tags.some(t => t.n === nombre)) {
      const { error } = await supabase.from('wa_etiquetas').insert({ nombre, color: TAG_PALETA[tags.length % TAG_PALETA.length], orden: 10 + tags.length })
      if (error) { await avisar('No se pudo crear la etiqueta: ' + error.message); return null }
      await cargarExtras()
    }
    return nombre
  }
  const colorearTag = async (nombre, color) => { await supabase.from('wa_etiquetas').update({ color }).eq('nombre', nombre); savedFx(); cargarExtras() }
  const borrarTag = async nombre => {
    if (!await confirmar(`¿ELIMINAR la etiqueta "${nombre}"?\n\nSe quita del catálogo y de TODOS los chats que la tengan.`, { peligro: true, aceptar: 'Sí, eliminar' })) return
    const { error } = await supabase.rpc('wa_etiqueta_borrar', { p_nombre: nombre })
    if (error) { await avisar('No se pudo: ' + error.message); return }
    cargarExtras(); cargarConvs(); setSel(x => x ? { ...x, etiquetas: (x.etiquetas || []).filter(e => e !== nombre) } : x)
  }
  // Poner/quitar una etiqueta al chat. Es PROPIA del CRM (sql/158): se guarda en el chat y
  // listo; nada viaja a WhatsApp (la Cloud API no tiene etiquetas). tag queda = la primera.
  const toggleEtiqueta = async (c, nombre) => {
    const actual = c.etiquetas || []
    const next = actual.includes(nombre) ? actual.filter(e => e !== nombre) : [...actual, nombre]
    const { error } = await supabase.from('whatsapp_conversations').update({ etiquetas: next }).eq('id', c.id)
    if (error) { await avisar('No se pudo guardar la etiqueta: ' + error.message); return }
    savedFx()
    cargarConvs(); setSel(x => x && x.id === c.id ? { ...x, etiquetas: next, tag: next[0] || null } : x)
  }
  const [verEtiq, setVerEtiq] = useState(false)            // gestor del catálogo de etiquetas
  const colorTag = n => tags.find(t => t.n === n)?.c || '#9daab6'
  // color de un número: el de su proyecto, o uno de la paleta según su orden
  const colorSesion = id => {
    if (!id) return null
    const s = sesiones.find(x => x.id === id)
    if (s?.project_id) { const p = proysAll.find(pp => pp.id === s.project_id); if (p?.color) return p.color }
    const i = sesiones.findIndex(x => x.id === id)
    return SES_PALETA[(i < 0 ? 0 : i) % SES_PALETA.length]
  }
  const [flags, setFlags] = useState({ bot_activo: true, cobranza_activa: true, ia_activa: true, seguimiento_activo: true })
  const [verNums, setVerNums] = useState(false)
  const [nums, setNums] = useState([])
  const [nvo, setNvo] = useState({ phone: '', tipo: 'desactivado', note: '' })
  const [edNum, setEdNum] = useState(null)
  const [adminPhone, setAdminPhone] = useState('')
  // palabras propias para leer un SI o un NO (se suman a las de fabrica del bot)
  const [avisosExtra, setAvisosExtra] = useState('')
  const [verAvisos, setVerAvisos] = useState(false)
  const [avisoNuevo, setAvisoNuevo] = useState('')
  const [clavesSi, setClavesSi] = useState('')
  const [clavesNo, setClavesNo] = useState('')
  const [waLatido, setWaLatido] = useState('')
  const [verBrains, setVerBrains] = useState(false)
  const [brains, setBrains] = useState([])
  const [proys, setProys] = useState([])
  const [brainSel, setBrainSel] = useState('secretaria')
  const [brainTxt, setBrainTxt] = useState('')
  const [brainMsg, setBrainMsg] = useMsg('')
  const [ensenaTxt, setEnsenaTxt] = useState('')
  const [secCfg, setSecCfg] = useState({ checkins: ['11:00', '16:30'], recordatorio: true, avisoHora: true, feedback: true, feedbackHora: '17:30', saludoActivo: true, saludoHora: '07:30', resumenHora: '18:00', resumenDestinos: [] })
  const [equipoSeg, setEquipoSeg] = useState([])     // personas de Tareas del equipo (destinatarios del resumen)
  const [secMsg, setSecMsg] = useMsg('')
  const [projQ, setProjQ] = useState([])
  const [projNotify, setProjNotify] = useState('')
  const [projQMsg, setProjQMsg] = useMsg('')
  const [projFlow, setProjFlow] = useState({ reask_min: 0, max_reasks: 1, reask_text: '', reask_unit: 'min', pausa_seg: 3, media_lib: [], bombardeo: [], steps: [] })
  const [subiendo, setSubiendo] = useState(false)
  const [secCards, setSecCards] = useState({})       // tarjetas de seguimiento (por sección)
  const [gerCmds, setGerCmds] = useState([])         // comandos configurables de gerencia
  const [cfgMsg, setCfgMsg] = useMsg('')
  const selRef = useRef(null)
  const cajaRef = useRef(null)                                // la caja de mensajes, para bajar al último

  const cargarFlags = async () => {
    const { data } = await supabase.from('bot_settings').select('key, value')
    if (data) {
      const f = { ...flags }
      data.forEach(r => {
        if (r.key === 'admin_phone') setAdminPhone(r.value || '')
        else if (r.key === 'wa_estado' || r.key === 'wa_qr') { /* del chip (Baileys): ya no se usa */ }
        else if (r.key === 'wa_latido') setWaLatido(r.value || '')
        else if (r.key.startsWith('sec_') || ['hora_corte_manana', 'hora_corte_tarde', 'hora_resumen_sec', 'hora_feedback_sec', 'wa_relink', 'wa_restart', 'hora_aviso_sep', 'sep_aviso_fecha', 'seg_ia', 'tarea_motivos'].includes(r.key)) { /* config, no es flag */ }
        else f[r.key] = r.value !== '0'
      })
      setFlags(f)
      const kv = Object.fromEntries(data.map(r => [r.key, r.value]))
      setAvisosExtra(kv.avisos_extra || '')
      setClavesSi(kv.claves_si || '')
      setClavesNo(kv.claves_no || '')
      let cks = ['11:00', '16:30']
      try { const c = JSON.parse(kv.sec_checkins || '[]'); if (Array.isArray(c) && c.length) cks = c.map(x => String(x).slice(0, 5)) } catch {}
      setSecCfg({
        checkins: cks,
        recordatorio: kv.sec_recordatorio !== '0',
        avisoHora: kv.sec_aviso_hora !== '0',
        feedback: kv.sec_feedback !== '0',
        feedbackHora: (kv.hora_feedback_sec || '17:30').slice(0, 5),
        segIA: kv.seg_ia !== '0',
        avisoAntes: kv.sec_aviso_antes_min ?? '30',
        motivos: (() => { try { const m = JSON.parse(kv.tarea_motivos || '[]'); return Array.isArray(m) && m.length ? m.join(', ') : '' } catch { return '' } })(),
        saludoActivo: kv.sec_saludo_activo !== '0',
        saludoHora: (kv.sec_saludo_hora || '07:30').slice(0, 5),
        resumenHora: (kv.hora_resumen_sec || '18:00').slice(0, 5),
        resumenDestinos: (() => { try { const d = JSON.parse(kv.sec_resumen_destinos || '[]'); return Array.isArray(d) ? d.map(String) : [] } catch { return [] } })(),
      })
      const { data: eq } = await supabase.from('secretaries').select('full_name, phone, tipo').eq('active', true).order('full_name')
      setEquipoSeg(eq || [])
    }
  }
  const reiniciarBot = async () => {
    if (!await confirmar('¿REINICIAR EL AGENTE?\n\nÚsalo si dejó de responder. Tarda ~30-60 segundos en volver a EN LÍNEA. El número oficial no se desconecta (vive en la Cloud API de Meta, no en un celular).')) return
    await supabase.from('bot_settings').upsert({ key: 'wa_restart', value: '1', updated_at: new Date().toISOString() })
    await avisar('Reinicio solicitado. El agente lo detecta en máximo 15 segundos. Observa el chip de estado: pasará a SIN LATIDO un momento y luego a EN LÍNEA.')
  }
  const cambiarAdmin = async () => {
    const v = await pedir('NÚMERO ADMINISTRADOR (recibe avisos de leads, reportes de cobranza y resumen de secretarias).\n\nFormato: 51 + número (ej. 51924947651):', { tipo: 'numero', valor: adminPhone || '51', ayudaMouse: 'Celular que recibe los avisos de leads, reportes de cobranza y resumen de secretarias. Con el 51 adelante, sin espacios, ej. 51924947651.' })
    if (v === null) return
    const d = String(v).replace(/\D/g, '')
    if (d.length < 11) { await avisar('Número inválido: debe incluir el 51 (ej. 51924947651)'); return }
    await supabase.from('bot_settings').upsert({ key: 'admin_phone', value: d, updated_at: new Date().toISOString() })
    setAdminPhone(d)
    await avisar('✅ ADMIN cambiado a +' + d + '. El bot lo aplica en máx. 1 minuto.')
  }
  // se guardan tal cual las escribió el operador; el bot las normaliza al comparar
  // (tildes y mayúsculas dan igual) y las SUMA a las que ya trae de fábrica
  const guardarClavesSN = async () => {
    const filas = [
      { key: 'claves_si', value: clavesSi.trim(), updated_at: new Date().toISOString() },
      { key: 'claves_no', value: clavesNo.trim(), updated_at: new Date().toISOString() },
    ]
    const { error } = await supabase.from('bot_settings').upsert(filas)
    if (error) { setCfgMsg('ERROR: ' + error.message); return }
    savedFx()
    setCfgMsg('PALABRAS GUARDADAS — el bot las aplica en máx. 1 minuto')
  }
  // Numeros que reciben COPIA de cada lead y de cada pedido de asesor (ademas del
  // admin y del asesor del proyecto). El bot los relee cada minuto.
  const listaAvisos = String(avisosExtra || '').split(',').map(x => x.trim()).filter(Boolean)
  const agregarAviso = () => {
    const d = avisoNuevo.replace(/\D/g, '')
    if (d.length < 9) { setCfgMsg('NÚMERO INVÁLIDO: debe incluir el 51 (ej. 51924947651)'); return }
    if (listaAvisos.includes(d)) { setCfgMsg('ESE NÚMERO YA ESTÁ EN LA LISTA'); return }
    setAvisoNuevo('')
    guardarAvisos([...listaAvisos, d].join(','))
  }
  const guardarAvisos = async (valor) => {
    // OJO: recibe el valor por parametro. Antes leia el estado y guardaba el
    // ANTERIOR, porque React todavia no habia re-renderizado cuando se llamaba.
    const limpio = String(valor ?? avisosExtra).split(',').map(x => x.replace(/\D/g, '')).filter(x => x.length >= 9).join(',')
    const { error } = await supabase.from('bot_settings').upsert({ key: 'avisos_extra', value: limpio, updated_at: new Date().toISOString() })
    if (error) { setCfgMsg('ERROR: ' + error.message); return }
    setAvisosExtra(limpio); savedFx(); setCfgMsg('LISTO — el bot lo aplica en máx. 1 minuto')
  }
  const setFlag = async (k, val) => {
    await supabase.from('bot_settings').upsert({ key: k, value: val ? '1' : '0', updated_at: new Date().toISOString() })
    setFlags(p => ({ ...p, [k]: val }))
  }
  const cargarNums = async () => {
    const { data } = await supabase.from('whatsapp_numbers').select('*').order('created_at', { ascending: false })
    setNums(data || [])
  }
  const guardarNum = async (phone, tipo, note) => {
    const limpio = String(phone).replace(/\D/g, '')
    if (limpio.length < 9) { await avisar('NUMERO INVALIDO (minimo 9 digitos)'); return }
    await supabase.from('whatsapp_numbers').upsert({ phone: limpio, tipo, note: (note || '').toUpperCase() })
    setNvo({ phone: '', tipo: 'desactivado', note: '' })
    cargarNums()
  }
  const borrarNum = async phone => { await supabase.from('whatsapp_numbers').delete().eq('phone', phone); cargarNums() }

  // Cada cerebro: clave, título largo (editor), etiqueta corta y color (mapa radial),
  // y "meta" objetivo de longitud para calcular el % de completado del nodo.
  // El bot de LEADS es 100% flujo por proyecto (preguntas cerradas), sin IA: no hay cerebro de ventas.
  // Solo quedan los mensajes del seguimiento y el Q&A de gerencia. Las preguntas de cada
  // proyecto se editan en su FICHA (nodos 📁). La COBRANZA ya no vive aquí: la atiende
  // el agente con IA por el número oficial (pantalla Cobranza IA, sql/76).
  const BRAIN_DEFS = [
    { k: 'secretaria', t: '🗓️ SECRETARIA — mensajes del seguimiento', lbl: 'SEGUIMIENTO', color: '#b8a1d9', meta: 600 },
    { k: 'gerencia', t: '🔐 GERENCIA — notas internas para el Q&A del equipo (opcional)', lbl: 'GERENCIA', color: '#6fd0c9', meta: 500 },
  ]
  const cargarBrains = async () => {
    const [{ data: b }, { data: p }] = await Promise.all([
      supabase.from('bot_brains').select('*'),
      supabase.from('projects').select('id, name, bot_knowledge, bot_questions, lead_notify_phone, bot_flow').neq('empresa', EMPRESA_CONSORCIO).order('name'),
    ])
    setBrains(b || []); setProys(p || [])
    return { b: b || [], p: p || [] }
  }
  const textoDe = k => k.startsWith('p:')
    ? (proys.find(x => x.id === k.slice(2))?.bot_knowledge || '')
    : (brains.find(x => x.key === k)?.content || '')
  // Nodos del mapa radial: cerebros base + una rama por cada proyecto (su ficha).
  const buildNodes = () => {
    const base = BRAIN_DEFS.map(d => {
      const len = (brains.find(x => x.key === d.k)?.content || '').trim().length
      const node = { key: d.k, label: d.lbl, color: d.color, nivel: Math.min(1, len / d.meta), selected: brainSel === d.k }
      if (d.k === 'aprendido') node.badge = (brains.find(x => x.key === 'aprendido')?.content || '').split('\n').filter(l => l.trim()).length || null
      return node
    })
    const fichas = proys.map(p => ({
      key: 'p:' + p.id,
      label: (p.name || '').split(' ').slice(0, 2).join(' ').toUpperCase().slice(0, 12),
      color: '#6fd0c9',
      nivel: Math.min(1, (p.bot_knowledge || '').trim().length / 1500),
      selected: brainSel === 'p:' + p.id,
    }))
    return [...base, ...fichas]
  }
  const elegirBrain = (k, freshB, freshP) => {
    const B = freshB || brains, P = freshP || proys
    setBrainSel(k); setBrainMsg(''); setProjQMsg(''); setCfgMsg('')
    if (!k.startsWith('p:')) {
      setBrainTxt(B.find(x => x.key === k)?.content || '')
      if (k === 'secretaria') setSecCards(parseSecc(B.find(x => x.key === 'secretaria')?.content || ''))
      else if (k === 'gerencia') setGerCmds(parseArr(B.find(x => x.key === 'gerencia_cmd')?.content))
    }
    if (k.startsWith('p:')) {
      const p = P.find(x => x.id === k.slice(2))
      setBrainTxt(p?.bot_knowledge || '')
      let q = []
      try { q = Array.isArray(p?.bot_questions) ? p.bot_questions : JSON.parse(p?.bot_questions || '[]') } catch {}
      setProjQ((q || []).filter(x => x && x.q).slice(0, 5))
      setProjNotify(p?.lead_notify_phone || '')
      let fl = null
      try { fl = typeof p?.bot_flow === 'string' ? JSON.parse(p.bot_flow) : p?.bot_flow } catch {}
      setProjFlow({
        reask_min: fl?.reask_min ?? 0, max_reasks: fl?.max_reasks ?? 1, reask_text: fl?.reask_text || '', reask_unit: fl?.reask_unit || 'min', pausa_seg: fl?.pausa_seg ?? 3,
        media_lib: Array.isArray(fl?.media_lib) ? fl.media_lib : [], bombardeo: Array.isArray(fl?.bombardeo) ? fl.bombardeo : [],
        steps: Array.isArray(fl?.steps) ? fl.steps.map(s => ({ id: s.id || nuevoPasoId(), tipo: s.tipo === 'pregunta' ? 'pregunta' : 'mensaje', texto: s.texto || '', media: s.media || [], pasar_asesor: !!s.pasar_asesor, reask_min: s.reask_min ?? '', reask_unit: s.reask_unit || '', reask_veces: s.reask_veces ?? '', reask_text: s.reask_text || '', sin_respuesta: s.sin_respuesta || 'siguiente', sin_respuesta_texto: s.sin_respuesta_texto || '', opciones: (s.opciones || []).map(o => ({ label: o.label || '', claves: o.claves || '', respuesta: o.respuesta || '', ir_a: o.ir_a || '', pasar_asesor: !!o.pasar_asesor })) })) : [],
      })
    }
  }
  // ---- constructor de flujo por proyecto ----
  const flowSet = (i, patch) => setProjFlow(f => ({ ...f, steps: f.steps.map((s, j) => j === i ? { ...s, ...patch } : s) }))
  const flowAdd = () => setProjFlow(f => ({ ...f, steps: [...f.steps, { id: nuevoPasoId(), tipo: 'mensaje', texto: '', media: [], pasar_asesor: false, opciones: [] }] }))
  const flowDel = i => setProjFlow(f => ({ ...f, steps: f.steps.filter((_, j) => j !== i) }))
  const flowMove = (i, d) => setProjFlow(f => { const a = [...f.steps]; const j = i + d; if (j < 0 || j >= a.length) return f;[a[i], a[j]] = [a[j], a[i]]; return { ...f, steps: a } })
  const flowMedia = (i, key) => setProjFlow(f => ({ ...f, steps: f.steps.map((s, j) => j === i ? { ...s, media: (s.media || []).includes(key) ? s.media.filter(m => m !== key) : [...(s.media || []), key] } : s) }))
  const flowMediaMove = (i, mi, d) => setProjFlow(f => ({ ...f, steps: f.steps.map((s, j) => { if (j !== i) return s; const a = [...(s.media || [])]; const k = mi + d; if (k < 0 || k >= a.length) return s;[a[mi], a[k]] = [a[k], a[mi]]; return { ...s, media: a } }) }))
  const optSet = (i, oi, patch) => setProjFlow(f => ({ ...f, steps: f.steps.map((s, j) => j === i ? { ...s, opciones: (s.opciones || []).map((o, k) => k === oi ? { ...o, ...patch } : o) } : s) }))
  const optAdd = i => setProjFlow(f => ({ ...f, steps: f.steps.map((s, j) => j === i ? { ...s, opciones: [...(s.opciones || []), { label: '', claves: '', respuesta: '', ir_a: '', pasar_asesor: false }] } : s) }))
  // Una pregunta de UNA sola opción deja al cliente sin forma de decir que no:
  // contesta "No", el bot no lo encuentra y repregunta. Este botón arma las dos
  // opciones de una vez, con sus palabras ya puestas y editables.
  const optAddSiNo = i => setProjFlow(f => ({
    ...f,
    steps: f.steps.map((s, j) => j === i ? {
      ...s,
      opciones: [
        ...(s.opciones || []),
        { label: 'Sí', claves: 'si, claro, ok, dale, ya, listo, por favor, obvio', respuesta: '', ir_a: '', pasar_asesor: true },
        { label: 'No', claves: 'no, ahorita no, más tarde, después, todavía no, gracias', respuesta: 'Sin problema 😊 Cualquier duda escríbeme por acá y seguimos cuando quieras.', ir_a: '', pasar_asesor: false },
      ],
    } : s),
  }))
  const optDel = (i, oi) => setProjFlow(f => ({ ...f, steps: f.steps.map((s, j) => j === i ? { ...s, opciones: (s.opciones || []).filter((_, k) => k !== oi) } : s) }))
  // ---- biblioteca de material del flujo (subir imágenes/videos + links con descripción) ----
  const libAdd = it => setProjFlow(f => ({ ...f, media_lib: [...(f.media_lib || []), it] }))
  const libSet = (id, patch) => setProjFlow(f => ({ ...f, media_lib: f.media_lib.map(x => x.id === id ? { ...x, ...patch } : x) }))
  const libMove = (id, d) => setProjFlow(f => { const a = [...(f.media_lib || [])]; const i = a.findIndex(x => x.id === id); const j = i + d; if (i < 0 || j < 0 || j >= a.length) return f;[a[i], a[j]] = [a[j], a[i]]; return { ...f, media_lib: a } })
  const libDel = id => setProjFlow(f => ({ ...f, media_lib: (f.media_lib || []).filter(x => x.id !== id), bombardeo: (f.bombardeo || []).filter(b => b !== id), steps: f.steps.map(s => ({ ...s, media: (s.media || []).filter(m => m !== id) })) }))
  const bombToggle = id => setProjFlow(f => ({ ...f, bombardeo: (f.bombardeo || []).includes(id) ? f.bombardeo.filter(b => b !== id) : [...(f.bombardeo || []), id] }))
  const subirMedia = async (e, tipo) => {
    const files = Array.from(e.target.files || []); e.target.value = ''
    if (!files.length) return
    setSubiendo(true)
    for (const file of files) {
      const ext = (file.name.split('.').pop() || 'bin').toLowerCase()
      const path = 'bot-flow/' + brainSel.slice(2) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.' + ext
      let url
      try { url = await subirRuta(path, file) }
      catch (err) { await avisar('No se pudo subir ' + file.name + ': ' + err.message); continue }
      libAdd({ id: nuevoPasoId(), tipo, url, desc: '' })
    }
    setSubiendo(false)
  }
  const guardarFlujo = async () => {
    setProjQMsg('GUARDANDO...')
    const clean = {
      reask_min: Math.max(0, parseInt(projFlow.reask_min) || 0), reask_unit: projFlow.reask_unit === 'seg' ? 'seg' : 'min', max_reasks: Number(projFlow.max_reasks) || 0, reask_text: (projFlow.reask_text || '').trim(), pausa_seg: Math.max(0, Number(projFlow.pausa_seg) || 0),
      media_lib: (projFlow.media_lib || []).filter(m => (m.url || '').trim()).map(m => ({ id: m.id, tipo: m.tipo, url: (m.url || '').trim(), desc: (m.desc || '').trim() })),
      bombardeo: projFlow.bombardeo || [],
      steps: (projFlow.steps || []).map(s => ({
        id: s.id, tipo: s.tipo === 'pregunta' ? 'pregunta' : 'mensaje', texto: (s.texto || '').trim(), media: s.media || [], pasar_asesor: !!s.pasar_asesor,
        ...(s.tipo === 'pregunta' && String(s.reask_min).trim() !== '' ? { reask_min: Math.max(0, parseInt(s.reask_min) || 0) } : {}),
        ...(s.tipo === 'pregunta' && (s.reask_unit === 'seg' || s.reask_unit === 'min') ? { reask_unit: s.reask_unit } : {}),
        ...(s.tipo === 'pregunta' && (s.reask_text || '').trim() ? { reask_text: (s.reask_text || '').trim() } : {}),
        ...(s.tipo === 'pregunta' ? { sin_respuesta: ['mensaje', 'asesor', 'siguiente', 'detener'].includes(s.sin_respuesta) ? s.sin_respuesta : 'detener' } : {}),
        ...(s.tipo === 'pregunta' && s.sin_respuesta === 'mensaje' && (s.sin_respuesta_texto || '').trim() ? { sin_respuesta_texto: (s.sin_respuesta_texto || '').trim() } : {}),
        opciones: s.tipo === 'pregunta' ? (s.opciones || []).map(o => ({ label: (o.label || '').trim(), claves: (o.claves || '').trim(), respuesta: (o.respuesta || '').trim(), ir_a: o.ir_a || '', pasar_asesor: !!o.pasar_asesor })).filter(o => o.label) : [],
      })).filter(s => s.texto || (s.media && s.media.length) || (s.opciones && s.opciones.length)),
    }
    const notify = String(projNotify || '').replace(/\D/g, '') || null
    const { error } = await supabase.from('projects').update({ bot_flow: clean, lead_notify_phone: notify }).eq('id', brainSel.slice(2))
    setProjQMsg(error ? 'ERROR: ' + error.message : '✅ GUARDADO — el bot usa el flujo en máx. 1 minuto')
    if (!error) cargarBrains()
  }
  // ---- guardado de los paneles estructurados (seguimiento / gerencia) ----
  const setSec = (tag, v) => setSecCards(c => ({ ...c, [tag]: v }))
  const gcSet = (i, patch) => setGerCmds(a => a.map((x, j) => j === i ? { ...x, ...patch } : x))
  const gcAdd = () => setGerCmds(a => [...a, { claves: '', tipo: 'consulta', consulta: 'lotes', texto: '', accion: 'crear_tarea' }])
  const gcDel = i => setGerCmds(a => a.filter((_, j) => j !== i))
  const guardarSeguimiento = async () => {
    setCfgMsg('GUARDANDO...')
    const { error } = await supabase.from('bot_brains').upsert({ key: 'secretaria', content: armarSecc(secCards, SEC_CARDS), updated_at: new Date().toISOString() })
    setCfgMsg(error ? 'ERROR: ' + error.message : '✅ GUARDADO — el bot lo usa en máx. 1 minuto')
    if (!error) cargarBrains()
  }
  const guardarGerCmds = async () => {
    setCfgMsg('GUARDANDO...')
    const cmds = gerCmds.map(c => ({ claves: (c.claves || '').trim(), tipo: ['texto', 'accion'].includes(c.tipo) ? c.tipo : 'consulta', consulta: c.consulta || 'lotes', texto: (c.texto || '').trim(), accion: c.accion || 'crear_tarea' })).filter(c => c.claves)
    const { error } = await supabase.from('bot_brains').upsert({ key: 'gerencia_cmd', content: JSON.stringify(cmds), updated_at: new Date().toISOString() })
    setCfgMsg(error ? 'ERROR: ' + error.message : '✅ GUARDADO — el bot lo usa en máx. 1 minuto')
    if (!error) cargarBrains()
  }
  // Preguntas cerradas del proyecto (flujo de ventas sin IA): máx 5, cada una con opciones.
  const guardarPreguntas = async () => {
    setProjQMsg('GUARDANDO...')
    const limpias = projQ
      .map(x => ({ q: (x.q || '').trim(), opciones: (x.opciones || []).map(o => (o || '').trim()).filter(Boolean) }))
      .filter(x => x.q)
      .slice(0, 5)
    const notify = String(projNotify || '').replace(/\D/g, '') || null
    const { error } = await supabase.from('projects').update({ bot_questions: limpias, lead_notify_phone: notify }).eq('id', brainSel.slice(2))
    setProjQMsg(error ? 'ERROR: ' + error.message : '✅ GUARDADO — el bot las usa en máx. 1 minuto')
    if (!error) cargarBrains()
  }
  const guardarBrain = async () => {
    setBrainMsg('GUARDANDO...')
    let error
    if (brainSel.startsWith('p:')) {
      ({ error } = await supabase.from('projects').update({ bot_knowledge: brainTxt }).eq('id', brainSel.slice(2)))
    } else {
      ({ error } = await supabase.from('bot_brains').upsert({ key: brainSel, content: brainTxt, updated_at: new Date().toISOString() }))
    }
    setBrainMsg(error ? 'ERROR: ' + error.message : '✅ GUARDADO — el bot lo usa en máx. 1 minuto')
    if (!error) cargarBrains()
  }
  // Enseñarle un dato: se agrega como línea al cerebro APRENDIDO (el bot lo usa en ~1 min).
  const ensenar = async () => {
    const dato = ensenaTxt.trim()
    if (!dato) return
    setBrainMsg('APRENDIENDO...')
    const actual = (brains.find(x => x.key === 'aprendido')?.content || '').trim()
    const fecha = new Date().toLocaleDateString('es-PE')
    const nuevo = (actual ? actual + '\n' : '') + '- ' + dato + '  (aprendido ' + fecha + ')'
    const { error } = await supabase.from('bot_brains').upsert({ key: 'aprendido', content: nuevo, updated_at: new Date().toISOString() })
    setEnsenaTxt('')
    setBrainMsg(error ? 'ERROR: ' + error.message : '✅ APRENDIDO — el bot lo usa en máx. 1 minuto')
    if (!error) { const { b } = await cargarBrains(); if (brainSel === 'aprendido') setBrainTxt(b.find(x => x.key === 'aprendido')?.content || nuevo) }
  }
  // guarda la configuración de pases de lista / avisos del seguimiento en bot_settings
  const guardarSecCfg = async () => {
    setSecMsg('GUARDANDO...')
    const now = new Date().toISOString()
    const rows = [
      { key: 'sec_checkins', value: JSON.stringify(secCfg.checkins.map(h => String(h).slice(0, 5))), updated_at: now },
      { key: 'sec_recordatorio', value: secCfg.recordatorio ? '1' : '0', updated_at: now },
      { key: 'sec_aviso_hora', value: secCfg.avisoHora ? '1' : '0', updated_at: now },
      { key: 'seg_ia', value: secCfg.segIA === false ? '0' : '1', updated_at: now },
      { key: 'sec_aviso_antes_min', value: String(Math.max(0, Math.min(240, parseInt(secCfg.avisoAntes) || 0))), updated_at: now },
      ...(String(secCfg.motivos || '').trim() ? [{ key: 'tarea_motivos', value: JSON.stringify(String(secCfg.motivos).split(',').map(x => x.trim()).filter(Boolean).slice(0, 15)), updated_at: now }] : []),
      { key: 'sec_feedback', value: secCfg.feedback ? '1' : '0', updated_at: now },
      { key: 'hora_feedback_sec', value: String(secCfg.feedbackHora).slice(0, 5), updated_at: now },
      { key: 'sec_saludo_activo', value: secCfg.saludoActivo ? '1' : '0', updated_at: now },
      { key: 'sec_saludo_hora', value: String(secCfg.saludoHora).slice(0, 5), updated_at: now },
      { key: 'hora_resumen_sec', value: String(secCfg.resumenHora || '18:00').slice(0, 5), updated_at: now },
      { key: 'sec_resumen_destinos', value: JSON.stringify(secCfg.resumenDestinos || []), updated_at: now },
    ]
    const { error } = await supabase.from('bot_settings').upsert(rows)
    setSecMsg(error ? 'ERROR: ' + error.message : '✅ GUARDADO — el bot lo aplica en máx. 1 minuto')
  }
  const setCheckinCount = n => setSecCfg(c => {
    const def = ['09:00', '13:00', '16:30', '18:00']
    const arr = [...c.checkins]
    while (arr.length < n) arr.push(def[arr.length] || '12:00')
    return { ...c, checkins: arr.slice(0, n) }
  })
  const subirMd = e => {
    const file = e.target.files?.[0]
    if (!file) return
    const r = new FileReader()
    r.onload = () => { setBrainTxt(String(r.result || '')); setBrainMsg('📄 ' + file.name + ' cargado — revisa y pulsa GUARDAR') }
    r.readAsText(file)
    e.target.value = ''
  }

  const convsRef = useRef([])
  // solo las columnas que el panel usa (no `*`): baja el EGRESS de cada refresco
  const CONV_COLS = 'id, phone, wa_jid, last_message_at, flow_state, modo, tag, etiquetas, ultimo_entrante_at, project_id, assigned_to, session_id, humano_desde, lead_id, client_id, is_test, leads(full_name, status), clients(full_name), projects(name, color)'
  const cargarConvs = async () => {
    const { data } = await soloMios(supabase.from('whatsapp_conversations').select(CONV_COLS))
      .order('last_message_at', { ascending: false, nullsFirst: false }).limit(300)
    setConvs(data || []); convsRef.current = data || []
  }
  // wa_sessions: desde el 27 oct 2026 solo late la fila del 960 (Cloud API); las demás
  // (Brisas, etc.) quedan apagadas y sirven solo para filtrar sus chats viejos.
  const cargarSesiones = async () => {
    const { data, error } = await supabase.from('wa_sessions').select('*').order('is_corporate', { ascending: false }).order('created_at')
    if (error) return
    setSesiones(data || [])
  }
  const [proysAll, setProysAll] = useState([])
  const cargarProysAll = async () => {
    const { data } = await supabase.from('projects').select('id, name, color').neq('empresa', EMPRESA_CONSORCIO).order('name')
    setProysAll(data || [])
  }
  const sesionViva = s => s.latido && (Date.now() - new Date(s.latido).getTime()) < 120000
  // (crear y asignar el número se hace desde la ficha del proyecto, en Proyectos)
  // abrir CEREBROS directo en el flujo del proyecto de este número
  const abrirFlujoDe = async projectId => {
    setVerBrains(true)
    const { b, p } = await cargarBrains()
    elegirBrain('p:' + projectId, b, p)
    setTimeout(() => document.querySelector('.glass b')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100)
  }
  const setSesCampo = async (id, campos) => {
    const { error } = await supabase.from('wa_sessions').update(campos).eq('id', id)
    if (error) await avisar('ERROR: ' + error.message)
    cargarSesiones()
  }
  const marcarCorporativa = async id => {
    if (!await confirmar('¿Hacer de este número el CORPORATIVO?\n\nPor el corporativo salen: seguimiento de secretarias, comandos de gerencia y avisos internos.')) return
    await supabase.from('wa_sessions').update({ is_corporate: false }).neq('id', id)
    await setSesCampo(id, { is_corporate: true })
  }
  const borrarSesion = async s => {
    // El corporativo ya no lleva el seguimiento (eso vive en Telegram), así que
    // también se puede eliminar; solo se avisa por si aún se usa como respaldo.
    const aviso = s.is_corporate
      ? `¿ELIMINAR el número CORPORATIVO "${s.label}"?\n\nEra el respaldo para avisos internos que no tuvieran número propio (el seguimiento ya sale por Telegram).\n\nSus chats quedan en el historial.`
      : `¿ELIMINAR el número "${s.label}"?\n\nSus chats quedan en el historial pero ese WhatsApp deja de atenderse desde el panel.`
    if (!await confirmar(aviso, { peligro: true, aceptar: 'Sí, eliminar' })) return
    await supabase.from('wa_sessions').delete().eq('id', s.id)
    cargarSesiones()
  }
  const cargarUsuarios = async () => {
    if (!jefeBandeja) return
    const { data } = await supabase.from('profiles').select('id, full_name, role, active').order('full_name')
    setUsuarios((data || []).filter(u => u.active !== false))
  }
  const cargarMsgs = async c => {
    if (!c) return
    if (c.cob) return cargarMsgsCob(c)
    const lid = String(c.wa_jid || '').split('@')[0].replace(/\D/g, '')
    const dests = lid && lid !== c.phone ? [c.phone, lid] : [c.phone]
    // salientes: los de ESTA conversación + los históricos sin conversación (por teléfono)
    const orSched = `conversation_id.eq.${c.id},and(conversation_id.is.null,recipient_phone.in.(${dests.join(',')}))`
    // solo los ~150 más recientes de cada lado (con el backup un chat puede tener miles):
    // el orden DESC + limit baja el EGRESS muchísimo; el sort final los deja cronológicos.
    const [ins, outs, voz] = await Promise.all([
      supabase.from('whatsapp_messages').select('id, body, created_at, direction, media_url, media_type, media_name, delivery_status').eq('conversation_id', c.id).order('created_at', { ascending: false }).limit(150),
      supabase.from('scheduled_messages').select('body, sent_at, scheduled_for, status, tipo, media_url, media_type, media_name, sender_id, wa_msg_id, edited_at, entrega, entrega_error, last_error').or(orSched).in('status', ['enviado', 'fallido', 'pendiente']).order('scheduled_for', { ascending: false }).limit(150),
      // notas de voz transcritas (sql/93). Consulta aparte: si la columna no existe, falla sola y la bandeja sigue
      supabase.from('whatsapp_messages').select('id, transcripcion').eq('conversation_id', c.id).eq('media_type', 'audio').not('transcripcion', 'is', null).limit(150),
    ])
    const transcritas = new Map((voz.data || []).map(v => [v.id, v.transcripcion]))
    const a = (ins.data || []).map(m => ({ body: m.body, at: m.created_at, dir: m.direction || 'in', media_url: m.media_url, media_type: m.media_type, media_name: m.media_name, cel: m.delivery_status === 'celular', hist: m.delivery_status === 'historial', entrega: TICKS[m.delivery_status] ? m.delivery_status : null, transcripcion: transcritas.get(m.id) }))
    const b = (outs.data || [])
      .filter(m => m.tipo !== 'edit_panel')   // las ediciones no son burbujas (actualizan el original)
      .map(m => m.tipo === 'vcard_panel'
        ? ({ body: '📇 Contacto "' + (m.body || '') + '" (tarjeta al celular del chip: función de Baileys, ya no existe).', at: m.sent_at || m.scheduled_for, dir: 'out', tipo: m.tipo, info: true, fallo: m.status === 'fallido', pend: m.status === 'pendiente' })
        : ({ body: m.body, at: m.sent_at || m.scheduled_for, dir: 'out', tipo: m.tipo, fallo: m.status === 'fallido', pend: m.status === 'pendiente', media_url: m.media_url, media_type: m.media_type, media_name: m.media_name, sender_id: m.sender_id, wa_msg_id: m.wa_msg_id, editado: !!m.edited_at, entrega: m.entrega || null, err: m.entrega_error || m.last_error || null }))
    if (selRef.current?.id !== c.id) return   // ya se abrió otro chat mientras llegaba
    setMsgsDe(c.id)
    setMsgs([...a, ...b].filter(x => x.body || x.media_url).sort((x, y) => new Date(x.at) - new Date(y.at)))
  }

  // deps [role]: el perfil llega asíncrono; cuando el rol aparece se recargan las
  // partes de admin (flags/números/usuarios) y se recrea el intervalo sin capturas viejas.
  // (el operador carga el directorio y los usuarios para LEER la bandeja completa; los ajustes del bot no)
  useEffect(() => { cargarConvs(); cargarCob(); cargarSesiones(); cargarProysAll(); cargarExtras(); cargarTelsClientes(); if (esAdminW) cargarFlags(); if (jefeBandeja) { cargarNums(); cargarUsuarios() } }, [role])
  // la lista de teléfonos de clientes cambia poco: cada 5 min alcanza
  useEffect(() => { const t = setInterval(() => { if (!pausadoRef.current) cargarTelsClientes() }, 5 * 60000); return () => clearInterval(t) }, [])
  useEffect(() => {
    if (selRef.current?.id !== sel?.id) { setMsgs([]); setMsgsDe(null); setVerDatos(false) }   // no mostrar los mensajes del chat anterior
    selRef.current = sel; setOptimistas([]); cargarMsgs(sel); marcarLeido(sel)
    // chat de cobranza: los no leídos viven en la base (cobranza_chats.no_leidos)
    if (sel?.cob && sel.no_leidos) supabase.from('cobranza_chats').update({ no_leidos: 0 }).eq('id', sel.cob_id).then(() => { setCobChats(l => l.map(c => c.id === sel.id ? { ...c, no_leidos: 0 } : c)) }, () => {})
  }, [sel])
  useEffect(() => {
    setIaExperimento(true)
    if (sel?.flow_state !== 'ia' || !sel?.lead_id) return
    let vigente = true
    supabase.rpc('ventas_ia_es_experimento', { lid: sel.lead_id })
      .then(({ data, error }) => { if (vigente && !error) setIaExperimento(!!data) })
    return () => { vigente = false }
  }, [sel?.id, sel?.lead_id, sel?.flow_state])
  // pedir permiso de notificación una vez
  useEffect(() => { try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission() } catch {} }, [])
  // AHORRO DE EGRESS: pausar el panel cuando nadie lo usa (pestaña oculta o 5 min
  // sin tocar nada). Mientras pausado no se hacen recargas; el websocket realtime
  // sigue conectado (es barato) y avisa igual, pero sin bajar las 300 convs.
  const [pausado, setPausado] = useState(false)
  const pausadoRef = useRef(false)
  const ultAccion = useRef(Date.now())
  const setPausa = v => { pausadoRef.current = v; setPausado(v) }
  useEffect(() => {
    const reanudar = () => { ultAccion.current = Date.now(); if (pausadoRef.current) { setPausa(false); cargarConvs(); cargarCob(); cargarSesiones(); if (selRef.current) cargarMsgs(selRef.current) } }
    const tocar = () => { ultAccion.current = Date.now(); if (pausadoRef.current) reanudar() }
    const evs = ['mousemove', 'keydown', 'click', 'touchstart', 'wheel']
    evs.forEach(e => window.addEventListener(e, tocar, { passive: true }))
    const onVis = () => { if (document.hidden) setPausa(true); else reanudar() }
    document.addEventListener('visibilitychange', onVis)
    const t = setInterval(() => { if (!pausadoRef.current && !document.hidden && Date.now() - ultAccion.current > 5 * 60000) setPausa(true) }, 30000)
    return () => { evs.forEach(e => window.removeEventListener(e, tocar)); document.removeEventListener('visibilitychange', onVis); clearInterval(t) }
  }, [])
  // TIEMPO REAL: mensajes al instante (RLS respeta lo que cada quien puede ver).
  // El poll queda solo de respaldo, y más lento (realtime cubre lo urgente).
  useEffect(() => {
    const ch = supabase.channel('wa-panel-' + (profile?.id || 'x'))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'whatsapp_messages' }, ({ new: msg }) => {
        if (!pausadoRef.current) { cargarConvs(); if (selRef.current && msg.conversation_id === selRef.current.id) cargarMsgs(selRef.current) }
        if ((msg.direction || 'in') === 'in') { const conv = convsRef.current.find(c => c.id === msg.conversation_id); notificarEntrante(msg, conv) }   // avisa aun en pausa
      })
      // estado de entrega de los salientes del bot (wa_marcar_entrega, sql/158)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'whatsapp_messages' }, ({ new: msg }) => {
        if (!pausadoRef.current && selRef.current && msg.conversation_id === selRef.current.id) cargarMsgs(selRef.current)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_conversations' }, () => { if (!pausadoRef.current) { cargarConvs(); if (verConteoRef.current) cargarConteo() } })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'scheduled_messages' }, ({ new: m }) => {
        if (!pausadoRef.current && selRef.current && (m.conversation_id === selRef.current.id || m.recipient_phone === selRef.current.phone)) cargarMsgs(selRef.current)
      })
      // chats de COBRANZA (sql/165): avisos, respuestas del agente, ecos del celular y estados
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cobranza_mensajes' }, ({ new: m }) => {
        if (!pausadoRef.current) { cargarCob(); if (selRef.current?.cob && m.chat_id === selRef.current.cob_id) cargarMsgsCob(selRef.current) }
        if (m.direccion === 'in') notificarEntranteCob(m)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cobranza_mensajes' }, ({ new: m }) => {
        if (!pausadoRef.current && selRef.current?.cob && m.chat_id === selRef.current.cob_id) cargarMsgsCob(selRef.current)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cobranza_chats' }, () => { if (!pausadoRef.current) cargarCob() })
      .subscribe()
    return () => { try { supabase.removeChannel(ch) } catch {} }
  }, [role, profile?.id])
  useEffect(() => {
    // con realtime activo el poll es solo respaldo: cada 60s y solo si el panel está activo
    const t = setInterval(() => { if (pausadoRef.current) return; cargarConvs(); cargarCob(); cargarSesiones(); if (esAdminW) cargarFlags(); if (verConteoRef.current) cargarConteo(); if (selRef.current) cargarMsgs(selRef.current) }, 60000)
    return () => clearInterval(t)
  }, [role])
  // al último mensaje, moviendo solo la caja (scrollIntoView arrastraba también la página)
  const alFinal = () => { const c = cajaRef.current; if (c) c.scrollTop = c.scrollHeight }
  useEffect(alFinal, [msgs.length, optimistas.length])
  // PC: al abrir un chat, que la caja de escribir quede a la vista (en el celular ya ocupa toda la pantalla)
  useEffect(() => { if (msgsDe) cajaRef.current?.parentElement.scrollIntoView({ block: 'nearest' }) }, [msgsDe])
  // una foto que termina de bajar empuja los mensajes: si se estaba al final, se sigue al final
  const alCargarFoto = e => { const c = cajaRef.current; if (c && c.scrollHeight - c.scrollTop - c.clientHeight < e.currentTarget.offsetHeight + 120) alFinal() }
  // un optimista desaparece cuando su mensaje real ya llegó (por realtime/poll)
  useEffect(() => {
    if (!optimistas.length) return
    setOptimistas(os => os.filter(o => !msgs.some(m => m.dir === 'out' && !m.pend && (m.body || '') === (o.body || '') && (!!m.media_url === !!o.media_url))))
  }, [msgs])
  const agregarOptimista = env => setOptimistas(o => [...o, { ...env, at: new Date().toISOString(), key: 'op' + Math.random(), dir: 'out', tipo: 'manual_panel', pend: true, sender_id: profile?.id, optim: true }])

  if (!['admin', 'superuser', 'operador', 'secretary', 'manager', 'asesor'].includes(role)) return <div className="glass" style={{ padding: 24 }}>Sin acceso al chat de WhatsApp.</div>

  // BANDEJA ÚNICA: los chats de cobranza + los del bot. Si un cliente tiene chat de cobranza,
  // su chat viejo (Baileys) no se repite: se ve como historial 🗄️ dentro del de cobranza.
  const cobPhones = new Set(cobChats.map(c => nueveDe(c.phone)).filter(p => p.length === 9))
  const todas = [...cobChats, ...convs.filter(c => !cobPhones.has(nueveDe(c.phone)))]
    .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0))
  const lista = todas.filter(c => {
    if (filtroProy && c.project_id !== filtroProy) return false
    if (filtroTag && !(c.etiquetas || []).includes(filtroTag)) return false
    if (filtroAsig && c.assigned_to !== filtroAsig) return false
    if (filtroSes && c.session_id !== filtroSes) return false
    if (busca) {
      const q = busca.toLowerCase()
      if (!((c.phone || '').includes(q) || (c.leads?.full_name || '').toLowerCase().includes(q) || (c.clients?.full_name || '').toLowerCase().includes(q))) return false
    }
    if (filtro === 'calificados') return c.flow_state === 'completado'
    if (filtro === 'flujo') return ['espera_nombre', 'espera_proyecto', 'flow'].includes(c.flow_state)
    if (filtro === 'clientes') return esClienteDe(c)          // teléfono en una ficha = cliente (regla de quien_escribe.js); los de cobranza siempre
    if (filtro === 'leads') return !esClienteDe(c)
    if (filtro === 'cobranza') return !!c.cob                 // solo los que atiende el agente de cobranza
    if (filtro === 'ventana') return ventanaDe(c).abierta     // se le puede escribir texto libre ahora
    if (filtro === 'humanos') return c.flow_state === 'humano' || c.modo === 'humano'
    if (filtro === 'mios') return c.assigned_to === profile?.id
    if (filtro === 'silenciados') return !!nums.find(n => c.phone && ['desactivado', 'silencio'].includes(n.tipo) && (c.phone.endsWith(n.phone.slice(-9)) || n.phone.endsWith(String(c.phone).slice(-9))))
    return true
  })
  // proyectos presentes en la bandeja (para el filtro por color, con conteo)
  const proysBandeja = (() => {
    const m = new Map()
    todas.forEach(c => { if (c.project_id && c.projects) { const e = m.get(c.project_id) || { p: c.projects, n: 0 }; e.n++; m.set(c.project_id, e) } })
    return [...m.entries()]
  })()
  const nombreUsuario = id => usuarios.find(u => u.id === id)?.full_name?.split(' ')[0] || '¿?'
  // búsqueda GLOBAL: más allá de los 300 chats cargados (por teléfono o por nombre de lead/cliente)
  const buscarGlobal = async () => {
    const q = busca.trim()
    if (q.length < 2) return
    setBuscandoG(true)
    const dig = q.replace(/\D/g, '')
    const cols = '*, leads(full_name, status), clients(full_name), projects(name, color)'
    const reqs = []
    if (dig.length >= 3) reqs.push(soloMios(supabase.from('whatsapp_conversations').select(cols)).ilike('phone', '%' + dig + '%').limit(30))
    const [lead, cli] = await Promise.all([
      supabase.from('leads').select('phone').ilike('full_name', '%' + q + '%').limit(30),
      supabase.from('clients').select('phone').ilike('full_name', '%' + q + '%').limit(30),
    ])
    const p9 = [...(lead.data || []), ...(cli.data || [])].map(x => String(x.phone || '').replace(/\D/g, '').slice(-9)).filter(p => p.length >= 6)
    if (p9.length) reqs.push(soloMios(supabase.from('whatsapp_conversations').select(cols)).or([...new Set(p9)].map(p => `phone.ilike.%${p}%`).join(',')).limit(30))
    const res = await Promise.all(reqs)
    const enLista = new Set(lista.map(c => c.id))
    const seen = new Set(), extra = []
    for (const r of res.flatMap(x => x.data || [])) { if (enLista.has(r.id) || seen.has(r.id)) continue; seen.add(r.id); extra.push(r) }
    setGlobales(extra); setBuscandoG(false)
  }
  // tarjeta de un chat en la bandeja (se reusa en la lista y en resultados globales)
  const chatItem = c => {
    const f = FLOW[c.flow_state]
    const tn = tipoDe(c.phone)
    const colProy = c.projects?.color || null
    const nsinleer = c.cob ? (c.no_leidos || 0) : (noLeidos[c.id] || 0)
    return (
      <div key={c.id} onClick={() => setSel(c)}
        style={{ padding: 10, borderRadius: 10, cursor: 'pointer', marginBottom: 4, borderLeft: colProy ? `3px solid ${colProy}` : undefined, background: sel?.id === c.id ? 'rgba(140,155,122,.18)' : nsinleer ? 'rgba(37,211,102,.07)' : 'transparent', border: '1px solid ' + (sel?.id === c.id ? 'rgba(140,155,122,.5)' : 'transparent') }}>
        <div className="u-d-f u-jc-sb u-g-6">
          <b className="u-fs-13">{nombreDe(c)}</b>
          <span style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
            {nsinleer > 0 && <span style={{ background: '#25d366', color: '#04210f', fontSize: 10, fontWeight: 800, borderRadius: 20, padding: '0 6px', minWidth: 16, textAlign: 'center' }}>{nsinleer}</span>}
            {c.ultimo_entrante_at && !ventanaDe(c).abierta && <span className="u-fs-10" title="Ventana de 24 h cerrada: solo se le puede escribir con plantilla">🔒</span>}
            <span className="muted u-fs-11 u-nw">{fh(c.last_message_at)}</span>
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
          <span className="muted u-fs-12">+{c.phone}</span>
          <span className="u-d-f u-g-4 u-fwr">
            {sesiones.length > 1 && c.session_id && (() => { const sn = sesiones.find(x => x.id === c.session_id); const col = colorSesion(c.session_id) || '#8b95a1'; return sn ? <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: '1px solid ' + col, color: col }}>📱 {sn.label}</span> : null })()}
            {c.projects && <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: `1px solid ${colProy || '#6fd0c9'}`, color: colProy || '#6fd0c9' }}>{(c.projects.name || '').split(' ').slice(-1)[0].toUpperCase()}</span>}
            {(c.etiquetas || []).map(t => <span key={t} style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: `1px solid ${colorTag(t)}`, color: colorTag(t) }}>🏷️ {t}</span>)}
            {c.cob && <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: '1px solid #e0b34c', color: '#e0b34c' }} title="Lo atiende el agente de cobranza (Cobranza IA) por el mismo 960">💵 COBRANZA</span>}
            {c.modo === 'humano' && <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: '1px solid #e8975a', color: '#e8975a' }}>{c.cob ? '👩 SECRETARIA' : '👤 EN HUMANO'}</span>}
            {c.assigned_to && <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: '1px solid #7ec8e3', color: '#7ec8e3' }} title="Chat asignado">⭐ {c.assigned_to === profile?.id ? 'MÍO' : nombreUsuario(c.assigned_to)}</span>}
            {tn && tn.tipo !== 'bot' && (() => { const tt = TIPOS.find(x => x.v === tn.tipo); return <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: `1px solid ${tt?.c || '#888'}`, color: tt?.c || '#888' }}>{tt?.s || tn.tipo.toUpperCase()}</span> })()}
            {f && c.modo !== 'humano' && <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: `1px solid ${f.c}`, color: f.c }}>{f.t}</span>}
            {esClienteDe(c) && <span title="Su teléfono está en una ficha de cliente" style={{ fontSize: 10, padding: '1px 7px', borderRadius: 20, border: '1px solid #b8a1d9', color: '#b8a1d9' }}>CLIENTE</span>}
          </span>
        </div>
        {c.cob && c.ultimo_texto && (
          <div className="muted" style={{ fontSize: 11, marginTop: 3, textTransform: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.ultimo_texto}>
            {AUTOR_COB[c.ultimo_autor] ? AUTOR_COB[c.ultimo_autor].split(' ')[0] + ' ' : ''}{c.ultimo_texto}
          </div>
        )}
      </div>
    )
  }
  const nombreDe = c => c.clients?.full_name || c.leads?.full_name || 'SIN NOMBRE'
  const tipoDe = phone => nums.find(n => phone && (phone.endsWith(n.phone.slice(-9)) || n.phone.endsWith(String(phone).slice(-9))))
  const Toggle = ({ on, onClick, icon, label }) => (
    <button className={`sw ${on ? 'on' : 'off'}`} onClick={onClick} title={label + (on ? ': activo — clic para apagar' : ': apagado — clic para encender')}>
      <span className="track"><span className="knob" /></span>
      {icon} {label} <span className="st">{on ? 'ON' : 'OFF'}</span>
    </button>
  )

  return (
    <div>
      <div className="page-head u-d-f u-jc-sb u-ai-c u-fwr u-g-10">
        <h1 className="u-d-f u-ai-c u-g-10">WhatsApp
          {pausado && <span title="El panel se pausó para ahorrar datos. Mueve el mouse para reactivarlo (los avisos siguen llegando)." style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, border: '1px solid #8b95a1', color: '#8b95a1', cursor: 'pointer' }} onClick={() => { ultAccion.current = Date.now(); setPausa(false); cargarConvs() }}>⏸ EN PAUSA</span>}
        </h1>
        {/* celular: los controles se abren con un botón; sueltos se salían de la pantalla y tapaban los chats */}
        <button type="button" className="btn-ghost solo-cel" aria-expanded={verOpc} onClick={() => setVerOpc(v => !v)}>⚙ Opciones {verOpc ? '▴' : '▾'}</button>
        <div className={'u-d-f u-g-8 u-fwr u-ai-c wa-opc' + (verOpc ? ' ver' : '')}>
          {esAdminW && (<>
          <Toggle on={flags.bot_activo} onClick={() => setFlag('bot_activo', !flags.bot_activo)} icon="🤖" label="BOT" />
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '4px 10px 4px 12px', borderRadius: 12, border: '1px solid rgba(255,255,255,.1)', opacity: flags.bot_activo ? 1 : 0.45 }}>
            <span className="muted" style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.5px' }}>AGENTES</span>
            <Toggle on={flags.ia_activa} onClick={() => setFlag('ia_activa', !flags.ia_activa)} icon="🤖" label="LEADS" />
            <span title="La cobranza ya no la hace este bot: la atiende el agente con IA por el número oficial (menú Cobranza IA)"
              style={{ fontSize: 11, fontWeight: 700, color: '#8b95a1', padding: '0 4px' }}>💵 COBRANZA → Cobranza IA</span>
            <Toggle on={flags.seguimiento_activo !== false} onClick={() => setFlag('seguimiento_activo', flags.seguimiento_activo === false)} icon="🗓️" label="SEGUIMIENTO" />
          </span>
          </>)}
          {(() => {
            // Un solo chip: el número oficial por la Cloud API. Late la fila del 960 en
            // wa_sessions (modo API del agente) o, si no existe, bot_settings.wa_latido.
            const ses = sesiones.find(s => String(s.phone || '').endsWith(NUM_OFICIAL.slice(-9))) || sesiones.find(s => sesionViva(s))
            const lat = ses ? ses.latido : waLatido
            const vivo = lat && (Date.now() - new Date(lat).getTime()) < 120000
            const [txt, col] = vivo ? ['🟢 EN LÍNEA', '#6fdd9b'] : lat ? ['🔴 SIN LATIDO', '#e07b7b'] : ['⚪ SIN DATOS', '#8b95a1']
            return <span onClick={() => esAdminW && setVerSes(true)}
              title={'Número oficial +' + NUM_OFICIAL + ' por la API de Meta (Cloud API). ' + (lat ? 'Último latido del agente: ' + new Date(lat).toLocaleTimeString('es-PE') : 'El agente aún no reporta latido.') + (vivo ? '' : ' Si sigue rojo, revisa el droplet (pm2) o reinicia.')}
              style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 20, border: `1px solid ${col}99`, color: col, cursor: esAdminW ? 'pointer' : 'default' }}>
              {txt} · ☁️ API OFICIAL +51 960 487 000</span>
          })()}
          {esAdminW && <button className="btn-ghost" onClick={() => setVerSes(!verSes)} title="Números de WhatsApp: el oficial (API) y los apagados">📱 MIS NÚMEROS ({sesiones.length || 1})</button>}
          {esAdminW && <button className="btn-ghost" onClick={reiniciarBot} title="Si el agente dejó de responder, reinícialo desde aquí (el número no se desconecta)">🔁 REINICIAR</button>}
          {cobChats.length > 0 && <Link className="btn-ghost" to="/cobranza-ia?tab=envios" title="Resumen del envío de avisos: cuántos salieron, llegaron, se leyeron y quién respondió, por día y proyecto">📨 ENVÍOS DEL DÍA</Link>}
          <a className="btn-ghost" href="/manual-bandeja-whatsapp.html" target="_blank" rel="noreferrer" title="Manual de la bandeja: etiquetas, ventana de 24 h, estado de entrega, cliente o lead">📖 MANUAL</a>
          {role === 'superuser' && <button className="btn-ghost" onClick={() => setVerAvisos(v => !v)}
            title="Números que reciben copia de cada lead y pedido de asesor">📢 COPIA AVISOS{listaAvisos.length ? ' (' + listaAvisos.length + ')' : ''}</button>}
          {role === 'superuser' && <button className="btn-ghost" onClick={cambiarAdmin} title="Número que recibe avisos, reportes y resúmenes">👑 ADMIN{adminPhone ? ': +' + adminPhone : ''}</button>}
          {esAdminW && <button className="btn-ghost" onClick={() => setVerNums(!verNums)}>📇 DIRECTORIO ({nums.length})</button>}
          {esAdminW && <button className="btn-ghost" onClick={async () => { const v = !verBrains; setVerBrains(v); if (v) { const { b, p } = await cargarBrains(); elegirBrain('secretaria', b, p) } }}>🧠 CEREBROS</button>}
        </div>
      </div>

      {/* ---- COPIA DE AVISOS: quiénes reciben cada lead y cada pedido de asesor ---- */}
      {verAvisos && role === 'superuser' && (
        <div className="glass" style={{ padding: '12px 14px', marginBottom: 12, border: '1px solid rgba(120,180,140,.45)' }}>
          <b style={{ fontSize: 13, color: '#7fbf9a' }}>📢 COPIA DE AVISOS</b>
          <p className="muted small" style={{ margin: '3px 0 8px', textTransform: 'none' }}>
            Estos números reciben <b>cada lead nuevo</b> y <b>cada pedido de asesor</b>, además del ADMIN
            (+{adminPhone || '—'}) y del asesor de cada proyecto. También les llega el <b>latido</b> que confirma
            que el bot sigue vivo. El bot los relee en máximo 1 minuto.
          </p>
          <div className="u-d-f u-g-6 u-fwr u-ai-c u-mb-8">
            <input value={avisoNuevo} placeholder="51924947651" data-ayuda="Número que recibirá copia de cada lead nuevo y de cada pedido de asesor, con 51 delante (ej. 51924947651). Pulsa Enter o + Agregar número; el bot lo aplica en 1 minuto." style={{ flex: '0 1 190px', textTransform: 'none' }}
              onChange={e => setAvisoNuevo(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); agregarAviso() } }} />
            <button className="btn-ghost" onClick={agregarAviso}>+ Agregar número</button>
          </div>
          {listaAvisos.length === 0
            ? <p className="muted small u-m0 u-tt-n">Todavía no hay números en copia. El ADMIN igual recibe todo.</p>
            : (
              <div className="u-d-f u-g-6 u-fwr">
                {listaAvisos.map(n => (
                  <span key={n} className="tok" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, padding: '.25rem .55rem' }}>
                    📱 +{n}
                    <button className="btn-ghost" style={{ padding: '0 4px', fontSize: 12 }} title="Quitar de la copia"
                      onClick={() => guardarAvisos(listaAvisos.filter(x => x !== n).join(','))}>✕</button>
                  </span>
                ))}
              </div>
            )}
          {cfgMsg && <p className="ok small u-m-600">{cfgMsg}</p>}
        </div>
      )}


      {/* Gestor de números por proyecto (wa_sessions) */}
      {verSes && esAdminW && (
        <div className="glass" style={{ padding: 14, marginBottom: 14 }}>
          <div className="u-d-f u-g-10 u-ai-c u-fwr">
            <b>📱 NÚMEROS DE WHATSAPP (uno por proyecto)</b>
          </div>
          <p className="muted" style={{ fontSize: 12, margin: '4px 0 10px' }}>
            Desde el <b>27 oct 2026</b> todo sale por el <b>+51 960 487 000</b> (API oficial de Meta, conectada por C-Soft):
            leads, clientes y lo que escribes desde el panel. Los demás números quedaron <b>apagados</b> (ya no hay QR ni
            celular que vincular); sus chats siguen aquí como historial. El interruptor LEADS y el flujo se editan en la ficha del proyecto.
          </p>
          {sesiones.length === 0 && <p className="muted">Aún no hay números registrados (¿ya se corrió sql/30 y se redesplegó el agente?).</p>}
          {sesiones.map(s => (
            <div key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '7px 0', borderBottom: '1px solid rgba(255,255,255,.06)', flexWrap: 'wrap', opacity: sesionViva(s) ? 1 : .6 }}>
              <span className="u-fs-14" title={sesionViva(s) ? 'En línea por la Cloud API' : 'Apagado (Baileys se apagó el 27 oct 2026)'}>{sesionViva(s) ? '☁️' : '⏸'}</span>
              <input value={s.label || ''} data-ayuda="Nombre corto de este número (ej. BRISAS). Se guarda en mayúsculas al salir del campo y es el que se ve en los botones para filtrar la bandeja por número." onChange={e => setSesiones(a => a.map(x => x.id === s.id ? { ...x, label: e.target.value } : x))}
                onBlur={e => setSesCampo(s.id, { label: e.target.value.trim().toUpperCase() })} style={{ width: 130, fontWeight: 700 }} />
              <span className="muted" style={{ fontSize: 12, width: 110 }}>{s.phone ? '+' + s.phone : '(sin vincular)'}</span>
              {s.hist_ultimo && <span className="muted u-fs-10" title={'Historial de chats importado del celular: ' + new Date(s.hist_ultimo).toLocaleString('es-PE')}>🗄️ backup ✓</span>}
              <span className="muted" style={{ fontSize: 11, maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                title="Proyecto que atiende este número (se asigna al crearlo desde su ficha en Proyectos)">
                {proysAll.find(p => p.id === s.project_id)?.name || '— sin proyecto —'}
              </span>
              <button className="btn-ghost" onClick={() => setSesCampo(s.id, { leads_activo: !(s.leads_activo !== false) })}
                title={s.leads_activo !== false ? 'LEADS de este número ENCENDIDO: atiende a los interesados con el flujo de su proyecto. Clic para apagar (solo humano).' : 'LEADS de este número APAGADO: no responde a interesados nuevos. Clic para encender.'}
                style={{ fontSize: 10, borderColor: s.leads_activo !== false ? '#9ccb86' : '#8b95a1', color: s.leads_activo !== false ? '#9ccb86' : '#8b95a1' }}>
                🤖 LEADS {s.leads_activo !== false ? 'ON' : 'OFF'}</button>
              {s.project_id && <button className="btn-ghost u-fs-10" title="Editar el flujo del bot de este proyecto" onClick={() => abrirFlujoDe(s.project_id)}>✏️ FLUJO</button>}
              {s.is_corporate
                ? <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 20, border: '1px solid #e7c15a', color: '#e7c15a' }}>★ CORPORATIVO</span>
                : <button className="btn-ghost u-fs-10" onClick={() => marcarCorporativa(s.id)} title="Hacer de este el número de seguimiento/gerencia/avisos">☆ hacer corporativo</button>}
              <span className="u-ml-a u-d-f u-g-6 u-ai-c">
                {!sesionViva(s) && <span className="muted u-fs-10">APAGADO · solo historial</span>}
                <button className="btn-ghost" onClick={() => borrarSesion(s)} title="Eliminar este número">✕</button>
              </span>
            </div>
          ))}
        </div>
      )}

      {esAdminW && !flags.bot_activo && <div className="glass" style={{ padding: '8px 14px', marginBottom: 10, border: '1px solid rgba(224,123,123,.6)', color: '#e07b7b' }}>⚠️ BOT APAGADO: no responde a nadie. Vuelve a activarlo cuando quieras. (La cobranza no depende de este interruptor: vive en Cobranza IA.)</div>}

      {verBrains && (
        <div className="glass" style={{ padding: 14, marginBottom: 14 }}>
          <b>🧠 CEREBROS DEL BOT</b>
          <p className="muted" style={{ fontSize: 12, margin: '4px 0 10px' }}>
            El cerebro del bot dividido por áreas. Toca un nodo del mapa para editarlo. Si un cerebro está VACÍO,
            el bot usa su versión por defecto. Los cambios rigen en máximo 1 minuto, sin reiniciar nada.
          </p>
          <div className="dos-paneles" style={{ display: 'grid', gridTemplateColumns: 'minmax(360px, 520px) 1fr', gap: 16, alignItems: 'start' }}>
            <div className="glass" style={{ padding: 8, background: 'rgba(0,0,0,.18)' }}>
              <BrainMap nodes={buildNodes()} selected={brainSel} onSelect={elegirBrain} />
            </div>
            <div>
          <div className="u-d-f u-g-8 u-fwr u-mb-10 u-ai-c">
            <select value={brainSel} onChange={e => elegirBrain(e.target.value)} style={{ maxWidth: 340 }} data-ayuda="Elige qué parte del bot editar: SECRETARIA (horarios y mensajes del seguimiento), GERENCIA (comandos y notas) o la FICHA de un proyecto (su flujo de leads y su info). Es lo mismo que tocar un nodo del mapa.">
              {BRAIN_DEFS.map(b => <option key={b.k} value={b.k}>{b.t}</option>)}
              {proys.map(p => <option key={p.id} value={'p:' + p.id}>📁 FICHA: {p.name}</option>)}
            </select>
            {brainSel !== 'secretaria' && (<>
              <label className="btn-ghost u-cp" data-ayuda="Carga un archivo .md o .txt en el cuadro de texto de abajo, reemplazando lo que hay. No se guarda solo: revísalo y pulsa 💾 GUARDAR.">
                📄 SUBIR .MD
                <input className="u-d-n" type="file" accept=".md,.txt" onChange={subirMd} />
              </label>
              <button className="btn" onClick={guardarBrain}>💾 GUARDAR{brainSel === 'gerencia' ? ' NOTAS' : ''}</button>
              {brainMsg && <span className="u-fs-12">{brainMsg}</span>}
            </>)}
          </div>
          {brainSel === 'aprendido' && (
            <div style={{ border: '1px solid rgba(232,151,90,.5)', borderRadius: 10, padding: 10, marginBottom: 10, background: 'rgba(232,151,90,.06)' }}>
              <b style={{ color: '#e8975a', fontSize: 13 }}>💡 ENSÉÑALE ALGO</b>
              <p className="muted" style={{ fontSize: 11, margin: '3px 0 8px' }}>Escribe un dato en una frase y el bot lo recordará (se agrega a la lista de abajo). Ej: "La oficina abre de 9am a 6pm" · "El plano de Cashibo ya está actualizado" · "No quedan lotes en la Mz A".</p>
              <div className="u-d-f u-g-8">
                <input className="u-f1 u-tt-n" value={ensenaTxt} onChange={e => setEnsenaTxt(e.target.value)} data-ayuda="Escribe un dato en una frase (ej. La oficina abre de 9am a 6pm) y pulsa Enter o ENSEÑAR. Se agrega con la fecha al cerebro APRENDIDO y el bot lo usa en 1 minuto." placeholder="Enséñale un dato…" onKeyDown={e => { if (e.key === 'Enter') ensenar() }} />
                <button className="btn" onClick={ensenar}>ENSEÑAR</button>
              </div>
              <p className="muted u-fs-10 u-mt-6">También por WhatsApp: desde el número ADMIN escríbele al bot <b>aprende: &lt;dato&gt;</b>.</p>
            </div>
          )}
          {brainSel === 'secretaria' && (
            <>
              <div style={{ border: '1px solid rgba(184,161,217,.5)', borderRadius: 10, padding: 12, marginBottom: 10, background: 'rgba(184,161,217,.06)' }}>
                <b style={{ color: '#b8a1d9', fontSize: 13 }}>🗓️ HORARIOS DEL SEGUIMIENTO</b>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '10px 0', fontSize: 12 }}>
                  <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={secCfg.saludoActivo} onChange={e => setSecCfg(c => ({ ...c, saludoActivo: e.target.checked }))} data-ayuda="Marca para que cada mañana el bot salude al equipo con sus pendientes del día, a la hora de al lado. Se aplica al pulsar 💾 GUARDAR HORARIOS." /> ☀️ Saludo matutino con los pendientes del día a las
                  </label>
                  <input type="time" data-ayuda="Hora del saludo matutino con los pendientes (ej. 07:30). A esa misma hora sale “el día del equipo” para quienes reciben el resumen." value={secCfg.saludoHora} onChange={e => setSecCfg(c => ({ ...c, saludoHora: e.target.value }))} style={{ fontSize: 12, padding: '3px 6px' }} />
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '10px 0' }}>
                  <label className="u-fs-12">Pases de lista al día:{' '}
                    <select data-ayuda="Cuántas veces al día el bot pasa lista de lo pendiente (1 a 4). Al cambiarlo aparecen o se quitan las casillas de hora." value={secCfg.checkins.length} onChange={e => setCheckinCount(Number(e.target.value))} style={{ fontSize: 12, padding: '4px 8px' }}>
                      {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  {secCfg.checkins.map((h, i) => (
                    <label className="u-fs-12" key={i}>Hora {i + 1}:{' '}
                      <input type="time" data-ayuda="Hora de este pase de lista: el bot re-pregunta a cada uno lo que sigue pendiente." value={h} onChange={e => setSecCfg(c => { const a = [...c.checkins]; a[i] = e.target.value; return { ...c, checkins: a } })} style={{ fontSize: 12, padding: '3px 6px' }} />
                    </label>
                  ))}
                </div>
                <p className="muted u-fs-11 u-m-008">A cada hora, el bot pasa lista de lo que sigue <b>pendiente</b> (re-pregunta lo no confirmado).</p>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
                  <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={secCfg.recordatorio} onChange={e => setSecCfg(c => ({ ...c, recordatorio: e.target.checked }))} data-ayuda="Marca para que el bot vuelva a escribir si alguien no contesta el pase de lista en 45 minutos." /> Recordar si no responde (45 min)
                  </label>
                  <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={secCfg.avisoHora} onChange={e => setSecCfg(c => ({ ...c, avisoHora: e.target.checked }))} data-ayuda="Marca para que el bot avise a la persona antes de la hora de cada tarea que tiene hora, con los minutos de al lado." /> Avisar
                    <input type="number" min="0" max="240" value={secCfg.avisoAntes ?? '30'} onChange={e => setSecCfg(c => ({ ...c, avisoAntes: e.target.value }))} style={{ width: 56, fontSize: 12, padding: '2px 4px' }} data-ayuda="Minutos de anticipación del aviso de cada tarea, de 0 a 240. 0 = avisa a la hora exacta." />
                    min antes de la hora de cada tarea
                  </label>
                  <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={secCfg.feedback} onChange={e => setSecCfg(c => ({ ...c, feedback: e.target.checked }))} data-ayuda="Marca para que al cierre del día el bot pregunte a cada uno si hizo algo extra que no estaba en sus tareas. Al marcarla aparece la hora." /> Preguntar “¿algo extra?” al cerrar
                  </label>
                  {secCfg.feedback && (
                    <label className="u-fs-12">a las{' '}
                      <input type="time" data-ayuda="Hora en que el bot pregunta “¿algo extra?”. Debe ser antes de la hora del resumen del día." value={secCfg.feedbackHora} onChange={e => setSecCfg(c => ({ ...c, feedbackHora: e.target.value }))} style={{ fontSize: 12, padding: '3px 6px' }} />
                    </label>
                  )}
                </div>
                {/* 28 nov 2026: el cierre del día lo entiende la IA (seguimiento_ia.js) */}
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, marginTop: 10 }}>
                  <label style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={secCfg.segIA !== false} onChange={e => setSecCfg(c => ({ ...c, segIA: e.target.checked }))} data-ayuda="Marcada: la IA entiende respuestas libres (“4 hecho, 6 pausa por lluvia”) y cuesta ≈ USD 0.0004 por respuesta. Desmarcada: el bot solo entiende números y “listo”." /> 🧠 Entender las respuestas con IA (Claude Haiku 5.5, ≈ USD 0.0004 por respuesta)
                  </label>
                </div>
                <p className="muted u-fs-10 u-mt-4">Con la IA, cada uno responde como habla ("4 hecho, quedó en venir el 15", "6 pausa por lluvia hasta el viernes"). Lo nuevo que mencione se propone con un botón para confirmar. Apagada, o si falla, el bot entiende solo números y "listo".</p>
                <label className="u-fs-12" style={{ display: 'block', marginTop: 8 }}>⏸ Motivos para pausar una tarea (separados por coma)
                  <input className="u-w-100 u-tt-n" data-ayuda="Escribe los motivos válidos para pausar una tarea, separados por coma (máximo 15). Son las opciones que el bot ofrece al pausar. Si lo dejas vacío se mantienen los que había." value={secCfg.motivos || ''} onChange={e => setSecCfg(c => ({ ...c, motivos: e.target.value }))} placeholder="Lluvia, Espera de un tercero, Falta de dinero, Salud, Reprogramada, Descartada" style={{ fontSize: 12, marginTop: 3 }} />
                </label>
                {/* 27 nov 2026: el resumen del día ya no va solo al administrador: se elige a quién */}
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, marginTop: 10 }}>
                  <label className="u-fs-12">📋 Resumen del día a las{' '}
                    <input type="time" data-ayuda="Hora en que sale por Telegram el resumen del día a las personas marcadas al lado (ej. 18:00)." value={secCfg.resumenHora} onChange={e => setSecCfg(c => ({ ...c, resumenHora: e.target.value }))} style={{ fontSize: 12, padding: '3px 6px' }} />
                  </label>
                  <span>para:</span>
                  {(() => {
                    const dig = s => String(s || '').replace(/\D/g, '')
                    // nombre + primer apellido: "YOMAIRA DEL CARMEN MACEDO ORBEZO" -> "YOMAIRA MACEDO"
                    const corto = n => { const w = String(n || '').trim().split(/\s+/); return w.length >= 4 ? w[0] + ' ' + w[w.length - 2] : w.slice(0, 2).join(' ') }
                    const opciones = [
                      ...(adminPhone ? [{ phone: dig(adminPhone), nombre: 'ADMINISTRADOR' }] : []),
                      ...equipoSeg.filter(p => dig(p.phone).slice(-9) !== dig(adminPhone).slice(-9))
                        .sort((a, b) => (a.tipo === 'gerencia' ? 0 : 1) - (b.tipo === 'gerencia' ? 0 : 1))
                        .map(p => ({ phone: dig(p.phone), nombre: (p.tipo === 'gerencia' ? '👔 ' : '') + corto(p.full_name) })),
                    ]
                    const marcado = ph => (secCfg.resumenDestinos || []).includes(ph)
                    const alternar = ph => setSecCfg(c => ({ ...c, resumenDestinos: marcado(ph) ? c.resumenDestinos.filter(x => x !== ph) : [...(c.resumenDestinos || []), ph] }))
                    return opciones.map(o => (
                      <label key={o.phone} style={{ display: 'flex', gap: 5, alignItems: 'center', cursor: 'pointer' }}>
                        <input type="checkbox" checked={marcado(o.phone)} onChange={() => alternar(o.phone)} data-ayuda="Marca a quién le llega el resumen del día por Telegram. Si no marcas a nadie, va al administrador. Quien no vinculó su Telegram no lo recibe." /> {o.nombre}
                      </label>
                    ))
                  })()}
                </div>
                <p className="muted u-fs-10 u-mt-4">Llega por Telegram, con lo comercial del día (leads, visitas, separaciones, ventas, pagos y gastos por aprobar) para gerencia. Los mismos reciben a la hora del saludo matutino "el día del equipo". Cada uno ve solo lo que le permite la privacidad de las tareas (el superusuario, todo). Si no marcas a nadie, va al administrador. Quien no vinculó su Telegram no lo recibe.</p>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, marginTop: 8 }}>
                  <button className="btn" onClick={guardarSecCfg}>💾 GUARDAR HORARIOS</button>
                  {secMsg && <span className="u-fs-12">{secMsg}</span>}
                </div>
              </div>
              <p className="muted u-fs-11 u-m-008">Un cuadro por cada mensaje del seguimiento. Vacío = plantilla por defecto.</p>
              {SEC_CARDS.map(([tag, lbl, toks]) => (
                <div className="u-mb-8" key={tag}>
                  <label className="u-fs-12 u-fw-7">{lbl}</label>
                  <div className="muted u-fs-10">{toks}</div>
                  <textarea data-ayuda={'Texto de este mensaje del seguimiento. Puedes usar las variables de arriba (' + toks + '), que se reemplazan solas. Vacío = el bot usa su texto por defecto. Guarda con 💾 GUARDAR MENSAJES.'} value={secCards[tag] || ''} onChange={e => setSec(tag, e.target.value)} style={{ width: '100%', minHeight: 42, textTransform: 'none', fontSize: 12.5, marginTop: 2 }} />
                </div>
              ))}
              <button className="btn" onClick={guardarSeguimiento}>💾 GUARDAR MENSAJES</button>
              {cfgMsg && <span className="u-fs-12 u-ml-8">{cfgMsg}</span>}
            </>
          )}
          {brainSel === 'gerencia' && (
            <div>
              <div style={{ border: '1px solid rgba(111,208,201,.4)', borderRadius: 8, padding: 10, marginBottom: 10, background: 'rgba(111,208,201,.06)' }}>
                <b style={{ fontSize: 12, color: '#6fd0c9' }}>🔑 Comandos por palabra clave</b>
                <p className="muted" style={{ fontSize: 10, margin: '2px 0 8px' }}>Gerencia escribe una palabra clave y el bot: <b>consulta</b> el sistema, responde un <b>texto fijo</b>, o ejecuta una <b>acción</b> (programar/reprogramar tareas). Las acciones van al inicio del mensaje: <i>{'<palabra> <secretaria> <fecha/hora> <descripción>'}</i>. Ej: <b>agenda</b> cami mañana 10am llevar contratos.</p>
                {gerCmds.map((c, i) => (
                  <div key={i} style={{ display: 'flex', gap: 5, alignItems: 'center', marginBottom: 5, flexWrap: 'wrap' }}>
                    <input value={c.claves} data-ayuda="Palabras que gerencia escribe para disparar este comando, separadas por coma (ej. agenda, asignar). Un comando sin palabras clave no se guarda." placeholder="palabras clave: agenda, asignar" onChange={e => gcSet(i, { claves: e.target.value })} style={{ flex: '1 1 140px', textTransform: 'none' }} />
                    <select className="u-fs-11" value={c.tipo} onChange={e => gcSet(i, { tipo: e.target.value })} data-ayuda="Consulta al sistema: responde con datos del CRM. Texto fijo: contesta siempre lo que escribas. Acción: programa o reprograma una tarea de una secretaria.">
                      <option value="consulta">consulta al sistema</option>
                      <option value="texto">texto fijo</option>
                      <option value="accion">acción (tareas)</option>
                    </select>
                    {c.tipo === 'consulta'
                      ? <select className="u-fs-11" value={c.consulta} data-ayuda="Elige qué dato del sistema responde el bot con este comando (lotes, cuotas vencidas, ingresos del mes, etc.)." onChange={e => gcSet(i, { consulta: e.target.value })}>{CONSULTAS_GER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                      : c.tipo === 'accion'
                        ? <select className="u-fs-11" value={c.accion} data-ayuda="Crear/programar tarea: agenda una tarea nueva. Reprogramar tarea: cambia la fecha/hora de una existente. Se escribe: palabra, secretaria, fecha/hora y descripción." onChange={e => gcSet(i, { accion: e.target.value })}>{ACCIONES_GER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                        : <input value={c.texto} data-ayuda="Texto que el bot contesta tal cual cuando gerencia escribe la palabra clave." placeholder="texto que responde" onChange={e => gcSet(i, { texto: e.target.value })} style={{ flex: '1 1 160px', textTransform: 'none' }} />}
                    <button className="btn-ghost" onClick={() => gcDel(i)}>✕</button>
                  </div>
                ))}
                <div className="u-d-f u-g-8 u-ai-c">
                  <button className="btn-ghost" onClick={gcAdd}>+ Comando</button>
                  <button className="btn" onClick={guardarGerCmds}>💾 GUARDAR COMANDOS</button>
                  {cfgMsg && <span className="u-fs-12">{cfgMsg}</span>}
                </div>
              </div>
              <p className="muted u-fs-11 u-m-004">
                Abajo, <b>notas internas</b> (opcional) para las preguntas libres con IA de gerencia — ej. "margen mínimo por lote S/ X".
              </p>
            </div>
          )}
          {brainSel.startsWith('p:') && (
            <div style={{ border: '1px solid rgba(156,203,134,.5)', borderRadius: 10, padding: 12, marginBottom: 10, background: 'rgba(156,203,134,.06)' }}>
              <b style={{ color: 'var(--accent-strong)', fontSize: 13 }}>🧩 FLUJO DEL BOT (sin IA)</b>
              <p className="muted" style={{ fontSize: 11, margin: '3px 0 8px' }}>Lo único fijo es que el bot <b>reconoce el proyecto</b> por el mensaje del cliente (y si no lo identifica, le pregunta cuál). De ahí en adelante corre <b>SOLO estos pasos, tal cual</b>: mensajes con material adjunto y preguntas cerradas que responden por <b>número o palabra clave</b>, con ramas (ir a otro paso) y disparadores de <b>pasar al asesor</b>. <b>El 1er paso es tu bienvenida</b> (no hay nada predeterminado: ni nombre, ni preguntas por defecto). Vacío = el bot solo registra el lead y avisa al asesor. Usa <b>{'{proyecto}'}</b> y <b>{'{nombre}'}</b> en cualquier texto y se reemplazan solos.</p>

              {/* El bot ya entiende los "si" y "no" de siempre (con o sin tilde, con
                  emoji, "ya pues", "ahorita no"...). Acá se AGREGAN las de la casa;
                  no reemplazan a las de fábrica. Vale para todos los proyectos. */}
              <div style={{ border: '1px solid rgba(120,180,140,.4)', borderRadius: 8, padding: 10, marginBottom: 10, background: 'rgba(120,180,140,.06)' }}>
                <b style={{ fontSize: 12, color: '#7fbf9a' }}>👍 Palabras de SÍ y NO para TODAS las preguntas</b>
                <p className="muted" style={{ fontSize: 11, margin: '3px 0 6px' }}>
                  Las de cada pregunta se ponen <b>en su propio paso</b> (botón <b>+ Sí / No</b>, más abajo) — eso es lo normal.
                  Esto de acá es el <b>respaldo general</b>: vale para todos los proyectos y todas las preguntas.
                  El bot ya trae las de siempre (<i>sí, claro, ok, dale, ya, listo, 👍 · no, ahorita no, más tarde, lo voy a pensar</i>), con tilde o sin tilde.
                  Agrega solo las que se digan en tu zona y no estén.
                </p>
                <div className="u-d-f u-g-8 u-fwr u-ai-c">
                  <input value={clavesSi} data-ayuda="Palabras extra que el bot debe leer como SÍ en todas las preguntas de todos los proyectos, separadas por coma. Se suman a las de fábrica; tildes y mayúsculas dan igual." placeholder="para SÍ: mándale, hagámoslo, ya pues" onChange={e => setClavesSi(e.target.value)} style={{ flex: '1 1 220px', textTransform: 'none' }} />
                  <input value={clavesNo} data-ayuda="Palabras extra que el bot debe leer como NO en todas las preguntas, separadas por coma. Se suman a las de fábrica. Guarda con 💾 Guardar palabras." placeholder="para NO: nanay, ni hablar, después vemos" onChange={e => setClavesNo(e.target.value)} style={{ flex: '1 1 220px', textTransform: 'none' }} />
                  <button className="btn-ghost" onClick={guardarClavesSN}>💾 Guardar palabras</button>
                </div>
                <p className="muted u-fs-11 u-m-600">
                  Si el bot no entiende <b>dos veces seguidas</b>, deja de repreguntar y pasa el lead a un asesor.
                </p>
              </div>

              <div style={{ border: '1px solid rgba(232,151,90,.4)', borderRadius: 8, padding: 10, marginBottom: 10, background: 'rgba(232,151,90,.06)' }}>
                <b style={{ fontSize: 12, color: '#e8975a' }}>📎 Material del flujo (se sube aquí, no del proyecto)</b>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '6px 0 8px' }}>
                  <label className="btn-ghost u-cp" data-ayuda="Sube una o varias imágenes al material de este flujo. Luego las adjuntas en los pasos; queda guardado al pulsar 💾 GUARDAR FLUJO.">🖼️ Subir imágenes<input className="u-d-n" type="file" accept="image/*" multiple onChange={e => subirMedia(e, 'imagen')} /></label>
                  <label className="btn-ghost u-cp" data-ayuda="Sube uno o varios videos al material de este flujo para adjuntarlos en los pasos. Queda guardado al pulsar 💾 GUARDAR FLUJO.">🎬 Subir videos<input className="u-d-n" type="file" accept="video/*" multiple onChange={e => subirMedia(e, 'video')} /></label>
                  <label className="btn-ghost u-cp" data-ayuda="Sube uno o varios PDF (plano, brochure…) al material de este flujo para adjuntarlos en los pasos. Queda guardado al pulsar 💾 GUARDAR FLUJO.">📄 Subir PDF<input className="u-d-n" type="file" accept="application/pdf,.pdf" multiple onChange={e => subirMedia(e, 'pdf')} /></label>
                  <button className="btn-ghost" onClick={() => libAdd({ id: nuevoPasoId(), tipo: 'link', url: '', desc: '' })}>🔗 Agregar link</button>
                  {subiendo && <span className="u-fs-11">subiendo…</span>}
                </div>
                {(projFlow.media_lib || []).length === 0 && <p className="muted u-fs-11">Aún no hay material. Sube imágenes/videos o agrega links.</p>}
                {(projFlow.media_lib || []).map((m, mli) => (
                  <div key={m.id} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 5, flexWrap: 'wrap', padding: '4px 6px', border: '1px solid rgba(255,255,255,.1)', borderRadius: 6 }}>
                    <b style={{ fontSize: 10, opacity: .6, width: 16 }}>{mli + 1}.</b>
                    <button className="btn-ghost" onClick={() => libMove(m.id, -1)} title="Subir">▲</button>
                    <button className="btn-ghost" onClick={() => libMove(m.id, 1)} title="Bajar">▼</button>
                    <span className="u-fs-11">{m.tipo === 'video' ? '🎬' : m.tipo === 'pdf' ? '📄' : m.tipo === 'link' ? '🔗' : '🖼️'}</span>
                    {m.tipo === 'link'
                      ? <input value={m.url} data-ayuda="Pega el link completo (Maps, YouTube, tour 360°…), empezando con https://. Un link vacío se descarta al guardar el flujo." placeholder="https://…" onChange={e => libSet(m.id, { url: e.target.value })} style={{ flex: '1 1 160px', textTransform: 'none', fontSize: 11 }} />
                      : <a href={m.url} target="_blank" rel="noreferrer" style={{ fontSize: 10, color: '#7ec8e3', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>ver archivo</a>}
                    <input value={m.desc} data-ayuda="Texto que el bot manda junto con este material. También es el nombre con el que lo reconoces al adjuntarlo en un paso." placeholder="descripción / texto que acompaña la imagen" onChange={e => libSet(m.id, { desc: e.target.value })} style={{ flex: '1 1 200px', textTransform: 'none', fontSize: 11 }} />
                    <button className="btn-ghost" onClick={() => libDel(m.id)}>✕</button>
                  </div>
                ))}
                <p className="muted u-fs-10 u-mt-4">Cada material se envía <b>uno por uno</b> con su descripción como texto. Adjunta los que quieras en cada paso del flujo (abajo).</p>
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10, padding: '8px 10px', border: '1px solid rgba(255,255,255,.1)', borderRadius: 8, fontSize: 12 }}>
                <label>👤 Asesor (recibe el lead):</label>
                <input value={projNotify} data-ayuda="Número del asesor que recibe los leads de este proyecto, con 51 delante (ej. 51924947651). Se guarda con 💾 GUARDAR FLUJO; vacío = sin asesor." placeholder="51 + número" onChange={e => setProjNotify(e.target.value)} style={{ width: 160 }} />
                <span style={{ width: 8 }} />
                <label title="Si el lead no responde una pregunta, tras este tiempo el bot pasa al siguiente paso">⏭️ Si no responde, pasar al siguiente a los</label>
                <input type="number" min="0" data-ayuda="Tiempo por defecto que el bot espera respuesta en una pregunta antes de seguir (la unidad se elige al lado). 0 = espera indefinida. Cada pregunta puede tener el suyo." value={projFlow.reask_min} onChange={e => setProjFlow(f => ({ ...f, reask_min: e.target.value }))} style={{ width: 54 }} />
                <select className="u-fs-12" value={projFlow.reask_unit || 'min'} onChange={e => setProjFlow(f => ({ ...f, reask_unit: e.target.value }))} data-ayuda="Unidad del tiempo de espera por defecto: segundos o minutos. Las preguntas que digan “(unidad global)” usan esta.">
                  <option value="seg">segundos</option>
                  <option value="min">minutos</option>
                </select>
                <span className="muted u-fs-9">(default; 0 = espera indefinida. Ajustable por pregunta.)</span>
                <span style={{ width: 8 }} />
                <label title="Tiempo que 'escribe' entre cada mensaje/imagen del flujo">⏱️ Pausa entre mensajes</label>
                <input type="number" min="0" max="30" data-ayuda="Segundos que el bot espera (como si escribiera) entre cada mensaje o archivo del flujo, de 0 a 30. Ej. 3." value={projFlow.pausa_seg} onChange={e => setProjFlow(f => ({ ...f, pausa_seg: e.target.value }))} style={{ width: 44 }} /> seg
              </div>

              {projFlow.steps.map((s, i) => (
                <div key={s.id} style={{ border: '1px solid rgba(255,255,255,.12)', borderRadius: 8, padding: 10, marginBottom: 8, background: 'rgba(0,0,0,.12)' }}>
                  <div className="u-d-f u-g-6 u-ai-c u-mb-6 u-fwr">
                    <b className="u-fs-12">Paso {i + 1}</b>
                    <select className="u-fs-12" value={s.tipo} onChange={e => flowSet(i, { tipo: e.target.value })} data-ayuda="Mensaje: el bot lo manda y sigue al próximo paso. Pregunta: espera la respuesta y la compara con las opciones de abajo para decidir a dónde ir.">
                      <option value="mensaje">💬 Mensaje</option>
                      <option value="pregunta">❓ Pregunta</option>
                    </select>
                    <label style={{ fontSize: 11, display: 'flex', gap: 4, alignItems: 'center', cursor: 'pointer', color: s.pasar_asesor ? '#e0b34c' : undefined }}>
                      <input type="checkbox" checked={!!s.pasar_asesor} onChange={e => flowSet(i, { pasar_asesor: e.target.checked })} data-ayuda="Marca para que, al terminar este paso, el bot pase el lead al asesor del proyecto." /> pasar al asesor tras este paso
                    </label>
                    <span className="u-ml-a" />
                    <button className="btn-ghost" onClick={() => flowMove(i, -1)} title="Subir">▲</button>
                    <button className="btn-ghost" onClick={() => flowMove(i, 1)} title="Bajar">▼</button>
                    <button className="btn-ghost" onClick={() => flowDel(i)} title="Quitar paso">✕</button>
                  </div>
                  <textarea value={s.texto} data-ayuda="Lo que el bot escribe en este paso. Puedes usar {nombre} y {proyecto}, que se reemplazan solos. El material adjunto sale después de este texto." placeholder={s.tipo === 'pregunta' ? 'Texto de la pregunta (ej. ¿Para qué buscas el lote?)' : 'Texto del mensaje'} onChange={e => flowSet(i, { texto: e.target.value })} style={{ width: '100%', minHeight: 44, textTransform: 'none', fontSize: 12.5 }} />
                  <div style={{ margin: '6px 0' }}>
                    <span className="muted u-fs-11">📎 Material a enviar (en este orden, después del texto):</span>
                    {(projFlow.media_lib || []).length === 0 && <span className="muted u-fs-10"> (sube material arriba)</span>}
                    {(s.media || []).map((mid, mi) => {
                      const m = (projFlow.media_lib || []).find(x => x.id === mid)
                      if (!m) return null
                      const ic = m.tipo === 'video' ? '🎬' : m.tipo === 'pdf' ? '📄' : m.tipo === 'link' ? '🔗' : '🖼️'
                      return (
                        <div key={mid} style={{ display: 'flex', gap: 4, alignItems: 'center', marginTop: 3, fontSize: 11 }}>
                          <b style={{ width: 16 }}>{mi + 1}.</b> <span>{ic}</span>
                          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'none' }}>{m.desc ? m.desc.slice(0, 30) : '(sin descripción)'}</span>
                          <button className="btn-ghost" onClick={() => flowMediaMove(i, mi, -1)} title="Subir">▲</button>
                          <button className="btn-ghost" onClick={() => flowMediaMove(i, mi, 1)} title="Bajar">▼</button>
                          <button className="btn-ghost" onClick={() => flowMedia(i, mid)} title="Quitar">✕</button>
                        </div>
                      )
                    })}
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 5 }}>
                      {(projFlow.media_lib || []).filter(m => !(s.media || []).includes(m.id)).map(m => {
                        const ic = m.tipo === 'video' ? '🎬' : m.tipo === 'pdf' ? '📄' : m.tipo === 'link' ? '🔗' : '🖼️'
                        return <button key={m.id} className="btn-ghost u-fs-10 u-tt-n" onClick={() => flowMedia(i, m.id)}>+ {ic} {m.desc ? m.desc.slice(0, 14) : 'material'}</button>
                      })}
                    </div>
                  </div>
                  {s.tipo === 'pregunta' && (
                    <div style={{ borderTop: '1px dashed rgba(255,255,255,.12)', paddingTop: 6, marginTop: 4 }}>
                      {(s.opciones || []).map((o, oi) => (
                        <div key={oi} style={{ display: 'flex', gap: 5, alignItems: 'center', marginBottom: 5, flexWrap: 'wrap' }}>
                          <input value={o.label} data-ayuda="Nombre de la opción que el cliente puede elegir (ej. Inversión); también puede responder con su número. Una opción sin nombre se descarta al guardar." placeholder="Opción (ej. Inversión)" onChange={e => optSet(i, oi, { label: e.target.value })} style={{ flex: '1 1 120px', textTransform: 'none' }} />
                          <input value={o.claves} data-ayuda="Palabras opcionales que también cuentan como esta opción, separadas por coma (ej. invertir, negocio)." placeholder="palabras clave: invertir, negocio" onChange={e => optSet(i, oi, { claves: e.target.value })} style={{ flex: '1 1 150px', textTransform: 'none' }} />
                          <input value={o.respuesta || ''} placeholder="respuesta si elige esto (opcional)" data-ayuda="Lo que el bot contesta cuando el cliente elige esta opción (opcional). Acepta {nombre} y {proyecto}." onChange={e => optSet(i, oi, { respuesta: e.target.value })} style={{ flex: '1 1 190px', textTransform: 'none' }} />
                          <select className="u-fs-11" value={o.ir_a} onChange={e => optSet(i, oi, { ir_a: e.target.value })} data-ayuda="A qué paso salta el bot si el cliente elige esta opción. “Siguiente paso” sigue el orden normal; elegir otro paso arma una rama.">
                            <option value="">→ siguiente paso</option>
                            {projFlow.steps.map((st, si) => si !== i ? <option key={st.id} value={st.id}>→ Paso {si + 1}</option> : null)}
                          </select>
                          <label style={{ fontSize: 11, display: 'flex', gap: 3, alignItems: 'center', cursor: 'pointer', color: o.pasar_asesor ? '#e0b34c' : undefined }}>
                            <input type="checkbox" checked={!!o.pasar_asesor} onChange={e => optSet(i, oi, { pasar_asesor: e.target.checked })} data-ayuda="Marca para que el lead pase al asesor del proyecto cuando el cliente elija esta opción." /> asesor
                          </label>
                          <button className="btn-ghost" onClick={() => optDel(i, oi)} title="Quitar opción">✕</button>
                        </div>
                      ))}
                      <button className="btn-ghost" onClick={() => optAdd(i)}>+ Opción</button>
                      {' '}
                      <button className="btn-ghost" onClick={() => optAddSiNo(i)} title="Agrega las dos opciones con sus palabras ya puestas (las puedes editar)">+ Sí / No</button>
                      {(s.opciones || []).length === 1 && (
                        <p className="warn small" style={{ margin: '5px 0 0', textTransform: 'none' }}>
                          ⚠️ Con una sola opción el cliente no tiene cómo decir que <b>no</b>: si contesta "no", el bot no lo entiende y repregunta. Usa <b>+ Sí / No</b>.
                        </p>
                      )}
                      <p className="muted small u-m-400 u-tt-n">
                        Las palabras clave son <b>opcionales</b>: el bot ya entiende los sí y no de siempre (con tilde o sin, y 👍). Acá pones las de <b>esta</b> pregunta.
                      </p>
                      <div className="u-mt-8 u-fs-11 u-d-f u-g-6 u-ai-c u-fwr">
                        ⏭️ Si no responde en
                        <input type="number" min="0" data-ayuda="Tiempo que esta pregunta espera respuesta antes de aplicar lo elegido al lado. Vacío = usa el tiempo por defecto del flujo; 0 = espera indefinida." value={s.reask_min} placeholder={String(projFlow.reask_min || 0)} onChange={e => flowSet(i, { reask_min: e.target.value })} style={{ width: 50 }} />
                        <select className="u-fs-11" value={s.reask_unit || ''} onChange={e => flowSet(i, { reask_unit: e.target.value })} data-ayuda="Unidad del tiempo de espera de esta pregunta. “(unidad global)” usa la elegida arriba para todo el flujo.">
                          <option value="">(unidad global)</option>
                          <option value="seg">segundos</option>
                          <option value="min">minutos</option>
                        </select>
                        →
                        <select className="u-fs-11" value={s.sin_respuesta || 'detener'} onChange={e => flowSet(i, { sin_respuesta: e.target.value })} data-ayuda={'Qué hace el bot si pasa el tiempo sin respuesta:\nDetener: se calla y avisa al asesor.\nPasar al asesor: le escribe al cliente y pasa el lead.\nEnviar un mensaje: manda el texto de al lado y sigue.\nSiguiente paso: avanza sin decir nada.'}>
                          <option value="detener">🛑 DETENER — interviene el humano (avisa al asesor)</option>
                          <option value="asesor">pasar al asesor (con mensaje al cliente)</option>
                          <option value="mensaje">enviar un mensaje y seguir</option>
                          <option value="siguiente">pasar al siguiente paso</option>
                        </select>
                        {s.sin_respuesta === 'mensaje' && <input value={s.sin_respuesta_texto} data-ayuda="Texto que el bot manda cuando el cliente no responde a tiempo, antes de pasar al siguiente paso." placeholder="mensaje antes de seguir" onChange={e => flowSet(i, { sin_respuesta_texto: e.target.value })} style={{ flex: '1 1 180px', textTransform: 'none' }} />}
                        <span className="muted u-fs-9">vacío/0 = espera indefinida (nunca avanza)</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <div className="u-d-f u-g-8 u-mt-6 u-ai-c u-fwr">
                <button className="btn-ghost" onClick={flowAdd}>+ Agregar paso</button>
                <button className="btn" onClick={guardarFlujo}>💾 GUARDAR FLUJO</button>
                {projQMsg && <span className="u-fs-12">{projQMsg}</span>}
              </div>
            </div>
          )}
          {brainSel.startsWith('p:') && <p className="muted u-fs-11 u-m-008">Abajo (opcional) la <b>info del proyecto</b> que el bot manda en el bombardeo por defecto (cuando el proyecto no tiene flujo armado).</p>}
          {brainSel !== 'secretaria' && (<>
          <textarea value={brainTxt} onChange={e => setBrainTxt(e.target.value)}
            data-ayuda={brainSel.startsWith('p:') ? 'Info del proyecto que el bot manda por defecto cuando el proyecto no tiene flujo armado. Pega el texto o súbelo con 📄 SUBIR .MD y pulsa 💾 GUARDAR.' : 'Notas internas para las preguntas libres de gerencia con IA (ej. margen mínimo por lote). Vacío = el bot usa su cerebro por defecto. Guarda con 💾 GUARDAR NOTAS.'}
            placeholder="Vacío = el bot usa su cerebro por defecto. Pega aquí el MD o súbelo con el botón."
            style={{ width: '100%', minHeight: brainSel === 'gerencia' ? '20vh' : '48vh', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5, lineHeight: 1.5, textTransform: 'none' }} />
          <p className="muted u-fs-11 u-mt-6">
            {brainTxt.length.toLocaleString()} caracteres
            {!brainSel.startsWith('p:') && brains.find(b => b.key === brainSel)?.updated_at ? ' · Última actualización: ' + new Date(brains.find(b => b.key === brainSel).updated_at).toLocaleString('es-PE') : ''}
          </p>
          </>)}
            </div>
          </div>
        </div>
      )}

      {verNums && (
        <div className="glass" style={{ padding: 14, marginBottom: 14 }}>
          <b>DIRECTORIO DE NÚMEROS</b>
          <p className="muted" style={{ fontSize: 12, margin: '4px 0 10px' }}>Todo número que NO esté aquí se trata como BOT (flujo de leads). Si un CLIENTE registrado escribe a este número, el bot le pasa el número de cobranzas (una vez por día): la cobranza la atiende el agente de Cobranza IA.</p>
          <div className="u-d-f u-g-8 u-fwr u-mb-12">
            <input placeholder="Número (ej. 519XXXXXXXX)" data-ayuda="Número a clasificar, con 51 delante (mínimo 9 dígitos). Si ya está en el directorio, se actualiza su tipo y nota." value={nvo.phone} onChange={e => setNvo({ ...nvo, phone: e.target.value })} style={{ width: 180 }} />
            <select value={nvo.tipo} onChange={e => setNvo({ ...nvo, tipo: e.target.value })} data-ayuda={'Cómo trata el bot a este número:\nAdministrativo: no le responde, pero recibe avisos internos.\nBot: flujo de leads.\nCliente: le pasa el número de cobranzas.\nSecretaria/Gerencia: seguimiento de actividades.\nSilencio total: nunca le escribe.'}>
              {TIPOS.map(t => <option key={t.v} value={t.v}>{t.t}</option>)}
            </select>
            <input placeholder="Nota (opcional)" data-ayuda="Nota para reconocer el número (ej. contador, Cami). Se guarda en mayúsculas." value={nvo.note} onChange={e => setNvo({ ...nvo, note: e.target.value })} style={{ width: 200 }} />
            <button className="btn" onClick={() => guardarNum(nvo.phone, nvo.tipo, nvo.note)}>AGREGAR</button>
          </div>
          {nums.length === 0 && <p className="muted">Sin números registrados.</p>}
          {nums.map(n => {
            const t = TIPOS.find(x => x.v === n.tipo)
            const editando = edNum?.phone === n.phone
            return (
              <div key={n.phone} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,.06)', flexWrap: 'wrap' }}>
                <b style={{ width: 140 }}>+{n.phone}</b>
                {editando ? (<>
                  <select value={edNum.tipo} onChange={e => setEdNum({ ...edNum, tipo: e.target.value })} data-ayuda="Cambia cómo trata el bot a este número (administrativo, cliente, secretaria, gerencia o silencio). Para volverlo lead normal usa QUITAR. Se aplica con GUARDAR.">
                    {TIPOS.filter(x => x.v !== 'bot').map(x => <option key={x.v} value={x.v}>{x.t}</option>)}
                  </select>
                  <input value={edNum.note} data-ayuda="Nota para reconocer el número. Se guarda en mayúsculas al pulsar GUARDAR." placeholder="Nota" onChange={e => setEdNum({ ...edNum, note: e.target.value })} style={{ flex: 1, minWidth: 120 }} />
                  <button className="btn" onClick={async () => { await guardarNum(edNum.phone, edNum.tipo, edNum.note); setEdNum(null) }}>GUARDAR</button>
                  <button className="btn-ghost" onClick={() => setEdNum(null)}>&#10005;</button>
                </>) : (<>
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, border: `1px solid ${t?.c || '#888'}`, color: t?.c || '#888' }}>{t?.s || n.tipo.toUpperCase()}</span>
                  <span className="muted u-f1 u-fs-12">{n.note}</span>
                  <button className="btn-ghost" onClick={() => setEdNum({ phone: n.phone, tipo: n.tipo, note: n.note || '' })}>EDITAR</button>
                  <button className="btn-ghost" onClick={() => borrarNum(n.phone)}>QUITAR</button>
                </>)}
              </div>
            )
          })}
        </div>
      )}

      <div className="dos-paneles chat-cols" style={{ display: 'grid', gridTemplateColumns: vista === 'cuadros' ? 'minmax(340px, 500px) 1fr' : 'minmax(240px, 340px) 1fr', gap: 14, alignItems: 'start' }}>
        <div className="glass chat-lista" style={{ padding: 10, maxHeight: '70vh', overflowY: 'auto' }}>
          {sesiones.length > 1 && (
            <div className="u-d-f u-g-4 u-fwr u-mb-6 chat-fila">
              <button className="btn-ghost" onClick={() => setFiltroSes('')}
                style={{ fontSize: 10, padding: '3px 8px', borderColor: !filtroSes ? 'rgba(140,155,122,.9)' : 'rgba(255,255,255,.15)' }}>📱 TODOS LOS NÚMEROS</button>
              {sesiones.map(s => {
                const n = convs.filter(c => c.session_id === s.id).length
                return (
                  <button key={s.id} className="btn-ghost" onClick={() => setFiltroSes(filtroSes === s.id ? '' : s.id)}
                    style={{ fontSize: 10, padding: '3px 8px', borderColor: filtroSes === s.id ? colorSesion(s.id) : 'rgba(255,255,255,.15)', color: sesionViva(s) ? colorSesion(s.id) : '#e07b7b' }}
                    title={sesionViva(s) ? 'Número oficial, en línea por la Cloud API' : 'Número apagado desde el 27 oct 2026 (todo sale por el 960): sus chats quedan de historial'}>
                    {sesionViva(s) ? '☁️' : '⏸'} {s.label} <b>{n}</b></button>
                )
              })}
            </div>
          )}
          {proysBandeja.length > 0 && (
            <div className="u-d-f u-g-4 u-fwr u-mb-6 chat-fila">
              <button className="btn-ghost" onClick={() => setFiltroProy('')}
                style={{ fontSize: 10, padding: '3px 8px', borderColor: !filtroProy ? 'rgba(140,155,122,.9)' : 'rgba(255,255,255,.15)' }}>TODOS LOS PROYECTOS</button>
              {proysBandeja.map(([pid, e]) => (
                <button key={pid} className="btn-ghost" onClick={() => setFiltroProy(filtroProy === pid ? '' : pid)}
                  style={{ fontSize: 10, padding: '3px 8px', borderColor: filtroProy === pid ? (e.p.color || '#8c9b7a') : 'rgba(255,255,255,.15)', color: e.p.color || undefined }}>
                  ● {(e.p.name || '').split(' ').slice(-1)[0]} <b>{e.n}</b></button>
              ))}
            </div>
          )}
          <div className="u-d-f u-g-4 u-fwr u-mb-8 chat-fila">
            {[['todos', 'TODOS'], ['mios', '⭐ MÍOS'], ['clientes', '💵 CLIENTES'], ...(cobChats.length ? [['cobranza', '📨 COBRANZA (' + cobChats.length + ')']] : []), ['leads', '🆕 LEADS'], ['ventana', '🕒 VENTANA ABIERTA'], ['calificados', 'CALIFICADOS'], ['flujo', 'EN FLUJO'], ['humanos', '👤 EN HUMANO'], ['silenciados', 'SILENCIADOS']].map(([v, t]) => (
              <button key={v} className="btn-ghost" onClick={() => setFiltro(v)}
                style={{ fontSize: 10, padding: '3px 8px', borderColor: filtro === v ? 'rgba(140,155,122,.9)' : 'rgba(255,255,255,.15)', color: filtro === v ? '#c9d4bc' : undefined }}>{t}</button>
            ))}
            <select value={filtroTag} onChange={e => setFiltroTag(e.target.value)} data-ayuda="Muestra solo los chats que tienen la etiqueta elegida (etiquetas propias del CRM). 🏷️ TODAS quita el filtro."
              style={{ fontSize: 10, padding: '2px 6px', color: filtroTag ? colorTag(filtroTag) : undefined }}>
              <option value="">🏷️ TODAS</option>
              {tags.map(t => <option key={t.n} value={t.n}>{t.n}</option>)}
            </select>
            {jefeBandeja && <button className="btn-ghost" title="Crear, colorear o eliminar etiquetas" onClick={() => setVerEtiq(v => !v)}
              style={{ fontSize: 10, padding: '3px 8px', borderColor: verEtiq ? 'rgba(140,155,122,.9)' : 'rgba(255,255,255,.15)' }}>🏷️ EDITAR</button>}
            <button className="btn-ghost" title="Conteo de chats por etiqueta, proyecto y asesor (clic en un número = filtrar)"
              onClick={() => { const v = !verConteo; setVerConteo(v); verConteoRef.current = v; if (v) cargarConteo() }}
              style={{ fontSize: 10, padding: '3px 8px', borderColor: verConteo ? 'rgba(140,155,122,.9)' : 'rgba(255,255,255,.15)' }}>📊 CONTEO</button>
            <button className="btn-ghost" title="Cambiar vista" onClick={() => setVista(vista === 'lista' ? 'cuadros' : 'lista')}
              style={{ fontSize: 10, padding: '3px 8px', marginLeft: 'auto' }}>{vista === 'lista' ? '⊞ CUADROS' : '☰ LISTA'}</button>
          </div>
          {verEtiq && jefeBandeja && (
            <div style={{ border: '1px solid rgba(255,255,255,.12)', borderRadius: 10, padding: 8, marginBottom: 8 }}>
              <p className="muted u-fs-9 u-m-004 u-fw-7">🏷️ ETIQUETAS DEL PANEL (propias del CRM: no se sincronizan con WhatsApp)</p>
              {tags.length === 0 && <p className="muted u-fs-11 u-m-004">Sin etiquetas todavía (¿se corrió sql/158?).</p>}
              {tags.map(t => (
                <div key={t.n} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 3 }}>
                  <input type="color" value={t.c} data-ayuda="Elige el color de esta etiqueta. Se guarda al instante y cambia en todos los chats que la tienen." onChange={e => colorearTag(t.n, e.target.value)} style={{ width: 26, height: 20, padding: 0, border: 'none', background: 'transparent' }} />
                  <span style={{ fontSize: 11, padding: '1px 8px', borderRadius: 20, border: `1px solid ${t.c}`, color: t.c, flex: 1 }}>🏷️ {t.n}</span>
                  <button className="btn-ghost" style={{ fontSize: 10, padding: '0 6px' }} title="Eliminar de todos los chats" onClick={() => borrarTag(t.n)}>✕</button>
                </div>
              ))}
              <button className="btn-ghost u-fs-10 u-mt-4" onClick={crearTag}>➕ Nueva etiqueta</button>
            </div>
          )}
          {verConteo && conteoRaw && (
            <div style={{ border: '1px solid rgba(255,255,255,.12)', borderRadius: 10, padding: 8, marginBottom: 8 }}>
              <p className="muted u-fs-9 u-m-004 u-fw-7">🏷️ POR ETIQUETA · {conteoRaw.length} chats</p>
              <div className="u-d-f u-g-4 u-fwr u-mb-8">
                {agrupar(conteoRaw, 'etiquetas').map(([k, n]) => (
                  <button key={k || '(sin)'} className="btn-ghost" onClick={() => setFiltroTag(filtroTag === k ? '' : k)}
                    style={{ fontSize: 10, padding: '2px 8px', color: k ? colorTag(k) : undefined, borderColor: filtroTag === k && k ? colorTag(k) : 'rgba(255,255,255,.15)' }}>
                    {k || 'SIN ETIQUETA'} <b>{n}</b></button>
                ))}
              </div>
              <p className="muted u-fs-9 u-m-004 u-fw-7">📁 POR PROYECTO</p>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: jefeBandeja ? 8 : 0 }}>
                {agrupar(conteoRaw, 'project_id').map(([k, n]) => {
                  const p = proysAll.find(x => x.id === k)
                  return (
                    <button key={k || '(sin)'} className="btn-ghost" onClick={() => setFiltroProy(filtroProy === k ? '' : k)}
                      style={{ fontSize: 10, padding: '2px 8px', color: p?.color || undefined, borderColor: filtroProy === k && k ? (p?.color || '#8c9b7a') : 'rgba(255,255,255,.15)' }}>
                      {p ? (p.name || '').split(' ').slice(-1)[0].toUpperCase() : 'SIN PROYECTO'} <b>{n}</b></button>
                  )
                })}
              </div>
              {jefeBandeja && (<>
                <p className="muted u-fs-9 u-m-004 u-fw-7">⭐ POR ASESOR ASIGNADO</p>
                <div className="u-d-f u-g-4 u-fwr">
                  {agrupar(conteoRaw, 'assigned_to').map(([k, n]) => (
                    <button key={k || '(sin)'} className="btn-ghost" onClick={() => setFiltroAsig(filtroAsig === k ? '' : k)}
                      style={{ fontSize: 10, padding: '2px 8px', color: k ? '#7ec8e3' : undefined, borderColor: filtroAsig === k && k ? '#7ec8e3' : 'rgba(255,255,255,.15)' }}>
                      {k ? '⭐ ' + nombreUsuario(k) : 'SIN ASIGNAR'} <b>{n}</b></button>
                  ))}
                </div>
              </>)}
            </div>
          )}
          {filtroAsig && <p className="muted u-fs-10 u-m-006">Filtrando chats de ⭐ {nombreUsuario(filtroAsig)} — <button className="link-btn" onClick={() => setFiltroAsig('')}>quitar</button></p>}
          <input className="u-w-100 u-mb-8 chat-busca" placeholder="Buscar teléfono o nombre…" data-ayuda="Filtra los chats cargados por teléfono o por nombre del lead o cliente. Pulsa Enter para buscar también en TODOS los chats, no solo los 300 más recientes." value={busca} onChange={e => { setBusca(e.target.value); setGlobales([]) }}
            onKeyDown={e => { if (e.key === 'Enter') buscarGlobal() }} />
          {lista.length === 0 && globales.length === 0 && <p className="muted u-p-8">{busca ? 'Nada en los chats cargados.' : 'Aún no hay conversaciones. Cuando alguien le escriba al bot, aparecerá aquí.'}</p>}
          <div style={vista === 'cuadros' ? { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 6 } : {}}>
          {lista.map(chatItem)}
          </div>
          {busca.trim().length >= 2 && (
            globales.length > 0
              ? <div><p className="muted" style={{ fontSize: 9, fontWeight: 700, margin: '8px 0 3px' }}>🌐 OTROS CHATS ({globales.length})</p>{globales.map(chatItem)}</div>
              : <button className="btn-ghost u-fs-10 u-w-100 u-mt-6" onClick={buscarGlobal} disabled={buscandoG}>{buscandoG ? 'Buscando en todos…' : '🔎 Buscar en TODOS los chats (no solo los recientes)'}</button>
          )}
        </div>

        <div className={'glass chat-cel' + (sel ? ' abierto' : '')} style={{ padding: 14, maxHeight: '70vh', display: 'flex', flexDirection: 'column', borderTop: colorSesion(sel?.session_id) ? `3px solid ${colorSesion(sel.session_id)}` : undefined, boxShadow: rgbaDe(colorSesion(sel?.session_id), .12) ? `inset 0 0 80px ${rgbaDe(colorSesion(sel.session_id), .08)}` : undefined }}>
          {!sel && <p className="muted" style={{ padding: 20 }}>Elige una conversación de la lista para ver los mensajes.</p>}
          {sel && (
            <>
              {(() => {
                const tnSel = tipoDe(sel.phone)
                const esCliente = tnSel?.tipo === 'cliente' || esClienteDe(sel)
                const ven = ventanaDe(sel)
                const esRegistrado = !!tnSel && tnSel.tipo !== 'bot'   // cliente/secretaria/gerencia/admin/silencio
                const mostrarLead = !!sel.lead_id && !esRegistrado
                const avColor = esCliente ? '#b8a1d9' : tnSel?.tipo === 'secretaria' || tnSel?.tipo === 'gerencia' ? '#7ec8e3' : '#9ccb86'
                const inicial = (nombreDe(sel).trim()[0] || '?').toUpperCase()
                const quien = sel.modo === 'humano' ? (sel.cob ? '👩 Secretaria' : '👤 Persona') : sel.cob ? '🤖 Cobranza' : sel.flow_state === 'ia' ? '🤖 Ventas' : '🤖 Bot'
                return (<>
                  {/* celular: una línea con lo justo; lo demás se abre con "Datos" (styles/chat-celular.css) */}
                  <div className="chat-cab">
                    <button type="button" className="chat-volver" aria-label="Volver a la lista de chats" onClick={volver}>←</button>
                    <div className="wa-avatar" style={{ background: avColor }}>{inicial}</div>
                    <div className="chat-cab-txt">
                      <b>{nombreDe(sel)}</b>
                      <small>{ven.abierta ? '🕒 ' + durCorta(ven.resta) : '🔒 24 h cerrada'} · {quien}</small>
                    </div>
                    <button type="button" className="chat-datos" aria-expanded={verDatos} onClick={() => setVerDatos(v => !v)}>Datos {verDatos ? '▴' : '▾'}</button>
                  </div>
                  <div className={'wa-head chat-info' + (verDatos ? ' ver' : '')}>
                    <div style={{ display: 'flex', gap: 10, minWidth: 0 }}>
                      <div className="wa-avatar" style={{ background: avColor }}>{inicial}</div>
                      <div style={{ minWidth: 0 }}>
                        <div className="u-d-f u-ai-c u-g-6 u-fwr">
                          <b className="u-fs-15 chat-nombre">{nombreDe(sel)}</b>
                          {(!jefeBandeja || sel.cob) && sel.projects && <span className="wa-badge" style={{ color: sel.projects.color || '#6fd0c9', borderColor: sel.projects.color || '#6fd0c9' }} title={sel.cob ? 'Proyecto de su lote (viene de la ficha; no se cambia aquí)' : undefined}>📁 {sel.projects.name}</span>}
                          {jefeBandeja && !sel.cob && (
                            <select className="wa-sel" value={sel.project_id || ''} data-ayuda="Proyecto al que pertenece este chat: define su color y en qué filtro de proyecto aparece. Se guarda al instante."
                              style={{ fontSize: 11, color: sel.projects?.color || undefined }}
                              onChange={async e => {
                                const v = e.target.value || null
                                await supabase.from('whatsapp_conversations').update({ project_id: v }).eq('id', sel.id)
                                const p = proysAll.find(x => x.id === v)
                                cargarConvs(); setSel(x => ({ ...x, project_id: v, projects: p ? { name: p.name, color: p.color } : null }))
                              }}>
                              <option value="">📁 SIN PROYECTO</option>
                              {proysAll.map(p => <option key={p.id} value={p.id}>📁 {p.name}</option>)}
                            </select>
                          )}
                          {/* etiquetas PROPIAS del CRM: varias por chat, clic en ✕ para quitar; el selector agrega */}
                          {!sel.cob && (sel.etiquetas || []).map(t => (
                            <span key={t} className="wa-badge" style={{ color: colorTag(t), borderColor: colorTag(t), display: 'inline-flex', gap: 4, alignItems: 'center' }}>🏷️ {t}
                              {puedeEscribir && <button className="btn-ghost" style={{ padding: '0 3px', fontSize: 10, lineHeight: 1 }} title="Quitar esta etiqueta" onClick={() => toggleEtiqueta(sel, t)}>✕</button>}
                            </span>
                          ))}
                          {puedeEscribir && !sel.cob && (
                            <select className="wa-sel u-fs-11" value="" data-ayuda="Elige una etiqueta para agregarla a este chat (puede tener varias). Es propia del CRM: no se ve en WhatsApp. “Crear etiqueta…” agrega una nueva al catálogo."
                              onChange={async e => {
                                let v = e.target.value
                                if (!v) return
                                if (v === '__nueva') { v = await crearTag(); if (!v) return }
                                if (!(sel.etiquetas || []).includes(v)) await toggleEtiqueta(sel, v)
                              }}>
                              <option value="">🏷️ + ETIQUETA</option>
                              {tags.filter(t => !(sel.etiquetas || []).includes(t.n)).map(t => <option key={t.n} value={t.n}>🏷️ {t.n}</option>)}
                              {jefeBandeja && <option value="__nueva">➕ CREAR ETIQUETA…</option>}
                            </select>
                          )}
                          {sel.lead_id && ['admin', 'superuser', 'operador', 'secretary'].includes(role) && (
                            <button className="btn-ghost" title="Editar nombre" style={{ padding: '0 6px', fontSize: 12, lineHeight: 1.4 }} onClick={async () => {
                              const nuevo = await pedir('Nombre del lead:', { valor: nombreDe(sel), ayudaMouse: 'Nombre correcto de este contacto, como quieres que aparezca en la bandeja. Se guarda en mayúsculas en su ficha de lead.' })
                              if (!nuevo || !nuevo.trim()) return
                              await supabase.from('leads').update({ full_name: nuevo.trim().toUpperCase() }).eq('id', sel.lead_id)
                              cargarConvs(); setSel(x => ({ ...x, leads: { ...(x.leads || {}), full_name: nuevo.trim().toUpperCase() } }))
                            }}>✎</button>
                          )}
                          {esCliente && <span className="wa-badge" style={{ color: '#b8a1d9', borderColor: '#b8a1d9' }}>💵 CLIENTE · COBRANZA</span>}
                          {sel.cob && <Link className="wa-badge" to="/cobranza-ia?tab=chats" style={{ color: '#e0b34c', borderColor: '#e0b34c', textDecoration: 'none' }} title="Abrir en Cobranza IA (validar vouchers, promesas, seguimiento)">↗ COBRANZA IA</Link>}
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 3 }}>
                          <span className="muted u-fs-12">+{sel.phone}</span>
                          {/* VENTANA DE 24 H de Meta: abierta = texto libre; cerrada = solo plantilla */}
                          {ven.abierta
                            ? <span className="wa-badge" style={{ color: '#6fdd9b', borderColor: '#6fdd9b' }} title={'La persona escribió el ' + fh(sel.ultimo_entrante_at) + '. Hasta 24 h después se le puede escribir texto libre y mandar archivos.'}>🕒 VENTANA ABIERTA · quedan {durCorta(ven.resta)}</span>
                            : <span className="wa-badge" style={{ color: '#e8975a', borderColor: '#e8975a' }} title={ven.desde ? 'Su último mensaje fue el ' + fh(sel.ultimo_entrante_at) + '. Pasadas 24 h, Meta solo deja escribirle con una plantilla aprobada.' : 'Esta persona todavía no escribió al número oficial: Meta solo deja iniciar con una plantilla aprobada.'}>🔒 VENTANA CERRADA · solo plantilla{ven.desde ? ' · escribió hace ' + durCorta(-ven.resta + VENTANA_MS) : ''}</span>}
                          {mostrarLead && ['admin', 'superuser', 'operador', 'secretary'].includes(role) && (
                            <span className="muted u-fs-11 u-d-if u-ai-c u-g-4">LEAD:
                              <select className="wa-sel" value={sel.leads?.status || 'nuevo'} data-ayuda="Etapa del lead en el embudo (nuevo, contactado, interesado, visita agendada, negociación, ganado o perdido). Se guarda al instante en su ficha de lead." style={{ fontSize: 11, padding: '3px 6px' }} onChange={async e => {
                                const st = e.target.value
                                await supabase.from('leads').update({ status: st }).eq('id', sel.lead_id)
                                cargarConvs(); setSel(x => ({ ...x, leads: { ...(x.leads || {}), status: st } }))
                              }}>
                                {['nuevo', 'contactado', 'interesado', 'visita_agendada', 'negociacion', 'ganado', 'perdido'].map(o => <option key={o} value={o}>{o.toUpperCase()}</option>)}
                              </select>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="u-d-f u-g-8 u-ai-c u-fwr">
                      {sel.cob ? (
                        sel.modo === 'humano'
                          ? <button className="wa-btn" style={{ borderColor: '#e8975a', color: '#e8975a' }} disabled={!puedeEscribir}
                              title={'La atiende la secretaria' + (sel.motivo_humano ? ' — ' + sel.motivo_humano : '') + '. Clic para devolver el chat al agente de cobranza.'}
                              onClick={async () => { if (await confirmar('¿DEVOLVER ESTE CHAT AL AGENTE DE COBRANZA?\n\nEl agente volverá a contestarle (si está prendido para este cliente y su proyecto).')) cobModo(sel, 'agente') }}>👩 SECRETARIA · 🤖 devolver al agente</button>
                          : <button className="wa-btn" style={{ borderColor: '#e0b34c', color: '#e0b34c' }} disabled={!puedeEscribir}
                              title="El agente de cobranza atiende este chat. Clic para tomarlo tú: el agente se calla aquí."
                              onClick={() => cobModo(sel, 'humano')}>🤖 AGENTE DE COBRANZA ATIENDE · tomar yo</button>
                      ) : sel.modo === 'humano' ? (
                        <button className="wa-btn" style={{ borderColor: '#e8975a', color: '#e8975a' }}
                          title={'Lo atiende una persona' + (sel.humano_desde ? ' desde ' + fh(sel.humano_desde) : '') + '. Clic para que el bot retome este chat.'}
                          onClick={async () => {
                            if (!await confirmar('¿DEVOLVER ESTE CHAT AL BOT?\n\nEl bot volverá a responder automáticamente aquí.')) return
                            await supabase.from('whatsapp_conversations').update({ modo: 'bot', humano_por: null, humano_desde: null }).eq('id', sel.id)
                            cargarConvs(); setSel(x => ({ ...x, modo: 'bot' }))
                          }}>👤 EN HUMANO · 🤖 devolver al bot</button>
                      ) : sel.flow_state === 'ia' ? (
                        <span className="wa-badge" title={iaExperimento
                          ? 'Lo atiende el agente de ventas IA (experimento). Si alguien escribe aquí, el agente se calla y el lead queda marcado como tocado.'
                          : 'Lo atiende el agente de ventas IA. Si escribes aquí, el agente se calla en este chat y el cliente queda contigo.'} style={{ color: '#8ab4f8', borderColor: '#8ab4f8' }}>🤖 AGENTE DE VENTAS ATIENDE</span>
                      ) : (
                        <span className="wa-badge" title="El bot atiende este chat. Se calla solo cuando alguien responde desde el panel." style={{ color: '#9ccb86', borderColor: '#9ccb86' }}>🤖 BOT ATIENDE</span>
                      )}
                      {jefeBandeja && !sel.cob && (
                        <select className="wa-sel" value={sel.assigned_to || ''} data-ayuda="Asigna este chat a un usuario: le aparece en su filtro ⭐ MÍOS. SIN ASIGNAR lo libera. Se guarda al instante."
                          onChange={async e => {
                            const v = e.target.value || null
                            await supabase.from('whatsapp_conversations').update({ assigned_to: v }).eq('id', sel.id)
                            cargarConvs(); setSel(x => ({ ...x, assigned_to: v }))
                          }}>
                          <option value="">⭐ SIN ASIGNAR</option>
                          {usuarios.map(u => <option key={u.id} value={u.id}>⭐ {u.full_name}{u.role === 'asesor' ? ' (VENDEDOR)' : ''}</option>)}
                        </select>
                      )}
                      {/* clasificar el número escribe en el DIRECTORIO (y decide a quién le contesta
                          el bot, o quién le da órdenes como gerencia): es configuración, no del operador */}
                      {esAdminW && !sel.cob && (
                        <select className="wa-sel" value={tnSel?.tipo || 'bot'}
                          data-ayuda="Clasifica este número en el DIRECTORIO y define cómo lo trata el bot: lead (flujo), cliente (le pasa cobranzas), administrativo (no responde), secretaria/gerencia (seguimiento) o silencio total."
                          onChange={e => { const v = e.target.value; if (v === 'bot') { const n = tipoDe(sel.phone); if (n) borrarNum(n.phone) } else guardarNum(sel.phone, v, 'CLASIFICADO DESDE EL CHAT') }}>
                          <option value="bot">🟢 NUEVO LEAD (BOT)</option>
                          <option value="cliente">💵 CLIENTE (COBRANZA)</option>
                          <option value="desactivado">🚫 ADMINISTRATIVO (SIN RESPUESTA)</option>
                          <option value="secretaria">🗓️ SECRETARIA (SEGUIMIENTO)</option>
                          <option value="gerencia">👑 GERENCIA (SEGUIMIENTO)</option>
                          <option value="silencio">🔇 SILENCIO TOTAL</option>
                        </select>
                      )}
                      <a className="wa-btn" href={`https://wa.me/${sel.phone}`} target="_blank" rel="noreferrer">💬 WhatsApp</a>
                    </div>
                  </div>
                </>)
              })()}
              <div ref={cajaRef} className="chat-msgs" style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 6 }}>
                {msgs.length === 0 && optimistas.length === 0 && <p className="muted">{msgsDe === sel.id ? 'Sin mensajes guardados todavía.' : 'Cargando mensajes…'}</p>}
                {[...msgs, ...optimistas].map((m, i) => (
                  <div key={i} className="wa-burbuja" style={{ alignSelf: m.dir === 'out' ? 'flex-end' : 'flex-start',  maxWidth: '78%', background: m.dir === 'out' ? (rgbaDe(colorSesion(sel.session_id), .3) || 'rgba(59,74,50,.9)') : (rgbaDe(colorSesion(sel.session_id), .08) || 'rgba(255,255,255,.07)'), border: '1px solid ' + (m.dir === 'out' ? (rgbaDe(colorSesion(sel.session_id), .45) || 'rgba(255,255,255,.08)') : 'rgba(255,255,255,.08)'), borderRadius: m.dir === 'out' ? '12px 12px 2px 12px' : '12px 12px 12px 2px', padding: '8px 12px', position: 'relative' }}>
                    {m.media_url && (
                      m.media_type === 'image' || m.media_type === 'sticker'
                        ? <a href={m.media_url} target="_blank" rel="noreferrer"><img src={m.media_url} alt="" loading="lazy" onLoad={alCargarFoto} style={{ maxWidth: 260, maxHeight: 260, borderRadius: 8, display: 'block', marginBottom: m.body ? 6 : 0 }} /></a>
                        : m.media_type === 'video'
                          ? <video src={m.media_url} controls preload="none" style={{ maxWidth: 280, borderRadius: 8, display: 'block', marginBottom: m.body ? 6 : 0 }} />
                          : m.media_type === 'audio'
                            ? <>
                                <audio src={m.media_url} controls preload="none" style={{ maxWidth: 260, display: 'block', marginBottom: m.body || m.transcripcion != null ? 6 : 0 }} />
                                {m.transcripcion != null && <div title="Transcrita automáticamente: puede tener errores" style={{ fontSize: 12, fontStyle: 'italic', opacity: .85, textTransform: 'none', marginBottom: m.body ? 6 : 0 }}>🎙️ {m.transcripcion ? '“' + m.transcripcion + '”' : '(no se entienden palabras)'}</div>}
                              </>
                            : <a href={m.media_url} target="_blank" rel="noreferrer" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: '#7ec8e3', marginBottom: m.body ? 6 : 0, textTransform: 'none' }}>📄 {m.media_name || 'DOCUMENTO'}</a>
                    )}
                    {m.body && <div className="chat-texto" style={{ whiteSpace: 'pre-wrap', textTransform: 'none', fontSize: 13, lineHeight: 1.45 }}>{m.body}</div>}
                    {m.fallo && m.err && <div style={{ fontSize: 11, color: '#e07b7b', textTransform: 'none', marginTop: 4 }}>⚠️ {m.err}</div>}
                    <div className="muted u-fs-10 u-mt-4 u-ta-r u-d-f u-g-6 u-jc-fe u-ai-c">
                      {puedeEscribir && !m.info && (m.body || m.media_url) && (
                        <button className="btn-ghost" title="Reenviar a otro chat" style={{ fontSize: 10, padding: '0 5px' }}
                          onClick={() => setReenvio({ body: m.body || '', media_url: m.media_url || null, media_type: m.media_type || null, media_name: m.media_name || null, destino: '' })}>↪</button>
                      )}
                      <span title={m.fallo && m.err ? 'Motivo: ' + m.err : undefined}>
                        {m.hist ? '🗄️ ' : m.dir === 'out' ? (m.fallo ? '⚠️ FALLÓ · ' : m.pend ? '⏳ ENVIANDO · ' : m.cob ? (m.autor === 'secretaria' ? '👩 ' + (m.sender_id ? nombreUsuario(m.sender_id) : 'PANEL') : (AUTOR_COB[m.autor] || String(m.autor || '').toUpperCase())) + ' · ' : m.cel ? '📲 CELULAR · ' : m.info ? '' : (m.tipo === 'manual_panel' ? '👤 ' + (m.sender_id ? nombreUsuario(m.sender_id) : 'PANEL') + ' · ' : '🤖 BOT · ')) : ''}
                        {m.tipo && m.dir === 'out' && !m.hist && !['manual_panel', 'vcard_panel'].includes(m.tipo) ? m.tipo.toUpperCase() + ' · ' : ''}{fh(m.at)}{m.editado ? ' · ✎ editado' : ''}
                      </span>
                      {/* palomitas: lo que Meta avisa por el webhook (statuses) para este envío */}
                      {m.dir === 'out' && !m.pend && !m.fallo && m.entrega && TICKS[m.entrega] && (
                        <span title={TICKS[m.entrega][2]} style={{ color: TICKS[m.entrega][1], fontWeight: 700, letterSpacing: -1 }}>{TICKS[m.entrega][0]}</span>
                      )}
                      {m.dir === 'out' && !m.pend && !m.fallo && !m.entrega && m.wa_msg_id && !m.cel && <span title="Enviado a Meta; todavía no avisa si llegó" style={{ opacity: .6 }}>✓</span>}
                    </div>
                  </div>
                ))}
              </div>
              {reenvio && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 8px', border: '1px solid rgba(126,200,227,.5)', borderRadius: 8, margin: '6px 0', fontSize: 12 }}>
                  <b style={{ color: '#7ec8e3' }}>↪ REENVIAR</b>
                  <span style={{ textTransform: 'none', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {reenvio.media_url ? (MEDIA_ICON[reenvio.media_type] || '📎') + ' ' : ''}{reenvio.body || reenvio.media_name || 'archivo'}
                  </span>
                  <span>a:</span>
                  <select value={reenvio.destino} data-ayuda="Elige el chat al que quieres reenviar este mensaje (entre los 150 más recientes) y pulsa ENVIAR." onChange={e => setReenvio(r => ({ ...r, destino: e.target.value }))} style={{ fontSize: 11, maxWidth: 220 }}>
                    <option value="">— elige un chat —</option>
                    {convs.filter(c => c.id !== sel.id).slice(0, 150).map(c => <option key={c.id} value={c.id}>{nombreDe(c)} · +{c.phone}{c.projects ? ' · ' + (c.projects.name || '').split(' ').slice(-1)[0] : ''}</option>)}
                  </select>
                  <button className="wa-btn wa-solid" disabled={!reenvio.destino} onClick={async () => {
                    const dest = convs.find(c => c.id === reenvio.destino)
                    if (!dest) return
                    const { error } = await supabase.from('scheduled_messages').insert({
                      recipient_phone: dest.phone, body: reenvio.body || null, tipo: 'manual_panel', status: 'pendiente',
                      scheduled_for: new Date().toISOString(), conversation_id: dest.id, session_id: dest.session_id || null,
                      sender_id: profile?.id || null, media_url: reenvio.media_url, media_type: reenvio.media_type, media_name: reenvio.media_name,
                    })
                    if (error) await avisar('No se pudo reenviar: ' + error.message)
                    else await avisar('✅ Reenviado a ' + nombreDe(dest) + ' (sale en segundos).')
                    setReenvio(null)
                  }}>ENVIAR</button>
                  <button className="btn-ghost" onClick={() => setReenvio(null)}>✕</button>
                </div>
              )}
              {sel.flow_state === 'ia' && sel.modo !== 'humano' && (
                <p style={{ fontSize: 12, margin: '6px 0', padding: '6px 10px', borderRadius: 8, border: '1px solid #8ab4f8', color: '#8ab4f8', textTransform: 'none' }}>
                  🤖 <b>Este cliente lo atiende el agente de ventas</b>
                  <span className="chat-corto">{iaExperimento ? ': no le escribas; si hace falta, avisa.' : '. Si escribes aquí, se calla y queda contigo.'}</span>
                  <span className="chat-largo">{iaExperimento
                    ? <> (experimento de gerencia). No le escribas ni lo llames: si hace falta una persona, el agente avisa.{role === 'superuser' && ' Si escribes aquí, el agente se calla y el lead queda marcado como tocado.'}</>
                    : '. Cuando el cliente está listo, el agente te pasa el aviso. Si escribes aquí, el agente se calla en este chat y el cliente queda contigo.'}</span>
                </p>
              )}
              {sel.cob && sel.modo !== 'humano' && (
                <p style={{ fontSize: 12, margin: '6px 0', padding: '6px 10px', borderRadius: 8, border: '1px solid #e0b34c', color: '#e0b34c', textTransform: 'none' }}>
                  💵 <b>Este cliente lo atiende el agente de cobranza</b><span className="chat-largo"> (si está prendido para él y su proyecto en Cobranza IA → Clientes y avisos). Si escribes aquí, el agente se calla en este chat y el cliente queda con la secretaria.</span>
                  <span className="chat-corto">. Si escribes aquí, se calla y queda con la secretaria.</span>
                </p>
              )}
              {sel.cob
                ? (puedeEscribir ? <CobReplyBox chat={sel} userId={profile?.id} ventana={ventanaDe(sel)} onSent={env => { if (env) agregarOptimista(env); cargarMsgs(selRef.current) }} /> : <p className="muted u-fs-11 u-m-600">Solo lectura.</p>)
                : puedeEscribir && !(sel.flow_state === 'ia' && sel.modo !== 'humano' && iaExperimento && role !== 'superuser')
                ? <ReplyBox conv={sel} userId={profile?.id} onSent={env => { if (env) agregarOptimista(env); cargarMsgs(selRef.current) }}
                    quicks={quicks} esAdmin={jefeBandeja} onQuicks={guardarQuicks} ventana={ventanaDe(sel)}
                    vars={{ nombre: (() => { const n = nombreDe(sel); return n === 'SIN NOMBRE' ? '' : cap(n.trim().split(' ')[0]) })(), proyecto: sel.projects?.name || '' }} />
                : !puedeEscribir && <p className="muted u-fs-11 u-m-600">Gerencia: solo lectura.</p>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
