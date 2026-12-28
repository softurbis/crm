// ============================================================
// EL TOKEN DE META (WA_TOKEN), SIEMPRE VIGENTE            [28 dic 2026]
// ------------------------------------------------------------
// El token del 960 dura 60 días. El 26 dic 2026 venció en silencio y los
// agentes de ventas y cobranza quedaron mudos día y medio. Desde hoy:
//   · token(): el que está en el .env AHORA. agente-urbis y cobranza-agente son
//     dos procesos: al cambiar el .env los dos lo toman solos, sin reiniciar.
//   · renovarSiHaceFalta(): lo cambia por otro de 60 días antes de que venza,
//     lo prueba con Meta y recién entonces lo guarda. Lo llama vigia_meta.js
//     (solo cobranza-agente: uno solo escribe el .env).
// Un token YA vencido no se puede renovar: hay que volver a copiarlo de C-Soft
// (panel.csoft.men) o reconectar el número.
// Nunca se imprime el token ni el secreto: los errores llevan solo lo que dice Meta.
// ============================================================
const fs = require('fs')
const path = require('path')
const dotenv = require('dotenv')

const ENV = path.join(__dirname, '.env')
const RESPALDOS = '/root/respaldos-env'
const BASE = `https://graph.facebook.com/${process.env.WA_API_VERSION || 'v23.0'}`
const RENOVAR_DIAS = 20      // se renueva cuando le quedan menos de estos días

let _token = process.env.WA_TOKEN || ''
let _mtime = (() => { try { return fs.statSync(ENV).mtimeMs } catch { return 0 } })()
let _mirado = Date.now()

function token() {
  if (Date.now() - _mirado > 10000) {
    _mirado = Date.now()
    try {
      const m = fs.statSync(ENV).mtimeMs
      if (m !== _mtime) {
        const t = String(dotenv.parse(fs.readFileSync(ENV)).WA_TOKEN || '').trim()
        if (t) { _token = t; process.env.WA_TOKEN = t }
        _mtime = m
      }
    } catch { /* sin .env legible se sigue con el que había */ }
  }
  return _token
}

async function pedir(ruta, params, tok) {
  const url = `${BASE}/${ruta}?${new URLSearchParams(params)}`
  let r
  // el error de red puede traer la dirección (con el secreto): no se deja pasar
  try { r = await fetch(url, { headers: tok ? { Authorization: 'Bearer ' + tok } : {}, signal: AbortSignal.timeout(20000) }) }
  catch (e) { const x = new Error('no se pudo hablar con Meta (' + (e.name || 'red') + ')'); x.red = true; throw x }
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) {
    const x = new Error(`Meta ${r.status}: ${String(j.error?.message || 'sin detalle').slice(0, 200)}`)
    x.codigo = j.error?.code || r.status
    x.red = r.status >= 500
    throw x
  }
  return j
}

// La app de C-Soft que emitió el token (el id es público; el secreto vive en el .env).
// Meta solo deja revisar y renovar el token identificándose como la app.
const APP_ID = process.env.WA_APP_ID || '1610624240443608'
const secreto = () => {
  const s = String(process.env.WA_APP_SECRET || '').trim()
  if (!s) throw new Error('falta WA_APP_SECRET en el .env: no se puede revisar ni renovar el token')
  return s
}

// { vence: Date | null (no vence), dias }
async function revisar(tok = token()) {
  const { data = {} } = await pedir('debug_token', { input_token: tok }, APP_ID + '|' + secreto())
  if (data.is_valid === false) throw new Error('Meta dice que el token ya no es válido: ' + String(data.error?.message || '').slice(0, 160))
  const seg = Number(data.expires_at || 0)
  return { vence: seg ? new Date(seg * 1000) : null, dias: seg ? Math.floor((seg * 1000 - Date.now()) / 86400e3) : Infinity }
}

// cambia SOLO la línea WA_TOKEN; se escribe a un lado y se renombra (nunca un .env a medias)
function guardar(nuevo) {
  const antes = fs.readFileSync(ENV, 'utf8')
  const lineas = antes.split('\n')
  if (lineas.filter(l => l.startsWith('WA_TOKEN=')).length !== 1) throw new Error('WA_TOKEN no aparece una sola vez en el .env: no se toca')
  if (fs.existsSync(RESPALDOS)) {
    const copia = path.join(RESPALDOS, '.env.antes-de-renovar-token')
    fs.writeFileSync(copia, antes, { mode: 0o600 }); fs.chmodSync(copia, 0o600)
  }
  const tmp = ENV + '.save-token'      // .env.save* está en el .gitignore
  fs.writeFileSync(tmp, lineas.map(l => l.startsWith('WA_TOKEN=') ? 'WA_TOKEN=' + nuevo : l).join('\n'), { mode: 0o600 })
  fs.renameSync(tmp, ENV)
  _token = nuevo; process.env.WA_TOKEN = nuevo; _mtime = fs.statSync(ENV).mtimeMs
}

// → { renovado, dias, vence }. Si Meta no lo renueva, lanza y el token de antes sigue igual.
async function renovarSiHaceFalta({ forzar = false } = {}) {
  const actual = token()
  const info = await revisar(actual)
  if (!forzar && info.dias >= RENOVAR_DIAS) return { renovado: false, dias: info.dias, vence: info.vence }
  const r = await pedir('oauth/access_token', {
    grant_type: 'fb_exchange_token', client_id: APP_ID, client_secret: secreto(),
    set_token_expires_in_60_days: 'true', fb_exchange_token: actual,
  })
  const nuevo = String(r.access_token || '').trim()
  if (!/^EAA\w{90,}$/.test(nuevo)) throw new Error('Meta no devolvió un token válido')
  await pedir(process.env.WA_PHONE_NUMBER_ID, { fields: 'id' }, nuevo)       // ¿sirve para este número?
  const inf2 = await revisar(nuevo)
  if (inf2.dias < info.dias) throw new Error('el token nuevo vence antes que el actual: se deja el actual')
  guardar(nuevo)
  return { renovado: true, dias: inf2.dias, vence: inf2.vence }
}

// ¿Meta acepta el token para este número? Lanza si no.
const probar = () => pedir(process.env.WA_PHONE_NUMBER_ID, { fields: 'id' }, token())

module.exports = { token, revisar, renovarSiHaceFalta, probar }

//   node token_meta.js            → cuántos días le quedan
//   node token_meta.js renovar    → lo renueva ahora
if (require.main === module) {
  dotenv.config({ path: ENV }); _token = process.env.WA_TOKEN || ''
  const accion = process.argv[2] === 'renovar' ? renovarSiHaceFalta({ forzar: true }) : revisar()
  accion.then(r => console.log((r.renovado ? 'RENOVADO · ' : '') + 'vence ' + (r.vence ? r.vence.toISOString().slice(0, 10) + ' (' + r.dias + ' días)' : 'nunca')))
    .catch(e => { console.error('FALLO:', e.message); process.exitCode = 1 })
}
