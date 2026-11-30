// CONSORCIO GENERAL (30 nov 2026, pedido del dueño): hay gastos que no son de un proyecto,
// son del consorcio de todos (p. ej. un adelanto a cuenta de utilidades). Viven en su propia
// fila de `projects`, marcada con empresa = 'CONSORCIO' (sql/257), para usar el MISMO circuito
// de Gastos: solicitud, dos firmas, voucher, constancia y avisos.
// No es un proyecto: solo existe en Gastos. Toda pantalla que liste proyectos la deja fuera
// (ProjectContext la aparta; las que consultan la tabla usan .neq('empresa', EMPRESA_CONSORCIO)).
export const EMPRESA_CONSORCIO = 'CONSORCIO'
export const esConsorcio = p => p?.empresa === EMPRESA_CONSORCIO
// la dirección de Gastos del consorcio (las demás van a Gastos del proyecto elegido)
export const RUTA_GASTOS_CONSORCIO = '/gastos?consorcio=1'
