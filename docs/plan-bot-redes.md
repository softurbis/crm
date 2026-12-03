# Plan: el agente en Instagram y Messenger, y los comentarios de los proyectos

> Dueño, 7-oct-2026: *"cómo haré que el bot responda por wsp e instagram igual
> que en el cholao y que también pueda responder comentarios de los proyectos"*.
> Base: lo que se armó para El Cholao (`POS Cholao/docs/plan-bot-redes.md`).

## 1. Lo que decidió el dueño (7-oct)

| Tema | Decisión |
|---|---|
| Páginas | **Mixto**: algunos proyectos tienen su propia página de Facebook / Instagram y otros salen en la de Urbis. Century (Praderas de Pucallpa) va aparte, con su propio dueño y marca. |
| Mensajes de Instagram / Messenger | **El agente atiende ahí mismo y pide el celular** (para registrar el lead y seguir por WhatsApp). No se deriva a WhatsApp de entrada. |
| Comentarios | **Primero sugerir**: el bot arma la respuesta y una persona la aprueba en el panel antes de publicarla. Después se pasa a automático por tipo. |
| App de Meta | **La de C-Soft** (id `1610624240443608`, portafolio csoft.pe, negocio verificado el 2-oct). Una sola verificación y revisión sirve para Urbis, la cobranza del 986 y otros clientes. |

## 2. Dónde estamos

- **WhatsApp:** el agente de ventas (Claude, `agente/ventas_ia.js` dentro de
  `agente-urbis`) atiende **Las Praderas de Cashibo (960 487 000)** y **Las Brisas
  de Cashibo (955 238 658)** desde el primer mensaje, con números de celular normales
  (Baileys). El número define el proyecto. Los demás proyectos siguen con el bot de
  flujo; sumar el agente a otro proyecto pide su manual de ventas.
- **Redes que el panel conoce** (Proyectos → links, 7-oct): Brisas de Cashibo
  (Facebook + Instagram propios), El Triunfo de Neshuya (Facebook), El Encanto de
  Campo Verde (Facebook). Praderas de Cashibo, Ruta 27 y los demás: sin link (¿van
  en la página de Urbis?). **Falta confirmar la lista con el dueño.**
- **App C-Soft:** verificación del negocio APROBADA (2-oct); verificación de acceso
  enviada (7-oct, ~5 días); revisión de la app enviada el 7-oct **solo con permisos de
  WhatsApp** (~20 días). Publicada con acceso estándar.

## 3. Cómo funcionaría

### Mensajes (Instagram y Messenger)
- Cada página / cuenta de Instagram queda ligada a un proyecto (tabla nueva en la
  base). En la página de Urbis, que muestra varios proyectos, el agente averigua cuál
  por el anuncio o la publicación de donde viene la persona (Meta lo manda en el
  primer mensaje cuando sale de un anuncio) y si no, pregunta.
- El mismo agente de ventas responde: precios, cuotas y lotes de la base, fotos,
  manual, agenda la visita. Diferencias con WhatsApp: no sabe el teléfono → **lo pide**
  para registrar el lead; sin celular igual responde, pero la visita y el pase al asesor
  necesitan el número. En Instagram no hay botones (solo respuestas rápidas) ni negritas.
- Los chats aparecen en la **bandeja del panel** junto a los de WhatsApp, con su ícono
  (📸 Instagram, 💬 Messenger). Si una persona contesta desde la bandeja de Meta, el
  agente se calla en ese chat (igual que el celular en WhatsApp).
- Ventana de Meta: se responde dentro de las 24 h desde el último mensaje del cliente.
  El seguimiento de días después va por WhatsApp (por eso se pide el celular).
- Costo: Instagram y Messenger no cobran por mensaje; solo se paga la IA.

### Comentarios (publicaciones y anuncios)
- Meta avisa cada comentario. La IA lo clasifica y **propone** la respuesta:

| Tipo | Ejemplo | Lo que propone |
|---|---|---|
| Pregunta | "precio", "info", "¿dónde queda?", "¿tiene luz?" | respuesta corta en público + un mensaje privado con el detalle y el pedido del celular |
| Interés | "me interesa", "quiero separar" | "te escribimos por interno" + privado |
| Elogio | "bonito proyecto" | agradecer (o solo me gusta en Facebook) |
| Queja / reclamo | "no me entregan", "estafa" | **no** responde: aviso por Telegram con una respuesta sugerida |
| Etiqueta a otro | "@ana mira" | nada |
| Insulto / spam / competencia | links, ofensas | ocultar |

- En el panel, pantalla **Comentarios**: la cola por aprobar (con la foto de la
  publicación), aprobar de un toque, corregir o descartar; respondidos, ocultos y
  escalados. Interruptor por proyecto: sugerir / automático por tipo.
- Guardas desde el primer día: precios, áreas, cuotas e iniciales **solo de la base**;
  una respuesta por persona y publicación; tope por hora; no responder en
  publicaciones de más de 30 días; respuestas variadas. El tono sale de la guía de
  respuestas a comentarios de Urbis.

## 4. Las piezas

| Dónde | Qué |
|---|---|
| **C-Soft** (`POS Comercial`, panel csoft.men) | Agregar **Messenger** e **Instagram** a la app; botón "Conectar página" (inicio de sesión con Facebook para empresas, con permisos de páginas) para que cada negocio conecte sus páginas; recibir los avisos de páginas e Instagram y **reenviarlos** al sistema de cada negocio (igual que el reenvío de WhatsApp que ya existe); entregar el token de la página al servidor del negocio por un canal seguro (nunca por chat). |
| **CRM — servidor** | Ruta nueva en `hook.urbisgroupinmobiliaria.com` que recibe el reenvío (firma con el secreto de la app C-Soft); traduce cada mensaje al formato del agente con el chat `ig:<id>` / `fb:<id>`; el envío pasa a ser por canal (Graph API para Instagram/Messenger, Baileys para WhatsApp). Comentarios: guardar, clasificar con la IA, proponer, y publicar lo aprobado. |
| **CRM — base** | `redes_cuentas` (página / Instagram → proyecto, activo, modo de comentarios), canal en los chats, `redes_comentarios` (red, publicación, autor, texto, tipo, estado, respuesta propuesta, respuesta enviada, quién aprobó). Funciones nuevas sin permiso para anon. |
| **CRM — panel** | Bandeja con los tres canales; pantalla Comentarios; en Proyectos, qué página e Instagram tiene cada uno. |

## 5. Las etapas

0. **Meta (el dueño, con guía de a un paso, en la sesión de C-Soft):** confirmar qué
   páginas e Instagram tiene cada proyecto y que estén en el portafolio de Urbis
   (Century en el suyo); Instagram profesional y vinculado a su página; en cada
   Instagram *Configuración → Mensajes → permitir acceso a los mensajes*; agregar
   Messenger e Instagram a la app C-Soft; webhooks de Página e Instagram.
1. **CRM sin Meta (se puede empezar ya):** base, panel de Comentarios en modo sugerir,
   bandeja con canales, el agente con envío por canal. Se prueba con avisos de Meta
   simulados, como en El Cholao.
2. **Conectar y probar con cuentas que tienen rol en la app** (antes de la revisión,
   Meta solo entrega mensajes y comentarios de esas cuentas).
3. **Segunda revisión de la app C-Soft** con los permisos de Messenger e Instagram
   (`pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`,
   `pages_manage_engagement`, `pages_read_user_content`, `instagram_basic`,
   `instagram_manage_messages`, `instagram_manage_comments`, `business_management`).
   Pide un video por permiso mostrando el uso. Se manda cuando termine la de WhatsApp
   (o junto, si Meta deja) — de días a semanas.
4. **Prender con el público:** el día que se conecta, apagar las respuestas automáticas
   de Meta Business Suite (saludo, preguntas frecuentes, palabras clave) para que no se
   crucen con el agente. Comentarios en sugerir; después, automático por tipo.

## 6. Riesgos

- **La revisión de Meta** puede pedir correcciones y demorar. La etapa 1 no depende de ella.
- **Responder en público es la cara de cada proyecto:** por eso se empieza sugiriendo y
  las quejas siempre las ve una persona.
- **Proyectos independientes:** cada página responde solo por su proyecto y su marca;
  Century nunca habla como Urbis ni al revés.
- **Token de la página:** si vence o se revoca, ese canal se calla; el panel lo avisa.
