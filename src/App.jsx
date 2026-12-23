import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import Layout from './components/Layout'
import FotoObligatoria from './components/FotoObligatoria'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Reset from './pages/Reset'
import { SITIO_PUBLICO } from './lib/sitios'

// Cada pantalla se baja recien cuando se abre. Antes el celular bajaba 1,3 MB
// de JavaScript de golpe al entrar, con pantallas que la secretaria nunca usa
// (bot, marketing, migracion). Si se publica una version nueva con la pestaña
// abierta, main.jsx recarga sola (vite:preloadError).
const Inicio = lazy(() => import('./pages/Inicio'))
const Lots = lazy(() => import('./pages/Lots'))
const FichaLote = lazy(() => import('./pages/FichaLote'))
const Payments = lazy(() => import('./pages/Payments'))
const Clients = lazy(() => import('./pages/Clients'))
const Expenses = lazy(() => import('./pages/Expenses'))
const FacturasGastos = lazy(() => import('./pages/FacturasGastos'))
const Bitacora = lazy(() => import('./pages/Bitacora'))
const Users = lazy(() => import('./pages/Users'))
const Projects = lazy(() => import('./pages/Projects'))
// ventas y contratos: una sola pantalla para las rutas /ventas y /contratos (1 oct 2026)
const Contracts = lazy(() => import('./pages/Contracts'))
const Campanas = lazy(() => import('./pages/Campanas'))
const Whatsapp = lazy(() => import('./pages/Whatsapp'))
const TestBot = lazy(() => import('./pages/TestBot'))
const CobranzaIA = lazy(() => import('./pages/CobranzaIA'))
const AvisosClientes = lazy(() => import('./pages/AvisosClientes'))
const VentasIA = lazy(() => import('./pages/VentasIA'))
const UsoIA = lazy(() => import('./pages/UsoIA'))
const Secretarias = lazy(() => import('./pages/Secretarias'))
const Visitas = lazy(() => import('./pages/Visitas'))
const Commissions = lazy(() => import('./pages/Commissions'))
const Corretaje = lazy(() => import('./pages/Corretaje'))
const Migracion = lazy(() => import('./pages/Migracion'))
const Conciliacion = lazy(() => import('./pages/Conciliacion'))
const Comprobantes = lazy(() => import('./pages/Comprobantes'))
const Planilla = lazy(() => import('./pages/Planilla'))
const Facturacion = lazy(() => import('./pages/Facturacion'))
const GastosFacturacion = lazy(() => import('./pages/GastosFacturacion'))
const Cartas = lazy(() => import('./pages/Cartas'))
const Reclamos = lazy(() => import('./pages/Reclamos'))
const VisitasWeb = lazy(() => import('./pages/VisitasWeb'))
const Deudores = lazy(() => import('./pages/Deudores'))
const Vendedor = lazy(() => import('./pages/Vendedor'))
const Prospectos = lazy(() => import('./pages/Prospectos'))
const ListaEspera = lazy(() => import('./pages/ListaEspera'))
const Instituciones = lazy(() => import('./pages/Instituciones'))
const MetasAsesores = lazy(() => import('./pages/MetasAsesores'))
const ResultadosCanal = lazy(() => import('./pages/ResultadosCanal'))
const ReporteSemanal = lazy(() => import('./pages/ReporteSemanal'))
const Precios = lazy(() => import('./pages/Precios'))
const ListaPrecios = lazy(() => import('./pages/ListaPrecios'))
const EntrarVendedor = lazy(() => import('./pages/EntrarVendedor'))
const InicioVendedor = lazy(() => import('./pages/InicioVendedor'))
const RegistroVendedor = lazy(() => import('./pages/RegistroVendedor'))
const EquipoVentas = lazy(() => import('./pages/EquipoVentas'))
const Publico = lazy(() => import('./pages/Publico'))
const Landing = lazy(() => import('./pages/Landing'))
const ComprobantePublico = lazy(() => import('./pages/ComprobantePublico'))
const LibroReclamaciones = lazy(() => import('./pages/LibroReclamaciones'))

const Cargando = () => <div className="center-screen">Cargando…</div>

function Protected({ children }) {
  const { session, loading } = useAuth()
  if (loading) return <Cargando />
  if (!session) return <Navigate to="/login" replace />
  // sin foto en su perfil nadie pasa al panel (22 dic)
  return <FotoObligatoria>{children}</FotoObligatoria>
}

// el VENDEDOR (rol asesor o Modo vendedor) entra a su inicio (22 dic; no ve el Dashboard) y la
// SECRETARIA a "Hoy": el buscador y lo urgente del dia (decision del 24 sep).
// Ella llega al Dashboard por /dashboard, desde el menu.
function Home() {
  const { role } = useAuth()
  if (role === 'asesor') return <Navigate to="/inicio-vendedor" replace />
  if (role === 'secretary') return <Navigate to="/hoy" replace />
  // la secretaria de la otra empresa: solo sube boletas y facturas (sql/134)
  if (role === 'facturacion') return <Navigate to="/facturacion" replace />
  return <Dashboard />
}

// PANTALLAS VEDADAS A UN ROL: no se abren ni escribiendo la dirección a mano (el
// menú ya no las muestra). A quien no le toca se le devuelve al inicio, igual
// que al asesor que pide el Dashboard. `para` recibe lo que da useAuth() y dice
// quién NO pasa, así sirve para otro rol el día que haga falta.
// El perfil llega un instante después que la sesión: hasta saber el rol no se
// dibuja la pantalla (ni se baja su código).
function Vedada({ para, children }) {
  const auth = useAuth()
  if (!auth.role) return <p className="muted" style={{ padding: '1rem 0' }}>Cargando…</p>
  return para(auth) ? <Navigate to="/" replace /> : children
}
// El OPERADOR trabaja como el superusuario, pero la administración no es suya:
// usuarios, bitácora, corretaje, campañas, agentes IA y la consola del bot.
const operador = a => a.esOperador
// Cobranza IA la abre un permiso por persona (sql/76), no el rol: el operador
// solo entra si el superusuario lo marcó como responsable de cobranza.
const operadorSinCobranza = a => a.esOperador && !(a.profile?.permisos || []).includes('cobranza')

// Con dominio propio la web pública se publica aparte (lib/sitios.js): el panel
// no la dibuja y manda al visitante allá. Solo se queda la vista previa de una
// landing, que necesita la sesión del panel para leer el borrador.
function AlSitioPublico() {
  const { pathname, search, hash } = useLocation()
  useEffect(() => { window.location.replace(SITIO_PUBLICO + pathname + search + hash) }, [pathname, search, hash])
  return <div className="center-screen">Abriendo…</div>
}

function VistaPreviaLanding() {
  const { session, loading } = useAuth()
  if (loading) return <Cargando />
  return session ? <Landing /> : <AlSitioPublico />
}

export default function App() {
  return (
    // las pantallas del panel tienen su propio "Cargando" dentro del Layout (el
    // menu no parpadea); este cubre las publicas
    <Suspense fallback={<Cargando />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/reset" element={<Reset />} />
        {/* la entrada de los vendedores: celular + clave (12 nov) */}
        <Route path="/vendedores" element={<EntrarVendedor />} />
        {/* a donde manda el QR de la oficina: el vendedor se registra y espera aprobación (sql/284) */}
        <Route path="/vendedores/registro" element={<RegistroVendedor />} />
        <Route path="/propiedades" element={SITIO_PUBLICO ? <AlSitioPublico /> : <Publico />} />
        <Route path="/propiedades/:ref" element={SITIO_PUBLICO ? <AlSitioPublico /> : <Publico />} />
        <Route path="/p/:slug" element={SITIO_PUBLICO ? <VistaPreviaLanding /> : <Landing />} />
        <Route path="/c/:token" element={SITIO_PUBLICO ? <AlSitioPublico /> : <ComprobantePublico />} />
        {/* el libro de reclamaciones vive en la web pública (src/publico.jsx) */}
        <Route path="/libro-de-reclamaciones" element={SITIO_PUBLICO ? <AlSitioPublico /> : <LibroReclamaciones />} />
        <Route path="/libro-de-reclamaciones/:token" element={SITIO_PUBLICO ? <AlSitioPublico /> : <LibroReclamaciones />} />
        <Route path="/" element={<Protected><Layout /></Protected>}>
          <Route index element={<Home />} />
          <Route path="hoy" element={<Inicio />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="whatsapp" element={<Whatsapp />} />
          <Route path="probar-bot" element={<Vedada para={operador}><TestBot /></Vedada>} />
          <Route path="cobranza-ia" element={<Vedada para={operadorSinCobranza}><CobranzaIA /></Vedada>} />
          {/* quién recibe avisos de cobranza y qué le toca (sql/159): mismo permiso que Cobranza IA */}
          <Route path="avisos-clientes" element={<Vedada para={operadorSinCobranza}><AvisosClientes /></Vedada>} />
          <Route path="ventas-ia" element={<Vedada para={operador}><VentasIA /></Vedada>} />
          {/* cada llamada a Claude con su costo (sql/205): solo el superusuario */}
          <Route path="uso-ia" element={<Vedada para={a => !a.esSuper}><UsoIA /></Vedada>} />
          <Route path="corretaje" element={<Vedada para={operador}><Corretaje /></Vedada>} />
          {/* libro de reclamaciones de la web (sql/230): solo admin y superusuario */}
          <Route path="reclamos" element={<Vedada para={a => !['admin', 'superuser'].includes(a.role)}><Reclamos /></Vedada>} />
          {/* contador de visitas de la web pública (sql/231): solo admin y superusuario */}
          <Route path="visitas-web" element={<Vedada para={a => !['admin', 'superuser'].includes(a.role)}><VisitasWeb /></Vedada>} />
          <Route path="campanas" element={<Vedada para={operador}><Campanas /></Vedada>} />
          <Route path="secretarias" element={<Secretarias />} />
          <Route path="visitas" element={<Visitas />} />
          <Route path="lotes" element={<Lots />} />
          {/* precios, iniciales y cuotas de cada lote para cotizar (sql/181): también el asesor */}
          <Route path="vendedor" element={<Vendedor />} />
          {/* seguimiento de leads: el vendedor ve solo los suyos, el equipo todos (sql/190) */}
          {/* el inicio del vendedor: su meta, a quién llamar y qué lotes ofrecer (22 dic) */}
          <Route path="inicio-vendedor" element={<Vedada para={a => a.role !== 'asesor'}><InicioVendedor /></Vedada>} />
          <Route path="prospectos" element={<Vedada para={a => ['socio', 'facturacion'].includes(a.role)}><Prospectos /></Vedada>} />
          <Route path="lista-espera" element={<Vedada para={a => ['socio', 'facturacion', 'asesor'].includes(a.role)}><ListaEspera /></Vedada>} />
          <Route path="instituciones" element={<Vedada para={a => !['superuser', 'admin', 'operador', 'secretary', 'manager'].includes(a.role)}><Instituciones /></Vedada>} />
          <Route path="metas-asesores" element={<Vedada para={a => !['superuser', 'admin', 'operador', 'manager', 'asesor'].includes(a.role)}><MetasAsesores /></Vedada>} />
          <Route path="resultados-canal" element={<Vedada para={a => !['superuser', 'admin', 'operador', 'manager'].includes(a.role)}><ResultadosCanal /></Vedada>} />
          <Route path="reporte-semanal" element={<Vedada para={a => !['superuser', 'admin', 'manager'].includes(a.role)}><ReporteSemanal /></Vedada>} />
          {/* 3.1 (sql/255): precios, bonos e inventario; la lista para asesores la ve todo el equipo */}
          <Route path="precios" element={<Vedada para={a => !['superuser', 'admin', 'operador', 'manager', 'socio'].includes(a.role)}><Precios /></Vedada>} />
          <Route path="lista-precios" element={<Vedada para={a => a.role === 'facturacion'}><ListaPrecios /></Vedada>} />
          {/* alta de vendedores en un paso: nombre + celular (12 nov): solo el superusuario */}
          <Route path="equipo-ventas" element={<Vedada para={a => !a.esSuper}><EquipoVentas /></Vedada>} />
          <Route path="conciliacion" element={<Vedada para={a => !a.puedeCorregir}><Conciliacion /></Vedada>} />
          <Route path="lotes/:id" element={<FichaLote />} />
          <Route path="ventas" element={<Contracts />} />
          <Route path="pagos" element={<Payments />} />
          <Route path="comprobantes" element={<Comprobantes />} />
          <Route path="clientes" element={<Clients />} />
          <Route path="gastos" element={<Expenses />} />
          {/* las facturas que Victor y Alex emiten por gastos (sql/233): admin, superusuario y operador */}
          <Route path="facturas-gastos" element={<Vedada para={a => !a.esJefe}><FacturasGastos /></Vedada>} />
          <Route path="facturacion" element={<Vedada para={a => a.role !== 'facturacion' && !a.esSuper}><Facturacion /></Vedada>} />
          <Route path="facturacion/gastos" element={<Vedada para={a => a.role !== 'facturacion' && !a.esSuper}><GastosFacturacion /></Vedada>} />
          {/* cartas de cobranza (sql/155): facturación las ve en su propia dirección */}
          <Route path="facturacion/cartas" element={<Vedada para={a => a.role !== 'facturacion' && !a.esSuper}><Cartas /></Vedada>} />
          {/* lotes con deuda + informe Excel de cuotas vencidas (sql/156) */}
          <Route path="facturacion/deudores" element={<Vedada para={a => a.role !== 'facturacion' && !a.esSuper}><Deudores /></Vedada>} />
          <Route path="cartas" element={<Vedada para={a => a.role === 'asesor'}><Cartas /></Vedada>} />
          <Route path="planilla" element={<Vedada para={a => !a.esSuper && !(a.profile?.permisos || []).includes('planilla')}><Planilla /></Vedada>} />
          <Route path="contratos" element={<Contracts />} />
          <Route path="comisiones" element={<Commissions />} />
          <Route path="proyectos" element={<Projects />} />
          <Route path="usuarios" element={<Vedada para={operador}><Users /></Vedada>} />
          <Route path="bitacora" element={<Vedada para={operador}><Bitacora /></Vedada>} />
          <Route path="migracion" element={<Migracion />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
