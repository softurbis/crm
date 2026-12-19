// ============================================================
// CANAL INTERNO POR TELEGRAM — seguimiento y gerencia
// ------------------------------------------------------------
// El equipo (secretarias, gerencia, asesores) recibe y responde por un bot de
// Telegram en vez del WhatsApp del negocio: gratis, ilimitado, sin chip y sin
// riesgo de baneo. La LOGICA no cambia: este modulo es solo el transporte.
// Los mensajes a CLIENTES y LEADS siguen saliendo por WhatsApp.
//
// .env:  TELEGRAM_BOT_TOKEN=...   (lo da @BotFather)
// Tabla: telegram_links (phone -> chat_id), ver sql/48.
// ============================================================
const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN || ''
const API = m => `https://api.telegram.org/bot${TOKEN()}/${m}`
const activo = () => !!TOKEN()

// WhatsApp usa *negrita* / _cursiva_; Telegram entiende HTML sin ambiguedades.
function aHtml(texto) {
  const esc = String(texto || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return esc
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?]|$)/g, '$1<i>$2</i>')
}

// el log de la app (lo pone escuchar()); sin el, este modulo era mudo
let _log = () => {}
function setLog(fn) { if (typeof fn === 'function') _log = fn }

// `ms`: sin tope, un fetch colgado deja al bot esperando para siempre. El long
// polling pide mas margen que el resto porque el propio getUpdates espera 50 s.
async function tgApi(metodo, body, ms = 30000) {
  if (!activo()) return null
  try {
    const r = await fetch(API(metodo), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
      signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(ms) : undefined,
    })
    const j = await r.json()
    // migrate_to: el grupo se volvió supergrupo y cambió de id (Telegram dice el nuevo)
    if (!j.ok) return { error: j.description || ('error ' + r.status + ' de Telegram'), migrate_to: j.parameters?.migrate_to_chat_id || null }
    return j.result
  } catch (e) { return { error: String(e.message || e) } }
}

// 19 dic 2026 (Contenido Diario): fotos y archivos SUBIDOS de verdad (multipart). sendDocument
// por URL solo acepta PDF/ZIP/GIF, y para que llegue el JPG ORIGINAL hay que subir los bytes.
// archivo = { campo: 'photo'|'document', buffer, nombre, mime }. Mismo contrato que tgApi.
async function tgSubir(metodo, campos, archivo, ms = 90000) {
  if (!activo()) return null
  try {
    const fd = new FormData()
    for (const [k, v] of Object.entries(campos || {})) if (v !== undefined && v !== null) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
    if (archivo) fd.append(archivo.campo, new Blob([archivo.buffer], { type: archivo.mime || 'application/octet-stream' }), archivo.nombre || 'archivo')
    const r = await fetch(API(metodo), {
      method: 'POST', body: fd,
      signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(ms) : undefined,
    })
    const j = await r.json()
    if (!j.ok) return { error: j.description || ('error ' + r.status + ' de Telegram'), migrate_to: j.parameters?.migrate_to_chat_id || null }
    return j.result
  } catch (e) { return { error: String(e.message || e) } }
}

// Un envio que falla NO puede ser silencioso: se perdia el mensaje entero sin
// dejar rastro, y como nadie mira el valor de retorno, el bot quedaba mudo.
// Si lo que falla es el formato, va en texto plano antes que no llegar nada.
// teclado: opcional, p. ej. BOTON_NUMERO para vincularse o SIN_TECLADO para quitarlo
async function tgEnviar(chatId, texto, teclado) {
  const extra = teclado ? { reply_markup: teclado } : {}
  let r = await tgApi('sendMessage', {
    chat_id: chatId, text: aHtml(texto), parse_mode: 'HTML', disable_web_page_preview: true, ...extra,
  })
  if (r && r.error) {
    _log('TELEGRAM: sendMessage a ' + chatId + ' fallo — ' + r.error)
    if (/parse|entit|tag|markup/i.test(r.error)) {
      r = await tgApi('sendMessage', { chat_id: chatId, text: String(texto || ''), disable_web_page_preview: true, ...extra })
      _log(r && !r.error
        ? 'TELEGRAM: reenviado a ' + chatId + ' en texto plano (el formato era invalido)'
        : 'TELEGRAM: tampoco salio en texto plano — ' + (r && r.error))
    }
  }
  return !!(r && !r.error)
}

// ---- GRUPOS (28 nov 2026): Gerencia y Administración ----
// Telegram corta en 4096 caracteres y un reporte del equipo entero puede pasarse: se
// parte por líneas. Si el grupo se volvió supergrupo, el id cambia; se reintenta con el
// nuevo y se devuelve para que quien llama lo guarde.
// Se mide ya convertido a HTML (<b>, &amp; agrandan el texto) y con margen bajo 4096.
function partir(texto, max = 3900) {
  const partes = []; let act = '', largo = 0
  for (const ln0 of String(texto || '').split('\n')) {
    const ln = ln0.length > 3000 ? ln0.slice(0, 3000) + '…' : ln0
    const l = aHtml(ln).length + 1
    if (act && largo + l > max) { partes.push(act); act = ''; largo = 0 }
    act = act ? act + '\n' + ln : ln
    largo += l
  }
  if (act) partes.push(act)
  return partes
}
async function tgEnviarGrupo(chatId, texto) {
  let chat = chatId, error = ''
  for (const parte of partir(texto)) {
    let r = null
    for (let intento = 0; intento < 2; intento++) {
      r = await tgApi('sendMessage', { chat_id: chat, text: aHtml(parte), parse_mode: 'HTML', disable_web_page_preview: true })
      if (r && r.error && r.migrate_to) { _log('TELEGRAM: el grupo ' + chat + ' ahora es supergrupo ' + r.migrate_to); chat = r.migrate_to; continue }
      if (r && r.error && /parse|entit|tag|markup/i.test(r.error)) r = await tgApi('sendMessage', { chat_id: chat, text: parte, disable_web_page_preview: true })
      break
    }
    if (!r || r.error) { error = (r && r.error) || 'sin respuesta de Telegram'; _log('TELEGRAM: al grupo ' + chat + ' fallo — ' + error); return { ok: false, chatId: chat, error } }
  }
  return { ok: true, chatId: chat }
}
// ¿esa cuenta está en el grupo? (en un chat privado, chat_id = id de la cuenta)
async function tgEsMiembro(chatId, userId) {
  const r = await tgApi('getChatMember', { chat_id: chatId, user_id: Number(userId) })
  if (!r || r.error) return false
  return ['creator', 'administrator', 'member'].includes(r.status) || (r.status === 'restricted' && r.is_member === true)
}

// ---- VINCULARSE: el número lo confirma Telegram, no se escribe a mano ----
// El botón request_contact manda el número de la CUENTA que lo toca. Escribir
// "/soy <número>" dejaba que cualquiera tomara el número de otro (y sus códigos
// para firmar). Solo funciona en chats privados, que son los únicos que se atienden.
const BOTON_NUMERO = { keyboard: [[{ text: '📱 Compartir mi número', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }
const SIN_TECLADO = { remove_keyboard: true }

// ---- MENSAJES CON BOTONES QUE CAMBIAN DE ESTADO ----
// Un aviso que se repite (la alarma de "sin respuesta", el WhatsApp caido) no
// debe ser una lluvia de mensajes nuevos: es UN mensaje que se EDITA con el
// estado actual, y sus botones disparan acciones sin salir de Telegram.
//
// botones = [[{t:'texto', d:'dato'} | {t:'texto', url:'https://...'}, ...], ...]
// d = accion que vuelve al bot (callback) · url = abre el enlace directamente
const markup = botones => (botones && botones.length)
  ? { inline_keyboard: botones.map(fila => fila.map(b => b.url
      ? { text: b.t, url: b.url }
      : { text: b.t, callback_data: String(b.d).slice(0, 64) })) }
  : undefined

// devuelve el message_id (para poder editarlo despues) o null si fallo
async function tgEnviarBotones(chatId, texto, botones) {
  const r = await tgApi('sendMessage', {
    chat_id: chatId, text: aHtml(texto), parse_mode: 'HTML',
    disable_web_page_preview: true, reply_markup: markup(botones),
  })
  if (r && r.error) { _log('TELEGRAM: sendMessage(botones) a ' + chatId + ' fallo — ' + r.error); return null }
  return r?.message_id || null
}

// borra un mensaje del propio bot (Telegram lo permite hasta 48 h despues).
// Se usa al "re-sonar" un aviso: sale el nuevo y el viejo desaparece — en el
// chat solo vive UNA copia de cada tablero.
async function tgBorrar(chatId, messageId) {
  const r = await tgApi('deleteMessage', { chat_id: chatId, message_id: messageId })
  return !(r && r.error)
}

// edita un mensaje ya mandado (texto y/o botonera). "message is not modified"
// no es un error: significa que el estado no cambio, y eso esta bien.
async function tgEditar(chatId, messageId, texto, botones) {
  const r = await tgApi('editMessageText', {
    chat_id: chatId, message_id: messageId, text: aHtml(texto), parse_mode: 'HTML',
    disable_web_page_preview: true, reply_markup: markup(botones),
  })
  if (r && r.error) {
    if (/not modified/i.test(r.error)) return true
    _log('TELEGRAM: editMessageText ' + chatId + '/' + messageId + ' fallo — ' + r.error)
    return false
  }
  return true
}

// ---- vinculos telefono <-> chat (cache en memoria, refresco cada 60 s) ----
function crearRegistro(supabase, log = () => {}) {
  let porTel = new Map(), porChat = new Map(), cargado = 0
  async function cargar() {
    const { data, error } = await supabase.from('telegram_links').select('phone, chat_id, nombre')
    if (error) { log('TG links:', error.message); return }
    porTel = new Map(); porChat = new Map()
    for (const l of (data || [])) {
      const dig = String(l.phone).replace(/\D/g, '')
      porTel.set(dig.slice(-9), l.chat_id)
      porChat.set(String(l.chat_id), dig)
    }
    cargado = Date.now()
  }
  const fresco = async () => { if (Date.now() - cargado > 60000) await cargar() }
  return {
    cargar,
    // chat de Telegram de un telefono (null si no esta vinculado -> se usa WhatsApp)
    chatDe: async phone => {
      await fresco()
      const dig = String(phone || '').replace(/\D/g, '')
      return dig.length >= 9 ? (porTel.get(dig.slice(-9)) || null) : null
    },
    telDe: async chatId => { await fresco(); return porChat.get(String(chatId)) || null },
    vincular: async (chatId, phone, nombre) => {
      const dig = String(phone).replace(/\D/g, '')
      const { error } = await supabase.from('telegram_links')
        .upsert({ phone: dig, chat_id: chatId, nombre: nombre || null, vinculado_at: new Date().toISOString() }, { onConflict: 'phone' })
      if (error) { log('TG vincular:', error.message); return false }
      await cargar()
      return true
    },
    desvincular: async chatId => {
      await supabase.from('telegram_links').delete().eq('chat_id', chatId)
      await cargar()
    },
  }
}

// ---- recepcion: long polling (no necesita dominio ni webhook) ----
// Estado de la escucha. Existe porque el bot puede quedar SORDO sin caerse: sigue
// mandando el latido "EN LINEA" mientras getUpdates falla en bucle. Paso el
// 20 ago 2026 y nadie se entero por 23 horas. Ahora el latido lo delata.
const escucha = { arrancada: false, ultimoOk: 0, ultimoError: '', fallos: 0 }
function estadoEscucha() { return { ...escucha } }

// onMensaje(chatId, texto, { nombre, usuario })
// onBoton(chatId, dato, messageId, { nombre })  ← pulsaron un boton inline
// onGrupo({ chatId, titulo, texto, from_id, nombre, migrateTo, botAgregado, botSalio })
//   ← en un grupo solo llegan los comandos (/grupo ...) y los avisos de servicio
function escuchar(onMensaje, log = () => {}, onBoton = null, onGrupo = null) {
  if (!activo()) { log('TELEGRAM: sin TELEGRAM_BOT_TOKEN, canal interno desactivado'); return }
  if (escucha.arrancada) { log('TELEGRAM: ya habia una escucha corriendo, no arranco otra'); return }
  setLog(log)
  escucha.arrancada = true
  let offset = 0, vivo = true
  ;(async () => {
    // Un webhook registrado hace que getUpdates devuelva 409 PARA SIEMPRE. Es la
    // causa mas comun de "manda pero no recibe" y no se arregla reiniciando, asi
    // que se limpia en cada arranque. Si no hay webhook, no hace nada.
    const wh = await tgApi('getWebhookInfo')
    if (wh && wh.url) {
      log('TELEGRAM: habia un webhook puesto (' + wh.url + ') — lo quito para poder recibir')
      await tgApi('deleteWebhook', { drop_pending_updates: false })
    }
    // descartar la cola vieja para no reprocesar mensajes de cuando estaba caido
    const previos = await tgApi('getUpdates', { offset: -1, timeout: 0 })
    if (Array.isArray(previos) && previos.length) offset = previos[previos.length - 1].update_id + 1
    // el id del propio bot: para saber cuándo lo agregan a un grupo o lo sacan
    const yo = await tgApi('getMe')
    const botId = yo && !yo.error ? yo.id : null
    const botUser = yo && !yo.error ? String(yo.username || '') : ''
    // ¿el mensaje etiqueta al bot? (@UrbisAgenteBot escrito, o mención a la cuenta sin usuario)
    const meEtiqueta = m => {
      const txt = String(m.text || m.caption || '')
      for (const e of (m.entities || m.caption_entities || [])) {
        if (e.type === 'mention' && botUser && txt.substr(e.offset, e.length).toLowerCase() === '@' + botUser.toLowerCase()) return true
        if (e.type === 'text_mention' && botId && e.user?.id === botId) return true
      }
      return false
    }
    const sinEtiqueta = t => botUser ? String(t || '').replace(new RegExp('@' + botUser + '\\b', 'ig'), '').replace(/\s{2,}/g, ' ').trim() : String(t || '').trim()
    log('TELEGRAM: canal interno escuchando')
    escucha.ultimoOk = Date.now()
    while (vivo) {
      const ups = await tgApi('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, 70000)
      if (!Array.isArray(ups)) {
        // antes esto se tragaba el error en silencio y el bucle giraba solo
        escucha.fallos++
        escucha.ultimoError = String(ups?.error || 'sin respuesta de Telegram')
        if (escucha.fallos === 1 || escucha.fallos % 12 === 0) log('TELEGRAM getUpdates falla (' + escucha.fallos + '):', escucha.ultimoError)
        // 409 = otro proceso esta haciendo getUpdates con el mismo token, o volvio
        // a aparecer un webhook. Reintentar mas seguido no ayuda: hay que avisar.
        if (/conflict/i.test(escucha.ultimoError)) {
          const wh2 = await tgApi('getWebhookInfo')
          if (wh2 && wh2.url) { log('TELEGRAM: reapareció un webhook, lo quito'); await tgApi('deleteWebhook', { drop_pending_updates: false }) }
        }
        await new Promise(r => setTimeout(r, Math.min(5000 * Math.min(escucha.fallos, 6), 30000)))
        continue
      }
      escucha.ultimoOk = Date.now(); escucha.fallos = 0; escucha.ultimoError = ''
      for (const u of ups) {
        offset = u.update_id + 1
        // boton pulsado: se confirma a Telegram (quita el relojito del cliente)
        // y se despacha aparte — un boton NO es un mensaje de texto
        if (u.callback_query) {
          const q = u.callback_query
          tgApi('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {})
          // los reportes de los grupos no llevan botones... salvo las piezas del grupo
          // CONTENIDO (19 dic 2026: «✅ Ya la publiqué»): esos van a onGrupo, que decide.
          if (q.message?.chat?.type && q.message.chat.type !== 'private') {
            if (onGrupo && /^c(pub|des):/.test(String(q.data || ''))) {
              const nombreB = [q.from?.first_name, q.from?.last_name].filter(Boolean).join(' ')
              log('TELEGRAM <- boton en el grupo ' + q.message.chat.id + ' de ' + (nombreB || '?') + ': ' + q.data)
              try { await onGrupo({ chatId: q.message.chat.id, titulo: q.message.chat.title || '', boton: String(q.data), messageId: q.message.message_id, from_id: q.from?.id || null, nombre: nombreB }) }
              catch (e) { log('TG onGrupo (boton):', String(e.message || e)) }
              continue
            }
            log('TELEGRAM <- boton en el grupo ' + q.message.chat.id + ', descartado'); continue
          }
          if (!onBoton) { log('TELEGRAM <- boton "' + (q.data || '') + '" pero no hay manejador'); continue }
          const nombre = [q.from?.first_name, q.from?.last_name].filter(Boolean).join(' ')
          log('TELEGRAM <- boton de ' + (q.message?.chat?.id || '?') + ': ' + (q.data || ''))
          try { await onBoton(q.message?.chat?.id, String(q.data || ''), q.message?.message_id, { nombre }) }
          catch (e) { log('TG onBoton:', String(e.message || e)) }
          continue
        }
        const m = u.message
        // Se registra TODO lo que llega. El bot anotaba lo que mandaba pero no lo
        // que recibia, y por eso un mensaje que entraba y se descartaba no dejaba
        // rastro en ningun lado.
        if (!m) { log('TELEGRAM <- update sin message (' + Object.keys(u).filter(k => k !== 'update_id').join(',') + '), descartado'); continue }
        if (!m.chat) { log('TELEGRAM <- message sin chat, descartado'); continue }
        if (m.chat.type !== 'private') {
          // GRUPOS (28 nov 2026): /grupo y los avisos de servicio (me agregaron, me
          // sacaron, pasó a supergrupo).
          // 1 dic 2026: también la charla con texto, para que el grupo GERENCIA pueda
          // preguntarle al bot ETIQUETÁNDOLO (o respondiendo a un mensaje suyo). Con la
          // privacidad del bot prendida, Telegram solo manda comandos, etiquetas y
          // respuestas al bot; si el bot es ADMINISTRADOR del grupo, manda toda la charla
          // (así tiene el contexto de lo que se está hablando). index.js decide qué hacer.
          const textoG = String(m.text || m.caption || '').trim()
          const g = {
            chatId: m.chat.id, titulo: m.chat.title || '', texto: textoG, from_id: m.from?.id || null,
            nombre: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' '),
            esBot: !!m.from?.is_bot,
            messageId: m.message_id || null,
            hilo: m.is_topic_message ? (m.message_thread_id || null) : null,   // tema del grupo (si tiene Temas)
            etiqueta: meEtiqueta(m),
            respondeAlBot: !!(botId && m.reply_to_message?.from?.id === botId),
            citadoId: m.reply_to_message?.message_id || null,
            citado: m.reply_to_message ? String(m.reply_to_message.text || m.reply_to_message.caption || '').slice(0, 1500) : '',
            citadoDe: m.reply_to_message ? [m.reply_to_message.from?.first_name, m.reply_to_message.from?.last_name].filter(Boolean).join(' ') : '',
            pregunta: sinEtiqueta(textoG),
            migrateTo: m.migrate_to_chat_id || null,
            botAgregado: !!(botId && (m.new_chat_members || []).some(x => x.id === botId)) || !!m.group_chat_created || !!m.supergroup_chat_created,
            botSalio: !!(botId && m.left_chat_member && m.left_chat_member.id === botId),
          }
          if (!onGrupo || !(textoG || g.migrateTo || g.botAgregado || g.botSalio)) continue
          // la charla común no se escribe en el log (solo lo que es para el bot)
          if (textoG.startsWith('/') || g.etiqueta || g.respondeAlBot || g.migrateTo || g.botAgregado || g.botSalio)
            log('TELEGRAM <- grupo ' + m.chat.id + ' («' + g.titulo + '»): ' + (g.migrateTo ? '[pasó a supergrupo]' : g.botAgregado ? '[me agregaron]' : g.botSalio ? '[me sacaron]' : (g.etiqueta ? '[me etiquetan] ' : g.respondeAlBot ? '[me responden] ' : '') + textoG.slice(0, 60)))
          try { await onGrupo(g) } catch (e) { log('TG onGrupo:', String(e.message || e)) }
          continue
        }
        const texto = String(m.text || m.caption || '').trim()
        // el botón "📱 Compartir mi número" llega como contacto, sin texto
        const contacto = m.contact ? { phone: String(m.contact.phone_number || ''), user_id: m.contact.user_id || null } : null
        // 28 nov 2026: foto, PDF, audio o video = posible EVIDENCIA de una tarea (sql/249)
        const foto = Array.isArray(m.photo) && m.photo.length ? m.photo[m.photo.length - 1] : null
        const archivo = foto ? { file_id: foto.file_id, tipo: 'foto', nombre: 'foto.jpg', mime: 'image/jpeg', tam: foto.file_size || 0 }
          : m.document ? { file_id: m.document.file_id, tipo: /pdf/i.test(m.document.mime_type || '') ? 'pdf' : /^image\//.test(m.document.mime_type || '') ? 'foto' : 'otro', nombre: m.document.file_name || 'archivo', mime: m.document.mime_type || 'application/octet-stream', tam: m.document.file_size || 0 }
          : (m.voice || m.audio) ? { file_id: (m.voice || m.audio).file_id, tipo: 'audio', nombre: m.audio?.file_name || 'audio.ogg', mime: (m.voice || m.audio).mime_type || 'audio/ogg', tam: (m.voice || m.audio).file_size || 0 }
          : m.video ? { file_id: m.video.file_id, tipo: 'video', nombre: m.video.file_name || 'video.mp4', mime: m.video.mime_type || 'video/mp4', tam: m.video.file_size || 0 }
          : null
        if (!texto && !contacto && !archivo) { log('TELEGRAM <- chat ' + m.chat.id + ' sin texto (' + Object.keys(m).filter(k => !['message_id', 'from', 'chat', 'date'].includes(k)).join(',') + '), descartado'); continue }
        log('TELEGRAM <- chat ' + m.chat.id + ': ' + (contacto ? '[compartió un número]' : (archivo ? '[' + archivo.tipo + '] ' : '') + texto.slice(0, 60)))
        const nombre = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ')
        try { await onMensaje(m.chat.id, texto, { nombre, usuario: m.from?.username || null, contacto, archivo, from_id: m.from?.id || null }) }
        catch (e) { log('TG onMensaje:', String(e.message || e)) }
      }
    }
    escucha.arrancada = false
  })().catch(e => {
    // si el bucle se cae entero, que quede registrado y se pueda volver a arrancar
    escucha.arrancada = false
    escucha.ultimoError = 'el bucle de escucha murio: ' + String(e.message || e)
    log('TELEGRAM:', escucha.ultimoError)
  })
  return () => { vivo = false }
}

// baja un archivo que mandaron al bot (foto, PDF, audio). Telegram deja bajar hasta 20 MB.
async function tgBajarArchivo(fileId) {
  const f = await tgApi('getFile', { file_id: fileId })
  if (!f || f.error || !f.file_path) return { error: (f && f.error) || 'Telegram no dio el archivo' }
  try {
    const r = await fetch(`https://api.telegram.org/file/bot${TOKEN()}/${f.file_path}`)
    if (!r.ok) return { error: 'descarga ' + r.status }
    return { buffer: Buffer.from(await r.arrayBuffer()), ruta: f.file_path }
  } catch (e) { return { error: String(e.message || e) } }
}

// 1 dic 2026: respuesta en el grupo COLGADA del mensaje que preguntó (para que se sepa a
// quién le contesta). Si ese mensaje ya no existe, sale igual, suelta.
// hilo (opcional, 19 dic 2026): el tema del grupo donde se preguntó, para contestar ahí.
async function tgResponder(chatId, texto, aMensaje, hilo) {
  const rep = aMensaje ? { reply_parameters: { message_id: aMensaje, allow_sending_without_reply: true } } : {}
  const tema = hilo ? { message_thread_id: hilo } : {}
  let primero = null   // message_id de la primera parte (o null si no salió)
  for (const [i, parte] of partir(texto).entries()) {
    const extra = i === 0 ? { ...rep, ...tema } : tema
    let r = await tgApi('sendMessage', { chat_id: chatId, text: aHtml(parte), parse_mode: 'HTML', disable_web_page_preview: true, ...extra })
    if (r && r.error && /parse|entit|tag|markup/i.test(r.error)) r = await tgApi('sendMessage', { chat_id: chatId, text: parte, disable_web_page_preview: true, ...extra })
    if (!r || r.error) { _log('TELEGRAM: respuesta al grupo ' + chatId + ' fallo — ' + ((r && r.error) || 'sin respuesta')); break }
    if (i === 0) primero = r.message_id || null
  }
  return primero
}
// "escribiendo…" mientras la IA piensa (Telegram lo muestra ~5 s)
function tgEscribiendo(chatId) { return tgApi('sendChatAction', { chat_id: chatId, action: 'typing' }, 10000).catch(() => null) }

module.exports = { activo, tgEnviar, tgEnviarBotones, tgEditar, tgBorrar, escuchar, crearRegistro, aHtml, estadoEscucha, tgApi, tgSubir, setLog, tgBajarArchivo, tgEnviarGrupo, tgEsMiembro, tgResponder, tgEscribiendo, partir, BOTON_NUMERO, SIN_TECLADO }
