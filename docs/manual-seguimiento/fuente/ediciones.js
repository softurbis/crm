// Arma las tres ediciones con los mismos capítulos (cap_a, cap_b, cap_c, cap_v).
const CAPS = [...require('./cap_a.js'), ...require('./cap_b.js'), ...require('./cap_c.js'), ...require('./cap_v.js')]
const HOJAS = {
  G: { t: 'hoja', x: 'Hoja de gerencia', titulo: 'GERENCIA: TU DÍA', sub: 'Pídele al bot', items: [
    ['7:30 a. m.', 'El día del equipo: mira 🔥 urgente y 📭 sin acuse'], ['Durante el día', 'Asigna con + PROGRAMAR o escríbele al bot'],
    ['6:00 p. m.', 'Cierre: mira ⚠️ y ventas detenidas'], ['11:30 p. m.', 'Resumen: cobrado y pendientes'],
    ['Domingo 8:00 p. m.', 'Semanal para la reunión del lunes'], ['Privacidad', '🔒 Solo gerencia: no sale en ningún grupo'],
  ], frases: ['mi agenda', 'pendientes de Cami', 'cumplimiento', 'pagos de hoy', 'leads sin atender', 'morosos de Praderas', 'semanal pasada', 'tarea Lucía viernes llamar al notario'],
    pie: 'Los reportes con montos salen solo en URBIS · Gerencia · Lo privado se ve en el panel · Decide sobre lo que se arrastra: se hace, se pausa con motivo o se quita' },
  A: { t: 'hoja', x: 'Hoja del equipo', titulo: 'TU DÍA POR TELEGRAM', sub: 'Responde así', items: [
    ['7:30 a. m.', 'Lee tu día'], ['30 min antes', 'Te avisa · responde LISTO'], ['11:00 a. m.', 'Pase de lista · responde números'],
    ['4:30 p. m.', 'Última lista · cierra o reprograma'], ['5:30 p. m.', '¿Algo extra? (si ya respondiste)'], ['6:00 p. m.', 'Cierre del día'],
  ], frases: ['LISTO', '1 y 3', '2 todavía no', '2 va 4 de 6', '1 en pausa hasta el jueves, falta la firma', '3 pásala al viernes a las 9', 'anota recoger los planos el lunes', '📷 foto + «2 listo»'],
    pie: '«ok», «ya» y «gracias» no cierran tareas · Lo nuevo se guarda al tocar ✅ Anotar · El bot responde por privado, no en el grupo' },
  V: { t: 'hoja', x: 'Hoja del vendedor', titulo: 'TU DÍA DE VENTAS', sub: 'No te olvides', items: [
    ['Al empezar', '⏰ Toca hoy o está vencido'], ['Cada contacto', 'Una nota y el siguiente paso con fecha'],
    ['No contesta', '📵 No respondió: se agenda solo'], ['Para cotizar', '🏷️ Lotes → toca el lote → Enviar por WhatsApp'],
    ['Quiere apartar', 'Avisa al momento a la oficina'], ['Tu avance', '🏆 Mi meta'],
  ], frases: ['Nombre real y de dónde salió', 'Siguiente paso con hora', 'Solo bonos vigentes', 'La lista de precios de hoy', 'Voucher a la oficina'],
    pie: 'panel.urbisgroupinmobiliaria.com/vendedores · Conecta tu Telegram para recibir avisos · Tu clave y tu PIN son solo tuyos' },
}
const ED = {
  gerencia: { l: 'G', archivo: 'Manual-Gerencia', edicion: 'Edición Gerencia', sub: 'Cómo el sistema sigue cada tarea, cada prospecto y cada venta, y qué reporta a gerencia sin que nadie pregunte.', nota: 'Uso interno de gerencia: contiene configuración y reportes con montos. No lo reenvíes.' },
  administracion: { l: 'A', archivo: 'Manual-Administracion', edicion: 'Edición Administración', sub: 'Tu día con el asistente de Urbis: tareas, prospectos, visitas, reservas y ventas, paso a paso.', nota: 'Para el equipo de administración.' },
  asesores: { l: 'V', archivo: 'Manual-Asesores', edicion: 'Edición Asesores', sub: 'Tus prospectos, tus cotizaciones y tu meta, todo desde el celular.', nota: 'Para los vendedores.' },
}
const VIDEO = { 1: 'Los grupos y el bot', 2: 'Tu día por Telegram', 3: 'Tareas en el panel', 4: 'Prospectos, llamadas y visitas', 5: 'Del lote a la venta', 6: 'Precios, bonos y subidas', 7: 'Los reportes', 8: 'El vendedor en su celular' }
function edicion(clave) {
  const e = ED[clave], va = x => !x.ed || x.ed.includes(e.l)
  const caps = CAPS.filter(c => c.ed.includes(e.l)).map(c => ({ ...c, b: c.b.filter(va) }))
  return { ...e, clave, titulo: 'Manual del seguimiento', fecha: 'Versión 1 · Diciembre de 2026', caps, hoja: HOJAS[e.l], VIDEO }
}
module.exports = { edicion, HOJAS, ED }
