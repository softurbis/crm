import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import UsoActivo from '../components/UsoActivo'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      // El token se renueva solo cada ~55 minutos, y ese evento NO es un cambio
      // de usuario. Antes se pasaba tal cual: el arbol entero recargaba perfil y
      // proyectos cada hora, y si la renovacion tropezaba un instante la sesion
      // quedaba nula un momento -> App mandaba a /login y de vuelta -> el
      // formulario a medio llenar moria en el viaje (pasaba registrando cuotas).
      if (ev === 'SIGNED_OUT') {
        // ¿cierre de verdad o tropiezo de la renovacion? Se confirma antes de
        // expulsar: si getSession aun tiene sesion, no ha pasado nada.
        supabase.auth.getSession().then(({ data }) => setSession(data.session || null))
        return
      }
      // mismo usuario = misma sesion para React (la libreria ya guarda el token
      // nuevo por dentro); asi la renovacion no dispara ninguna recarga
      setSession(prev => (prev && s && prev.user?.id === s.user?.id) ? prev : s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session?.user) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', session.user.id).single()
      .then(({ data, error }) => {
        // con sql/287 la base ya ni le contesta el perfil: responde 403 USUARIO DESACTIVADO
        if (data?.active === false || error?.code === 'PT403' || error?.message === 'USUARIO DESACTIVADO') { supabase.auth.signOut(); setProfile(null); return }
        setProfile(data)
      })
  }, [session])

  const login = (email, password) => supabase.auth.signInWithPassword({ email, password })
  const logout = () => supabase.auth.signOut()
  const ponerFoto = url => setProfile(p => p && { ...p, avatar_url: url })   // recién guardada (FotoObligatoria)

  // BANDERAS DE ROL, calculadas una sola vez para todo el panel (1 oct 2026, rol
  // OPERADOR). Las pantallas las leen en vez de comparar el texto del rol:
  //   esSuper       el superusuario. Lo de ADMINISTRACIÓN sigue siendo solo suyo:
  //                 usuarios, bitácora, números y ajustes del bot, agentes IA.
  //   esOperador    trabaja como el superusuario (corrige, migra, edita) pero no
  //                 ve esas pantallas de administración.
  //   puedeCorregir lo que antes era "solo el superusuario corrige, borra o migra".
  //   esJefe        administrador, superusuario u operador: ve todos los proyectos
  //                 y edita todo lo del trabajo diario.
  // En la base el operador vale como 'admin' (get_user_role); lo que distingue
  // al operador del superusuario se decide aquí, en el panel.
  //   MODO VENDEDOR (22 dic 2026): quien ya tiene usuario (gerencia, operadores, secretarias) vende
  //                 con su misma cuenta. Mientras está prendido el panel se comporta como el de un
  //                 vendedor; la base le sigue dejando ver todo, por eso las pantallas filtran con
  //                 `soloFicha` (null = no hace falta, la RLS ya lo hace con el rol asesor).
  const rolReal = profile?.role
  const puedeModoVend = ['superuser', 'admin', 'operador', 'secretary'].includes(rolReal)
  const [modoGuardado, setModoGuardado] = useState(() => { try { return localStorage.getItem('urbis.modoVendedor') } catch { return null } })
  const modoVend = puedeModoVend && modoGuardado === profile?.id
  const cambiarModoVend = prender => {
    const v = prender ? profile?.id : null
    try { v ? localStorage.setItem('urbis.modoVendedor', v) : localStorage.removeItem('urbis.modoVendedor') } catch { /* sin memoria */ }
    setModoGuardado(v)
  }
  const role = modoVend ? 'asesor' : rolReal
  // la ficha de vendedor de esta persona: undefined = cargando · null = no tiene
  const [miFicha, setMiFicha] = useState(undefined)
  useEffect(() => {
    setMiFicha(undefined)
    if (!profile?.id || role !== 'asesor') return
    let vivo = true
    supabase.rpc('mi_asesor_id').then(({ data, error }) => { if (vivo) setMiFicha(error ? null : (data || null)) })
    return () => { vivo = false }
  }, [profile?.id, role])
  const soloFicha = modoVend ? (miFicha || '00000000-0000-0000-0000-000000000000') : null
  const esSuper = role === 'superuser'
  const esOperador = role === 'operador'
  const puedeCorregir = esSuper || esOperador
  const esJefe = role === 'admin' || puedeCorregir
  const esJefeReal = ['admin', 'superuser', 'operador'].includes(rolReal)

  return (
    <AuthContext.Provider value={{ session, profile, role, esSuper, esOperador, puedeCorregir, esJefe, rolReal, esJefeReal, puedeModoVend, modoVend, cambiarModoVend, miFicha, soloFicha, loading, login, logout, ponerFoto }}>
      {children}
      {/* minutos activos y, a los 30 min sin uso, bloqueo con PIN o cierre (sql/168, 170) */}
      <UsoActivo activo={!!profile?.id} nombre={profile?.full_name} email={profile?.email} />
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
