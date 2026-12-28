// ============================================================
// VIGÍA DEL WHATSAPP DE META                              [28 dic 2026]
// ------------------------------------------------------------
// Dos cortes pasaron sin que nadie se enterara: 1-17 dic (falta de pago) y
// 26-28 dic (token vencido, 8 leads de la campaña sin respuesta). Corre dentro
// de cobranza-agente cada 5 minutos:
//   1. renueva el token antes de que venza (una vez al día; token_meta.js);
//   2. mira si Meta acepta el token y si hay envíos rechazados por token, pago o
//      restricción (no por un número malo: eso es de cada cliente);
//   3. si algo está cortado: UN Telegram al dueño, recordatorio cada 6 h y otro
//      cuando vuelve;
//   4. al volver, el agente de ventas retoma los leads que quedaron sin respuesta
//      (solo con la ventana de 24 h abierta y si no los tomó una persona).
// El estado vive en bot_settings.vigia_meta: un reinicio no repite el aviso.
// ============================================================
const TM = require('./token_meta')

const CLAVE = 'vigia_meta'
const RECORDAR_MS = 6 * 3600e3
const VENTANA_MS = 23 * 3600e3
// errores de la CUENTA (no de un destinatario): token, pago, bloqueo o restricción
const DE_CUENTA = /CloudAPI 401|"code":\s*(190|368|131031|131042)\b|eligibility|payment issue/i

const DE_PAGO = /eligib|payment|131042/i

const enLima = d => new Date(d).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function motivoDe(texto) {
  const t = String(texto || '')
  if (DE_PAGO.test(t)) return 'Meta frenó los envíos por un PAGO pendiente. Se paga en business.facebook.com → Facturación y pagos.'
  if (/368|131031/.test(t)) return 'Meta restringió o bloqueó la cuenta de WhatsApp. Revísalo en business.facebook.com.'
  if (/401|190|token|OAuth/i.test(t)) return 'El permiso (token) de Meta venció o fue anulado. Hay que copiarlo otra vez de C-Soft o reconectar el número.'
  return 'Meta no responde: ' + t.slice(0, 160)
}

function crear({ supabase, log, avisarTelefono }) {
  let fallasRed = 0, renovado = 0, falloRenovar = null

  const leer = async () => {
    const { data, error } = await supabase.from('bot_settings').select('key, value').in('key', [CLAVE, 'admin_phone'])
    if (error) throw new Error(error.message)
    const kv = Object.fromEntries((data || []).map(x => [x.key, x.value]))
    let est = {}
    try { est = JSON.parse(kv[CLAVE] || '{}') } catch { /* se empieza de cero */ }
    return { est, admin: kv.admin_phone || process.env.ADMIN_PHONE }
  }
  const guardar = async est => {
    const { error } = await supabase.from('bot_settings').upsert({ key: CLAVE, value: JSON.stringify(est), updated_at: new Date().toISOString() })
    if (error) throw new Error(error.message)
  }

  async function renovar() {
    if (Date.now() - renovado < 24 * 3600e3) return
    try {
      const r = await TM.renovarSiHaceFalta()
      renovado = Date.now(); falloRenovar = null
      log('VIGIA META: token ' + (r.renovado ? 'RENOVADO' : 'vigente') + ' · vence ' + (r.vence ? r.vence.toISOString().slice(0, 10) + ' (' + r.dias + ' días)' : 'nunca'))
    } catch (e) {
      if (e.red) return                                   // red caída: se reintenta en 5 min
      renovado = Date.now() - 18 * 3600e3                 // se reintenta en 6 h
      falloRenovar = e.message
      log('VIGIA META: no se pudo renovar el token:', e.message)
    }
  }

  // null = todo bien; si no, el texto del error
  async function buscarFalla(est) {
    try { await TM.probar(); fallasRed = 0 }
    catch (e) {
      if (!e.red) return 'CloudAPI ' + (e.codigo || '') + ' ' + e.message
      if (++fallasRed >= 3) return e.message               // 15 min seguidos sin contacto
      if (est.caido) return est.error || e.message
    }
    // Cortado: se mira desde el corte. Sano: la última media hora, sin lo anterior a
    // la última recuperación.
    const desde = est.caido
      ? new Date(new Date(est.desde).getTime() - 30 * 60e3).toISOString()
      : new Date(Math.max(Date.now() - 30 * 60e3, new Date(est.sano_desde).getTime())).toISOString()
    const [a, b] = await Promise.all([
      supabase.from('scheduled_messages').select('created_at, tipo, entrega, last_error, entrega_error').gte('created_at', desde).order('created_at', { ascending: false }).limit(300),
      supabase.from('cobranza_envios').select('created_at, plantilla, estado, error').gte('created_at', desde).order('created_at', { ascending: false }).limit(300),
    ])
    if (a.error || b.error) throw new Error((a.error || b.error).message)
    const llego = e => ['entregado', 'leido'].includes(e)
    const filas = [
      ...a.data.map(m => ({ at: m.created_at, bien: llego(m.entrega), plantilla: /^(comprobante|aviso_firma_wsp)/.test(m.tipo || ''), error: m.last_error || m.entrega_error })),
      ...b.data.map(m => ({ at: m.created_at, bien: llego(m.estado), plantilla: m.plantilla !== 'texto_propio', error: m.error })),
    ].sort((x, y) => new Date(y.at) - new Date(x.at))
    const mala = filas.findIndex(f => DE_CUENTA.test(f.error || ''))
    if (mala < 0) return null
    const error = filas[mala].error
    // Un token vencido: Meta ya lo aceptó arriba, así que está resuelto.
    if (est.caido && /CloudAPI 401|"code":\s*190/.test(error)) return null
    // Sin pago, las respuestas libres salen igual y solo fallan las plantillas: el
    // corte termina cuando LLEGA una plantilla, no una respuesta cualquiera.
    if (filas.slice(0, mala).some(f => f.bien && (f.plantilla || !DE_PAGO.test(error)))) return null
    return error
  }

  // chats del agente de ventas cuyo ÚLTIMO mensaje no salió y que nadie tomó
  async function leadsSinRespuesta(desde) {
    const { data: ms, error } = await supabase.from('scheduled_messages').select('recipient_phone, status, last_error, created_at')
      .eq('tipo', 'ia_ventas').gte('created_at', desde).order('created_at', { ascending: false }).limit(1000)
    if (error) throw new Error(error.message)
    const ultimo = new Map()
    for (const m of (ms || [])) if (!ultimo.has(m.recipient_phone)) ultimo.set(m.recipient_phone, m)
    const tels = [...ultimo.values()].filter(m => m.status === 'fallido' && DE_CUENTA.test(m.last_error || '')).map(m => m.recipient_phone)
    if (!tels.length) return []
    const { data: convs, error: e2 } = await supabase.from('whatsapp_conversations').select('id, phone, lead_id, ultimo_entrante_at')
      .in('phone', tels).eq('flow_state', 'ia').neq('modo', 'humano')
    if (e2) throw new Error(e2.message)
    return (convs || []).filter(c => c.ultimo_entrante_at)
  }

  async function retomar(desde) {
    const abiertos = [], cerrados = []
    for (const c of await leadsSinRespuesta(desde)) {
      if (!c.lead_id || Date.now() - new Date(c.ultimo_entrante_at).getTime() > VENTANA_MS) { cerrados.push(c.phone); continue }
      // el barrido de ventas (index.js, cada 30 s) responde a quien escribió después del último turno
      const { error } = await supabase.from('ventas_ia_leads').update({ ultimo_turno_at: new Date(new Date(c.ultimo_entrante_at).getTime() - 1000).toISOString() }).eq('lead_id', c.lead_id)
      ;(error ? cerrados : abiertos).push(c.phone)
    }
    return { abiertos, cerrados }
  }

  const lista = tels => tels.slice(0, 15).map(t => '• +' + t).join('\n') + (tels.length > 15 ? '\n… y ' + (tels.length - 15) + ' más' : '')

  async function revisar() {
    await renovar()
    const { est, admin } = await leer()
    const ahora = new Date().toISOString()
    // primera vez: lo que falló antes de existir el vigía ya se conoce, no se avisa
    if (!est.caido && !est.sano_desde) { est.sano_desde = ahora; await guardar(est) }
    const falla = await buscarFalla(est)

    if (falla) {
      const nuevo = !est.caido
      const desde = nuevo ? ahora : est.desde
      if (nuevo) log('VIGIA META: ⛔ WhatsApp cortado:', String(falla).slice(0, 200))
      if (nuevo || !est.avisado_at || Date.now() - new Date(est.avisado_at).getTime() > RECORDAR_MS) {
        // media hora antes: los que fallaron justo antes de que el vigía lo notara
        const sin = await leadsSinRespuesta(new Date(new Date(desde).getTime() - 30 * 60e3).toISOString()).catch(() => [])
        const ok = await avisarTelefono(admin, '⛔ *EL WHATSAPP 960 NO ESTÁ ENVIANDO*\nDesde: ' + enLima(desde) + '\n' + motivoDe(falla)
          + (DE_PAGO.test(falla) ? '\n\nNo salen los avisos de cobranza, las boletas ni los avisos de firma. Si ya pagaste, se confirma con el próximo aviso que llegue.'
            : '\n\nVentas y cobranza reciben mensajes, pero sus respuestas NO salen.')
          + (sin.length ? '\n\n*Leads sin respuesta (escríbeles desde el celular):*\n' + lista(sin.map(c => c.phone)) : ''))
        await guardar({ caido: true, desde, avisado_at: ok ? ahora : null, error: String(falla).slice(0, 300) })
      }
      return
    }

    if (est.caido) {
      const r = await retomar(new Date(new Date(est.desde).getTime() - 30 * 60e3).toISOString())
      await guardar({ caido: false, sano_desde: ahora, renovar_avisado: est.renovar_avisado })
      log('VIGIA META: ✅ WhatsApp volvió · leads que retoma el agente:', r.abiertos.length, '· fuera de las 24 h:', r.cerrados.length)
      await avisarTelefono(admin, '✅ *EL WHATSAPP 960 VOLVIÓ A ENVIAR*'
        + (r.abiertos.length ? '\n\nEl agente de ventas ya retoma a ' + r.abiertos.length + ' lead(s) que quedaron sin respuesta.' : '')
        + (r.cerrados.length ? '\n\n*Pasaron las 24 h: escríbeles desde el celular:*\n' + lista(r.cerrados) : ''))
      return
    }

    // el token todavía sirve pero no se deja renovar: avisar con días de margen, una vez al día
    if (falloRenovar && (!est.renovar_avisado || Date.now() - new Date(est.renovar_avisado).getTime() > 24 * 3600e3)) {
      const ok = await avisarTelefono(admin, '⚠️ *El permiso de WhatsApp no se pudo renovar solo*\nTodavía funciona, pero hay que revisarlo antes de que venza.\nMotivo: ' + falloRenovar)
      if (ok) await guardar({ ...est, renovar_avisado: ahora })
    }
  }

  return { revisar }
}

module.exports = { crear, DE_CUENTA, motivoDe }
