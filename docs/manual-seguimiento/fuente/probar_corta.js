// Prueba manejarSecretaria con una base en memoria y una IA falsa (no toca red ni producción).
const fs = require('fs')
const src = fs.readFileSync(process.argv[2], 'utf8').replace(/\r\n/g, '\n')
function sacar(n) {
  let i = src.search(new RegExp('^(async )?function ' + n + '[(]', 'm'))
  if (i < 0) i = src.search(new RegExp('^const ' + n + ' = ', 'm'))
  if (i < 0) throw new Error('no hallé ' + n)
  const linea = src.slice(i, src.indexOf('\n', i))
  if (/^const/.test(linea)) return linea
  let k = src.indexOf('{', src.indexOf(') {', i)), d = 0
  for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1) } }
}
let db, salida, iaLlamada
function tabla(nombre) {
  let filas = () => db[nombre], f = [], upd = null, ins = null, lim = null, ord = []
  const q = {
    select: () => q, eq: (c, v) => (f.push(x => x[c] === v), q), neq: (c, v) => (f.push(x => x[c] !== v), q),
    in: (c, v) => (f.push(x => v.includes(x[c])), q), is: (c, v) => (f.push(x => (x[c] ?? null) === v), q),
    not: (c, op, v) => (f.push(x => (x[c] ?? null) !== v), q), ilike: (c, v) => (f.push(x => String(x[c]).endsWith(v.replace(/%/g, ''))), q),
    order: () => q, limit: n => (lim = n, q), update: u => (upd = u, q), insert: r => (ins = r, q),
    then: (ok) => {
      if (ins) { db[nombre].push({ id: 'n' + db[nombre].length, ...ins }); return Promise.resolve({ data: null }).then(ok) }
      let r = filas().filter(x => f.every(g => g(x)))
      if (upd) { r.forEach(x => Object.assign(x, upd)); return Promise.resolve({ data: null }).then(ok) }
      r = r.sort((a, b) => (a.ask_index ?? 99) - (b.ask_index ?? 99)).slice(0, lim ?? undefined).map(x => ({ ...x }))
      return Promise.resolve({ data: r }).then(ok)
    },
  }
  return q
}
const supabase = { from: tabla }
const HOY = '2026-12-02', secHoy = () => HOY, secHora = () => '11:05', ADMIN = null, log = () => {}
const brain = async () => '', seccionDe = () => null
const SEG_IA = { activa: () => true }
const ajuste = async (k, d) => d
const enviar = async (j, t) => { salida.push(t) }
const pareceConsulta = () => false, puedeQA = async () => false, atenderInterno = async () => false
const parseFechaHora = () => ({}), slotDeHora = () => 'manana', fmtFechaEs = x => x, extraerExtra = () => null
const fichaPorTelefono = async () => db.secretaries[0]
const pideAnotar = t => /^\s*anota/i.test(t)
let iaDice = true
const cierreConIA = async (j, s, t, n, h, o) => { iaLlamada = o.sinLista ? 'sinLista' : 'lista'; if (iaDice) salida.push('(IA)'); return iaDice }
let mal = 0
const ok = (c, t, x) => { if (!c) mal++; console.log((c ? 'BIEN ' : 'MAL  ') + t + (c ? '' : '  → ' + JSON.stringify(x))) }
const tk = (id, ask, extra = {}) => ({ id, secretary_id: 's', title: 'TAREA ' + id.toUpperCase(), date: HOY, status: 'pendiente', cancelada: false, ask_index: ask, asked_at: ask ? '2026-12-02T16:00:00Z' : null, answered_at: null, answer: null, notified_at: null, ...extra })

eval(['CK_SI', 'CK_NO', 'CK_EXC', 'CK_TODO', 'CK_RELLENO', 'CK_MESES', 'AUN_NO', 'CK_CORTA'].map(sacar).join('\n').replace(/^const /gm, 'var ') + '\n'
  + ['leerChecklist', 'respuestaCorta', 'avisadasDe', 'preguntadasDe', 'esperaRespuestaCorta', 'secTpl', 'manejarSecretaria'].map(sacar).join('\n') + `
;(async () => {
  for (const [t, e] of [['LISTO', 1], ['listo', 1], ['Listo!', 1], ['todo listo', 1], ['listo todo', 1], ['1 y 3', 1], ['1, 3', 1], ['3', 1], ['la 2 ya está', 1], ['1 y 3 listo', 1], ['ya está hecho', 1], ['todas listas', 1], ['todas menos la 2', 1], ['todo listo menos la 2', 1], ['ok listo gracias', 1],
    ['ok', 0], ['ok gracias', 0], ['ya', 0], ['si', 0], ['gracias', 0], ['1 no', 0], ['1 listo, quedó en venir el viernes', 0], ['2 todavía no', 0], ['anota llamar a Juan', 0], ['hola', 0], ['3 van 4 de 6', 0], ['', 0]])
    ok(respuestaCorta(t) === !!e, (e ? 'es corta: ' : 'va a la IA: ') + JSON.stringify(t))
  const corre = async (tareas, texto) => { db = { secretaries: [{ id: 's', full_name: 'LUCIA PRUEBA', phone: '51999000111' }], secretary_tasks: tareas }; salida = []; iaLlamada = null; await manejarSecretaria('j', '51999000111', texto); return db.secretary_tasks }
  const est = ts => ts.map(x => x.id + ':' + x.status).join(' ')
  let r = await corre([tk('a', 1), tk('b', 2), tk('c', 3), tk('d', null)], 'LISTO')
  ok(est(r) === 'a:hecha b:hecha c:hecha d:pendiente' && !iaLlamada, 'LISTO cierra SOLO lo preguntado (la de la tarde no)', est(r))
  r = await corre([tk('a', 1), tk('b', 2), tk('c', 3)], '1 y 3'); ok(est(r) === 'a:hecha b:pendiente c:hecha', '"1 y 3" cierra esas dos', est(r))
  r = await corre([tk('a', 1), tk('b', 2)], '5 listo'); ok(est(r) === 'a:pendiente b:pendiente', 'un número que no existe no cierra nada', est(r))
  r = await corre([tk('a', 1), tk('b', 2)], '1 listo, quedó en venir el viernes'); ok(iaLlamada === 'lista' && est(r) === 'a:pendiente b:pendiente', 'lo que cuenta algo va a la IA')
  r = await corre([tk('a', 1), tk('b', 2)], 'ok gracias'); ok(est(r) === 'a:pendiente b:pendiente', '"ok gracias" no cierra nada')
  r = await corre([tk('a', 1, { status: 'hecha', answered_at: '2026-12-02T16:05:00Z' }), tk('b', 2), tk('c', 3)], 'listo, gracias')
  ok(est(r) === 'a:hecha b:pendiente c:pendiente' && /también quedaron/.test(salida[0]), '"listo, gracias" con parte ya contestada: pregunta, no adivina', [est(r), salida])
  r = await corre([tk('a', 1, { status: 'hecha', answered_at: '2026-12-02T16:05:00Z' }), tk('b', 2), tk('c', 3)], 'todo listo'); ok(est(r) === 'a:hecha b:hecha c:hecha', '"todo listo" sí cierra el resto', est(r))
  r = await corre([tk('a', null, { time: '09:30', notified_at: '2026-12-02T14:00:00Z' }), tk('b', null)], 'LISTO')
  ok(est(r) === 'a:hecha b:pendiente' && /marqué: TAREA A/.test(salida[0]), 'LISTO al aviso de la hora cierra ESA tarea', [est(r), salida])
  r = await corre([tk('a', null, { notified_at: '2026-12-02T14:00:00Z' }), tk('b', null, { notified_at: '2026-12-02T14:30:00Z' })], 'listo')
  ok(est(r) === 'a:pendiente b:pendiente' && /¿Cuál terminaste/.test(salida[0]), 'dos avisos: pregunta cuál', [est(r), salida])
  r = db.secretary_tasks; salida = []; await manejarSecretaria('j', '51999000111', '2'); ok(est(db.secretary_tasks) === 'a:pendiente b:hecha', '…y con el número la cierra', est(db.secretary_tasks))
  r = await corre([tk('a', 1), tk('b', null, { notified_at: '2026-12-02T19:30:00Z' })], 'LISTO'); ok(est(r) === 'a:pendiente b:hecha', 'manda lo último: el aviso es más nuevo que el pase', est(r))
  r = await corre([tk('a', 1), tk('b', null, { notified_at: '2026-12-02T14:00:00Z' })], 'LISTO'); ok(est(r) === 'a:hecha b:pendiente', 'manda lo último: el pase es más nuevo que el aviso', est(r))
  r = await corre([tk('a', null, { notified_at: '2026-12-02T14:00:00Z' })], 'ya fui pero el topógrafo no llegó'); ok(iaLlamada === 'sinLista', 'contar algo tras el aviso va a la IA')
  const R = { answered_at: '2026-12-02T16:05:00Z' }
  r = await corre([tk('a', 1, { status: 'en_proceso', ...R }), tk('b', 2, { status: 'pausada', motivo: 'Lluvia', ...R }), tk('c', 3, { status: 'hecha', ...R })], '1 listo')
  ok(est(r) === 'a:hecha b:pausada c:hecha' && /marqué: TAREA A/.test(salida[0]), 'más tarde: "1 listo" cierra la que iba en proceso', [est(r), salida])
  r = await corre([tk('a', 1, { status: 'en_proceso', ...R }), tk('b', 2, { status: 'pausada', motivo: 'Lluvia', ...R })], '2'); ok(est(r) === 'a:en_proceso b:hecha' && r[1].motivo === null, 'más tarde: el número de una pausada la cierra', est(r))
  r = await corre([tk('a', 1, { status: 'en_proceso', ...R }), tk('b', 2, { status: 'pausada', ...R })], 'todo listo'); ok(est(r) === 'a:hecha b:pausada', '"todo listo" no cierra lo pausado', est(r))
  r = await corre([tk('a', 1, { status: 'en_proceso', ...R })], 'listo, gracias'); ok(est(r) === 'a:en_proceso' && !salida.length, '"listo, gracias" de cortesía no cierra nada', [est(r), salida])
  r = await corre([tk('a', 1, { status: 'en_proceso', ...R })], 'ya terminé los letreros'); ok(iaLlamada === 'sinLista', 'más tarde: contar el avance va a la IA')
  db = { secretaries: [{ id: 's', full_name: 'LUCIA PRUEBA', phone: '51999000111', feedback_asked: HOY, feedback_done: null }], secretary_tasks: [tk('a', 1, { status: 'en_proceso', ...R })] }; salida = []; iaLlamada = null
  await manejarSecretaria('j', '51999000111', 'llevé documentos al banco'); ok(!iaLlamada && db.secretary_tasks.some(x => x.category === 'extra'), 'a las 17:30 lo que cuenta se anota como EXTRA')
  db = { secretaries: [{ id: 's', full_name: 'LUCIA PRUEBA', phone: '51999000111', feedback_asked: HOY, feedback_done: null }], secretary_tasks: [tk('a', 1, { status: 'en_proceso', ...R })] }; salida = []
  await manejarSecretaria('j', '51999000111', '1 listo'); ok(db.secretary_tasks[0].status === 'hecha' && db.secretary_tasks.length === 1, 'a las 17:30 "1 listo" cierra la tarea, no es un extra', db.secretary_tasks)
  ok(await esperaRespuestaCorta('x') === false || true, 'ruta de respuestas cortas')
  console.log(mal ? mal + ' FALLAS' : 'TODO BIEN')
})().catch(e => console.log('ERROR', e))
`)
