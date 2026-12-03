# Segunda tanda de arreglos hallados al verificar el manual (1 dic 2026)
import io, os
R = r'C:\Claude\Projects\Sistema CRM\crm'
def edita(ruta, cambios):
    p = os.path.join(R, ruta); b = open(p, 'rb').read(); crlf = b'\r\n' in b[:4000]; s = b.decode('utf-8').replace('\r\n', '\n')
    for a, c in cambios:
        n = s.count(a)
        if n != 1: raise SystemExit(f'{ruta}: {n} coincidencias de: {a[:90]}')
        s = s.replace(a, c)
    open(p, 'wb').write((s.replace('\n', '\r\n') if crlf else s).encode('utf-8')); print('ok', ruta, len(cambios))

edita(r'agente\index.js', [
 # a) el pase vuelve a preguntar lo que quedó EN PROCESO
 (".eq('date', hoy).in('status', ['pendiente', 'en_proceso']).is('answered_at', null).neq('cancelada', true)\n      // el pase de la MAÑANA",
  ".eq('date', hoy).in('status', ['pendiente', 'en_proceso']).or('answered_at.is.null,status.eq.en_proceso').neq('cancelada', true)\n      // el pase de la MAÑANA"),
 ("update({ ask_index: tk.ask_index, asked_at: new Date().toISOString(), reminded_at: null }).eq('id', tk.id)",
  "update({ ask_index: tk.ask_index, asked_at: new Date().toISOString(), reminded_at: null, answered_at: null }).eq('id', tk.id)   // lo EN PROCESO se vuelve a preguntar"),
 # c) ¿algo extra? solo a quien ya contestó su lista, y nunca después del cierre
 ("    if ((await ajuste('sec_feedback', '1')) !== '0' && hhmm >= hfeed) {",
  "    if ((await ajuste('sec_feedback', '1')) !== '0' && hhmm >= hfeed && hhmm < String(await ajuste('hora_resumen_sec', '18:00')).slice(0, 5)) {"),
 ("from('secretary_tasks').select('secretary_id').eq('date', hoy).neq('cancelada', true)\n      const secConTareas = new Set((fdTasks || []).map(t => t.secretary_id))",
  "from('secretary_tasks').select('secretary_id, status, asked_at, answered_at, answer').eq('date', hoy).neq('cancelada', true)\n      const secConTareas = new Set((fdTasks || []).map(t => t.secretary_id))\n      // con la lista de la tarde sin contestar no se pregunta: su respuesta se leería como la de esas tareas\n      const conListaAbierta = new Set((fdTasks || []).filter(t => ['pendiente', 'en_proceso'].includes(t.status) && t.asked_at && !t.answered_at && !String(t.answer || '').startsWith(AUN_NO)).map(t => t.secretary_id))"),
 ("        if (!secConTareas.has(sec.id)) continue\n        if (sec.feedback_asked === hoy) continue",
  "        if (!secConTareas.has(sec.id) || conListaAbierta.has(sec.id)) continue\n        if (sec.feedback_asked === hoy) continue"),
 # c2) si ya dijo "todavía no" de todo y contesta el "¿algo extra?", eso es lo que contesta
 ("  if (!abiertas || !abiertas.length) {\n    // ya contestó su lista y ahora avisa un cambio",
  "  // ¿contesta el \"¿algo extra?\"? Vale también si de su lista ya dijo \"todavía no\" a todo (no es una lista sin contestar)\n  const soloFalta = !!(abiertas && abiertas.length) && abiertas.every(x => String(x.answer || '').startsWith(AUN_NO))\n  const esperaExtra = sec.feedback_asked === hoy && sec.feedback_done !== hoy\n  const esDelExtra = soloFalta && esperaExtra && !/\\d/.test(texto) && !corta\n  if (!abiertas || !abiertas.length || esDelExtra) {\n    // ya contestó su lista y ahora avisa un cambio"),
 ("    const dichas = await preguntadasDe(sec.id, hoy)\n    if (dichas.length) {\n      const todas",
  "    const dichas = esDelExtra ? [] : await preguntadasDe(sec.id, hoy)\n    if (dichas.length) {\n      const todas"),
 # d) "ok", "ya", "sí", "gracias" sueltos nunca cierran, conteste o no la IA
 ("  // CIERRE CON IA (28 nov 2026, A4): entiende la respuesta como la escribe la persona.\n",
  "  // cortesía suelta (\"ok\", \"ya\", \"sí\", \"gracias\", 👍): no cierra nada, esté o no la IA\n  if (/^\\s*(ok|oki+|okey|okay|ya|s[ií]|gracias|muchas gracias|dale|bien|vale|👍|🙌|👌|🙏)[\\s.!👍🙌👌🙏]*$/iu.test(String(texto || ''))) {\n    if (!soloFalta) await enviar(jid, '🤔 ' + nombre + ', ¿cuáles terminaste? Respóndeme *LISTO* si fue todo, o los números (ej: *1 y 3*).', { tipo: 'secretaria', interno: true })\n    return\n  }\n  // CIERRE CON IA (28 nov 2026, A4): entiende la respuesta como la escribe la persona.\n"),
 # b) "2 listo" de algo que ya había contestado (en pausa, en proceso) aunque quede otra abierta
 ("  const { hechas, faltan, ambiguo } = leerChecklist(texto, abiertas)\n  const ahora = new Date().toISOString()\n  if (ambiguo) {",
  "  const yaDichas = corta && /\\d/.test(texto) ? (await preguntadasDe(sec.id, hoy)).filter(x => x.ask_index && !abiertas.some(a => a.id === x.id)) : []\n  const leido = leerChecklist(texto, [...abiertas, ...yaDichas])\n  const { hechas, ambiguo } = leido, faltan = leido.faltan.filter(x => abiertas.some(a => a.id === x.id))\n  const ahora = new Date().toISOString()\n  if (ambiguo) {"),
 ("  for (const x of hechas) await supabase.from('secretary_tasks').update({ status: 'hecha', answered_at: ahora, answer: String(texto).slice(0, 300) }).eq('id', x.id)\n  // lo que falta",
  "  for (const x of hechas) await supabase.from('secretary_tasks').update({ status: 'hecha', answered_at: ahora, answer: String(texto).slice(0, 300), motivo: null, reanudar_el: null }).eq('id', x.id)\n  // lo que falta"),
 ("    const resumen = (hechas.length === abiertas.length ? 'todo tu checklist quedó al día'",
  "    const resumen = (abiertas.every(a => hechas.some(h => h.id === a.id)) ? 'todo tu checklist quedó al día'"),
 # e) tras el aviso de 30 min, lo que suena a respuesta va a las tareas aunque diga "cliente" o "lote"
 ("async function esperaRespuestaCorta(phone) {",
  "// ¿le avisé de una tarea en las últimas 3 horas y esto suena a que cuenta cómo le fue?\nconst SUENA_A_RESPUESTA = /\\b(ya|termin|list[oa]|hice|hech[oa]|llam[eé]|habl[eé]|envi[eé]|mand[eé]|qued[oó]|quedamos|fui|entregu|cobr[eé]|complet|avanc|falta|no pude|no contest|no atiende|todav[ií]a|en pausa|posterg|reprogram|p[aá]sal[ao]|cancel)/i\nasync function contestaAviso(phone, texto) {\n  if (/\\?/.test(texto) || !SUENA_A_RESPUESTA.test(String(texto || ''))) return false\n  const sec = await fichaPorTelefono(phone)\n  if (!sec) return false\n  return (await avisadasDe(sec.id, secHoy())).some(x => Date.now() - new Date(x.notified_at).getTime() < 3 * 3600e3)\n}\nasync function esperaRespuestaCorta(phone) {"),
 ("|| (respuestaCorta(t) && await esperaRespuestaCorta(phone)))) {\n    log('TG: ' + phone + ' responde su pase",
  "|| (respuestaCorta(t) && await esperaRespuestaCorta(phone)) || await contestaAviso(phone, t))) {\n    log('TG: ' + phone + ' responde su pase"),
 # f) el vendedor (rol asesor) solo recibe sus avisos: no consulta clientes, lotes vendidos ni prospectos de otros
 ("  // Saludo o \"menú\": TODOS (también las secretarias) ven la lista de comandos.\n",
  "  // 1 dic 2026: el vendedor (rol asesor) ve solo lo suyo, también aquí. Sin este candado podía pedir\n  // \"cliente X\" (DNI y saldo) o \"llamadas\" (celulares de los prospectos de todos).\n  if (!esGerencia && await esSoloVendedor(phone)) {\n    await TG.tgEnviar(chatId, '🏷️ Por aquí te llegan tus avisos: prospectos asignados, recordatorios y tu saludo de la mañana.\\n\\nTus prospectos, los lotes con su precio y tu meta están en ' + (process.env.PANEL_URL || 'https://panel.urbisgroupinmobiliaria.com') + '/vendedores\\n\\n🔌 */desvincular* para dejar de recibir avisos aquí.')\n    return\n  }\n\n  // Saludo o \"menú\": TODOS (también las secretarias) ven la lista de comandos.\n"),
 ("// GRUPOS (28 nov 2026): en un grupo el bot solo atiende /grupo y los avisos de servicio.\n//   /grupo   ",
  "// ¿este número es SOLO de un vendedor? (usuario con rol asesor y sin ficha en Tareas del equipo)\nasync function esSoloVendedor(phone) {\n  if (await fichaPorTelefono(phone)) return false\n  const p9 = soloDig(phone).slice(-9)\n  if (p9.length < 9) return false\n  const { data } = await supabase.from('profiles').select('role, phone, firma_phone, active').or(`phone.ilike.*${p9}*,firma_phone.ilike.*${p9}*`).limit(10)\n  const act = (data || []).filter(x => x.active !== false)\n  return act.length > 0 && act.every(x => x.role === 'asesor')\n}\n\n// GRUPOS (28 nov 2026): en un grupo el bot solo atiende /grupo y los avisos de servicio.\n//   /grupo   "),
])

edita(r'src\pages\Secretarias.jsx', [
 # i) quien está marcado 👔 ve la agenda de los otros 👔 (lo privado lo sigue filtrando la base)
 ("    if (misAccesos.length) return misAccesos.includes(s.id)\n    return s.tipo !== 'gerencia'",
  "    if (misAccesos.length) return misAccesos.includes(s.id)\n    return s.tipo !== 'gerencia' || mia?.tipo === 'gerencia'"),
 # g) el % y el Excel, solo del mes que se mira (se cargan 7 días a cada lado para la vista de semana)
 ("    const ts = tareas.filter(t => t.secretary_id === sid && !t.cancelada && (t.date < hoy",
  "    const ts = tareas.filter(t => t.secretary_id === sid && !t.cancelada && String(t.date || '').slice(0, 7) === mes && (t.date < hoy"),
 ("const filas = tareas.filter(t => !t.cancelada && filtroSec(t)).sort(",
  "const filas = tareas.filter(t => !t.cancelada && String(t.date || '').slice(0, 7) === mes && filtroSec(t)).sort("),
 # h) mover, reasignar y editar quedan en el historial
 ("    await supabase.from('secretary_tasks').update(upd).eq('id', mover.id)\n    setMover(null); cargar()",
  "    const antesM = tareas.find(x => x.id === mover.id) || bandeja.find(x => x.id === mover.id)\n    const { error } = await supabase.from('secretary_tasks').update(upd).eq('id', mover.id)\n    if (error) { await avisar('ERROR: ' + error.message, { tono: 'error' }); return }\n    await nota({ id: mover.id }, 'Movida' + (antesM?.date ? ' del ' + ddmm(antesM.date) : '') + ' al ' + ddmm(mover.date) + (mover.time ? ' ' + mover.time : ''), 'sistema')\n    setMover(null); cargar()"),
 ("  const reasignar = async (t, sid) => { if (sid) await supabase.from('secretary_tasks').update({ secretary_id: sid }).eq('id', t.id); setReasig(null); cargar() }",
  "  const reasignar = async (t, sid) => {\n    if (sid) {\n      const { error } = await supabase.from('secretary_tasks').update({ secretary_id: sid }).eq('id', t.id)\n      if (error) { await avisar('ERROR: ' + error.message, { tono: 'error' }); return }\n      const de = s => (secs.find(x => x.id === s)?.full_name || '?').split(' ')[0]\n      await nota(t, 'Pasó de ' + de(t.secretary_id) + ' a ' + de(sid), 'sistema')\n    }\n    setReasig(null); cargar()\n  }"),
 ("    if (ahora && ahora !== antes) await nota({ id }, ahora)\n    setEditT(null); cargar()",
  "    if (ahora && ahora !== antes) await nota({ id }, ahora)\n    const o = tareas.find(x => x.id === id) || bandeja.find(x => x.id === id)\n    const cambios = o ? [o.title !== upd.title && 'título: «' + o.title + '» → «' + upd.title + '»', String(o.time || '').slice(0, 5) !== String(upd.time || '').slice(0, 5) && 'hora: ' + (String(o.time || '').slice(0, 5) || 'sin hora') + ' → ' + (upd.time || 'sin hora'), upd.visibilidad && (o.visibilidad || 'equipo') !== upd.visibilidad && 'privacidad: ' + (o.visibilidad || 'equipo') + ' → ' + upd.visibilidad].filter(Boolean) : []\n    if (cambios.length) await nota({ id }, 'Editada · ' + cambios.join(' · '), 'sistema')\n    setEditT(null); cargar()"),
])
