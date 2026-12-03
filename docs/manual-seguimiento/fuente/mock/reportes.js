// Corre los reportes REALES del bot (index.js) contra la base inventada, sin enviar nada. Salida: reportes.json
const fs = require('fs')
const { createClient } = require(require.resolve('@supabase/supabase-js', { paths: ['C:/Claude/Projects/Sistema CRM/crm'] }))
const supabase = createClient('http://localhost:8790', 'anon', { auth: { persistSession: false, autoRefreshToken: false } })
const src = fs.readFileSync('C:/Claude/Projects/Sistema CRM/crm/agente/index.js', 'utf8').replace(/\r\n/g, '\n')
function sacar(nombre) {
  const m = new RegExp('^(async function ' + nombre + '[(]|function ' + nombre + '[(]|const ' + nombre + ' *=|let ' + nombre + ' *=)', 'm').exec(src)
  if (!m) throw new Error('no encontré ' + nombre)
  const i = m.index, fl = src.indexOf('\n', i), pri = src.slice(i, fl)
  if ((pri.match(/[{([]/g) || []).length === (pri.match(/[})\]]/g) || []).length) return pri
  const fin = src.slice(fl).search(/\n[}\])]+\n/), c = src.slice(fl + fin).match(/^\n[}\])]+\n/)[0]
  return pri + src.slice(fl, fl + fin) + c
}
const NOMBRES = ['SEC_TZ', 'secHoy', 'secHora', 'secDow', 'soloDig', 'diasHabilesDesde', 'resaltada', 'DSEM', 'diaCorto', 'masDias', 'ddmmE', 'fmtFechaEs', 'ABIERTOS_L', 'AUN_NO', 'GRUPOS_TG', 'QUE_RECIBE', 'VISOR_GRUPO', 'notaPrivadas', 'seccionDe', 'secTpl', 'ajuste', 'fichaPorTelefono', 'visorDe', 'puedeVerTarea', 'bloqueadasDe', '_recursos', 'nombreRecurso', 'resumenManana', 'agendaAdministracion', 'desdeLima', 'ventasDetenidas', 'comercialDelDia', 'avisarReservasPorVencer', 'armarSemanal', 'enviarSemanal', 'resumenDelDia', 'secretariaTick', 'horaLima_', 'S_', 'partirMensaje', 'horaDe_', 'hm_']
const faltan = []; const cod = NOMBRES.map(n => { try { return sacar(n) } catch (e) { faltan.push(n); return '' } }).join('\n\n')
console.log('faltan', faltan)
const R = Date; let T = 0; class F extends R { constructor(...a) { if (a.length) super(...a); else super(T) } static now() { return T } }
const salida = []
const enviar = async (p, t) => { salida.push({ a: 'PRIVADO ' + p, t }); return true }
const aGrupo = async (c, t) => { if (!t) return null; salida.push({ a: 'GRUPO ' + c, t }); return '-100' }
const nada = async () => {}
const set = new Map()
const f = new Function('supabase', 'ADMIN', 'TGREG', 'TG', 'enviar', 'aGrupo', 'estaEnGrupo', 'grupoTg', 'log', 'flag', 'brain', 'setAjuste', 'arrastrarTareas', 'vencerReservas', 'subidasDelDia', 'aplicarAusencias', 'avisarAsignaciones', 'SEG_IA', 'Date', 'WAAPI', 'MODO_API', cod + '\nreturn { resumenManana, agendaAdministracion, comercialDelDia, armarSemanal, enviarSemanal, resumenDelDia, secretariaTick }')
const X = f(supabase, '51999000001', null, { activo: () => true }, enviar, aGrupo, async (g, p) => ['51999000001', '51999000005'].some(x => String(p).endsWith(x.slice(-9))), async () => '-100', (...a) => console.log('[log]', ...a), async () => true, async () => '', async (k, v) => { await supabase.from('bot_settings').upsert({ key: k, value: v }, { onConflict: 'key' }) }, nada, nada, nada, nada, nada, { activa: () => false }, F, null, false)
const post = (u, b) => fetch('http://localhost:8790' + u, { method: 'POST', body: JSON.stringify(b || {}) })
;(async () => {
  const todo = {}
  const a = async (clave, hora, fn) => { T = R.parse('2026-12-' + hora); salida.length = 0; try { await fn() } catch (e) { console.log('ERROR', clave, e.message) } todo[clave] = salida.map(x => ({ ...x, t: x.t.replace('CÉSAR LOZANO — VALLE VERDE ()', 'CÉSAR LOZANO — VALLE VERDE (MIGUEL)').replace('RÍO ()', 'RÍO (MIGUEL)') })); for (const x of salida) console.log('\n===== ' + clave + ' → ' + x.a + '\n' + x.t) }
  const { data: secs } = await supabase.from('secretaries').select('*')
  await post('/__reinicia', { ahora: '2026-12-02T07:30:00-05:00' })
  await a('manana', '02T07:30:10-05:00', async () => { await supabase.from('secretary_tasks').update({ status: 'pendiente', answered_at: null, motivo: null }).eq('date', '2026-12-02').neq('category', 'extra'); await X.resumenManana(secs, '2026-12-02', '') })
  await post('/__reinicia', { ahora: '2026-12-02T18:00:00-05:00' })
  await a('cierre', '02T18:00:10-05:00', async () => { for (const k of ['sec_saludo', 'sec_ci_11:00', 'sec_ci_16:30', 'sep_aviso_fecha', 'sec_arrastre_fecha']) await supabase.from('bot_settings').upsert({ key: k, value: '2026-12-02' }, { onConflict: 'key' }); await supabase.from('bot_settings').upsert({ key: 'sec_feedback', value: '0' }, { onConflict: 'key' }); await supabase.from('bot_settings').upsert({ key: 'sec_aviso_hora', value: '0' }, { onConflict: 'key' }); await supabase.from('bot_settings').upsert({ key: 'sec_recordatorio', value: '0' }, { onConflict: 'key' }); const U = { lucia: 'aaaa0000-0000-4000-8000-000000000002', miguel: 'aaaa0000-0000-4000-8000-000000000004' }, H = '2026-12-02'
    const { data: ts } = await supabase.from('secretary_tasks').select('*').eq('date', H)
    const pon = async (t, x) => { const k = ts.find(z => z.title.startsWith(t)); await supabase.from('secretary_tasks').update(x).eq('id', k.id) }
    await pon('REUNIÓN CON EL', { status: 'hecha', answered_at: H + 'T12:40:00-05:00' }); await pon('VISITA AL TERRENO', { status: 'hecha', answered_at: H + 'T17:20:00-05:00' }); await pon('ARCHIVAR', { asked_at: H + 'T16:30:00-05:00' }); await pon('CONFIRMAR', { status: 'hecha', answered_at: H + 'T16:40:00-05:00' })
    const { data: ld } = await supabase.from('leads').select('*'); const l = n => ld.find(z => z.full_name.startsWith(n)).id
    for (const [n, t, r] of [['CÉSAR', 'llamada', 'respondio'], ['MARISOL', 'whatsapp', 'respondio'], ['JANETH', 'llamada', 'no_respondio']]) await supabase.from('lead_activities').insert({ lead_id: l(n), tipo: t, resultado: r, note: '', created_by: U.miguel, created_at: H + 'T10:30:00-05:00' })
    const { data: lo } = await supabase.from('lots').select('*').eq('mz', 'B').eq('lt', '7'); await supabase.from('separations').insert({ lot_id: lo[0].id, amount: 50, date: H, expiration_date: '2026-12-09', status: 'vigente', created_by: U.lucia, created_at: H + 'T11:20:00-05:00' })
    for (const [m, b] of [[50, 'separacion'], [431, 'cuota'], [389, 'cuota'], [800, 'inicial']]) await supabase.from('daily_income').insert({ project_id: 'dddd0000-0000-4000-8000-000000000001', amount: m, income_type: b, date: H, origin: 'sistema', registered_by: U.lucia, created_at: H + 'T11:2' + (m % 10) + ':00-05:00', financial_account_id: '44440000-0000-4000-8000-00000000000' + (m > 400 ? 1 : 2) })
    await supabase.from('visits').update({ status: 'realizada', resultado: 'separacion', closed_at: H + 'T16:30:00-05:00' }).eq('client_name', 'ROCÍO SHAPIAMA')
    await X.secretariaTick() })
  await a('noche', '02T23:30:10-05:00', async () => {
    for (const [u, m, p, q] of [['aaaa0000-0000-4000-8000-000000000002', 412, '08:02', '17:58'], ['aaaa0000-0000-4000-8000-000000000003', 365, '08:15', '17:40'], ['aaaa0000-0000-4000-8000-000000000001', 96, '09:30', '21:10']]) await supabase.from('uso_diario').insert({ user_id: u, dia: '2026-12-02', minutos: m, primera: '2026-12-02T' + p + ':00-05:00', ultima: '2026-12-02T' + q + ':00-05:00', cierres: 0 })
    for (const [u, n] of [['aaaa0000-0000-4000-8000-000000000002', 48], ['aaaa0000-0000-4000-8000-000000000003', 31], ['aaaa0000-0000-4000-8000-000000000001', 7]]) for (let k = 0; k < n; k++) await supabase.from('activity_log').insert({ user_id: u, action: 'UPDATE', created_at: '2026-12-02T12:00:00-05:00' })
    const t = await X.resumenDelDia(); salida.push({ a: 'GRUPO gerencia', t: typeof t === 'string' ? t : JSON.stringify(t) }) })
  await a('semanal', '06T20:00:10-05:00', async () => { await X.enviarSemanal('2026-12-06') })
  fs.writeFileSync('reportes.json', JSON.stringify(todo, null, 1)); await post('/__reinicia', { ahora: '2026-12-02T08:05:00-05:00' }); process.exit(0)
})()
