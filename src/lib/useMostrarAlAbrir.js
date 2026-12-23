import { useEffect, useRef } from 'react'

// Un formulario que se abre fuera de la vista parece que no se abrió (22 dic 2026: "Solicitar
// gasto" quedaba dos pantallas más abajo). Al abrirse, la página baja sola hasta él.
//   const refForm = useMostrarAlAbrir(show)   →   <form ref={refForm} …>
export function useMostrarAlAbrir(abierto) {
  const ref = useRef(null)
  useEffect(() => {
    if (!abierto) return
    const t = setTimeout(() => {
      const el = ref.current
      if (!el) return
      const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      el.classList.add('se-abre')
      el.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' })
    }, 60)
    return () => clearTimeout(t)
  }, [abierto])
  return ref
}
