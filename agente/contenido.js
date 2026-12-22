// ============================================================================
// CONTENIDO DIARIO URBIS (19 dic 2026, pedido del dueño)
// ----------------------------------------------------------------------------
// Un grupo de Telegram («Contenido Diario Urbis») donde el bot manda cada historia y post
// para publicar, por proyecto y fecha, fácil de ubicar. Modelo: el grupo OPERACIONES del
// Cholao (se vincula con /grupo, horarios fijos, candado por pieza, textos armados aparte).
//
//   · Se vincula: un superusuario escribe en el grupo  /grupo contenido
//     (bot_settings.tg_grupo_contenido = id del grupo, igual que Gerencia/Administración).
//   · El calendario vive en la tabla contenido_piezas (sql/275). Solo salen las 'aprobada'.
//   · La víspera a las 20:00: la lista de mañana (y lo que falta corregir).
//   · 1 hora antes de cada pieza, DOS mensajes (22 dic 2026, pedido del dueño: «uno directo
//     para copiar para el estado, no todo con toda su descripción»):
//       1) la FOTO con SOLO el texto del estado (columna texto, sql/290): se copia o se reenvía tal cual;
//       2) el ORIGINAL como archivo (no se comprime) con la ficha: proyecto, hora, código y el
//          botón «✅ Ya la publiqué».
//   · Si 1 hora después de su hora nadie tocó el botón, lo recuerda (solo de 7:00 a 21:59).
//   · Cada pieza sale UNA sola vez (candado enviada_at). Si se cae Telegram, reintenta.
//   · Se busca por el código (PCA-2612-20-01) o por los hashtags (#PraderasCashibo #20dic).
//   · Si el grupo tiene «Temas» prendido, cada proyecto va en su tema (el bot lo crea).
//   · En el grupo: /hoy y /manana muestran las piezas del día con su estado.
// ============================================================================

// Proyectos: nombre, hashtag y WhatsApp que va en el texto. color = color del tema en
// Telegram (solo acepta estos 6 valores).
const PROY = {
  PCA: { nombre: 'LAS PRADERAS DE CASHIBO', corto: 'Praderas de Cashibo', hashtag: '#PraderasCashibo', wsp: '960 487 000', emoji: '🌿', color: 9367192 },
  BCA: { nombre: 'LAS BRISAS DE CASHIBO', corto: 'Brisas de Cashibo', hashtag: '#BrisasCashibo', wsp: '955 238 658', emoji: '🌊', color: 7322096 },
  TNE: { nombre: 'EL TRIUNFO DE NESHUYA', corto: 'Triunfo de Neshuya', hashtag: '#TriunfoNeshuya', wsp: '918 208 131', emoji: '🌄', color: 16766590 },
  ECV: { nombre: 'EL ENCANTO DE CAMPO VERDE', corto: 'Encanto de Campo Verde', hashtag: '#EncantoCampoVerde', wsp: '', emoji: '🌳', color: 13338331 },
  URB: { nombre: 'URBIS GROUP', corto: 'Urbis Group', hashtag: '#UrbisGroup', wsp: '', emoji: '🏙️', color: 16478047 },
}
const proyDe = c => PROY[c] || { nombre: String(c || '?'), corto: String(c || '?'), hashtag: '', wsp: '', emoji: '📌', color: 16749490 }

const MIN = 60e3, HORA = 60 * MIN
const ANTES = HORA            // la foto llega 1 hora antes de su hora
const RECORDAR = HORA         // recordatorio si 1 hora después nadie la marcó
const VENCE = 12 * HORA       // pasadas 12 h de su hora ya no se manda (no sirve publicarla)
const ESPERA_FALLO = 10 * MIN // si Telegram falla, se reintenta a los 10 min

// ---- fechas en Lima (UTC-5 todo el año) ----
const LIMA = -5 * HORA
const instante = p => Date.parse(p.fecha + 'T' + String(p.hora).slice(0, 5) + ':00-05:00')
const fechaLima = ms => new Date(ms + LIMA).toISOString().slice(0, 10)
const horaLima = ms => new Date(ms + LIMA).getUTCHours()
const hhmmLima = ms => { const d = new Date(ms + LIMA); return d.getUTCHours() + ':' + String(d.getUTCMinutes()).padStart(2, '0') }
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic']
const fechaCorta = f => { const d = new Date(f + 'T12:00:00Z'); return DIAS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MESES[d.getUTCMonth()] }
const hashFecha = f => { const d = new Date(f + 'T12:00:00Z'); return '#' + d.getUTCDate() + MESES[d.getUTCMonth()] }
// 09:00 → 9:00 · 12:30 → 12:30 · 00:05 → 00:05 (medianoche se entiende mejor así)
const horaCorta = h => { const [H, M] = String(h).split(':'); return (Number(H) === 0 ? '00' : String(Number(H))) + ':' + M }
const horaAviso = p => hhmmLima(instante(p) - ANTES)
const tipoTxt = t => t === 'post' ? 'Post para el feed (4:5)' : t === 'reel' ? 'Reel' : 'Historia (9:16)'
const tipoCorto = t => t === 'post' ? 'Post' : t === 'reel' ? 'Reel' : 'Historia'
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// enlace a un mensaje: solo en supergrupos (id -100…)
const enlace = (chat, msg) => /^-100\d+$/.test(String(chat)) && msg ? 'https://t.me/c/' + String(chat).slice(4) + '/' + msg : ''

// ---- textos (funciones puras: se prueban sin Telegram) ----
// Mensaje 1: SOLO lo que se pega en el estado, sin código ni hashtags. Va sin parse_mode, tal cual.
const textoEstado = p => String(p.texto || '').trim()
// Mensaje 2: la ficha de la pieza, en HTML de Telegram.
function leyenda(p) {
  const P = proyDe(p.proyecto)
  const L = [
    P.emoji + ' <b>' + esc(P.nombre) + '</b>',
    '📅 ' + fechaCorta(p.fecha) + ' · ' + horaCorta(p.hora) + ' · ' + tipoTxt(p.tipo),
    '«' + esc(p.tema) + '»',
  ]
  if (!p.publicada_at) L.push(textoEstado(p) ? '👆 Arriba va la foto con el texto del estado, para copiar o reenviar. Este archivo es el original en calidad completa.' : '👆 Este archivo es el original en calidad completa.')
  if (p.nota) L.push('⚠️ ' + esc(p.nota))
  if (p.enviada_at && Date.parse(p.enviada_at) > instante(p)) L.push('⏰ <b>Llegó tarde: publícala apenas puedas.</b>')
  L.push('', '🔖 <code>' + esc(p.codigo) + '</code>', [P.hashtag, hashFecha(p.fecha), '#' + (p.tipo || 'historia')].filter(Boolean).join(' '))
  if (p.publicada_at) L.push('', '✅ <b>Publicada</b> por ' + esc(p.publicada_por || 'alguien') + ' · ' + (fechaLima(Date.parse(p.publicada_at)) === p.fecha ? '' : fechaCorta(fechaLima(Date.parse(p.publicada_at))) + ' ') + hhmmLima(Date.parse(p.publicada_at)))
  return L.join('\n')
}
const botones = p => ({ inline_keyboard: [[p.publicada_at
  ? { text: '↩️ Desmarcar', callback_data: 'cdes:' + p.codigo }
  : { text: '✅ Ya la publiqué', callback_data: 'cpub:' + p.codigo }]] })

// Lista de un día (víspera, /hoy, /manana), en el formato *negrita* que entiende TG.aHtml.
// cuando: 'mañana' | 'hoy'. Con chat, las ya mandadas llevan su estado y enlace.
function listaDia(fecha, piezas, cuando, chat) {
  const ok = piezas.filter(p => p.estado === 'aprobada')
  const corr = piezas.filter(p => p.estado === 'corregir')
  const tit = (cuando === 'hoy' ? 'Hoy' : cuando === 'mañana' ? 'Mañana' : fechaCorta(fecha)) + (cuando ? ', ' + fechaCorta(fecha) : '')
  const L = []
  if (!ok.length) L.push('📭 *' + tit + '* no hay piezas para publicar.')
  else L.push('🗓 *' + tit + '* — ' + ok.length + (ok.length === 1 ? ' pieza' : ' piezas') + ' para publicar:')
  for (const p of ok) {
    const P = proyDe(p.proyecto)
    let est = ''
    if (p.publicada_at) est = '✅ publicada por ' + (p.publicada_por || 'alguien')
    else if (p.enviada_at) est = '📤 ya está en el grupo, sin marcar' + (enlace(p.chat_id || chat, p.msg_id) ? ' → ' + enlace(p.chat_id || chat, p.msg_id) : '')
    else est = '⏳ la foto llega a las ' + horaAviso(p)
    L.push('', P.emoji + ' *' + horaCorta(p.hora) + '* · ' + tipoCorto(p.tipo) + ' · ' + P.corto, '   «' + p.tema + '» · ' + p.codigo, '   ' + est)
  }
  if (corr.length) {
    L.push('', '⚠️ *Por corregir* (no salen hasta arreglarlas en Canva):')
    for (const p of corr) L.push('• ' + p.codigo + ' — ' + (p.nota || p.tema))
  }
  return L.join('\n')
}

function ayuda() {
  return '📣 *CONTENIDO DIARIO*: aquí llega cada historia y post para publicar.\n\n'
    + '• La víspera a las *20:00*, la lista de mañana.\n'
    + '• *1 hora antes* de cada pieza, dos mensajes: la *foto con el texto del estado* (solo eso, para copiar o reenviar) y el *original en calidad completa* con los datos de la pieza.\n'
    + '• Al publicarla, toca *✅ Ya la publiqué* en el segundo mensaje. Si 1 hora después nadie la marcó, lo recuerdo.\n\n'
    + '🔎 Para encontrar una pieza: escribe en el buscador del grupo su código (PCA-2612-20-01) o un hashtag (#PraderasCashibo, #24dic).\n'
    + '📋 /hoy y /manana: las piezas del día con su estado.\n'
    + '🗂 Si activan *Temas* en el grupo, cada proyecto va en su propio tema.'
}

function crearContenido({ supabase, TG, ajuste, setAjuste, log = () => {} }) {
  const L = (...a) => log('CONTENIDO:', ...a)
  const grupo = async () => { const v = String(await ajuste('tg_grupo_contenido', '') || '').trim(); return /^-\d+$/.test(v) ? v : null }
  const fallos = new Map()   // codigo → ms del último fallo (para no reintentar cada minuto)
  let ocupado = false

  // ---- TEMAS (grupo con «Temas»): un tema por proyecto, guardado en bot_settings ----
  let temas = null
  async function leerTemas(chat) {
    if (!temas) { try { temas = JSON.parse(await ajuste('tg_contenido_temas', '') || 'null') } catch { temas = null } }
    if (!temas || temas.chat !== String(chat)) temas = { chat: String(chat), foro: null, revisado: 0, temas: {}, fallo: 0 }
    return temas
  }
  const guardarTemas = () => setAjuste('tg_contenido_temas', JSON.stringify(temas)).catch(() => {})
  async function temaDe(chat, proyecto, crear = true) {
    const st = await leerTemas(chat)
    if (st.foro === null || (!st.foro && Date.now() - st.revisado > 30 * MIN)) {
      const c = await TG.tgApi('getChat', { chat_id: chat })
      if (c && !c.error) { st.foro = !!c.is_forum; st.revisado = Date.now(); await guardarTemas() }
    }
    if (!st.foro) return null
    if (st.temas[proyecto]) return st.temas[proyecto]
    if (!crear || (st.fallo && Date.now() - st.fallo < 30 * MIN)) return null
    const P = proyDe(proyecto)
    const r = await TG.tgApi('createForumTopic', { chat_id: chat, name: P.emoji + ' ' + P.corto, icon_color: P.color })
    if (r && !r.error && r.message_thread_id) {
      st.temas[proyecto] = r.message_thread_id; await guardarTemas()
      L('tema «' + P.corto + '» creado (' + r.message_thread_id + ')')
      return r.message_thread_id
    }
    st.fallo = Date.now(); await guardarTemas()
    L('no pude crear el tema de ' + P.corto + ': ' + ((r && r.error) || '?') + ' — ¿el bot es admin con permiso para gestionar temas? Va al chat general.')
    return null
  }
  async function olvidarTema(proyecto) { if (temas && temas.temas[proyecto]) { delete temas.temas[proyecto]; await guardarTemas() } }

  // el grupo pasó a supergrupo: Telegram da el id nuevo
  async function cambiarGrupo(nuevo) { await setAjuste('tg_grupo_contenido', String(nuevo)); L('el grupo ahora es supergrupo, id nuevo ' + nuevo) }

  // ---- mandar UNA pieza ----
  async function bajarFoto(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(60000) })
    if (!r.ok) throw new Error('la foto respondió ' + r.status)
    return Buffer.from(await r.arrayBuffer())
  }
  // sendPhoto subiendo los bytes; si eso falla, por URL (Telegram la baja de R2)
  async function enviarFoto(chat, hilo, buf, p, caption) {
    // sin parse_mode: el texto del estado va tal cual
    const base = { chat_id: chat, caption: caption || undefined, message_thread_id: hilo || undefined }
    let r = buf ? await TG.tgSubir('sendPhoto', base, { campo: 'photo', buffer: buf, nombre: p.codigo + '.jpg', mime: 'image/jpeg' }) : { error: 'sin bytes' }
    if (r && r.error && !r.migrate_to && !/thread/i.test(r.error)) {
      L(p.codigo + ': la foto subida falló (' + r.error + '), pruebo por URL')
      r = await TG.tgApi('sendPhoto', { ...base, photo: p.foto_url }, 60000)
    }
    return r
  }

  // la ficha va como pie del original; si el archivo no sale, como texto
  async function enviarFicha(chat, hilo, buf, p, html, markup) {
    const base = { chat_id: chat, message_thread_id: hilo || undefined, parse_mode: 'HTML', reply_markup: markup }
    if (buf) {
      const d = await TG.tgSubir('sendDocument', { ...base, caption: html }, { campo: 'document', buffer: buf, nombre: p.codigo + '.jpg', mime: 'image/jpeg' })
      if (d && !d.error) return d
      L(p.codigo + ': el original no salió (' + ((d && d.error) || '?') + '); mando la ficha como texto')
    }
    return TG.tgApi('sendMessage', { ...base, text: html.replace(/ ?Este archivo es el original en calidad completa\./, '').replace(/^👆$\n/m, ''), disable_web_page_preview: true })
  }

  async function mandarPieza(chat, p) {
    // candado: solo uno la toma (y solo si sigue aprobada y sin mandar)
    const ahoraIso = new Date().toISOString()
    const { data: tomada, error } = await supabase.from('contenido_piezas').update({ enviada_at: ahoraIso })
      .eq('codigo', p.codigo).eq('estado', 'aprobada').is('enviada_at', null).select()
    if (error) { L(p.codigo + ': no pude tomarla — ' + error.message); return }
    if (!tomada || !tomada.length) return
    p = tomada[0]
    const soltar = async motivo => {
      fallos.set(p.codigo, Date.now())
      await supabase.from('contenido_piezas').update({ enviada_at: null }).eq('codigo', p.codigo)
      L(p.codigo + ' NO salió (' + motivo + '); reintento en 10 min')
    }
    let buf = null
    try { buf = await bajarFoto(p.foto_url) } catch (e) { L(p.codigo + ': no pude bajar la foto (' + String(e.message || e) + ')') }
    let hilo = await temaDe(chat, p.proyecto)
    let r = await enviarFoto(chat, hilo, buf, p, textoEstado(p))
    if (r && r.error && r.migrate_to) { await cambiarGrupo(r.migrate_to); chat = String(r.migrate_to); hilo = await temaDe(chat, p.proyecto); r = await enviarFoto(chat, hilo, buf, p, textoEstado(p)) }
    if (r && r.error && /thread/i.test(r.error)) { await olvidarTema(p.proyecto); hilo = await temaDe(chat, p.proyecto); r = await enviarFoto(chat, hilo, buf, p, textoEstado(p)) }
    if (!r || r.error) return soltar((r && r.error) || 'sin respuesta de Telegram')
    fallos.delete(p.codigo)
    const fotos = Array.isArray(r.photo) ? r.photo : []
    const upd = { chat_id: String(chat), msg_id: r.message_id, foto_file_id: fotos.length ? fotos[fotos.length - 1].file_id : null }
    // mensaje 2: la ficha con el botón. msg_id = este mensaje (el que se edita y al que responde el recordatorio)
    const f = await enviarFicha(chat, hilo, buf, p, leyenda(p), botones(p))
    if (f && !f.error) { upd.msg_id = f.message_id; upd.doc_file_id = f.document?.file_id || null }
    else L(p.codigo + ': la ficha no salió (' + ((f && f.error) || '?') + '); la foto sí')
    await supabase.from('contenido_piezas').update(upd).eq('codigo', p.codigo)
    L('✔ ' + p.codigo + ' mandada al grupo' + (hilo ? ' (tema ' + hilo + ')' : ''))
  }

  async function recordar(chat, p) {
    if (String(p.chat_id) !== String(chat)) return   // se mandó a otro grupo
    const { data: tomada } = await supabase.from('contenido_piezas').update({ recordada_at: new Date().toISOString() })
      .eq('codigo', p.codigo).is('recordada_at', null).is('publicada_at', null).select('codigo')
    if (!tomada || !tomada.length) return
    const hilo = await temaDe(chat, p.proyecto, false)
    const r = await TG.tgApi('sendMessage', {
      chat_id: chat, message_thread_id: hilo || undefined, parse_mode: 'HTML', disable_web_page_preview: true,
      text: '⏰ <code>' + esc(p.codigo) + '</code> («' + esc(p.tema) + '») era para las ' + horaCorta(p.hora) + ' y nadie la marcó.\n'
        + 'Si ya está publicada, toca <b>✅ Ya la publiqué</b> en su ficha.',
      reply_parameters: { message_id: p.msg_id, allow_sending_without_reply: true },
    })
    L(p.codigo + (r && !r.error ? ': recordatorio enviado' : ': el recordatorio falló — ' + ((r && r.error) || '?')))
  }

  // la víspera a las 20:00 (o apenas se conecta el grupo si ya pasó esa hora)
  async function vispera(chat, ahora) {
    if (horaLima(ahora) < 20) return
    const manana = fechaLima(ahora + 24 * HORA)
    const antes = await ajuste('contenido_vispera', '')
    if (antes === manana) return
    const { data, error } = await supabase.from('contenido_piezas').select('*').gte('fecha', manana).neq('estado', 'anulada').order('fecha').order('hora').limit(300)
    if (error) { L('víspera: ' + error.message); return }
    await setAjuste('contenido_vispera', manana)     // candado antes de mandar
    if (!data || !data.length) return               // se acabó el calendario: silencio
    const r = await TG.tgEnviarGrupo(chat, listaDia(manana, data.filter(p => p.fecha === manana), 'mañana', chat))
    if (r.chatId && String(r.chatId) !== String(chat)) await cambiarGrupo(r.chatId)
    if (!r.ok) { await setAjuste('contenido_vispera', antes || ''); L('víspera NO salió: ' + (r.error || '?')); return }
    L('víspera de ' + manana + ' enviada')
  }

  // cada minuto (cron del agente). ahora: solo para pruebas
  async function tick(ahora = Date.now()) {
    if (ocupado || !TG.activo()) return
    ocupado = true
    try {
      const chat = await grupo()
      if (!chat) return
      const { data, error } = await supabase.from('contenido_piezas').select('*')
        .gte('fecha', fechaLima(ahora - 36 * HORA)).lte('fecha', fechaLima(ahora + 36 * HORA)).order('fecha').order('hora')
      if (error) { L('no pude leer el calendario: ' + error.message); return }
      for (const p of data || []) {
        const t = instante(p)
        if (p.estado === 'aprobada' && !p.enviada_at && ahora >= t - ANTES && ahora <= t + VENCE) {
          if (Date.now() - (fallos.get(p.codigo) || 0) >= ESPERA_FALLO) await mandarPieza(chat, p)
        } else if (p.enviada_at && p.msg_id && !p.publicada_at && !p.recordada_at && ahora >= t + RECORDAR && ahora <= t + VENCE && horaLima(ahora) >= 7 && horaLima(ahora) < 22) {
          await recordar(chat, p)
        }
      }
      await vispera(chat, ahora)
    } catch (e) { L('tick: ' + String(e.message || e)) }
    finally { ocupado = false }
  }

  // botón de la foto: cpub:<codigo> (publicada) · cdes:<codigo> (desmarcar)
  async function boton(b) {
    const m = /^c(pub|des):(.+)$/.exec(String(b.dato || ''))
    if (!m) return false
    const codigo = m[2]
    const marca = m[1] === 'pub'
      ? supabase.from('contenido_piezas').update({ publicada_at: new Date().toISOString(), publicada_por: b.nombre || 'alguien' }).eq('codigo', codigo).is('publicada_at', null)
      : supabase.from('contenido_piezas').update({ publicada_at: null, publicada_por: null }).eq('codigo', codigo)
    const { error } = await marca
    if (error) { L(codigo + ': no pude marcarla — ' + error.message); return true }
    const { data: p } = await supabase.from('contenido_piezas').select('*').eq('codigo', codigo).maybeSingle()
    if (!p) return true
    const edit = { chat_id: b.chatId, message_id: b.messageId || p.msg_id, parse_mode: 'HTML', reply_markup: botones(p) }
    let r = await TG.tgApi('editMessageCaption', { ...edit, caption: leyenda(p) })
    // la ficha que salió como texto (el archivo falló) no tiene pie: se edita su texto
    if (r && r.error && /no caption/i.test(r.error)) r = await TG.tgApi('editMessageText', { ...edit, text: leyenda(p) })
    if (r && r.error && !/not modified/i.test(r.error)) L(codigo + ': no pude actualizar la ficha — ' + r.error)
    L(codigo + (m[1] === 'pub' ? ' marcada como PUBLICADA por ' : ' DESMARCADA por ') + (b.nombre || '?'))
    return true
  }

  // /hoy · /manana en el grupo
  async function comando(g, chat) {
    const t = String(g.texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const m = /^\/(hoy|manana|contenido|ayuda)(?:@\w+)?(?:\s|$)/.exec(t)
    if (!m) return false
    if (m[1] === 'contenido' || m[1] === 'ayuda') { await TG.tgResponder(chat, ayuda(), g.messageId, g.hilo); return true }
    const ahora = Date.now()
    const fecha = m[1] === 'hoy' ? fechaLima(ahora) : fechaLima(ahora + 24 * HORA)
    const { data, error } = await supabase.from('contenido_piezas').select('*').eq('fecha', fecha).neq('estado', 'anulada').order('hora')
    if (error) { await TG.tgResponder(chat, 'No pude leer el calendario ahora. Prueba en un rato.', g.messageId, g.hilo); return true }
    await TG.tgResponder(chat, listaDia(fecha, data || [], m[1] === 'hoy' ? 'hoy' : 'mañana', chat), g.messageId, g.hilo)
    // las que todavía no llegan, en vista previa (sin botón: la de verdad llega 1 h antes)
    const pend = (data || []).filter(p => p.estado === 'aprobada' && !p.enviada_at).slice(0, 10)
    if (pend.length === 1) {
      await TG.tgApi('sendPhoto', { chat_id: chat, message_thread_id: g.hilo || undefined, photo: pend[0].foto_url, parse_mode: 'HTML', caption: '👀 Vista previa · <code>' + esc(pend[0].codigo) + '</code> (la de verdad llega a las ' + horaAviso(pend[0]) + ')' }, 60000)
    } else if (pend.length > 1) {
      await TG.tgApi('sendMediaGroup', { chat_id: chat, message_thread_id: g.hilo || undefined,
        media: pend.map((p, i) => ({ type: 'photo', media: p.foto_url, parse_mode: 'HTML', caption: '👀 Vista previa · <code>' + esc(p.codigo) + '</code>' + (i === 0 ? '\n(las de verdad llegan 1 hora antes de su hora, con su botón)' : '') })) }, 90000)
    }
    return true
  }

  // al conectar el grupo: cómo funciona + una MUESTRA de cómo llega cada pieza (prueba el
  // envío de verdad con quien lo conectó mirando). La muestra no lleva botón ni candado.
  async function alConectar(chat) {
    await TG.tgEnviarGrupo(chat, ayuda())
    const { data } = await supabase.from('contenido_piezas').select('*').eq('estado', 'aprobada').is('enviada_at', null)
      .gte('fecha', fechaLima(Date.now())).order('fecha').order('hora').limit(1)
    const p = data && data[0]
    if (p) {
      let buf = null
      try { buf = await bajarFoto(p.foto_url) } catch {}
      const r = await enviarFoto(chat, null, buf, p, textoEstado(p))
      const aviso = '👀 <b>MUESTRA</b>: así llegará cada pieza, en dos mensajes. Esta es la del ' + fechaCorta(p.fecha) + ' a las ' + horaCorta(p.hora) + '; la de verdad llega a las ' + horaAviso(p) + ' con su botón.\n\n'
      if (r && !r.error) await enviarFicha(chat, null, buf, p, aviso + leyenda(p), undefined)
      L('muestra al conectar: ' + (r && !r.error ? 'salió' : 'falló — ' + ((r && r.error) || '?')))
    }
    setTimeout(() => tick().catch(() => {}), 3000)
  }

  return { tick, boton, comando, alConectar, grupo }
}

module.exports = { crearContenido, textoEstado, leyenda, listaDia, ayuda, instante, fechaLima, horaAviso, PROY }
