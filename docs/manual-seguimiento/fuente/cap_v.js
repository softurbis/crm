// Edición ASESORES: todo en el celular.
module.exports = [
  { ed: 'V', t: 'Tu primer día en 10 minutos', b: [
    { t: 'p', x: 'Todo tu trabajo está en el celular: tus prospectos, los lotes con su precio, tus chats y tu meta. Se prepara una sola vez. Los nombres, lotes y montos de las pantallas son inventados. 🎬 Mira el **video 8: El vendedor en su celular**.' },
    { t: 'lado', img: 'a-entrar', ancho: 50, pasos: [
      'Abre **panel.urbisgroupinmobiliaria.com/vendedores** en Chrome (Android) o Safari (iPhone).',
      'Escribe **tu celular** y la **clave** que te mandaron. Toca **Entrar**.',
      'Guárdalo como app: en Android, menú ⋮ → **Agregar a pantalla principal**; en iPhone, Compartir → **Agregar a inicio**.',
      'En **👤 Mi cuenta → 🔑 Mi contraseña** cambia tu clave y crea tu **PIN** de 4 a 6 números.',
    ] },
    { t: 'h2', x: 'Conecta tu Telegram' },
    { t: 'lado', img: 'vincular', ancho: 60, pasos: [
      'En Telegram busca **@UrbisAgenteBot** y toca **Iniciar**.',
      'Toca **📱 Compartir mi número** y acepta.',
      'Espera **✅ ¡Listo!**. Por ahí te llegan tus recordatorios.',
    ] },
    { t: 'nota', tipo: 'aviso', x: 'Sin Telegram conectado trabajas igual, pero **no te llega ningún aviso**. Si el bot dice que tu número no está registrado, avisa a la oficina.' },
  ] },
  { ed: 'V', t: 'Tu día', b: [
    { t: 'img', img: 'reloj-v', ancho: 160 },
    { t: 'trio', imgs: ['av-buenos', 'av-asigna', 'av-record'], pies: ['8:00 a. m.', 'Cuando te asignan', '30 minutos antes'] },
    { t: 'lista', l: ['El saludo llega entre las 8:00 a. m. y las 8:00 p. m., solo si tienes prospectos para hoy o vencidos.', 'Si el siguiente paso no tiene hora, el recordatorio sale a las 9:00 a. m. de ese día.', 'Después de cada contacto: **una nota y el siguiente paso**. Eso es todo.'] },
  ] },
  { ed: 'V', t: 'Mis prospectos', b: [
    { t: 'lado', img: 'a-prospectos', ancho: 58, partes: [
      { h: 'Lo primero de la mañana', x: 'Toca **⏰ Toca hoy o está vencido**. El número rojo de abajo te dice cuántos son.' },
      { h: 'Los cuadros de arriba', l: ['Los que te tocan hoy o están vencidos', 'Los que tienes en seguimiento', 'Los que no tienen siguiente paso: ponles fecha', 'Los ganados'] },
      { h: 'Solo ves los tuyos', x: 'Los que te asignaron y los que registraste tú.' },
    ] },
    { t: 'lado', img: 'a-nuevo', ancho: 58, partes: [
      { h: 'Registrar uno nuevo', l: ['Nombre y celular de 9 dígitos', 'Proyecto y **de dónde salió**', 'Qué le interesa y una primera nota', 'Toca **Guardar prospecto**'] },
      { h: 'Si ya existe', x: 'No se duplica: si es tuyo, abre su ficha; si lo atiende otro, te dice quién; si está libre, pide a la oficina que te lo asigne.' },
    ] },
    { t: 'h2', x: 'La ficha' },
    { t: 'lado', img: 'a-ficha', ancho: 58, partes: [
      { h: 'Arriba', l: ['**📞 Llamar** y **💬 WhatsApp** con un toque', '**🏷️ Cotizarle un lote**'] },
      { h: 'En qué va', x: 'Nuevo, contactado, interesado, visita, negociación, ganado o perdido. Perdido pide el motivo.' },
      { h: 'Temperatura', x: '❄️ Frío, 🌤️ tibio o 🔥 caliente.' },
      { h: 'Siguiente paso', x: 'Qué harás, con qué (📞🎥💬🚗), qué día y a qué hora. Con hora, te avisa 30 minutos antes.' },
      { h: 'Se guarda sola', x: 'No hay botón de guardar.' },
    ] },
    { t: 'lado', img: 'a-llamada', ancho: 58, pasos: [
      'En **Notas** toca **📞 Llamada**.',
      'Marca **✅ Respondió** o **📵 No respondió**.',
      'Escribe qué dijo. Toca **Guardar nota**.',
      'Pon el siguiente paso.',
    ] },
    { t: 'h2', x: 'Cuando no contesta' },
    { t: 'img', img: 'd-silencio', ancho: 172 },
    { t: 'p', x: 'El sistema te agenda solo el siguiente intento. Al quinto te pregunta cómo cerrarlo: se despidió, lo pensará (vuelve en 30 días) o no responde.' },
    { t: 'nota', tipo: 'aviso', x: '«No respondió» **reemplaza** el siguiente paso que tenía. Si ya habían pactado una fecha, vuelve a ponerla.' },
  ] },
  { ed: 'V', t: 'Cotizar un lote', b: [
    { t: 'lado', img: 'a-lotes', ancho: 58, partes: [
      { h: '🏷️ Lotes', x: 'Elige el proyecto. Arriba ves los **bonos vigentes** y el precio de cada color.' },
      { h: 'Buscar lo que puede pagar', l: ['Elige el plazo', 'En **Paga al mes hasta S/** escribe su presupuesto', 'O toca un lote en el plano'] },
      { h: 'En gris', x: 'Los separados y vendidos: no se ofrecen.' },
    ] },
    { t: 'lado', img: 'a-cotiza', ancho: 58, partes: [
      { h: 'La cotización', l: ['Precio, inicial y saldo. La **inicial se puede cambiar**', 'La cuota al mes, por semana y por día', 'El precio al contado y con cuánto separa, si el proyecto lo tiene'] },
      { h: 'Mandarla', x: '**Enviar por WhatsApp** o **Copiar cotización**. El mensaje ya va armado.' },
    ] },
    { t: 'lado', img: 'a-listaprecios', ancho: 58, partes: [
      { h: '🖨 Lista de precios', x: 'Todos los disponibles con su área, color y precio por m². Para imprimir o guardar en PDF.' },
      { h: 'Siempre la de hoy', x: 'Los precios cambian. **No uses listas viejas**: ábrela cada vez.' },
    ] },
    { t: 'nota', tipo: 'aviso', x: 'Solo ofrece los bonos que salen en **Bonos vigentes**, con sus condiciones. Si el cliente pide otro, pregunta a la oficina antes de prometer.' },
  ] },
  { ed: 'V', t: 'Chats y visitas', b: [
    { t: 'lista', l: [
      '**💬 Chats:** las conversaciones de WhatsApp de los prospectos que tienes asignados.',
      'Puedes escribirle libremente durante las **24 horas** siguientes a su último mensaje. Pasadas esas horas, WhatsApp no deja: llámalo o escríbele desde tu celular.',
      '**Visitas:** coordina con la oficina para que la programe con hora y punto de encuentro. Pide que pongan tu celular como encargado: así te llega el recordatorio. Al cliente le llega solo si escribió en las últimas 24 horas, así que confírmale tú. Al volver, cuenta cómo fue: la oficina la cierra con su resultado.',
      'Poner el estado «Visita» en la ficha **no** programa la visita.',
    ] },
  ] },
  { ed: 'V', t: 'Mi meta', b: [
    { t: 'lado', img: 'a-meta', ancho: 60, partes: [
      { h: '🏆 Mi meta del mes', l: ['Cuántas ventas llevas de tu meta, por ejemplo 2 de 4', 'Lo cobrado de tus ventas', 'Tu comisión por cobrar y la pagada este mes', 'Tus viáticos y tu bono'] },
      { h: 'Qué cuenta', x: 'Las ventas del mes **con la inicial cobrada**. Una separación todavía no cuenta.' },
      { h: 'Tu bono', x: 'Si llegas a la meta ganas el bono fijo; si se fijó un porcentaje, se suma sobre lo cobrado.' },
    ] },
    { t: 'p', x: 'Si un número no cuadra, avisa a la oficina con el lote y la fecha.' },
  ] },
  { ed: 'V', t: '¿Qué pasa si…?', b: [
    { t: 'tabla', anchos: [40, 60], cab: ['Situación', 'Qué haces'], filas: [
      ['Olvidé mi clave', 'Pídele una nueva a la oficina.'],
      ['Me pide un PIN', 'Pasaron 30 minutos. Escribe el tuyo. Si lo fallas 5 veces, entra con tu clave.'],
      ['No me llegan avisos', 'Conecta tu Telegram con el mismo celular con el que entras.'],
      ['Un prospecto no aparece', 'No está asignado a ti. Pregunta a la oficina.'],
      ['Quiero pasarle un prospecto a otro', 'Lo hace la oficina.'],
      ['El cliente quiere apartar un lote', 'Avisa al momento a la oficina: se registra la reserva o la separación con su voucher.'],
      ['El lote que cotizé ya no está', 'Alguien lo separó. Ofrece otro del mismo color o pide a la oficina que lo anote en la lista de espera.'],
      ['El cliente manda su voucher', 'Reenvíalo a la oficina. **Nunca recibas dinero en efectivo sin avisar.**'],
      ['Compró', 'La oficina registra la venta y tu prospecto pasa solo a **Ganado**. Si no cambió, ponlo tú.'],
      ['¿Puedo preguntarle al bot por lotes o clientes?', 'No: por Telegram te llegan tus avisos. Los lotes y precios están en 🏷️ Lotes.'],
    ] },
  ] },
]
