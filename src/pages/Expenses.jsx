import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { upload, subirRuta } from '../lib/archivos'
import { useMsg } from '../lib/saveFx'
// "preguntar" = confirmar de lib/dialogos: aquí ya hay una función confirmar(g) (el dinero se entregó)
import { avisar, confirmar as preguntar, pedir } from '../lib/dialogos'
import { fechaLetras } from '../lib/letras'
import { DEFAULT_GASTO_TEMPLATE, estadoGasto, numeroGasto, constanciaGasto, HojaConstancia, firmasEnPapelFaltan, hojaListaParaSubir } from '../components/ConstanciaGasto'
import { SubirHojaFirmada, CambiarFirma } from '../components/FirmaPapelGasto'
import { filtrarGastos, FILTRO_VACIO } from '../lib/buscarGastos'
import BuscadorGastos from '../components/BuscadorGastos'
import FichaGasto from '../components/FichaGasto'
import Paginador, { usePaginacion } from '../components/Paginador'
import { useAuth } from '../context/AuthContext'
import { useProject, ProjectPicker } from '../context/ProjectContext'
import { RUTA_GASTOS_CONSORCIO } from '../lib/consorcio'
import VisorDoc from '../components/VisorDoc'
import FirmaPad from '../components/FirmaPad'
import AprobarGasto from '../components/AprobarGasto'
import RegistrarPago from '../components/RegistrarPago'
import ReponerGasto from '../components/ReponerGasto'
import GastoDirecto, { CorregirGastoDirecto } from '../components/GastoDirecto'
import AnexosGasto, { AnexosChip, anexosDe, subirAnexo } from '../components/AnexosGasto'
import { useEsCelular } from '../lib/useEsCelular'
import { useMostrarAlAbrir } from '../lib/useMostrarAlAbrir'
import { Link, useSearchParams } from 'react-router-dom'
import { todasLasFilas } from '../lib/todasLasFilas'
import { SiluetaTabla } from '../components/Silueta'
import { EmitirFacturaGasto, gastoFacturable } from '../components/FacturaGasto'
import { ComprobanteChip, ComprobanteDetalle } from '../components/Comprobante'
import { emisoresGasto, COLS_FACTURA_GASTO, enCamino, estaVivo, nombreComprobante } from '../lib/comprobantes'

// la fecha de HOY en Lima: con la hora UTC, después de las 7 pm salía la de mañana
const hoy = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)
const soles = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })
// ADELANTO DE DINERO (16 nov 2026, pedido del dueño): dinero que se le adelanta a un socio
// (Victor, Alex) o a quien sea. Mismo circuito que los demás: constancia, firma de quien
// pide, aprobación de la socia y voucher. La base no limita el tipo (expenses.type es texto)
// COMERCIALIZACION (22 dic 2026, pedido del dueño): todo lo de ventas y marketing que no es
// comisión: publicidad, radio, banners, diseñador, sueldo y viáticos de vendedores
const TIPOS = ['PAGO DE COMISION', 'COMERCIALIZACION', 'GASTOS DE DESARROLLO', 'GASTOS ADMINISTRATIVOS', 'ADELANTO DE DINERO', 'OTROS']
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']

// Documentos que se pueden dar por NO APLICABLES (sql/66), casillero por
// casillero: un gasto viejo puede tener la factura y no la constancia.
const NA = { request_doc_url: 'request_doc_na', receipt_url: 'receipt_na', voucher_url: 'voucher_na' }
const naDe = campo => NA[campo]
const naMotivo = campo => NA[campo] + '_reason'
const LBL_DOC = { request_doc_url: 'la constancia firmada', receipt_url: 'el RH o la factura', voucher_url: 'el voucher del pago' }
// Motivos sacados de por que pasa de verdad. Si cada uno lo escribe a su manera,
// despues no se pueden contar ni explicarle al contador por que faltan.
const MOTIVOS_NA = [
  'GESTION ANTERIOR - el gasto es previo a este sistema',
  'GASTO ANTIGUO SIN RESPALDO - nunca se emitio',
  'PAGADO EN EFECTIVO - no hay voucher que subir',
  'DOCUMENTO EN FISICO - firmado en papel, no se escaneo',
  'EL PROVEEDOR NO EMITIO COMPROBANTE',
]

const GASTO_VARS = ['RECEPTOR','RECEPTOR_DNI','REMITENTE','REMITENTE_DNI','FECHA_LETRAS','MONTO','MONTO_LETRAS','MOTIVO','TIPO','PROYECTO','DESCUENTO','NUMERO']
const GASTO_BLOQUES = ['TABLA_DETALLE','FIRMA_RECEPTOR']

// la plantilla base, el estado real de una solicitud y la constancia viven en
// components/ConstanciaGasto (los usa también la pantalla de facturación, sql/145)
// adelantado por alguien, sin devolver todavía y no rechazado (sql/125)
const faltaReponer = g => !!g.adelanto_por && !g.reposicion_id && !g.rejected_at
// algún documento marcado NO APLICA a propósito. La constancia de un gasto registrado
// directo con el voucher (sql/200) no cuenta: ese proyecto no usa constancia
const marcadoNA = g => (g.request_doc_na && !g.voucher_grupo) || g.receipt_na || g.voucher_na

export default function Expenses() {
  // puedeCorregir = superusuario u operador (corregir, reemplazar, plantilla);
  // esJefe suma al administrador; esSuper queda para lo que es solo del dueño
  const { profile, role, esSuper, puedeCorregir, esJefe } = useAuth()
  // CONSORCIO GENERAL (30 nov 2026): /gastos?consorcio=1 muestra los gastos del consorcio de todos
  // los proyectos en vez de los del proyecto elegido. Es la MISMA pantalla sobre otra fila de
  // projects (lib/consorcio); mientras no se sabe si este usuario lo ve, no se carga nada.
  const { pidOp: pidProy, current, consorcio } = useProject()
  const [params, setParams] = useSearchParams()
  const pideConsorcio = params.get('consorcio') === '1'
  const enConsorcio = pideConsorcio && !!consorcio
  const pidOp = enConsorcio ? consorcio.id : (pideConsorcio && consorcio === undefined) ? null : pidProy
  const verConsorcio = on => { setShow(false); setEditId(null); setF({}); setMsg(null); setParams(p => { on ? p.set('consorcio', '1') : p.delete('consorcio'); p.delete('gasto'); return p }) }
  // elegir otro proyecto (menú de la izquierda) saca del consorcio
  const proyAntes = useRef(null)
  useEffect(() => {
    if (proyAntes.current && pidProy && proyAntes.current !== pidProy && pideConsorcio) setParams(p => { p.delete('consorcio'); return p }, { replace: true })
    if (pidProy) proyAntes.current = pidProy
  }, [pidProy])   // eslint-disable-line
  // cuántos del consorcio esperan algo: se ve en el botón aunque se esté en un proyecto
  const [pendConsorcio, setPendConsorcio] = useState(0)
  useEffect(() => {
    if (!consorcio) return
    supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('project_id', consorcio.id).eq('status', 'solicitado').is('rejected_at', null)
      .then(({ count, error }) => { if (!error) setPendConsorcio(count || 0) }, () => {})
  }, [consorcio, enConsorcio])
  const readOnly = ['manager', 'socio'].includes(role)
  const esSocio = role === 'socio'
  // la APROBACIÓN FIRMADA es SOLO de la socia del proyecto (sql/136, 10 oct): ni el
  // superusuario ni la oficina, o la segunda firma no controlaría nada
  const puedeAprobar = role === 'socio'
  // registrar el pago con su voucher: la socia, o el superusuario si hace falta (sql/101),
  // o el operador con el permiso especial "pagar gastos" (sql/279)
  const puedePagar = ['socio', 'superuser'].includes(role) || (role === 'operador' && (profile?.permisos || []).includes('pagar_gastos'))
  const [aprobar, setAprobar] = useState(null)          // { g, modo } solicitud abierta para firmar
  const [pagar, setPagar] = useState(null)              // solicitud aprobada a la que la socia le sube el comprobante
  const esCelular = useEsCelular()                      // en el celular la tabla ancha se vuelve tarjetas
  const [miFirma, setMiFirma] = useState(null)          // firma recien registrada (el perfil del contexto no se recarga solo)
  const [cambiarFirma, setCambiarFirma] = useState(false)
  const [firmaBusy, setFirmaBusy] = useState(false)
  const [verif, setVerif] = useState(null)              // huellas de las dos firmas (verificar_gasto)
  const [firmantes, setFirmantes] = useState([])        // a quien se le puede pedir la firma en este proyecto
  const [personas, setPersonas] = useState([])          // personas del proyecto con su DNI (sql/87)
  const [proyecto, setProyecto] = useState(null)
  const [list, setList] = useState([])
  const [msg, setMsg] = useMsg(null)
  const [verDoc, setVerDoc] = useState(null)   // { url, titulo } del documento abierto
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const [fb, setFb] = useState(FILTRO_VACIO)           // la búsqueda: palabras, motivo y fechas (components/BuscadorGastos)
  const [ftipo, setFtipo] = useState('todos')
  const [fest, setFest] = useState('todos')
  const [f, setF] = useState({})
  const [paso, setPaso] = useState(1)                   // la solicitud se llena por pasos (1 a 4)
  const [faltaPaso, setFaltaPaso] = useState('')        // lo que falta para pasar al siguiente
  const [conDetalle, setConDetalle] = useState(false)   // la tabla de detalle, opcional
  const [filasEd, setFilasEd] = useState(null)          // { detail, filas }: las filas tal cual se editan, vacías incluidas
  const [editTexto, setEditTexto] = useState(false)     // el texto de ESTA constancia, abierto para editar (sql/143)
  const [editId, setEditId] = useState(null)
  const [prt, setPrt] = useState(null)
  const [prtLote, setPrtLote] = useState(null)          // { lista, verifs }: imprimir lo encontrado, una por hoja
  const [ficha, setFicha] = useState(null)              // la ficha de un gasto (components/FichaGasto)
  const [tplOpen, setTplOpen] = useState(false)
  const [tplText, setTplText] = useState('')
  // REPOSICIONES (sql/125): devolverle el dinero a quien adelantó un gasto
  const [reposiciones, setReposiciones] = useState({})  // id -> reposición
  const [hay125, setHay125] = useState(false)           // la tabla existe: si no, nada de esto se muestra
  const [reponer, setReponer] = useState(null)          // { persona, ids } ventana abierta
  // FIRMA EN PAPEL (sql/183, 5 nov): subir la hoja firmada a mano / cambiar cómo se firma
  const [hoja, setHoja] = useState(null)                // gasto al que se le sube la hoja firmada
  const [formaFirma, setFormaFirma] = useState(null)    // gasto al que se le cambia digital <-> papel
  // REGISTRO DIRECTO (sql/200, 11 nov): proyectos donde el gasto no se solicita, se registra
  // pagado con su voucher; un voucher puede cubrir varios gastos (voucher_grupo)
  const [directoOpen, setDirectoOpen] = useState(false)
  const [corrDirecto, setCorrDirecto] = useState(null)  // gasto directo al que se le corrigen los textos
  const [fGrupo, setFGrupo] = useState(null)            // ver solo los gastos de UN voucher
  // FACTURA DEL GASTO (sql/233, 18 nov): Victor o Alex le facturan el gasto al dueño del proyecto
  const [emisores, setEmisores] = useState(null)        // null = sql/233 sin correr
  const [facturas, setFacturas] = useState({})          // comprobante_id -> la factura
  const [emitirFact, setEmitirFact] = useState(null)    // el gasto al que se le está pidiendo
  const [verFact, setVerFact] = useState(null)          // la factura abierta
  // ANEXOS (sql/234, 21 nov): opcionales en todo gasto; se ven y se suben con 📎
  const [anexosId, setAnexosId] = useState(null)        // gasto con la ventana de anexos abierta
  const [anexosNuevos, setAnexosNuevos] = useState([])  // [{ file, nota }] elegidos en el formulario: se suben al guardar

  // EL PROYECTO QUE NO SE JALABA (21 nov, SOL-00424): al cambiar de proyecto, la carga del
  // proyecto anterior podía llegar DESPUÉS que la del nuevo y pisarla. La constancia salía
  // con el nombre y la plantilla del otro proyecto (o en blanco) y Cami tuvo que escribir
  // "LAS PRADERAS DE CASHIBO" a mano. Ahora cada carga lleva su número y solo vale la última.
  const cargaRef = useRef(0)
  async function load() {
    if (!pidOp) return
    const yo = ++cargaRef.current
    const [g, p, r] = await Promise.all([
      // todas, de a 1000 (fase 3): el servidor corta en 1000 sin avisar y el proyecto que
      // pasara de mil gastos "perdería" los más viejos de la lista. El id desempata el orden.
      todasLasFilas(() => supabase.from('expenses').select('*').eq('project_id', pidOp)
        .order('issue_date', { ascending: false }).order('created_at', { ascending: false }).order('id')),
      supabase.from('projects').select('*').eq('id', pidOp).single(),
      supabase.from('expense_reposiciones').select('*').eq('project_id', pidOp).order('fecha', { ascending: false }),
    ])
    if (yo !== cargaRef.current) return   // llegó tarde: ya se pidió otra (otro proyecto)
    setList(g.data || []); setProyecto(p.data || null)
    setHay125(!r.error); setReposiciones(Object.fromEntries((r.data || []).map(x => [x.id, x])))
    setTplText((p.data?.expense_template) || DEFAULT_GASTO_TEMPLATE)
  }
  // al cambiar de proyecto, nada del anterior queda a la vista mientras carga el nuevo
  useEffect(() => { setProyecto(null); setList([]); load(); setFGrupo(null) }, [pidOp])
  // el proyecto cargado ES el elegido (si no, todavía está cargando)
  const proyectoListo = !!proyecto && proyecto.id === pidOp
  const cargandoGastos = !!pidOp && !proyectoListo      // la silueta de la tabla (fase 3)
  useEffect(() => { emisoresGasto().then(setEmisores) }, [])
  // las facturas de los gastos que tienen una; mientras alguna esté saliendo, se
  // vuelve a mirar cada 4 segundos (y al llegar el PDF, se recargan los gastos)
  const idsFactura = useMemo(() => [...new Set(list.map(g => g.comprobante_id).filter(Boolean))].sort().join(','), [list])
  async function cargarFacturas() {
    if (!idsFactura) { setFacturas({}); return {} }
    const { data, error } = await supabase.from('comprobantes').select(COLS_FACTURA_GASTO).in('id', idsFactura.split(','))
    if (error) return {}
    const m = Object.fromEntries((data || []).map(c => [c.id, c]))
    setFacturas(m)
    return m
  }
  useEffect(() => { cargarFacturas() }, [idsFactura])   // eslint-disable-line
  const facturaEnCamino = Object.values(facturas).some(c => enCamino(c) || (c.estado === 'aceptado' && c.ambiente === 'produccion' && !c.pdf_url))
  useEffect(() => {
    if (!facturaEnCamino) return
    const t = setInterval(async () => {
      if (document.hidden) return
      const m = await cargarFacturas()
      // ya tiene su PDF: la base lo pegó al gasto, hay que traerlo
      if (Object.values(m).some(c => c.pdf_url && c.ambiente === 'produccion' && c.estado === 'aceptado')) load()
    }, 4000)
    return () => clearInterval(t)
  }, [facturaEnCamino, idsFactura])   // eslint-disable-line
  const facturaViva = g => { const c = g.comprobante_id && facturas[g.comprobante_id]; return estaVivo(c) ? c : null }
  // el consorcio no tiene dueño con RUC a quien facturarle
  const puedeFacturar = esJefe && !enConsorcio && !!emisores?.some(e => e.activo)
  // a quien se le puede pedir la firma de solicitante en este proyecto (sql/74).
  // Va por RPC y no por consulta a profiles: la secretaria no puede leer la
  // tabla de usuarios entera, y para elegir solo necesita los nombres.
  useEffect(() => {
    if (!pidOp || readOnly) return
    supabase.rpc('firmantes_gasto', { pid: pidOp }).then(({ data }) => setFirmantes(data || []), () => setFirmantes([]))
    // todas las personas del proyecto CON su DNI (sql/87): sirven para llenar
    // solos al que recibe y al que entrega el dinero, socios incluidos
    supabase.rpc('personas_gasto', { pid: pidOp }).then(({ data }) => setPersonas(data || []), () => setPersonas([]))
  }, [pidOp, readOnly])
  useEffect(() => {
    setVerif(null)
    if (!prt?.approved_at && !prt?.requester_signed_at) return
    supabase.rpc('verificar_gasto', { eid: prt.id }).then(({ data }) => setVerif(data || null), () => {})
  }, [prt])

  // primero el tipo y el estado; después la búsqueda (palabras, motivo, fechas: lib/buscarGastos).
  // Los motivos del panel se cuentan sobre lo que dejan el tipo y el estado.
  const porEstado = useMemo(() => {
    return list.filter(g => {
      if (fGrupo && g.voucher_grupo !== fGrupo) return false
      if (ftipo !== 'todos' && g.type !== ftipo) return false
      if (fest === 'solicitado' && g.status !== 'solicitado') return false
      if (fest === 'confirmado' && g.status !== 'confirmado') return false
      if (fest === 'por_aprobar' && estadoGasto(g) !== 'solicitado') return false
      if (fest === 'por_firmar' && estadoGasto(g) !== 'por_firmar') return false
      if (fest === 'aprobado' && estadoGasto(g) !== 'aprobado') return false
      if (fest === 'rechazado' && estadoGasto(g) !== 'rechazado') return false
      if (fest === 'en_papel' && estadoGasto(g) !== 'en_papel') return false
      // un gasto marcado NO APLICA no es un faltante: no tiene que aparecer aqui
      if (fest === 'falta_rh' && (g.status !== 'confirmado' || g.receipt_url || g.receipt_na || facturaViva(g))) return false
      if (fest === 'no_aplica' && !marcadoNA(g)) return false
      if (fest === 'falta_reponer' && !faltaReponer(g)) return false
      return true
    })
  }, [list, ftipo, fest, fGrupo, facturas])   // eslint-disable-line
  const filtrada = useMemo(() => filtrarGastos(porEstado, fb), [porEstado, fb])
  const pag = usePaginacion(filtrada, 100)
  const [dibujar, setDibujar] = useState(false)     // el recuadro de la firma, plegado: tapaba media pantalla
  const [verTodoToca, setVerTodoToca] = useState(false)
  const refForm = useMostrarAlAbrir(show && (editId || 'nuevo'))
  const total = filtrada.reduce((s, g) => s + Number(g.amount), 0)
  const pendConfirmar = list.filter(g => g.status === 'solicitado').length
  const porAprobar = list.filter(g => estadoGasto(g) === 'solicitado').length
  const porFirmar = list.filter(g => estadoGasto(g) === 'por_firmar').length
  // las que me tocan a MI: mientras existan, la pantalla me ofrece registrar mi firma
  // Dos firmas, dos personas (sql/100): la de la solicitud es SOLO de quien pide el
  // gasto (el superusuario ya no la firma "de respaldo") y quien lo pidió no lo aprueba.
  const miPuedeFirmar = g => estadoGasto(g) === 'por_firmar' && g.requester_id === profile?.id
  // en los proyectos con firma de socio, una solicitud sin "quien la pide" no se
  // aprueba: primero se corrige (sql/136)
  const sinSolicitante = g => !!proyecto?.expense_approval && !g.requester_id && estadoGasto(g) === 'solicitado'
  const miPuedeAprobar = g => puedeAprobar && estadoGasto(g) === 'solicitado' && !sinSolicitante(g) && g.requester_id !== profile?.id
  // Tercer paso en los proyectos con aprobación (sql/101): aprobada la solicitud, la
  // socia paga y sube el comprobante. Hasta entonces el gasto está "pago pendiente".
  const pagoPendiente = g => !!proyecto?.expense_approval && estadoGasto(g) === 'aprobado'
  const miPuedePagar = g => puedePagar && pagoPendiente(g) && g.requester_id !== profile?.id
  const miasPorFirmar = list.filter(miPuedeFirmar).length
  const nombreFirmante = g => firmantes.find(p => p.id === g.requester_id)?.full_name || g.requester_name || 'quien la pidió'
  // el primer nombre; sin nombre (el socio no carga la lista de firmantes) no se corta la frase
  const primerFirmante = g => { const n = nombreFirmante(g); return n === 'quien la pidió' ? n : n.split(' ')[0] }
  // lo que me toca AHORA: mi firma como quien pide, la aprobación del socio o
  // (la socia) subir el comprobante. Va arriba, con su botón, para no buscar la fila.
  const pendientesMias = list.flatMap(g => {
    const e = estadoGasto(g)
    if (e === 'por_firmar' && miPuedeFirmar(g)) return [{ g, modo: 'solicitar' }]
    if (miPuedeAprobar(g)) return [{ g, modo: 'aprobar' }]
    if (esSocio && miPuedePagar(g)) return [{ g, modo: 'pagar' }]
    return []
  })
  const tengoFirma = miFirma || profile?.signature_url
  const hay74 = firmantes.length > 0      // la RPC de sql/74 respondio: la segunda firma existe
  // el socio registra su firma apenas entra, aunque no haya nada pendiente:
  // cuando llegue la primera solicitud no tiene que aprender dos cosas a la vez
  const meToca = esSocio || miasPorFirmar > 0
  // una factura de Victor/Alex que está saliendo ya cuenta como "tiene comprobante"
  const faltaRH = list.filter(g => g.status === 'confirmado' && !g.receipt_url && !g.receipt_na && !facturaViva(g)).length
  // lo que alguien adelantó con su dinero y todavía no se le devolvió, por persona
  const porReponer = list.filter(faltaReponer)
  const deudaPorPersona = Object.values(porReponer.reduce((m, g) => {
    const k = g.adelanto_por
    m[k] = m[k] || { persona: k, ids: [], total: 0 }
    m[k].ids.push(g.id); m[k].total += Number(g.amount || 0)
    return m
  }, {})).sort((a, b) => b.total - a.total)
  const totalPorReponer = porReponer.reduce((x, g) => x + Number(g.amount || 0), 0)
  // suben la reposición la oficina y la socia del proyecto (cualquiera de las dos)
  const puedeReponer = hay125 && (['admin', 'secretary', 'superuser', 'operador'].includes(role) || esSocio)
  const noAplican = list.filter(marcadoNA).length
  // FIRMA EN PAPEL (sql/183): la base ya tiene las columnas (sin gastos todavía no se sabe:
  // se ofrece igual y, si falta el SQL, el registro avisa y queda digital)
  const hay183 = list.length ? 'requester_papel' in list[0] : true
  const esOficina = ['admin', 'secretary', 'superuser', 'operador'].includes(role)
  // la hoja la suben la oficina y la socia (la secretaria de facturación, desde su pantalla);
  // cómo se firma lo cambian la oficina y la socia
  const puedeSubirHoja = hay183 && (esOficina || esSocio)
  const puedeCambiarFirma = hay183 && (esOficina || esSocio)
  // 'en_papel' ya es "lista para subir": la aprobación en papel con la izquierda digital
  // pendiente queda 'por_firmar' hasta que esa persona firme
  const hojasPorSubir = list.filter(g => estadoGasto(g) === 'en_papel')

  function abrirEditar(g) {
    setF({
      type: g.type, issue_date: g.issue_date, amount: g.amount,
      recipient: g.recipient, recipient_dni: g.recipient_dni, sender: g.sender, sender_dni: g.sender_dni || '',
      requester_id: g.requester_id || '',
      discount_from: g.discount_from, payment_method: g.payment_method,
      document_type: g.document_type, description: g.description, detail: g.detail,
      adelanto_por: g.adelanto_por || '',
      plantilla_propia: g.plantilla_propia || '',
      requester_papel: !!g.requester_papel, approval_papel: !!g.approval_papel,
      // consorcio: "a cuenta de quién" sale del paréntesis del concepto
      favor: String(g.description || '').startsWith('ADELANTO A CUENTA DE PARTICIP') ? (String(g.description).match(/\(([^)]+)\)\s*$/) || [])[1] || '' : '',
    })
    setEditTexto(false); setAnexosNuevos([])
    setEditId(g.id); setShow(true); setMsg(null)
    setPaso(1); setFaltaPaso(''); setConDetalle(!!g.detail); setFilasEd(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // ANEXOS (sql/234): los elegidos en el formulario se suben cuando el gasto ya existe
  // (necesitan su id). Si uno falla, el gasto igual queda: se sube después con 📎.
  async function subirAnexosNuevos(gid) {
    if (!gid || !anexosNuevos.length) return { ok: true, t: '' }
    let n = 0
    for (const a of anexosNuevos) {
      try { await subirAnexo(gid, a.file, a.nota); n++ }
      catch (err) {
        return { ok: false, t: (n ? ' ' + n + ' ANEXO(S) SUBIDO(S).' : '') + ' OJO: ' + (anexosNuevos.length - n) + ' anexo(s) NO se subieron (' + err.message + '): súbelos con 📎 en la lista.' }
      }
    }
    return { ok: true, t: ' ' + n + (n === 1 ? ' ANEXO SUBIDO.' : ' ANEXOS SUBIDOS.') }
  }

  async function guardar(e) {
    e.preventDefault()
    // el consorcio es una sola pantalla; lo demás va por pasos: Enter o "Siguiente" en los pasos 1 a 3 solo avanza
    if (enConsorcio) { const t = faltaConsorcio(); if (t) { setFaltaPaso(t); return } }
    else {
      if (paso < 4) { irAPaso(paso + 1); return }
      for (const n of [1, 2, 3]) { const t = faltaEn(n); if (t) { setPaso(n); setFaltaPaso(t); return } }
    }
    // sin el proyecto cargado, la constancia saldría con otro nombre o en blanco
    if (!proyectoListo) { setFaltaPaso('Espera un segundo: todavía se está cargando el proyecto.'); return }
    setBusy(true); setMsg(null)
    try {
      const up = x => (x || '').toUpperCase().trim() || null
      // el solicitante elegido manda sobre el texto: su nombre es el que sale en
      // la constancia y el que tiene que coincidir con la firma. Si no se eligio
      // a nadie (gasto viejo, o proyecto sin el circuito) se respeta el texto.
      const firm = firmantes.find(p => p.id === f.requester_id)
      // FIRMA EN PAPEL (sql/183): la de la izquierda, si hay quién la pida (o el proyecto
      // exige firmas); la de la derecha, solo con firma de socia. Con la aprobación en
      // papel entrega el dinero quien firma la hoja (ej. José), no la socia.
      const papelIzq = !!f.requester_papel && (!!f.requester_id || !!proyecto?.expense_approval)
      const papelDer = !!proyecto?.expense_approval && !!f.approval_papel
      const sociaEntrega = sociaFija && !papelDer ? sociaFija : null
      const campos = {
        type: f.type || 'OTROS', issue_date: f.issue_date || hoy(),
        recipient: up(f.recipient), recipient_dni: (f.recipient_dni || '').trim() || null,
        // quien ENTREGA el dinero (el remitente de la constancia) es un dato
        // propio: antes se copiaba el nombre de quien firma la solicitud, que
        // casi siempre es OTRA persona — justamente la que recibe (sql/87)
        // con firma de socio y una sola socia, ella entrega: su nombre y su DNI (sql/136)
        sender: sociaEntrega ? up(sociaEntrega.full_name) : up(f.sender),
        sender_dni: ((sociaEntrega ? sociaEntrega.dni : f.sender_dni) || '').trim() || null,
        amount: Number(f.amount),
        // la columna solo se manda si sql/74 esta corrido (si no, firmantes_gasto
        // no responde y la lista queda vacia). Sin esto, un panel desplegado
        // antes que la migracion dejaria a la secretaria sin poder registrar
        // gastos: el insert entero se cae por una columna que todavia no existe.
        ...(hay74 ? { requester_id: f.requester_id || null } : {}),
        document_type: up(f.document_type), payment_method: up(f.payment_method) || 'EFECTIVO',
        description: up(f.description), discount_from: f.discount_from || 'URBIS GROUP',
        detail: (f.detail || '').trim() || null,
      }
      // consorcio: siempre el mismo formato (la tabla del detalle se arma con fecha, concepto y monto)
      if (enConsorcio) Object.assign(campos, {
        type: 'ADELANTO DE DINERO', discount_from: 'URBIS GROUP', document_type: null,
        detail: detalleConsorcio({ issue_date: campos.issue_date, description: campos.description, amount: campos.amount }),
      })
      // quién adelantó el dinero (sql/125). Ya repuesto, no se cambia desde aquí.
      if (hay125 && !(editId && list.find(x => x.id === editId)?.reposicion_id)) campos.adelanto_por = up(f.adelanto_por)
      // el texto propio de ESTA constancia (sql/143): vacío = la plantilla del proyecto.
      // Se manda si se escribió algo o si la base ya tiene la columna.
      const filaAntes = editId ? list.find(x => x.id === editId) : null
      if ((f.plantilla_propia || '').trim() || (filaAntes && 'plantilla_propia' in filaAntes)) campos.plantilla_propia = (f.plantilla_propia || '').trim() || null
      // cómo se firma cada lado (sql/183): se manda si se eligió papel o si la base ya lo tiene
      if (papelIzq || papelDer || (list[0] && 'requester_papel' in list[0])) { campos.requester_papel = papelIzq; campos.approval_papel = papelDer }
      // si todavía no se corrió sql/87 (sender_dni), sql/143 (plantilla_propia) o sql/183
      // (firma en papel), esa columna no existe: se reintenta sin ella en vez de dejar a
      // nadie sin poder registrar el gasto
      let sinTexto = false, sinPapel = false
      const sinColPapel = o => { const c = { ...o }; if (c.requester_papel || c.approval_papel) sinPapel = true; delete c.requester_papel; delete c.approval_papel; return c }
      const sinDni = o => { const c = sinColPapel(o); delete c.sender_dni; if ('plantilla_propia' in c) { delete c.plantilla_propia; sinTexto = true } return c }
      const faltaPapel = e => /requester_papel|approval_papel/i.test(e?.message || '')
      const faltaCol = e => /sender_dni|plantilla_propia/i.test(e?.message || '')
      const avisoPapel = () => sinPapel ? ' OJO: la firma en papel NO se guardó (falta correr sql/183): quedó con firma digital.' : ''

      if (editId) {
        // corrige la MISMA solicitud: conserva el correlativo (request_number).
        // Las firmas eran sobre OTROS datos: se anulan las dos y la solicitud
        // vuelve a recorrer el camino (solicitante -> socio). Si estaba
        // rechazada, corregirla la reenvia.
        const antes = list.find(x => x.id === editId)
        const firmadas = [
          antes?.requester_signed_at && 'la FIRMA de ' + (antes.requester_name || 'quien la pidió'),
          antes?.approved_at && 'la APROBACIÓN de ' + (antes.approved_name || 'el socio'),
        ].filter(Boolean)
        if (firmadas.length && !await preguntar('Esta solicitud ya tiene ' + firmadas.join(' y ') + '.\n\nSi la corriges se ANULA' + (firmadas.length > 1 ? 'n' : '') + ' y hay que volver a firmarla desde el principio.\n\n¿Corregir igual?')) { setBusy(false); return }
        const reinicio = antes && 'approved_at' in antes ? {
          approved_by: null, approved_at: null, approved_name: null, approval_signature_url: null, approval_hash: null, approval_code: null,
          rejected_by: null, rejected_at: null, rejected_reason: null, approval_notified_at: null, decision_notified_at: null,
          ...(antes && 'requester_signed_at' in antes ? {
            requester_signed_at: null, requester_name: null, requester_signature_url: null,
            requester_hash: null, requester_code: null, requester_notified_at: null,
          } : {}),
        } : {}
        let { error } = await supabase.from('expenses').update({ ...campos, ...reinicio }).eq('id', editId)
        if (error && faltaPapel(error)) ({ error } = await supabase.from('expenses').update({ ...sinColPapel(campos), ...reinicio }).eq('id', editId))
        if (error && faltaCol(error)) ({ error } = await supabase.from('expenses').update({ ...sinDni(campos), ...reinicio }).eq('id', editId))
        if (error) throw new Error(error.message)
        const ax = await subirAnexosNuevos(editId)
        setMsg({ ok: !sinTexto && !sinPapel && ax.ok, t: 'SOLICITUD CORREGIDA \u2014 se mantiene el mismo correlativo. Ya puedes imprimirla.' + (sinTexto ? ' OJO: el texto propio de la constancia NO se guard\u00F3 (falta correr sql/143).' : '') + avisoPapel() + ax.t })
      } else {
        const base = { project_id: pidOp, company: 'URBIS GROUP', status: 'solicitado', registered_by: profile?.id }
        const insertar = c => supabase.from('expenses').insert({ ...base, ...c }).select('id, request_number').single()
        let { data: creado, error } = await insertar(campos)
        if (error && faltaPapel(error)) ({ data: creado, error } = await insertar(sinColPapel(campos)))
        if (error && faltaCol(error)) ({ data: creado, error } = await insertar(sinDni(campos)))
        if (error) throw new Error(error.message)
        const ax = await subirAnexosNuevos(creado?.id)
        // qu\u00E9 sigue, seg\u00FAn c\u00F3mo firma cada lado (sql/183)
        const p1 = s => String(s || '').trim().split(/\s+/)[0] || ''
        const izqPapel = papelIzq && !sinPapel, derPapel = papelDer && !sinPapel
        const sigue = izqPapel
          ? 'IMPR\u00CDMELA PARA FIRMAR A MANO' + (derPapel ? ' (' + p1(f.recipient) + ' Y ' + p1(f.sender) + ')' : ' (' + p1(f.recipient) + ')') + ' Y SUBE LA HOJA CON "\uD83D\uDCC4 SUBIR HOJA".'
          : (firm ? (firm.id === profile?.id ? 'F\u00CDRMALA T\u00DA CON "\u270D FIRMAR"' + (derPapel ? '.' : ' Y PASA AL SOCIO.') : 'SE LE AVISA A ' + (firm.full_name || '').split(' ')[0] + ' PARA QUE LA FIRME.')
                  : 'IMPRIME LA CONSTANCIA Y HAZLA FIRMAR.')
            + (derPapel ? ' DESPU\u00C9S ' + p1(f.sender) + ' FIRMA A MANO LA HOJA IMPRESA Y SE SUBE CON "\uD83D\uDCC4 SUBIR HOJA".' : '')
        setMsg({
          ok: !sinPapel && ax.ok,
          t: 'SOLICITUD ' + (creado?.request_number ? 'N\u00B0 SOL-' + String(creado.request_number).padStart(5, '0') + ' ' : '') + 'REGISTRADA. '
            + sigue
            + (sinTexto ? ' OJO: el texto propio de la constancia NO se guard\u00F3 (falta correr sql/143).' : '')
            + avisoPapel() + ax.t,
        })
      }
      setF({}); setEditId(null); setShow(false); setAnexosNuevos([]); load()
    } catch (err) { setMsg({ ok: false, t: 'ERROR: ' + err.message }) }
    setBusy(false)
  }

  async function guardarFirma(file) {
    setFirmaBusy(true)
    try {
      const url = await subirRuta('firmas/' + profile.id + '-' + Date.now() + '.png', file, { comprimir: false, abrirWord: false })
      const { error } = await supabase.rpc('guardar_mi_firma', { url })
      if (error) throw new Error(/guardar_mi_firma/.test(error.message) ? 'Falta correr sql/73 en la base.' : error.message)
      setMiFirma(url); setCambiarFirma(false)
      setMsg({ ok: true, t: 'FIRMA REGISTRADA. Ya puedes firmar solicitudes.' })
    } catch (e) { setMsg({ ok: false, t: 'ERROR: ' + e.message }) }
    setFirmaBusy(false)
  }

  async function toggleAprobacion(on) {
    const { error } = await supabase.from('projects').update({ expense_approval: on }).eq('id', pidOp)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    setProyecto(p => ({ ...p, expense_approval: on }))
    setMsg({ ok: true, t: on ? 'DESDE AHORA LOS GASTOS DE ESTE PROYECTO NECESITAN LA FIRMA DE UN SOCIO ANTES DE PAGARSE' : 'APROBACIÓN DE SOCIO DESACTIVADA EN ESTE PROYECTO' })
  }

  // REGISTRO DIRECTO (sql/200): regla del proyecto, la decide el superusuario
  async function toggleDirecto(on) {
    if (on && !await preguntar('Desde ahora los gastos de ' + (proyecto?.name || 'este proyecto') + ' NO se solicitan: se registran directo con el voucher, ya pagados, sin constancia ni firmas. Un voucher puede tener varios gastos.\n\nLas solicitudes que ya están en trámite siguen su camino.\n\n¿Activar?')) return
    const { error } = await supabase.from('projects').update({ gasto_directo: on }).eq('id', pidOp)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + (/gasto_directo/.test(error.message) ? 'falta correr sql/200 en la base.' : error.message) }); return }
    setProyecto(p => ({ ...p, gasto_directo: on }))
    setMsg({ ok: true, t: on ? 'DESDE AHORA LOS GASTOS DE ESTE PROYECTO SE REGISTRAN DIRECTO CON EL VOUCHER' : 'ESTE PROYECTO VUELVE A PEDIR LOS GASTOS CON SOLICITUD' })
  }
  const delVoucher = g => g.voucher_grupo ? list.filter(x => x.voucher_grupo === g.voucher_grupo) : [g]
  async function anularVoucher(g) {
    const hermanos = delVoucher(g)
    const tot = hermanos.reduce((s, x) => s + Number(x.amount || 0), 0)
    const motivo = await pedir('ANULAR el voucher de ' + soles(tot) + (hermanos.length > 1 ? ' con sus ' + hermanos.length + ' gastos' : ' y su gasto') + '.\n\n'
      + 'Se borran de la lista (todo queda en la bitácora) y el voucher se puede volver a registrar bien.\n\n¿Por qué se anula?', { tipo: 'largo', ayudaMouse: 'Motivo de la anulación del voucher, ej. monto equivocado o gasto repetido. Queda en la bitácora junto con los gastos que salen de la lista.' })
    if (motivo === null) return
    const { data, error } = await supabase.rpc('anular_voucher_gastos', { vid: g.voucher_grupo, motivo })
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    setFGrupo(null)
    setMsg({ ok: true, t: 'VOUCHER ANULADO: ' + (data?.gastos || hermanos.length) + ' GASTO(S) POR ' + soles(data?.monto ?? tot) + ' FUERA DE LA LISTA. QUEDA EN BITÁCORA.' })
    load()
  }

  async function confirmar(g) {
    if (g.rejected_at) { await avisar('Esta solicitud fue RECHAZADA por ' + (g.rejected_reason ? 'este motivo:\n\n' + g.rejected_reason : 'el socio') + '\n\nCorrígela con "editar" para reenviarla.', { tono: 'error' }); return }
    // si se eligio un solicitante, se espera su firma — exija o no el proyecto la
    // del socio. Elegirlo ES pedirle la firma; si no, el selector se deja vacio.
    if (g.requester_id && !g.requester_signed_at) {
      await avisar('Falta la firma de ' + (g.sender || 'quien pidió el gasto') + '.'
        + (proyecto?.expense_approval ? '\n\nEste proyecto exige las DOS firmas: primero la de quien pide el gasto, después la del socio.' : '\n\nEsta solicitud espera su firma en el panel.'))
      return
    }
    if (proyecto?.expense_approval && !g.approved_at) { await avisar('Falta la aprobación del socio.\n\nEste proyecto exige que un socio revise y firme la solicitud antes de entregar el dinero.'); return }
    if (!await preguntar(`Confirmar que el dinero de "${g.description || g.type}" (${soles(g.amount)}) ya se entrego?`)) return
    await supabase.from('expenses').update({
      status: 'confirmado', reception_date: hoy(),
      confirmed_at: new Date().toISOString(), confirmed_by: profile?.id,
    }).eq('id', g.id)
    setMsg({ ok: true, t: 'PAGO CONFIRMADO. Sube el RH o factura.' }); load()
  }

  async function subirDoc(g, file, campo, carpeta) {
    try {
      // todo documento se sube con su nota/comentario
      const nota = await pedir('Comentario / nota de este documento (opcional, Enter para saltar):', { ayudaMouse: 'Nota opcional del documento que vas a subir a este gasto, ej. N° de RH E001-9 o BCP · OP 123456. Queda guardada junto al archivo.' })
      if (nota === null) return   // cancelo: no se sube nada
      const url = await upload(`gastos/${carpeta}/${g.id}`, file)
      // si el documento aparecio, la marca de "no aplica" sobra: se limpia sola
      const { error } = await supabase.from('expenses').update({
        [campo]: url, [campo.replace('_url', '_note')]: nota.trim() || null,
        [naDe(campo)]: false, [naMotivo(campo)]: null,
      }).eq('id', g.id)
      // el update NO lanza: devuelve el error. Ignorarlo costo dias de "DOCUMENTO
      // SUBIDO" con el archivo en R2 pero la URL sin guardar (faltaba receipt_note,
      // sql/68) — y nadie vio nada raro hasta que un gasto salio sin su RH.
      if (error) throw new Error(error.message)
      setMsg({ ok: true, t: 'DOCUMENTO SUBIDO' }); load()
    } catch (err) { setMsg({ ok: false, t: 'ERROR: ' + err.message }) }
  }

  // editar/agregar la nota de un documento de gasto ya subido
  async function notaDoc(g, campo) {
    const kn = campo.replace('_url', '_note')
    const nota = await pedir('Comentario / nota de este documento:', { tipo: 'largo', valor: g[kn] || '', ayudaMouse: 'Nota del documento ya subido a este gasto (ej. N° de RH o de operación). Si la dejas vacía, la nota se borra.' })
    if (nota === null) return
    const { error } = await supabase.from('expenses').update({ [kn]: nota.trim() || null }).eq('id', g.id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    setMsg({ ok: true, t: 'NOTA GUARDADA' }); load()
  }

  // ---- DOCUMENTO QUE NO APLICA (sql/66) ----
  // Marcar un faltante como "nunca va a llegar" no es esconder un problema: es lo
  // contrario. El aviso ⚠ deja de significar algo cuando arrastra veinte gastos de
  // otra gestion que jamas se van a completar, y entonces tampoco se ve el gasto de
  // esta semana al que si le falta el documento. Por eso el motivo es obligatorio y
  // queda en bitacora con quien lo marco.
  const puedeNA = esJefe   // administrador, superusuario y operador

  const anotarNA = (g, campo, motivo, marcado) => supabase.from('activity_log').insert({
    action: 'UPDATE', entity_type: 'expenses', entity_id: g.id, user_email: profile?.email || null,
    details: {
      cambio: marcado ? 'documento_no_aplica' : 'documento_vuelve_a_pedirse',
      documento: LBL_DOC[campo], motivo,
      solicitud: g.request_number ? 'SOL-' + String(g.request_number).padStart(5, '0') : null,
      monto: Number(g.amount), receptor: g.recipient, fecha_gasto: g.issue_date, project_id: pidOp,
    },
  })

  async function marcarNoAplica(g, campo) {
    const doc = LBL_DOC[campo]
    const lista = MOTIVOS_NA.map((m, i) => `${i + 1}. ${m}`).join('\n')
    const r = await pedir(`¿Por que este gasto no va a tener ${doc}?\n\n${lista}\n\nEscribe el NUMERO del motivo, o el motivo con tus palabras:`, { ayudaMouse: 'Escribe el número de uno de los motivos de la lista (ej. 2) o explica el motivo con tus palabras. Es obligatorio y queda en la bitácora.' })
    if (r === null) return
    const t = (r || '').trim()
    if (!t) { setMsg({ ok: false, t: 'HACE FALTA EL MOTIVO: sin el, dentro de un año nadie va a saber por que falta.' }); return }
    const n = Number(t)
    const motivo = (Number.isInteger(n) && n >= 1 && n <= MOTIVOS_NA.length) ? MOTIVOS_NA[n - 1] : t.toUpperCase()
    const { error } = await supabase.from('expenses')
      .update({ [naDe(campo)]: true, [naMotivo(campo)]: motivo }).eq('id', g.id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    await anotarNA(g, campo, motivo, true)
    setMsg({ ok: true, t: 'MARCADO: ya no cuenta como faltante (' + motivo.split(' - ')[0] + ').' })
    load()
  }

  async function quitarNoAplica(g, campo) {
    if (!await preguntar(`¿Volver a pedir ${LBL_DOC[campo]} para este gasto?\n\nVuelve a aparecer en la lista de faltantes.`)) return
    const { error } = await supabase.from('expenses')
      .update({ [naDe(campo)]: false, [naMotivo(campo)]: null }).eq('id', g.id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    await anotarNA(g, campo, null, false)
    setMsg({ ok: true, t: 'MARCA QUITADA: el documento vuelve a pedirse.' })
    load()
  }

  async function guardarPlantilla() {
    const { error } = await supabase.from('projects').update({ expense_template: tplText }).eq('id', pidOp)
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'PLANTILLA DE CONSTANCIA GUARDADA' })
    load()
  }

  // ---- RH MULTIPLES (sql/70) ----
  // Un pago real junta a veces 3, 5 y hasta 6 recibos por honorarios. El
  // principal sigue en receipt_url (los contadores de "falta RH" no cambian);
  // los demas viven en receipt_docs = [{url, note}].
  const rhExtras = g => (Array.isArray(g.receipt_docs) ? g.receipt_docs : [])

  async function agregarRhExtra(g, file) {
    try {
      const nota = await pedir('Nota de este RH adicional (de quién es, opcional):', { ayudaMouse: 'Nota opcional para identificar este recibo por honorarios extra, ej. el nombre de quien lo emitió. Puedes dejarla vacía.' })
      if (nota === null) return
      const url = await upload(`gastos/rh/${g.id}`, file)
      const { error } = await supabase.from('expenses')
        .update({ receipt_docs: [...rhExtras(g), { url, note: nota.trim() || null }] }).eq('id', g.id)
      if (error) throw new Error(/receipt_docs/.test(error.message) ? 'Falta correr sql/70 en la base (columna receipt_docs).' : error.message)
      setMsg({ ok: true, t: 'RH ADICIONAL SUBIDO (' + (rhExtras(g).length + 2) + ' en total en este gasto)' })
      load()
    } catch (err) { setMsg({ ok: false, t: 'ERROR: ' + err.message }) }
  }

  async function quitarRhExtra(g, i) {
    const d = rhExtras(g)[i]
    if (!d || !await preguntar('¿Quitar este RH adicional' + (d.note ? ' (' + d.note + ')' : '') + '?\n\nEl archivo queda en el almacenamiento; solo se desliga del gasto.', { peligro: true, aceptar: 'Sí, quitar' })) return
    const { error } = await supabase.from('expenses')
      .update({ receipt_docs: rhExtras(g).filter((_, j) => j !== i) }).eq('id', g.id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    await supabase.from('activity_log').insert({
      action: 'UPDATE', entity_type: 'expenses', entity_id: g.id, user_email: profile?.email || null,
      details: { cambio: 'rh_extra_quitado', url_anterior: d.url, nota: d.note || null, receptor: g.recipient, project_id: pidOp },
    })
    setMsg({ ok: true, t: 'RH ADICIONAL QUITADO. QUEDA EN BITÁCORA.' })
    load()
  }

  // quitar un documento ya subido (superusuario): la casilla vuelve a "subir".
  // El archivo en si no se borra del almacenamiento — solo se desliga del gasto —
  // asi que un error aqui no destruye evidencia.
  async function quitarDocGasto(g, campo) {
    // una hoja con firmas a mano (sql/183): quitarla las anula (lo hace la base)
    const conFirmas = campo === 'request_doc_url' && (g.requester_papel_por || g.approval_papel_por)
    if (!await preguntar('¿Quitar ' + LBL_DOC[campo] + ' de este gasto?\n\nLa casilla volvera a pedir el documento y podras subir otro. El archivo anterior queda en el almacenamiento.'
      + (conFirmas ? '\n\n⚠ Esta hoja tiene las FIRMAS EN PAPEL del gasto: al quitarla se anulan y hay que volver a subir la hoja firmada.' : ''), { peligro: true, aceptar: 'Sí, quitar' })) return
    const { error } = await supabase.from('expenses')
      .update({ [campo]: null, [campo.replace('_url', '_note')]: null }).eq('id', g.id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    await supabase.from('activity_log').insert({
      action: 'UPDATE', entity_type: 'expenses', entity_id: g.id, user_email: profile?.email || null,
      details: {
        cambio: 'documento_quitado', documento: LBL_DOC[campo], url_anterior: g[campo],
        solicitud: g.request_number ? 'SOL-' + String(g.request_number).padStart(5, '0') : null,
        monto: Number(g.amount), receptor: g.recipient, project_id: pidOp,
      },
    })
    setMsg({ ok: true, t: 'DOCUMENTO QUITADO — YA PUEDES SUBIR OTRO. QUEDA EN BITÁCORA.' })
    load()
  }

  const UpBtn = ({ g, campo, carpeta, label, alerta }) => {
    const nota = g[campo.replace('_url', '_note')]
    // qué documento se sube en este botón (texto de la burbuja de ayuda)
    const queDoc = { request_doc_url: 'la constancia firmada a mano (foto o PDF de la hoja)', voucher_url: 'el voucher o comprobante del pago', receipt_url: 'el RH o la factura de quien recibió el dinero' }[campo] || 'el documento'
    // FACTURA DEL GASTO (sql/233): con una factura de Victor/Alex viva, el documento es
    // ella (no se sube ni se reemplaza a mano: primero se anula)
    const fc = campo === 'receipt_url' && g.comprobante_id ? facturas[g.comprobante_id] : null
    if (fc && estaVivo(fc)) return (
      <>
        <ComprobanteChip c={fc} onClick={() => setVerFact(fc)} />
        {g[campo] && <div><button className="link-btn" onClick={() => setVerDoc({ url: g[campo], titulo: 'Factura ' + nombreComprobante(fc) })}>VER</button>
          {' '}<a href={g[campo]} target="_blank" rel="noreferrer" title="abrir en otra pestaña" className="muted small">↗</a></div>}
      </>
    )
    const emitirFactura = campo === 'receipt_url' && puedeFacturar && gastoFacturable(g, facturas) && (
      <div><button type="button" className="link-btn small" title="Victor o Alex le facturan este gasto al dueño del proyecto (sale sola a SUNAT)"
        onClick={() => setEmitirFact(g)}>🧾 emitir factura</button>
        {fc && <span className="muted small" title={fc.mensaje || ''}> ({nombreComprobante(fc)} {fc.estado === 'anulado' ? 'anulada' : 'rechazada'})</span>}</div>
    )
    // el voucher de un registro directo es de todos los gastos del voucher (sql/200):
    // no se cambia ni se quita en uno solo (se anula el voucher entero)
    const fijo = campo === 'voucher_url' && !!g.voucher_grupo
    if (g[campo]) return (
      <>
        {/* "ver" abre el documento dentro del panel: un Word tambien, que antes
            solo se podia bajar y abrir en Word aparte */}
        <button className="link-btn" onClick={() => setVerDoc({ url: g[campo], titulo: label })}>VER</button>
        {' '}<a href={g[campo]} target="_blank" rel="noreferrer" title="abrir en otra pestaña" className="muted small">↗</a>
        {!readOnly && <> <button className="link-btn" title={nota || 'sin nota'} onClick={() => notaDoc(g, campo)}>&#128221;</button></>}
        {puedeCorregir && !fijo && <>
          {' '}<label className="link-btn u-cp" data-ayuda={'Reemplaza ' + queDoc + ' por otro archivo (foto, PDF o Word). Te pide una nota opcional y el nuevo queda en lugar del anterior.'}>&#128260;
            <input type="file" accept="image/*,.pdf,.docx" hidden
              onChange={e => e.target.files[0] && subirDoc(g, e.target.files[0], campo, carpeta)} />
          </label>
          {' '}<button className="link-btn" title="Quitar el documento (queda en bitácora)" onClick={() => quitarDocGasto(g, campo)}>&#128465;</button>
        </>}
        {nota && <div className="muted small u-tt-n">{nota}</div>}
        {campo === 'receipt_url' && <>
          {rhExtras(g).map((d, i) => (
            <div key={i} className="small u-tt-n">
              <button className="link-btn" onClick={() => setVerDoc({ url: d.url, titulo: 'RH ' + (i + 2) + ' de este gasto' })}>VER RH {i + 2}</button>
              {' '}<a href={d.url} target="_blank" rel="noreferrer" title="abrir en otra pestaña" className="muted small">↗</a>
              {d.note && <span className="muted"> · {d.note}</span>}
              {puedeCorregir && <> <button className="link-btn" title="Quitar este RH adicional" onClick={() => quitarRhExtra(g, i)}>&#128465;</button></>}
            </div>
          ))}
          {!readOnly && rhExtras(g).length < 7 && (
            <label className="link-btn small u-cp"
              data-ayuda="Un pago puede juntar varios RH: sube aquí cada RH adicional (foto, PDF o Word), cada uno con su nota. Hasta 8 RH por gasto contando el primero.">
              &#10133; otro RH
              <input type="file" accept="image/*,.pdf,.docx" hidden
                onChange={e => e.target.files[0] && agregarRhExtra(g, e.target.files[0])} />
            </label>
          )}
        </>}
      </>
    )
    // marcado como que nunca va a llegar: se ve el motivo, y se puede revertir
    if (g[naDe(campo)]) return (
      <>
        <span className="muted" title={g[naMotivo(campo)] || ''}>NO APLICA</span>
        {g[naMotivo(campo)] && <div className="muted small u-tt-n">{g[naMotivo(campo)]}</div>}
        {puedeNA && <button className="link-btn muted small" onClick={() => quitarNoAplica(g, campo)}>volver a pedirlo</button>}
      </>
    )
    if (readOnly) return <span className="muted">-</span>
    return (
      <>
        <label className={`upload-btn ${alerta ? 'bad' : ''}`} data-ayuda={'Sube ' + queDoc + ': foto, PDF o Word. Te pide una nota opcional; al subirlo se quita la marca de "no aplica" si la tenía.'}>{alerta ? '⚠ ' : ''}{label}
          <input type="file" accept="image/*,.pdf,.docx" hidden
            onChange={e => e.target.files[0] && subirDoc(g, e.target.files[0], campo, carpeta)} />
        </label>
        {emitirFactura}
        {puedeNA && <div><button className="link-btn muted small" title="Este gasto nunca va a tener este documento"
          onClick={() => marcarNoAplica(g, campo)}>no aplica</button></div>}
      </>
    )
  }

  // ---- ATAJOS: los gastos que se piden siempre, ya prellenados ----
  // El texto sale igual que en las constancias de papel; despues se puede editar.
  // `ej`: un ejemplo real de cómo se escribe el motivo de ese gasto (paso 1)
  const ATAJOS = [
    { t: '🤝 Comisión', ej: 'PAGO DE COMISION POR LA VENTA DEL LOTE MZ B LT 7', f: { type: 'PAGO DE COMISION', description: 'PAGO DE COMISION POR LA VENTA DEL LOTE ', discount_from: 'EL PROYECTO', payment_method: 'EFECTIVO' } },
    { t: '📅 Administrativos del mes', ej: 'GASTOS ADMINISTRATIVOS CORRESPONDIENTE AL MES DE ' + MESES[new Date().getMonth()], f: { type: 'GASTOS ADMINISTRATIVOS', description: 'GASTOS ADMINISTRATIVOS CORRESPONDIENTE AL MES DE ' + MESES[new Date().getMonth()], discount_from: 'URBIS GROUP', payment_method: 'EFECTIVO' } },
    { t: '📣 Publicidad (ADS)', ej: 'PAGO DE PUBLICIDAD (ADS) DEL PROYECTO DEL MES DE ' + MESES[new Date().getMonth()], f: { type: 'COMERCIALIZACION', description: 'PAGO DE PUBLICIDAD (ADS) DEL PROYECTO', discount_from: 'EL PROYECTO', payment_method: 'TRANSFERENCIA' } },
    { t: '🛍️ Ventas y marketing', ej: 'SERVICIO DEL DISEÑADOR Y EDITOR CORRESPONDIENTE AL MES DE ' + MESES[new Date().getMonth()], f: { type: 'COMERCIALIZACION', description: '', discount_from: 'EL PROYECTO' } },
    { t: '🧰 Materiales u obra', ej: 'SERVICIO DE EXCAVADORA ORUGA PARA LA APERTURA DE CALLES', f: { type: 'GASTOS DE DESARROLLO', description: 'COMPRA DE MATERIALES PARA EL PROYECTO', discount_from: 'EL PROYECTO', payment_method: 'EFECTIVO' } },
    // de dónde se descuenta y cómo se paga quedan como estaban: depende de cada adelanto
    { t: '💵 Adelanto de dinero', ej: 'ADELANTO DE DINERO A CUENTA DE UTILIDADES', f: { type: 'ADELANTO DE DINERO', description: 'ADELANTO DE DINERO ' } },
    { t: '✏️ Otro', ej: 'MOVILIDAD PARA LA ENTREGA DE LOTES DEL SABADO', f: { type: 'OTROS', description: '' } },
  ]
  const EJEMPLO_TIPO = {
    'PAGO DE COMISION': 'PAGO DE COMISION POR LA VENTA DEL LOTE MZ B LT 7',
    COMERCIALIZACION: 'PUBLICIDAD EN RADIO, BANNERS, DISEÑADOR O VIATICOS DEL VENDEDOR',
    'GASTOS ADMINISTRATIVOS': 'GASTOS ADMINISTRATIVOS CORRESPONDIENTE AL MES DE ' + MESES[new Date().getMonth()],
    'GASTOS DE DESARROLLO': 'SERVICIO DE EXCAVADORA ORUGA PARA LA APERTURA DE CALLES',
    'ADELANTO DE DINERO': 'ADELANTO DE DINERO A CUENTA DE UTILIDADES',
    OTROS: 'MOVILIDAD PARA LA ENTREGA DE LOTES DEL SABADO',
  }
  // las socias del proyecto: en los proyectos con firma de socio, ELLA entrega el
  // dinero y firma la aprobación (sql/136). Con una sola, se pone sola.
  const socias = personas.filter(p => p.rol === 'socio')
  const sociaFija = proyecto?.expense_approval && socias.length === 1 ? socias[0] : null
  // Lo que ya sabemos del proyecto viene puesto: quién firma la solicitud y a
  // quién se le suele entregar el dinero (lo último registrado de ese tipo).
  // Todo se puede cambiar: son valores de arranque, no una regla.
  function porDefecto(extra = {}) {
    const ult = list.find(g => (!extra.type || g.type === extra.type) && g.recipient) || {}
    const previo = firmantes.length === 1 ? firmantes[0].id : (list.find(g => g.requester_id)?.requester_id || '')
    // quien ENTREGA de parte de Urbis: la socia del proyecto, o el último que entregó
    const socio = socias[0]
    const ultEntrega = list.find(g => g.sender) || {}
    // cómo se firma (sql/183, decisión del dueño 5 nov: por gasto): arranca como el último
    // gasto registrado en el proyecto. En Campo Verde, mientras José firme en papel, sale
    // en papel solo; y con la aprobación en papel, quien entrega es el de ese gasto.
    const ultCreado = list.reduce((a, g) => (!a || String(g.created_at || '') > String(a.created_at || '') ? g : a), null) || {}
    const derPapel = !!proyecto?.expense_approval && !!ultCreado.approval_papel
    return {
      issue_date: hoy(),
      requester_id: firmantes.some(p => p.id === previo) ? previo : '',
      recipient: ult.recipient || '',
      recipient_dni: ult.recipient_dni || dniDe(ult.recipient),
      sender: derPapel ? (ultCreado.sender || '') : socio?.full_name || ultEntrega.sender || '',
      sender_dni: derPapel ? (ultCreado.sender_dni || '') : socio?.dni || ultEntrega.sender_dni || '',
      requester_papel: !!ultCreado.requester_papel, approval_papel: derPapel,
      ...extra,
    }
  }
  // paso 1: elegir qué se paga llena tipo, motivo, de dónde se descuenta y cómo se
  // paga; no toca a las personas ni el monto ya escritos
  const elegirQue = a => { setF(x => ({ ...x, ...a.f })); setFaltaPaso('') }
  const empiezaComo = a => String(f.description || '').startsWith(a.f.description.slice(0, 15))
  // el atajo sin motivo (Ventas y marketing) solo se marca si no calza uno más preciso del mismo tipo (Publicidad)
  const atajoActivo = a => a.f.type === f.type && (a.f.description ? empiezaComo(a)
    : !ATAJOS.some(o => o !== a && o.f.type === f.type && o.f.description && empiezaComo(o)))
  const primerNombre = s => String(s || '').trim().split(/\s+/)[0] || ''
  // ---- CONSORCIO GENERAL: UN SOLO FORMATO, SIMPLE (7 dic 2026, pedido del dueño) ----
  // Lo del consorcio no son gastos de obra: es dinero de los ingresos (adelantos a cuenta de
  // utilidades). Una sola pantalla, sin tipo, sin "se descuenta de" ni comprobante; la
  // constancia es siempre la del consorcio (la de la SOL-00450, sql/267) y la tabla del
  // detalle se arma sola. Firma quien recibe (con su código) y aprueba la socia.
  const CONCEPTO_CONSORCIO = 'ADELANTO A CUENTA DE PARTICIPACIÓN EN UTILIDADES'
  const conceptoDe = favor => CONCEPTO_CONSORCIO + (String(favor || '').trim() ? ' (' + String(favor).trim().toUpperCase() + ')' : '')
  const detalleConsorcio = x => {
    const d = x.issue_date || hoy()
    return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) + ' | ' + String(x.description || '').toUpperCase().trim() + ' | ' + Number(x.amount || 0).toFixed(2)
  }
  function porDefectoConsorcio() {
    // arranca con quien recibió la última vez (en el consorcio casi siempre es el mismo)
    const ult = list.find(g => g.requester_id) || {}
    const quien = firmantes.find(p => p.id === ult.requester_id) || (firmantes.length === 1 ? firmantes[0] : null)
    return {
      type: 'ADELANTO DE DINERO', discount_from: 'URBIS GROUP', issue_date: hoy(), payment_method: '',
      requester_id: quien?.id || '', recipient: quien ? nombreCompleto(quien) : '', recipient_dni: quien?.dni || '',
      sender: sociaFija?.full_name || '', sender_dni: sociaFija?.dni || '',
      favor: '', description: CONCEPTO_CONSORCIO, requester_papel: false, approval_papel: false, plantilla_propia: '',
    }
  }
  function faltaConsorcio() {
    if (!f.requester_id) return 'Elige quién recibe el dinero: firma la constancia con su código.'
    if (!String(f.recipient_dni || '').trim()) return 'Quien recibe no tiene DNI en el sistema: cárgalo en Usuarios.'
    if (!(Number(f.amount) > 0)) return 'Escribe el monto.'
    if (!f.issue_date) return 'Falta la fecha.'
    if (String(f.description || '').trim().length < 6) return 'Escribe el concepto.'
    if (!sociaFija) return 'El consorcio no tiene una socia que apruebe: asígnala en Usuarios.'
    return ''
  }
  const abrirNueva = () => { setEditId(null); setF(enConsorcio ? porDefectoConsorcio() : porDefecto()); setShow(true); setPaso(1); setFaltaPaso(''); setConDetalle(false); setFilasEd(null); setEditTexto(false); setAnexosNuevos([]); setMsg(null) }
  // atajo N (components/Atajos.jsx, fase 3): lo mismo que el botón de arriba — "Registrar gasto
  // con voucher" en los proyectos de registro directo, "Solicitar gasto" en los demás
  const nuevoRef = useRef(null)
  nuevoRef.current = () => {
    if (!proyectoListo || show || directoOpen) return
    if (proyecto?.gasto_directo) { if (esOficina) { setMsg(null); setDirectoOpen(true) } }
    else if (!readOnly) { abrirNueva() }
  }
  useEffect(() => {
    const alNuevo = () => nuevoRef.current?.()
    window.addEventListener('urbis-nuevo', alNuevo)
    return () => window.removeEventListener('urbis-nuevo', alNuevo)
  }, [])

  // ---- LA SOLICITUD POR PASOS (10 oct 2026, pedido del dueño: "más práctico de
  // entender, con ejemplos") ----
  //   1. ¿Qué se paga?   2. ¿Quién pide y quién recibe?   3. ¿Cuánto y cómo?   4. Revisa
  // Lo que falta en cada paso se dice ahí mismo, antes de pasar al siguiente.
  const PASOS = ['¿Qué se paga?', '¿Quién pide y quién recibe?', '¿Cuánto y cómo?', 'Revisa y registra']
  const solicitante = firmantes.find(p => p.id === f.requester_id) || null
  // para la constancia, el nombre como figura en el DNI si está en personas_gasto (sql/240)
  const nombreCompleto = p => (p && personas.find(x => x.id === p.id)?.full_name) || p?.full_name || ''
  function faltaEn(n) {
    if (n === 1) {
      if (!f.type) return 'Elige qué se paga (o "Otro").'
      if (String(f.description || '').trim().length < 6) return 'Escribe el motivo: es lo que sale en la constancia después de "pago por".'
    }
    if (n === 2) {
      if (proyecto?.expense_approval && hay74 && !f.requester_id) return 'Elige quién pide el gasto: su firma va primero (la de la izquierda).'
      if (!String(f.recipient || '').trim()) return 'Escribe quién recibe el dinero.'
      if (!String(f.recipient_dni || '').trim()) return 'Falta el DNI de quien recibe el dinero.'
    }
    if (n === 3) {
      if (!(Number(f.amount) > 0)) return 'Escribe el monto.'
      if (!f.issue_date) return 'Falta la fecha.'
      // con la aprobación EN PAPEL (sql/183) firma la hoja quien entrega (ej. José): no hace falta socia
      const derPapel = !!proyecto?.expense_approval && !!f.approval_papel
      if (proyecto?.expense_approval && !socias.length && !derPapel) return 'Este proyecto no tiene socia asignada: nadie podría aprobar el gasto. Pídele al superusuario que se la asigne en Usuarios, o marca la aprobación "En papel".'
      if ((!sociaFija || derPapel) && !String(f.sender || '').trim()) return derPapel ? 'Escribe quién firma la hoja como REMITENTE (quien entrega el dinero), por ejemplo JOSE MACEDO SANCHEZ.' : 'Escribe quién entrega el dinero.'
      if (derPapel && !String(f.sender_dni || '').trim()) return 'Falta el DNI de quien entrega el dinero: sale en la hoja que va a firmar.'
    }
    return ''
  }
  function irAPaso(n) {
    // hacia atrás siempre; hacia adelante, solo con los pasos anteriores completos
    for (let i = 1; i < n; i++) { const t = faltaEn(i); if (t) { setPaso(i); setFaltaPaso(t); return } }
    setPaso(n); setFaltaPaso('')
  }

  // Copiar una solicitud anterior: sirve para el gasto que se repite cada mes.
  // No se copian ni el correlativo ni las firmas: es una solicitud nueva.
  function duplicar(g) {
    setEditId(null)
    setF({
      type: g.type, issue_date: hoy(), amount: g.amount, recipient: g.recipient, recipient_dni: g.recipient_dni,
      requester_id: g.requester_id || '', sender: g.sender, sender_dni: g.sender_dni || '', discount_from: g.discount_from,
      payment_method: g.payment_method, document_type: g.document_type, description: g.description, detail: g.detail,
      plantilla_propia: g.plantilla_propia || '',
      requester_papel: !!g.requester_papel, approval_papel: !!g.approval_papel,
    })
    setShow(true); setPaso(1); setFaltaPaso(''); setConDetalle(!!g.detail); setFilasEd(null); setEditTexto(false); setAnexosNuevos([])
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // ---- NOMBRES CONOCIDOS con su DNI ----
  // Las personas del sistema (sql/87) y quienes ya recibieron o entregaron en
  // gastos anteriores. Al elegir uno, su DNI se llena solo.
  // Una persona, un nombre (sql/240): de los gastos viejos NO se sugiere el
  // nombre corto de alguien que ya está con su nombre completo ("ALEXANDER
  // PULGAR" si está "ROYER ALEXANDER PULGAR MAIZ"), ni otro nombre con su DNI.
  const opcionesPersonas = useMemo(() => {
    const palabras = n => String(n || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ'`´’]/g, '').split(/\s+/).filter(Boolean)
    const delSistema = personas.filter(p => p.full_name).map(p => ({ dni: p.dni || '', w: new Set(palabras(p.full_name)) }))
    const yaEsta = (nombre, dni) => delSistema.some(p => (dni && p.dni === dni) ||
      (!dni && p.dni && palabras(nombre).every(x => p.w.has(x))))
    const m = new Map()
    for (const p of personas) if (p.full_name) m.set(String(p.full_name).toUpperCase(), p.dni || '')
    const sumar = (nombre, dni) => { if (nombre && !m.has(nombre) && !yaEsta(nombre, dni || '')) m.set(nombre, dni || '') }
    for (const g of list) {
      sumar(g.recipient, g.recipient_dni)
      sumar(g.sender, g.sender_dni)
    }
    // pedido del dueño (27 nov): en la lista solo nombres CON su DNI
    return [...m.entries()].filter(([, d]) => String(d || '').trim())
  }, [personas, list])
  const dniDe = nombre => opcionesPersonas.find(([n]) => n === String(nombre || '').toUpperCase())?.[1] || ''

  // ---- DETALLE en filas (se guarda como siempre: FECHA | DESCRIPCION | MONTO) ----
  // La primera columna casi siempre es la fecha, pero en gastos viejos puede ser
  // otra cosa ("2.00 UND" en la tabla de una compra): se guarda TAL CUAL y el
  // calendario aparece solo cuando de verdad es una fecha.
  const esFechaDmy = s => /^\d{2}\/\d{2}\/\d{4}$/.test(s || '')
  const aIso = d => esFechaDmy(d) ? d.slice(6, 10) + '-' + d.slice(3, 5) + '-' + d.slice(0, 2) : ''
  const aDmy = v => /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4) : v
  // En el texto guardado solo van las filas con descripción o monto; las vacías
  // (recién agregadas o con solo la fecha) viven en filasEd mientras se escribe.
  // Antes la tabla salía SOLO del texto, y "+ Agregar fila" no hacía nada: la
  // fila vacía se descartaba al guardarse.
  const filas = (f.detail || '').split('\n').map(l => l.split('|').map(x => x.trim()))
    .filter(a => a.some(Boolean)).map(a => ({ fecha: a[0] || '', desc: a[1] || '', monto: a[2] || '' }))
  const filasVista = filasEd && filasEd.detail === (f.detail || '') ? filasEd.filas
    : filas.length ? filas : [{ fecha: '', desc: '', monto: '' }]
  const guardarFilas = fs => {
    const detail = fs.filter(r => r.desc || r.monto).map(r => [r.fecha, r.desc, r.monto].join(' | ')).join('\n')
    setFilasEd({ detail, filas: fs })
    setF(x => ({ ...x, detail }))
  }
  // la barra separa las columnas: escrita a mano partiría la fila
  const setFila = (i, campo, valor) => guardarFilas(filasVista.map((r, j) =>
    j === i ? { ...r, [campo]: campo === 'fecha' ? aDmy(valor) : String(valor).replace(/\|/g, '/') } : r))
  const totalDetalle = filasVista.reduce((s, r) => s + Number(r.monto || 0), 0)

  const IN = (k, label, type = 'text', req = false, ayuda) => (
    <label key={k}>{label}
      <input type={type} step="0.01" value={f[k] || ''} required={req} data-ayuda={ayuda}
        onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} />
    </label>
  )

  // ---- LA CONSTANCIA, EN UN SOLO LUGAR (components/ConstanciaGasto) ----
  // La arman igual la VISTA PREVIA (mientras se llena la solicitud) y la ventana
  // de imprimir: lo que se ve mientras se escribe es exactamente lo que se firma.
  const numeroDe = numeroGasto
  const constanciaDe = (g, opciones) => constanciaGasto(g, proyecto, opciones)

  // ---- LA FICHA y IMPRIMIR LO ENCONTRADO (13 oct) ----
  // la ficha muestra nombres: los de quien pide y la socia salen de las listas que ya
  // carga la pantalla (firmantes y personas del proyecto)
  const nombreDe = id => id ? (firmantes.find(p => p.id === id) || personas.find(p => p.id === id))?.full_name || null : null
  const fichaDe = g => ({
    ...g, pedido_por_nombre: nombreDe(g.requester_id), registrado_por_nombre: nombreDe(g.registered_by), pagado_por_nombre: nombreDe(g.confirmed_by),
    hoja_izq_por_nombre: nombreDe(g.requester_papel_por), hoja_der_por_nombre: nombreDe(g.approval_papel_por),
    reposicion: g.reposicion_id && reposiciones[g.reposicion_id] ? reposiciones[g.reposicion_id] : null,
  })
  const abrirFicha = g => (
    <button className="link-btn" title="Ver todo de este gasto" onClick={() => setFicha(fichaDe(g))}><b>{g.request_number ? numeroDe(g) : '—'}</b></button>
  )
  // ?gasto=<id> abre la ficha de ese gasto (se llega así desde el buscador, Ctrl+K). El
  // buscador ya eligió su proyecto: se espera a que cargue la lista de ESE proyecto.
  useEffect(() => {
    const gid = params.get('gasto')
    if (!gid || !proyectoListo || !list.length) return
    const g = list.find(x => String(x.id) === gid)
    if (g) setFicha(fichaDe(g))
    setParams(p => { p.delete('gasto'); return p }, { replace: true })
  }, [params, proyectoListo, list])   // eslint-disable-line
  // los registrados directo con el voucher (sql/200) no tienen constancia que imprimir
  const imprimibles = filtrada.filter(g => !g.voucher_grupo)
  async function imprimirLote() {
    if (imprimibles.length > 60) { setMsg({ ok: false, t: 'Son ' + imprimibles.length + ' constancias: busca o filtra por fecha (máximo 60 de una vez).' }); return }
    // cada firma con su verificación, igual que al imprimir una sola
    const firmados = imprimibles.filter(g => g.approved_at || g.requester_signed_at)
    const res = await Promise.all(firmados.map(g => supabase.rpc('verificar_gasto', { eid: g.id }).then(({ data }) => [g.id, data || null], () => [g.id, null])))
    setPrtLote({ lista: imprimibles, verifs: Object.fromEntries(res) })
  }

  // ---- LAS PIEZAS DE CADA GASTO ----
  // Las usan igual la tabla (computadora) y las tarjetas (celular): así un estado o
  // un botón nuevo aparece en los dos lados. Son funciones que devuelven JSX, no
  // componentes: un componente definido aquí adentro se remontaría en cada render.
  const estadoDe = g => {
    const e = estadoGasto(g)
    if (e === 'confirmado' && g.voucher_grupo) return <span className="ok" title="Registrado directo con el voucher, sin solicitud ni firmas">&#10004; PAGADO<br /><span className="muted small">con voucher</span></span>
    if (e === 'confirmado') return <span className="ok">&#10004; CONFIRMADO</span>
    if (e === 'aprobado') return pagoPendiente(g)
      ? <span className="warn" title={'Aprobado por ' + (g.approved_name || '') + ' · código ' + (g.approval_code || '')}>💸 PAGO PENDIENTE<br /><span className="muted small">aprobó {(g.approved_name || '').split(' ')[0]} · {g.voucher_url ? 'voucher subido, falta confirmar el pago' : 'falta comprobante'}</span></span>
      : <span className="ok" title={'Aprobado por ' + (g.approved_name || '') + ' · código ' + (g.approval_code || '')}>✍ APROBADO<br /><span className="muted small">{(g.approved_name || '').split(' ')[0]}{g.approval_papel_por ? ' · en papel' : ''}</span></span>
    if (e === 'rechazado') return <span className="bad" title={g.rejected_reason || ''}>✖ RECHAZADO<br /><span className="muted small u-tt-n">{(g.rejected_reason || '').slice(0, 40)}</span></span>
    if (e === 'por_firmar') return <span className="warn" title={'Espera la firma de ' + nombreFirmante(g)}>&#9203; POR FIRMAR<br /><span className="muted small">{primerFirmante(g)}{g.approval_papel ? ' · después ' + primerNombre(g.sender) + ' en papel' : ''}</span></span>
    // la firma que toca va A MANO (sql/183): falta subir la hoja firmada
    if (e === 'en_papel') {
      const quien = firmasEnPapelFaltan(g).map(l => primerNombre(l === 'solicitud' ? g.recipient : g.sender)).join(' y ')
      return <span className="warn" title="Se firma a mano: falta subir la foto de la hoja firmada">📄 FIRMA EN PAPEL<br /><span className="muted small u-tt-n">falta la hoja de {quien || 'quien firma'}</span></span>
    }
    if (sinSolicitante(g)) return <span className="bad" title="Se registró sin elegir quién pide el gasto: nadie firmó primero">⚠ FALTA QUIÉN LA PIDE<br /><span className="muted small u-tt-n">corrígela con "editar"</span></span>
    return <span className="warn">&#9203; {proyecto?.expense_approval ? 'POR APROBAR' : 'SOLICITADO'}</span>
  }

  // firmar, aprobar o (la socia) subir el comprobante; `grande` = botón a lo ancho (celular)
  const accionesFirma = (g, grande) => {
    const st = grande ? { width: '100%', padding: '.8rem', fontSize: '1rem' } : { fontSize: 12, whiteSpace: 'nowrap' }
    const espera = t => <span className="muted small u-tt-n">⏳ {t}</span>
    return <>
      {miPuedeFirmar(g) && <button className="btn-primary" style={st} onClick={() => setAprobar({ g, modo: 'solicitar' })}>✍ Firmar</button>}
      {estadoGasto(g) === 'por_firmar' && !miPuedeFirmar(g) && espera('espera la firma de ' + primerFirmante(g))}
      {miPuedeAprobar(g) && <button className="btn-primary" style={st} onClick={() => setAprobar({ g, modo: 'aprobar' })}>✍ Revisar y firmar</button>}
      {puedeAprobar && estadoGasto(g) === 'solicitado' && (esSocio || proyecto?.expense_approval) && g.requester_id === profile?.id && espera('la aprueba otra persona')}
      {miPuedePagar(g) && <button className="btn-primary" style={st} onClick={() => setPagar(g)}>{g.voucher_url ? '✔ Confirmar pago' : '💸 Subir comprobante'}</button>}
      {pagoPendiente(g) && !miPuedePagar(g) && espera(g.voucher_url ? 'la socia o su secretaria confirma el pago' : 'la socia o su secretaria sube el comprobante')}
      {/* FIRMA EN PAPEL (sql/183): la hoja firmada a mano se sube y eso pone la firma */}
      {estadoGasto(g) === 'en_papel' && (puedeSubirHoja && hojaListaParaSubir(g)
        ? <button className="btn-primary" style={st} onClick={() => setHoja(g)}>📄 Subir hoja firmada</button>
        : espera('se firma a mano: falta subir la hoja'))}
      {/* cómo se firma: se puede cambiar mientras alguna firma falte */}
      {puedeCambiarFirma && g.status === 'solicitado' && !g.rejected_at && (!g.requester_signed_at || (proyecto?.expense_approval && !g.approved_at)) && (
        <div><button className="link-btn muted small u-tt-n" title="Cambiar una firma pendiente de digital a papel o al revés"
          onClick={() => setFormaFirma(g)}>✎ {g.requester_papel || g.approval_papel ? 'firma en papel' : 'firma digital'} · cambiar</button></div>
      )}
    </>
  }

  // con una firma en papel pendiente, la hoja va por "📄 subir hoja" (registrar_firma_papel,
  // sql/183): subida por el botón de siempre quedaría el archivo sin la firma
  const hojaPendiente = g => puedeSubirHoja && estadoGasto(g) === 'en_papel' && hojaListaParaSubir(g)
  // registro directo (sql/200): no hay constancia ni firmas
  const docConstancia = g => g.voucher_grupo
    ? <span className="muted small u-tt-n" title="Registrado directo con el voucher">— sin constancia<br />(registro directo)</span>
    : <>
    <button className="link-btn" onClick={() => setPrt(g)}>imprimir</button>{' | '}
    {hojaPendiente(g) && !g.request_doc_url
      ? <button type="button" className="upload-btn" onClick={() => setHoja(g)}>📄 subir hoja</button>
      // la aprobación va en papel pero antes firma alguien en el panel: la hoja se sube después
      : firmasEnPapelFaltan(g).length && !g.request_doc_url && estadoGasto(g) === 'por_firmar'
        ? <span className="muted small u-tt-n">hoja en papel: después de la firma de {primerFirmante(g)}</span>
        : <UpBtn g={g} campo="request_doc_url" carpeta="constancias" label="firmada" />}
    {hojaPendiente(g) && g.request_doc_url && <div><button type="button" className="upload-btn" onClick={() => setHoja(g)}>📄 subir hoja con la firma que falta</button></div>}
    {(g.requester_papel_por || g.approval_papel_por) && <div className="muted small u-tt-n">firmada a mano{nombreDe(g.approval_papel_por || g.requester_papel_por) ? ' · subió ' + primerNombre(nombreDe(g.approval_papel_por || g.requester_papel_por)) : ''}</div>}
  </>

  // ANEXOS (sql/234): en todo gasto, también los de registro directo. Antes de correr el
  // SQL la columna no viene y el botón no sale. Agregan la oficina y la socia; quitar,
  // el jefe o quien lo subió (la base lo vuelve a revisar)
  const hay234 = !list.length || 'anexos' in list[0]
  const puedeAnexar = role !== 'manager'
  const chipAnexos = g => hay234 && <AnexosChip g={g} puedeAgregar={puedeAnexar} onClick={() => setAnexosId(g.id)} />

  // el comprobante de un pago lo sube la socia (o su secretaria, sql/145) con el botón de
  // pago, y queda PAGADO al subirlo. En los proyectos con firma de socia, SIN LAS DOS
  // FIRMAS NO SE SUBE (14 oct, "sin ambas firmas no se sube comprobante"; la base también
  // lo impide, sql/147): antes la oficina podía subirlo mientras el gasto esperaba las
  // firmas y quedaba el archivo sin el pago (SOL-00353). La reposición va aparte.
  const docComprobante = g => {
    // registro directo: el voucher puede ser de varios gastos; se dice de cuánto es y se
    // pueden ver juntos
    if (g.voucher_grupo) {
      const hermanos = delVoucher(g)
      const tot = hermanos.reduce((s, x) => s + Number(x.amount || 0), 0)
      return <>
        <UpBtn g={g} campo="voucher_url" carpeta="sustentos" label="subir" />
        {hermanos.length > 1 && <div className="small u-tt-n">
          <span className="muted">{hermanos.findIndex(x => x.id === g.id) + 1} de {hermanos.length} gastos del voucher ({soles(tot)})</span>{' '}
          {fGrupo !== g.voucher_grupo && <button type="button" className="link-btn small" onClick={() => setFGrupo(g.voucher_grupo)}>ver los {hermanos.length}</button>}
        </div>}
      </>
    }
    if (proyecto?.expense_approval && g.status !== 'confirmado' && !g.rejected_at) {
      if (g.voucher_url) return <><UpBtn g={g} campo="voucher_url" carpeta="sustentos" label="subir" />
        {pagoPendiente(g) && <div className="warn small u-tt-n">falta confirmar el pago</div>}</>
      return <span className="muted small u-tt-n">{!pagoPendiente(g) ? 'se sube después de las dos firmas'
        : miPuedePagar(g) ? 'con 💸 Subir comprobante' : 'lo sube la socia o su secretaria'}</span>
    }
    return <UpBtn g={g} campo="voucher_url" carpeta="sustentos" label="subir" />
  }

  // ---- REPOSICIÓN (sql/125) ----
  // El voucher del gasto es el pago a quien recibió el dinero; el de la reposición,
  // la devolución a quien lo adelantó. Una transferencia puede devolver varios.
  const abrirReponer = g => setReponer({ persona: g.adelanto_por || '', ids: [g.id] })
  async function marcarAdelanto(g) {
    const v = await pedir('¿Quién adelantó el dinero de este gasto?\n\nQueda en "falta reponer" hasta que se suba la devolución. Déjalo vacío si nadie lo adelantó (lo pagó Urbis o el proyecto).', { valor: g.adelanto_por || '', ayudaMouse: 'Nombre de la persona que puso el dinero de este gasto; queda en falta reponer hasta que se suba la devolución. Déjalo vacío si nadie lo adelantó.' })
    if (v === null) return
    const { error } = await supabase.rpc('marcar_adelanto_gasto', { eid: g.id, persona: v })
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    setMsg({ ok: true, t: v.trim() ? 'MARCADO: FALTA REPONERLE A ' + v.trim().toUpperCase() + '.' : 'QUITADO: ESTE GASTO NO TIENE NADA QUE REPONER.' })
    load()
  }
  async function quitarReposicion(r) {
    const n = list.filter(g => g.reposicion_id === r.id).length
    if (!await preguntar('¿Quitar la reposición de ' + soles(r.monto) + ' a ' + r.persona + '?\n\n' + (n > 1 ? 'Cubre ' + n + ' gastos: los ' + n + ' vuelven' : 'El gasto vuelve') + ' a "falta reponer". El voucher queda guardado y en la bitácora.', { peligro: true, aceptar: 'Sí, quitar' })) return
    const { error } = await supabase.rpc('quitar_reposicion', { rid: r.id })
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    setMsg({ ok: true, t: 'REPOSICIÓN QUITADA. QUEDA EN BITÁCORA.' }); load()
  }
  const docReposicion = g => {
    const r = g.reposicion_id && reposiciones[g.reposicion_id]
    if (r) {
      const n = list.filter(x => x.reposicion_id === r.id).length
      return <>
        <button className="link-btn" onClick={() => setVerDoc({ url: r.voucher_url, titulo: 'Reposición a ' + r.persona })}>VER</button>
        {' '}<a href={r.voucher_url} target="_blank" rel="noreferrer" title="abrir en otra pestaña" className="muted small">↗</a>
        {esJefe && <> <button className="link-btn" title="Quitar la reposición (queda en bitácora)" onClick={() => quitarReposicion(r)}>&#128465;</button></>}
        <div className="muted small u-tt-n">
          a {r.persona} · {r.fecha}{n > 1 ? ' · cubre ' + n + ' gastos (' + soles(r.monto) + ')' : ''}{r.operacion ? ' · OP ' + r.operacion : ''}
        </div>
      </>
    }
    if (g.rejected_at) return <span className="muted small">—</span>
    if (g.adelanto_por) return <>
      <span className="warn small" title={'Lo adelantó ' + g.adelanto_por}>⚠ falta reponer a {g.adelanto_por.split(' ')[0]}</span>
      {puedeReponer && <div>
        <button type="button" className="upload-btn" onClick={() => abrirReponer(g)}>subir</button>
        {' '}<button type="button" className="link-btn muted small" onClick={() => marcarAdelanto(g)}>cambiar</button>
      </div>}
    </>
    if (!puedeReponer) return <span className="muted small">—</span>
    return <>
      <button type="button" className="upload-btn" title="Alguien pagó este gasto con su dinero y ya se le devolvió: sube el voucher de la devolución" onClick={() => abrirReponer(g)}>subir</button>
      <div><button type="button" className="link-btn muted small" title="Alguien pagó este gasto con su dinero y todavía no se le devuelve" onClick={() => marcarAdelanto(g)}>lo adelantó alguien</button></div>
    </>
  }
  // la casilla de vouchers: el del gasto y, debajo, el de la reposición
  const docVouchers = g => !hay125 ? docComprobante(g) : <div className="vouchers-gasto">
    <div><span className="muted small vg-lbl">Gasto</span>{docComprobante(g)}</div>
    <div><span className="muted small vg-lbl">Reposición</span>{docReposicion(g)}</div>
  </div>

  async function eliminarGasto(g) {
    if (!await preguntar(`ELIMINAR la solicitud "${g.description || g.type}" (${soles(g.amount)})?\nSolo se pueden eliminar solicitudes NO confirmadas.`, { peligro: true, aceptar: 'Sí, eliminar' })) return
    const { error } = await supabase.from('expenses').delete().eq('id', g.id)
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: 'SOLICITUD ELIMINADA' })
    load()
  }

  // registro directo (sql/200): corregir los textos (no el monto) o anular el voucher entero
  const accionesOficina = g => g.voucher_grupo ? <>
    {esOficina && <><button className="btn-ghost" title="Corregir tipo, motivo o quién recibió (el monto no)" onClick={() => setCorrDirecto(g)}>corregir</button>{' '}</>}
    {esJefe && <button className="link-btn bad" title="Borra este voucher con todos sus gastos (queda en bitácora) para registrarlo de nuevo" onClick={() => anularVoucher(g)}>anular voucher</button>}
  </> : <>
    {/* en un proyecto con registro directo ya no se crean solicitudes */}
    {!readOnly && !proyecto?.gasto_directo && <><button className="btn-ghost" title="Crear una solicitud nueva con estos mismos datos (el gasto que se repite cada mes)"
      onClick={() => duplicar(g)}>duplicar</button>{' '}</>}
    {g.status === 'solicitado' && ['admin', 'secretary', 'superuser', 'operador'].includes(role) && (<>
      <button className="btn-ghost" onClick={() => abrirEditar(g)}>editar</button>{' '}
      {/* confirmar = el dinero ya se entregó. No se habilita hasta que esté la firma
          de quien lo pidió (la base también lo impide, sql/89). En los proyectos con
          aprobación de socio NO hay botón: el pago lo registra la socia al subir el
          comprobante (sql/101). */}
      {!proyecto?.expense_approval && (() => {
        const motivo = g.requester_id && !g.requester_signed_at ? 'Falta la firma de ' + nombreFirmante(g) : ''
        return (
          <button className="btn-ghost" onClick={() => confirmar(g)} disabled={!!motivo}
            title={motivo || 'El dinero ya se entregó'}
            style={motivo ? { opacity: .45, cursor: 'not-allowed' } : undefined}>
            {motivo ? '🔒 Confirmar pago' : 'Confirmar pago'}
          </button>
        )
      })()}{' '}
      {esJefe && <button className="link-btn bad" onClick={() => eliminarGasto(g)}>eliminar</button>}
    </>)}
    {g.status === 'confirmado' && puedeCorregir &&
      <button className="btn-ghost" onClick={() => abrirEditar(g)}>editar (superuser)</button>}
  </>

  const tarjetaGasto = g => (
    <div key={g.id} className="glass gasto-card">
      <div className="gc-top">
        {abrirFicha(g)}
        <span className="muted small">{g.issue_date || g.reception_date || ''}</span>
      </div>
      <div>{estadoDe(g)}</div>
      <div className="gc-monto">{soles(g.amount)}</div>
      <div><b>{g.recipient || '—'}</b></div>
      <div className="muted small gc-motivo">{g.description || g.type}</div>
      <div className="gc-acciones">{accionesFirma(g, true)}</div>
      <div className="gc-docs">
        <div className="gc-doc"><span className="muted">Constancia</span><span>{docConstancia(g)}</span></div>
        <div className="gc-doc"><span className="muted">RH / factura</span><span><UpBtn g={g} campo="receipt_url" carpeta="rh" label="subir" alerta={g.status === 'confirmado' && !g.receipt_url} /></span></div>
        <div className="gc-doc"><span className="muted">Comprobante de pago</span><span>{docComprobante(g)}</span></div>
        {hay125 && <div className="gc-doc"><span className="muted">Reposición</span><span>{docReposicion(g)}</span></div>}
        {hay234 && (puedeAnexar || anexosDe(g).length > 0) && <div className="gc-doc"><span className="muted">Anexos</span><span>{chipAnexos(g)}</span></div>}
      </div>
      {!readOnly && <div className="gc-oficina">{accionesOficina(g)}</div>}
    </div>
  )

  return (
    <>
      <div className="toolbar">
        <h1 className="u-m0 u-f1">Gastos</h1>
        {!enConsorcio && <ProjectPicker />}
        {consorcio && (
          <button type="button" className={enConsorcio ? 'btn-primary' : 'btn-ghost'} aria-pressed={enConsorcio}
            title={enConsorcio ? 'Volver a los gastos del proyecto' : 'Gastos que no son de un proyecto: los del consorcio de todos'}
            onClick={() => verConsorcio(!enConsorcio)}>
            🏛 {consorcio.name}{!enConsorcio && pendConsorcio > 0 && <span className="nav-badge">{pendConsorcio}</span>}
          </button>
        )}
        {enConsorcio && <button type="button" className="btn-ghost" onClick={() => verConsorcio(false)}>← Gastos de {current?.name || 'un proyecto'}</button>}
        {/* las facturas que Victor y Alex emitieron por gastos, de todos los proyectos (sql/233) */}
        {esJefe && emisores !== null && <Link className="btn-ghost btn-link" to="/facturas-gastos">🧾 Facturas de gastos</Link>}
        {/* B6 (28 nov 2026): baja a Excel lo que está viendo (el mismo libro que el de la secretaria socia, sin links) */}
        {esJefe && filtrada.length > 0 && <button className="btn-ghost" onClick={async () => {
          try {
            const { descargarExcelGastos } = await import('../lib/excelGastos')
            const r = await descargarExcelGastos(filtrada, { proyDe: proyecto ? { [proyecto.id]: proyecto } : {}, usuario: profile?.full_name || '', filtro: [proyecto?.name, fb.q?.trim() && 'búsqueda "' + fb.q.trim() + '"'].filter(Boolean).join(' · ') })
            setMsg({ ok: true, t: 'EXCEL DESCARGADO: ' + r.gastos + ' gasto(s)' })
          } catch (e) { setMsg({ ok: false, t: 'No se pudo armar el Excel: ' + (e.message || e) }) }
        }}>📥 Excel</button>}
        {puedeCorregir && (
          <button className="btn-ghost" onClick={() => setTplOpen(!tplOpen)}>
            {tplOpen ? 'Cerrar plantilla' : 'Plantilla de constancia (superusuario)'}
          </button>
        )}
      </div>

      {tplOpen && puedeCorregir && (
        <div className="glass form-card u-mxw-n">
          <p><b>PLANTILLA DE CONSTANCIA DE RECEPCION — {proyecto?.name}</b></p>
          <p className="small warn u-tt-n">
            🔒 Los gastos que ya están firmados conservan el texto con que se firmaron. Cambiar la plantilla solo afecta a las solicitudes que todavía no tienen firma.
          </p>
          <p className="small">VARIABLES: {GASTO_VARS.map(v => <code key={v} className="tok">{'{{' + v + '}}'}</code>)}</p>
          <p className="small">BLOQUES: {GASTO_BLOQUES.map(v => <code key={v} className="tok tok2">{'{{' + v + '}}'}</code>)}</p>
          <textarea rows="14" value={tplText} spellCheck="false"
            data-ayuda="Texto base de la constancia de este proyecto. Las variables entre {{ }} se llenan solas con los datos de cada solicitud. Solo afecta a las solicitudes que aún no tienen firma."
            style={{ textTransform: 'none', fontFamily: 'monospace', fontSize: '.85rem' }}
            onChange={e => setTplText(e.target.value)} />
          <div>
            <button className="btn-primary" onClick={guardarPlantilla}>Guardar plantilla</button>{' '}
            <button className="btn-ghost" onClick={() => setTplText(DEFAULT_GASTO_TEMPLATE)}>Restaurar base</button>
          </div>
        </div>
      )}

      <div className="toolbar">
        <select value={ftipo} onChange={e => setFtipo(e.target.value)}
          data-ayuda="Filtra la lista por tipo de gasto: comisión, desarrollo, administrativos, adelanto de dinero u otros. Con “todos los tipos” no filtra.">
          <option value="todos">TODOS LOS TIPOS</option>
          {TIPOS.map(t => <option key={t}>{t}</option>)}
        </select>
        <select value={fest} onChange={e => setFest(e.target.value)}
          data-ayuda="Filtra por en qué va cada gasto: por firmar, por aprobar, sin pagar, hoja en papel por subir, rechazados, confirmados sin RH, marcados “no aplica” o por reponer.">
          <option value="todos">TODOS LOS ESTADOS</option>
          <option value="solicitado">SOLICITADOS</option>
          <option value="confirmado">CONFIRMADOS</option>
          <option value="por_firmar">POR FIRMAR (solicitante)</option>
          <option value="por_aprobar">POR APROBAR (socio)</option>
          <option value="aprobado">{proyecto?.expense_approval ? 'PAGO PENDIENTE (falta comprobante)' : 'APROBADOS, SIN PAGAR'}</option>
          <option value="en_papel">📄 FIRMA EN PAPEL (falta subir la hoja)</option>
          <option value="rechazado">RECHAZADOS</option>
          <option value="falta_rh">FALTA RH / FACTURA</option>
          <option value="no_aplica">MARCADOS "NO APLICA"</option>
          {hay125 && <option value="falta_reponer">FALTA REPONER (lo adelantó alguien)</option>}
        </select>
        {imprimibles.length > 0 && <button className="btn-ghost" onClick={imprimirLote} title="Imprimir las constancias de lo que se está viendo, una por hoja">🖨 Imprimir {imprimibles.length === 1 ? 'esta' : 'las ' + imprimibles.length}</button>}
        {/* REGISTRO DIRECTO (sql/200): en estos proyectos el gasto no se solicita */}
        {proyecto?.gasto_directo
          ? esOficina && <button className="btn-primary" onClick={() => { setShow(false); setMsg(null); setDirectoOpen(true) }}>+ Registrar gasto con voucher</button>
          : !readOnly && <button className="btn-primary" onClick={() => show ? setShow(false) : abrirNueva()}>{show ? 'Cerrar' : enConsorcio ? '+ Nuevo adelanto' : '+ Solicitar gasto'}</button>}
      </div>
      {enConsorcio && (
        <p className="hint u-tt-n">
          🏛 Estás en los gastos del <b>consorcio general</b>: no se cargan a ningún proyecto ni entran en sus totales.
        </p>
      )}
      <BuscadorGastos base={porEstado} f={fb} setF={setFb} />

      <p className="hint">
        {!cargandoGastos ? <>{filtrada.length} gastos | TOTAL: <b>{soles(total)}</b></> : 'Cargando los gastos…'}
        {porFirmar > 0 && <span className="warn"> | ✍ ESPERAN LA FIRMA DEL SOLICITANTE: {porFirmar}</span>}
        {proyecto?.expense_approval && porAprobar > 0 && <span className="warn"> | ✍ POR APROBAR: {porAprobar}</span>}
        {hojasPorSubir.length > 0 && <span className="warn"> | 📄 FALTAN HOJAS FIRMADAS: {hojasPorSubir.length}</span>}
        {!readOnly && pendConfirmar > 0 && <span className="warn"> | POR CONFIRMAR: {pendConfirmar}</span>}
        {!readOnly && faltaRH > 0 && <span className="bad"> | FALTA RH/FACTURA: {faltaRH}</span>}
        {!readOnly && noAplican > 0 && <span className="muted"> | SIN DOCUMENTO A PROPOSITO: {noAplican}</span>}
        {porReponer.length > 0 && <span className="warn"> | FALTA REPONER: {soles(totalPorReponer)}</span>}
      </p>
      {/* lo que se le debe a cada persona que adelantó dinero, con su botón */}
      {deudaPorPersona.length > 0 && (
        <div className="glass form-card" style={{ maxWidth: 'none', padding: '10px 14px' }}>
          <p className="u-m-006"><b>💸 FALTA REPONER</b> <span className="muted small u-tt-n">— dinero que alguien adelantó y todavía no se le devolvió</span></p>
          {deudaPorPersona.map(d => (
            <div key={d.persona} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '3px 0' }}>
              <b style={{ minWidth: 180 }}>{d.persona}</b>
              <span className="muted small">{d.ids.length} gasto{d.ids.length > 1 ? 's' : ''}</span>
              <b style={{ fontVariantNumeric: 'tabular-nums' }}>{soles(d.total)}</b>
              <button type="button" className="link-btn small" onClick={() => { setFest('falta_reponer'); setFb({ ...FILTRO_VACIO, q: d.persona }) }}>ver</button>
              {puedeReponer && <button type="button" className="btn-ghost u-ml-a u-fs-12"
                onClick={() => setReponer({ persona: d.persona, ids: d.ids })}>💸 Subir reposición</button>}
            </div>
          ))}
        </div>
      )}
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}

      {/* REGISTRO DIRECTO (sql/200): sin solicitud ni firmas; un voucher, varios gastos */}
      {proyecto?.gasto_directo && (
        <p className="hint u-tt-n">
          📌 En <b>{proyecto.name}</b> los gastos no se solicitan: se registran directo con el voucher, ya pagados, sin constancia ni firmas.
          Un voucher puede tener varios gastos. El RH o la factura se sube después en cada uno.
        </p>
      )}
      {fGrupo && (
        <p className="hint u-tt-n">
          🧾 Mostrando solo los gastos de un voucher ({soles(list.filter(g => g.voucher_grupo === fGrupo).reduce((s, g) => s + Number(g.amount || 0), 0))}).{' '}
          <button type="button" className="link-btn" onClick={() => setFGrupo(null)}>ver todos ✕</button>
        </p>
      )}
      {esSuper && !enConsorcio && proyecto && 'gasto_directo' in proyecto && (
        <label className="inline-check u-d-b u-m-006">
          <input type="checkbox" checked={!!proyecto.gasto_directo} onChange={e => toggleDirecto(e.target.checked)}
            data-ayuda="Marcado: en este proyecto los gastos ya no se solicitan; se registran ya pagados con el voucher, sin constancia ni firmas. Las solicitudes en trámite siguen su camino." />
          {' '}Este proyecto registra los gastos <b>directo con el voucher</b> (sin solicitud ni firmas)
        </label>
      )}
      {/* exigir o no la firma del socio es una regla del proyecto: la decide solo el superusuario */}
      {esSuper && !enConsorcio && proyecto && 'expense_approval' in proyecto && !proyecto.gasto_directo && (
        <label className="inline-check u-d-b u-m-0010">
          <input type="checkbox" checked={!!proyecto.expense_approval} onChange={e => toggleAprobacion(e.target.checked)}
            data-ayuda="Marcado: cada gasto de este proyecto necesita la aprobación firmada de la socia antes de pagarse. Desmarcado: se paga sin esa firma." />
          {' '}Este proyecto exige la <b>aprobación firmada de un socio</b> antes de confirmar el pago
        </label>
      )}
      {/* La firma se dibuja UNA vez y sirve para las dos firmas de la constancia:
          la del socio que aprueba y la de quien pide el gasto (sql/74). Se ofrece
          sola a quien le toca firmar algo y todavia no la registro. */}
      {((meToca && !tengoFirma) || cambiarFirma) && (
        <div className="glass form-card">
          <p><b>✍ {tengoFirma ? 'CAMBIAR' : 'REGISTRA'} TU FIRMA</b></p>
          <p className="muted small u-tt-n">Dibújala con el dedo o el mouse, como firmas en papel. Se usa cada vez que firmes, junto con tu contraseña.</p>
          {cambiarFirma || dibujar
            ? <FirmaPad busy={firmaBusy} onGuardar={guardarFirma} />
            : <button type="button" className="btn-primary" style={{ alignSelf: 'flex-start', padding: '.6rem 1.2rem' }} onClick={() => setDibujar(true)}>Dibujar mi firma</button>}
          {cambiarFirma && <button className="btn-ghost u-mt-8" onClick={() => setCambiarFirma(false)}>Cancelar</button>}
        </div>
      )}
      {!cambiarFirma && tengoFirma && (meToca || proyecto?.expense_approval) && (
        <p className="hint">
          <img src={miFirma || profile.signature_url} alt="Tu firma" style={{ height: 30, background: '#fff', borderRadius: 4, verticalAlign: 'middle', padding: 2 }} />
          {' '}Tu firma registrada · <button className="link-btn" onClick={() => setCambiarFirma(true)}>cambiarla</button>
        </p>
      )}

      {show && !readOnly && (
        <form ref={refForm} className="glass form-card sg u-mxw-n" onSubmit={guardar} noValidate>
          <div className="sg-cab">
            <b>{editId ? 'CORREGIR LA SOLICITUD ' + numeroDe(list.find(g => g.id === editId) || {}) : 'NUEVA SOLICITUD DE GASTO'}
              {/* a qué proyecto va: si alguien cambia de proyecto con el formulario abierto, lo ve */}
              {' · '}<span style={{ color: 'var(--accent, #c9a24a)' }}>{proyectoListo ? proyecto.name : 'cargando el proyecto…'}</span></b>
            <span className="muted small u-tt-n">
              {editId ? 'Se mantiene el mismo número. Si ya tenía firmas, hay que volver a firmarla.' : enConsorcio ? 'Un solo formato: llena lo de abajo y abajo ves la constancia tal como se va a firmar.' : 'Cuatro pasos. Al final ves la constancia tal como se va a firmar.'}
            </span>
          </div>
          {/* los cuatro pasos: tocando uno se vuelve a él (hacia adelante, solo si
              lo anterior está completo) */}
          {!enConsorcio && <ol className="sg-pasos">
            {PASOS.map((t, i) => (
              <li key={t} className={paso === i + 1 ? 'on' : paso > i + 1 ? 'hecho' : ''}>
                <button type="button" onClick={() => irAPaso(i + 1)}><span className="sg-n">{paso > i + 1 ? '✓' : i + 1}</span>{t}</button>
              </li>
            ))}
          </ol>}

          {!enConsorcio && paso === 1 && (
            <div className="sg-paso">
              <p className="sg-preg">1. ¿Qué se paga?</p>
              <div className="chips u-m-0012">
                {ATAJOS.map(a => (
                  <button key={a.t} type="button" className={'chip' + (atajoActivo(a) ? ' on' : '')} style={{ textTransform: 'none' }}
                    onClick={() => elegirQue(a)}>{a.t}</button>
                ))}
              </div>
              <div className="form-grid">
                <label>Tipo de gasto
                  <select value={f.type || ''} onChange={e => { setF(x => ({ ...x, type: e.target.value })); setFaltaPaso('') }}
                    data-ayuda="Elige qué clase de gasto es: comisión de venta, desarrollo (obra, materiales), administrativos, adelanto de dinero u otros. Sirve para filtrar y sumar los gastos por tipo.">
                    <option value="">- elegir -</option>
                    {TIPOS.map(t => <option key={t}>{t}</option>)}
                  </select>
                </label>
                <label>Se descuenta de
                  <select value={f.discount_from || 'URBIS GROUP'} onChange={e => setF(x => ({ ...x, discount_from: e.target.value }))}
                    data-ayuda="De qué bolsa sale el gasto. URBIS GROUP: lo asume Urbis. EL PROYECTO: se descuenta del proyecto. Sale así en la constancia.">
                    <option>URBIS GROUP</option>
                    <option>EL PROYECTO</option>
                  </select>
                </label>
                <label className="span2">Motivo <span className="muted small u-tt-n">(en la constancia sale: "este monto corresponde al pago por …")</span>
                  <input value={f.description || ''} placeholder={EJEMPLO_TIPO[f.type] || ATAJOS[0].ej}
                    data-ayuda="Escribe de qué es el pago (mínimo 6 letras). Sale en la constancia después de “este monto corresponde al pago por”. Ej.: PAGO DE COMISION POR LA VENTA DEL LOTE MZ B LT 7."
                    onChange={e => { setF(x => ({ ...x, description: e.target.value })); setFaltaPaso('') }} />
                  <span className="sg-ej">Ej.: {EJEMPLO_TIPO[f.type] || ATAJOS[0].ej}</span>
                </label>
              </div>
              {/* El detalle se llena como una tabla, no escribiendo con barras: cada
                  fila sale igual en la constancia y el total puede llenar el monto. */}
              {!conDetalle ? (
                <button type="button" className="link-btn u-mt-8" onClick={() => setConDetalle(true)}>
                  + Agregar el detalle en una tabla <span className="muted">(opcional: cuando un pago junta varias cosas)</span>
                </button>
              ) : (
                <div className="u-mt-10">
                  <label className="u-mb-4">Detalle del gasto <span className="muted small">(opcional — sale como tabla en la constancia)</span></label>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="ctable" style={{ fontSize: 12, minWidth: 440 }}>
                      <thead><tr><th style={{ width: 130 }}>Fecha</th><th>Descripción</th><th style={{ width: 110 }}>Monto S/</th><th style={{ width: 34 }}></th></tr></thead>
                      <tbody>
                        {filasVista.map((r, i) => (
                          <tr key={i}>
                            <td>{esFechaDmy(r.fecha) || !r.fecha
                              ? <input className="u-w-100" type="date" value={aIso(r.fecha)} onChange={e => setFila(i, 'fecha', e.target.value)}
                                data-ayuda="Fecha de esta compra o pago. Sale en la primera columna de la tabla de la constancia (dd/mm/aaaa)." />
                              : <input className="u-w-100 u-tt-n" value={r.fecha} data-ayuda="Este gasto viejo no usa fecha en esta columna (ej. “2.00 UND”): se guarda tal cual lo escribas." onChange={e => setFila(i, 'fecha', e.target.value)} />}</td>
                            <td><input className="u-w-100 u-tt-n" value={r.desc} placeholder="VENENO PARA FUMIGACION" onChange={e => setFila(i, 'desc', e.target.value)}
                              data-ayuda="Qué se compró o pagó en esta fila. Sale tal cual en la tabla de la constancia; solo se guardan las filas con descripción o monto." /></td>
                            <td><input className="u-w-100" type="number" step="0.01" value={r.monto} onChange={e => setFila(i, 'monto', e.target.value)}
                              data-ayuda="Monto de esta fila en soles, sin S/ (ej. 150.50). Las filas se suman en el TOTAL, que puedes usar como monto del gasto." /></td>
                            <td>{filasVista.length > 1 && <button type="button" className="link-btn bad" title="Quitar esta fila"
                              onClick={() => guardarFilas(filasVista.filter((_, j) => j !== i))}>✕</button>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="u-d-f u-g-10 u-ai-c u-mt-6 u-fwr">
                    <button type="button" className="btn-ghost" onClick={() => guardarFilas([...filasVista, { fecha: '', desc: '', monto: '' }])}>+ Agregar fila</button>
                    {totalDetalle > 0 && <>
                      <b>TOTAL {soles(totalDetalle)}</b>
                      {Number(f.amount || 0) !== Number(totalDetalle.toFixed(2)) &&
                        <button type="button" className="btn-act" onClick={() => setF(x => ({ ...x, amount: totalDetalle.toFixed(2) }))}>Usar como monto</button>}
                    </>}
                  </div>
                </div>
              )}
            </div>
          )}

          {!enConsorcio && paso === 2 && (
            <div className="sg-paso">
              <p className="sg-preg">2. ¿Quién pide el gasto y quién recibe el dinero?</p>
              <div className="form-grid">
                {/* El solicitante es la persona que despues FIRMA la solicitud en el
                    panel (sql/74). Con firma de socio es obligatorio (sql/136): sin
                    él no hay primera firma y la socia no puede aprobar. */}
                <label className="span2">¿Quién pide el gasto? <span className="muted small u-tt-n">(firma 1, la de la izquierda{proyecto?.expense_approval ? ' · obligatoria' : ''})</span>
                  {firmantes.length > 0 ? (
                    <select value={f.requester_id || ''}
                      data-ayuda="Elige al usuario que pide el gasto: firma la constancia primero (izquierda) con su código. Si aún no pusiste quién recibe el dinero, se llena con esta misma persona."
                      onChange={e => {
                        const id = e.target.value
                        const p = firmantes.find(x => x.id === id)
                        setFaltaPaso('')
                        // si todavía no se puso a quién se le entrega, se asume que
                        // es esta misma persona: es lo que pasa casi siempre
                        setF(x => ({
                          ...x, requester_id: id,
                          ...(p && !x.recipient ? { recipient: nombreCompleto(p), recipient_dni: p.dni || x.recipient_dni || '' } : {}),
                        }))
                      }}>
                      <option value="">{proyecto?.expense_approval ? '- elegir -' : '- nadie / se firma en papel -'}</option>
                      {/* nombre como figura en el DNI y su DNI (pedido del dueño, 27 nov) */}
                      {firmantes.map(p => (
                        <option key={p.id} value={p.id}>{nombreCompleto(p)}{p.dni ? ' · DNI ' + p.dni : ' — SIN DNI (cargarlo en Usuarios)'}{p.tiene_firma ? '' : ' — sin firma registrada'}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="muted small u-tt-n">Falta correr sql/74: la constancia se firma en papel.</span>
                  )}
                  {!f.requester_papel && <span className="sg-ej">Le llega un aviso por WhatsApp y Telegram para firmar con su código. Ej.: VICTOR, que pide el pago de su comisión.</span>}
                  <span className="sg-ej">¿No aparece quien pide? Aquí salen solo los usuarios del panel que tienen <b>este proyecto</b> asignado (se marca en Usuarios). La socia no sale: ella firma del otro lado.</span>
                  {solicitante && !solicitante.tiene_firma && !f.requester_papel && (
                    <span className="warn small u-tt-n">⚠ {primerNombre(solicitante.full_name)} todavía no registró su firma: se la pide el panel la primera vez que entre a Gastos.</span>
                  )}
                </label>
                {/* CÓMO FIRMA (sql/183, 5 nov): digital en el panel o a mano en la hoja impresa.
                    Sin quién la pida (proyecto sin firma de socia) se firma en papel como siempre. */}
                {(proyecto?.expense_approval || f.requester_id) && (
                  <div className="span2">
                    <p className="sg-sub u-m-004">¿Cómo firma? <span className="muted small u-tt-n">(firma 1, la de la izquierda)</span></p>
                    <div className="chips u-m0">
                      <button type="button" className={'chip' + (!f.requester_papel ? ' on' : '')} style={{ textTransform: 'none' }}
                        onClick={() => setF(x => ({ ...x, requester_papel: false }))}>✍ Firma digital (en el panel, con su código)</button>
                      <button type="button" className={'chip' + (f.requester_papel ? ' on' : '')} style={{ textTransform: 'none' }}
                        onClick={() => setF(x => ({ ...x, requester_papel: true }))}>📄 Firma en papel (a mano)</button>
                    </div>
                    {f.requester_papel && <span className="sg-ej">Se imprime la constancia y firma a mano quien recibe el dinero; después se sube la foto de la hoja y eso cuenta como su firma. No le llega aviso ni código.</span>}
                  </div>
                )}
                <label>¿Quién recibe el dinero?
                  <input list="personas-gasto" value={f.recipient || ''}
                    data-ayuda="Nombre completo de quien recibe el dinero (sale como RECEPTOR en la constancia). Si lo eliges de la lista, su DNI se llena solo."
                    onChange={e => {
                      const v = e.target.value, d = dniDe(v)
                      setFaltaPaso('')
                      setF(x => ({ ...x, recipient: v, ...(d ? { recipient_dni: d } : {}) }))
                    }} />
                  <span className="sg-ej">Ej.: el vendedor que cobra su comisión, o el proveedor (el dueño de la excavadora).</span>
                  {solicitante && String(f.recipient || '').trim().toUpperCase() !== String(nombreCompleto(solicitante)).toUpperCase() && (
                    <button type="button" className="link-btn small u-ta-l"
                      onClick={() => setF(x => ({ ...x, recipient: nombreCompleto(solicitante), recipient_dni: solicitante.dni || dniDe(nombreCompleto(solicitante)) || x.recipient_dni || '' }))}>
                      👤 lo recibe {primerNombre(solicitante.full_name)}, el mismo que lo pide
                    </button>
                  )}
                </label>
                <label>DNI de quien recibe
                  <input value={f.recipient_dni || ''} inputMode="numeric" onChange={e => { setFaltaPaso(''); setF(x => ({ ...x, recipient_dni: e.target.value })) }}
                    data-ayuda="DNI de quien recibe el dinero (8 dígitos). Es obligatorio y sale debajo de su firma en la constancia." />
                </label>
                {hay125 && (
                  <label className="span2">¿Alguien lo pagó con su propio dinero? <span className="muted small u-tt-n">(opcional: queda en "falta reponer" hasta que se le devuelva)</span>
                    <input list="personas-gasto" value={f.adelanto_por || ''} placeholder="vacío = lo paga Urbis o el proyecto"
                      data-ayuda="Si alguien pagó este gasto con su propio dinero, escribe su nombre: el gasto queda en “falta reponer” hasta que se le devuelva. Déjalo vacío si lo paga Urbis o el proyecto."
                      disabled={!!(editId && list.find(x => x.id === editId)?.reposicion_id)}
                      onChange={e => setF(x => ({ ...x, adelanto_por: e.target.value }))} />
                    {/* no confundir con el tipo ADELANTO DE DINERO: ahí Urbis le da el dinero a la persona */}
                    {f.type === 'ADELANTO DE DINERO' && !f.adelanto_por && <span className="sg-ej">En un adelanto de dinero esto va vacío: es para cuando alguien puso plata suya y hay que devolvérsela.</span>}
                  </label>
                )}
              </div>
            </div>
          )}

          {!enConsorcio && paso === 3 && (
            <div className="sg-paso">
              <p className="sg-preg">3. ¿Cuánto, cuándo y cómo se paga?</p>
              <div className="form-grid">
                <label>Monto S/
                  <input type="number" step="0.01" min="0" value={f.amount || ''} placeholder="700.00"
                    data-ayuda="Monto total del gasto en soles, sin S/ (ej. 700.00). Sale en número y en letras en la constancia."
                    onChange={e => { setFaltaPaso(''); setF(x => ({ ...x, amount: e.target.value })) }} />
                </label>
                <label>Fecha
                  <input type="date" value={f.issue_date || ''} onChange={e => setF(x => ({ ...x, issue_date: e.target.value }))}
                    data-ayuda="Fecha del gasto. Sale escrita en letras en la constancia." />
                </label>
                <label>¿Cómo se paga?
                  <select value={f.payment_method || ''} onChange={e => setF(x => ({ ...x, payment_method: e.target.value }))}
                    data-ayuda="Cómo se entrega el dinero: efectivo, transferencia, depósito o Yape. Si no eliges nada, se guarda como EFECTIVO.">
                    <option value="">- elegir -</option>
                    {['EFECTIVO', 'TRANSFERENCIA', 'DEPOSITO', 'YAPE'].map(m => <option key={m}>{m}</option>)}
                  </select>
                </label>
                <label>Comprobante que va a presentar
                  <input value={f.document_type || ''} placeholder="RH, FACTURA, BOLETA…" onChange={e => setF(x => ({ ...x, document_type: e.target.value }))}
                    data-ayuda="Qué comprobante entregará quien recibe el dinero (RH, FACTURA, BOLETA). Es solo referencia: el documento se sube después en la columna RH / factura." />
                  <span className="sg-ej">Ej.: RH, si cobra con recibo por honorarios.</span>
                </label>
                <div className="span2">
                  <p className="sg-sub">¿Quién entrega el dinero? <span className="muted small u-tt-n">(firma 2, la de la derecha)</span></p>
                  {/* CÓMO FIRMA LA APROBACIÓN (sql/183, 5 nov): la socia en el panel, o a mano en
                      la hoja (José, "hasta que se adapte"): esa firma en papel es la aprobación */}
                  {proyecto?.expense_approval && (
                    <div className="chips u-m-008">
                      <button type="button" className={'chip' + (!f.approval_papel ? ' on' : '')} style={{ textTransform: 'none' }}
                        onClick={() => { setFaltaPaso(''); setF(x => ({ ...x, approval_papel: false })) }}>✍ Firma digital (la socia en el panel)</button>
                      <button type="button" className={'chip' + (f.approval_papel ? ' on' : '')} style={{ textTransform: 'none' }}
                        onClick={() => {
                          setFaltaPaso('')
                          // al pasar a papel no se deja puesta la socia: quien firma la hoja se escribe
                          setF(x => ({ ...x, approval_papel: true, ...(sociaFija && String(x.sender || '').toUpperCase() === String(sociaFija.full_name || '').toUpperCase() ? { sender: '', sender_dni: '' } : {}) }))
                        }}>📄 Firma en papel (a mano)</button>
                    </div>
                  )}
                  {proyecto?.expense_approval && f.approval_papel ? (
                    <>
                      <div className="form-grid u-m0">
                        <label>¿Quién firma la hoja?
                          <input list="personas-gasto" value={f.sender || ''} placeholder="JOSE MACEDO SANCHEZ"
                            data-ayuda="Nombre completo de quien entrega el dinero y firma a mano la hoja impresa (REMITENTE). Esa firma en papel cuenta como la aprobación."
                            onChange={e => {
                              const v = e.target.value, d = dniDe(v)
                              setFaltaPaso('')
                              setF(x => ({ ...x, sender: v, ...(d ? { sender_dni: d } : {}) }))
                            }} />
                        </label>
                        <label>DNI
                          <input value={f.sender_dni || ''} inputMode="numeric" onChange={e => { setFaltaPaso(''); setF(x => ({ ...x, sender_dni: e.target.value })) }}
                            data-ayuda="DNI de quien firma la hoja (8 dígitos). Es obligatorio: sale debajo de su firma como REMITENTE." />
                        </label>
                      </div>
                      <span className="sg-ej">Ej.: JOSE MACEDO SANCHEZ. Firma a mano la constancia impresa y esa firma es la aprobación: no le llega aviso ni código. Después se sube la foto de la hoja.</span>
                    </>
                  ) : proyecto?.expense_approval ? (
                    sociaFija ? (
                      <div className="sg-fija">
                        <b>{sociaFija.full_name}</b>{sociaFija.dni ? ' · DNI ' + sociaFija.dni : <span className="warn"> · ⚠ sin DNI: cárgalo en Usuarios</span>}
                        <div className="muted small u-tt-n">Es la socia del proyecto: aprueba, entrega el dinero y sube el voucher del pago. La pone el sistema.</div>
                      </div>
                    ) : socias.length > 1 ? (
                      <select value={f.sender || ''} onChange={e => { const s = socias.find(x => x.full_name === e.target.value); setFaltaPaso(''); setF(x => ({ ...x, sender: e.target.value, sender_dni: s?.dni || '' })) }}
                        data-ayuda="Elige la socia que entrega el dinero y aprueba este gasto (firma 2, la de la derecha). Su DNI se llena solo.">
                        <option value="">- elegir la socia -</option>
                        {socias.map(s => <option key={s.id} value={s.full_name}>{s.full_name}</option>)}
                      </select>
                    ) : (
                      <p className="bad small u-tt-n">Este proyecto no tiene socia asignada: nadie podría aprobar el gasto. Pídele al superusuario que se la asigne en Usuarios.</p>
                    )
                  ) : (
                    <div className="form-grid u-m0">
                      <label>Nombre
                        <input list="personas-gasto" value={f.sender || ''}
                          data-ayuda="Nombre completo de quien entrega el dinero (sale como REMITENTE en la constancia). Si lo eliges de la lista, su DNI se llena solo."
                          onChange={e => {
                            const v = e.target.value, d = dniDe(v)
                            setFaltaPaso('')
                            setF(x => ({ ...x, sender: v, ...(d ? { sender_dni: d } : {}) }))
                          }} />
                      </label>
                      <label>DNI
                        <input value={f.sender_dni || ''} inputMode="numeric" onChange={e => setF(x => ({ ...x, sender_dni: e.target.value }))}
                          data-ayuda="DNI de quien entrega el dinero (8 dígitos). Sale debajo de su firma como REMITENTE." />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {!enConsorcio && paso === 4 && (() => {
            const quienPide = solicitante?.full_name || ''
            const recibe = String(f.recipient || '').trim().toUpperCase()
            const mismo = quienPide && recibe === quienPide.toUpperCase()
            // cómo firma cada lado (sql/183)
            const conSocia = !!proyecto?.expense_approval
            const izqPapel = !!f.requester_papel && (!!quienPide || conSocia)
            const derPapel = conSocia && !!f.approval_papel
            const entrega = (derPapel ? f.sender : sociaFija?.full_name || f.sender) || ''
            const dniEntrega = derPapel ? f.sender_dni : (sociaFija?.dni || f.sender_dni)
            const tipo = papel => <span className={'small ' + (papel ? 'warn' : 'ok')} style={{ textTransform: 'none' }}>{papel ? '📄 a mano, en papel' : '✍ digital, con código'}</span>
            return (
              <div className="sg-paso">
                <p className="sg-preg">4. Revisa y registra</p>
                <div className="sg-firmas">
                  <div>
                    <span className="muted small">FIRMA 1 · IZQUIERDA</span>
                    <b>{izqPapel ? (f.recipient || quienPide) : quienPide || (conSocia ? '⚠ falta elegir' : 'se firma en papel')}</b>
                    <span className="small u-tt-n">{mismo ? 'pide el gasto y recibe el dinero' : 'pide el gasto' + (recibe ? ' · el dinero lo recibe ' + recibe : '')}</span>
                    {(quienPide || conSocia) && tipo(izqPapel)}
                  </div>
                  <div>
                    <span className="muted small">FIRMA 2 · DERECHA</span>
                    <b>{entrega || '—'}</b>
                    <span className="small u-tt-n">{conSocia ? 'aprueba y entrega el dinero' : 'entrega el dinero'}</span>
                    {conSocia && tipo(derPapel)}
                  </div>
                </div>
                <ol className="sg-flujo">
                  {izqPapel && derPapel
                    ? <li>Se imprime la constancia y la firman a mano {primerNombre(f.recipient) || 'quien recibe'} y {primerNombre(entrega) || 'quien entrega'} (sin avisos ni códigos).</li>
                    : izqPapel
                      ? <li>Se imprime la constancia y {primerNombre(f.recipient) || 'quien recibe'} la firma a mano (sin aviso ni código).</li>
                      : <li>{quienPide ? primerNombre(quienPide) + ' firma la solicitud con su código (le llega el aviso).' : 'Se imprime y se firma en papel.'}</li>}
                  {izqPapel && <li>La oficina, la socia o su secretaria sube la foto de la hoja firmada: eso cuenta como la firma.</li>}
                  {conSocia && !derPapel && <li>{primerNombre(entrega) || 'La socia'} la revisa y la aprueba con su firma.</li>}
                  {derPapel && !izqPapel && <li>Se imprime la constancia (ya con la firma de {primerNombre(quienPide) || 'quien pide'}), {primerNombre(entrega) || 'quien entrega'} la firma a mano y se sube la foto: esa es la aprobación.</li>}
                  {conSocia && <li>{derPapel ? 'La socia o su secretaria' : primerNombre(entrega) || 'La socia'} paga y sube el voucher del pago.</li>}
                  <li>Se sube {f.document_type ? 'el ' + String(f.document_type).toUpperCase() : 'el RH o la factura'} de quien recibió el dinero.</li>
                </ol>
                <p className="sg-resumen"><b>{soles(f.amount)}</b> · {f.issue_date ? fechaLetras(f.issue_date) : ''} · {f.payment_method || 'sin método de pago'}</p>
                {/* VISTA PREVIA: la MISMA constancia que se imprime, armada con lo que
                    está escrito ahora. Así nadie descubre un error recién cuando la
                    imprime para hacerla firmar. */}
                <div className="u-d-f u-ai-c u-g-10 u-fwr u-mt-10">
                  <b className="u-fs-13">👁️ ASÍ SALE LA CONSTANCIA</b>
                  {(f.plantilla_propia || '').trim() && !editTexto && <span className="warn small u-tt-n">con texto propio de esta solicitud</span>}
                  <button type="button" className="btn-ghost u-fs-12" onClick={() => setEditTexto(x => !x)}>
                    {editTexto ? '✓ Listo' : '✏️ Editar el texto de esta constancia'}
                  </button>
                </div>
                {/* EL TEXTO DE ESTA SOLA CONSTANCIA (sql/143, 12 oct): se edita aquí, mirando
                    la vista previa de abajo. La plantilla del proyecto no se toca. */}
                {editTexto && (() => {
                  const base = proyecto?.expense_template || DEFAULT_GASTO_TEMPLATE
                  const firmada = editId && (filaEdit => filaEdit && (filaEdit.requester_signed_at || filaEdit.approved_at))(list.find(g => g.id === editId))
                  return (
                    <div className="sg-texto">
                      <p className="muted small u-tt-n u-m-006">
                        Cambia solo <b>esta</b> constancia; la plantilla del proyecto queda igual. Lo que está entre <code>{'{{ }}'}</code> se llena
                        solo con los datos de la solicitud (nombre, DNI, monto…): puedes moverlo, pero no lo borres.
                        {firmada && <b className="warn"> Esta solicitud ya tiene firmas: al guardarla con otro texto hay que volver a firmarla.</b>}
                      </p>
                      <textarea rows={11} value={(f.plantilla_propia || '').trim() ? f.plantilla_propia : base} spellCheck="false"
                        data-ayuda="Texto solo de esta constancia; la plantilla del proyecto no cambia. Lo que va entre {{ }} se llena con los datos de la solicitud: puedes moverlo, pero no lo borres."
                        onChange={e => setF(x => ({ ...x, plantilla_propia: e.target.value === base ? '' : e.target.value }))} />
                      <div className="sg-vars">
                        {[['RECEPTOR', 'quien recibe'], ['RECEPTOR_DNI', 'su DNI'], ['REMITENTE', 'quien entrega'], ['REMITENTE_DNI', 'su DNI'],
                          ['MONTO', 'monto'], ['MONTO_LETRAS', 'monto en letras'], ['MOTIVO', 'motivo'], ['FECHA_LETRAS', 'fecha'],
                          ['PROYECTO', 'proyecto'], ['DESCUENTO', 'se descuenta de'], ['TABLA_DETALLE', 'tabla del detalle']].map(([v, t]) => (
                          <span key={v}><code>{'{{' + v + '}}'}</code> {t}</span>
                        ))}
                      </div>
                      {(f.plantilla_propia || '').trim() && (
                        <button type="button" className="link-btn small" onClick={() => setF(x => ({ ...x, plantilla_propia: '' }))}>
                          ↺ volver al texto del proyecto
                        </button>
                      )}
                      {puedeCorregir && (
                        <button type="button" className="link-btn small" style={{ marginLeft: 12 }} onClick={() => { setTplOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
                          cambiar la plantilla del proyecto (para TODAS las solicitudes)
                        </button>
                      )}
                    </div>
                  )
                })()}
                <div className="print-area contract"
                  style={{ background: '#fff', color: '#111', padding: '20px 22px', borderRadius: 8, marginTop: 6, maxHeight: 460, overflow: 'auto' }}>
                  <p className="small u-ta-r"><b>SOLICITUD N. {numeroDe(editId ? (list.find(g => g.id === editId) || {}) : {})}</b></p>
                  {constanciaDe({
                    ...f,
                    sender: entrega || f.sender,
                    sender_dni: dniEntrega,
                    amount: Number(f.amount || 0),
                    issue_date: f.issue_date || hoy(),
                    request_number: editId ? (list.find(g => g.id === editId)?.request_number ?? null) : null,
                  }, { conFirmas: true })}
                  {/* las dos firmas, como salen al imprimir (ahí van con la firma y el código) */}
                  <table className="ctable firmas"><tbody><tr>
                    <td style={{ textAlign: 'center', paddingTop: '4.5em', width: '50%' }}>
                      ______________________________<br /><b>RECEPTOR</b><br />{(izqPapel ? f.recipient : quienPide) || f.recipient || ''}
                      {f.recipient_dni ? <><br />DNI: {f.recipient_dni}</> : null}
                    </td>
                    <td style={{ textAlign: 'center', paddingTop: '4.5em', width: '50%' }}>
                      ______________________________<br /><b>REMITENTE</b><br />{entrega}
                      {dniEntrega ? <><br />DNI: {dniEntrega}</> : null}
                    </td>
                  </tr></tbody></table>
                </div>
                <p className="muted small u-tt-n u-mt-4">
                  Las firmas y sus códigos aparecen al imprimirla, cuando ya esté firmada.
                </p>
                {/* ANEXOS (sql/234): opcionales; se suben al registrar (necesitan el gasto
                    ya creado). Los que ya tiene una solicitud se manejan con 📎 en la lista. */}
                {hay234 && (
                  <div className="sg-texto u-mt-12">
                    <b className="u-fs-13">📎 ANEXOS <span className="muted small" style={{ textTransform: 'none', fontWeight: 400 }}>(opcional: fotos, boletas, cotizaciones… no cambian las firmas)</span></b>
                    {editId && anexosDe(list.find(g => g.id === editId)).length > 0 && (
                      <p className="muted small" style={{ textTransform: 'none', margin: '4px 0' }}>
                        Ya tiene {anexosDe(list.find(g => g.id === editId)).length} anexo(s): se ven y se quitan con 📎 en la lista. Los de aquí se agregan a esos.
                      </p>
                    )}
                    {anexosNuevos.map((a, i) => (
                      <div className="u-d-f u-g-8 u-ai-c u-mt-6" key={i}>
                        <span className="small" style={{ textTransform: 'none', minWidth: 0, flex: '0 1 40%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={a.file.name}>{i + 1}. {a.file.name}</span>
                        <input className="u-f1 u-tt-n" value={a.nota} placeholder="nota (opcional): de qué es" maxLength={140}
                          data-ayuda="Nota opcional de este anexo: de qué es (ej. cotización de la excavadora). Hasta 140 letras; se guarda junto al archivo."
                          onChange={e => setAnexosNuevos(xs => xs.map((x, j) => j === i ? { ...x, nota: e.target.value } : x))} />
                        <button type="button" className="btn-ghost" title="Sacar este archivo" onClick={() => setAnexosNuevos(xs => xs.filter((_, j) => j !== i))}>✕</button>
                      </div>
                    ))}
                    <label className="upload-btn u-mt-8 u-d-ib u-cp"
                      data-ayuda="Agrega archivos de respaldo (fotos, PDF, Word o Excel; puedes elegir varios). Se suben al registrar la solicitud y no cambian las firmas.">
                      + {anexosNuevos.length ? 'Otro anexo' : 'Agregar anexo'}
                      <input type="file" accept="image/*,.pdf,.docx,.doc,.xlsx" multiple hidden
                        onChange={e => { const fs = [...e.target.files]; e.target.value = ''; setAnexosNuevos(xs => [...xs, ...fs.map(file => ({ file, nota: '' }))]) }} />
                    </label>
                  </div>
                )}
              </div>
            )
          })()}

          {/* CONSORCIO GENERAL: una sola pantalla, siempre el mismo formato (7 dic 2026) */}
          {enConsorcio && (() => {
            const entrega = sociaFija?.full_name || f.sender || ''
            const dniEntrega = sociaFija?.dni || f.sender_dni || ''
            const g = { ...f, sender: entrega, sender_dni: dniEntrega, amount: Number(f.amount || 0), issue_date: f.issue_date || hoy(),
              detail: detalleConsorcio(f), request_number: editId ? (list.find(x => x.id === editId)?.request_number ?? null) : null }
            return (
              <div className="sg-paso">
                <p className="sg-preg">Adelanto a cuenta de utilidades</p>
                <div className="form-grid">
                  <label>¿Quién recibe el dinero? <span className="muted small u-tt-n">(firma la constancia con su código)</span>
                    <select value={f.requester_id || ''}
                      data-ayuda="Elige al usuario que recibe el adelanto: firma la constancia con su código. Su nombre y DNI salen como RECEPTOR; si no tiene DNI, cárgalo en Usuarios."
                      onChange={e => {
                      const p = firmantes.find(x => x.id === e.target.value)
                      setFaltaPaso('')
                      setF(x => ({ ...x, requester_id: e.target.value, recipient: p ? nombreCompleto(p) : '', recipient_dni: p?.dni || '' }))
                    }}>
                      <option value="">- elegir -</option>
                      {firmantes.map(p => <option key={p.id} value={p.id}>{nombreCompleto(p)}{p.dni ? ' · DNI ' + p.dni : ' — SIN DNI (cargarlo en Usuarios)'}</option>)}
                    </select>
                  </label>
                  <label>¿A cuenta de quién? <span className="muted small u-tt-n">(opcional: el socio al que se le descuenta)</span>
                    <input list="personas-gasto" value={f.favor || ''} placeholder="ROYER ALEXANDER PULGAR MAIZ"
                      data-ayuda="Opcional: el socio a cuya cuenta se descuenta el adelanto. Al escribirlo, el concepto se rehace solo con su nombre entre paréntesis."
                      onChange={e => { const v = e.target.value; setFaltaPaso(''); setF(x => ({ ...x, favor: v, description: conceptoDe(v) })) }} />
                  </label>
                  <label>Monto S/
                    <input type="number" step="0.01" min="0" value={f.amount || ''} placeholder="3000.00"
                      data-ayuda="Monto del adelanto en soles, sin S/ (ej. 3000.00). Sale en la constancia y en su tabla del detalle."
                      onChange={e => { setFaltaPaso(''); setF(x => ({ ...x, amount: e.target.value })) }} />
                  </label>
                  <label>Fecha
                    <input type="date" value={f.issue_date || ''} onChange={e => { setFaltaPaso(''); setF(x => ({ ...x, issue_date: e.target.value })) }}
                      data-ayuda="Fecha del adelanto. Sale en la constancia y en la fila de su tabla del detalle." />
                  </label>
                  <label>¿Cómo se paga?
                    <select value={f.payment_method || ''} onChange={e => setF(x => ({ ...x, payment_method: e.target.value }))}
                      data-ayuda="Cómo se entrega el adelanto: efectivo, transferencia, depósito o Yape.">
                      <option value="">EFECTIVO</option>
                      {['TRANSFERENCIA', 'DEPOSITO', 'YAPE'].map(m => <option key={m}>{m}</option>)}
                    </select>
                  </label>
                  <label className="span2">Concepto <span className="muted small u-tt-n">(sale en la tabla de la constancia)</span>
                    <input value={f.description || ''} onChange={e => { setFaltaPaso(''); setF(x => ({ ...x, description: e.target.value })) }}
                      data-ayuda="De qué es el adelanto (mínimo 6 letras). Sale en la tabla de la constancia; por defecto: ADELANTO A CUENTA DE PARTICIPACIÓN EN UTILIDADES." />
                  </label>
                </div>
                <div className="sg-fija u-mt-8">
                  Entrega y aprueba: <b>{entrega || '⚠ el consorcio no tiene socia asignada'}</b>{dniEntrega ? ' · DNI ' + dniEntrega : ''}
                  <div className="muted small u-tt-n">Se descuenta de la próxima liquidación de utilidades de URBIS GROUP. No va a ningún proyecto ni a sus totales.</div>
                </div>
                <p className="u-fs-13 u-mt-10"><b>👁️ ASÍ SALE LA CONSTANCIA</b></p>
                <div className="print-area contract"
                  style={{ background: '#fff', color: '#111', padding: '20px 22px', borderRadius: 8, marginTop: 6, maxHeight: 460, overflow: 'auto' }}>
                  <p className="small u-ta-r"><b>SOLICITUD N. {numeroDe(editId ? (list.find(x => x.id === editId) || {}) : {})}</b></p>
                  {constanciaDe(g, { conFirmas: true })}
                  <table className="ctable firmas"><tbody><tr>
                    <td style={{ textAlign: 'center', paddingTop: '4.5em', width: '50%' }}>
                      ______________________________<br /><b>RECEPTOR</b><br />{f.recipient || ''}
                      {f.recipient_dni ? <><br />DNI: {f.recipient_dni}</> : null}
                    </td>
                    <td style={{ textAlign: 'center', paddingTop: '4.5em', width: '50%' }}>
                      ______________________________<br /><b>REMITENTE</b><br />{entrega}
                      {dniEntrega ? <><br />DNI: {dniEntrega}</> : null}
                    </td>
                  </tr></tbody></table>
                </div>
              </div>
            )
          })()}

          <datalist id="personas-gasto">
            {opcionesPersonas.map(([n, d]) => <option key={n} value={n}>{d ? 'DNI ' + d : ''}</option>)}
          </datalist>
          {faltaPaso && <p className="error u-tt-n u-m-1000">{faltaPaso}</p>}
          <div className="sg-botones">
            {!enConsorcio && paso > 1 && <button type="button" className="btn-ghost" onClick={() => { setPaso(paso - 1); setFaltaPaso('') }}>← Atrás</button>}
            {!enConsorcio && paso < 4
              ? <button className="btn-primary">Siguiente →</button>
              : <button className="btn-primary" disabled={busy}>{busy ? 'Guardando...' : (editId ? 'Guardar cambios' : 'Registrar solicitud')}</button>}
            <button type="button" className="btn-ghost u-ml-a" onClick={() => setShow(false)} disabled={busy}>Cancelar</button>
          </div>
        </form>
      )}

      {/* LO QUE TE TOCA, arriba y con su botón: antes había que buscar la fila en
          la tabla y correrla hasta la última columna. */}
      {pendientesMias.length > 0 && (
        <div className="glass form-card u-mxw-n">
          <p className="u-m-008"><b>✍ TE TOCA ({pendientesMias.length})</b></p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: esCelular ? 14 : 8 }}>
            {pendientesMias.slice(0, verTodoToca ? undefined : 3).map(({ g, modo }) => (
              <div key={g.id} style={{ display: 'flex', gap: esCelular ? 6 : 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ minWidth: 90 }}>{numeroDe(g)}</b>
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{soles(g.amount)}</b>
                <span className="muted small" style={{ textTransform: 'none', flexBasis: esCelular ? '100%' : undefined }}>
                  {g.recipient || '—'} · {(g.description || g.type || '').slice(0, 60)}
                </span>
                <button className="btn-primary"
                  style={esCelular ? { width: '100%', padding: '.8rem' } : { fontSize: 12, marginLeft: 'auto', whiteSpace: 'nowrap' }}
                  onClick={() => modo === 'pagar' ? setPagar(g) : setAprobar({ g, modo })}>
                  {modo === 'solicitar' ? '✍ Firmar' : modo === 'pagar' ? (g.voucher_url ? '✔ Confirmar pago' : '💸 Subir comprobante de pago') : '✍ Revisar y firmar'}
                </button>
              </div>
            ))}
            {pendientesMias.length > 3 && <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setVerTodoToca(v => !v)}>{verTodoToca ? 'Ver menos' : 'Ver los ' + pendientesMias.length}</button>}
          </div>
        </div>
      )}

      {/* FIRMAS EN PAPEL (sql/183): las hojas que hay que imprimir, hacer firmar a mano y
          subir. La foto subida pone la firma. */}
      {puedeSubirHoja && hojasPorSubir.length > 0 && (
        <div className="glass form-card u-mxw-n">
          <p className="u-m-008"><b>📄 HOJAS FIRMADAS POR SUBIR ({hojasPorSubir.length})</b>
            <span className="muted small u-tt-n"> — se imprimen, se firman a mano y se sube la foto: eso cuenta como la firma</span></p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: esCelular ? 14 : 8 }}>
            {hojasPorSubir.slice(0, 8).map(g => (
              <div key={g.id} style={{ display: 'flex', gap: esCelular ? 6 : 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ minWidth: 90 }}>{numeroDe(g)}</b>
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{soles(g.amount)}</b>
                <span className="muted small" style={{ textTransform: 'none', flexBasis: esCelular ? '100%' : undefined }}>
                  firma a mano: {firmasEnPapelFaltan(g).map(l => l === 'solicitud' ? g.recipient : g.sender).filter(Boolean).join(' y ') || '—'} · {(g.description || g.type || '').slice(0, 50)}
                </span>
                <span style={{ marginLeft: esCelular ? 0 : 'auto', display: 'flex', gap: 6, width: esCelular ? '100%' : undefined }}>
                  <button className="btn-ghost" style={{ fontSize: 12, flex: esCelular ? 1 : undefined }} onClick={() => setPrt(g)}>🖨 Imprimir</button>
                  <button className="btn-primary" style={{ fontSize: 12, whiteSpace: 'nowrap', flex: esCelular ? 1 : undefined }} onClick={() => setHoja(g)}>📄 Subir hoja firmada</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* En el celular cada gasto es una TARJETA: la tabla de 11 columnas obligaba
          a correr la pantalla de costado y los botones no se alcanzaban.
          Mientras carga el proyecto: la silueta de la tabla (fase 3), no una lista vacía. */}
      {cargandoGastos ? <SiluetaTabla filas={8} columnas={esCelular ? 3 : 8} /> : esCelular ? (
        <div className="gastos-cards">
          {filtrada.length === 0 && <p className="muted u-p-12">No hay gastos con estos filtros.</p>}
          {pag.pagina.map(tarjetaGasto)}
        </div>
      ) : (
      <div className="glass table-wrap">
        <table>
          <thead><tr><th>N&#176;</th><th>Fecha</th><th>Estado</th><th>Firma / pago</th><th>Tipo</th><th>Descripción</th><th>Receptor</th><th>Monto</th><th>Constancia</th><th>RH/Factura</th><th>{hay125 ? 'Vouchers (gasto / reposición)' : 'Comprobante de pago'}</th><th></th></tr></thead>
          <tbody>
            {pag.pagina.map(g => (
              <tr key={g.id}>
                <td>{abrirFicha(g)}</td>
                <td>{g.issue_date || g.reception_date || '-'}</td>
                <td>{estadoDe(g)}</td>
                {/* La firma va ADELANTE: antes estaba en la última columna y había
                    que barrer toda la tabla a la derecha para llegar al botón. */}
                <td>{accionesFirma(g, false)}</td>
                <td>{g.type}</td>
                {/* de qué es el gasto, a la vista: buscarlo sin abrir la constancia (23 dic) */}
                <td className="gasto-desc" title={[g.description, g.detail].filter(Boolean).join('\n\n')}><span>{g.description || '-'}</span></td>
                <td>{g.recipient || '-'}</td>
                <td>{soles(g.amount)}</td>
                <td>{docConstancia(g)}<div>{chipAnexos(g)}</div></td>
                <td><UpBtn g={g} campo="receipt_url" carpeta="rh" label="subir" alerta={g.status === 'confirmado' && !g.receipt_url} /></td>
                <td>{docVouchers(g)}</td>
                {/* los botones de firma viven en la columna "Firma", adelante:
                    acá quedan las acciones de oficina */}
                <td>{accionesOficina(g)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      <Paginador {...pag} />

      {ficha && <FichaGasto g={ficha} proyecto={proyecto} onCerrar={() => setFicha(null)}
        onImprimir={ficha.voucher_grupo ? undefined : g => { setFicha(null); setPrt(list.find(x => x.id === g.id) || g) }} />}

      {emitirFact && proyecto && (
        <EmitirFacturaGasto gasto={emitirFact} proyecto={proyecto} emisores={emisores}
          candidatos={list.filter(x => gastoFacturable(x, facturas))}
          onListo={() => { load() }}
          onCerrar={() => { setEmitirFact(null); load() }} />
      )}
      {verFact && <ComprobanteDetalle comprobante={verFact} onCerrar={() => { setVerFact(null); load(); cargarFacturas() }} onCambio={() => cargarFacturas()} />}

      {directoOpen && proyecto && (
        <GastoDirecto proyecto={proyecto} opcionesPersonas={opcionesPersonas}
          onCerrar={() => setDirectoOpen(false)}
          onHecho={t => { setDirectoOpen(false); setMsg({ ok: true, t }); load() }} />
      )}
      {corrDirecto && (
        <CorregirGastoDirecto gasto={corrDirecto} opcionesPersonas={opcionesPersonas} profile={profile}
          onCerrar={() => setCorrDirecto(null)}
          onHecho={t => { setCorrDirecto(null); setMsg({ ok: true, t }); load() }} />
      )}

      {prtLote && (
        <div className="modal-bg" onClick={() => setPrtLote(null)}>
          <div className="glass modal print-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-head no-print">
              <h2>{prtLote.lista.length === 1 ? 'Constancia' : prtLote.lista.length + ' constancias (una por hoja)'}</h2>
              <button className="btn-primary" onClick={() => window.print()}>Imprimir / PDF</button>
              <button className="btn-ghost" onClick={() => setPrtLote(null)}>&#10005;</button>
            </div>
            <div className="print-area">
              {prtLote.lista.map(g => (
                <div key={g.id} className="contract hoja-gasto">
                  <HojaConstancia g={g} proyecto={proyecto} verif={prtLote.verifs[g.id]} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {prt && (
          <div className="modal-bg" onClick={() => setPrt(null)}>
            <div className="glass modal print-modal" onClick={e => e.stopPropagation()}>
              <div className="modal-head no-print">
                <h2>Constancia — {prt.recipient}</h2>
                <button className="btn-primary" onClick={() => window.print()}>Imprimir / PDF</button>
                <button className="btn-ghost" onClick={() => setPrt(null)}>&#10005;</button>
              </div>
              <div className="print-area contract">
                <HojaConstancia g={prt} proyecto={proyecto} verif={verif} />
              </div>
            </div>
          </div>
      )}

      {aprobar && (
        <AprobarGasto gasto={aprobar.g} modo={aprobar.modo} proyecto={proyecto} profile={profile} firmaUrl={tengoFirma}
          onCerrar={() => setAprobar(null)}
          onHecho={t => { setAprobar(null); setMsg({ ok: true, t }); load() }}
          onPedirFirma={() => { setAprobar(null); setCambiarFirma(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
      )}

      {pagar && (
        <RegistrarPago gasto={pagar} proyecto={proyecto} urlInicial={pagar.voucher_url || null}
          onCerrar={() => setPagar(null)}
          onHecho={t => { setPagar(null); setMsg({ ok: true, t }); load() }} />
      )}

      {hoja && (
        <SubirHojaFirmada gasto={hoja} onCerrar={() => setHoja(null)}
          onImprimir={g => { setHoja(null); setPrt(g) }}
          onHecho={t => { setHoja(null); setMsg({ ok: true, t }); load() }} />
      )}

      {formaFirma && (
        <CambiarFirma gasto={formaFirma} proyecto={proyecto} opcionesPersonas={opcionesPersonas}
          onCerrar={() => setFormaFirma(null)}
          onHecho={t => { setFormaFirma(null); setMsg({ ok: true, t }); load() }} />
      )}

      {reponer && (
        <ReponerGasto pidOp={pidOp} gastos={list} inicial={reponer} opcionesPersonas={opcionesPersonas}
          onCerrar={() => setReponer(null)}
          onHecho={t => { setReponer(null); setMsg({ ok: true, t }); load() }} />
      )}

      {/* ANEXOS (sql/234): se busca el gasto en la lista recargada, así se ve lo recién subido */}
      {anexosId && list.find(x => x.id === anexosId) && (
        <AnexosGasto g={list.find(x => x.id === anexosId)} numero={numeroDe(list.find(x => x.id === anexosId))}
          puedeAgregar={puedeAnexar} puedeQuitarTodo={esJefe} miId={profile?.id}
          onCerrar={() => setAnexosId(null)} onCambio={load} />
      )}

      {verDoc && (
        <div className="modal-bg" onClick={() => setVerDoc(null)}>
          <div className="glass modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 900, width: '95%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-head">
              <b>{String(verDoc.titulo || 'documento').toUpperCase()}</b>
              <a href={verDoc.url} target="_blank" rel="noreferrer" className="muted small">abrir aparte ↗</a>
              <button className="btn-ghost" onClick={() => setVerDoc(null)}>&#10005;</button>
            </div>
            <VisorDoc url={verDoc.url} titulo={verDoc.titulo} alto={560} />
          </div>
        </div>
      )}
    </>
  )
}
