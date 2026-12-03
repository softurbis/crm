// SERVIDOR SIMULADO para el manual y los videos: sirve el panel compilado y responde como la API
// (PostgREST) con DATOS INVENTADOS en memoria. No se conecta a nada.  node server.js [puerto]
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto')
const E = require('./esquema.json')
const DIST = path.join(__dirname, 'dist'), PUERTO = Number(process.argv[2] || 8790)
let DB, RPC, VISTAS
const recargar = () => { delete require.cache[require.resolve('./datos.js')]; const m = require('./datos.js'); DB = m.crear(); RPC = m.rpc; VISTAS = m.vistas || {} }
recargar()
const uuid = () => crypto.randomUUID()
const tabla = t => VISTAS[t] ? VISTAS[t](DB) : (DB[t] = DB[t] || [])

// ---------- select=  (con tablas embebidas) ----------
function parteSelect(s) {            // separa por comas de primer nivel
  const out = []; let n = 0, a = ''
  for (const c of s) { if (c === '(') n++; if (c === ')') n--; if (c === ',' && !n) { out.push(a); a = '' } else a += c }
  if (a) out.push(a)
  return out.map(x => x.trim()).filter(Boolean).map(x => {
    const m = x.match(/^(?:([\w$]+):)?([\w$]+)((?:![\w$]+)*)\((.*)\)$/s)
    if (m) { const hs = m[3].split('!').filter(Boolean); return { emb: true, alias: m[1] || m[2], rel: m[2], inner: hs.includes('inner'), hint: hs.find(h => h !== 'inner' && h !== 'left'), sel: parteSelect(m[4]) } }
    const c = x.replace(/::\w+$/, '').match(/^(?:([\w$]+):)?([\w$*]+)(?:->>?['"]?([\w$]+)['"]?)?$/)
    return c ? { col: c[2], alias: c[1] || c[3] || c[2], json: c[3] } : { col: x, alias: x }
  })
}
function relacion(t, e) {
  const fk = E.fks
  if (e.hint) { const f = fk.find(f => f.n === e.hint && (f.t === t || f.r === t)) || fk.find(f => f.t === t && f.c === e.hint) || fk.find(f => f.r === t && f.t === e.rel && f.c === e.hint); if (f) return f.t === t ? { tipo: 'uno', t: f.r, c: f.c } : { tipo: 'muchos', t: f.t, c: f.c } }
  let f = fk.find(f => f.t === t && f.r === e.rel); if (f) return { tipo: 'uno', t: f.r, c: f.c }
  f = fk.find(f => f.t === e.rel && f.r === t); if (f) return { tipo: 'muchos', t: f.t, c: f.c }
  f = fk.find(f => f.t === t && f.c === e.rel); if (f) return { tipo: 'uno', t: f.r, c: f.c }
  if (VISTAS[e.rel]) return { tipo: 'muchos', t: e.rel, c: t.replace(/s$/, '') + '_id' }
  return null
}
const val = v => v === undefined ? null : v
function comp(op, v, arg) {
  if (op === 'is') return arg === 'null' ? v == null : arg === 'true' ? v === true : arg === 'false' ? v === false : false
  if (op === 'eq') return v != null && String(v) === arg
  if (op === 'neq') return v != null && String(v) !== arg
  if (v == null) return op === 'cs' || op === 'ov' ? false : false
  const num = typeof v === 'number' || (v !== '' && !isNaN(v) && !isNaN(arg)); const a = num ? Number(v) : String(v), b = num ? Number(arg) : arg
  const fe = /^\d{4}-\d\d-\d\d/.test(String(v)) && /^\d{4}-\d\d-\d\d/.test(arg); const x = fe && (String(v).length > 10 || arg.length > 10) ? new Date(String(v).length > 10 ? v : v + 'T00:00:00Z').getTime() : a, y = fe && (String(v).length > 10 || arg.length > 10) ? new Date(arg.length > 10 ? arg : arg + 'T00:00:00Z').getTime() : b
  switch (op) {
    case 'gt': return x > y; case 'gte': return x >= y; case 'lt': return x < y; case 'lte': return x <= y
    case 'in': return listaIn(arg).includes(String(v))
    case 'like': case 'ilike': { const r = new RegExp('^' + arg.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*').replace(/_/g, '.') + '$', op === 'ilike' ? 'is' : 's'); return r.test(String(v)) }
    case 'cs': { const l = arg.replace(/^[{[]|[}\]]$/g, '').split(',').map(s => s.replace(/"/g, '')); return Array.isArray(v) && l.every(z => v.map(String).includes(z)) }
    case 'ov': { const l = arg.replace(/^\{|\}$/g, '').split(','); return Array.isArray(v) && l.some(z => v.map(String).includes(z)) }
  }
  return true
}
const listaIn = a => { const o = []; a.replace(/^\(|\)$/g, '').replace(/"((?:[^"\\]|\\.)*)"|([^,]+)/g, (_, q, p) => { o.push(q ?? p); return '' }); return o }
function cond(t, col, expr) {          // expr = "eq.x" | "not.is.null" ...
  let neg = false, p = expr; if (p.startsWith('not.')) { neg = true; p = p.slice(4) }
  const k = p.indexOf('.'), op = p.slice(0, k).replace(/\(.*\)$/, ''), arg = p.slice(k + 1)
  return f => { const r = comp(op, ruta(f, col), arg); return neg ? !r : r }
}
const ruta = (f, col) => { const [c, j] = col.split(/->>?/); const v = f[c]; return j ? v?.[j] : v }
function condOr(t, s, y) {
  const ps = []; let n = 0, a = ''; for (const c of s.replace(/^\(|\)$/g, '')) { if (c === '(') n++; if (c === ')') n--; if (c === ',' && !n) { ps.push(a); a = '' } else a += c } if (a) ps.push(a)
  const fs = ps.map(x => { let m = x.match(/^(not\.)?(and|or)\((.*)\)$/s); if (m) { const g = condOr(t, m[3], m[2] === 'and'); return m[1] ? f => !g(f) : g } const k = x.indexOf('.'); return cond(t, x.slice(0, k), x.slice(k + 1)) })
  return f => y ? fs.every(g => g(f)) : fs.some(g => g(f))
}
function proyectar(t, fila, sel, filt) {
  const o = {}
  for (const s of sel) {
    if (s.col === '*') { Object.assign(o, todas(t, fila)); continue }
    if (!s.emb) { o[s.alias] = s.col === 'count' ? 0 : val(s.json ? fila[s.col]?.[s.json] : fila[s.col]); continue }
    if (s.sel.length === 1 && s.sel[0].col === 'count') { const r = relacion(t, s); o[s.alias] = [{ count: r ? tabla(r.t).filter(x => x[r.c] === fila.id).length : 0 }]; continue }
    const r = relacion(t, s); if (!r) { o[s.alias] = null; continue }
    const ff = filt.filter(x => x.p[0] === s.alias || x.p[0] === s.rel).map(x => ({ ...x, p: x.p.slice(1) })), prop = ff.filter(x => x.p.length === 1), hondo = ff.filter(x => x.p.length > 1)
    const pasa = x => prop.every(q => q.g ? q.g(x) : cond(r.t, q.p[0], q.e)(x))
    if (r.tipo === 'uno') {
      const h = tabla(r.t).find(x => x.id === fila[r.c]); const ph = h && pasa(h) ? proyectar(r.t, h, s.sel, hondo) : null
      if ((s.inner || prop.length) && !ph && s.inner) return null
      o[s.alias] = ph
    } else {
      let l = tabla(r.t).filter(x => x[r.c] === fila.id && pasa(x)).map(x => proyectar(r.t, x, s.sel, hondo)).filter(Boolean)
      if (s.inner && !l.length) return null
      o[s.alias] = l
    }
  }
  return o
}
const todas = (t, f) => { const o = {}; for (const c of Object.keys(E.cols[t] || {})) o[c] = val(f[c]); return { ...o, ...f } }
function ordenar(l, orden) {
  if (!orden) return l
  const ks = orden.split(',').map(x => { const [c, ...m] = x.split('.'); return { c, d: m.includes('desc'), nf: m.includes('nullsfirst') || (m.includes('desc') && !m.includes('nullslast')) } })
  return [...l].sort((a, b) => { for (const k of ks) { const x = a[k.c], y = b[k.c]; if (x == null && y == null) continue; if (x == null) return k.nf ? -1 : 1; if (y == null) return k.nf ? 1 : -1; if (x < y) return k.d ? 1 : -1; if (x > y) return k.d ? -1 : 1 } return 0 })
}
const RESERV = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or', 'and'])
function filtros(t, q) {
  const fs = [], emb = []
  for (const [k, v] of q) {
    if (k === 'or' || k === 'and') { fs.push(condOr(t, v, k === 'and')); continue }
    if (RESERV.has(k)) continue
    const p = k.split('.'); if (p.length === 1) { fs.push(cond(t, k, v)); continue }
    const fin = p.at(-1); if (['order', 'limit', 'offset'].includes(fin)) continue
    if (fin === 'or') { emb.push({ p: [...p.slice(0, -1), 'or'], g: condOr(p.at(-2), v) }); continue }
    emb.push({ p, e: v })
  }
  return { fs, emb }
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
const json = (res, st, o, h = {}) => { const b = o === undefined ? '' : JSON.stringify(o); res.writeHead(st, { 'content-type': 'application/json', ...CORS, ...h }); res.end(b) }
const sub = req => { try { return JSON.parse(Buffer.from((req.headers.authorization || '').split('.')[1], 'base64url')).sub } catch { return null } }
const defecto = (t, f) => {
  const c = E.cols[t] || {}, o = { ...f }
  if ('id' in c && o.id == null) o.id = uuid()
  if ('created_at' in c && o.created_at == null) o.created_at = global.AHORA ? new Date(global.AHORA).toISOString() : new Date().toISOString()
  return DB.__defecto?.[t] ? { ...DB.__defecto[t], ...o } : o
}
const RAROS = new Map(); const raro = x => { RAROS.set(x, (RAROS.get(x) || 0) + 1) }

// privacidad como en la base real (lo mínimo): el asesor ve solo sus prospectos; las tareas de gerencia no las ve el equipo
const veFila = (t, u) => {
  const pr = DB.profiles.find(p => p.id === u)
  if (t === 'leads' && pr?.role === 'asesor') { const a = DB.advisors.find(x => x.profile_id === u); return f => f.assigned_to === a?.id }
  if (t === 'secretary_tasks' && pr && pr.role !== 'superuser') { const yo = DB.secretaries.find(x => x.user_id === u); return f => f.visibilidad === 'equipo' || f.secretary_id === yo?.id || f.creada_por_sec === yo?.id || (f.visibilidad === 'gerencia' && yo?.tipo === 'gerencia') || (f.visible_para || []).includes(yo?.id) }
  return () => true
}
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), P = u.pathname
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end() }
  let body = ''; req.on('data', d => { body += d }); req.on('end', () => {
    try {
      if (P === '/__raros') return json(res, 200, [...RAROS].sort((a, b) => b[1] - a[1]))
      if (P === '/__reinicia') { recargar(); if (body) { const x = JSON.parse(body); if (x.ahora) global.AHORA = x.ahora } return json(res, 200, 'ok') }
      if (P === '/__db') return json(res, 200, DB[u.searchParams.get('t')] || null)
      if (P.startsWith('/auth/v1')) { const pr = DB.profiles.find(p => p.id === sub(req)) || DB.profiles[0]; return json(res, 200, P.endsWith('/user') ? { id: pr.id, email: pr.email, aud: 'authenticated', role: 'authenticated' } : {}) }
      if (P.startsWith('/storage/v1/object/public') || P.startsWith('/img/')) { const f = path.join(__dirname, /voucher|vouchers|pagos/.test(P) ? 'voucher.png' : 'foto.png'); res.writeHead(200, { 'content-type': 'image/png', ...CORS }); return res.end(fs.existsSync(f) ? fs.readFileSync(f) : '') }
      if (P.startsWith('/storage/v1') || P.startsWith('/functions/v1')) { raro(P.slice(0, 60)); return json(res, 200, {}) }
      if (P.startsWith('/rest/v1/rpc/')) {
        const fn = P.slice(13), a = body ? JSON.parse(body) : Object.fromEntries(u.searchParams)
        if (!RPC[fn]) { raro('rpc ' + fn); return json(res, 200, null) }
        try { const r = RPC[fn](DB, a, sub(req)); return json(res, 200, r === undefined ? null : r) } catch (e) { return json(res, 400, { message: String(e.message || e), code: 'P0001' }) }
      }
      if (P.startsWith('/rest/v1/')) {
        const t = P.slice(9); if (!E.cols[t] && !VISTAS[t]) raro('tabla ' + t)
        const q = [...u.searchParams], sel = parteSelect(u.searchParams.get('select') || '*'), { fs: cs, emb } = filtros(t, q)
        const prefer = req.headers.prefer || '', uno = /pgrst\.object/.test(req.headers.accept || '')
        if (req.method === 'GET' || req.method === 'HEAD') {
          let l = ordenar(tabla(t).filter(veFila(t, sub(req))).filter(f => cs.every(c => c(f))), u.searchParams.get('order')).map(f => proyectar(t, f, sel, emb)).filter(Boolean)
          const total = l.length; let ini = Number(u.searchParams.get('offset') || 0), lim = u.searchParams.get('limit') ? Number(u.searchParams.get('limit')) : 1000
          const rg = (req.headers.range || '').match(/(\d+)-(\d*)/); if (rg) { ini = +rg[1]; if (rg[2]) lim = +rg[2] - ini + 1 }
          l = l.slice(ini, ini + lim)
          const h = { 'content-range': (l.length ? ini + '-' + (ini + l.length - 1) : '*') + '/' + (/count=/.test(prefer) ? total : '*') }
          if (req.method === 'HEAD') { res.writeHead(200, { ...CORS, ...h }); return res.end() }
          if (uno) return l.length === 1 ? json(res, 200, l[0], h) : json(res, 406, { code: 'PGRST116', message: 'no rows', details: '', hint: '' })
          return json(res, 200, l, h)
        }
        const dev = /return=representation/.test(prefer); let filas = []
        if (req.method === 'POST') {
          const d = JSON.parse(body || '[]'); const arr = Array.isArray(d) ? d : [d], conf = u.searchParams.get('on_conflict') || (/resolution=merge/.test(prefer) ? (t === 'bot_settings' ? 'key' : 'id') : null)
          for (const f of arr) { const ya = conf && tabla(t).find(x => conf.split(',').every(c => x[c] === f[c] && f[c] != null)); if (ya) { Object.assign(ya, f); filas.push(ya) } else { const n = defecto(t, { ...f, ...('created_by' in (E.cols[t] || {}) && !f.created_by ? { created_by: sub(req) } : {}) }); tabla(t).push(n); filas.push(n); DB.__despues?.[t]?.(DB, n, null, sub(req)) } }
        } else if (req.method === 'PATCH') { const c = JSON.parse(body); filas = tabla(t).filter(f => cs.every(g => g(f))); for (const f of filas) { const ant = { ...f }; Object.assign(f, c); DB.__despues?.[t]?.(DB, f, ant, sub(req)) } }
        else if (req.method === 'DELETE') { filas = tabla(t).filter(f => cs.every(g => g(f))); DB[t] = DB[t].filter(f => !filas.includes(f)) }
        if (!dev) return json(res, req.method === 'POST' ? 201 : 204)
        const out = filas.map(f => proyectar(t, f, sel, emb)).filter(Boolean)
        return uno ? json(res, 200, out[0] ?? null) : json(res, 200, out)
      }
      // el panel
      let f = path.join(DIST, decodeURIComponent(P)); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
      const ext = path.extname(f), mt = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.jpg': 'image/jpeg' }[ext] || 'application/octet-stream'
      res.writeHead(200, { 'content-type': mt }); fs.createReadStream(f).pipe(res)
    } catch (e) { console.error(req.method, req.url.slice(0, 200), e.stack.split('\n').slice(0, 3).join(' | ')); json(res, 500, { message: String(e.message) }) }
  })
})
srv.on('upgrade', (r, s) => s.destroy())
srv.listen(PUERTO, () => console.log('simulado en http://localhost:' + PUERTO))
