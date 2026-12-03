// Simula el flujo de los grupos con un Telegram falso (no toca la red ni la base).
const fs = require('fs')
const src = fs.readFileSync(process.argv[2], 'utf8')
function sacar(n) {
  let i = src.search(new RegExp('^(async )?function ' + n + '[(]', 'm'))
  if (i < 0) i = src.search(new RegExp('^const ' + n + ' = ', 'm'))
  if (i < 0) throw new Error('no hallé ' + n)
  const fin = src.indexOf('\n', i), linea = src.slice(i, fin)
  if (/^const/.test(linea)) {
    const abre = (linea.match(/[{]/g) || []).length, cierra = (linea.match(/[}]/g) || []).length
    if (abre === cierra) return linea
  }
  let k = src.indexOf('{', /^(async )?function/.test(linea) ? src.indexOf(')', i) : i), d = 0
  for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1) } }
}
const nombres = ['soloDig', 'GRUPOS_TG', 'QUE_RECIBE', 'VISOR_GRUPO', 'notaPrivadas', 'grupoTg', 'aGrupo', 'estaEnGrupo', 'grupoDeChat', 'manejarGrupoTg', 'enviarSemanal', 'subidasDelDia', 'masDias']

const aj = {}, salida = []
const miembros = { '-100': ['11', '22'], '-200': [] }       // grupo → cuentas
const chats = { '924947651': '11', '944538888': '22', '975920721': '33' }   // teléfono → cuenta
const tels = { '11': '51924947651', '22': '51944538888', '44': '51999999999' }
let fallaGrupo = false
const ADMIN = '51924947651'
const TG = {
  activo: () => true,
  tgEnviarGrupo: async (c, t) => { if (fallaGrupo) return { ok: false, chatId: c, error: 'bot was kicked' }; salida.push(['GRUPO ' + c, t.slice(0, 70)]); return { ok: true, chatId: c } },
  tgEsMiembro: async (c, u) => (miembros[c] || []).includes(String(u)),
  tgEnviar: async (c, t) => { salida.push(['CHAT ' + c, t.slice(0, 90).replace(/\n/g, ' / ')]); return true },
}
const TGREG = { chatDe: async p => chats[String(p).replace(/\D/g, '').slice(-9)] || null, telDe: async c => tels[String(c)] || null }
const ajuste = async (k, d) => aj[k] || d
const setAjuste = async (k, v) => { aj[k] = v }
const log = () => {}
const visorDe = async p => ({ superuser: /944538888|924947651/.test(p), gerencia: /975920721/.test(p), secId: 'x' })
const enviar = async (p, t) => { salida.push(['PRIVADO ' + p, t.slice(0, 60)]) }
const armarSemanal = async (a, b, v) => ['SEMANAL ' + a + ' ' + b + (v.superuser ? ' (superusuario)' : v.gerencia ? ' (gerencia)' : ' (solo equipo)')]
const quienReservo = async () => '51975920721'
const supabase = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ lte: async () => ({ data: [{ id: 1, nombre: 'SUBIDA X', created_by: 'u', project: { name: 'ENCANTO' } }] }) }) }) }) }), rpc: async () => ({ data: { lotes: 9 } }) }
let mal = 0
const ok = (c, t) => { if (!c) mal++; console.log((c ? 'BIEN ' : 'MAL  ') + t) }

eval(nombres.map(sacar).join('\n') + `
;(async () => {
  const g = (chatId, texto, from_id, extra = {}) => manejarGrupoTg({ chatId, titulo: 'G', texto, from_id, nombre: 'N', ...extra })
  await g(-100, '', 11, { botAgregado: true }); ok(/Hola, soy el asistente/.test(salida.at(-1)[1]), 'al agregarlo saluda y explica')
  await g(-100, '/grupo gerencia', 44); ok(/Solo un superusuario/.test(salida.at(-1)[1]) && !aj.tg_grupo_gerencia, 'un no superusuario vinculado NO puede')
  await g(-100, '/grupo gerencia', 999); ok(/Solo un superusuario/.test(salida.at(-1)[1]) && !aj.tg_grupo_gerencia, 'alguien sin vincular NO puede')
  await g(-100, 'hola equipo', 11); const n0 = salida.length; await g(-100, '/otro', 11); ok(salida.length === n0, 'otros comandos y la charla se ignoran')
  await g(-100, '/grupo@UrbisAgenteBot gerencia', 11); ok(aj.tg_grupo_gerencia === '-100' && /queda como \\*GERENCIA/.test(salida.at(-1)[1]), 'el superusuario lo pone (con @UrbisAgenteBot)')
  await g(-200, '/grupo administración', 22); ok(aj.tg_grupo_administracion === '-200', 'administración con tilde')
  await g(-200, '/grupo', 999); ok(/ADMINISTRACI/.test(salida.at(-1)[1]), '/grupo dice qué recibe')
  ok(await grupoTg('gerencia') === '-100', 'id guardado válido')
  salida.length = 0; aj.sec_resumen_destinos = JSON.stringify(['51924947651', '51944538888', '51975920721'])
  await enviarSemanal('2026-11-29')
  ok(salida.filter(s => s[0] === 'GRUPO -100').length === 1 && /solo equipo/.test(salida[0][1]), 'semanal al grupo GERENCIA, solo tareas del equipo')
  ok(!salida.some(s => /PRIVADO 51924947651|PRIVADO 51944538888/.test(s[0])), 'quien está en el grupo no lo recibe por privado')
  ok(salida.some(s => s[0] === 'PRIVADO 51975920721'), 'quien NO está en el grupo lo recibe por privado')
  salida.length = 0; fallaGrupo = true; await enviarSemanal('2026-11-29')
  ok(salida.filter(s => /^PRIVADO/.test(s[0])).length === 3, 'si el grupo falla, les llega a todos por privado')
  fallaGrupo = false; salida.length = 0; await subidasDelDia('2026-12-01')
  ok(salida.some(s => s[0] === 'GRUPO -100') && salida.some(s => s[0] === 'PRIVADO 51975920721'), 'la subida va al grupo y a quien la programó si no está en él')
  await g(-100, '', null, { migrateTo: -100500 }); ok(aj.tg_grupo_gerencia === '-100500', 'pasó a supergrupo: guarda el id nuevo')
  await g(-100500, '/grupo administracion', 11); ok(aj.tg_grupo_administracion === '-100500' && aj.tg_grupo_gerencia === '', 'un grupo, un solo papel')
  await g(-100500, '/grupo quitar', 11); ok(aj.tg_grupo_administracion === '', '/grupo quitar lo apaga')
  await g(-300, '/grupo gerencia', 22); await g(-300, '', null, { botSalio: true }); ok(aj.tg_grupo_gerencia === '', 'si sacan al bot, vuelve todo a privado')
  console.log(mal ? mal + ' FALLAS' : 'TODO BIEN')
})().catch(e => { console.log('ERROR', e) })
`)
