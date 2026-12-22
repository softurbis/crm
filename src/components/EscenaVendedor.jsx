import { useEffect, useRef } from 'react'

// EL TERRENO DEL VENDEDOR (22 dic 2026): la portada de su inicio. Un paisaje de Ucayali
// (laguna, monte y palmeras) que cambia con la hora, y delante una manzana de lotes: cada
// venta del mes prende una casa; los lotes que faltan para la meta quedan marcados.
// Todo es SVG dibujado aquí: no baja ninguna imagen.
const MOMENTOS = {
  amanecer: { cielo: ['#2c4a6e', '#e58f6b', '#ffd59a'], astro: '#fff1c9', ax: 760, ay: 150, monte: ['#3f5a5c', '#24423b'], agua: ['#f2b186', '#5d7c86'], campo: ['#4e7a45', '#23452c'] },
  dia: { cielo: ['#1f6fa8', '#6bb6d6', '#d8f0e6'], astro: '#fffbe0', ax: 800, ay: 122, monte: ['#4d8a6b', '#2b6246'], agua: ['#a9dbe2', '#4a9aac'], campo: ['#6ba84c', '#2f6a36'] },
  atardecer: { cielo: ['#3a2a5c', '#d4577b', '#ffb765'], astro: '#ffe2a0', ax: 770, ay: 165, monte: ['#54385a', '#2b2a40'], agua: ['#f59a72', '#6b4a78'], campo: ['#5b6b3a', '#26392a'] },
  noche: { cielo: ['#060d1f', '#12284a', '#2b4c66'], astro: '#eef3ff', ax: 790, ay: 116, monte: ['#17303b', '#0c1f24'], agua: ['#5c86a0', '#16334a'], campo: ['#24502f', '#0d2417'] },
}
export function momentoDe(h) {
  return h >= 5 && h < 9 ? 'amanecer' : h >= 9 && h < 17 ? 'dia' : h >= 17 && h < 19 ? 'atardecer' : 'noche'
}

const FILAS = 3, COLS = 8, Y0 = 312, ALTO = 188
// la manzana en perspectiva: más ancha cuanto más cerca
const py = r => Y0 + ALTO * Math.pow(r / FILAS, 1.45)
const px = (c, y) => 500 + (c / COLS - 0.5) * (620 + (y - Y0) * 3.3)
const LOTES = []
for (let r = FILAS - 1; r >= 0; r--) for (let c = 0; c < COLS; c++) {
  const a = py(r) + 3, b = py(r + 1) - 3, m = 0.06
  LOTES.push({ r, c, x: (px(c + 0.5, (a + b) / 2)), y: a + (b - a) * 0.66, e: 0.55 + r * 0.28,
    p: [[px(c + m, a), a], [px(c + 1 - m, a), a], [px(c + 1 - m, b), b], [px(c + m, b), b]].map(q => q.map(n => n.toFixed(1)).join(',')).join(' ') })
}
// se llenan desde el centro de la fila de adelante hacia los lados, para que se vean
const ORDEN = [...LOTES].sort((a, b) => b.r - a.r || Math.abs(a.c - 3.6) - Math.abs(b.c - 3.6))

const ESTRELLAS = Array.from({ length: 46 }, (_, i) => [(i * 197) % 1000, (i * 83) % 190, 0.7 + (i % 4) * 0.35, (i % 7) * 0.6])
const LUCES = Array.from({ length: 16 }, (_, i) => [60 + (i * 271) % 880, 300 + (i * 67) % 170, (i % 8) * 0.8])

const Palmera = ({ x, y, s, c }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" stroke={c} strokeLinecap="round">
    <path d="M0 0C3-30 2-58 8-86" strokeWidth="5" />
    <path d="M8-86C-8-104-28-100-38-82M8-86C-2-112-22-122-38-112M8-86C8-116 20-128 36-126M8-86C24-108 42-104 52-86M8-86C28-94 44-84 48-66M8-86C-8-90-22-80-26-64" strokeWidth="6" />
  </g>
)

function Casa({ x, y, e, i, noche }) {
  return (
    <g className="ev-casa" style={{ '--i': i }} transform={`translate(${x} ${y}) scale(${e})`}>
      <g className="ev-casa-in">
        <ellipse cx="2" cy="3" rx="40" ry="8" fill="#000" opacity=".22" />
        <path d="M-26 0V-30H26V0Z" fill="#fff6e2" /><path d="M8 0V-30H26V0Z" fill="#e6d3b0" />
        <path d="M-34-28 0-54 34-28Z" fill="#d9573a" /><path d="M0-54 34-28H12Z" fill="#b8432b" />
        <path d="M-6 0V-18H6V0Z" fill="#6a4326" />
        <path className="ev-vent" d="M-21-22h10v9h-10zM12-22h9v9h-9z" fill={noche ? '#ffd76a' : '#8fd3e8'} />
      </g>
    </g>
  )
}

export default function EscenaVendedor({ hora, ventas = 0, meta = 0 }) {
  const ref = useRef(null)
  const mom = momentoDe(hora)
  const k = MOMENTOS[mom], noche = mom === 'noche'
  const con = Math.min(ventas, ORDEN.length)
  const hasta = Math.min(Math.max(meta, con + 1), ORDEN.length)

  // profundidad: el paisaje se mueve un poco con el mouse (en el celular, con el scroll)
  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let cuadro = 0
    const poner = (x, y) => { cancelAnimationFrame(cuadro); cuadro = requestAnimationFrame(() => { el.style.setProperty('--px', x.toFixed(3)); el.style.setProperty('--py', y.toFixed(3)) }) }
    const mover = e => { if (e.pointerType === 'mouse') { const r = el.getBoundingClientRect(); poner((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5) } }
    const bajar = () => { const r = el.getBoundingClientRect(); if (r.bottom > 0) poner(0, Math.max(-0.5, Math.min(0.5, r.top / r.height))) }
    const caja = el.parentElement
    caja.addEventListener('pointermove', mover)
    window.addEventListener('scroll', bajar, { passive: true })
    return () => { cancelAnimationFrame(cuadro); caja.removeEventListener('pointermove', mover); window.removeEventListener('scroll', bajar) }
  }, [])

  return (
    <svg ref={ref} className={'ev ev-' + mom} viewBox="0 0 1000 500" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="ev-cielo" x1="0" y1="0" x2="0" y2="1">{k.cielo.map((c, i) => <stop key={i} offset={[0, 0.55, 1][i]} stopColor={c} />)}</linearGradient>
        <linearGradient id="ev-agua" x1="0" y1="0" x2="0" y2="1">{k.agua.map((c, i) => <stop key={i} offset={i} stopColor={c} />)}</linearGradient>
        <linearGradient id="ev-campo" x1="0" y1="0" x2="0" y2="1">{k.campo.map((c, i) => <stop key={i} offset={i} stopColor={c} />)}</linearGradient>
        <radialGradient id="ev-halo"><stop offset="0" stopColor={k.astro} stopOpacity=".75" /><stop offset="1" stopColor={k.astro} stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="1000" height="300" fill="url(#ev-cielo)" />
      {noche && ESTRELLAS.map(([x, y, r, d], i) => <circle key={i} className="ev-estrella" cx={x} cy={y} r={r} fill="#fff" style={{ '--d': d + 's' }} />)}
      <g className="ev-capa ev-lejos"><g className="ev-astro">
        <circle cx={k.ax} cy={k.ay} r="150" fill="url(#ev-halo)" />
        {noche ? <path d={`M${k.ax} ${k.ay - 26}a26 26 0 1 1-22 40a24 24 0 0 0 22-40z`} fill={k.astro} /> : <circle cx={k.ax} cy={k.ay} r="34" fill={k.astro} />}
      </g></g>
      {!noche && (
        <g fill="#fff" opacity={mom === 'dia' ? 0.75 : 0.28}>
          <g transform="translate(330 -20)"><path className="ev-nube" d="M90 118c8-20 34-24 48-10 12-16 44-10 46 10 20-2 30 18 14 24H88c-20-2-18-24 2-24Z" /></g>
          <path className="ev-nube n2" d="M520 74c6-15 26-18 37-8 9-12 34-8 35 8 15-2 23 13 11 18h-84c-16-1-14-18 1-18Z" />
        </g>
      )}
      <g className="ev-capa ev-medio">
        <path fill={k.monte[0]} d="M-60 262C0 236 40 246 90 238s70-26 130-14 80 8 130-4 90-16 150 2 90 14 150 2 90-20 150-4 100 8 140 0 80 10 120 20v60H-60Z" />
        <path fill={k.monte[1]} d="M-60 276c50-16 70-4 120-10s60-18 120-8 90 12 140 4 80-14 140-4 90 10 150 2 90-12 150-2 90 8 140 0 90 6 160 14v34H-60Z" />
        <g className="ev-palmas"><Palmera x={905} y={284} s={1.05} c={k.monte[1]} /><Palmera x={852} y={284} s={0.6} c={k.monte[1]} /><Palmera x={962} y={284} s={0.74} c={k.monte[1]} /></g>
      </g>
      <rect y="280" width="1000" height="34" fill="url(#ev-agua)" />
      <g className="ev-reflejo" stroke="#fff" strokeLinecap="round" strokeWidth="1.6" opacity=".5">
        {[[k.ax - 60, 288, 120], [k.ax - 34, 295, 74], [k.ax - 50, 302, 98], [180, 292, 60], [420, 299, 46]].map(([x, y, w], i) =>
          <path key={i} className="ev-brillo" style={{ '--d': i * 0.7 + 's' }} d={`M${x} ${y}h${w}`} />)}
      </g>
      <g className="ev-capa ev-cerca">
        <path fill="url(#ev-campo)" d="M-60 310Q500 300 1060 310V540H-60Z" />
        {ORDEN.map((l, i) => (
          <polygon key={l.r + '-' + l.c} points={l.p} className={'ev-lote' + (i < con ? ' vendido' : i === con ? ' sigue' : i < hasta ? ' meta' : '')} style={{ '--i': i }} />
        ))}
        {[...ORDEN.slice(0, con)].reverse().map(l => <Casa key={l.r + '-' + l.c} x={l.x} y={l.y} e={l.e} i={ORDEN.indexOf(l)} noche={noche} />)}
        {ORDEN[con] && (
          <g transform={`translate(${ORDEN[con].x} ${ORDEN[con].y}) scale(${ORDEN[con].e})`}><g className="ev-pin">
            <path d="M0 0C-7-16-20-24-20-38a20 20 0 0 1 40 0C20-24 7-16 0 0Z" fill="#ffc42e" /><path d="M-9-39 0-47l9 8v11H-9Z" fill="#24402e" />
          </g></g>
        )}
      </g>
      {(noche || mom === 'atardecer') && LUCES.map(([x, y, d], i) => <circle key={i} className="ev-luz" cx={x} cy={y} r="2.4" fill="#ffe98a" style={{ '--d': d + 's' }} />)}
    </svg>
  )
}
