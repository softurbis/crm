import { useState, useEffect, useRef } from 'react'
import { useParams, Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { srcsetDe, medianaDe } from '../lib/imagenesWeb'
import { contar } from '../lib/contador'
import { useLotesLanding, hayPlanoLanding, libresDe, PlanoLanding, Calculadora } from '../components/LandingLotes'
import '../styles/landing.css'

// archivos públicos en R2 (portadas de los recorridos: recorridos/<proyecto>/og-3d.jpg y og-fotos.jpg)
const R2_PUBLICO = 'https://pub-04e0a91c024a4012960f304ed7528b55.r2.dev'

// Landing PÚBLICA de un proyecto (sin login): /p/<slug>. Lee la vista segura
// pub_landing (solo landings activas; sql/78). Si la landing sigue apagada y
// quien entra tiene sesión, se arma el borrador desde las tablas como VISTA
// PREVIA. Todo el contenido se edita en Corretaje → Proyectos → Landing.
// Las fotos traen varios anchos (lib/imagenesWeb.js): cada <img> declara cuánto
// ocupa en pantalla (sizes) y el navegador baja solo el archivo que le toca.
//
// Movimiento: la portada rota las primeras fotos con un zoom lento, las
// secciones aparecen al bajar y una cinta de fotos corre sola. Todo se apaga
// si el visitante pidió "reducir movimiento" en su celular.

const MINUS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en'])
// los nombres de proyecto viven en MAYÚSCULAS en la base
const bonito = s => String(s || '').toLowerCase().split(/\s+/).filter(Boolean)
  .map((w, i) => (i > 0 && MINUS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ')
// "desde" se redondea hacia ARRIBA: nunca anunciar menos de lo que cuesta de verdad
const soles = n => 'S/ ' + Math.ceil(Number(n)).toLocaleString('es-PE')
const m2 = n => Number(n).toLocaleString('es-PE', { maximumFractionDigits: 2 })
const telWa = w => { const d = String(w || '').replace(/\D/g, ''); return d.length === 9 ? '51' + d : d }
const idYoutube = u => (String(u || '').match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/) || [])[1]
const sinMovimiento = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// La foto de "Cómo llegar" se reconoce por su título (se pone en el panel):
// primero rutas/accesos, si no hay, cualquier mapa o satelital.
const MAPA = [/ruta|acceso|llegar|croquis/i, /mapa|satelit|ubicaci|wayfinding|plano/i]

// Pie de todas las landings: quien la ve puede pedir una igual para su empresa
// (va al WhatsApp de Urbis Group, no al del proyecto)
const CREDITO_WSP = '51924947651'

// Tarjetas de "¿Por qué…?": cada una con un tono (verde de marca, sol, laguna,
// tierra) y un ícono que se elige solo por lo que dice el texto.
const TONOS = ['var(--lp-c)', '#d9971a', '#2f7fb8', '#b8502a']
const ICONOS = [
  [/legal|sunarp|contrato|respaldo|inscrit|notari|segur/i, 'escudo'],
  [/banco|financ|cuota|inter[eé]s|inicial|pago|precio|soles|s\//i, 'monedas'],
  [/plano|lote|manzana|esquina|elig|m²|m2/i, 'plano'],
  [/v[ií]a|acceso|carretera|ruta|llegar|minutos|km|pista/i, 'ruta'],
  [/laguna|agua|r[ií]o|playa|orilla|naturaleza|verde|campo/i, 'agua'],
  [/obra|calle|puente|luz|servicio|avance/i, 'obra'],
]
// primero decide el título ("La laguna a un paso" → agua) y solo si no dice nada, el texto
const buscarIcono = t => (ICONOS.find(([re]) => re.test(t || '')) || [])[1]
const iconoDe = (titulo, texto) => buscarIcono(titulo) || buscarIcono(texto) || 'estrella'
const esMapa = g => MAPA.some(re => re.test(g?.titulo || ''))
const indiceMapa = galeria => { for (const re of MAPA) { const i = galeria.findIndex(g => re.test(g.titulo || '')); if (i >= 0) return i } return -1 }

async function cargarBorrador(slug) {
  const { data: ses } = await supabase.auth.getSession()
  if (!ses?.session) return null
  const { data: cp } = await supabase.from('corr_proyectos_pub')
    .select('*, projects(name, color, logo_url, photo_url)').eq('slug', slug).maybeSingle()
  if (!cp) return null
  const [{ data: lotes }, { data: ws }, { data: vi }] = await Promise.all([
    supabase.from('lots').select('mz, lt, total_price, status, area_m2, initial_payment_default, associated_to').eq('project_id', cp.project_id).neq('status', 'eliminado'),
    supabase.from('wa_sessions').select('phone').eq('project_id', cp.project_id).maybeSingle(),
    supabase.from('ventas_ia_proyectos').select('cuotas, lotes_no_ofrecer').eq('project_id', cp.project_id).maybeSingle(),
  ])
  const ls = lotes || []
  // "libre" con la MISMA regla que pub_landing (sql/195): sin venta conjunta ni "no ofrecer".
  // Antes la vista previa contaba todos los disponibles (Neshuya: 17 desde S/ 14,000 en el
  // borrador y 8 desde S/ 16,000 en el plano)
  const noOfrecer = new Set((vi?.lotes_no_ofrecer || []).map(s => String(s).toUpperCase()))
  const disp = ls.filter(l => l.status === 'disponible' && l.associated_to == null && !noOfrecer.has((l.mz + '-' + l.lt).toUpperCase()))
    .sort((a, b) => Number(a.total_price) - Number(b.total_price) || Number(a.area_m2) - Number(b.area_m2))
  const pr = cp.projects || {}
  const inis = disp.map(l => Number(l.initial_payment_default)).filter(n => n > 0)
  return {
    ...cp, id: cp.project_id, nombre: pr.name, borrador: !cp.landing_activa,
    color: cp.color || pr.color, logo_url: cp.logo_url || pr.logo_url, portada_url: cp.foto_url || pr.photo_url,
    whatsapp: cp.whatsapp || String(ws?.phone || '').split('@')[0].split(':')[0],
    precio_desde: disp.length ? Number(disp[0].total_price) : null,
    area_desde: disp.length ? disp[0].area_m2 : null,
    inicial_min: inis.length ? Math.min(...inis) : null,
    cuotas_max: Number(vi?.cuotas) || 48,             // igual que pub_landing (sql/195): sin esto el chat decía "{cuotas}"
    disponibles: disp.length,
    vendidos: ls.filter(l => ['vendido', 'entregado'].includes(l.status)).length,
    reservados: ls.filter(l => l.status === 'separado').length,
  }
}

export default function Landing() {
  const { slug: crudo } = useParams()
  const slug = String(crudo || '').toLowerCase()
  const [p, setP] = useState(undefined)      // undefined = cargando · null = no existe
  const [foto, setFoto] = useState(null)     // índice abierto en el visor
  const [render, setRender] = useState(null) // índice del render abierto en el visor ("Así se verá")
  const [modo, setModo] = useState(null)            // '360' | '3d' (null = el primero que haya)
  const [recorrido, setRecorrido] = useState(false) // el tour/visor incrustado (solo se carga si lo piden)
  // plano interactivo y calculadora (sql/195): se piden recién cuando la landing existe
  const lotesPub = useLotesLanding(slug, !!p)
  const [loteCalc, setLoteCalc] = useState(null)    // el lote que muestra la calculadora (null = el más económico)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data } = await supabase.from('pub_landing').select('*').eq('slug', slug).maybeSingle()
      const fila = data || await cargarBorrador(slug).catch(() => null)
      if (vivo) setP(fila || null)
    })()
    return () => { vivo = false }
  }, [slug])

  // pestaña del navegador y fondo mientras la landing está abierta
  useEffect(() => {
    if (!p) return
    const antes = { title: document.title, bg: document.body.style.background }
    document.title = bonito(p.nombre) + (p.marca ? ' · ' + p.marca : '')
    let meta = document.querySelector('meta[name="description"]')
    const creada = !meta
    if (creada) { meta = document.createElement('meta'); meta.name = 'description'; document.head.appendChild(meta) }
    const descAntes = meta.content
    meta.content = p.subtitulo || p.descripcion || ''
    document.body.style.background = '#f6f7f4'
    return () => {
      document.title = antes.title; document.body.style.background = antes.bg
      if (creada) meta.remove(); else meta.content = descAntes
    }
  }, [p])

  // las secciones aparecen cuando entran en pantalla (una sola vez cada una).
  // Se vuelve a armar cuando llegan los lotes: el plano interactivo se dibuja DESPUÉS de la
  // página y, sin esto, sus bloques se quedaban invisibles para siempre (11 nov 2026).
  useEffect(() => {
    if (!p) return
    const els = [...document.querySelectorAll('.lp [data-reveal]:not(.lp-in)')]
    if (!('IntersectionObserver' in window) || sinMovimiento()) { els.forEach(e => e.classList.add('lp-in')); return }
    // lo que llegó tarde y ya está en pantalla o más arriba se enciende de una vez
    els.filter(el => el.getBoundingClientRect().top < window.innerHeight * 0.94).forEach(el => el.classList.add('lp-in'))
    const io = new IntersectionObserver(entradas => entradas.forEach(e => {
      if (!e.isIntersecting) return
      // se enciende este bloque y todos los de arriba: si alguien salta directo
      // al formulario, nada de lo que dejó atrás puede quedarse invisible
      const hasta = els.indexOf(e.target)
      els.slice(0, hasta + 1).forEach(el => {
        if (el.classList.contains('lp-in')) return
        el.classList.add('lp-in'); io.unobserve(el)
        // el escalonado solo sirve para entrar: después se quita, si no el hover también esperaría
        const espera = parseFloat(el.style.transitionDelay) || 0
        setTimeout(() => { el.style.transitionDelay = '0s' }, espera * 1000 + 850)
      })
    }), { rootMargin: '0px 0px -6% 0px', threshold: 0.06 })
    els.forEach(e => { if (!e.classList.contains('lp-in')) io.observe(e) })
    return () => io.disconnect()
  }, [p, lotesPub])

  if (p === undefined) return <div className="lp"><div className="lp-hero" /></div>
  if (p === null) return (
    <div className="lp lp-nada"><div className="lp-wrap">
      <h1>Esta página no está disponible</h1>
      <p>Puede que el enlace esté mal escrito o que el proyecto ya no esté publicado.</p>
      <Link className="lp-btn lp-btn-c" to="/propiedades">Ver proyectos y propiedades</Link>
    </div></div>
  )

  const nombre = bonito(p.nombre)
  // la galería del panel trae también renders ({ ref: true }) y testimonios en video ({ video }):
  // cada uno va en su propia sección ("Así se verá" con su nota, "Testimonio") y nunca se mezcla
  // con las fotos reales de la portada, la galería y la cinta (13 nov 2026)
  const todo = (Array.isArray(p.galeria) ? p.galeria : []).filter(g => g?.url)
  const galeria = todo.filter(g => !g.ref && !g.video)
  const renders = todo.filter(g => g.ref && !g.video)
  const videos = todo.filter(g => g.video)
  const portada = p.portada_url || galeria[0]?.url
  const fotoPortada = galeria.find(g => g.url === portada) || (portada ? { url: portada } : null)
  // la portada rota entre las primeras fotos (sin planos ni mapas), empezando por la elegida
  const fotosHero = fotoPortada ? [fotoPortada, ...galeria.filter(g => g.url !== portada && !esMapa(g))].slice(0, 5) : []
  const iMapa = indiceMapa(galeria)
  const iLlegar = iMapa >= 0 ? iMapa : (galeria.length > 1 ? 1 : -1)
  const fotoLlegar = iLlegar >= 0 ? galeria[iLlegar] : null
  const restantes = galeria.filter(g => !esMapa(g) && g.url !== portada)
  const fotoBanda = restantes[2] || null
  // dos fotos "sueltas" al lado del título de "¿Por qué…?", de las que no salen en la portada
  const fotosIntro = restantes.length > 5 ? restantes.slice(3, 5) : restantes.slice(0, 2)
  const beneficios = (Array.isArray(p.beneficios) ? p.beneficios : []).filter(b => b?.titulo || b?.texto)
  const tel = telWa(p.whatsapp)
  const linkWa = tel ? `https://wa.me/${tel}?text=${encodeURIComponent(p.wa_texto || `Hola, vi la página de ${nombre} y quiero información`)}` : null
  const totalLotes = (p.disponibles || 0) + (p.vendidos || 0) + (p.reservados || 0)
  const conStock = p.mostrar_stock !== false && totalLotes > 0
  const ocupados = (p.vendidos || 0) + (p.reservados || 0)
  // "Precio desde": el lote disponible más barato, EN VIVO (sql/195, pedido de Cesar el 11 nov):
  // si ese se separa o se vende, sale el siguiente. El texto del panel solo sirve para los
  // proyectos que todavía no tienen lotes cargados.
  const precioTxt = String(p.precio_desde_txt || '').trim()
  const precioNum = /^(S\/\s*)?[\d.,]+$/i.test(precioTxt)
    ? Number(precioTxt.replace(/^S\/\s*/i, '').replace(/\.(?=\d{3}\b)/g, '').replace(/,/g, ''))   // "20100", "20,100" y "20.100" son lo mismo
    : NaN
  const desde = p.precio_desde != null ? soles(p.precio_desde)
    : precioTxt ? (Number.isFinite(precioNum) ? soles(precioNum) : precioTxt) : null
  // la inicial también: la más baja de los lotes disponibles (si no hay lotes, el texto del panel)
  const inicialDesde = p.inicial_min != null ? soles(p.inicial_min) : p.inicial_desde
  // el chat puede decir {desde}, {area_desde}, {inicial_desde} y {cuotas}: se llenan con lo de hoy
  const marcas = {
    desde, inicial_desde: inicialDesde,
    area_desde: p.area_desde != null ? m2(p.area_desde) : null,
    cuotas: p.cuotas_max != null ? String(p.cuotas_max) : null,
  }
  const conMarcas = t => String(t).replace(/\{(\w+)\}/g, (todo, k) => (marcas[k] != null && marcas[k] !== '' ? marcas[k] : todo))
  const faq = (Array.isArray(p.faq) ? p.faq : []).filter(q => q?.p && q?.r).map(q => ({ p: conMarcas(q.p), r: conMarcas(q.r) }))
  const hayPlano = hayPlanoLanding(lotesPub)
  const hayCalc = libresDe(lotesPub).length > 0
  // recorrido virtual: visor 3D y/o tour 360°. Los nuestros viven en la web (/recorrido/<proyecto>/ y .../fotos/)
  // y traen textos y portada propios; un link de afuera (Panoraven, un modelo de dron) mantiene los de siempre
  const recPropio = u => (String(u || '').match(/^(?:https:\/\/(?:www\.)?urbisgroupinmobiliaria\.com)?\/recorrido\/([a-z0-9-]+)\//) || [])[1]
  const portadaRec = (u, cual) => recPropio(u) ? `${R2_PUBLICO}/recorridos/${recPropio(u)}/og-${cual}.jpg` : null
  // lo que se ve en cada recorrido 3D propio (la laguna es de Praderas; El Encanto tiene la quebrada)
  const lugares3d = { 'praderas-de-cashibo': 'sus calles, parques, la laguna y los lotes', 'encanto-de-campo-verde': 'sus calles, la quebrada y los lotes' }
  const modos = [
    p.visor_url && (recPropio(p.visor_url)
      ? { id: '3d', nombre: 'Recorrido 3D', url: p.visor_url, boton: 'Caminar por el proyecto', portada: portadaRec(p.visor_url, '3d'), texto: `Camina por el proyecto terminado: ${lugares3d[recPropio(p.visor_url)] || 'sus calles, parques y lotes'}, como si ya estuvieras ahí.` }
      : { id: '3d', nombre: 'Modelo 3D', url: p.visor_url, boton: 'Abrir el visor 3D', texto: 'Modelo real del terreno levantado con dron: gira, acércate y míralo desde cualquier ángulo.' }),
    p.tour_url && (recPropio(p.tour_url)
      ? { id: '360', nombre: 'Fotos 360° reales', url: p.tour_url, boton: 'Ver las fotos 360°', portada: portadaRec(p.tour_url, 'fotos'), texto: 'Fotos reales del terreno tomadas con dron, con el trazo de las calles del proyecto encima: gira la vista con el dedo o el mouse.' }
      : { id: '360', nombre: 'Tour 360°', url: p.tour_url, boton: 'Ver el tour 360°', texto: 'Mira el terreno en 360° desde el mismo lugar: gira la vista con el dedo o el mouse.' }),
  ].filter(Boolean)
  const modoActual = modos.find(m => m.id === modo) || modos[0]
  const fotoVisor = fotosHero[1] || fotoPortada
  const abrirRecorrido = () => {
    contar('recorrido', modoActual.id)
    // en celular el visor captura el dedo y traba el scroll de la página: mejor en pestaña aparte
    // (el 3D siempre; nuestro tour de fotos también, porque se ve a pantalla completa)
    if ((modoActual.id === '3d' || recPropio(modoActual.url)) && matchMedia('(max-width: 860px)').matches) window.open(modoActual.url, '_blank', 'noopener')
    else setRecorrido(true)
  }
  const cambiarModo = id => { setModo(id); setRecorrido(false) }
  const hay360 = modos.some(m => m.id === '360')
  // el botón de arriba baja a la sección y deja el tour ya abierto
  const irAl360 = () => { contar('recorrido', '360'); setModo('360'); setRecorrido(true); ir('recorrido') }
  const cuotas = p.cuotas_txt || p.cuota_desde
  const yt = idYoutube(p.video_url)
  const stats = [
    desde && ['Precio desde', desde],
    inicialDesde && ['Inicial desde', inicialDesde],
    conStock && ['Lotes disponibles', p.disponibles],
    conStock && p.vendidos > 0 && ['Lotes vendidos', p.vendidos],
  ].filter(Boolean)
  const ir = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const aWa = (clase, texto, icono = true) => linkWa &&
    <a className={'lp-btn ' + clase} href={linkWa} target="_blank" rel="noreferrer">{icono && <IcoWa />}{texto}</a>
  const retraso = i => ({ transitionDelay: Math.min(i, 8) * 90 + 'ms' })
  // "Ver plano": con plano interactivo baja a él; si no, abre la imagen del plano
  const verPlano = (clase, texto) => hayPlano
    ? <button type="button" className={'lp-btn ' + clase} onClick={() => ir('plano')}>{texto}</button>
    : p.pdf_url && <a className={'lp-btn ' + clase} href={p.pdf_url} target="_blank" rel="noreferrer">{texto}</a>
  const calcular = l => { setLoteCalc(l.id); ir('cuotas') }

  return (
    <div className="lp" style={p.color ? { '--lp-c': p.color } : undefined}>
      {p.borrador && <div className="lp-draft">Vista previa · esta página todavía no es pública. Actívala en Corretaje → Proyectos.</div>}

      <nav className="lp-nav"><div className="lp-wrap">
        {p.logo_url ? <img className="lp-logo" src={p.logo_url} alt={nombre} /> : <span className="lp-logo-txt">{nombre}</span>}
        <div className="lp-nav-btns">
          {hay360 && <button type="button" className="lp-btn lp-btn-sm lp-btn-360" onClick={irAl360}><Ico360 size={20} /> Mira acá el 360°</button>}
          {aWa('lp-btn-wa lp-btn-sm', 'Escríbenos')}
        </div>
      </div></nav>

      <header className="lp-hero">
        <Portada fotos={fotosHero} />
        <div className="lp-wrap lp-hero-in">
          <div className="lp-kicker">{p.logo_url ? nombre : (p.marca || 'Proyecto inmobiliario')}</div>
          <h1>{p.titular || nombre}</h1>
          {p.subtitulo && <p>{p.subtitulo}</p>}
          <div className="lp-ctas">
            {aWa('lp-btn-wa', 'Quiero información')}
            <button type="button" className="lp-btn lp-btn-ghost" onClick={() => ir('contacto')}>Que me llamen</button>
            {verPlano('lp-btn-ghost', 'Ver plano')}
          </div>
        </div>
      </header>

      {stats.length > 0 && (
        <div className="lp-wrap lp-strip" data-reveal><div className="lp-strip-in">
          {stats.map(([t, v]) => <div key={t} className="lp-stat"><small>{t}</small><b>{v}</b></div>)}
        </div></div>
      )}

      {(p.descripcion || beneficios.length > 0) && (
        <section className="lp-sec"><div className="lp-wrap">
          <div className="lp-intro" data-reveal>
            <div>
              <div className="lp-eyebrow">El proyecto</div>
              <h2>¿Por qué {nombre}?</h2>
              {p.descripcion && <p className="lp-lead">{p.descripcion}</p>}
            </div>
            {fotosIntro.length > 0 && (
              <div className="lp-intro-fotos" aria-hidden="true">
                {fotosIntro.map(g => <img key={g.url} src={medianaDe(g)} srcSet={srcsetDe(g)} sizes="(max-width: 860px) 100vw, 400px" alt="" loading="lazy" decoding="async" />)}
              </div>
            )}
          </div>
          {beneficios.length > 0 && (
            <div className="lp-grid4">
              {beneficios.map((b, i) => (
                <div key={i} className="lp-card" data-reveal style={{ ...retraso(i), '--c': TONOS[i % TONOS.length] }}>
                  <span className="lp-card-n">{String(i + 1).padStart(2, '0')}</span>
                  <div className="lp-card-ico"><IcoTarjeta tipo={iconoDe(b.titulo, b.texto)} /></div>
                  {b.titulo && <h3>{b.titulo}</h3>}
                  {b.texto && <p>{b.texto}</p>}
                </div>
              ))}
            </div>
          )}
        </div></section>
      )}

      {galeria.length > 0 && (
        <section className="lp-sec lp-sec-alt"><div className="lp-wrap">
          <div data-reveal>
            <div className="lp-eyebrow">Galería</div>
            <h2>Conoce el lugar</h2>
          </div>
          <div className="lp-gal">
            {galeria.slice(0, 5).map((g, i) => (
              <button key={g.url + i} type="button" onClick={() => setFoto(i)} aria-label={'Ver foto ' + (i + 1)} data-reveal style={retraso(i)}>
                <img src={medianaDe(g)} srcSet={srcsetDe(g)} sizes={i === 0 ? '(max-width: 760px) 100vw, 560px' : '(max-width: 760px) 50vw, 280px'}
                  alt={g.titulo || nombre} loading="lazy" decoding="async" />
                {i === 4 && galeria.length > 5 && <span className="lp-gal-more">+{galeria.length - 5} fotos</span>}
              </button>
            ))}
          </div>
        </div></section>
      )}

      {renders.length > 0 && <AsiSera renders={renders} nombre={nombre} onAbrir={setRender} />}
      {videos.length > 0 && <Testimonios videos={videos} nombre={nombre} linkWa={linkWa} />}

      {modoActual && (
        <section className="lp-sec" id="recorrido"><div className="lp-wrap">
          <div data-reveal>
            <div className="lp-eyebrow">Recorrido virtual</div>
            <h2>Recorre el proyecto como si estuvieras ahí</h2>
            <p className="lp-lead">{modoActual.texto}</p>
          </div>
          <div className="lp-visor" data-reveal>
            {modos.length > 1 && (
              <div className="lp-visor-tabs">
                {modos.map(m => <button key={m.id} type="button" className={'lp-btn lp-btn-sm ' + (m.id === modoActual.id ? 'lp-btn-c' : 'lp-btn-line')} onClick={() => cambiarModo(m.id)}>{m.nombre}</button>)}
              </div>
            )}
            {recorrido
              ? <iframe key={modoActual.id} className="lp-visor-frame" src={modoActual.url} title={modoActual.nombre + ' de ' + nombre}
                  allow="fullscreen; accelerometer; magnetometer; gyroscope; xr-spatial-tracking" allowFullScreen />
              : (
                <button type="button" className="lp-visor-poster" onClick={abrirRecorrido}>
                  {modoActual.portada
                    ? <img src={modoActual.portada} alt="" loading="lazy" decoding="async" />
                    : fotoVisor && <img src={medianaDe(fotoVisor)} srcSet={srcsetDe(fotoVisor)} sizes="(max-width: 1120px) 100vw, 1120px" alt="" loading="lazy" decoding="async" />}
                  <span className="lp-visor-play"><i>{modoActual.id === '360' ? <Ico360 /> : <IcoCubo />}</i>{modoActual.boton}</span>
                </button>
              )}
            <a className="lp-visor-ext" href={modoActual.url} target="_blank" rel="noreferrer">Abrir en pantalla completa ↗</a>
          </div>
        </div></section>
      )}

      {hayPlano && (
        <section className="lp-sec lp-sec-alt" id="plano"><div className="lp-wrap">
          <div data-reveal>
            <div className="lp-eyebrow">Plano interactivo</div>
            <h2>Elige tu lote</h2>
            <p className="lp-lead">Toca cualquier lote para ver su tamaño, su precio, la inicial y la cuota. En color, los que todavía puedes separar; en gris, los que ya tienen dueño.</p>
          </div>
          <PlanoLanding datos={lotesPub} nombre={nombre} tel={tel} pdfUrl={p.pdf_url} onCalcular={calcular} />
        </div></section>
      )}

      {(desde || inicialDesde || cuotas || hayCalc) && (
        <section className="lp-sec lp-band">
          {fotoBanda && <img className="lp-band-bg" src={medianaDe(fotoBanda)} srcSet={srcsetDe(fotoBanda)} sizes="100vw" alt="" loading="lazy" decoding="async" />}
          <div className="lp-wrap" data-reveal>
            <div className="lp-eyebrow">Cómo pagas</div>
            <h2>Financiamiento directo, sin bancos</h2>
            <div className="lp-pay">
              {desde && <div><small>Precio desde</small><b>{desde}</b></div>}
              {inicialDesde && <div><small>Inicial desde</small><b>{inicialDesde}</b></div>}
              {cuotas && <div><small>Cuotas</small><b className="lp-pay-txt">{cuotas}</b></div>}
            </div>
            {conStock && ocupados > 0 && (
              <div className="lp-avance">
                <div className="lp-avance-t"><span>{ocupados} de {totalLotes} lotes ya vendidos o separados</span><span>{p.disponibles} disponibles</span></div>
                <div className="lp-bar"><i style={{ width: Math.round(ocupados / totalLotes * 100) + '%' }} /></div>
              </div>
            )}
            {hayCalc
              ? <Calculadora datos={lotesPub} nombre={nombre} tel={tel} loteId={loteCalc} onLote={setLoteCalc} irContacto={() => ir('contacto')} />
              : (
                <div className="lp-ctas">
                  {aWa('lp-btn-wa', 'Cotiza tu lote')}
                  {verPlano('lp-btn-ghost', 'Ver plano de lotes')}
                </div>
              )}
            <p className="lp-nota">Precios y disponibilidad sujetos a cambio. Tu asesor confirma el lote y las condiciones vigentes.</p>
          </div>
        </section>
      )}

      {galeria.length >= 4 && (
        <div className="lp-cinta" aria-label="Más fotos del proyecto">
          <div className="lp-cinta-track" style={{ animationDuration: galeria.length * 6 + 's' }}>
            {[0, 1].map(copia => galeria.map((g, i) => (
              // la segunda copia solo sirve para que la cinta no se corte: no cuenta para lectores ni teclado
              <button key={copia + '-' + i} type="button" className="lp-cinta-item" onClick={() => setFoto(i)}
                aria-label={copia ? undefined : 'Ver foto ' + (i + 1)} aria-hidden={copia ? 'true' : undefined} tabIndex={copia ? -1 : 0}>
                <img src={g.s || g.url} srcSet={srcsetDe(g)} sizes="(max-width: 760px) 200px, 320px" alt={copia ? '' : (g.titulo || nombre)} loading="lazy" decoding="async" />
              </button>
            )))}
          </div>
        </div>
      )}

      {(p.ubicacion_txt || p.maps_url || p.video_url || fotoLlegar) && (
        <section className="lp-sec"><div className="lp-wrap lp-split lp-split-llegar" data-reveal>
          <div>
            <div className="lp-eyebrow">Ubicación</div>
            <h2>Cómo llegar</h2>
            {p.ubicacion_txt && <p className="lp-lead">{p.ubicacion_txt}</p>}
            <div className="lp-ctas">
              {p.maps_url && <a className="lp-btn lp-btn-c" href={p.maps_url} target="_blank" rel="noreferrer"><IcoPin /> Abrir en Google Maps</a>}
              {p.video_url && !yt && <a className="lp-btn lp-btn-line" href={p.video_url} target="_blank" rel="noreferrer">▶ Ver el video</a>}
              {aWa('lp-btn-line', 'Agenda una visita', false)}
            </div>
          </div>
          {yt
            ? <iframe className="lp-video" src={'https://www.youtube-nocookie.com/embed/' + yt} title={'Video de ' + nombre}
                allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowFullScreen loading="lazy" />
            : fotoLlegar && (
              <button type="button" className="lp-mapa" onClick={() => setFoto(iLlegar)} aria-label="Ver el mapa en grande">
                <img src={medianaDe(fotoLlegar)} srcSet={srcsetDe(fotoLlegar)} sizes="(max-width: 860px) 100vw, 620px" alt={fotoLlegar.titulo || nombre} loading="lazy" decoding="async" />
                <span className="lp-mapa-lupa"><IcoLupa /> Ampliar</span>
                {fotoLlegar.titulo && <span className="lp-mapa-cap">{fotoLlegar.titulo}</span>}
              </button>
            )}
        </div></section>
      )}

      {p.legal_txt && (
        <section className="lp-sec lp-sec-alt"><div className="lp-wrap">
          <div className="lp-trust" data-reveal>
            <div className="lp-trust-ico"><IcoEscudo /></div>
            <div>
              <div className="lp-eyebrow">Respaldo</div>
              <h3>Compra con información clara</h3>
              <p>{p.legal_txt}</p>
            </div>
          </div>
        </div></section>
      )}

      <section className="lp-sec" id="contacto"><div className="lp-wrap lp-split" data-reveal>
        <div>
          <div className="lp-eyebrow">Contacto</div>
          <h2>Te llamamos y resolvemos tus dudas</h2>
          <p className="lp-lead">Déjanos tu nombre y tu número. Un asesor te escribe para contarte precios, lotes disponibles y cómo visitar el proyecto.</p>
          {linkWa && <p className="lp-lead">¿Prefieres escribir tú? <a href={linkWa} target="_blank" rel="noreferrer">Háblanos por WhatsApp</a>.</p>}
        </div>
        <Formulario p={p} linkWa={linkWa} />
      </div></section>

      <footer className="lp-foot"><div className="lp-wrap">
        <div className="lp-foot-in">
          <span>© {new Date().getFullYear()} {p.marca || nombre}</span>
          {/* a la portada, donde están todos los proyectos (16 nov 2026; antes iba a /propiedades) */}
          <Link to="/">Ver otros proyectos</Link>
        </div>
        {/* obligatorio para quien vende a consumidores (Ley 29571): el libro virtual (sql/230), con este
            proyecto ya elegido, así la hoja sale a nombre de su empresa */}
        <Link to={'/libro-de-reclamaciones?p=' + encodeURIComponent(slug)} className="lp-libro">
          <span className="lp-libro-ico"><IcoLibro /></span>
          <span><b>Libro de Reclamaciones</b><small>Registra aquí tu reclamo o queja</small></span>
        </Link>
        {/* data-no-contar: es el WhatsApp de Urbis para vender landings, no un contacto del proyecto */}
        <a className="lp-credito" data-no-contar href={`https://wa.me/${CREDITO_WSP}?text=${encodeURIComponent(`Hola, vi la página de ${nombre} y quiero una así para mi empresa`)}`} target="_blank" rel="noreferrer">
          <span className="lp-credito-ico"><IcoChispa /></span>
          <span><b>¿Quieres una página así para tu empresa?</b> Cotiza la tuya por WhatsApp →</span>
        </a>
      </div></footer>

      {linkWa && <a className="lp-fab" href={linkWa} target="_blank" rel="noreferrer" aria-label="Escribir por WhatsApp"><IcoWa size={30} /></a>}
      <div className={'lp-mbar' + (linkWa ? '' : ' lp-mbar-1')}>
        {aWa('lp-btn-wa', 'WhatsApp')}
        <button type="button" className="lp-btn lp-btn-c" onClick={() => ir('contacto')}>Que me llamen</button>
      </div>

      {faq.length > 0 && <ChatDudas faq={faq} nombre={nombre} logo={p.logo_url} linkWa={linkWa} irContacto={() => ir('contacto')} />}
      {foto != null && <Visor fotos={galeria} i={foto} nombre={nombre} onNav={setFoto} onClose={() => setFoto(null)} />}
      {render != null && <Visor fotos={renders} i={render} nombre={nombre} nota="Imagen referencial" onNav={setRender} onClose={() => setRender(null)} />}
    </div>
  )
}

// "Así se verá": los renders en una tira que se desliza de costado, cada uno con su etiqueta
// "Imagen referencial" y la nota de que las obras van por etapas (la misma frase del brochure)
function AsiSera({ renders, nombre, onAbrir }) {
  const pista = useRef(null)
  const mover = d => { const el = pista.current; if (el) el.scrollBy({ left: d * el.clientWidth * 0.8, behavior: sinMovimiento() ? 'auto' : 'smooth' }) }
  return (
    <section className="lp-sec lp-ren-sec" id="asi-sera"><div className="lp-wrap">
      <div data-reveal>
        <div className="lp-eyebrow">El proyecto terminado</div>
        <h2>Así se verá {nombre}</h2>
        <p className="lp-lead">Imágenes referenciales del diseño del proyecto; las obras se ejecutan por etapas.</p>
      </div>
      <div className="lp-ren" data-reveal>
        <div className="lp-ren-track" ref={pista}>
          {renders.map((g, i) => (
            <button key={g.url} type="button" className="lp-ren-item" onClick={() => onAbrir(i)} aria-label={'Ver en grande: ' + (g.titulo || 'imagen ' + (i + 1))}>
              <img src={medianaDe(g)} srcSet={srcsetDe(g)} sizes="(max-width: 760px) 84vw, 620px" alt={(g.titulo || nombre) + ' (imagen referencial)'} loading="lazy" decoding="async" />
              <span className="lp-ren-chip">Imagen referencial</span>
              {g.titulo && <span className="lp-ren-cap">{g.titulo}</span>}
            </button>
          ))}
        </div>
        {renders.length > 1 && <>
          <button type="button" className="lp-ren-nav lp-ren-prev" onClick={() => mover(-1)} aria-label="Ver anteriores">‹</button>
          <button type="button" className="lp-ren-nav lp-ren-next" onClick={() => mover(1)} aria-label="Ver siguientes">›</button>
        </>}
      </div>
    </div></section>
  )
}

// testimonios en video (vertical, como se graban en el celular): el video baja recién al darle play
function Testimonios({ videos, nombre, linkWa }) {
  return (
    <section className="lp-sec lp-testi-sec" id="testimonios"><div className="lp-wrap">
      <div className="lp-testi" data-reveal>
        <div>
          <div className="lp-eyebrow">Testimonios</div>
          <h2>Lo que dicen quienes ya compraron</h2>
          <p className="lp-lead">{videos[0].titulo || 'Clientes de ' + nombre + ' cuentan su experiencia.'}</p>
          {linkWa && <div className="lp-ctas"><a className="lp-btn lp-btn-line" href={linkWa} target="_blank" rel="noreferrer">Quiero mi lote también</a></div>}
        </div>
        <div className="lp-testi-vids">
          {videos.map(v => (
            <video key={v.video} className="lp-testi-video" src={v.video} poster={v.m || v.url} controls playsInline preload="none"
              aria-label={v.titulo || 'Testimonio de un cliente de ' + nombre} />
          ))}
        </div>
      </div>
    </div></section>
  )
}

// "¿Tienes dudas?": burbuja abajo a la izquierda que aparece al bajar. Se ve
// como un chat, pero no piensa: el cliente toca una de las preguntas del
// panel y recibe la respuesta escrita ahí; para todo lo demás, WhatsApp.
function ChatDudas({ faq, nombre, logo, linkWa, irContacto }) {
  const [visible, setVisible] = useState(false)
  const [abierto, setAbierto] = useState(false)
  const [hilo, setHilo] = useState([])          // [{ de: 'yo' | 'bot', texto }]
  const [escribiendo, setEscribiendo] = useState(false)
  const [hechas, setHechas] = useState([])
  const cuerpo = useRef(null)
  const timer = useRef(null)

  useEffect(() => {
    const mirar = () => setVisible(window.scrollY > 240)
    mirar()
    window.addEventListener('scroll', mirar, { passive: true })
    return () => { window.removeEventListener('scroll', mirar); clearTimeout(timer.current) }
  }, [])
  useEffect(() => {
    if (!abierto) return
    const tecla = e => { if (e.key === 'Escape') setAbierto(false) }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [abierto])
  // cada mensaje nuevo deja la conversación abajo, como en cualquier chat
  useEffect(() => { cuerpo.current?.scrollTo({ top: 1e6, behavior: 'smooth' }) }, [hilo, escribiendo])

  const preguntar = (q, i) => {
    if (escribiendo) return
    setHilo(h => [...h, { de: 'yo', texto: q.p }])
    setHechas(x => [...x, i])
    setEscribiendo(true)
    // una pausa corta "escribiendo…": sin ella la respuesta cae encima y no se lee como chat
    timer.current = setTimeout(() => { setEscribiendo(false); setHilo(h => [...h, { de: 'bot', texto: q.r }]) }, 600 + Math.min(q.r.length * 5, 900))
  }

  return (
    <>
      <button type="button" className={'lp-chat-abrir' + (visible && !abierto ? ' lp-on' : '')} onClick={() => setAbierto(true)} aria-label="¿Tienes dudas? Abrir el chat">
        <i><IcoChat /></i> ¿Tienes dudas?
      </button>
      {abierto && (
        <div className="lp-chat" role="dialog" aria-label={'Dudas frecuentes de ' + nombre}>
          <div className="lp-chat-cab">
            <span className="lp-chat-avatar">{logo ? <img src={logo} alt="" /> : <IcoChat />}</span>
            <div><b>{nombre}</b><small>Respuestas al instante</small></div>
            <button type="button" className="lp-chat-x" onClick={() => setAbierto(false)} aria-label="Cerrar">×</button>
          </div>
          <div className="lp-chat-cuerpo" ref={cuerpo}>
            <div className="lp-burbuja lp-bot">¡Hola! 👋 Toca una pregunta y te respondo al instante. Si tienes otra duda, te atendemos por WhatsApp.</div>
            {hilo.map((m, k) => <div key={k} className={'lp-burbuja ' + (m.de === 'bot' ? 'lp-bot' : 'lp-yo')}>{m.texto}</div>)}
            {escribiendo && <div className="lp-burbuja lp-bot lp-escribe" aria-label="Escribiendo"><i /><i /><i /></div>}
            <div className="lp-chat-chips">
              {faq.map((q, i) => (
                <button key={i} type="button" className={'lp-chip' + (hechas.includes(i) ? ' lp-chip-hecha' : '')} onClick={() => preguntar(q, i)} disabled={escribiendo}>{q.p}</button>
              ))}
            </div>
          </div>
          <div className="lp-chat-pie">
            <span>¿Otra duda?</span>
            {linkWa
              ? <a className="lp-btn lp-btn-wa lp-btn-sm" href={linkWa} target="_blank" rel="noreferrer"><IcoWa /> Escríbenos</a>
              : <button type="button" className="lp-btn lp-btn-c lp-btn-sm" onClick={() => { setAbierto(false); irContacto() }}>Que me llamen</button>}
          </div>
        </div>
      )}
    </>
  )
}

// Fotos de la portada: pasan solas cada 7 s con un fundido y un zoom lento.
// Solo hay dos <img> montadas a la vez (la que se va y la que entra) y la
// siguiente se descarga por adelantado, así el cambio nunca parpadea.
function Portada({ fotos }) {
  const [i, setI] = useState(0)
  const arranco = useRef(false)                 // false hasta el primer cambio
  const lista = useRef(fotos); lista.current = fotos
  const n = fotos.length
  const clave = fotos.map(g => g.url).join('|')

  useEffect(() => {
    setI(0); arranco.current = false
    if (n < 2 || sinMovimiento()) return
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return   // pestaña de fondo: no gastar
      arranco.current = true
      setI(x => (x + 1) % n)
    }, 7000)
    return () => clearInterval(t)
  }, [clave, n])

  useEffect(() => {
    if (n < 2) return
    const g = lista.current[(i + 1) % n]
    const im = new Image()
    const ss = srcsetDe(g); if (ss) { im.srcset = ss; im.sizes = '100vw' }
    im.src = medianaDe(g)
  }, [i, n])

  if (!n) return null
  const cur = fotos[i]
  const visibles = arranco.current && n > 1 ? [fotos[(i - 1 + n) % n], cur] : [cur]
  return visibles.map((g, k) => (
    <img key={g.url} className={'lp-hero-img' + (k === visibles.length - 1 && arranco.current ? ' lp-hero-cur' : '')}
      src={medianaDe(g)} srcSet={srcsetDe(g)} sizes="100vw" alt="" fetchPriority={arranco.current ? undefined : 'high'} />
  ))
}

function Formulario({ p, linkWa }) {
  const [f, setF] = useState({ nombre: '', telefono: '', mensaje: '', empresa: '' })
  const [estado, setEstado] = useState('')      // '' | 'enviando' | 'ok' | 'error:<texto>'
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); if (estado.startsWith('error')) setEstado('') }

  const enviar = async e => {
    e.preventDefault()
    if (f.empresa) { setEstado('ok'); return }                       // campo trampa: solo lo llenan los robots
    if (!f.nombre.trim()) { setEstado('error:Escribe tu nombre.'); return }
    if (f.telefono.replace(/\D/g, '').length < 9) { setEstado('error:Escribe un celular válido (9 dígitos).'); return }
    if (p.borrador) { setEstado('error:Vista previa: el formulario empieza a recibir datos cuando actives la página.'); return }
    setEstado('enviando')
    const { error } = await supabase.from('corr_consultas').insert({
      tipo: 'proyecto', project_id: p.id, origen: 'landing',
      nombre: f.nombre.trim(), telefono: f.telefono.trim(), mensaje: f.mensaje.trim() || null,
    })
    if (!error) contar('formulario', p.slug)
    setEstado(error ? 'error:No se pudo enviar. Inténtalo otra vez o escríbenos por WhatsApp.' : 'ok')
  }

  if (estado === 'ok') return (
    <div className="lp-form lp-form-ok">
      <div className="lp-check"><IcoCheck /></div>
      <h3>¡Listo, {f.nombre.trim().split(/\s+/)[0] || 'gracias'}!</h3>
      <p>Recibimos tus datos. Un asesor te contactará muy pronto.</p>
      {linkWa && <a className="lp-btn lp-btn-wa" href={linkWa} target="_blank" rel="noreferrer"><IcoWa /> Adelantar por WhatsApp</a>}
    </div>
  )

  return (
    <form className="lp-form" onSubmit={enviar} noValidate>
      <label>Nombre<input value={f.nombre} data-ayuda="Escribe tu nombre para que el asesor sepa cómo llamarte." onChange={e => set('nombre', e.target.value)} autoComplete="name" placeholder="Tu nombre" /></label>
      <label>Celular / WhatsApp<input value={f.telefono} data-ayuda="Escribe tu celular de 9 dígitos, ej. 987 654 321. Un asesor te llamará o te escribirá por WhatsApp a ese número." onChange={e => set('telefono', e.target.value)} autoComplete="tel" inputMode="tel" placeholder="987 654 321" /></label>
      <label>Mensaje (opcional)<textarea value={f.mensaje} data-ayuda="Si quieres, cuéntanos qué te interesa: precios, un lote en especial o cuándo te gustaría visitar el proyecto." onChange={e => set('mensaje', e.target.value)} placeholder="Quiero saber precios y cómo visitar el proyecto" /></label>
      <label className="lp-hp" aria-hidden="true">Empresa<input tabIndex={-1} autoComplete="off" value={f.empresa} onChange={e => set('empresa', e.target.value)} /></label>
      {estado.startsWith('error:') && <p className="lp-err" role="alert">{estado.slice(6)}</p>}
      <button type="submit" className="lp-btn lp-btn-c" disabled={estado === 'enviando'}>{estado === 'enviando' ? 'Enviando…' : 'Quiero que me llamen'}</button>
    </form>
  )
}

function Visor({ fotos, i, nombre, nota, onNav, onClose }) {
  const n = fotos.length
  const toque = useRef(null)
  const mover = d => onNav((i + d + n) % n)

  useEffect(() => {
    const tecla = e => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onNav((i + 1) % n)
      if (e.key === 'ArrowLeft') onNav((i - 1 + n) % n)
    }
    window.addEventListener('keydown', tecla)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', tecla); document.body.style.overflow = overflow }
  }, [i, n, onNav, onClose])

  const g = fotos[i]
  return (
    <div className="lp-lb" role="dialog" aria-label={'Fotos de ' + nombre} onClick={onClose}
      onTouchStart={e => { toque.current = e.touches[0].clientX }}
      onTouchEnd={e => { const dx = e.changedTouches[0].clientX - (toque.current ?? e.changedTouches[0].clientX); if (Math.abs(dx) > 50 && n > 1) mover(dx < 0 ? 1 : -1) }}>
      <img src={g.url} srcSet={srcsetDe(g)} sizes="94vw" alt={g.titulo || nombre} onClick={e => e.stopPropagation()} />
      <button type="button" className="lp-lb-x" onClick={onClose} aria-label="Cerrar">×</button>
      {n > 1 && <>
        <button type="button" className="lp-lb-prev" onClick={e => { e.stopPropagation(); mover(-1) }} aria-label="Foto anterior">‹</button>
        <button type="button" className="lp-lb-next" onClick={e => { e.stopPropagation(); mover(1) }} aria-label="Foto siguiente">›</button>
      </>}
      <div className="lp-lb-cap">{g.titulo ? g.titulo + ' · ' : ''}{nota ? nota + ' · ' : ''}{i + 1} / {n}</div>
    </div>
  )
}

const IcoWa = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3a.5.5 0 0 0 0-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.2-.3-.2-.5-.3Z" />
  </svg>
)
const IcoPin = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z" /><circle cx="12" cy="10" r="2.5" />
  </svg>
)
const IcoLupa = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5M11 8v6M8 11h6" />
  </svg>
)
const TRAZOS = {
  escudo: <><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /><path d="m8.8 12 2.2 2.2 4.3-4.4" /></>,
  monedas: <><ellipse cx="9" cy="7" rx="6" ry="2.6" /><path d="M3 7v4c0 1.4 2.7 2.6 6 2.6s6-1.2 6-2.6V7" /><path d="M3 11v4c0 1.4 2.7 2.6 6 2.6s6-1.2 6-2.6v-4" /><path d="M15 9.6c3.4.2 6 1.3 6 2.6v4c0 1.4-2.7 2.6-6 2.6" /></>,
  plano: <><path d="M3.5 5.5 9 3.5l6 2 5.5-2v15l-5.5 2-6-2-5.5 2v-15Z" /><path d="M9 3.5v15M15 5.5v15" /></>,
  ruta: <><path d="M5 20c0-5 4-6 7-6s7-1 7-6" /><circle cx="5" cy="20" r="2" /><circle cx="19" cy="8" r="2" /><path d="M19 3v3M17.5 4.5 19 3l1.5 1.5" /></>,
  agua: <><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z" /><path d="M9.5 15.5a2.6 2.6 0 0 0 2 2" /></>,
  obra: <><path d="M3 21h18" /><path d="M5 21V10l7-5 7 5v11" /><path d="M10 21v-6h4v6" /><path d="M2 12l10-7 10 7" /></>,
  estrella: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" />,
}
const IcoTarjeta = ({ tipo }) => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {TRAZOS[tipo] || TRAZOS.estrella}
  </svg>
)
// el mismo libro abierto de la portada (Portada.jsx)
const IcoLibro = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 5.5C4.5 4 8 4 12 6c4-2 7.5-2 10-.5V19c-2.5-1.5-6-1.5-10 .5-4-2-7.5-2-10-.5z" /><path d="M12 6v13.5" /></svg>
)
const IcoChispa = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3 13.9 8.6 19.5 10.5 13.9 12.4 12 18l-1.9-5.6L4.5 10.5l5.6-1.9L12 3Z" /><path d="M19 16v4M17 18h4M5 4v3M3.5 5.5h3" />
  </svg>
)
const IcoChat = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-4.6A8 8 0 1 1 21 12Z" /><path d="M9 11.5h6M9 8.5h6" />
  </svg>
)
const Ico360 = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <ellipse cx="12" cy="13" rx="9" ry="4" /><path d="M12 9V3m0 0-2.5 2.5M12 3l2.5 2.5" /><path d="M3.6 15.2c1.3 1.5 4.6 2.6 8.4 2.6" />
  </svg>
)
const IcoCubo = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7L12 2.5Z" /><path d="M3.5 7 12 11.5 20.5 7M12 11.5v10" />
  </svg>
)
const IcoEscudo = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /><path d="m8.8 12 2.2 2.2 4.3-4.4" />
  </svg>
)
const IcoCheck = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
)
