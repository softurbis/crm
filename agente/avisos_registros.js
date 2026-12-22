// AVISO DE REGISTRO DE VENDEDOR (sql/284, 22 dic 2026)
//
// Un vendedor llenó su registro con el QR (panel.../vendedores/registro) → un Telegram al
// DUEÑO para que lo apruebe. Solo a él y solo por Telegram, sin DNI ni foto: eso se ve en
// el panel. Mismo criterio que avisos_reclamos.js: 5 intentos y se deja de insistir (el
// registro igual se ve con su número rojo en el menú, Vendedores).

const MAX_INTENTOS = 5
const cel = c => String(c || '').replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')

const armar = (filas, panel) => '🧑‍💼 *' + (filas.length === 1 ? 'VENDEDOR POR APROBAR' : filas.length + ' VENDEDORES POR APROBAR') + '*\n'
  + filas.map(f => '• *' + f.nombre + '* · ' + cel(f.celular) + (f.ya_vendio ? '\n   Dice que ya vendió con Urbis' : '')).join('\n')
  + '\n\nRevisa su foto y apruébalo aquí: ' + panel

function crearAvisosRegistros({ supabase, enviar, admin, log = () => {}, panel }) {
  const PANEL = panel || ((process.env.PANEL_URL || 'https://panel.urbisgroupinmobiliaria.com') + '/equipo-ventas')
  let intentos = 0, falta = false

  async function tick() {
    const { data, error } = await supabase.from('vendedor_solicitudes').select('id, nombre, celular, ya_vendio')
      .eq('estado', 'pendiente').is('avisado_at', null).order('created_at').limit(20)
    if (error) { if (!falta) { log('AVISOS DE REGISTRO DE VENDEDORES (¿falta sql/284?):', error.message); falta = true } return }
    falta = false
    if (!data?.length) { intentos = 0; return }
    const tel = String((typeof admin === 'function' ? admin() : admin) || '').replace(/\D/g, '')
    const ok = tel ? await enviar(tel, armar(data, PANEL), { tipo: 'aviso_admin', soloTelegram: true }).catch(() => false) : false
    intentos++
    log('AVISO REGISTRO DE VENDEDORES', data.length, ok ? '✔ Telegram' : '✗ (intento ' + intentos + (tel ? '' : ', sin ADMIN') + ')')
    if (ok || intentos >= MAX_INTENTOS) {
      await supabase.from('vendedor_solicitudes').update({ avisado_at: new Date().toISOString() }).in('id', data.map(f => f.id))
      intentos = 0
    }
  }
  return { tick }
}

module.exports = { crearAvisosRegistros, armar }
