// AVISOS DE FIRMA DE GASTOS (sql/135, 9 oct 2026)
//
// Pedido del dueño: "que le alerte a su Telegram cada vez que se solicita el gasto, y
// a los dos —quien solicita y la socia— al WhatsApp y al Telegram, que tienen un
// pendiente de firma; cada 4 horas, sea cual sea la hora".
// Decisiones: a los DOS desde que se registra la solicitud (la socia con la nota
// "primero firma X, después te toca": la base no la deja aprobar antes, sql/74); y el
// recordatorio es UN mensaje por persona con todo lo que tiene por firmar.
//
//  1. Solicitud nueva → a quien la pide ("para tu firma") y a los socios del proyecto
//     si el proyecto exige su firma (projects.expense_approval).
//  2. Quien pidió ya firmó → a los socios: "ya puedes firmar".
//  3. Recordatorio a cada persona que sigue con algo por firmar: un resumen con todas sus
//     solicitudes. El reloj es por persona (profiles.firma_aviso_at): un aviso inmediato
//     también lo reinicia.
//  4. (10 oct) Aprobada y sin pagar: el mismo recordatorio le dice a la socia que le
//     falta pagar y subir el voucher (sql/101), hasta que lo suba.
// Se deja de avisar cuando firma o paga, cuando la solicitud se rechaza o cuando deja
// de estar "solicitado".
//  5. (5 nov, sql/183) FIRMA EN PAPEL: una firma que va a mano no lleva aviso ni código
//     (pedido del dueño: José firma en papel "hasta que se adapte"). Si la de la
//     izquierda va en papel, la socia espera a que suban la hoja y recién ahí le llega
//     "ya puedes firmar"; si la aprobación va en papel, a la socia no se le pide firmar.
//
// 19 dic 2026 — MÁS INSISTENTE (pedido del dueño: "que sea incisivo por Telegram y, si se
// puede, que por WhatsApp le llegue que se registró un gasto y debe firmar; más que todo
// para Yomaira"). La socia tenía 23 gastos sin firmar desde el 30/11 y los avisos le
// llegaban por Telegram cada 4 h; el WhatsApp figuraba "enviado" pero no le llegaba nunca:
// el 960 es la API oficial y fuera de las 24 h solo deja mandar PLANTILLAS.
//  6. Ritmo: cada 2 h de 7 a 22 h (Lima) si algo que le toca lleva más de 24 h; de noche,
//     o si todo es reciente, cada 4 h como antes. El mensaje dice cuánto suman, desde
//     cuándo espera el más antiguo, va agrupado por proyecto y trae el botón "FIRMAR AHORA".
//  7. WhatsApp (solo a socios, por la plantilla urbis_aviso_firma_gasto): con cada gasto
//     que ya le toca firmar (como mucho uno cada 20 min) y un resumen a las 9 y a las 17 h.
//     En modo API ya no se manda el texto libre por WhatsApp: no llegaba y mentía "✔".
//  8. Resumen diario a las 9 h, por Telegram, al administrador y a quien pidió cada gasto:
//     lo que lleva más de 24 h esperando a la socia.
//
// planificar() decide qué mandar sin tocar nada (se prueba aparte); tick() lee, manda
// y anota. Lo que ya salió por WhatsApp o en el resumen diario se lee de
// scheduled_messages (tipos aviso_firma_wsp, aviso_firma_wsp_resumen, aviso_firma_escala).

const { PLANTILLA_FIRMA } = require('./plantillas_cobranza')

const CADA_MS = 4 * 3600 * 1000            // recordatorio de siempre (de noche, o si nada lleva más de 24 h)
const CADA_URGENTE_MS = 2 * 3600 * 1000    // de día, cuando algo que le toca lleva más de 24 h
const URGENTE_MS = 24 * 3600 * 1000
const DIA_DESDE = 7, DIA_HASTA = 22        // "de día", en horas de Lima
const WSP_ESPACIO_MS = 20 * 60 * 1000      // WhatsApp de gasto nuevo: como mucho uno cada 20 min por persona
const WSP_RESUMEN_HORAS = [9, 17]          // resúmenes por WhatsApp (hora de Lima)
const ESCALA_HORAS = [9]                   // resumen a quien pidió y al administrador
const VENTANA_TURNO_MS = 4 * 3600 * 1000   // si el agente estuvo caído, el turno se recupera dentro de 4 h
const LIMA_MS = 5 * 3600 * 1000            // Perú: UTC-5 todo el año
const MAX_LINEAS = 25                      // Telegram corta en 4096 caracteres
const TIPOS_WSP = ['aviso_firma_wsp', 'aviso_firma_wsp_resumen']
const TIPO_ESCALA = 'aviso_firma_escala'

const dig = t => String(t || '').replace(/\D/g, '')
const de9 = t => dig(t).slice(-9)
// el celular al que van los avisos: el de avisos (profiles.phone) y, si está vacío o
// incompleto, el celular para firmar (firma_phone, sql/86), que es el suyo y donde ya le
// llegan los códigos. 9 dígitos del Perú → con 51 adelante. (10 oct: Yomaira no tenía
// celular de avisos y no le llegaba nada.)
const celularDe = p => {
  for (const t of [p?.phone, p?.firma_phone]) {
    let d = dig(t)
    if (d.length === 9 && d.startsWith('9')) d = '51' + d
    if (d.length >= 11) return d
  }
  return ''
}
const sol = g => g.request_number ? 'SOL-' + String(g.request_number).padStart(5, '0') : 'solicitud'
const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const primerNombre = s => String(s || '').trim().split(/\s+/)[0] || ''
const recortar = (s, n) => { s = String(s || '-').trim() || '-'; return s.length > n ? s.slice(0, n - 1) + '…' : s }
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)
const haceCuanto = (desde, ahora) => {
  const h = Math.floor((ahora - new Date(desde).getTime()) / 3600000)
  return h < 1 ? 'hace menos de 1 hora' : h < 48 ? 'hace ' + h + ' h' : 'hace ' + Math.floor(h / 24) + ' días'
}
const horaLima = ahora => new Date(ahora - LIMA_MS).getUTCHours()
const deDia = ahora => { const h = horaLima(ahora); return h >= DIA_DESDE && h < DIA_HASTA }
const inicioDiaLima = ahora => { const d = new Date(ahora - LIMA_MS); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + LIMA_MS }
// el turno (9 h, 17 h…) que está corriendo ahora: su inicio en ms, o null si no hay ninguno
function turnoVigente(ahora, horas) {
  const base = inicioDiaLima(ahora)
  for (const h of [...horas].sort((a, b) => b - a)) {
    const ini = base + h * 3600000
    if (ahora >= ini && ahora < ini + VENTANA_TURNO_MS) return ini
  }
  return null
}
// desde cuándo espera algo: la firma, desde que se pidió; el pago, desde que se aprobó
const desdeDe = x => new Date(x.paga ? (x.g.approved_at || x.g.created_at) : x.g.created_at).getTime()
const leToca = x => x.paga || x.puede
const botonesDe = (panel, que) => [[{ t: que, url: panel }]]

// el recordatorio de una persona: lo que le toca, agrupado por proyecto, del más viejo al más nuevo
function textoRecordatorio(p, items, ahora, panel, cada) {
  const nombre = primerNombre(p.full_name)
  const listas = items.filter(x => !x.paga && x.puede)
  const esperan = items.filter(x => !x.paga && !x.puede)
  const pagos = items.filter(x => x.paga)
  const toca = items.filter(leToca)
  const masViejo = toca.length ? Math.min(...toca.map(desdeDe)) : null
  const urgente = masViejo !== null && ahora - masViejo > URGENTE_MS
  const suma = arr => arr.reduce((s, x) => s + Number(x.g.amount || 0), 0)

  const cab = []
  const quien = nombre ? nombre + ', ' : ''
  if (listas.length) cab.push((urgente ? '🚨' : '⏰') + ' *' + (quien + plural(listas.length, 'GASTO ESPERA TU FIRMA', 'GASTOS ESPERAN TU FIRMA')).toUpperCase() + '*')
  else if (pagos.length) cab.push((urgente ? '🚨' : '⏰') + ' *' + (quien + plural(pagos.length, 'GASTO APROBADO SIN PAGAR', 'GASTOS APROBADOS SIN PAGAR')).toUpperCase() + '*')
  else cab.push('⏰ *' + (quien + plural(esperan.length, 'GASTO POR FIRMAR', 'GASTOS POR FIRMAR')).toUpperCase() + '*')
  if (listas.length) cab.push('Suman ' + soles(suma(listas)) + ' · el más antiguo espera ' + haceCuanto(Math.min(...listas.map(desdeDe)), ahora))
  if (pagos.length) cab.push((listas.length ? '💸 Además ' : '💸 ') + plural(pagos.length, 'aprobado', 'aprobados') + ' por pagar (' + soles(suma(pagos)) + '): falta pagar y subir el voucher')
  if (esperan.length) {
    const quienes = [...new Set(esperan.map(x => primerNombre(x.espera)).filter(Boolean))].join(', ')
    cab.push('⏳ ' + plural(esperan.length, 'todavía no te toca', 'todavía no te tocan') + ': primero firma ' + (quienes || 'quien la pidió'))
  }

  // por proyecto, empezando por el que tiene lo más viejo
  const grupos = new Map()
  for (const x of items) {
    const k = x.g.project?.name || 'SIN PROYECTO'
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push(x)
  }
  const orden = x => (x.paga ? 1 : x.puede ? 0 : 2)
  const proyectos = [...grupos.entries()]
    .map(([k, arr]) => [k, arr.sort((a, b) => orden(a) - orden(b) || desdeDe(a) - desdeDe(b))])
    .sort((a, b) => Math.min(...a[1].map(desdeDe)) - Math.min(...b[1].map(desdeDe)))
  const lineas = []
  let puestas = 0
  for (const [k, arr] of proyectos) {
    if (puestas >= MAX_LINEAS) break
    lineas.push('', '*' + k + '* (' + arr.length + ' · ' + soles(suma(arr)) + ')')
    for (const x of arr) {
      if (puestas >= MAX_LINEAS) break
      lineas.push('• ' + sol(x.g) + ' · ' + soles(x.g.amount) + ' → ' + recortar(x.g.recipient, 28) + ' · ' +
        (x.paga ? '💸 aprobada ' + haceCuanto(x.g.approved_at || x.g.created_at, ahora)
          : x.puede ? '✍ ' + haceCuanto(x.g.created_at, ahora)
            : '⏳ espera a ' + primerNombre(x.espera) + (x.enPapel ? ' (en papel)' : '')))
      puestas++
    }
  }
  if (items.length > puestas) lineas.push('', '…y ' + (items.length - puestas) + ' más en el panel')

  const horas = Math.round(cada / 3600000)
  const fin = pagos.length && !listas.length ? 'estén pagados' : listas.length && !pagos.length ? 'estén firmados' : 'esté todo al día'
  const pie = '\n\n' + (listas.length ? '👉 Fírmalos aquí: ' : pagos.length ? '👉 Sube el voucher aquí: ' : '👉 Míralos aquí: ') + panel +
    '\n(te lo recuerdo cada ' + horas + ' horas hasta que ' + fin + ')'
  const boton = listas.length ? '✍ FIRMAR AHORA' : pagos.length ? '💸 SUBIR VOUCHER' : '📋 VER MIS GASTOS'
  return { texto: cab.join('\n') + '\n' + lineas.join('\n') + pie, botones: botonesDe(panel, boton) }
}

// gastos: los "solicitado" sin rechazo, con su proyecto { name, expense_approval }
// sociosDe: project_id → [perfil] · perfiles: id → perfil { id, full_name, phone, firma_phone, firma_aviso_at }
// envios: lo que ya salió por WhatsApp o en el resumen diario, de scheduled_messages:
//   [{ tel, tipo, at }] (tel con cualquier formato; at en ms)
// op: { wsp: true si se puede mandar la plantilla de WhatsApp (modo API), admin: celular del administrador }
function planificar({ gastos, sociosDe, perfiles, envios = [] }, ahora, panel, op = {}) {
  const mensajes = []          // Telegram (y WhatsApp de texto libre si no hay API): { userId, tel, texto, botones }
  const wsp = []               // plantilla de WhatsApp: { userId, tel, tipo, params, registro }
  const escala = []            // resumen diario por Telegram: { tel, texto, botones, a }
  const gastosUpd = []         // { id, campos }
  const avisados = new Set()   // a quién se le avisó en esta vuelta (su reloj vuelve a cero)
  const socioIds = new Set()
  for (const arr of sociosDe.values()) for (const s of arr) socioIds.add(s.id)
  const ultimoEnvio = (tel, tipos, desde = 0) => envios.some(e => tipos.includes(e.tipo) && de9(e.tel) === de9(tel) && e.at >= desde)
  // con la firma de la izquierda en papel, la pone a mano quien recibe el dinero (sql/183)
  const nombreSolicitante = g => (g.requester_papel && !g.requester_signed_at ? g.recipient : null)
    || g.requester_name || perfiles.get(g.requester_id)?.full_name || 'quien la pidió'
  const cab = g => (g.project?.name || '') + ' · ' + sol(g) + '\n' + soles(g.amount) + ' → ' + (g.recipient || '-') + (g.description ? '\n' + g.description : '')
  const sinCelular = new Set() // a quién le tocaba un aviso y no tiene celular válido (51 + 9 dígitos)
  const decir = (userId, texto, botones) => {
    const p = perfiles.get(userId)
    if (!p) return false
    const tel = celularDe(p)
    if (!tel) { sinCelular.add(userId); return false }
    mensajes.push({ userId, tel, texto, botones: botones || botonesDe(panel, '✍ FIRMAR AHORA') })
    avisados.add(userId)
    return true
  }
  // la firma de la izquierda falta (digital o en papel); el aviso "para tu firma" es solo
  // para la digital: la de papel se sube con la hoja (sql/183)
  const faltaIzq = g => !g.requester_signed_at && (!!g.requester_id || !!g.requester_papel)
  const falta = g => g.requester_id && !g.requester_signed_at && !g.requester_papel   // la firma DIGITAL de quien la pide
  const socioToca = g => g.project?.expense_approval && !g.approved_at && !g.approval_papel  // la firma (digital) del socio
  // aprobada y sin pagar: la socia paga y sube el voucher (sql/101; pedido del 10 oct)
  const pagoToca = g => g.project?.expense_approval && !!g.approved_at
  const nuevosWsp = new Map()  // socio → gastos que en esta vuelta pasaron a "te toca firmar"
  const tocaWsp = (s, g) => { if (!nuevosWsp.has(s.id)) nuevosWsp.set(s.id, []); nuevosWsp.get(s.id).push(g) }

  for (const g of gastos) {
    const socios = socioToca(g) ? (sociosDe.get(g.project_id) || []) : []
    // 1. solicitud nueva: a los dos
    if (!g.requester_notified_at) {
      // se marca como avisada solo si le llegó a alguien: si a quien le toca no tiene
      // celular válido, se vuelve a intentar en la vuelta siguiente (10 oct: se marcaban
      // "avisadas" sin que nadie recibiera nada)
      const antes = mensajes.length, tocaba = (falta(g) ? 1 : 0) + socios.length
      if (falta(g)) decir(g.requester_id, '✍ *SOLICITUD DE GASTO PARA TU FIRMA*\n' + cab(g) + '\n\nFírmala aquí: ' + panel + '\n(te lo recuerdo hasta que la firmes)')
      for (const s of socios) {
        if (faltaIzq(g)) {
          decir(s.id, '📝 *SOLICITUD DE GASTO — PENDIENTE DE TU FIRMA*\n' + cab(g) + '\n\nPrimero la firma ' + nombreSolicitante(g)
            + (g.requester_papel ? ' a mano (en papel); apenas suban la hoja firmada' : '; apenas firme') + ' te aviso para que la apruebes. ' + panel,
          botonesDe(panel, '📋 VER EL GASTO'))
        } else if (decir(s.id, '✍ *SOLICITUD DE GASTO POR APROBAR*\n' + cab(g) + (g.requester_name ? '\nYa la firmó ' + g.requester_name : '') + '\n\nRevísala y fírmala aquí: ' + panel)) tocaWsp(s, g)
      }
      if (tocaba && mensajes.length === antes) continue
      const campos = { requester_notified_at: new Date(ahora).toISOString() }
      if (socios.length && !faltaIzq(g)) campos.approval_notified_at = campos.requester_notified_at   // ya se le dijo "puedes firmar"
      gastosUpd.push({ id: g.id, campos })
      continue
    }
    // 2. quien la pidió ya firmó (en el panel o con la hoja en papel): a los socios, "ya puedes firmar"
    if (socioToca(g) && !faltaIzq(g) && !g.approval_notified_at) {
      const antes = mensajes.length
      for (const s of socios) {
        if (decir(s.id, '✍ *YA PUEDES FIRMAR — SOLICITUD DE GASTO*\n' + cab(g) + '\nYa la firmó ' + nombreSolicitante(g) + '.\n\nRevísala y fírmala aquí: ' + panel)) tocaWsp(s, g)
      }
      if (!socios.length || mensajes.length > antes) gastosUpd.push({ id: g.id, campos: { approval_notified_at: new Date(ahora).toISOString() } })
    }
  }

  // lo pendiente de cada persona (firmas, y para la socia también los gastos aprobados que falta pagar)
  const pend = new Map()   // userId → [{ g, puede, espera, enPapel, paga }]
  const sumar = (uid, item) => { if (!pend.has(uid)) pend.set(uid, []); pend.get(uid).push(item) }
  for (const g of gastos) {
    if (falta(g)) sumar(g.requester_id, { g, puede: true })
    if (socioToca(g)) for (const s of (sociosDe.get(g.project_id) || [])) sumar(s.id, { g, puede: !faltaIzq(g), espera: faltaIzq(g) ? nombreSolicitante(g) : null, enPapel: !!g.requester_papel })
    if (pagoToca(g)) for (const s of (sociosDe.get(g.project_id) || [])) if (s.id !== g.requester_id) sumar(s.id, { g, paga: true })
  }
  const totalDe = uid => {
    const toca = (pend.get(uid) || []).filter(leToca)
    return { n: toca.length, monto: toca.reduce((s, x) => s + Number(x.g.amount || 0), 0), items: toca }
  }
  const textoTotal = t => plural(t.n, 'gasto', 'gastos') + ' (' + soles(t.monto) + ')'

  // 3. recordatorio por Telegram: cada 2 h de día si algo que le toca lleva más de 24 h; si no, cada 4 h
  for (const [uid, items] of pend) {
    if (avisados.has(uid)) continue
    const p = perfiles.get(uid)
    if (!p) continue
    const toca = items.filter(leToca)
    const viejo = toca.some(x => ahora - desdeDe(x) > URGENTE_MS)
    const cada = viejo && deDia(ahora) ? CADA_URGENTE_MS : CADA_MS
    const ultimo = p.firma_aviso_at ? new Date(p.firma_aviso_at).getTime() : 0
    if (ahora - ultimo < cada) continue
    const r = textoRecordatorio(p, items, ahora, panel, cada)
    decir(uid, r.texto, r.botones)
  }

  // 7. WhatsApp a los socios, por plantilla (el 960 no deja texto libre fuera de las 24 h)
  if (op.wsp) {
    const quitarPunto = s => String(s).replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').slice(0, 500)
    // a) gasto que le acaba de tocar firmar (como mucho uno cada 20 min por persona)
    for (const [uid, gs] of nuevosWsp) {
      const p = perfiles.get(uid), tel = celularDe(p)
      if (!tel || ultimoEnvio(tel, TIPOS_WSP, ahora - WSP_ESPACIO_MS)) continue
      const t = totalDe(uid)
      const detalle = gs.length === 1
        ? 'hay un gasto nuevo listo para tu firma: ' + sol(gs[0]) + ' de ' + (gs[0].project?.name || 'un proyecto') + ', ' + soles(gs[0].amount) + ' para ' + recortar(gs[0].recipient, 40)
        : 'hay ' + gs.length + ' gastos nuevos listos para tu firma: ' + gs.slice(0, 8).map(g => sol(g) + ' (' + soles(g.amount) + ')').join(', ') + (gs.length > 8 ? ' y ' + (gs.length - 8) + ' más' : '')
      const params = [primerNombre(p.full_name) || 'socia', quitarPunto(detalle), textoTotal(t.n ? t : { n: gs.length, monto: gs.reduce((s, g) => s + Number(g.amount || 0), 0) })]
      wsp.push({ userId: uid, tel, tipo: 'aviso_firma_wsp', params })
    }
    // b) resumen a las 9 y a las 17 h, si le toca algo (firmar o pagar)
    const turno = turnoVigente(ahora, WSP_RESUMEN_HORAS)
    if (turno !== null) {
      for (const uid of socioIds) {
        if (nuevosWsp.has(uid) && wsp.some(w => w.userId === uid)) continue   // ya le llegó uno en esta vuelta
        const p = perfiles.get(uid), tel = celularDe(p)
        const t = totalDe(uid)
        if (!tel || !t.n || ultimoEnvio(tel, ['aviso_firma_wsp_resumen'], turno)) continue
        if (ultimoEnvio(tel, TIPOS_WSP, ahora - WSP_ESPACIO_MS)) continue   // le llegó otro hace menos de 20 min: sale en la vuelta siguiente
        const masViejo = Math.min(...t.items.map(desdeDe))
        const firmas = t.items.filter(x => !x.paga).length, pagos = t.items.filter(x => x.paga).length
        const detalle = 'este es tu resumen de gastos pendientes: ' +
          [firmas && plural(firmas, 'espera tu firma', 'esperan tu firma'), pagos && plural(pagos, 'aprobado falta pagar', 'aprobados faltan pagar')].filter(Boolean).join(' y ') +
          ', y el más antiguo espera ' + haceCuanto(masViejo, ahora)
        wsp.push({ userId: uid, tel, tipo: 'aviso_firma_wsp_resumen', params: [primerNombre(p.full_name) || 'socia', quitarPunto(detalle), textoTotal(t)] })
      }
    }
  }

  // 8. resumen diario (9 h) al administrador y a quien pidió: lo que lleva más de 24 h esperando a la socia
  const turnoEsc = turnoVigente(ahora, ESCALA_HORAS)
  if (turnoEsc !== null) {
    const atrasos = []   // { socio, items }
    for (const uid of socioIds) {
      const items = (pend.get(uid) || []).filter(x => leToca(x) && ahora - desdeDe(x) > URGENTE_MS)
      if (items.length) atrasos.push({ socio: perfiles.get(uid), items })
    }
    if (atrasos.length) {
      const adminTel = dig(op.admin)
      const suma = arr => arr.reduce((s, x) => s + Number(x.g.amount || 0), 0)
      // al administrador: todo, por socia y por proyecto
      if (adminTel && !ultimoEnvio(adminTel, [TIPO_ESCALA], turnoEsc)) {
        const partes = ['📣 *GASTOS QUE ESPERAN A LA SOCIA* (resumen diario)']
        for (const { socio, items } of atrasos) {
          const firmas = items.filter(x => !x.paga), pagos = items.filter(x => x.paga)
          partes.push('')
          if (firmas.length) {
            partes.push('*' + primerNombre(socio?.full_name).toUpperCase() + '*: ' + plural(firmas.length, 'gasto sin firmar', 'gastos sin firmar') + ' (' + soles(suma(firmas)) + '), el más antiguo ' + haceCuanto(Math.min(...firmas.map(desdeDe)), ahora))
            const porProy = new Map()
            for (const x of firmas) { const k = x.g.project?.name || 'SIN PROYECTO'; porProy.set(k, [...(porProy.get(k) || []), x]) }
            for (const [k, arr] of porProy) partes.push('   · ' + k + ': ' + arr.length + ' · ' + soles(suma(arr)))
          }
          if (pagos.length) partes.push((firmas.length ? '   💸 ' : '*' + primerNombre(socio?.full_name).toUpperCase() + '*: 💸 ') + plural(pagos.length, 'aprobado sin pagar', 'aprobados sin pagar') + ' (' + soles(suma(pagos)) + ')')
        }
        partes.push('', 'Ya se le recuerda cada 2 h por Telegram y 2 veces al día por WhatsApp.', panel)
        escala.push({ tel: adminTel, texto: partes.join('\n'), botones: botonesDe(panel, '📋 VER GASTOS'), a: 'administrador' })
      }
      // a quien pidió: solo lo suyo
      const porPidio = new Map()
      for (const { socio, items } of atrasos) for (const x of items) {
        const rid = x.g.requester_id
        if (!rid || socioIds.has(rid)) continue
        if (!porPidio.has(rid)) porPidio.set(rid, [])
        porPidio.get(rid).push({ ...x, socio })
      }
      for (const [rid, items] of porPidio) {
        const p = perfiles.get(rid), tel = celularDe(p)
        if (!tel || (adminTel && de9(tel) === de9(adminTel)) || ultimoEnvio(tel, [TIPO_ESCALA], turnoEsc)) continue
        const socias = [...new Set(items.map(x => primerNombre(x.socio?.full_name).toUpperCase()).filter(Boolean))].join(' y ') || 'LA SOCIA'
        const firmas = items.filter(x => !x.paga), pagos = items.filter(x => x.paga)
        const lineas = [...firmas, ...pagos].sort((a, b) => desdeDe(a) - desdeDe(b)).slice(0, 15)
          .map(x => '• ' + sol(x.g) + ' · ' + (x.g.project?.name || '') + ' · ' + soles(x.g.amount) + ' · ' + (x.paga ? '💸 aprobada, sin pagar' : '✍ sin firmar') + ' ' + haceCuanto(desdeDe(x), ahora))
        const texto = '📣 *TUS GASTOS SIGUEN ESPERANDO A ' + socias + '*\n' +
          [firmas.length && plural(firmas.length, 'sin su firma', 'sin su firma') + ' (' + soles(suma(firmas)) + ')', pagos.length && plural(pagos.length, 'aprobado sin pagar', 'aprobados sin pagar') + ' (' + soles(suma(pagos)) + ')'].filter(Boolean).join(' · ') +
          '\n\n' + lineas.join('\n') + (items.length > lineas.length ? '\n…y ' + (items.length - lineas.length) + ' más' : '') +
          '\n\n(Resumen diario de las 9 h. A ' + socias + ' ya se le recuerda cada 2 h.) ' + panel
        escala.push({ tel, texto, botones: botonesDe(panel, '📋 VER GASTOS'), a: p?.full_name || tel })
      }
    }
  }

  return { mensajes, wsp, escala, gastosUpd, avisados, sinCelular }
}

// enviarPlantillaWsp(tel, nombre, params, { tipo, registro }) → { ok, error }: solo en
// modo API (index.js); sin él, el WhatsApp sale como antes, en texto libre.
function crearAvisosFirma({ supabase, enviar, enviarPlantillaWsp = null, admin = () => '', log = () => {}, panel }) {
  const PANEL = panel || ((process.env.PANEL_URL || 'https://panel.urbisgroupinmobiliaria.com') + '/gastos')
  let avisoFalta = false
  const sinCelularVisto = new Set()
  const intentado = new Map()          // tel9|tipo → ms: lo que se intentó y no dejó rastro en la base (sin Telegram)
  let plantillaFallaVista = ''

  async function tick() {
    const COLS = 'id, request_number, amount, recipient, description, requester_id, requester_name, requester_signed_at, approved_at, project_id, created_at, requester_notified_at, approval_notified_at, project:projects(name, expense_approval)'
    const leer = cols => supabase.from('expenses').select(cols).eq('status', 'solicitado').is('rejected_at', null).limit(300)
    // con la firma en papel (sql/183); si ese SQL todavía no está, como antes (todo digital)
    let { data: gastos, error } = await leer(COLS + ', requester_papel, approval_papel')
    if (error && /requester_papel|approval_papel/i.test(error.message || '')) ({ data: gastos, error } = await leer(COLS))
    if (error) { if (!avisoFalta) { log('AVISOS DE FIRMA:', error.message); avisoFalta = true } return }
    if (!gastos?.length) return
    const proyectos = [...new Set(gastos.filter(g => g.project?.expense_approval).map(g => g.project_id))]
    const { data: asig } = proyectos.length
      ? await supabase.from('project_assignments').select('user_id, project_id').in('project_id', proyectos)
      : { data: [] }
    const ids = [...new Set([...(asig || []).map(a => a.user_id), ...gastos.map(g => g.requester_id).filter(Boolean)])]
    const { data: perf, error: e2 } = ids.length
      ? await supabase.from('profiles').select('id, full_name, phone, firma_phone, role, active, firma_aviso_at').in('id', ids)
      : { data: [] }
    if (e2) { if (!avisoFalta) { log('AVISOS DE FIRMA (¿falta sql/135?):', e2.message); avisoFalta = true } return }
    const perfiles = new Map((perf || []).map(p => [p.id, p]))
    const sociosDe = new Map()
    for (const a of (asig || [])) {
      const p = perfiles.get(a.user_id)
      if (!p || p.role !== 'socio' || p.active === false) continue
      if (!sociosDe.has(a.project_id)) sociosDe.set(a.project_id, [])
      sociosDe.get(a.project_id).push(p)
    }
    // lo que ya salió por WhatsApp o en el resumen diario (últimas 26 h)
    const { data: env } = await supabase.from('scheduled_messages').select('recipient_phone, tipo, created_at')
      .in('tipo', [...TIPOS_WSP, TIPO_ESCALA]).gte('created_at', new Date(Date.now() - 26 * 3600000).toISOString()).limit(500)
    const envios = (env || []).map(e => ({ tel: e.recipient_phone, tipo: e.tipo, at: new Date(e.created_at).getTime() }))
    for (const [k, at] of intentado) { const [tel, tipo] = k.split('|'); envios.push({ tel, tipo, at }) }

    const plan = planificar({ gastos, sociosDe, perfiles, envios }, Date.now(), PANEL, { wsp: !!enviarPlantillaWsp, admin: admin() })
    // quien tendría que recibir avisos y no tiene celular válido: se anota una vez
    for (const id of plan.sinCelular) {
      if (sinCelularVisto.has(id)) continue
      sinCelularVisto.add(id)
      const p = perfiles.get(id)
      log('AVISO DE FIRMA ✗ ' + (p?.full_name || id) + ' no tiene celular válido en Usuarios (avisos: ' + (p?.phone || 'vacío') + ' · firma: ' + (p?.firma_phone || 'vacío') + '): no le llega nada hasta corregirlo')
    }
    for (const m of plan.mensajes) {
      const quien = perfiles.get(m.userId)?.full_name || m.userId
      const tg = await enviar(m.tel, m.texto, { tipo: 'aviso_admin', soloTelegram: true, botones: m.botones }).catch(() => false)
      // sin la API (Baileys), el WhatsApp de texto libre sí llega: sale también por ahí
      const wspLibre = enviarPlantillaWsp ? null : await enviar(m.tel, m.texto, { tipo: 'aviso_admin', canal: 'whatsapp' }).catch(() => false)
      log('AVISO DE FIRMA a', quien, '· Telegram', tg ? '✔' : '✗', wspLibre === null ? '' : '· WhatsApp ' + (wspLibre ? '✔' : '✗'))
    }
    for (const w of plan.wsp) {
      const quien = perfiles.get(w.userId)?.full_name || w.userId
      intentado.set(de9(w.tel) + '|' + w.tipo, Date.now())
      const registro = (w.tipo === 'aviso_firma_wsp_resumen' ? '[WhatsApp · resumen] ' : '[WhatsApp · gasto nuevo] ') + 'Hola ' + w.params[0] + ', ' + w.params[1] + '. En total: ' + w.params[2]
      const r = await enviarPlantillaWsp(w.tel, PLANTILLA_FIRMA.nombre, w.params, { tipo: w.tipo, registro }).catch(e => ({ ok: false, error: String(e.message || e) }))
      if (r.ok) log('AVISO DE FIRMA por WhatsApp (plantilla) a', quien, '✔')
      else if (plantillaFallaVista !== String(r.error).slice(0, 60)) {
        plantillaFallaVista = String(r.error).slice(0, 60)
        log('AVISO DE FIRMA por WhatsApp a', quien, '✗', String(r.error || '').slice(0, 200), '(¿la plantilla ' + PLANTILLA_FIRMA.nombre + ' ya está aprobada? node cobranza_meta.js plantillas)')
      }
    }
    for (const e of plan.escala) {
      intentado.set(de9(e.tel) + '|' + TIPO_ESCALA, Date.now())
      const ok = await enviar(e.tel, e.texto, { tipo: TIPO_ESCALA, soloTelegram: true, botones: e.botones }).catch(() => false)
      log('RESUMEN DIARIO DE FIRMAS a', e.a, '· Telegram', ok ? '✔' : '✗')
    }
    for (const u of plan.gastosUpd) await supabase.from('expenses').update(u.campos).eq('id', u.id)
    if (plan.avisados.size) await supabase.from('profiles').update({ firma_aviso_at: new Date().toISOString() }).in('id', [...plan.avisados])
    // lo intentado sin rastro se olvida a las 26 h
    for (const [k, at] of intentado) if (Date.now() - at > 26 * 3600000) intentado.delete(k)
  }

  return { tick }
}

module.exports = { crearAvisosFirma, planificar, textoRecordatorio, turnoVigente, CADA_MS, CADA_URGENTE_MS }
