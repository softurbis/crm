// Prueba manejarSecretaria y el pase de lista REALES contra la base inventada (IA apagada)
const fs = require('fs')
const { createClient } = require(require.resolve('@supabase/supabase-js', { paths: ['C:/Claude/Projects/Sistema CRM/crm'] }))
const supabase = createClient('http://localhost:8790', 'anon', { auth: { persistSession: false, autoRefreshToken: false } })
const src = fs.readFileSync('C:/Claude/Projects/Sistema CRM/crm/agente/index.js', 'utf8').replace(/\r\n/g, '\n')
function sacar(nombre) {
  const m = new RegExp('^(async function ' + nombre + '[(]|function ' + nombre + '[(]|const ' + nombre + ' *=|let ' + nombre + ' *=)', 'm').exec(src)
  if (!m) throw new Error('no encontré ' + nombre)
  const i = m.index, fl = src.indexOf('\n', i), pri = src.slice(i, fl)
  if ((pri.match(/[{([]/g) || []).length === (pri.match(/[})\]]/g) || []).length || /^const SUENA/.test(pri)) return pri
  const fin = src.slice(fl).search(/\n[}\])]+\n/), c = src.slice(fl + fin).match(/^\n[}\])]+\n/)[0]
  return pri + src.slice(fl, fl + fin) + c
}
const falt = []
const N = ['SEC_TZ', 'secHoy', 'secHora', 'secDow', 'soloDig', 'diasHabilesDesde', 'resaltada', 'DSEM', 'diaCorto', 'masDias', 'ddmmE', 'fmtFechaEs', 'AUN_NO', 'seccionDe', 'secTpl', 'ajuste', 'fichaPorTelefono', 'visorDe', 'puedeVerTarea', 'bloqueadasDe', '_recursos', 'nombreRecurso', 'CK_SI', 'CK_NO', 'CK_CORTA', 'leerChecklist', 'respuestaCorta', 'avisadasDe', 'preguntadasDe', 'SUENA_A_RESPUESTA', 'contestaAviso', 'esperaRespuestaCorta', 'tieneChecklistAbierto', 'feedbackPendiente', 'pareceConsulta', 'empiezaConComando', 'parseFechaHora', 'slotDeHora', 'extraerExtra', 'pideAnotar', 'manejarSecretaria', 'secretariaTick', 'esSoloVendedor', 'ABIERTOS_L', 'GRUPOS_TG', 'VISOR_GRUPO', 'notaPrivadas', 'desdeLima']
const extra = [...src.matchAll(/^const (CK_[A-Z_]+|PALABRAS?_[A-Z_]+|MESES_[A-Z]+|DIAS_[A-Z]+|NUM[A-Z_]*|DIA_[A-Z]+) =/gm)].map(x => x[1])
const cod = [...new Set([...extra, ...N])].map(n => { try { return sacar(n) } catch (e) { falt.push(n); return '' } }).join('\n\n')
console.log('faltan', falt)
const R = Date; let T = 0; class F extends R { constructor(...a) { if (a.length) super(...a); else super(T) } static now() { return T } }
const out = []; const enviar = async (p, t) => { out.push(t); return true }
const f = new Function('supabase', 'ADMIN', 'TGREG', 'TG', 'enviar', 'aGrupo', 'estaEnGrupo', 'grupoTg', 'log', 'flag', 'brain', 'setAjuste', 'arrastrarTareas', 'vencerReservas', 'subidasDelDia', 'aplicarAusencias', 'avisarAsignaciones', 'SEG_IA', 'Date', 'cierreConIA', 'puedeQA', 'atenderInterno', 'resumenManana', 'avisarReservasPorVencer', 'comercialDelDia', 'enviarSemanal', cod + '\nreturn { manejarSecretaria, secretariaTick, contestaAviso, esSoloVendedor }')
const no = async () => false
const X = f(supabase, '51999000001', null, { activo: () => true }, enviar, async () => null, no, async () => null, (...a) => { if (/tick|ERROR/i.test(String(a[0]))) console.log('[log]', ...a) }, async () => true, async () => '', async (k, v) => { await supabase.from('bot_settings').upsert({ key: k, value: v }, { onConflict: 'key' }) }, no, no, no, no, no, { activa: () => false }, F, no, no, no, no, no, no, no)
const post = (u, b) => fetch('http://localhost:8790' + u, { method: 'POST', body: JSON.stringify(b || {}) })
const H = '2026-12-02', L = '51999000111'; const t = h => { T = R.parse(H + 'T' + h + ':05-05:00') }
const pon = (k, v) => supabase.from('bot_settings').upsert({ key: k, value: v }, { onConflict: 'key' })
const tarea = async s => (await supabase.from('secretary_tasks').select('*').eq('date', H).ilike('title', s + '%')).data[0]
const ok = (c, m) => console.log((c ? 'BIEN ' : 'MAL  ') + m)
async function limpio() {
  await post('/__reinicia', { ahora: H + 'T11:00:00-05:00' })
  await supabase.from('secretary_tasks').update({ status: 'pendiente', answered_at: null, motivo: null, ask_index: null, asked_at: null, answer: null, notified_at: null, avance_hecho: null }).eq('date', H).neq('category', 'extra')
  for (const [k, v] of [['sec_saludo', H], ['sep_aviso_fecha', H], ['sec_arrastre_fecha', H], ['sec_aviso_hora', '0'], ['sec_recordatorio', '0'], ['sec_ci_11:00', ''], ['sec_ci_16:30', '']]) await pon(k, v)
  out.length = 0
}
const di = async x => { out.length = 0; await X.manejarSecretaria(L, L, x); return out.join(' | ') }
const deLucia = () => out.find(x => /LUCÍA/.test(x)) || ''
;(async () => {
  await limpio(); t('11:00'); await X.secretariaTick(); console.log(deLucia().replace(/\n+/g, ' / ').slice(0, 260))
  await di('1 todavía no'); const a = await tarea('LLAMAR A LA SRA'), b = await tarea('ENVIAR LOS CON'), d = await tarea('COLOCAR')
  const L3 = [a, b, d]; console.log(L3.map(x => x.ask_index + ' ' + x.title))
  const dos = L3.find(x => x.ask_index === 2); await supabase.from('secretary_tasks').update({ status: 'pausada', motivo: 'Espera', reanudar_el: '2026-12-04', answered_at: new F().toISOString() }).eq('id', dos.id)
  let r = await di('2 listo'); ok((await supabase.from('secretary_tasks').select('*').eq('id', dos.id)).data[0].status === 'hecha', '"2 listo" con otras abiertas cierra la pausada → ' + r.slice(0, 80))
  r = await di('ok'); const q = (await supabase.from('secretary_tasks').select('*').eq('secretary_id', dos.secretary_id).eq('date', H).eq('status', 'pendiente')).data; ok(/cuáles terminaste/.test(r) && q.length >= 2, '"ok" no cierra → ' + r.slice(0, 60))
  r = await di('ya'); ok(/cuáles terminaste/.test(r), '"ya" no cierra'); r = await di('gracias 🙏'); ok(/cuáles terminaste/.test(r), '"gracias 🙏" no cierra')
  const tres = L3.find(x => x.ask_index === 3); await supabase.from('secretary_tasks').update({ status: 'en_proceso', answered_at: new F().toISOString(), avance_hecho: 4, avance_total: 6 }).eq('id', tres.id)
  out.length = 0; t('16:30'); await X.secretariaTick(); ok(deLucia().includes(tres.title), 'a las 4:30 vuelve a preguntar lo EN PROCESO'); console.log(deLucia().replace(/\n+/g, ' / ').slice(0, 330))
  out.length = 0; t('17:30'); await X.secretariaTick(); ok(!out.some(x => /EXTRA/.test(x) && /LUCÍA/.test(x)), '5:30 con lista abierta: no pregunta "¿algo extra?"')
  r = await di('todavía no'); console.log('   →', r.slice(0, 90)); out.length = 0; t('17:34'); await X.secretariaTick(); ok(out.some(x => /EXTRA/.test(x) && /LUCÍA/.test(x)), 'contestó: ahora sí pregunta "¿algo extra?"')
  r = await di('NO'); ok(/día cerrado/.test(r), '"NO" se toma como respuesta al extra → ' + r.slice(0, 60))
  ok((await supabase.from('secretary_tasks').select('*').eq('date', H).eq('status', 'no_hecha')).data.length === 0, 'ninguna quedó NO HECHA por ese NO')
  await limpio(); t('17:40'); await pon('sec_ci_11:00', H); await pon('sec_ci_16:30', H); await X.secretariaTick(); r = await di('llevé los recibos al banco'); ok(/EXTRA/.test(r), 'extra con texto → ' + r.slice(0, 60))
  await limpio(); for (const k of ['sec_ci_11:00', 'sec_ci_16:30', 'sec_resumen_fecha']) await pon(k, H); t('18:05'); await X.secretariaTick(); ok(!out.some(x => /EXTRA fuera/.test(x)), 'después de las 6:00 ya no pregunta el extra')
  await limpio(); await supabase.from('secretary_tasks').update({ notified_at: H + 'T09:00:00-05:00' }).ilike('title', 'LLAMAR A LA SRA%').eq('date', H); t('09:41')
  ok(await X.contestaAviso(L, 'Ya llamé al cliente, viene el viernes'), '"Ya llamé al cliente…" va a la tarea'); ok(!(await X.contestaAviso(L, '¿ya hay lotes vendidos?')), 'una pregunta no'); ok(!(await X.contestaAviso(L, 'cliente Percy')), '"cliente Percy" sigue siendo consulta')
  r = await di('LISTO'); ok(/LLAMAR A LA SRA/.test(r), 'LISTO cierra la avisada')
  ok(await X.esSoloVendedor('51999000004'), 'vendedor: solo avisos'); ok(!(await X.esSoloVendedor(L)), 'operadora: consulta normal'); ok(!(await X.esSoloVendedor('51999000001')), 'superusuario: normal')
  await post('/__reinicia', { ahora: '2026-12-02T08:05:00-05:00' }); process.exit(0)
})()
