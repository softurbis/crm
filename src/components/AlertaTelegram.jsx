import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { soloCelular } from '../lib/celular'
import '../styles/alerta-telegram.css'

// CONECTA TU TELEGRAM (22 dic 2026, sql/291): los avisos del sistema a cada persona llegan por
// Telegram. Mientras un usuario (de cualquier rol) no lo conecte, esta alerta se queda en su
// panel con los pasos; se da cuenta sola cuando ya quedó conectado. La pone Layout.
const BOT = 'UrbisAgenteBot'
const ABRIR = `https://t.me/${BOT}?start=vincular`      // /start → el bot contesta con el botón "Compartir mi número"
const conEspacios = c => String(c || '').replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')

const Avion = () => <svg className="tg-avion" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="#2aa1da" /><path fill="#fff" d="M35.6 13.4 10.9 23c-1.6.7-1.6 1.6-.3 2l6.3 2 2.4 7.4c.3.9.6 1.1 1.2.5l3.5-3.2 6.7 4.9c1.2.7 2 .3 2.3-1.1l4.1-20.2c.4-1.7-.4-2.4-1.5-1.9ZM18 26.500 31.400 18c.7-.4 1.200-.2.7.3L21.200 28.200l-.4 4.300Z" /></svg>

// corta (AvisosArriba): mientras no se abra es un botón de la línea de avisos, no un recuadro entero
export default function AlertaTelegram({ corta = false }) {
  const { role, profile } = useAuth()
  const [tg, setTg] = useState(null)             // { conectado, celular, sugerido } · null = no se sabe, no se muestra
  const [abierta, setAbierta] = useState(false)
  const [cel, setCel] = useState(null)           // el campo del celular: null = no se está editando
  const [listo, setListo] = useState(false)      // se conectó recién, estando aquí
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const faltaba = useRef(false)
  const vende = role === 'asesor'
  const hay = !!profile?.id

  const poner = useCallback(d => {
    if (!d) return
    if (d.conectado && faltaba.current) setListo(true)
    faltaba.current = !d.conectado
    setTg(d)
  }, [])
  const ver = useCallback(async () => {
    const { data, error } = await supabase.rpc('mi_telegram')
    if (!error) poner(data)
  }, [poner])

  const falta = !!tg && !tg.conectado
  useEffect(() => { if (hay) ver() }, [hay, ver])
  // con los pasos abiertos pregunta cada 5 s; si no, al volver a la pantalla
  useEffect(() => {
    if (!hay || !falta) return
    const t = abierta && setInterval(() => { if (!document.hidden) ver() }, 5000)
    const volver = () => { if (!document.hidden) ver() }
    document.addEventListener('visibilitychange', volver)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', volver) }
  }, [hay, falta, abierta, ver])

  async function guardar(e) {
    e.preventDefault()
    const c = soloCelular(cel ?? tg.sugerido ?? '')
    if (!c) return setError('El celular tiene 9 números y empieza con 9.')
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('mi_telegram_celular', { p_cel: c })
    setBusy(false)
    if (error) return setError(/fetch|network/i.test(error.message) ? 'Sin conexión. Revisa tu internet e intenta otra vez.' : error.message)
    setCel(null); poner(data)
  }
  const soy = '/soy 51' + (tg?.celular || '')
  const copiar = async () => { try { await navigator.clipboard.writeText(soy); setCopiado(true); setTimeout(() => setCopiado(false), 2500) } catch { /* lo escribe a mano */ } }

  if (!hay || !tg) return null
  if (tg.conectado) return listo ? (
    <section className="tg-alerta ok" role="status">
      <div className="tg-cab"><Avion /><div><h2>Telegram conectado</h2><p>{vende ? 'Desde ahora te avisamos por ahí de tus prospectos y a quién llamar.' : 'Desde ahora te llegan por ahí los avisos del sistema.'}</p></div>
        <button type="button" className="tg-b" onClick={() => setListo(false)}>Entendido</button></div>
    </section>) : null

  if (corta && !abierta) return (
    <button type="button" className="av-b tg" onClick={() => setAbierta(true)}
      data-ayuda="Sin Telegram no te llegan al celular los avisos del sistema. Toca para conectarlo en tres pasos."><Avion /><span><span className="av-largo">Conecta tu </span>Telegram</span></button>
  )
  const pideCel = !tg.celular || cel !== null
  return (
    <section className="tg-alerta" aria-label="Conecta tu Telegram">
      <div className="tg-cab">
        <Avion />
        <div><h2>Conecta tu Telegram</h2><p>{vende ? 'Sin él no te llegan los avisos de prospectos nuevos ni a quién llamar.' : 'Sin él no te llegan al celular los avisos del sistema.'}</p></div>
        <button type="button" className={'tg-b' + (abierta ? '' : ' p')} aria-expanded={abierta} onClick={() => setAbierta(v => !v)}>{abierta ? 'Ocultar' : 'Conectar'}</button>
      </div>
      {abierta && (pideCel ? (
        <form className="tg-cel" onSubmit={guardar} noValidate>
          <label>¿Con qué celular usas Telegram?
            <input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={15} placeholder="987 654 321" value={cel ?? tg.sugerido ?? ''} onChange={e => { setCel(e.target.value); setError('') }}
              data-ayuda="Tu celular de 9 números, el mismo con el que abriste tu cuenta de Telegram. A ese número te llegan los avisos." /></label>
          {error && <p className="tg-error" role="alert">{error}</p>}
          <div className="tg-fila"><button className="tg-b p" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y seguir'}</button>
            {tg.celular && <button type="button" className="tg-b" onClick={() => { setCel(null); setError('') }}>Cancelar</button>}</div>
        </form>
      ) : <>
        <ol className="tg-pasos">
          <li><b>Abre nuestro chat en Telegram</b>
            <span>Se llama Urbis Agente (@{BOT}). ¿No tienes Telegram? <a href="https://telegram.org/dl" target="_blank" rel="noopener noreferrer">Descárgalo gratis</a> y crea tu cuenta con el {conEspacios(tg.celular)}.</span>
            <a className="tg-b p" href={ABRIR} target="_blank" rel="noopener noreferrer">Abrir Telegram</a></li>
          <li><b>Toca Iniciar y luego «📱 Compartir mi número»</b>
            <span>El botón sale abajo, donde se escribe. Acepta compartirlo.</span></li>
          <li><b>Vuelve a esta pantalla</b>
            <span>La alerta se quita sola cuando quedes conectado.</span></li>
        </ol>
        <p className="tg-espera" role="status"><i />Esperando la conexión del {conEspacios(tg.celular)}</p>
        <details className="tg-otro"><summary>El bot no reconoce mi número</summary>
          <p>Si tu Telegram está en otro número, escríbele esto al bot. Te manda un código por WhatsApp al {conEspacios(tg.celular)} y lo escribes en ese mismo chat.</p>
          <div className="tg-fila"><code>{soy}</code><button type="button" className="tg-b" onClick={copiar}>{copiado ? 'Copiado' : 'Copiar'}</button></div>
          <p>¿El {conEspacios(tg.celular)} no es tu celular? <button type="button" className="tg-link" onClick={() => setCel('')}>Corregir el número</button></p>
        </details>
      </>)}
    </section>
  )
}
