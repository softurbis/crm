// CONTENIDO del capítulo piloto. De aquí salen el PDF y el Word (mismo texto).
// Bloques: h1, h2, p, pasos, tabla, img, lado (texto + pantalla), nota, lista, dos, salto
module.exports = {
  titulo: 'Tu día por Telegram',
  manual: 'Manual del seguimiento de tareas',
  edicion: 'Edición Administración',
  capitulo: 'Capítulo 2 · Piloto',
  fecha: 'Diciembre de 2026',
  bloques: [
    { t: 'h1', x: 'En un minuto' },
    { t: 'p', x: 'El asistente de Urbis (**@UrbisAgenteBot**) te acompaña por Telegram durante el día: te dice qué te toca, te avisa a tiempo y te pregunta cómo va cada tarea. Con lo que respondes, todos saben en qué está el trabajo sin llamadas ni planillas.' },
    { t: 'dos',
      a: { h: 'El bot lo hace solo', l: ['Te manda tu día a las 7:30', 'Te avisa 30 minutos antes de cada tarea con hora', 'Te pregunta cómo vas a las 11:00 y a las 16:30', 'Pasa a mañana lo que quedó abierto', 'Arma el resumen de gerencia a las 18:00'] },
      b: { h: 'Tú solo haces esto', l: ['Responder cuando te pregunta', 'Avisar si algo se traba o cambia de fecha', 'Mandar la foto cuando la tarea necesita prueba', 'Tocar ✅ Recibido cuando te asignan algo'] } },
    { t: 'nota', tipo: 'ok', x: '**La regla de oro:** responde con los **números** de la lista. «1 y 3» nunca se presta a confusión.' },
    { t: 'nota', tipo: 'aviso', x: '**Es nuevo.** El seguimiento por Telegram se estrena con el equipo en diciembre de 2026. Si algo no funciona como dice aquí, avísalo en el grupo URBIS · Administración.' },

    { t: 'h1', x: 'Tu primer día en 10 minutos', salto: true },
    { t: 'p', x: 'Se hace una sola vez, desde tu celular.' },
    { t: 'lado', img: 'vincular', ancho: 80, pasos: [
      'Abre Telegram, toca la lupa y busca **@UrbisAgenteBot**. Entra y toca **Iniciar**.',
      'Toca el botón **📱 Compartir mi número** que aparece abajo. Telegram te pide confirmar: acepta.',
      'Espera el mensaje **✅ ¡Listo!** con tu nombre. Ya quedaste conectado.',
      'Escribe **hola** para ver todo lo que puedes consultar.',
      'Mantén presionado el chat y toca **Fijar**, para tenerlo siempre arriba. Deja encendidas las notificaciones.',
    ] },
    { t: 'h2', x: 'Si no te reconoce' },
    { t: 'tabla', anchos: [40, 60], cab: ['Qué te dice', 'Qué haces'], filas: [
      ['«Tu número no está registrado en el sistema»', 'Pídele al administrador que te agregue en Usuarios o en Tareas del equipo, con el mismo número de tu Telegram.'],
      ['En el sistema figuras con otro número', 'Escribe **/soy** y ese número, por ejemplo **/soy 51999888777**. Te llega un código de 6 números por WhatsApp: escríbelo en el chat. Vence en 5 minutos.'],
      ['«Ese no es tu número»', 'Usa el botón **📱 Compartir mi número**; no reenvíes el contacto de otra persona.'],
    ] },
    { t: 'nota', tipo: 'aviso', x: 'El bot nunca te pide contraseñas. El código de 6 números es solo para ti: no lo compartas en ningún grupo.' },

    { t: 'h1', x: 'El reloj de tu día', salto: true },
    { t: 'p', x: 'Estas son las horas de hoy; gerencia puede cambiarlas desde el panel. Si en el día no tienes tareas, el bot no te escribe.' },
    { t: 'img', img: 'reloj', ancho: 172 },
    { t: 'lista', l: [
      '**A las 11:00** pregunta solo lo de la mañana. **A las 16:30** pregunta todo lo que siga abierto, también lo que en la mañana contestaste «todavía no».',
      'Si no respondes, **45 minutos después** te lo recuerda una sola vez.',
      'La pregunta de las 17:30 llega solo si ese día tuviste tareas.',
    ] },

    { t: 'h1', x: 'La mañana: tu día y el aviso antes de la hora', salto: true },
    { t: 'lado', img: 'saludo', ancho: 80, partes: [
      { h: '7:30 · Tu día', x: 'Lees tus tareas del día en orden. Las que tienen hora van con su hora.' },
      { h: 'Además puede traer', l: ['🔥 **Urgente:** lo que se arrastró 3 veces o lleva 3 días hábiles sin novedad', '📭 Tareas que te asignaron y no confirmaste', '⏳ Lo que espera respuesta hace 3 días o más', '📅 Los próximos 3 días'] },
    ] },
    { t: 'lado', img: 'aviso', ancho: 80, partes: [
      { h: '30 minutos antes · El aviso', x: 'Cuando la termines, responde **LISTO**: se cierra esa tarea.' },
      { h: 'O cuéntalo con tus palabras', x: 'Lucía escribió «Ya la llamé, quedó en venir el viernes a separar». El bot cerró la tarea y le propuso anotar lo del viernes.' },
      { h: 'Importante', x: 'Lo nuevo **no se guarda** hasta que tocas **✅ Anotar**. Si tocas **✖ No**, se descarta.' },
    ] },

    { t: 'h1', x: 'El pase de lista: cómo responder', salto: true },
    { t: 'p', x: 'El bot te manda tus tareas numeradas. Responde como hablas; si usas los números, mejor.' },
    { t: 'lado', img: 'pase', ancho: 80, partes: [
      { h: 'En un solo mensaje', x: 'Puedes contestar varias tareas a la vez, cada una con su estado.' },
      { h: 'Si algo se traba, dilo', x: 'Di la causa y hasta cuándo. La tarea queda en pausa y ese día vuelve sola a tu lista.' },
      { h: 'Si avanzaste', x: 'Di cuánto: «va 4 de 6». Queda en proceso con su avance.' },
    ] },
    { t: 'tabla', anchos: [46, 54], cab: ['Si escribes', 'El bot entiende'], filas: [
      ['**LISTO**', 'Todo lo que te preguntó en esa lista quedó hecho'],
      ['**1 y 3**', 'Hechas la 1 y la 3. Lo demás sigue abierto'],
      ['**todas menos la 2**', 'Hechas todas; la 2 sigue pendiente'],
      ['**1 todavía no**', 'Sigue para hoy. Te la vuelve a preguntar a las 16:30'],
      ['**2 va 4 de 6**', 'En proceso, con su avance'],
      ['**1 en pausa, la notaría no atiende hasta el jueves**', 'Pausada, con el motivo y la fecha en que vuelve'],
      ['**1 pásala al jueves a las 9**', 'Cambia de día y de hora'],
      ['**2 listo** (más tarde)', 'Cierra lo que habías dejado en proceso o en pausa'],
    ] },
    { t: 'nota', tipo: 'aviso', x: '**No cierran ninguna tarea:** «ok», «gracias», «ya» o «sí» sueltos. Si respondes «listo» cuando ya contestaste una parte, el bot te pregunta por el resto: dile **TODO LISTO** o los números.' },

    { t: 'h1', x: 'Durante el día', salto: true },
    { t: 'lado', img: 'asigna', ancho: 74, partes: [
      { h: 'Te asignan una tarea', x: 'Te llega al momento. Toca **✅ Recibido** o la fecha en que la entregas.' },
      { h: 'Qué pasa al tocar', l: ['Quien te la dio recibe tu respuesta', 'Si eliges una fecha posterior, la tarea pasa a ese día', 'Si no tocas nada, en 24 horas gerencia la ve como «sin acuse»'] },
    ] },
    { t: 'lado', img: 'anota', ancho: 74, partes: [
      { h: 'Anotar algo nuevo', x: 'Escribe **anota** y lo que sea, con su día y hora. Funciona a cualquier hora.' },
      { h: 'También sirve', x: '«agenda…», «recuérdame…», «hay que…» o «tengo que…».' },
    ] },
    { t: 'lado', img: 'foto', ancho: 74, partes: [
      { h: 'Mandar evidencia', x: 'Manda la foto, el PDF o el audio con el **número de la tarea en el texto**. Si agregas «listo», además la cierra.' },
      { h: 'Ten en cuenta', l: ['Hasta 20 MB por archivo; lo más pesado se sube en el panel', 'Si olvidas el número, el bot te muestra tu lista y te pide mandarlo otra vez', 'Queda guardada en la tarea (📎 en el panel)'] },
    ] },

    { t: 'h1', x: 'El cierre del día', salto: true },
    { t: 'lado', img: 'tarde', ancho: 80, partes: [{ h: '16:30 · Lo que sigue abierto', x: 'Es tu última lista. Si ya está todo, **LISTO**. Si algo no saldrá hoy, di por qué o pásalo a otro día.' }] },
    { t: 'lado', img: 'extra', ancho: 80, partes: [{ h: '17:30 · Algo extra', x: 'Si hiciste algo que no estaba en tu lista, cuéntalo: queda como **EXTRA** y suma a tu día. Si no, responde **NO**.' }] },
    { t: 'p', x: 'A las **18:00** se cierra. Gerencia recibe lo cumplido, lo que está en proceso, lo pausado con su motivo y lo que faltó.' },

    { t: 'h1', x: 'Qué pasa con cada tarea', salto: true },
    { t: 'img', img: 'vida', ancho: 176 },
    { t: 'lista', l: [
      'Las **rutinas** no se arrastran: se crean solas cada vez que tocan.',
      'Si pausas sin decir fecha, la tarea queda en pausa hasta que la retomes.',
      'Pasan solas las tareas abiertas de los últimos 14 días; las más viejas quedan en su fecha, a la vista en el panel.',
    ] },

    { t: 'h2', x: 'Lo que puedes consultar' },
    { t: 'p', x: 'Escribe la palabra en el chat del bot:' },
    { t: 'tabla', anchos: [30, 70], cab: ['Palabra', 'Qué te responde'], filas: [
      ['**agenda**', 'Tu día por hora'], ['**pendientes**', 'Lo tuyo sin cerrar hoy'], ['**llamadas**', 'A quién llamar hoy'], ['**visitas**', 'Las próximas visitas programadas'],
      ['**lote V-1**', 'La ficha de un lote'], ['**cliente Percy**', 'El estado de cuenta de un cliente'], ['**morosos de Praderas**', 'Los atrasados de un proyecto'], ['**hola**', 'La lista completa'],
    ] },

    { t: 'h1', x: '¿Qué pasa si…?', salto: true },
    { t: 'tabla', anchos: [38, 62], cab: ['Situación', 'Qué pasa y qué haces'], filas: [
      ['No respondí en todo el día', 'A las 18:00 queda «sin respuesta» y mañana vuelve a tu lista con ↪×1.'],
      ['Marqué hecha una que no estaba', 'El bot no la reabre por el chat. Corrígela en el panel (Tareas del equipo) o pídelo en el grupo.'],
      ['Toqué ✖ No por error', 'Vuelve a escribir «anota…» y toca ✅ Anotar.'],
      ['Escribí antes de que me pregunte', 'Solo se registra si ya te avisó de esa tarea. «anota…» funciona siempre.'],
      ['El bot no entendió', 'Te hace una pregunta corta. Respóndela con los números.'],
      ['Mandé una nota de voz', 'Se guarda como evidencia si lleva el número, pero el bot todavía no la escucha. Escríbelo.'],
      ['Me voy de permiso o vacaciones', 'Avisa para que registren tu ausencia en el panel: tus tareas pasan a tu reemplazo.'],
      ['Cambié de número o de celular', 'Escribe **/desvincular** y vuelve a tocar 📱 Compartir mi número.'],
      ['No tengo Telegram a la mano', 'Entra al panel → Tareas del equipo → ☀️ Mi Día y márcalas ahí. Es la misma lista.'],
      ['Escribí mi avance en el grupo', 'En los grupos el bot no lee la conversación. Escríbele por privado.'],
    ] },
    { t: 'hoja', x: 'Hoja para fijar en el grupo', salto: true, titulo: 'TU DÍA POR TELEGRAM', items: [
      ['🕢 7:30', 'Lee tu día'], ['⏰ 30 min antes', 'Te avisa · responde LISTO'], ['🕚 11:00', 'Pase de lista · responde números'],
      ['🕟 16:30', 'Última lista · cierra o reprograma'], ['🕠 17:30', '¿Algo extra?'], ['🕕 18:00', 'Cierre del día'],
    ], frases: ['LISTO', '1 y 3', '2 todavía no', '2 va 4 de 6', '1 en pausa hasta el jueves, falta la firma', '3 pásala al viernes a las 9', 'anota recoger los planos el lunes', '📷 foto + «2 listo»'],
      pie: '«ok», «ya» y «gracias» no cierran tareas · Lo nuevo se guarda al tocar ✅ Anotar · El bot responde por privado, no en el grupo' },
  ],
}
