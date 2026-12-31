// ============================================================================
// EL CHAT VUELVE SOLO AL AGENTE + VOUCHERS YA COBRADOS           [30 dic 2026]
// ----------------------------------------------------------------------------
// Pedido del dueño: "que vuelva tras unas horas y debe volver a cobrar".
//
// 1. devolverChats: un chat pasaba a la secretaria (ella escribió, o el agente lo
//    derivó) y se quedaba así para siempre: en diciembre el agente contestó 2
//    mensajes. Ahora vuelve tras cobranza_config.volver_agente_horas (sql/305; 4 si
//    falta la columna, 0 = no volver) sin que la secretaria escriba. SOLO cambia el
//    modo: no manda nada; el agente contesta desde el siguiente mensaje del cliente.
//    No vuelve: cliente o proyecto con el agente apagado, chat sin ficha, ni el que el
//    agente derivó y la secretaria todavía no atendió (se perdería el pendiente).
//
// 2. cerrarYaCobrados: un voucher en "Por validar" frena los avisos de esa venta. Si la
//    secretaria registra el pago en Cobrar y no lo valida aquí, la venta dejaba de
//    recibir avisos para siempre (11 ventas al 30 dic). Si ese pago ya está en caja
//    (mismo N°, monto y fecha: la regla de sql/278) se cierra solo, sin avisar al
//    cliente y sin tocar pagos ni cuotas.
// ============================================================================
const HORAS_POR_DEFECTO = 4
const ms = t => t ? new Date(t).getTime() : 0
// motivos en los que no hay un tema pendiente de una persona: ella ya escribió o tomó
// el chat, o el agente estaba apagado o falló
const SIN_PENDIENTE = /^(la secretaria respondió|respondió la secretaria|la tomó la secretaria|el agente está apagado|error del agente)/i

const horasDe = cfg => {
  const h = Number(cfg?.volver_agente_horas ?? HORAS_POR_DEFECTO)
  return Number.isFinite(h) && h > 0 ? h : 0
}
// ultimoHumano = último mensaje de la secretaria (panel o celular) en ese chat
function tocaVolver(chat, ultimoHumano, horas, ahora = Date.now()) {
  if (!horas || !chat || chat.modo !== 'humano' || chat.es_prueba) return false
  const pase = ms(chat.humano_desde), hablo = ms(ultimoHumano)
  if (ahora - Math.max(pase, hablo) < horas * 3600e3) return false
  return SIN_PENDIENTE.test(chat.motivo_humano || '') || hablo > pase
}

function crear({ supabase, log, config, cfgProyectos, proyectoConAgente, ventasDe }) {
  async function devolverChats() {
    const cfg = await config()
    const horas = horasDe(cfg)
    if (!horas || !cfg.agente_activo) return 0
    const { data: on, error: e1 } = await supabase.from('cobranza_clientes_cfg').select('client_id').eq('agente', true).limit(1000)
    if (e1) throw new Error('clientes con agente: ' + e1.message)
    const prendidos = (on || []).map(x => x.client_id)
    if (!prendidos.length) return 0
    const chats = []
    for (let i = 0; i < prendidos.length; i += 80) {          // de a 80: la lista viaja en la URL
      const { data, error } = await supabase.from('cobranza_chats').select('id, phone, modo, es_prueba, client_ids, motivo_humano, humano_desde')
        .eq('modo', 'humano').eq('es_prueba', false).overlaps('client_ids', prendidos.slice(i, i + 80)).limit(1000)
      if (error) throw new Error('chats: ' + error.message)
      for (const c of (data || [])) if (!chats.some(x => x.id === c.id)) chats.push(c)
    }
    const porProy = await cfgProyectos()
    let n = 0
    for (const c of chats) {
      if (Date.now() - ms(c.humano_desde) < horas * 3600e3) continue
      const { data: ult, error } = await supabase.from('cobranza_mensajes').select('created_at').eq('chat_id', c.id).eq('direccion', 'out')
        .in('autor', ['secretaria', 'celular']).order('created_at', { ascending: false }).limit(1)
      if (error || !tocaVolver(c, ult?.[0]?.created_at, horas)) continue
      if (porProy.size) {
        const proys = [...new Set((await ventasDe(c.client_ids)).map(v => v.lot?.project?.id).filter(Boolean))]
        if (proys.length && !proys.some(p => proyectoConAgente(porProy, p))) continue
      }
      let q = supabase.from('cobranza_chats').update({ modo: 'agente', motivo_humano: null, humano_desde: null, humano_por: null }).eq('id', c.id).eq('modo', 'humano')
      q = c.humano_desde ? q.eq('humano_desde', c.humano_desde) : q.is('humano_desde', null)   // si entretanto lo tomaron, no se pisa
      const { error: e2 } = await q
      if (!e2) n++
    }
    if (n) log('VUELVEN AL AGENTE:', n, 'chat(s) tras', horas, 'h sin que escriba la secretaria')
    return n
  }

  async function cerrarYaCobrados() {
    const { data, error } = await supabase.from('cobranza_pagos_reportados').select('id, monto, fecha, numero_operacion')
      .eq('estado', 'pendiente').eq('es_prueba', false).order('created_at').limit(500)
    if (error) throw new Error('vouchers: ' + error.message)
    let n = 0
    for (const r of (data || [])) {
      const op = String(r.numero_operacion || '').trim()
      if (!op || !r.fecha || !(Number(r.monto) > 0)) continue      // sin los tres datos lo decide una persona
      const { data: iguales, error: e1 } = await supabase.rpc('voucher_repetidos_de', { p_op: op, p_monto: Number(r.monto), p_fecha: r.fecha })
      if (e1) { log('VOUCHER ya cobrado, no se pudo comprobar:', e1.message); continue }
      const rep = (Array.isArray(iguales) ? iguales : []).find(x => x.nivel === 'repetido')
      if (!rep) continue
      const motivo = 'YA REGISTRADO EN PAGOS (' + (rep.lote || '') + ', mismo N°, monto y fecha). Se cerró solo, sin aviso al cliente.'
      const { data: hecho, error: e2 } = await supabase.from('cobranza_pagos_reportados')
        .update({ estado: 'rechazado', validado_at: new Date().toISOString(), motivo_rechazo: motivo }).eq('id', r.id).eq('estado', 'pendiente').select('id')
      if (e2 || !hecho?.length) continue
      n++
      await supabase.from('activity_log').insert({ action: 'UPDATE', entity_type: 'cobranza_pagos_reportados', entity_id: r.id,
        details: { cambio: 'pago_reportado_cerrado_solo', monto: r.monto, operacion: op, motivo } })
    }
    if (n) log('VOUCHERS cerrados porque el pago ya está en caja:', n)
    return n
  }
  return { devolverChats, cerrarYaCobrados }
}

module.exports = { crear, tocaVolver, horasDe, HORAS_POR_DEFECTO }
