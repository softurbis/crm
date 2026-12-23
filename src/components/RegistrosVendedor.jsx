import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { altaUsuario } from '../lib/altaUsuario'
import { pedir } from '../lib/dialogos'
import { correoDeCelular } from '../lib/celular'
import { guardarFoto } from '../lib/fotoCara'
import { URL_REGISTRO, imprimirCartel } from '../lib/qrRegistro'
import '../styles/registro-vendedor.css'

// REGISTROS POR APROBAR (22 dic 2026, sql/284): los vendedores que se registraron con el QR.
// Va arriba en la pantalla Vendedores, solo para el superusuario. Al aprobar se crea la
// cuenta con una clave al azar y la base (vendedor_aprobar) le pone enseguida la clave que
// la persona eligió, su rol, su ficha y sus proyectos: si algo falla, no queda a medias.
const limpio = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
const palabras = s => limpio(s).split(/[^A-Z]+/).filter(w => w.length > 2)
const conEspacios = c => String(c || '').replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')
const claveAlAzar = () => [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('')
const cuando = iso => new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' })

export default function RegistrosVendedor({ projects, setMsg, alDecidir }) {
  const [d, setD] = useState({ solicitudes: [], fichas: [] })
  const [falta, setFalta] = useState(false)
  const [busy, setBusy] = useState(null)
  const [elec, setElec] = useState({})          // id → { ficha: '' | 'nueva' | uuid, proys: [] }
  const [listo, setListo] = useState(null)      // el último aprobado, para avisarle

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc('vendedor_solicitudes')
    if (error) { if (/schema cache|could not find/i.test(error.message)) setFalta(true); return }
    setFalta(false); setD(data)
  }, [])
  useEffect(() => {
    cargar()
    const t = setInterval(() => { if (!document.hidden) cargar() }, 30000)
    return () => clearInterval(t)
  }, [cargar])

  const de = s => elec[s.id] || { ficha: s.ya_vendio ? '' : 'nueva', proys: [] }
  const cambiar = (s, x) => setElec(e => ({ ...e, [s.id]: { ...de(s), ...x } }))
  // las fichas que comparten más palabras con su nombre, primero
  const fichasPara = s => {
    const suyas = new Set(palabras((s.nombre_dni || '') + ' ' + s.nombre))
    return d.fichas.map(f => ({ ...f, p: palabras(f.nombre).filter(w => suyas.has(w)).length })).sort((a, b) => b.p - a.p || a.nombre.localeCompare(b.nombre))
  }
  const despues = () => { cargar(); alDecidir(); window.dispatchEvent(new Event('urbis-registros')) }

  async function aprobar(s) {
    const e = de(s)
    setBusy(s.id); setMsg(null); setListo(null)
    try {
      const { error } = await altaUsuario({ correo: correoDeCelular(s.celular), clave: claveAlAzar(), nombre: s.nombre_dni || s.nombre, dni: s.dni, rol: 'asesor' })
      // "ya registrada" puede ser un intento anterior que se cortó: la base decide si sirve
      if (error && !/already/i.test(error.message)) throw error
      const r = await supabase.rpc('vendedor_aprobar', { p_id: s.id, p_ficha: e.ficha === 'nueva' ? null : e.ficha, p_proyectos: e.proys })
      if (r.error) throw r.error
      // la selfie de su registro queda como su foto del panel; si no se pudo, se la pide al entrar
      if (s.foto) {
        try {
          const { data: u } = await supabase.from('profiles').select('id, avatar_url').eq('phone', '51' + s.celular).eq('role', 'asesor').maybeSingle()
          if (u && !u.avatar_url) await guardarFoto(u.id, s.foto)
        } catch { /* la pide FotoObligatoria */ }
      }
      setListo(r.data); setMsg({ ok: true, t: 'VENDEDOR APROBADO: ' + r.data.nombre })
    } catch (err) { setMsg({ ok: false, t: 'NO SE APROBÓ: ' + (err.message || err) }) }
    setBusy(null); despues()
  }
  async function rechazar(s) {
    const motivo = await pedir('¿Rechazar el registro de ' + s.nombre + '?\n\nSe borran su foto y su clave. Puede volver a registrarse.',
      { valor: '', titulo: 'Rechazar registro', ayudaMouse: 'Motivo para tu control (opcional). La persona no lo ve.' })
    if (motivo == null) return
    setBusy(s.id)
    const { error } = await supabase.rpc('vendedor_rechazar', { p_id: s.id, p_motivo: motivo })
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'REGISTRO RECHAZADO' })
    setBusy(null); despues()
  }
  const copiar = async () => {
    try { await navigator.clipboard.writeText(URL_REGISTRO); setMsg({ ok: true, t: 'ENLACE COPIADO' }) }
    catch { setMsg({ ok: false, t: 'No se pudo copiar: ' + URL_REGISTRO }) }
  }

  if (falta) return null      // sin sql/284 no se ofrece el QR: la página no funcionaría
  const aviso = listo && 'Hola ' + listo.nombre.split(' ')[0] + ', ya te aprobamos como vendedor de Urbis. Entra con tu celular y la clave que creaste: ' + URL_REGISTRO.replace('/registro', '')

  return (
    <section>
      <div className="u-d-f u-g-6 u-fwr u-mb-12">
        <button type="button" className="btn-ghost" onClick={() => { if (!imprimirCartel()) setMsg({ ok: false, t: 'El navegador bloqueó la ventana del cartel: permite las ventanas emergentes.' }) }}>🖨 Cartel con QR</button>
        <button type="button" className="btn-ghost" onClick={copiar}>Copiar enlace de registro</button>
      </div>
      {listo && (
        <div className="glass rq">
          <p><b>{listo.nombre}</b> ya puede entrar con su celular y la clave que creó.</p>
          <div className="rq-ops">
            <a className="btn-primary btn-link" target="_blank" rel="noopener noreferrer" href={'https://wa.me/51' + listo.celular + '?text=' + encodeURIComponent(aviso)}>Avisarle por WhatsApp</a>
            <button type="button" className="btn-ghost" onClick={() => setListo(null)}>Listo</button>
          </div>
        </div>
      )}
      {d.solicitudes.length > 0 && <h2 className="sub">Registros por aprobar ({d.solicitudes.length})</h2>}
      {d.solicitudes.map(s => {
        const e = de(s), distinto = s.nombre_dni && palabras(s.nombre).some(w => !palabras(s.nombre_dni).includes(w))
        return (
          <div key={s.id} className="glass rq">
            <div className="rq-cab">
              {s.foto ? <img src={s.foto} alt={'Foto de ' + s.nombre} /> : <span className="sin" />}
              <div>
                <b>{s.nombre}</b>
                <p className="muted small">DNI {s.dni} · {conEspacios(s.celular)} · {cuando(s.created_at)}</p>
                <p className={'small ' + (distinto ? 'error' : 'muted')}>{s.nombre_dni ? 'RENIEC: ' + s.nombre_dni + (distinto ? ' (no coincide, revisa)' : '') : 'RENIEC: sin respuesta todavía'}</p>
                {s.usuario_mismo_dni && <p className="error small">Ese DNI ya es de un usuario: {s.usuario_mismo_dni}</p>}
              </div>
            </div>
            <label>{s.ya_vendio ? 'Dice que ya vendió. ¿Cuál es su ficha?' : 'Su ficha de vendedor'}
              <select value={e.ficha} onChange={ev => cambiar(s, { ficha: ev.target.value })}
                data-ayuda="Si ya tenía ventas, elige su ficha: así conserva sus ventas y comisiones. Las que se parecen a su nombre salen primero. Si es nuevo, deja “Crear una ficha nueva”.">
                <option value="">Elige su ficha…</option>
                <option value="nueva">Crear una ficha nueva</option>
                {fichasPara(s).map(f => <option key={f.id} value={f.id}>{f.nombre} ({f.code}) · {f.ventas} {f.ventas === 1 ? 'venta' : 'ventas'}{f.p ? ' · se parece' : ''}</option>)}
              </select>
            </label>
            <div><span className="muted">Proyectos que vende</span>
              <div className="rq-ops">
                {projects.map(p => <button key={p.id} type="button" aria-pressed={e.proys.includes(p.id)} className={'chip' + (e.proys.includes(p.id) ? ' on' : '')}
                  onClick={() => cambiar(s, { proys: e.proys.includes(p.id) ? e.proys.filter(x => x !== p.id) : [...e.proys, p.id] })}>{p.name}</button>)}
              </div>
            </div>
            <div className="rq-ops">
              <button type="button" className="btn-primary" disabled={!!busy || !e.ficha || !e.proys.length} onClick={() => aprobar(s)}>{busy === s.id ? 'Un momento…' : 'Aprobar'}</button>
              <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => rechazar(s)}>Rechazar</button>
              {(!e.ficha || !e.proys.length) && <span className="muted small u-tt-n">Falta elegir {!e.ficha ? 'su ficha' : 'al menos un proyecto'}</span>}
            </div>
          </div>
        )
      })}
    </section>
  )
}
