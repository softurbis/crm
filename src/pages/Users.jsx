import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { subirRuta } from '../lib/archivos'
import { useMsg, faceOn, faceImg, setFaceOn, setFaceImg, savedFx } from '../lib/saveFx'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from '../context/AuthContext'
import { avisar, confirmar, pedir } from '../lib/dialogos'
import { PANELS } from '../components/Layout'
import Avatar from '../components/Avatar'
import FirmaPad from '../components/FirmaPad'
import CampoDni, { dniValido } from '../components/CampoDni'

const signupClient = createClient(
  import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// Recorta la imagen a un cuadrado y la reduce a `max`px de lado, devolviéndola
// como dataURL JPEG. Así la "cara loca" pesa ~20-30 KB y entra holgada en
// localStorage (no se sube a ningún servidor).
function comprimirImagen(file, max = 256) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    const img = new Image()
    fr.onload = () => { img.src = fr.result }
    fr.onerror = reject
    img.onerror = reject
    img.onload = () => {
      const lado = Math.min(img.width, img.height)
      const sx = (img.width - lado) / 2, sy = (img.height - lado) / 2
      const c = document.createElement('canvas')
      c.width = c.height = max
      c.getContext('2d').drawImage(img, sx, sy, lado, lado, 0, 0, max, max)
      resolve(c.toDataURL('image/jpeg', 0.85))
    }
    fr.readAsDataURL(file)
  })
}

const ROLES = [
  ['superuser', 'SUPERUSUARIO (control total)'],
  ['operador', 'OPERADOR (trabaja como el superusuario, sin administración)'],   // el valor 'operador' tiene que existir en el enum de la base
  ['admin', 'ADMINISTRADOR (edita todo, sin usuarios)'],
  ['secretary', 'SECRETARIA (opera)'],
  ['manager', 'GERENCIA (solo ver)'],
  // el rol de la base se sigue llamando 'asesor' (sql/30); desde sql/190 ve SOLO lo suyo
  ['asesor', 'VENDEDOR (sus prospectos, sus chats y el panel de precios)'],
  ['socio', 'SOCIO (ve SOLO sus proyectos · aprueba gastos con firma)'],   // sql/73: sin proyectos asignados NO ve nada
  // 11 nov 2026: el rol de la base se sigue llamando 'facturacion' (sql/133-134, 145-147), pero en el
  // panel se llama SECRETARIA SOCIA: la secretaria de la socia lo sigue necesitando (se retiró y volvió el mismo día)
  ['facturacion', 'SECRETARIA SOCIA (otra empresa: ve pagos, vouchers y gastos de sus proyectos; sube boletas/facturas y el voucher de los pagos de la socia)'],
]

// la línea que explica al OPERADOR debajo del selector de rol (al crear y en su fila)
const AYUDA_OPERADOR = 'Trabaja como el superusuario —corrige, migra, edita— pero no ve Usuarios, Bitácora, Corretaje, Campañas ni la configuración de WhatsApp.'

// la burbuja del selector de rol (al crear y en su fila): qué puede hacer cada uno
const AYUDA_ROL = 'Elige qué puede hacer en el panel:\n· SUPERUSUARIO: todo.\n· OPERADOR: como el superusuario, sin Usuarios, Bitácora, Corretaje, Campañas ni WhatsApp.\n· ADMINISTRADOR: edita todo, sin usuarios.\n· SECRETARIA: opera el día a día.\n· GERENCIA: solo ve.\n· VENDEDOR: sus prospectos, sus chats y precios.\n· SOCIO: solo sus proyectos y firma gastos.\n· SECRETARIA SOCIA: pagos, vouchers y gastos de sus proyectos.'

// menu con el que nace un socio: ver, no operar. El superusuario lo ajusta en
// "Paneles visibles". WhatsApp y Seguimiento quedan fuera: son del equipo.
const SOCIO_PANELS = ['/lotes', '/ventas', '/pagos', '/gastos', '/contratos', '/comisiones', '/clientes']

// Campo chico CON botón (celulares, DNI): guardar al salir del casillero no se
// nota y uno se queda esperando un botón que no existe. También guarda con
// Enter, y cuando ya está guardado muestra ✓.
function CampoConBoton({ valor, placeholder, ayuda, onGuardar }) {
  const [v, setV] = useState(valor || '')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { setV(valor || '') }, [valor])
  const soloDig = s => String(s || '').replace(/\D/g, '')
  const cambio = soloDig(v) !== soloDig(valor)
  const guardar = async () => { setGuardando(true); await onGuardar(v); setGuardando(false) }
  return (
    <span className="u-d-if u-g-4 u-ai-c u-fwr">
      <input value={v} placeholder={placeholder} data-ayuda={ayuda} style={{ width: 170, fontSize: 11 }}
        onChange={e => setV(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); guardar() } }} />
      {cambio
        ? <button type="button" className="btn-act" style={{ fontSize: 10, padding: '2px 8px' }} disabled={guardando} onClick={guardar}>{guardando ? '…' : 'Guardar'}</button>
        : valor ? <span className="ok u-fs-11" title="Guardado">✓</span> : null}
    </span>
  )
}

export default function Users() {
  const { role, profile } = useAuth()
  const [users, setUsers] = useState([])
  const [projects, setProjects] = useState([])
  const [asig, setAsig] = useState([])
  const [msg, setMsg] = useMsg(null)
  const [nu, setNu] = useState({ role: 'secretary' })
  const [busy, setBusy] = useState(false)

  // --- efecto "cara loca" al guardar (solo tú; vive en localStorage de esta PC) ---
  const [caraOn, setCaraOn] = useState(faceOn())
  const [caraImg, setCaraImg] = useState(faceImg())
  async function subirCara(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) { setMsg({ ok: false, t: 'Elige una imagen (JPG o PNG).' }); return }
    try {
      const dataUrl = await comprimirImagen(file, 256)
      setFaceImg(dataUrl); setCaraImg(dataUrl)
      setFaceOn(true); setCaraOn(true)
      savedFx()   // vista previa inmediata
    } catch { setMsg({ ok: false, t: 'No se pudo leer la imagen.' }) }
  }
  function toggleCara() {
    if (!caraImg) { setMsg({ ok: false, t: 'Primero sube una foto para activar la cara.' }); return }
    const nuevo = !caraOn
    setFaceOn(nuevo); setCaraOn(nuevo)
    if (nuevo) savedFx()
  }
  function quitarCara() { setFaceImg(''); setCaraImg(''); setFaceOn(false); setCaraOn(false) }

  const [seguim, setSeguim] = useState([])
  const [segAcc, setSegAcc] = useState([])
  const [fichas, setFichas] = useState([])          // fichas de vendedor (advisors) y a qué usuario están enlazadas (sql/190)
  const [firmaDe, setFirmaDe] = useState(null)      // a quién se le está cargando la firma
  const [firmaGrande, setFirmaGrande] = useState(null)   // firma abierta en grande para revisarla
  async function load() {
    const [u, p, a, s, sa] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at'),
      supabase.from('projects').select('id, name'),
      supabase.from('project_assignments').select('*'),
      supabase.from('secretaries').select('*').order('full_name'),
      supabase.from('seguimiento_access').select('*'),
    ])
    setUsers(u.data || []); setProjects(p.data || []); setAsig(a.data || []); setSeguim(s.data || []); setSegAcc(sa.data || [])
    // aparte: si falta correr sql/190 la función no existe y el resto de la pantalla no se cae
    supabase.rpc('vendedores_lista').then(({ data, error }) => setFichas(error ? null : data || []))
  }

  // FICHA DE VENDEDOR (sql/190): el usuario con rol VENDEDOR se enlaza con su ficha de
  // comisiones y ventas. Los leads se le asignan a esa ficha; sin ella no ve ninguno.
  async function enlazarFicha(u, val) {
    if (!val) return
    let args = { p_uid: u.id, p_advisor: val }
    if (val === 'nueva') {
      const sugerido = (u.full_name || '').split(/\s+/).filter(Boolean).map(x => x[0]).join('').slice(0, 3).toUpperCase()
      const cod = await pedir('CÓDIGO CORTO para ' + (u.full_name || u.email) + '\n\nEs el que sale en Comisiones y al elegir el vendedor de una venta (ej. VM, AP).', { valor: sugerido, titulo: 'Crear su ficha de vendedor', obligatorio: true, ayudaMouse: 'Código corto del vendedor, ej. VM o AP; viene sugerido con sus iniciales. Sale en Comisiones y al elegir el vendedor de una venta.' })
      if (!cod) return
      args = { p_uid: u.id, p_codigo: cod }
    }
    const { error } = await supabase.rpc('vendedor_enlazar', args)
    setMsg(error ? { ok: false, t: /vendedor_enlazar|schema cache/i.test(error.message) ? 'FALTA CORRER sql/190 EN LA BASE.' : 'ERROR: ' + error.message }
      : { ok: true, t: 'FICHA DE VENDEDOR ENLAZADA A ' + (u.full_name || u.email) + '. Ya se le pueden asignar leads en Prospectos.' })
    load()
  }
  async function quitarFicha(u) {
    if (!await confirmar('¿Quitar el enlace de ' + (u.full_name || u.email) + ' con su ficha de vendedor?\n\nDeja de ver sus prospectos hasta que se vuelva a enlazar. La ficha, sus leads y sus comisiones no se borran.', { peligro: true, aceptar: 'Sí, quitar' })) return
    const { error } = await supabase.rpc('vendedor_enlazar', { p_uid: u.id })
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'ENLACE QUITADO' })
    load()
  }
  async function toggleSegAcc(u, sid, on) {
    if (on) await supabase.from('seguimiento_access').insert({ user_id: u.id, secretary_id: sid })
    else await supabase.from('seguimiento_access').delete().eq('user_id', u.id).eq('secretary_id', sid)
    load()
  }

  async function vincularSeguimiento(u, val) {
    if (!val) return
    if (val === 'nuevo') {
      const tel = await pedir('NÚMERO DE WHATSAPP de ' + (u.full_name || u.email) + ' para su seguimiento de actividades.\n\nFormato: 51 + número (ej. 51961234567):', { valor: '51', tipo: 'numero', ayudaMouse: 'Celular de WhatsApp con el 51 de Perú adelante, sin espacios ni +, ej. 51961234567. Si el número ya está en seguimiento, se vincula ese registro.' })
      if (!tel) return
      const dig = String(tel).replace(/\D/g, '')
      if (dig.length < 11) { avisar('Número inválido: debe incluir el 51 adelante.'); return }
      const tipo = u.role === 'manager' ? 'gerencia' : 'secretaria'
      // si el numero ya existe en seguimiento, vincular ese registro en vez de crear otro
      const { data: ya } = await supabase.from('secretaries').select('id, user_id, full_name').eq('phone', dig).maybeSingle()
      if (ya) {
        if (ya.user_id && ya.user_id !== u.id) { avisar('Ese número ya está vinculado a otro usuario (' + ya.full_name + '). Desvincúlalo primero.'); return }
        await supabase.from('secretaries').update({ user_id: u.id, tipo }).eq('id', ya.id)
        setMsg({ ok: true, t: 'NÚMERO EXISTENTE VINCULADO: +' + dig }); load(); return
      }
      const { error } = await supabase.from('secretaries').insert({ full_name: (u.full_name || u.email).toUpperCase(), phone: dig, tipo, user_id: u.id })
      if (error) { avisar('ERROR: ' + error.message); return }
      await supabase.from('whatsapp_numbers').upsert({ phone: dig, tipo: tipo === 'gerencia' ? 'gerencia' : 'secretaria', note: (u.full_name || '').toUpperCase() + ' (' + tipo.toUpperCase() + ')' })
      setMsg({ ok: true, t: 'SEGUIMIENTO CREADO Y VINCULADO: +' + dig })
    } else {
      await supabase.from('secretaries').update({ user_id: null }).eq('user_id', u.id)
      await supabase.from('secretaries').update({ user_id: u.id }).eq('id', val)
      setMsg({ ok: true, t: 'SEGUIMIENTO VINCULADO' })
    }
    load()
  }
  async function desvincularSeguimiento(u) {
    await supabase.from('secretaries').update({ user_id: null }).eq('user_id', u.id)
    load()
  }
  useEffect(() => { if (role === 'superuser') load() }, [role])

  if (role !== 'superuser') return <p className="error">Solo el SUPERUSUARIO puede gestionar usuarios.</p>

  async function crearUsuario(e) {
    e.preventDefault()
    // sql/242: sin DNI la base no crea la cuenta
    const dni = String(nu.dni || '').replace(/\D/g, '')
    if (!dniValido(dni)) { setMsg({ ok: false, t: 'FALTA EL DNI: todo usuario nuevo se registra con su DNI (8 dígitos).' }); return }
    setBusy(true); setMsg(null)
    try {
      const { data, error } = await signupClient.auth.signUp({
        email: nu.email, password: nu.pass,
        options: { data: { full_name: (nu.name || '').toUpperCase(), dni } },
      })
      if (error && /database error saving new user/i.test(error.message)) {
        throw new Error('LA BASE NO CREÓ LA CUENTA: revisa el DNI (8 dígitos).')
      }
      // el correo ya tiene cuenta: no se crea de nuevo, se arregla desde su fila
      if (error && /already registered|already been registered/i.test(error.message)) {
        throw new Error('ESE CORREO YA TIENE CUENTA. No hay que crearla de nuevo: búscala en la lista de abajo y cámbiale ahí el ROL, los PROYECTOS y su WhatsApp.')
      }
      if (error) throw new Error(error.message)
      if (data.user) {
        // el perfil lo crea un disparador de la base con rol por defecto; esto le
        // pone el que se eligio. Si ESTO falla (por ejemplo, el rol 'socio' no
        // existe todavia porque falta correr sql/73), el usuario igual quedo
        // creado en auth: callarlo dejaba una cuenta con el rol equivocado y el
        // segundo intento solo decia "ya registrado", sin explicar nada.
        const { error: e2 } = await supabase.from('profiles')
          .update({ role: nu.role, full_name: (nu.name || '').toUpperCase(), dni, ...(nu.role === 'socio' ? { panels: SOCIO_PANELS } : {}) })
          .eq('id', data.user.id)
        if (e2) {
          throw new Error('LA CUENTA SE CREÓ, PERO NO SE LE PUDO PONER EL ROL ' + String(nu.role).toUpperCase() + ': ' + e2.message
            + (nu.role === 'socio' ? ' — si dice que el valor no existe, falta correr sql/73 en la base.' : '')
            + (nu.role === 'operador' ? ' — si dice que el valor no existe, falta correr en la base el sql que crea el rol OPERADOR.' : '')
            + ' Corrígelo desde su fila en la lista de abajo.')
        }
      }
      setMsg({ ok: true, t: 'USUARIO CREADO: ' + nu.email + (nu.role === 'socio'
        ? '. AHORA, en su fila: marca sus PROYECTOS (sin proyectos no ve nada) y pon su WhatsApp para avisarle las solicitudes.'
        : '. Ya puede iniciar sesion.') })
      setNu({ role: 'secretary' }); load()
    } catch (err) { setMsg({ ok: false, t: 'ERROR: ' + err.message }) }
    setBusy(false)
  }

  // DNI de la persona (sql/87): con esto la constancia de gastos lo llena solo,
  // en vez de escribirlo a mano en cada solicitud.
  async function guardarDni(u, dni) {
    const d = String(dni || '').replace(/\D/g, '')
    if (d === String(u.dni || '')) return
    if (!d) { setMsg({ ok: false, t: 'EL DNI ES OBLIGATORIO: se puede corregir, pero no dejar vacío.' }); return }
    if (d.length < 8 || d.length > 12) { setMsg({ ok: false, t: 'EL DNI TIENE 8 DÍGITOS (o el número del carné de extranjería)' }); return }
    const { error } = await supabase.from('profiles').update({ dni: d || null }).eq('id', u.id)
    if (error) { setMsg({ ok: false, t: /dni|column|schema cache/i.test(error.message) ? 'FALTA CORRER sql/87 EN LA BASE.' : 'ERROR: ' + error.message }); return }
    // el nombre sale del DNI (sql/243): la base lo pone sola cuando llega la consulta; se espera
    // unos segundos a que llegue para mostrarlo ya cambiado
    let nombre = ''
    for (let i = 0; i < 20; i++) {
      const { data: c } = await supabase.from('consultas_doc').select('estado, nombre').eq('doc', d).maybeSingle()
      if (c?.estado === 'listo') { nombre = String(c.nombre || '').replace(/`/g, "'").toUpperCase(); break }
      if (!c || c.estado === 'error') break
      await new Promise(r => setTimeout(r, 750))
    }
    setMsg({ ok: true, t: 'DNI DE ' + (u.full_name || u.email) + ' GUARDADO' + (nombre ? ' · NOMBRE SEGÚN EL DNI: ' + nombre : '') })
    load()
  }

  // Celular de FIRMA (sql/86): adonde llega el codigo de 6 digitos para firmar.
  // Es OTRO campo, aparte del WhatsApp de avisos, y solo lo cambia el
  // superusuario: la base lo hace valer y deja el cambio en la bitacora.
  async function guardarTelFirma(u, tel) {
    const dig = String(tel || '').replace(/\D/g, '')
    if (dig === String(u.firma_phone || '')) return
    if (dig && dig.length < 11) { setMsg({ ok: false, t: 'EL NÚMERO DEBE LLEVAR EL 51 ADELANTE (ej. 51961234567)' }); return }
    const { error } = await supabase.from('profiles').update({ firma_phone: dig || null }).eq('id', u.id)
    if (error) { setMsg({ ok: false, t: /firma_phone|column|schema cache/i.test(error.message) ? 'FALTA CORRER sql/86 EN LA BASE.' : 'ERROR: ' + error.message }); return }
    setMsg({ ok: true, t: dig
      ? 'CELULAR DE FIRMA DE ' + (u.full_name || u.email) + ' GUARDADO — ahí le llegará el código'
      : 'CELULAR DE FIRMA QUITADO A ' + (u.full_name || u.email) })
    load()
  }

  // WhatsApp del socio: por ahi le avisa el bot cuando entra una solicitud por
  // aprobar. Su numero se registra como ADMINISTRATIVO: si le escribe al bot,
  // no la trata como lead ni le abre el menu de consultas de gerencia (que no
  // filtra por proyecto).
  async function guardarTelSocio(u, tel) {
    const dig = String(tel || '').replace(/\D/g, '')
    if (dig === String(u.phone || '')) return
    if (dig && dig.length < 11) { setMsg({ ok: false, t: 'EL NÚMERO DEBE LLEVAR EL 51 ADELANTE (ej. 51961234567)' }); return }
    const { error } = await supabase.from('profiles').update({ phone: dig || null }).eq('id', u.id)
    if (error) { setMsg({ ok: false, t: 'ERROR: ' + error.message }); return }
    if (dig) await supabase.from('whatsapp_numbers').upsert({ phone: dig, tipo: 'desactivado', note: (u.role === 'socio' ? 'SOCIO: ' : u.role === 'asesor' ? 'VENDEDOR: ' : 'EQUIPO: ') + (u.full_name || u.email).toUpperCase() })
    setMsg({ ok: true, t: u.role === 'asesor'
      ? (dig ? 'CELULAR DE AVISOS GUARDADO: +' + dig + '. Que escriba a @UrbisAgenteBot en Telegram y toque "Compartir mi número".' : 'CELULAR DE AVISOS QUITADO')
      : dig ? 'WHATSAPP DEL SOCIO GUARDADO: +' + dig : 'WHATSAPP DEL SOCIO QUITADO' })
    load()
  }

  async function cambiarRol(u, r) {
    const { error } = await supabase.from('profiles').update(r === 'socio' ? { role: r, panels: SOCIO_PANELS } : { role: r }).eq('id', u.id)
    // "invalid input value for enum" no le dice nada a nadie: el rol existe en el
    // panel pero todavia no en la base
    const falta = error && /invalid input value for enum/i.test(error.message)
    setMsg(error
      ? { ok: false, t: falta ? `EL ROL ${String(r).toUpperCase()} TODAVÍA NO EXISTE EN LA BASE: falta correr ${r === 'operador' ? 'el sql que crea el rol OPERADOR' : 'sql/73'}.` : error.message }
      : { ok: true, t: `ROL DE ${u.email} ACTUALIZADO` + (r === 'socio' ? '. AHORA márcale sus PROYECTOS (sin proyectos no ve nada) y su WhatsApp.' : '') })
    load()
  }

  async function cambiarNombre(u, name) {
    if (!name || name === u.full_name) return
    await supabase.from('profiles').update({ full_name: name.toUpperCase() }).eq('id', u.id)
    load()
  }

  // ---- foto de perfil ----
  async function subirFoto(u, file) {
    if (!file) return
    if (file.size > 4 * 1024 * 1024) { setMsg({ ok: false, t: 'LA FOTO NO DEBE PASAR DE 4 MB' }); return }
    setBusy(true); setMsg(null)
    try {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
      // el nombre cambia en cada subida para que el navegador no muestre la foto vieja en cache
      const path = `avatars/${u.id}-${Date.now()}.${ext}`
      const url = await subirRuta(path, file)
      const { error: e2 } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', u.id)
      if (e2) throw new Error(e2.message)
      setMsg({ ok: true, t: 'FOTO ACTUALIZADA' + (u.id === profile?.id ? ' — RECARGA PARA VERLA EN TU MENU' : '') })
      load()
    } catch (err) { setMsg({ ok: false, t: 'ERROR AL SUBIR LA FOTO: ' + err.message }) }
    setBusy(false)
  }
  async function quitarFoto(u) {
    if (!await confirmar('¿Quitar la foto de ' + (u.full_name || u.email) + '? Volveran a verse sus iniciales.', { peligro: true, aceptar: 'Sí, quitar' })) return
    const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', u.id)
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: 'FOTO QUITADA' })
    load()
  }

  // Contraseña nueva SIN correo: el servidor no puede enviarlos (DigitalOcean
  // bloquea los puertos de correo). La base hace valer quién puede (sql/83),
  // cierra las sesiones de esa persona y lo deja en la bitácora.
  async function cambiarPass(u) {
    const sugerida = 'Urbis' + Math.floor(1000 + Math.random() * 9000)
    const nueva = await pedir(
      'Contraseña nueva para ' + (u.full_name || u.email) + '\n\n' +
      'Mínimo 8 caracteres. Dictásela y que la cambie cuando quiera.\n' +
      'Se le cerrará la sesión en todos sus dispositivos.', { valor: sugerida, titulo: 'Cambiar contraseña', ayudaMouse: 'Nueva contraseña, mínimo 8 caracteres; viene una sugerida. Al aceptar se cierran sus sesiones y ya no entra con la anterior.' })
    if (nueva === null) return
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('cambiar_password', { uid: u.id, nueva })
    setBusy(false)
    if (error) {
      setMsg({ ok: false, t: /cambiar_password|schema cache/i.test(error.message)
        ? 'FALTA CORRER sql/83 EN LA BASE.' : 'ERROR: ' + error.message })
      return
    }
    setMsg({ ok: true, t: 'CONTRASEÑA DE ' + u.email + ' CAMBIADA A:  ' + nueva + '   — dictásela; ya no podrá entrar con la anterior.' })
  }

  // ---- firma de cada persona (la que sale en las constancias de gastos) ----
  // El superusuario puede cargar la FOTO de la firma en papel de otro (sql/84):
  // queda en la bitácora quién la subió y a quién. Cada quien puede cambiar la
  // suya desde Gastos. (el estado vive arriba, con los demás: declararlo aquí
  // dejaba la pantalla en blanco al recargar — hay un return temprano antes)

  async function guardarFirmaDe(u, file) {
    setBusy(true); setMsg(null)
    try {
      const url = await subirRuta('firmas/' + u.id + '-' + Date.now() + '.png', file, { comprimir: false, abrirWord: false })
      const { error } = await supabase.rpc('guardar_firma_de', { uid: u.id, url })
      if (error) throw new Error(/guardar_firma_de|schema cache/i.test(error.message) ? 'FALTA CORRER sql/84 EN LA BASE.' : error.message)
      setMsg({ ok: true, t: 'FIRMA DE ' + (u.full_name || u.email) + ' GUARDADA' })
      setFirmaDe(null); load()
    } catch (e) { setMsg({ ok: false, t: 'ERROR: ' + e.message }) }
    setBusy(false)
  }

  async function quitarFirma(u) {
    if (!await confirmar('¿Quitar la firma de ' + (u.full_name || u.email) + '?\n\nNo podrá firmar solicitudes hasta que vuelva a registrarla.', { peligro: true, aceptar: 'Sí, quitar' })) return
    const { error } = await supabase.rpc('guardar_firma_de', { uid: u.id, url: null })
    setMsg(error ? { ok: false, t: 'ERROR: ' + error.message } : { ok: true, t: 'FIRMA QUITADA A ' + (u.full_name || u.email) })
    setFirmaDe(null); load()
  }

  async function toggleActivo(u) {
    if (u.id === profile?.id) return
    const accion = u.active === false ? 'REACTIVAR' : 'DESACTIVAR'
    if (!await confirmar(`${accion} a ${u.email}?\n\n${accion === 'DESACTIVAR' ? 'Perdera el acceso al sistema de inmediato.' : 'Recuperara el acceso.'}`)) return
    const { error } = await supabase.from('profiles').update({ active: u.active === false }).eq('id', u.id)
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: `${u.email} ${accion === 'DESACTIVAR' ? 'DESACTIVADO' : 'REACTIVADO'}` })
    load()
  }

  async function toggleAsig(u, pid, on) {
    if (on) await supabase.from('project_assignments').insert({ user_id: u.id, project_id: pid })
    else await supabase.from('project_assignments').delete().eq('user_id', u.id).eq('project_id', pid)
    load()
  }

  async function togglePanel(u, to, on) {
    const cur = Array.isArray(u.panels) ? u.panels : PANELS.map(p => p.to)   // null = ve todos (según rol)
    const next = on ? [...new Set([...cur, to])] : cur.filter(x => x !== to)
    await supabase.from('profiles').update({ panels: next }).eq('id', u.id)
    load()
  }

  // Permisos especiales por PERSONA (sql/76): no dependen del rol. La base
  // rechaza el cambio si no lo hace el superusuario.
  async function togglePermiso(u, p, on) {
    const cur = Array.isArray(u.permisos) ? u.permisos : []
    const next = on ? [...new Set([...cur, p])] : cur.filter(x => x !== p)
    const { error } = await supabase.from('profiles').update({ permisos: next }).eq('id', u.id)
    if (error) setMsg({ ok: false, t: /permisos/.test(error.message) ? 'FALTA CORRER sql/76 EN LA BASE.' : 'ERROR: ' + error.message })
    else setMsg({ ok: true, t: p === 'planilla'
      ? (on ? (u.full_name || u.email) + ' AHORA VE LA PLANILLA (Configuración → Planilla). Que cierre sesión y vuelva a entrar para verla.'
            : 'PLANILLA QUITADA A ' + (u.full_name || u.email))
      : p === 'pagar_gastos'
      ? (on ? (u.full_name || u.email) + ' AHORA REGISTRA EL PAGO DE LOS GASTOS YA APROBADOS, en sus proyectos asignados. Que recargue el panel para ver el botón.'
            : 'PERMISO DE PAGAR GASTOS QUITADO A ' + (u.full_name || u.email))
      : on
        ? (u.full_name || u.email) + ' AHORA ES RESPONSABLE DE COBRANZA: valida pagos y maneja el agente. Que cierre sesión y vuelva a entrar para ver la pantalla.'
        : 'PERMISO DE COBRANZA QUITADO A ' + (u.full_name || u.email) })
    load()
  }

  return (
    <>
      <div className="toolbar">
        <h1 className="u-m0 u-f1">Usuarios y permisos</h1>
        <a className="btn-act" href="https://claude.ai/code/artifact/5dfca0de-e60d-4bb7-9b7d-acd3fcbc3635" target="_blank" rel="noreferrer"
          title="Abrir la referencia visual: qué ve y qué edita cada rol">📖 Ver permisos por rol</a>
      </div>
      <p className="muted small">Jerarquia: SUPERUSUARIO (tu) &#8594; ADMINISTRADOR (edita todo, sin acceso a usuarios ni bitacora) &#8594; SECRETARIA (opera) &#8594; GERENCIA (solo ver).</p>
      {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.t}</p>}

      {/* los dos recuadros de arriba, lado a lado: asi la tabla de usuarios
          entra en pantalla sin bajar. En pantalla chica se apilan solos. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 12, alignItems: 'start' }}>
      <div className="glass form-card">
        <p className="u-m0"><b>⚙️ EFECTO AL GUARDAR</b> <span className="muted small">— solo tú, vive en esta computadora</span></p>
        <p className="muted small" style={{ margin: '2px 0 8px' }}>
          Al activarlo, cuando guardes en cualquier parte del sistema salta esta foto en vez del ✓ verde. La foto <b>no se sube a ningún lado</b>: queda solo en este navegador.
        </p>
        <div className="cfg-face">
          <span className="cfg-face-prev">{caraImg ? <img src={caraImg} alt="" /> : '🙂'}</span>
          <label className="switch">
            <input type="checkbox" checked={caraOn} disabled={!caraImg} data-ayuda="Activado, al guardar en cualquier parte del sistema salta tu foto en vez del ✓ verde. Solo en este navegador; primero sube una foto." onChange={toggleCara} />
            <span className="track" />
            <span className="small">{caraOn ? 'Activado' : 'Desactivado'}</span>
          </label>
          <label className="btn-act u-cp" data-ayuda="Elige una foto (JPG o PNG) para el efecto al guardar. Se recorta cuadrada y queda solo en este navegador: no se sube a ningún lado.">
            {caraImg ? 'Cambiar foto' : 'Subir foto'}
            <input type="file" accept="image/*" hidden onChange={subirCara} />
          </label>
          {caraImg && <button type="button" className="btn-ghost" onClick={() => savedFx()}>Probar</button>}
          {caraImg && <button type="button" className="btn-ghost" onClick={quitarCara}>Quitar foto</button>}
        </div>
      </div>

      <form className="glass form-card" onSubmit={crearUsuario}>
        <p><b>CREAR USUARIO NUEVO</b></p>
        <div className="form-grid">
          <label>Correo <input className="u-tt-n" type="email" value={nu.email || ''} data-ayuda="Correo con el que la persona entrará al panel. Si ese correo ya tiene cuenta no se crea otra: búscala en la lista de abajo y edítala ahí." onChange={e => setNu(x => ({ ...x, email: e.target.value }))} required /></label>
          <label>Contrasena <input className="u-tt-n" type="text" value={nu.pass || ''} data-ayuda="Contraseña con la que entrará la primera vez, mínimo 6 caracteres. Dísela a la persona; luego puedes cambiársela con 🔑 CONTRASEÑA." onChange={e => setNu(x => ({ ...x, pass: e.target.value }))} required minLength="6" /></label>
          <CampoDni ayuda="DNI de la persona (8 dígitos). Es obligatorio: sin DNI no se crea el usuario. Su nombre completo se llena solo desde el DNI." valor={nu.dni} onCambio={v => setNu(x => ({ ...x, dni: v }))} onNombre={n => setNu(x => ({ ...x, name: n }))} />
          <label>Nombre completo <input value={nu.name || ''} data-ayuda="Se llena solo al escribir el DNI; corrígelo solo si hace falta. Se guarda en mayúsculas y es el nombre que se ve en todo el panel." onChange={e => setNu(x => ({ ...x, name: e.target.value }))} required /></label>
          <label>Rol
            <select value={nu.role} data-ayuda={AYUDA_ROL} onChange={e => setNu(x => ({ ...x, role: e.target.value }))}>
              {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {nu.role === 'operador' && <span className="muted small u-tt-n">{AYUDA_OPERADOR}</span>}
          </label>
        </div>
        <button className="btn-primary" disabled={busy}>{busy ? 'Creando...' : 'Crear usuario'}</button>
        <p className="muted small">Si al entrar sale "Email not confirmed": Supabase &#8594; Authentication &#8594; Sign In / Providers &#8594; Email &#8594; desactivar "Confirm email".</p>
      </form>
      </div>

      <div className="glass table-wrap">
        <table>
          <thead><tr><th>Foto</th><th>Correo</th><th>Nombre</th><th>Rol</th><th>Estado</th><th>Seguimiento WSP</th><th>Proyectos asignados</th><th>Paneles visibles</th></tr></thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id} className={u.active === false ? 'row-perdida' : ''}>
                <td>
                  <div className="ava-cel">
                    <Avatar url={u.avatar_url} nombre={u.full_name || u.email} size={34} />
                    <div className="ava-acc">
                      <label className="link-btn u-cp" data-ayuda="Sube o cambia la foto de perfil de esta persona (imagen de hasta 4 MB). Sale en su menú y junto a su nombre en el panel.">
                        {u.avatar_url ? 'cambiar' : 'subir'}
                        <input type="file" accept="image/*" hidden disabled={busy}
                          onChange={e => { subirFoto(u, e.target.files[0]); e.target.value = '' }} />
                      </label>
                      {u.avatar_url && <button className="link-btn" onClick={() => quitarFoto(u)} title="Quitar la foto">quitar</button>}
                    </div>
                  </div>
                </td>
                <td>{u.email}{u.id === profile?.id && <b className="accent"> (TU)</b>}</td>
                <td>
                  {/* el nombre sale del DNI (sql/243); el key lo refresca cuando cambia en la base */}
                  <input key={u.id + '|' + (u.full_name || '')} defaultValue={u.full_name || ''} onBlur={e => cambiarNombre(u, e.target.value)} style={{ minWidth: 160 }}
                    data-ayuda="Nombre de la persona: sale solo del DNI. Puedes corregirlo a mano y se guarda al salir del casillero; si cambias el DNI, vuelve a salir del DNI." />
                  {/* el DNI sale solo en las constancias de gastos (sql/87) */}
                  <div className="u-mt-4">
                    <CampoConBoton valor={u.dni} placeholder="DNI"
                      ayuda="DNI de la persona (8 dígitos o carné de extranjería); no se puede dejar vacío. Al guardarlo su nombre se actualiza según el DNI y sale en las constancias de gastos donde recibe o entrega dinero."
                      onGuardar={dni => guardarDni(u, dni)} />
                  </div>
                </td>
                <td>
                  <select value={u.role} disabled={u.id === profile?.id} data-ayuda={AYUDA_ROL + '\nSe guarda al elegir. Tu propio rol no se puede cambiar.'}
                    onChange={e => cambiarRol(u, e.target.value)}>
                    {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {u.role === 'operador' && <p className="muted" style={{ fontSize: 10, margin: '3px 0 0', maxWidth: 260, textTransform: 'none' }}>{AYUDA_OPERADOR}</p>}
                  {/* DOS celulares distintos a propósito:
                      · avisos (solo el socio): el que ya conoce el equipo, por ahí
                        le avisa el bot que hay una solicitud esperando su firma
                      · firma: el personal, adonde llega el código de 6 dígitos (sql/86) */}
                  <div className="u-mt-6 u-fs-11 u-d-f u-fd-c u-g-4">
                    {u.role === 'socio' && (
                      <CampoConBoton valor={u.phone} placeholder="WhatsApp de avisos 51…"
                        ayuda="WhatsApp del socio con 51 adelante (ej. 51961234567). Por aquí el bot le avisa cuando hay una solicitud de gasto esperando su firma."
                        onGuardar={tel => guardarTelSocio(u, tel)} />
                    )}
                    {/* el vendedor recibe sus recordatorios por Telegram en este número (sql/191) */}
                    {u.role === 'asesor' && (
                      <CampoConBoton valor={u.phone} placeholder="🔔 Celular de avisos 51…"
                        ayuda="Celular del vendedor con 51 adelante. Con ese número vincula Telegram (@UrbisAgenteBot → Compartir mi número) y ahí le llegan sus recordatorios y los leads que se le asignan."
                        onGuardar={tel => guardarTelSocio(u, tel)} />
                    )}
                    <CampoConBoton valor={u.firma_phone} placeholder="📲 Celular para FIRMAR 51…"
                      ayuda="Celular personal con 51 adelante (ej. 51961234567): ahí le llega el código de 6 dígitos para firmar gastos. Sin él no puede firmar; solo tú puedes cambiarlo."
                      onGuardar={tel => guardarTelFirma(u, tel)} />
                    {!u.firma_phone && <span className="muted u-fs-10">Sin celular de firma no puede firmar.</span>}
                    {['socio', 'facturacion'].includes(u.role) && !asig.some(a => a.user_id === u.id) && <span className="bad u-fs-10">⚠ Sin proyectos asignados: no ve nada.</span>}
                    {u.role === 'asesor' && (() => {
                      if (fichas === null) return <span className="bad u-fs-10">⚠ Falta correr sql/190 para enlazar su ficha de vendedor.</span>
                      const f = fichas.find(x => x.profile_id === u.id)
                      if (f) return (
                        <span className="u-d-if u-g-6 u-ai-c u-fwr">
                          <span style={{ color: '#f08fb0', fontWeight: 700 }}>🎯 Ficha {f.code}</span>
                          <span className="muted u-fs-10">{f.abiertos} en seguimiento · {f.total} en total</span>
                          <button className="btn-ghost u-p-1-7 u-fs-11" title="Quitar el enlace con su ficha" onClick={() => quitarFicha(u)}>✕</button>
                        </span>
                      )
                      return (
                        <>
                          <select value="" data-ayuda="Enlaza al vendedor con su ficha de vendedor (la de Comisiones y ventas); los leads se le asignan a esa ficha. CREAR UNA FICHA NUEVA te pide un código corto, ej. VM." onChange={e => enlazarFicha(u, e.target.value)} style={{ fontSize: 11, maxWidth: 260 }}>
                            <option value="">🎯 ENLAZAR SU FICHA DE VENDEDOR…</option>
                            <option value="nueva">➕ CREAR UNA FICHA NUEVA</option>
                            {fichas.filter(x => !x.profile_id && x.activo).map(x => <option key={x.id} value={x.id}>{x.code}{x.full_name && x.full_name !== x.code ? ' - ' + x.full_name : ''}</option>)}
                          </select>
                          <span className="bad u-fs-10">⚠ Sin ficha de vendedor no ve ningún prospecto.</span>
                        </>
                      )
                    })()}
                    {u.role === 'asesor' && <span className="muted" style={{ fontSize: 10, maxWidth: 260, textTransform: 'none' }}>Ve solo los prospectos y chats que se le asignan, y los precios de los proyectos que le marques.</span>}
                    {u.role === 'facturacion' && <span className="muted u-fs-10">Ve solo los pagos y los gastos de los proyectos que le marques: sube las boletas y facturas y el voucher de los pagos que hizo la socia, imprime constancias y ve el estado de cuenta de sus lotes. Nada más.</span>}
                  </div>
                </td>
                <td>
                  {/* uno debajo del otro: en fila, los botones quedaban fuera
                      de la pantalla a la derecha y no se veian */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start' }}>
                  {u.id === profile?.id
                    ? <span className="ok">ACTIVO</span>
                    : <button className={u.active === false ? 'btn-ghost' : 'link-btn bad'} onClick={() => toggleActivo(u)}>
                        {u.active === false ? 'REACTIVAR' : 'DESACTIVAR (eliminar acceso)'}
                      </button>}
                  <button className="btn-ghost" style={{ fontSize: 11, padding: '2px 8px' }} title="Ponerle una contraseña nueva y dictársela" onClick={() => cambiarPass(u)}>🔑 CONTRASEÑA</button>
                  <button className="btn-ghost" style={{ fontSize: 11, padding: '2px 8px' }}
                    title="Cargar la foto de su firma para las constancias de gastos"
                    onClick={() => setFirmaDe(firmaDe?.id === u.id ? null : u)}>✍ FIRMA {u.signature_url ? '✓' : ''}</button>
                  {u.signature_url && (
                    <img src={u.signature_url} alt={'Firma de ' + (u.full_name || u.email)}
                      title="Ver la firma en grande"
                      onClick={() => setFirmaGrande(u)}
                      style={{ height: 30, maxWidth: 150, objectFit: 'contain', background: '#fff', borderRadius: 4, padding: 2, cursor: 'zoom-in' }} />
                  )}
                  {firmaDe?.id === u.id && (
                    <div style={{ marginTop: 8, width: 340, maxWidth: '100%', textTransform: 'none' }}>
                      {u.signature_url && (
                        <p className="muted small u-m-006">
                          Firma actual:{' '}
                          <img src={u.signature_url} alt="Firma actual" title="Ver la firma en grande"
                            onClick={() => setFirmaGrande(u)}
                            style={{ height: 34, background: '#fff', borderRadius: 4, padding: 3, verticalAlign: 'middle', cursor: 'zoom-in' }} />
                        </p>
                      )}
                      <FirmaPad busy={busy} alto={140} onGuardar={f => guardarFirmaDe(u, f)} />
                      <div className="u-d-f u-g-8 u-mt-8">
                        <button className="btn-ghost u-fs-11" onClick={() => setFirmaDe(null)}>Cerrar</button>
                        {u.signature_url && <button className="btn-ghost bad u-fs-11" onClick={() => quitarFirma(u)}>Quitar firma</button>}
                      </div>
                    </div>
                  )}
                  </div>
                </td>
                <td>
                  {(() => {
                    const v = seguim.find(s => s.user_id === u.id)
                    if (v) return (
                      <span className="u-d-if u-g-6 u-ai-c u-fs-12">
                        <span style={{ color: v.tipo === 'gerencia' ? '#e7c15a' : '#e8a0c8', fontWeight: 700 }}>{v.tipo === 'gerencia' ? '👔' : '🗓️'} +{v.phone}</span>
                        <button className="btn-ghost u-p-1-7 u-fs-11" title="Desvincular" onClick={() => desvincularSeguimiento(u)}>✕</button>
                      </span>
                    )
                    return (
                      <select className="u-fs-12" value="" data-ayuda="Vincula el WhatsApp de seguimiento de actividades de esta persona: elige un número ya registrado o VINCULAR NÚMERO NUEVO (te pide 51 + número). Gerencia queda como gerencia; los demás, como secretaria." onChange={e => vincularSeguimiento(u, e.target.value)}>
                        <option value="">— SIN SEGUIMIENTO —</option>
                        <option value="nuevo">➕ VINCULAR NÚMERO NUEVO…</option>
                        {seguim.filter(s => !s.user_id).map(s => <option key={s.id} value={s.id}>{s.full_name} (+{s.phone})</option>)}
                      </select>
                    )
                  })()}
                  {u.role !== 'superuser' && seguim.length > 0 && (
                    <div className="u-mt-6">
                      <span className="muted u-fs-10 u-fw-7">VE A:</span>
                      {seguim.map(s => {
                        const on = segAcc.some(a => a.user_id === u.id && a.secretary_id === s.id)
                        return (
                          <label key={s.id} className="inline-check u-fs-11">
                            <input type="checkbox" checked={on} data-ayuda="Marca para que este usuario vea el seguimiento de esta persona. Sin marcar ninguna, ve según su rol (admin: todas las secretarias)." onChange={e => toggleSegAcc(u, s.id, e.target.checked)} />
                            {s.tipo === 'gerencia' ? '👔' : ''}{s.full_name.split(' ')[0]}
                          </label>
                        )
                      })}
                      <p className="muted" style={{ fontSize: 9, margin: '2px 0 0' }}>SIN MARCAR NINGUNO = ve según su rol (admin: todas las secretarias).</p>
                    </div>
                  )}
                </td>
                <td>
                  {projects.map(p => {
                    const on = asig.some(a => a.user_id === u.id && a.project_id === p.id)
                    return (
                      <label key={p.id} className="inline-check">
                        <input type="checkbox" checked={on} data-ayuda="Marca para asignarle este proyecto; se guarda al toque. El socio y la secretaria socia solo ven sus proyectos marcados (sin ninguno no ven nada); al vendedor le define de qué proyectos ve precios." onChange={e => toggleAsig(u, p.id, e.target.checked)} />
                        {p.name}
                      </label>
                    )
                  })}
                </td>
                <td>
                  {u.role === 'superuser'
                    ? <span className="muted u-fs-11">Todos</span>
                    // el operador ve el menú del superusuario menos la administración: no se recorta por paneles
                    : u.role === 'operador' ? <span className="muted u-fs-11">Todos, menos administración</span>
                    // facturación tiene una sola pantalla: no hay paneles que elegir (sql/134)
                    : u.role === 'facturacion' ? <span className="muted u-fs-11">Solo "Boletas y facturas", "Gastos" y "Lotes con deuda"</span>
                    : PANELS.map(p => {
                      const on = Array.isArray(u.panels) ? u.panels.includes(p.to) : true
                      return (
                        <label key={p.to} className="inline-check u-fs-11">
                          <input type="checkbox" checked={on} data-ayuda="Marcada, esta pantalla sale en su menú; desmárcala para ocultársela. Todas marcadas = ve según su rol. Se guarda al toque." onChange={e => togglePanel(u, p.to, e.target.checked)} />
                          {p.label}
                        </label>
                      )
                    })}
                  {!['superuser', 'operador', 'facturacion'].includes(u.role) && <p className="muted" style={{ fontSize: 9, margin: '2px 0 0' }}>Todos marcados = ve según su rol. Desmarca para ocultar.</p>}
                  {!['superuser', 'socio', 'facturacion'].includes(u.role) && (
                    <label className="inline-check u-fs-11 u-mt-8 u-d-f">
                      <input type="checkbox" checked={(u.permisos || []).includes('cobranza')} data-ayuda="Marca para que valide los vouchers que lee el agente de cobranza, maneje el agente y vea sus conversaciones. Debe cerrar sesión y volver a entrar para verlo." onChange={e => togglePermiso(u, 'cobranza', e.target.checked)} />
                      🤝 <b>Responsable de cobranza</b>
                    </label>
                  )}
                  {!['superuser', 'facturacion'].includes(u.role) && (
                    <label className="inline-check u-fs-11 u-mt-4 u-d-f">
                      <input type="checkbox" checked={(u.permisos || []).includes('planilla')} data-ayuda="Marca para que vea y use la planilla: sueldos, adelantos, descuentos, tardanzas, faltas y bonos. Sin esto solo la ve el superusuario. Debe volver a entrar para verla." onChange={e => togglePermiso(u, 'planilla', e.target.checked)} />
                      👷 <b>Planilla</b>
                    </label>
                  )}
                  {u.role === 'operador' && (
                    <label className="inline-check u-fs-11 u-mt-4 u-d-f">
                      <input type="checkbox" checked={(u.permisos || []).includes('pagar_gastos')} data-ayuda="Marca para que suba el comprobante y marque como pagado un gasto ya aprobado y firmado, en sus proyectos asignados. No puede pagar un gasto que pidió esa misma persona. Debe recargar el panel para ver el botón." onChange={e => togglePermiso(u, 'pagar_gastos', e.target.checked)} />
                      💸 <b>Pagar gastos aprobados</b>
                    </label>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">DESACTIVAR corta el acceso al instante (queda en la lista por historial). Para borrarlo definitivamente: Supabase &#8594; Authentication &#8594; usuario &#8594; Delete.</p>
      </div>

      {/* la firma en grande: se revisa antes de que salga en una constancia */}
      {firmaGrande && (
        <div onClick={() => setFirmaGrande(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,.65)', display: 'grid', placeItems: 'center', padding: 16, cursor: 'zoom-out' }}>
          <div onClick={e => e.stopPropagation()} className="glass form-card" style={{ maxWidth: 720, width: '100%', textTransform: 'none', cursor: 'auto' }}>
            <p className="u-m-008"><b>FIRMA DE {firmaGrande.full_name || firmaGrande.email}</b></p>
            <img src={firmaGrande.signature_url} alt="Firma en grande"
              style={{ width: '100%', maxHeight: '55vh', objectFit: 'contain', background: '#fff', borderRadius: 8, padding: 10 }} />
            <p className="muted small u-mt-8">Así va a salir en la constancia, sobre la línea de la firma. Si salió con manchas, cortada o con parte del nombre, vuelve a subirla.</p>
            <div className="u-d-f u-g-8 u-mt-8 u-fwr">
              <button className="btn-ghost" onClick={() => setFirmaGrande(null)}>Cerrar</button>
              <a className="btn-ghost" href={firmaGrande.signature_url} target="_blank" rel="noreferrer">Abrir la imagen</a>
              <button className="btn-ghost" onClick={() => { setFirmaDe(firmaGrande); setFirmaGrande(null) }}>Cambiarla</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
