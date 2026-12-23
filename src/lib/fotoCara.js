// LA FOTO DE LA PERSONA (22 dic 2026): cuadrada y liviana (480 px), alcanza para reconocerla.
// La usan el registro con QR, la foto obligatoria del panel y la aprobación de vendedores.
import { supabase } from './supabase'
import { subirRuta } from './archivos'

// fuente: <img> ya cargada o <video> en vivo → lienzo cuadrado
export function recortar(fuente, ancho, alto) {
  const lado = Math.min(ancho, alto), c = document.createElement('canvas')
  if (!lado) throw new Error('sin imagen')
  c.width = c.height = Math.min(480, lado)
  c.getContext('2d').drawImage(fuente, (ancho - lado) / 2, (alto - lado) / 2, lado, lado, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.78)
}

export async function achicar(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise((ok, mal) => { img.onload = ok; img.onerror = mal; img.src = url })
    return recortar(img, img.naturalWidth, img.naturalHeight)
  } finally { URL.revokeObjectURL(url) }
}

// Sube la foto (data URL) y la deja en el perfil. Cada quien puede con el suyo; el superusuario, con todos.
export async function guardarFoto(userId, foto) {
  const bytes = Uint8Array.from(atob(foto.split(',')[1]), c => c.charCodeAt(0))
  const nombre = `${userId}-${Date.now()}.jpg`       // nombre nuevo cada vez: el navegador no muestra la vieja
  const url = await subirRuta('avatars/' + nombre, new File([bytes], nombre, { type: 'image/jpeg' }))
  const { data, error } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', userId).select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('no se guardó en tu perfil')
  return url
}
