// PRIMERO las clases chicas (fase 6): así las pocas reglas !important de global.css les ganan,
// como antes le ganaban al estilo en línea. Ver scripts/estilos-a-clases.mjs
import './styles/utilidades.css'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { ProjectProvider } from './context/ProjectContext'
import Dialogos from './components/Dialogos'
import AyudaCampos from './components/AyudaCampos'
import './styles/global.css'
import './styles/pantallas.css'   // al final: ajustes de todas las pantallas (celular y PC)
import { aplicarPreferencias } from './components/Preferencias'

// las preferencias de cada persona (sin mayúsculas, tema claro) antes de dibujar: sin parpadeo
aplicarPreferencias()

// ---- APP INSTALABLE EN EL CELULAR ----
// El service worker no guarda nada (ver public/sw.js): está para que Chrome ofrezca
// "Instalar". El aviso de Chrome llega una sola vez y en cualquier pantalla (también en
// el login), así que se guarda aquí para que el botón "📲 Instalar app" lo use después.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}
// ---- VERSION NUEVA PUBLICADA CON LA PESTAÑA ABIERTA ----
// Cada pantalla se baja recien cuando se abre (App.jsx). Si mientras tanto se
// publico una version nueva, el pedazo viejo ya no existe en el servidor: en vez
// de quedarse en blanco, se recarga sola UNA vez y trae la version nueva.
window.addEventListener('vite:preloadError', e => {
  e.preventDefault()
  const k = 'urbis.recarga-version'
  try {
    const ultima = Number(sessionStorage.getItem(k) || 0)
    if (Date.now() - ultima < 60000) return   // ya se recargo hace nada: no entrar en bucle
    sessionStorage.setItem(k, String(Date.now()))
  } catch { /* sin almacenamiento: se recarga igual */ }
  window.location.reload()
})
window.addEventListener('beforeinstallprompt', e => {
  window.__pedirInstalar = e
  window.dispatchEvent(new Event('urbis-instalable'))
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <ProjectProvider>
          <App />
        </ProjectProvider>
      </AuthProvider>
      {/* avisos, confirmaciones y pedidos de datos de TODO el panel (lib/dialogos.js):
          va aquí, por fuera de las rutas, para cubrir también el login y las públicas */}
      <Dialogos />
      {/* la explicación de cada campo al pasar el mouse (data-ayuda="…"): todo el panel */}
      <AyudaCampos />
    </BrowserRouter>
  </React.StrictMode>
)
