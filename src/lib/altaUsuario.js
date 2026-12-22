import { createClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

// CREAR LA CUENTA DE UN USUARIO (22 dic 2026, sql/285). Única puerta: Usuarios, Vendedores y
// los registros por QR pasan por aquí. Primero la base le da al superusuario un código de un
// solo uso para ese correo, y el alta lo lleva: sin código la base no crea ninguna cuenta.
// El cliente aparte es para que el alta no reemplace la sesión del superusuario.
const alta = createClient(
  import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'urbis-alta-usuario' } }
)

export async function altaUsuario({ correo, clave, nombre, dni, rol }) {
  const p = await supabase.rpc('usuario_autorizar_alta', { p_correo: correo, p_rol: rol })
  // mientras no se corra sql/285 la función no existe: el alta sigue como antes
  if (p.error && p.error.code !== 'PGRST202') return { data: null, error: p.error }
  return alta.auth.signUp({
    email: correo, password: clave,
    options: { data: { full_name: nombre, dni, ...(p.data ? { permiso: p.data } : {}) } },
  })
}
