import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import Logo from '../components/Logo'
import InstalarApp from '../components/InstalarApp'
import { soloCelular } from '../lib/celular'
import '../styles/registro-vendedor.css'

// REGISTRO DE VENDEDORES (22 dic 2026, sql/284): a donde manda el QR de la oficina.
// /vendedores/registro, pública. NO crea la cuenta: deja una solicitud que el superusuario
// aprueba en Vendedores. El enlace a su solicitud (token) queda en ESTE teléfono para que,
// al volver a abrir la página, vea si ya lo aprobaron. La clave y el PIN no se guardan aquí.
const LS = 'urbis.vendedor.solicitud'
const leer = () => { try { return JSON.parse(localStorage.getItem(LS) || 'null') } catch { return null } }
const poner = v => { try { v ? localStorage.setItem(LS, JSON.stringify(v)) : localStorage.removeItem(LS) } catch { /* sin memoria */ } }
const PASOS = 3

// la selfie, cuadrada y liviana (480 px): alcanza para reconocer a la persona
async function achicar(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise((ok, mal) => { img.onload = ok; img.onerror = mal; img.src = url })
    const lado = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas')
    c.width = c.height = Math.min(480, lado)
    c.getContext('2d').drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.78)
  } finally { URL.revokeObjectURL(url) }
}
const pinFacil = p => /^(.)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p)

export default function RegistroVendedor() {
  const [sol, setSol] = useState(leer)           // { token, cel } si ya envió su registro
  const [estado, setEstado] = useState(null)     // pendiente | aprobada | rechazada
  const [paso, setPaso] = useState(0)
  const [f, setF] = useState({ ya_vendio: false, dni: '', nombre: '', cel: '', foto: '', clave: '', pin: '', acepta: false })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const camara = useRef(null)
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); setError('') }
  const ir = n => { setError(''); setPaso(n); window.scrollTo(0, 0) }

  // mientras espera, pregunta solo cada 20 s y al volver a la pantalla
  useEffect(() => {
    if (!sol?.token || (estado && estado !== 'pendiente')) return
    let vivo = true
    const ver = async () => {
      const { data, error } = await supabase.rpc('vendedor_solicitud_estado', { p_token: sol.token })
      if (!vivo || error) return
      if (!data) { poner(null); setSol(null); return }
      setEstado(data.estado)
    }
    ver()
    const t = setInterval(() => { if (!document.hidden) ver() }, 20000)
    const alVolver = () => { if (!document.hidden) ver() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [sol, estado])

  function datos(e) {
    e.preventDefault()
    if (!/^\d{8,12}$/.test(f.dni)) return setError('Revisa tu DNI: tiene 8 números.')
    if (f.nombre.trim().length < 6 || !/\S\s+\S/.test(f.nombre.trim())) return setError('Escribe tus nombres y apellidos.')
    if (!soloCelular(f.cel)) return setError('El celular tiene 9 números y empieza con 9.')
    ir(2)
  }
  async function foto(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { set('foto', await achicar(file)) } catch { setError('No se pudo leer esa foto. Toma otra.') }
  }
  async function enviar(e) {
    e.preventDefault()
    if (f.clave.trim().length < 8) return setError('La clave debe tener al menos 8 letras o números.')
    if (!/^\d{4}$/.test(f.pin)) return setError('El PIN tiene 4 números.')
    if (pinFacil(f.pin)) return setError('PIN muy fácil: no uses números iguales ni seguidos.')
    if (!f.acepta) return setError('Marca la casilla para que podamos usar tus datos.')
    setBusy(true); setError('')
    const cel = soloCelular(f.cel)
    const { data, error } = await supabase.rpc('vendedor_solicitar', { p: { dni: f.dni, nombre: f.nombre, celular: cel, ya_vendio: f.ya_vendio, foto: f.foto, clave: f.clave.trim(), pin: f.pin, acepta: f.acepta } })
    setBusy(false)
    if (error) {
      const m = error.message || ''
      return setError(/fetch|network/i.test(m) ? 'Sin conexión. Revisa tu internet e intenta otra vez.'
        : /schema cache|could not find/i.test(m) ? 'El registro todavía no está habilitado. Avísale al administrador.' : m)
    }
    const s = { token: data.token, cel }
    poner(s)
    try { localStorage.setItem('urbis.vendedor.cel', cel) } catch { /* sin memoria */ }   // /vendedores lo trae escrito
    setSol(s); setEstado('pendiente'); window.scrollTo(0, 0)
    setF({ ya_vendio: false, dni: '', nombre: '', cel: '', foto: '', clave: '', pin: '', acepta: false }); setPaso(0)
  }

  const Marco = (titulo, bajada, cuerpo) => (
    <div className="rv">
      <header className="rv-cab"><span className="rv-logo"><Logo size={40} /></span><h1>{titulo}</h1><p>{bajada}</p></header>
      <main className="rv-pad">
        {paso > 0 && !sol && <div className="rv-pasos" role="img" aria-label={`Paso ${paso} de ${PASOS}`}>{[1, 2, 3].map(n => <i key={n} className={n <= paso ? 'on' : ''} />)}</div>}
        {cuerpo}
      </main>
    </div>
  )
  const Error = error && <p className="rv-error" role="alert">{error}</p>

  if (sol) {
    if (estado === 'aprobada') return Marco('Ya te aprobaron', 'Entra con tu celular y la clave que creaste.', <>
      <Link className="rv-b s" to="/vendedores" onClick={() => poner(null)}>Entrar a la app</Link>
      <p className="rv-m">Déjala en la pantalla de tu celular para abrirla como cualquier app.</p>
      <InstalarApp style={{ fontSize: 16, minHeight: 52, color: '#24402e', borderColor: '#24402e' }} />
    </>)
    if (estado === 'rechazada') return Marco('Registro no aprobado', 'Acércate a la oficina para revisar tus datos.',
      <button type="button" className="rv-b" onClick={() => { poner(null); setSol(null); setEstado(null) }}>Registrarme de nuevo</button>)
    return Marco('Registro enviado', 'Falta que el administrador te apruebe.', <>
      <p className="rv-aviso">Puedes cerrar esta página. Para ver si ya te aprobaron, vuelve a abrirla en este mismo celular.</p>
      <p className="rv-m">Entrarás con tu celular terminado en {String(sol.cel || '').slice(-3)}.</p>
    </>)
  }

  if (paso === 0) return Marco('Vende con Urbis', 'Regístrate con tu DNI.', <>
    <button type="button" className="rv-op" onClick={() => { set('ya_vendio', false); ir(1) }}><b>Soy nuevo</b><span>Nunca he vendido con Urbis</span></button>
    <button type="button" className="rv-op" onClick={() => { set('ya_vendio', true); ir(1) }}><b>Ya vendí con Urbis</b><span>Tengo ventas, pero no entro al sistema</span></button>
    <Link className="rv-op" to="/vendedores"><b>Ya tengo mi clave</b><span>Entrar a la app</span></Link>
  </>)

  if (paso === 1) return Marco('Tus datos', f.ya_vendio ? 'Con esto te unimos a tus ventas anteriores.' : 'Como aparecen en tu DNI.', (
    <form className="rv-form" onSubmit={datos} noValidate>
      <label>DNI<input inputMode="numeric" autoComplete="off" maxLength={12} placeholder="8 números" value={f.dni} onChange={e => set('dni', e.target.value.replace(/\D/g, ''))}
        data-ayuda="Tu número de DNI, 8 dígitos. También se acepta carné de extranjería (9 a 12 dígitos)." /></label>
      <label>Nombres y apellidos<input autoComplete="name" maxLength={120} value={f.nombre} onChange={e => set('nombre', e.target.value)}
        data-ayuda="Tus nombres y apellidos completos, como están en tu DNI. El administrador los compara con RENIEC." /></label>
      <label>Celular<span className="rv-m">Será tu usuario</span><input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={15} placeholder="987 654 321" value={f.cel} onChange={e => set('cel', e.target.value)}
        data-ayuda="Tu celular de 9 dígitos que empieza con 9. Con este número vas a entrar a la app." /></label>
      {Error}
      <button className="rv-b p">Continuar</button>
      <button type="button" className="rv-b" onClick={() => ir(0)}>Volver</button>
    </form>))

  if (paso === 2) return Marco('Tu foto', 'Para que el administrador confirme que eres tú.', <>
    <div className="rv-selfie">{f.foto ? <img src={f.foto} alt="Tu foto" /> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h4l2-3h4l2 3h4v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8" /></svg>}</div>
    <input ref={camara} type="file" accept="image/*" capture="user" hidden onChange={foto} data-ayuda="Tu foto de frente, con la cara descubierta." />
    <button type="button" className={'rv-b' + (f.foto ? '' : ' s')} onClick={() => camara.current.click()}>{f.foto ? 'Tomar otra' : 'Tomar selfie'}</button>
    {Error}
    <button type="button" className="rv-b p" disabled={!f.foto} onClick={() => ir(3)}>Continuar</button>
    <button type="button" className="rv-b" onClick={() => ir(1)}>Volver</button>
  </>)

  return Marco('Crea tu clave', 'La usarás al entrar. El PIN es para el día a día.', (
    <form className="rv-form" onSubmit={enviar} noValidate>
      <label>Clave<span className="rv-m">8 letras o números, como mínimo</span><input type="password" autoComplete="new-password" maxLength={60} value={f.clave} onChange={e => set('clave', e.target.value)}
        data-ayuda="La clave con la que entrarás la primera vez o si cambias de celular. Mínimo 8 letras o números." /></label>
      <label>PIN de 4 números<input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={f.pin} onChange={e => set('pin', e.target.value.replace(/\D/g, ''))}
        data-ayuda="4 números para desbloquear la app cada día. No uses números iguales (1111) ni seguidos (1234)." /></label>
      <label className="rv-check"><input type="checkbox" checked={f.acepta} onChange={e => set('acepta', e.target.checked)}
        data-ayuda="Autorizas a Urbis a usar tu DNI, celular y foto para revisar tu registro y darte acceso." /><span>Acepto que Urbis use mi DNI, celular y foto para revisar mi registro y darme acceso.</span></label>
      {Error}
      <button className="rv-b s" disabled={busy}>{busy ? 'Enviando…' : 'Enviar mi registro'}</button>
      <button type="button" className="rv-b" disabled={busy} onClick={() => ir(2)}>Volver</button>
    </form>))
}
