import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import '../styles/ayuda.css'

// AYUDA AL PASAR EL MOUSE (7 dic 2026). Cada campo del panel (input, select, textarea,
// casilla) lleva su explicación en el atributo data-ayuda="…". Este componente, montado UNA
// vez en main.jsx, escucha el mouse en toda la página y muestra la burbuja cuando el mouse
// se queda sobre el campo o sobre su <label>. No hace falta tocar nada más en cada pantalla:
// con poner data-ayuda en el campo, ya sale.
//   · Texto con saltos de línea (\n) se respeta.
//   · Se apaga con el botón "?" del pie del menú (Preferencias) y queda guardado en la PC.
//   · En celular (sin mouse) no aparece.
export const PREF_AYUDA = 'urbis.pref.ayuda'
export function ayudasPrendidas() {
  try { return localStorage.getItem(PREF_AYUDA) !== '0' } catch { return true }
}

const ESPERA_MS = 450

// el elemento que tiene la ayuda: el mismo, uno de sus padres, o el campo dentro del <label>
function conAyuda(el) {
  if (!el || el.nodeType !== 1) return null
  const propio = el.closest('[data-ayuda]')
  if (propio) return propio
  const label = el.closest('label')
  if (label) {
    const adentro = label.querySelector('[data-ayuda]')
    if (adentro) return adentro
    if (label.htmlFor) {
      const ligado = document.getElementById(label.htmlFor)
      if (ligado?.dataset?.ayuda) return ligado
    }
  }
  return null
}

export default function AyudaCampos() {
  const [ver, setVer] = useState(null)   // { texto, rect }
  const [pos, setPos] = useState(null)
  const caja = useRef(null)
  const actual = useRef(null)
  const reloj = useRef(null)
  const quitado = useRef(null)   // { el, t }: el title apartado mientras se ve la burbuja

  useEffect(() => {
    if (window.matchMedia && !window.matchMedia('(hover: hover)').matches) return
    const devolverTitle = () => {
      const q = quitado.current
      if (q && q.el.isConnected && !q.el.hasAttribute('title')) q.el.setAttribute('title', q.t)
      quitado.current = null
    }
    const ocultar = () => {
      clearTimeout(reloj.current)
      devolverTitle()
      actual.current = null
      setVer(null)
    }
    const sobre = e => {
      if (!ayudasPrendidas()) return
      const el = conAyuda(e.target)
      if (el === actual.current) return
      clearTimeout(reloj.current)
      devolverTitle()
      actual.current = el
      setVer(null)
      if (!el) return
      const texto = (el.getAttribute('data-ayuda') || '').trim()
      if (!texto) return
      // si además tiene title, el navegador sacaría su propio cartelito encima: se aparta
      // mientras el mouse está encima y se devuelve al salir (el title también es el
      // mensaje del navegador cuando un campo con pattern está mal escrito)
      if (el.hasAttribute('title')) { quitado.current = { el, t: el.getAttribute('title') }; el.removeAttribute('title') }
      reloj.current = setTimeout(() => {
        if (actual.current !== el || !el.isConnected) return
        setPos(null)
        setVer({ texto, rect: el.getBoundingClientRect() })
      }, ESPERA_MS)
    }
    const fuera = e => { if (!e.relatedTarget) ocultar() }
    document.addEventListener('mouseover', sobre, true)
    document.addEventListener('mouseout', fuera, true)
    // escribiendo, haciendo clic o moviendo la pantalla: la burbuja estorba
    for (const ev of ['keydown', 'mousedown', 'wheel']) window.addEventListener(ev, ocultar, true)
    window.addEventListener('scroll', ocultar, true)
    window.addEventListener('blur', ocultar)
    return () => {
      clearTimeout(reloj.current)
      document.removeEventListener('mouseover', sobre, true)
      document.removeEventListener('mouseout', fuera, true)
      for (const ev of ['keydown', 'mousedown', 'wheel']) window.removeEventListener(ev, ocultar, true)
      window.removeEventListener('scroll', ocultar, true)
      window.removeEventListener('blur', ocultar)
    }
  }, [])

  // abajo del campo; si no entra, arriba. Nunca fuera de la pantalla.
  useLayoutEffect(() => {
    if (!ver || !caja.current) return
    const r = ver.rect
    const b = caja.current.getBoundingClientRect()
    const m = 8
    let top = r.bottom + m
    let arriba = false
    if (top + b.height > window.innerHeight - m && r.top - b.height - m > m) { top = r.top - b.height - m; arriba = true }
    let left = Math.min(Math.max(m, r.left), window.innerWidth - b.width - m)
    setPos({ top, left: Math.max(m, left), arriba })
  }, [ver])

  if (!ver) return null
  return (
    <div ref={caja} role="tooltip" className={'ayuda-burbuja' + (pos?.arriba ? ' arriba' : '')}
      style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999, visibility: 'hidden' }}>
      <span className="ayuda-i" aria-hidden="true">?</span>
      <span className="ayuda-txt">{ver.texto}</span>
    </div>
  )
}
