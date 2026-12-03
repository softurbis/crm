// Respuestas REALES del bot publicado para el guion del video (persona y tareas inventadas).
require('/root/crm/agente/node_modules/dotenv').config({ path: '/root/crm/agente/.env' })
const { createClient } = require('/root/crm/agente/node_modules/@supabase/supabase-js')
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)
const SEG = require('/root/crm/agente/seguimiento_ia.js')({ supabase, log: () => {}, clave: process.env.ANTHROPIC_API_KEY })
const t = (n, title, x = {}) => ({ n, id: 'x' + n, title, status: 'pendiente', slot: 'manana', time: null, asked_at: null, ...x })
const P = '2026-12-02T16:00:00Z'
const casos = [
  ['aviso 09:41', '09:41', [t(1, 'LLAMAR A LA SRA. ROSA POR SU SEPARACIÓN', { time: '09:30' }), t(2, 'VISITA AL TERRENO CON EL TOPÓGRAFO', { time: '15:00', slot: 'tarde' }), t(3, 'ENVIAR LOS CONTRATOS A LA NOTARÍA'), t(4, 'COLOCAR 6 LETREROS EN LA CARRETERA')], 'Ya la llamé, quedó en venir el viernes a separar'],
  ['pase 11:06', '11:06', [t(1, 'ENVIAR LOS CONTRATOS A LA NOTARÍA', { asked_at: P }), t(2, 'COLOCAR 6 LETREROS EN LA CARRETERA', { asked_at: P }), t(3, 'VISITA AL TERRENO CON EL TOPÓGRAFO', { time: '15:00', slot: 'tarde' })], 'La 1 en pausa, la notaría no atiende hasta el jueves. La 2 va 4 de 6'],
  ['anota', '12:20', [t(1, 'VISITA AL TERRENO CON EL TOPÓGRAFO', { time: '15:00', slot: 'tarde' })], 'anota recoger los planos el lunes a las 10'],
  ['mover', '16:34', [t(1, 'VISITA AL TERRENO CON EL TOPÓGRAFO', { time: '15:00', slot: 'tarde', asked_at: P })], 'pásala al jueves a las 9'],
  ['lluvia', '16:34', [t(1, 'VISITA AL TERRENO CON EL TOPÓGRAFO', { time: '15:00', slot: 'tarde', asked_at: P })], 'no se pudo, llovió. La hacemos el viernes a las 9'],
  ['todavía no', '16:34', [t(1, 'ENVIAR LOS CONTRATOS A LA NOTARÍA', { asked_at: P })], '1 todavía no'],
]
;(async () => {
  for (const [que, hora, tareas, texto] of casos) for (let i = 0; i < 2; i++) {
    const r = await SEG.interpretar({ nombre: 'Lucía', hoy: '2026-12-02', hora, tareas, texto })
    console.log('[' + que + '] ' + (r.acciones.map(a => a.n + '→' + a.estado + (a.motivo ? ':' + a.motivo : '') + (a.fecha ? ' ' + a.fecha : '') + (a.hora ? ' ' + a.hora : '') + (a.avance_total ? ' ' + a.avance_hecho + '/' + a.avance_total : '')).join(' | ') || '-') + (r.nuevas.length ? '  NUEVA ' + r.nuevas.map(n => n.texto + ' ' + n.fecha + ' ' + (n.hora || '')).join(' / ') : '') + '\n    ' + (r.respuesta || r.pregunta) + (r.descartadas ? ' [descartadas ' + r.descartadas + ']' : ''))
  }
})()
