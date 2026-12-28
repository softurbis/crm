import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import '../styles/chat-celular.css'

// UN CHAT EN EL CELULAR (28 dic 2026): la lista ocupa la pantalla y, al tocar un chat, el chat la
// ocupa entera, como en WhatsApp. Antes se abría DEBAJO de la lista y la cabecera se comía el alto:
// a los mensajes les quedaban 0 píxeles. La misma medida está en styles/chat-celular.css.
//   const volver = useChatCelular(!!sel, () => setSel(null))   →   <button onClick={volver}>←</button>
const MEDIDA = '(max-width: 860px), (max-height: 500px)'

export function useChatCelular(abierto, cerrar) {
  const nav = useNavigate(), loc = useLocation()
  const enHistorial = !!loc.state?.chatAbierto
  const antes = useRef(enHistorial)

  // El "atrás" del teléfono cierra el chat y vuelve a la lista, no sale de la pantalla
  useEffect(() => {
    if (abierto && !enHistorial && window.matchMedia(MEDIDA).matches) nav(loc.pathname + loc.search, { state: { ...loc.state, chatAbierto: true } })
  }, [abierto])
  useEffect(() => {
    if (antes.current && !enHistorial) cerrar()
    antes.current = enHistorial
  }, [enHistorial])

  // Con el teclado abierto el chat se achica a lo que se ve: la caja de escribir queda encima del
  // teclado y los últimos mensajes siguen a la vista
  useEffect(() => {
    const vv = window.visualViewport, raiz = document.documentElement
    if (!abierto || !vv) return
    let alto = 0
    const medir = () => {
      if (vv.scale > 1.01) return            // está ampliando con los dedos, no es el teclado
      const falta = alto - vv.height
      alto = vv.height
      raiz.style.setProperty('--chat-alto', vv.height + 'px')
      raiz.style.setProperty('--chat-arriba', vv.offsetTop + 'px')
      if (falta > 0) { const m = document.querySelector('.chat-cel.abierto .chat-msgs'); if (m) m.scrollTop += falta }
    }
    medir()
    vv.addEventListener('resize', medir); vv.addEventListener('scroll', medir)
    return () => {
      vv.removeEventListener('resize', medir); vv.removeEventListener('scroll', medir)
      raiz.style.removeProperty('--chat-alto'); raiz.style.removeProperty('--chat-arriba')
    }
  }, [abierto])

  return () => { if (enHistorial) nav(-1); else cerrar() }
}
