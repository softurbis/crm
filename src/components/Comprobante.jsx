import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { soles } from '../lib/pagos'
import { fechaPe } from '../lib/lotes'
import { pedir, avisar } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'
import { logoProyecto } from '../context/ProjectContext'
import { consultarDoc, rucConProblema } from '../lib/consultaDoc'
import { marcaEmpresa } from '../lib/marca'
import {
  ESTADOS, COLS_COMPROBANTE, TIPO_DOC, nombreComprobante, nombreTipo, anulaConNota, esPrueba, estaVivo, enCamino, rucValido, descripcionPago,
  descripcionJunta, pagosDeComprobante, pagosParaJuntar, esDeInicial, pedirComprobante, anularComprobante, reintentarComprobante, emisorDelServidor, emisorVisto,
  enviarComprobanteWsp, envioWsp, motivoWsp, celularesDe, celularBonito, wspDelProyecto, textoComprobanteWsp, enlaceWsp,
  esDeGasto, gastosDeComprobante, numeroDeGasto,
} from '../lib/comprobantes'

// La boleta o factura electrónica de un cobro (sql/113). Tres piezas:
//   <ComprobanteChip>     el estado, en la fila del pago
//   <EmitirComprobante>   el diálogo para pedirla (boleta con DNI / factura con RUC)
//   <ComprobanteDetalle>  lo que pasó con ella: PDF, XML, constancia, anular

// Fechas como 'AAAA-MM-DD' en hora de Lima (la de SUNAT), sin pelear con husos.
const hoyLima = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const nombreDia = (f, hoy) => f === hoy ? 'Hoy' : f === sumarDias(hoy, -1) ? 'Ayer' : f === sumarDias(hoy, -2) ? 'Anteayer' : fechaPe(f)

const datosBoleta = c => {
  const numero = String(c?.doc_number || '').trim()
  const tipo_doc = c?.doc_type === 'CE' ? '4' : c?.doc_type === 'PASAPORTE' ? '7' : /^\d{8}$/.test(numero) ? '1' : '0'
  return { tipo_doc, numero: tipo_doc === '0' ? '' : numero, nombre: c?.full_name || '',
    direccion: [c?.address, c?.district].filter(Boolean).join(', ') }
}

// Quién factura: su logo y su nombre. Cada proyecto con su marca.
export function MarcaEmisor({ proyecto, emisor, chico = false }) {
  const logo = logoProyecto(proyecto)
  return (
    <div className={'cp-marca' + (chico ? ' chico' : '')} style={{ '--cp': proyecto?.fact_color || 'var(--accent)' }}>
      {logo && <img src={logo} alt="" />}
      <div>
        <b>{proyecto?.fact_razon_social || proyecto?.name}</b>
        <span>RUC {proyecto?.fact_ruc || '—'}{emisor?.ambiente === 'beta' && emisorVisto(emisor) ? ' · ambiente de PRUEBAS' : ''}</span>
      </div>
    </div>
  )
}

export function ComprobanteChip({ c, onClick }) {
  if (!c) return null
  const e = ESTADOS[c.estado] || ESTADOS.pendiente
  return (
    <button type="button" className={'cp-chip ' + e.c} onClick={onClick}
      title={nombreTipo(c) + ' ' + nombreComprobante(c) + ' — ' + e.ayuda + (c.mensaje ? '\n' + c.mensaje : '')}>
      {enCamino(c) && <span className="cp-gira" />}
      <b>{c.numero != null ? nombreComprobante(c) : c.tipo}</b> {e.t}{esPrueba(c) && estaVivo(c) ? ' · prueba' : ''}
    </button>
  )
}

// ---------------------------------------------------------------- enviar
// Mandarle el PDF al cliente por WhatsApp (sql/123): a su celular registrado o a
// otro. Si el proyecto tiene SU WhatsApp conectado en el sistema, sale solo desde
// el servidor en unos segundos. Si no, se abre el WhatsApp de quien cobra con el
// mensaje y el enlace del PDF ya escritos (nunca sale por el número de otro proyecto).
export function EnviarWsp({ c, proyecto }) {
  const [numeroProyecto, setNumeroProyecto] = useState(undefined)   // undefined = averiguando · null = no tiene
  const [tel, setTel] = useState('')
  const [registrados, setRegistrados] = useState([])
  const [envio, setEnvio] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const tocado = useRef(false)
  const sirve = estaVivo(c) && !enCamino(c) && !!c.pdf_url && !esPrueba(c) && !c.motivo_baja && c.tipo !== 'nota_credito'

  useEffect(() => {
    if (!sirve) return
    let vivo = true
    celularesDe(c).then(l => { if (!vivo) return; setRegistrados(l); if (!tocado.current && l[0]) setTel(l[0]) })
    envioWsp(c.id).then(e => { if (vivo && e) setEnvio(e) })
    wspDelProyecto(c.project_id).then(n => { if (vivo) setNumeroProyecto(n) })
    return () => { vivo = false }
  }, [c.id, sirve])   // eslint-disable-line
  // mientras está saliendo se vuelve a mirar (el servidor lo manda en menos de medio
  // minuto), y después hasta que WhatsApp confirme que llegó o lo devuelva (sql/276)
  const saliendo = envio?.wsp_estado === 'pendiente'
  const sinConfirmar = envio?.wsp_estado === 'enviado'
  useEffect(() => {
    if (!saliendo && !sinConfirmar) return
    const t = setInterval(async () => {
      if (sinConfirmar && Date.now() - new Date(envio.wsp_at).getTime() > 5 * 60000) { clearInterval(t); return }
      const e = await envioWsp(c.id); if (e) setEnvio(e)
    }, saliendo ? 3000 : 5000)
    return () => clearInterval(t)
  }, [saliendo, sinConfirmar, envio?.wsp_at, c.id])
  if (!sirve) return null

  const numero = () => {
    const d = tel.replace(/\D/g, '')
    if (d.length < 9) { setErr('Escribe el celular: 9 dígitos.'); return null }
    return d
  }
  // desde el WhatsApp de quien cobra: se abre con el número, el mensaje y el enlace listos
  function abrir() {
    setErr('')
    const d = numero()
    if (d) window.open(enlaceWsp(d, textoComprobanteWsp(c, proyecto)), '_blank', 'noopener')
  }
  async function enviar() {
    setErr('')
    const d = numero()
    if (!d) return
    setBusy(true)
    try {
      const a = await enviarComprobanteWsp(c.id, d)
      setEnvio({ wsp_a: a, wsp_at: new Date().toISOString(), wsp_estado: 'pendiente', wsp_error: null })
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const demora = saliendo && envio.wsp_at && Date.now() - new Date(envio.wsp_at).getTime() > 90000
  const que = c.tipo === 'factura' ? 'la factura' : 'la boleta'
  const marca = marcaEmpresa(proyecto)      // Century nunca sale por el 960 de Urbis (sql/277)
  const deOtraEmpresa = marca.empresa !== 'URBIS'
  const cuando = envio?.wsp_at ? ' · ' + new Date(envio.wsp_at).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <div className="cp-wsp">
      <p className="cp-sub">📲 Enviar {que} al cliente por WhatsApp</p>
      <div className="cp-wsp-fila">
        <input value={tel} inputMode="tel" placeholder="Celular (9 dígitos)" aria-label="Celular al que se envía"
          data-ayuda="Celular al que se envía el comprobante por WhatsApp, 9 dígitos. Viene el de la ficha del cliente; puedes tocar otro registrado o escribir uno nuevo. Enter también envía."
          onChange={e => { tocado.current = true; setTel(e.target.value.replace(/[^\d+ ]/g, '').slice(0, 18)) }}
          onKeyDown={e => { if (e.key === 'Enter' && numeroProyecto !== undefined) (numeroProyecto ? enviar : abrir)() }} />
        {numeroProyecto
          ? <button type="button" className="btn-primary" onClick={enviar} disabled={busy || (saliendo && !demora)}>
              {busy ? 'Pidiendo…' : saliendo && !demora ? 'Enviando…' : envio?.wsp_estado ? 'Enviar otra vez' : 'Enviar'}
            </button>
          : numeroProyecto === null && <button type="button" className="btn-primary" onClick={abrir}>Abrir WhatsApp</button>}
      </div>
      {registrados.length > 0
        ? <p className="muted small cp-wsp-reg">Registrado{registrados.length > 1 ? 's' : ''}: {registrados.map(n => (
            <button type="button" key={n} className={'link-btn' + (tel.replace(/\D/g, '').endsWith(n) ? ' on' : '')} onClick={() => { tocado.current = true; setTel(n) }}>{celularBonito(n)}</button>
          ))} · o escribe otro número.</p>
        : <p className="muted small cp-wsp-reg">El cliente no tiene celular en su ficha: escribe el número.</p>}
      {numeroProyecto
        ? <p className="muted small cp-wsp-reg">Al emitirse sale solo al celular de la ficha, con el PDF adjunto. Aquí lo mandas otra vez o a otro número, por el WhatsApp del proyecto ({celularBonito(numeroProyecto) || 'conectado'}). <button type="button" className="link-btn" onClick={abrir}>O mandarlo desde mi WhatsApp</button></p>
        : numeroProyecto === null && <p className="muted small cp-wsp-reg">{deOtraEmpresa && <>Este proyecto es de <b>{marca.nombre}</b>: no sale solo ni por el número de Urbis. Mándalo desde el WhatsApp de {marca.nombre}. </>}Se abre {deOtraEmpresa ? 'WhatsApp' : 'tu WhatsApp'} con el mensaje y el enlace {c.tipo === 'factura' ? 'de la factura' : 'de la boleta'} ya escritos: solo falta presionar enviar.</p>}
      {err && <p className="error" style={{ textTransform: 'none', margin: '.3rem 0 0' }}>{err}</p>}
      {!err && saliendo && <p className="cp-busca">{!demora && <span className="cp-gira" />}{demora
        ? 'Está tardando más de lo normal: revisa que el WhatsApp del proyecto esté conectado. Se puede volver a enviar.'
        : 'Enviando a ' + celularBonito(envio.wsp_a) + '… sale en unos segundos.'}</p>}
      {!err && sinConfirmar && <p className="cp-busca">Salió a {celularBonito(envio.wsp_a)}{cuando} · WhatsApp todavía no confirma que llegó.</p>}
      {!err && envio?.wsp_estado === 'entregado' && <p className="cp-busca ok">✓ Le llegó a {celularBonito(envio.wsp_a)}{cuando}</p>}
      {!err && envio?.wsp_estado === 'leido' && <p className="cp-busca ok">✓✓ Lo leyó {celularBonito(envio.wsp_a)}{cuando}</p>}
      {!err && envio?.wsp_estado === 'fallido' && <p className="cp-busca no">✗ No le llegó{envio.wsp_a ? ' a ' + celularBonito(envio.wsp_a) : ''}{cuando}: {motivoWsp(envio.wsp_error)}</p>}
    </div>
  )
}

// ---------------------------------------------------------------- emitir
// `grupo` es un depósito tal como lo arma agruparPagos (una cascada = varias
// cuotas con un voucher → una sola boleta con una línea por cuota).
// Si el depósito es de la inicial o de la separación, se le juntan los otros de la
// misma venta que siguen sin boleta (28 nov 2026): una sola boleta por la inicial.
export function EmitirComprobante({ grupo, proyecto, cliente, lote, totalCuotas, ventaId, onCerrar, onListo }) {
  const idVenta = ventaId || grupo.referencia?.sale_id || grupo.items.find(p => p.sale_id)?.sale_id
  const [tipo, setTipo] = useState('boleta')
  const [b, setB] = useState(() => datosBoleta(cliente))
  const [titulares, setTitulares] = useState(() => cliente ? [cliente] : [])
  const [titular, setTitular] = useState(cliente ? '0' : '')
  const [cargandoTitulares, setCargandoTitulares] = useState(!!idVenta)
  const [errTitulares, setErrTitulares] = useState(false)
  const editadoB = useRef(false)
  const [f, setF] = useState({ numero: '', nombre: '', direccion: '' })
  const [lineas, setLineas] = useState({})      // solo las que se corrigieron a mano
  const textoLinea = p => lineas[p.id] ?? descripcionPago(p, lote, proyecto, totalCuotas)
  const [emisor, setEmisor] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [pedido, setPedido] = useState(null)     // el comprobante, una vez pedido
  // el nombre que se trae solo al escribir el DNI (b) o el RUC (f)
  const [busca, setBusca] = useState({ b: null, f: null })
  const turnos = useRef({ b: 0, f: 0 })
  useEffect(() => () => { turnos.current.b++; turnos.current.f++ }, [])

  // LA SEPARACIÓN Y LA INICIAL, EN UNA SOLA BOLETA (28 nov 2026). El cliente separa con
  // S/ 50 (ese pago no lleva boleta sola) y a la semana completa con S/ 450 en otro
  // voucher: aquí se buscan los otros pagos de la inicial de ESA venta sin boleta y van
  // marcados de entrada. Se puede desmarcar el que no vaya.
  // UNA CUOTA EN DOS DEPÓSITOS (2 dic 2026): igual con la cuota. Cuota de S/ 502, deposita
  // 500 y luego 2 → el otro pago de la MISMA cuota va marcado y sale UNA boleta por 502.
  // Los demás pagos recientes de la venta sin boleta se ofrecen sin marcar.
  const [otros, setOtros] = useState(null)                     // null = buscando
  const [errOtros, setErrOtros] = useState(false)
  const [fuera, setFuera] = useState(() => new Set())         // los que no van (desmarcados)
  useEffect(() => {
    let vivo = true
    pagosParaJuntar(grupo.items).then(l => {
      if (!vivo) return
      setFuera(new Set(l.filter(p => !p.marcado).map(p => p.id)))
      setOtros(l)
    }).catch(() => { if (vivo) { setErrOtros(true); setOtros([]) } })
    return () => { vivo = false }
  }, [])   // eslint-disable-line
  const items = useMemo(() => [...grupo.items, ...(otros || []).filter(p => !fuera.has(p.id))]
    .sort((x, y) => (x.installment?.installment_number || 0) - (y.installment?.installment_number || 0)
      || String(x.date || '').localeCompare(String(y.date || ''))), [grupo, otros, fuera])
  const total = items.reduce((s, p) => s + Number(p.amount || 0), 0)
  const juntos = items.length > grupo.items.length
  const soloSeparacion = otros !== null && items.every(p => p.income_type === 'separacion')

  // LAS LÍNEAS DEL COMPROBANTE (sql/206). Un depósito que el sistema partió en dos
  // (cierra la cuota 36 y adelanta la 37) puede salir:
  //   auto    "Como se pagó": una línea por pedazo (lo de siempre)
  //   una     "Una sola línea": una línea por el total, con el texto que se quiera
  //   partir  "Partir": las líneas y los montos que se quieran; tienen que sumar el total
  // el cobro pagado con varios vouchers (25 nov): si dos pagos son de la MISMA cuota (o
  // los dos son la inicial) sale de entrada en una sola línea: "CUOTA N° 5 …" por el
  // total, no dos líneas de la cuota 5
  // Lo mismo la separación con la inicial: una línea, "CUOTA INICIAL …" por las dos.
  const modoDe = lista => {
    const conceptos = lista.map(p => p.installment_id || (esDeInicial(p) ? 'inicial' : p.income_type))
    return new Set(conceptos).size < conceptos.length ? 'una' : 'auto'
  }
  const [modo, setModo] = useState(() => modoDe(grupo.items))
  const [unaMano, setUna] = useState(null)      // null = la que propone el sistema
  const una = unaMano ?? descripcionJunta(items, lote, proyecto)
  const [partes, setPartes] = useState(null)    // [{ desc, monto }]; null = todavía no se abrió "Partir"
  // se juntó o se quitó un pago: las líneas se vuelven a proponer con los que quedan
  const cuales = items.map(p => p.id).join()
  const antes = useRef(cuales)
  useEffect(() => {
    if (antes.current === cuales) return
    antes.current = cuales
    setModo(modoDe(items)); setUna(null); setPartes(null); setErr('')
  }, [cuales])   // eslint-disable-line
  const centavos = v => Math.round(Number(v || 0) * 100)
  const montoValido = v => /^\d+(\.\d{1,2})?$/.test(String(v || '').trim()) && centavos(v) > 0
  const sumaPartes = (partes || []).reduce((s, x) => s + (montoValido(x.monto) ? centavos(x.monto) : 0), 0)
  const difPartes = centavos(total) - sumaPartes   // > 0 falta repartir · < 0 se pasa
  function elegirModo(m) {
    // "Partir" arranca con lo que propone el sistema: se cambian los montos y los textos
    if (m === 'partir' && !partes) setPartes(items.map(p => ({ desc: textoLinea(p), monto: Number(p.amount || 0).toFixed(2) })))
    setModo(m)
    setErr('')
  }
  const cambiarParte = (i, campo, v) => setPartes(l => l.map((x, k) => k === i ? { ...x, [campo]: v } : x))
  const limpiarMonto = v => {
    const s = String(v).replace(',', '.').replace(/[^\d.]/g, '')
    const [ent, ...dec] = s.split('.')
    return dec.length ? ent + '.' + dec.join('').slice(0, 2) : ent
  }
  // una línea nueva se lleva lo que falta repartir (si falta algo)
  const agregarParte = () => setPartes(l => [...l, { desc: '', monto: difPartes > 0 ? (difPartes / 100).toFixed(2) : '' }])
  const quitarParte = i => setPartes(l => l.filter((_, k) => k !== i))
  // la diferencia la absorbe la última línea, mientras le quede algo
  const cuadrarUltima = () => setPartes(l => l.map((x, k) => k === l.length - 1
    ? { ...x, monto: ((centavos(montoValido(x.monto) ? x.monto : 0) + difPartes) / 100).toFixed(2) } : x))
  const ultimaAbsorbe = partes?.length > 0 && centavos(montoValido(partes[partes.length - 1].monto) ? partes[partes.length - 1].monto : 0) + difPartes > 0
  const opcionesModo = [
    { k: 'auto', t: 'Como se pagó', s: items.length > 1 ? items.length + ' líneas, una por ' + (items.every(p => p.income_type === 'cuota') ? 'cuota' : 'pago') : 'una línea' },
    ...(items.length > 1 ? [{ k: 'una', t: 'Una sola línea', s: 'por ' + soles(total) + ', texto libre' }] : []),
    { k: 'partir', t: 'Partir', s: 'líneas y montos a mano' },
  ]

  // LA FECHA DE EMISIÓN (sql/192): la del pago, si es de hoy, ayer o anteayer. Un
  // voucher que llegó anoche se boletea hoy con la fecha de ayer. SUNAT recibe el
  // comprobante hasta 3 días después de su fecha: más atrás no se deja.
  const fechas = useMemo(() => {
    const hoy = hoyLima()
    // con varios pagos manda el ÚLTIMO: la boleta no puede ser anterior a ninguno
    const pago = items.map(p => String(p.date || '').slice(0, 10)).filter(Boolean).sort().pop() || hoy
    const viejo = pago < sumarDias(hoy, -2)
    // de hoy hacia atrás hasta el día del pago; si el pago es más viejo, solo hoy
    const opciones = viejo ? [hoy] : [0, 1, 2].map(n => sumarDias(hoy, -n)).filter(f => f >= pago)
    return { hoy, pago, opciones: opciones.length ? opciones : [hoy], viejo }
  }, [items])
  const [fechaMano, setFecha] = useState(null)
  const fecha = fechas.opciones.includes(fechaMano) ? fechaMano : fechas.opciones[fechas.opciones.length - 1]

  useEffect(() => { emisorDelServidor(proyecto?.fact_ruc).then(setEmisor) }, [proyecto?.fact_ruc])

  // Se consultan ambos compradores, incluso cuando la ficha ya pasó al principal.
  // El destinatario del comprobante se elige sin cambiar al titular de la venta.
  useEffect(() => {
    if (!idVenta) return
    let vivo = true
    const campos = 'id, full_name, doc_type, doc_number, address, district'
    setCargandoTitulares(true)
    setErrTitulares(false)
    supabase.from('sales').select(`client:clients!sales_client_id_fkey(${campos}), co_client:clients!sales_co_client_id_fkey(${campos})`).eq('id', idVenta).maybeSingle()
      .then(({ data, error }) => {
        if (!vivo) return
        if (error || !data) { setErrTitulares(true); return }
        const lista = [data.client, data.co_client].filter((c, i, todos) => c && todos.findIndex(x => x?.id === c.id) === i)
        setTitulares(lista)
        if (!editadoB.current && lista[0]) { setB(datosBoleta(lista[0])); setTitular('0') }
      })
      .catch(() => { if (vivo) setErrTitulares(true) })
      .finally(() => { if (vivo) setCargandoTitulares(false) })
    return () => { vivo = false }
  }, [idVenta])

  function elegirTitular(valor) {
    const c = titulares[Number(valor)]
    if (!c || valor === '') return
    editadoB.current = true
    turnos.current.b++
    setBusca(x => ({ ...x, b: null }))
    setTitular(valor)
    setB(datosBoleta(c))
    setErr('')
  }

  function editarDestinatario(cual, campo, valor) {
    turnos.current[cual]++
    setBusca(x => ({ ...x, [cual]: null }))
    if (cual === 'b') { editadoB.current = true; setTitular('') }
    const poner = cual === 'b' ? setB : setF
    poner(x => ({ ...x, [campo]: valor }))
  }

  // Se escribe el DNI o el RUC y el nombre (o la razón social y el domicilio
  // fiscal) se llena solo. Si no se puede, queda para escribirlo a mano.
  async function traerNombre(cual, doc) {
    const turno = ++turnos.current[cual]
    const poner = cual === 'b' ? setB : setF
    setBusca(x => ({ ...x, [cual]: { estado: 'buscando' } }))
    const r = await consultarDoc(doc, { vivo: () => turnos.current[cual] === turno })
    if (turnos.current[cual] !== turno) return   // ya se escribió otro número
    if (r.ok) {
      // solo si el número sigue siendo el que se consultó
      poner(x => x.numero === doc ? { ...x, nombre: r.nombre, direccion: r.direccion || '' } : x)
      setBusca(x => ({ ...x, [cual]: { estado: 'ok', fuente: r.fuente, situacion: r.situacion } }))
    } else setBusca(x => ({ ...x, [cual]: r.mensaje ? { estado: 'no', mensaje: r.mensaje } : null }))
  }
  function cambiarDni(valor) {
    const v = b.tipo_doc === '1' ? valor.replace(/\D/g, '').slice(0, 8) : valor
    editadoB.current = true
    setTitular('')
    setB(x => ({ ...x, numero: v, ...(v !== x.numero ? { nombre: '', direccion: '' } : {}) }))
    turnos.current.b++
    if (b.tipo_doc === '1' && v.length === 8 && v !== b.numero) traerNombre('b', v)
    else setBusca(x => ({ ...x, b: null }))
  }
  function cambiarRuc(valor) {
    const v = valor.replace(/\D/g, '').slice(0, 11)
    setF(x => ({ ...x, numero: v, ...(v !== x.numero ? { nombre: '', direccion: '' } : {}) }))
    turnos.current.f++
    if (rucValido(v) && v !== f.numero) traerNombre('f', v)
    else setBusca(x => ({ ...x, f: v.length === 11 && !rucValido(v) ? { estado: 'no', mensaje: 'Ese RUC no es válido: revisa los dígitos.' } : null }))
  }
  const buscando = busca[tipo === 'factura' ? 'f' : 'b']?.estado === 'buscando'
  const notaBusqueda = q => !q ? null
    : q.estado === 'buscando' ? <span className="cp-busca"><span className="cp-gira" /> Buscando los datos…</span>
    : q.estado === 'ok' ? <span className="cp-busca ok">✓ {q.fuente === 'cliente' ? 'Ya es cliente: datos de su ficha' : 'Datos de ' + q.fuente}</span>
    : <span className="cp-busca no">{q.mensaje}</span>

  // ya pedido: se mira hasta que salga (el servidor lo toma en segundos). El PDF se
  // arma un instante DESPUÉS de que SUNAT acepta: se sigue mirando un poco más para
  // que aparezca "Ver / imprimir" sin tener que cerrar y volver a abrir.
  const sinPdf = useRef(0)
  useEffect(() => {
    if (!pedido) return
    const faltaPdf = estaVivo(pedido) && !pedido.pdf_url && sinPdf.current < 20
    if (!enCamino(pedido) && !faltaPdf) return
    const t = setInterval(async () => {
      if (!enCamino(pedido)) sinPdf.current++
      const { data } = await supabase.from('comprobantes').select(COLS_COMPROBANTE).eq('id', pedido.id).maybeSingle()
      if (data) setPedido(data)
    }, 2000)
    return () => clearInterval(t)
  }, [pedido])
  useEffect(() => { if (pedido) onListo?.(pedido) }, [pedido?.estado, pedido?.pdf_url])   // eslint-disable-line

  function revisar() {
    if (tipo === 'factura') {
      if (!rucValido(f.numero)) return 'El RUC del cliente no es válido (11 dígitos).'
      if (f.nombre.trim().length < 3) return 'Falta la razón social del cliente.'
      return revisarLineas()
    }
    if (cargandoTitulares) return 'Espera a que se carguen los titulares del contrato.'
    if (b.nombre.trim().length < 3) return 'Falta el nombre del cliente.'
    if (b.tipo_doc === '1' && !/^\d{8}$/.test(b.numero.trim())) return 'El DNI tiene 8 dígitos.'
    if (['4', '7'].includes(b.tipo_doc) && b.numero.trim().length < 4) return 'Falta el número del documento.'
    if (b.tipo_doc === '0' && total > 700) return 'Una boleta de más de S/ 700 lleva el documento del cliente.'
    return revisarLineas()
  }
  function revisarLineas() {
    if (modo === 'una') return una.trim() ? '' : 'Escribe la descripción de la línea.'
    if (modo === 'partir') {
      if (!partes?.length) return 'Falta al menos una línea.'
      if (partes.some(x => !x.desc.trim())) return 'Ninguna línea puede quedar sin descripción.'
      const mala = partes.findIndex(x => !montoValido(x.monto))
      if (mala >= 0) return 'El monto de la línea ' + (mala + 1) + ' no vale: mayor que cero y con 2 decimales como máximo.'
      if (difPartes !== 0) return 'Las líneas suman ' + soles(sumaPartes / 100) + ' y lo cobrado es ' + soles(total) + ': tienen que dar lo mismo.'
      return ''
    }
    return items.some(p => !textoLinea(p).trim()) ? 'Ninguna línea puede quedar sin descripción.' : ''
  }
  // lo que se manda a la base: nada si es "como se pagó" (la base arma una por pago)
  const lineasLibres = () => modo === 'una' ? [{ descripcion: una, monto: total }]
    : modo === 'partir' ? partes.map(x => ({ descripcion: x.desc, monto: Number(x.monto) }))
    : null

  async function emitir() {
    const falta = revisar()
    setErr(falta)
    if (falta) return
    setBusy(true)
    try {
      const cli = tipo === 'factura'
        ? { tipo_doc: '6', numero: f.numero.trim(), nombre: f.nombre, direccion: f.direccion }
        : { tipo_doc: b.tipo_doc, numero: b.tipo_doc === '0' ? '' : b.numero.trim(), nombre: b.nombre, direccion: b.direccion }
      // solo se manda si no es hoy: así un panel nuevo funciona aunque la base aún no tenga sql/192
      const id = await pedirComprobante({ pagos: items.map(p => p.id), tipo, cliente: cli,
        descripciones: Object.fromEntries(items.map(p => [p.id, textoLinea(p)])),
        fecha: fecha !== fechas.hoy ? fecha : undefined, lineas: lineasLibres() })
      const { data } = await supabase.from('comprobantes').select(COLS_COMPROBANTE).eq('id', id).maybeSingle()
      setPedido(data || { id, estado: 'pendiente', tipo, serie: '', numero: null })
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  const sinServidor = emisor !== undefined && !emisorVisto(emisor)
  const enPrueba = emisorVisto(emisor) && emisor.ambiente === 'beta'
  const est = pedido ? (ESTADOS[pedido.estado] || ESTADOS.pendiente) : null

  return (
    <div className="modal-bg" onClick={busy ? undefined : onCerrar}>
      <div className="glass modal cp-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <b className="u-f1">🧾 {pedido ? 'Comprobante' : 'Emitir comprobante'} — {soles(total)}</b>
          <button className="btn-ghost" onClick={onCerrar} disabled={busy} aria-label="Cerrar">&#10005;</button>
        </div>
        <MarcaEmisor proyecto={proyecto} emisor={emisor} />

        {pedido ? (
          <div className="cp-resultado">
            <p className={'cp-grande ' + est.c}>
              {enCamino(pedido) && <span className="cp-gira" />}
              {pedido.tipo === 'factura' ? 'Factura' : 'Boleta'} {nombreComprobante(pedido)} — {est.t}
            </p>
            <p className="muted">{pedido.mensaje || est.ayuda}</p>
            {esPrueba(pedido) && <p className="cp-nota">Salió por el ambiente de <b>pruebas</b> de SUNAT: no tiene valor y no se pone como boleta del pago.</p>}
            <div className="acc-row u-mt-12">
              {pedido.pdf_url && <a className="btn-primary btn-link" href={pedido.pdf_url} target="_blank" rel="noreferrer">📄 Ver / imprimir</a>}
              <button className="btn-ghost" onClick={onCerrar}>{enCamino(pedido) ? 'Cerrar (sigue saliendo solo)' : 'Cerrar'}</button>
            </div>
            <EnviarWsp c={pedido} proyecto={proyecto} />
          </div>
        ) : (
          <>
            {sinServidor && <p className="cp-nota">El facturador del servidor no está contestando{emisor?.error ? ' (' + emisor.error + ')' : emisor ? '' : ' o este RUC todavía no está cargado ahí'}. Puedes pedir el comprobante igual: queda en cola y sale solo cuando esté listo.</p>}
            {enPrueba && <p className="cp-nota">Este RUC está en el ambiente de <b>pruebas</b> de SUNAT: lo que se emita no tiene valor.</p>}

            <div className="cp-tipo">
              <button type="button" className={tipo === 'boleta' ? 'on' : ''} onClick={() => setTipo('boleta')}>Boleta<small>persona, con DNI</small></button>
              <button type="button" className={tipo === 'factura' ? 'on' : ''} onClick={() => setTipo('factura')}>Factura<small>empresa, con RUC</small></button>
            </div>

            {tipo === 'boleta' ? (
              <div className="form-grid">
                {cargandoTitulares && <p className="cp-busca span2"><span className="cp-gira" /> Cargando titulares del contrato…</p>}
                {errTitulares && <p className="cp-nota span2">No se pudieron cargar los titulares. Cierra y vuelve a abrir esta ventana para elegir uno, o completa sus datos a mano.</p>}
                {titulares.length > 1 && <label className="span2">¿A quién emitir la boleta?
                  <select value={titular} onChange={e => elegirTitular(e.target.value)}
                    data-ayuda="La venta tiene varios titulares en el contrato: elige a cuál sale la boleta y se llenan solos su documento, nombre y dirección.">
                    <option value="" disabled>Datos ingresados a mano</option>
                    {titulares.map((c, i) => <option key={c.id} value={String(i)}>
                      {c.full_name}{datosBoleta(c).tipo_doc !== '0' ? ' · ' + TIPO_DOC[datosBoleta(c).tipo_doc] + ' ' + c.doc_number : ' · sin documento registrado'}
                    </option>)}
                  </select>
                </label>}
                <label>Documento
                  <select value={b.tipo_doc} onChange={e => editarDestinatario('b', 'tipo_doc', e.target.value)}
                    data-ayuda="Tipo de documento del cliente que va en la boleta: DNI, carné de extranjería o pasaporte. “Sin documento” solo se permite si el total no pasa de S/ 700.">
                    {['1', '4', '7', '0'].map(k => <option key={k} value={k}>{TIPO_DOC[k]}</option>)}
                  </select>
                </label>
                <label>Número
                  <input value={b.tipo_doc === '0' ? '' : b.numero} disabled={b.tipo_doc === '0'} inputMode={b.tipo_doc === '1' ? 'numeric' : 'text'}
                    data-ayuda="Número del documento del cliente (DNI: 8 dígitos). Con el DNI completo se busca solo el nombre y la dirección para la boleta."
                    onChange={e => cambiarDni(e.target.value)} />
                  {notaBusqueda(busca.b)}
                </label>
                <label className="span2">A nombre de
                  <input value={b.nombre} onChange={e => editarDestinatario('b', 'nombre', e.target.value)} data-ayuda="Nombre completo del cliente tal como sale en la boleta. Se llena con el titular o la consulta del DNI; corrígelo si hace falta." />
                </label>
                <label className="span2">Dirección <span className="muted small">(opcional)</span>
                  <input value={b.direccion} onChange={e => editarDestinatario('b', 'direccion', e.target.value)} data-ayuda="Opcional: dirección del cliente que se imprime en la boleta." />
                </label>
              </div>
            ) : (
              <div className="form-grid">
                <label>RUC del cliente
                  <input value={f.numero} inputMode="numeric" maxLength={11} placeholder="11 dígitos"
                    data-ayuda="RUC de la empresa a la que sale la factura, 11 dígitos. Al completarlo se traen solos la razón social y el domicilio fiscal, y avisa si SUNAT lo tiene con problemas."
                    onChange={e => cambiarRuc(e.target.value)} />
                  {notaBusqueda(busca.f)}
                  <button type="button" className="link-btn small" disabled={!rucValido(f.numero) || busca.f?.estado === 'buscando' || busy}
                    onClick={() => traerNombre('f', f.numero)}>Buscar datos del RUC</button>
                </label>
                <label>Razón social
                  <input value={f.nombre} onChange={e => editarDestinatario('f', 'nombre', e.target.value)} data-ayuda="Razón social de la empresa tal como figura en SUNAT. Sale en la factura; se llena sola al buscar el RUC." />
                </label>
                <label className="span2">Domicilio fiscal <span className="muted small">(opcional)</span>
                  <input value={f.direccion} onChange={e => editarDestinatario('f', 'direccion', e.target.value)} data-ayuda="Opcional: domicilio fiscal de la empresa que se imprime en la factura. Se llena solo al buscar el RUC." />
                </label>
                {busca.f?.estado === 'ok' && rucConProblema(busca.f.situacion) && (
                  <p className="cp-nota span2 u-m0">SUNAT tiene a este RUC como <b>{busca.f.situacion}</b>: una factura a su nombre puede salir rechazada.</p>
                )}
              </div>
            )}

            <div className="form-grid">
              <label>Fecha de emisión
                <select value={fecha} onChange={e => setFecha(e.target.value)} disabled={fechas.opciones.length < 2}
                  data-ayuda="Fecha que lleva el comprobante. SUNAT deja hoy, ayer o anteayer, nunca antes del pago; si el pago es más antiguo, sale con la fecha de hoy.">
                  {fechas.opciones.map(f => <option key={f} value={f}>{nombreDia(f, fechas.hoy)} · {fechaPe(f)}</option>)}
                </select>
              </label>
              <p className="muted small span2" style={{ margin: 0, textTransform: 'none', alignSelf: 'end' }}>
                {fechas.viejo
                  ? <>{juntos ? 'El último pago' : 'El pago'} es del {fechaPe(fechas.pago)}: SUNAT solo deja emitir con hasta 2 días atrás, así que sale con la fecha de hoy.</>
                  : fecha !== fechas.hoy
                    ? <>Sale con la fecha del pago ({fechaPe(fecha)}), aunque se emita hoy.</>
                    : <>Puede llevar la fecha de hoy, ayer o anteayer, nunca antes del pago.</>}
              </p>
            </div>

            {otros === null && <p className="cp-busca"><span className="cp-gira" /> Buscando si esta venta tiene otro pago sin boleta…</p>}
            {errOtros && <p className="cp-nota">No se pudo revisar si este cliente tiene otro pago sin boleta. Si pagó en dos depósitos, cierra y vuelve a abrir esta ventana antes de emitir.</p>}
            {otros?.length > 0 && (
              <div className="cp-juntar">
                <p className="cp-sub">🔗 {juntos ? 'Van juntos, en un solo comprobante' : 'Se pueden juntar en un solo comprobante'} <span className="muted small">(pagos de esta venta sin boleta todavía; marca los que van en este comprobante)</span></p>
                {[...grupo.items, ...otros].sort((x, y) => String(x.date || '').localeCompare(String(y.date || ''))).map(p => {
                  const propio = grupo.items.some(g => g.id === p.id)
                  return (
                    <label key={p.id} className="cp-linea">
                      <input type="checkbox" checked={propio || !fuera.has(p.id)} disabled={propio || busy}
                        data-ayuda="Marcado: este pago de la misma venta va en este comprobante (ej: separación + inicial en una sola boleta). Desmárcalo para dejarlo fuera; el pago que abriste siempre va."
                        onChange={e => { const si = e.target.checked; setFuera(x => { const n = new Set(x); if (si) n.delete(p.id); else n.add(p.id); return n }) }} />
                      <span>{p.income_type === 'separacion' ? 'Separación' : p.income_type === 'inicial' ? 'Inicial'
                        : p.income_type === 'cuota' ? 'Cuota N° ' + (p.installment?.installment_number ?? '') : p.income_type === 'mora' ? 'Mora' : 'Otro pago'} del {fechaPe(p.date)}
                        <small className="muted">{p.operation_number ? ' · operación ' + p.operation_number : ''}{propio ? ' · este pago' : ''}{!propio && p.receipt_na ? ' · estaba en "no aplica"' : ''}</small></span>
                      <b>{soles(p.amount)}</b>
                    </label>
                  )
                })}
              </div>
            )}
            {soloSeparacion && <p className="cp-nota cp-nota-sep">{otros.some(esDeInicial)
              ? 'Así sale solo por la separación: marca la inicial para emitir una sola por las dos.'
              : 'Es solo la separación: lo normal es no boletearla sola. Cuando el cliente complete la inicial se emite UNA por las dos; si la emites ahora, la inicial saldrá aparte.'}</p>}

            <p className="cp-sub">Detalle <span className="muted small">(así sale en el comprobante; se puede corregir)</span></p>
            <div className="cp-tipo cp-modo" role="radiogroup" aria-label="Cómo salen las líneas del comprobante">
              {opcionesModo.map(o => (
                <button type="button" key={o.k} role="radio" aria-checked={modo === o.k} className={modo === o.k ? 'on' : ''}
                  onClick={() => elegirModo(o.k)}>{o.t}<small>{o.s}</small></button>
              ))}
            </div>

            {modo === 'auto' && items.map(p => (
              <div className="cp-linea" key={p.id}>
                <input value={textoLinea(p)} maxLength={240} aria-label="Descripción de la línea"
                  data-ayuda="Descripción de esta línea tal como sale en el comprobante (máx. 240 letras). Viene armada según el pago; puedes corregirla, pero no dejarla vacía."
                  onChange={e => setLineas(x => ({ ...x, [p.id]: e.target.value }))} />
                <b>{soles(p.amount)}</b>
              </div>
            ))}

            {modo === 'una' && (
              <div className="cp-linea">
                <input value={una} maxLength={240} aria-label="Descripción de la única línea" autoFocus
                  data-ayuda="Texto de la única línea del comprobante, que lleva el total cobrado (máx. 240 letras). Escríbelo como quieres que lo vea el cliente."
                  onChange={e => setUna(e.target.value)} />
                <b>{soles(total)}</b>
              </div>
            )}

            {modo === 'partir' && partes && <>
              {partes.map((x, i) => (
                <div className="cp-linea cp-parte" key={i}>
                  <input value={x.desc} maxLength={240} placeholder={'Descripción de la línea ' + (i + 1)}
                    data-ayuda="Descripción de esta línea del comprobante (máx. 240 letras). Ninguna línea puede quedar vacía." aria-label={'Descripción de la línea ' + (i + 1)}
                    onChange={e => cambiarParte(i, 'desc', e.target.value)} />
                  <div className={'cp-monto' + (x.monto !== '' && !montoValido(x.monto) ? ' mal' : '')}>
                    <span>S/</span>
                    <input value={x.monto} inputMode="decimal" placeholder="0.00" aria-label={'Monto de la línea ' + (i + 1)}
                      data-ayuda="Monto de esta línea en soles, sin S/ (máx. 2 decimales). Todas las líneas deben sumar exactamente lo cobrado."
                      onChange={e => cambiarParte(i, 'monto', limpiarMonto(e.target.value))}
                      onBlur={() => montoValido(x.monto) && cambiarParte(i, 'monto', Number(x.monto).toFixed(2))} />
                  </div>
                  <button type="button" className="btn-ghost cp-quitar" onClick={() => quitarParte(i)} disabled={partes.length < 2}
                    aria-label={'Quitar la línea ' + (i + 1)} title="Quitar esta línea">&#10005;</button>
                </div>
              ))}
              <div className="cp-partir-pie">
                <button type="button" className="link-btn" onClick={agregarParte} disabled={partes.length >= 30}>+ Agregar línea</button>
                {difPartes !== 0 && (
                  <span className="cp-busca no">
                    {difPartes > 0 ? 'Faltan ' + soles(difPartes / 100) + ' por repartir' : 'Se pasan por ' + soles(-difPartes / 100)}
                    {ultimaAbsorbe && <> · <button type="button" className="link-btn" onClick={cuadrarUltima}>cuadrar con la última línea</button></>}
                  </span>
                )}
                {difPartes === 0 && <span className="cp-busca ok">✓ Las líneas suman lo cobrado</span>}
              </div>
            </>}
            <div className="cp-linea cp-total"><span>Total, sin IGV</span><b>{soles(total)}</b></div>

            {err && <p className="error u-tt-n">{err}</p>}
            <div className="acc-row u-mt-12">
              <button className="btn-primary" onClick={emitir} disabled={busy || buscando || otros === null || (tipo === 'boleta' && cargandoTitulares)}>
                {busy ? 'Pidiendo…' : buscando ? 'Buscando los datos…' : tipo === 'boleta' && cargandoTitulares ? 'Cargando titulares…' : otros === null ? 'Revisando otros pagos…' : 'Emitir ' + tipo + ' por ' + soles(total)}
              </button>
              <button type="button" className="btn-ghost" onClick={onCerrar} disabled={busy}>Cancelar</button>
            </div>
            <p className="muted small u-mt-8 u-tt-n">
              Una vez emitida no se corrige: si algo quedó mal, se anula y se emite otra.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- detalle
export function ComprobanteDetalle({ comprobante: inicial, proyecto, onCerrar, onCambio }) {
  const { esJefe } = useAuth()
  const [c, setC] = useState(inicial)
  const [busy, setBusy] = useState(false)
  const e = ESTADOS[c.estado] || ESTADOS.pendiente

  async function releer() {
    const { data } = await supabase.from('comprobantes').select(COLS_COMPROBANTE).eq('id', c.id).maybeSingle()
    if (data) { setC(data); onCambio?.(data) }
  }
  useEffect(() => {
    if (!enCamino(c)) return
    const t = setInterval(releer, 3000)
    return () => clearInterval(t)
  }, [c.estado])   // eslint-disable-line

  async function anular() {
    const conNota = anulaConNota(c)
    const motivo = await pedir('¿Por qué se anula ' + (c.tipo === 'factura' ? 'la factura ' : 'la boleta ') + nombreComprobante(c) + '?\n\n' +
      (conNota
        ? 'Pasaron más de 7 días desde que se emitió: SUNAT ya no acepta la baja. Se emite una NOTA DE CRÉDITO por el total, a nombre del mismo cliente'
          + (c.tipo === 'boleta' ? ' (SUNAT la recibe en el resumen del día siguiente)' : '') + '. Cuando SUNAT la acepte, '
          + (c.tipo === 'factura' ? 'la factura' : 'la boleta') + ' queda anulada.\n\n'
        : '')
      + 'El motivo va a SUNAT. Ejemplo: "error en el documento del cliente". '
      + (esDeGasto(c) ? 'El gasto NO se borra: queda sin factura, para emitirle otra o subirle su RH.' : 'El pago NO se borra: queda sin comprobante para emitirle otro.'),
      { titulo: conNota ? 'Anular con nota de crédito' : 'Anular comprobante', tipo: 'largo', obligatorio: true, peligro: true, aceptar: conNota ? 'Emitir nota de crédito' : 'Anular', ayudaMouse: 'Motivo de la anulación; es obligatorio y se envía a SUNAT. Ej: error en el documento del cliente. El pago o gasto no se borra, solo queda sin comprobante.' })
    if (motivo === null) return
    setBusy(true)
    try {
      const r = await anularComprobante(c.id, motivo)
      await releer()
      avisar(r === 'nota' ? 'Nota de crédito pedida. El servidor la emite en unos segundos' + (c.tipo === 'boleta' ? ' y SUNAT la recibe en el resumen de mañana' : '') + '; cuando la acepte, ' + (c.tipo === 'factura' ? 'la factura' : 'la boleta') + ' figura como anulada.'
        : r === 'pedido' ? 'Anulación pedida. El servidor le informa la baja a SUNAT; en unos minutos (la boleta, con el resumen del día) figura como anulada.' : 'Comprobante anulado.', { tono: 'ok' })
    } catch (err) { avisar(err.message, { tono: 'error' }) }
    setBusy(false)
  }

  // la nota de crédito de este comprobante, o el comprobante que anula esta nota
  const [ligado, setLigado] = useState(null)
  useEffect(() => {
    const id = c.tipo === 'nota_credito' ? c.ref_id : c.nota_id
    if (!id) { setLigado(null); return }
    let vivo = true
    supabase.from('comprobantes').select(COLS_COMPROBANTE).eq('id', id).maybeSingle().then(({ data }) => { if (vivo) setLigado(data || null) })
    return () => { vivo = false }
  }, [c.id, c.nota_id, c.ref_id, c.estado])   // eslint-disable-line
  async function reintentar() {
    setBusy(true)
    try { await reintentarComprobante(c.id); await releer() } catch (err) { avisar(err.message, { tono: 'error' }) }
    setBusy(false)
  }

  // El pago (o los pagos, si fue una cascada) de este comprobante. Anular no borra el
  // pago: lo deja sin comprobante, libre para emitirle otro.
  const [pagos, setPagos] = useState(null)
  // la factura de un GASTO (sql/233): no tiene pago; cubre uno o más gastos
  const deGasto = esDeGasto(c)
  const [gastos, setGastos] = useState(null)
  const [quienEmite, setQuienEmite] = useState(null)
  useEffect(() => {
    if (!deGasto) return
    let vivo = true
    const ids = gastosDeComprobante(c)
    if (ids.length) supabase.from('expenses').select('id, request_number, voucher_grupo, issue_date, description, type, amount, recipient').in('id', ids).order('issue_date')
      .then(({ data }) => { if (vivo) setGastos(data || []) })
    else setGastos([])
    supabase.from('fact_emisores_gasto').select('nombre, razon_social').eq('ruc', c.ruc).maybeSingle().then(({ data }) => { if (vivo) setQuienEmite(data || null) })
    return () => { vivo = false }
  }, [c.id])   // eslint-disable-line
  useEffect(() => {
    if (deGasto) { setPagos(null); return }
    const ids = pagosDeComprobante(c)
    if (!ids.length) { setPagos([]); return }
    let vivo = true
    supabase.from('daily_income').select('id, date, amount, operation_number, voucher_url, lot:lots(id, mz, lt)').in('id', ids).order('date')
      .then(({ data }) => { if (vivo) setPagos(data || []) })
    return () => { vivo = false }
  }, [c.id])   // eslint-disable-line
  const lotePago = pagos?.find(p => p.lot)?.lot || null
  const sinValor = !estaVivo(c)

  const esNota = c.tipo === 'nota_credito'
  const puedeAnular = esJefe && estaVivo(c) && !['emitiendo', 'por_anular'].includes(c.estado) && !c.motivo_baja && !c.nota_id
    && (!esNota || c.numero == null)
  return (
    <div className="modal-bg" onClick={busy ? undefined : onCerrar}>
      <div className="glass modal cp-modal" onClick={ev => ev.stopPropagation()}>
        <div className="modal-head">
          <b className="u-f1">🧾 {nombreTipo(c)} {nombreComprobante(c)}</b>
          <button className="btn-ghost" onClick={onCerrar} disabled={busy} aria-label="Cerrar">&#10005;</button>
        </div>
        {proyecto && <MarcaEmisor proyecto={proyecto} />}
        <p className={'cp-grande ' + e.c}>{enCamino(c) && <span className="cp-gira" />}{e.t}{esPrueba(c) ? ' · PRUEBA sin valor' : ''}</p>
        <p className="muted u-tt-n">{c.mensaje || e.ayuda}</p>
        {esNota && (
          <p className="cp-nota">Anula la {c.ref_tipo === 'factura' ? 'factura' : 'boleta'} <b>{c.ref_serie}-{c.ref_numero}</b>
            {ligado ? ' (' + (ESTADOS[ligado.estado] || ESTADOS.pendiente).t + ')' : ''}. Motivo: “{c.nota_motivo}”.</p>
        )}
        {c.motivo_baja && c.estado !== 'anulado' && <p className="cp-nota">Anulación pedida: “{c.motivo_baja}”.
          {ligado && <> Va con la nota de crédito <b>{nombreComprobante(ligado) || 'en cola'}</b> ({(ESTADOS[ligado.estado] || ESTADOS.pendiente).t}).</>}</p>}
        {!esNota && c.estado === 'anulado' && ligado && <p className="cp-nota">Anulada con la nota de crédito <b>{nombreComprobante(ligado)}</b>.{ligado.pdf_url && <> <a href={ligado.pdf_url} target="_blank" rel="noreferrer">Ver la nota</a></>}</p>}
        <div className="cp-datos">
          {deGasto && <><span>Emite</span><b>{quienEmite ? quienEmite.nombre + ' · ' + quienEmite.razon_social : ''} (RUC {c.ruc})</b></>}
          <span>Fecha</span><b>{fechaPe(c.fecha_emision)}</b>
          <span>A nombre de</span><b>{c.cliente_nombre}</b>
          <span>{TIPO_DOC[c.cliente_tipo_doc] || 'Documento'}</span><b>{c.cliente_numero || '—'}</b>
          <span>Total</span><b>{soles(c.total)}</b>
        </div>
        {(c.items || []).map((it, i) => (
          <div className="cp-linea" key={i}><span>{it.descripcion}</span><b>{soles(it.monto)}</b></div>
        ))}
        {pagos && (
          <div className="cp-pago">
            <p className="cp-sub">💵 El pago de {esNota ? 'lo que anula esta nota' : c.tipo === 'factura' ? 'esta factura' : 'esta boleta'}{lotePago ? ' · lote ' + lotePago.mz + '-' + lotePago.lt : ''}</p>
            {pagos.length === 0
              ? <p className="muted small">El pago ya no está en el sistema (fue borrado).</p>
              : pagos.map(p => (
                <div className="cp-linea" key={p.id}>
                  <span>{fechaPe(p.date)} · operación {p.operation_number || '—'}{p.voucher_url && <> · <a href={p.voucher_url} target="_blank" rel="noreferrer">voucher</a></>}</span>
                  <b>{soles(p.amount)}</b>
                </div>
              ))}
            <p className="muted small" style={{ margin: '.4rem 0 0' }}>
              {esNota
                ? 'Cuando SUNAT acepte esta nota, el comprobante que anula queda sin valor y el pago queda libre para su comprobante correcto.'
                : c.estado === 'por_anular' || (c.motivo_baja && c.estado !== 'anulado')
                ? 'Se está anulando. Cuando SUNAT confirme la baja, el pago queda sin comprobante y se le puede emitir otro.'
                : sinValor
                  ? 'Este comprobante ya no vale: el pago quedó sin comprobante y se le puede emitir otro.'
                  : 'Si se anula, el pago NO se borra: queda sin comprobante y se le emite otro. Mientras tenga comprobante, el pago no se puede borrar ni cambiar de monto.'}
              {lotePago && <> <Link to={'/lotes/' + lotePago.id + '?tab=pagos'} onClick={onCerrar}>{sinValor ? 'Emitir otro desde la ficha del lote' : 'Ver el pago en la ficha del lote'} →</Link></>}
            </p>
          </div>
        )}
        {deGasto && gastos && (
          <div className="cp-pago">
            <p className="cp-sub">💸 {gastos.length === 1 ? 'El gasto' : 'Los ' + gastos.length + ' gastos'} de {esNota ? 'lo que anula esta nota' : 'esta factura'}</p>
            {gastos.length === 0
              ? <p className="muted small">El gasto ya no está en el sistema.</p>
              : gastos.map(g => (
                <div className="cp-linea" key={g.id}>
                  <span>{numeroDeGasto(g)} · {fechaPe(g.issue_date)} · {g.description || g.type}{g.recipient ? ' · ' + g.recipient : ''}</span>
                  <b>{soles(g.amount)}</b>
                </div>
              ))}
            <p className="muted small" style={{ margin: '.4rem 0 0' }}>
              {sinValor
                ? 'Esta factura ya no vale: el gasto quedó sin factura y se le puede emitir otra o subirle su RH.'
                : 'Si se anula, el gasto NO se borra: queda sin factura. Mientras tenga factura, el gasto no se puede borrar ni cambiar de monto.'}
              {' '}<Link to="/gastos" onClick={onCerrar}>Ir a Gastos →</Link>
            </p>
          </div>
        )}
        <div className="acc-row u-mt-14">
          {c.pdf_url && <a className="btn-primary btn-link" href={c.pdf_url} target="_blank" rel="noreferrer">📄 Ver / imprimir</a>}
          {c.xml_url && <a className="btn-ghost btn-link" href={c.xml_url} target="_blank" rel="noreferrer" title="El archivo firmado: es el comprobante de verdad">XML</a>}
          {c.cdr_url && <a className="btn-ghost btn-link" href={c.cdr_url} target="_blank" rel="noreferrer" title="La constancia de recepción de SUNAT">Constancia</a>}
          {c.estado === 'error' && <button className="btn-ghost" onClick={reintentar} disabled={busy}>↻ Reintentar ahora</button>}
          {puedeAnular && <button className="btn-ghost cp-anular" onClick={anular} disabled={busy}>Anular</button>}
        </div>
        {/* la factura de un gasto no se le manda a ningún cliente: es para el dueño del proyecto */}
        {!deGasto && <EnviarWsp c={c} proyecto={proyecto} />}
      </div>
    </div>
  )
}
