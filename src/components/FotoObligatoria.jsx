import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { achicar, guardarFoto, recortar } from '../lib/fotoCara'
import Logo from './Logo'
import '../styles/registro-vendedor.css'

// FOTO OBLIGATORIA (22 dic 2026, pedido del dueño): quien no tiene foto en su perfil no pasa al
// panel hasta tomarse una selfie o subir una. Va en App (Protected), alrededor de todo el panel.
// Si el superusuario le quita la foto en Usuarios (borrosa, no es su cara), se le vuelve a pedir.
// En el celular la selfie abre la cámara del teléfono; en la PC, la cámara web dentro de la página.
// Si la foto no se puede GUARDAR (internet, servidor), se deja pasar esa vez: nadie se queda sin trabajar.
const esCelular = () => window.matchMedia('(pointer: coarse)').matches || !navigator.mediaDevices?.getUserMedia

export default function FotoObligatoria({ children }) {
  const { profile, ponerFoto, logout } = useAuth()
  const [saltar, setSaltar] = useState(false)
  if (!profile?.id || profile.avatar_url || saltar) return children
  return <Pedir profile={profile} ponerFoto={ponerFoto} logout={logout} alSaltar={() => setSaltar(true)} />
}

function Pedir({ profile, ponerFoto, logout, alSaltar }) {
  const [foto, setFoto] = useState('')
  const [camara, setCamara] = useState(null)     // la cámara web prendida (MediaStream)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fallo, setFallo] = useState(false)      // no se pudo guardar: se ofrece entrar sin foto
  const selfie = useRef(null), archivo = useRef(null), video = useRef(null)
  const vivo = useRef(true)

  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])
  // apaga la cámara al tomar la foto, cancelar o salir
  useEffect(() => {
    if (!camara) return
    if (video.current) video.current.srcObject = camara
    return () => camara.getTracks().forEach(t => t.stop())
  }, [camara])

  async function tomar() {
    setError('')
    if (esCelular()) return selfie.current.click()
    setBusy(true)
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      if (!vivo.current) return s.getTracks().forEach(t => t.stop())
      setFoto(''); setCamara(s)
    } catch (e) {
      setError(e?.name === 'NotAllowedError' ? 'La cámara está bloqueada. Permítela en el navegador o sube una foto.'
        : e?.name === 'NotFoundError' ? 'Esta computadora no tiene cámara. Sube una foto.'
          : 'No se pudo abrir la cámara. Cierra otros programas que la usen o sube una foto.')
    }
    setBusy(false)
  }
  function capturar() {
    const v = video.current
    if (!v?.videoWidth) return setError('La cámara todavía está abriendo. Intenta otra vez.')
    setFoto(recortar(v, v.videoWidth, v.videoHeight)); setCamara(null); setError('')
  }
  async function elegir(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError('')
    try { const f = await achicar(file); setCamara(null); setFoto(f) } catch { setError('No se pudo leer esa imagen. Prueba con una JPG o PNG.') }
  }
  async function guardar() {
    setBusy(true); setError('')
    try { ponerFoto(await guardarFoto(profile.id, foto)) } catch (e) {
      setFallo(true)
      setError(/fetch|network|conexi/i.test(e?.message || '') ? 'Sin conexión. Revisa tu internet e intenta otra vez.' : 'No se pudo guardar tu foto: ' + (e?.message || e))
      setBusy(false)
    }
  }

  const n = (profile.full_name || '').trim().split(/\s+/)[0], nombre = n.charAt(0).toUpperCase() + n.slice(1).toLowerCase()
  return (
    <div className="rv">
      <header className="rv-cab"><span className="rv-logo"><Logo size={40} /></span>
        <h1>Falta tu foto</h1><p>{nombre ? nombre + ', la' : 'La'} necesitamos para identificarte en el sistema. Se pide una sola vez.</p></header>
      <main className="rv-pad">
        <div className="rv-selfie">
          {camara ? <video ref={video} autoPlay playsInline muted aria-label="Tu cámara" />
            : foto ? <img src={foto} alt="Tu foto" />
              : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h4l2-3h4l2 3h4v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8" /></svg>}
        </div>
        <p className="rv-m rv-cen">{foto && !camara ? '¿Se te ve bien la cara?' : 'De frente, con buena luz y la cara descubierta.'}</p>
        <input ref={selfie} type="file" accept="image/*" capture="user" hidden onChange={elegir} data-ayuda="Tu foto de frente, con la cara descubierta." />
        <input ref={archivo} type="file" accept="image/*" hidden onChange={elegir} data-ayuda="Una foto tuya de frente, con la cara descubierta (JPG o PNG)." />
        {error && <p className="rv-error" role="alert">{error}</p>}
        {camara ? <>
          <button type="button" className="rv-b s" onClick={capturar}>Tomar la foto</button>
          <button type="button" className="rv-b" onClick={() => { setCamara(null); setError('') }}>Cancelar</button>
        </> : <>
          {foto && <button type="button" className="rv-b p" disabled={busy} onClick={guardar}>{busy ? 'Guardando…' : 'Guardar y entrar'}</button>}
          <button type="button" className={'rv-b' + (foto ? '' : ' s')} disabled={busy} onClick={tomar}>{foto ? 'Tomar otra' : 'Tomar selfie'}</button>
          <button type="button" className="rv-b" disabled={busy} onClick={() => archivo.current.click()}>{foto ? 'Subir otra foto' : 'Subir una foto'}</button>
        </>}
        {fallo && !busy && <button type="button" className="rv-b" onClick={alSaltar}>Entrar por ahora sin foto</button>}
        <button type="button" className="rv-link" onClick={logout}>Cerrar sesión</button>
      </main>
    </div>
  )
}
