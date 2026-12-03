// Regresiones de destinatarios y respuestas de PostgREST, sin emitir ni consultar datos reales.
// Ejecutar: node scripts/verificar-emision.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { transformSync } from 'esbuild'

const require = createRequire(import.meta.url)
const React = require('react')
function cargar(archivo, dependencias, extras = {}) {
  const { code } = transformSync(readFileSync(new URL('../' + archivo, import.meta.url), 'utf8'), { loader: 'jsx', format: 'cjs' })
  const module = { exports: {} }
  runInNewContext(code, { module, exports: module.exports, React, Date, console,
    setTimeout: fn => { queueMicrotask(fn); return 0 }, setInterval: () => 0, clearInterval() {},
    require: nombre => {
      if (!(nombre in dependencias)) throw new Error('Dependencia no simulada: ' + nombre)
      return dependencias[nombre]
    }, ...extras })
  return module.exports
}
const listo = { estado: 'listo', nombre: 'EMPRESA DE PRUEBA SAC', direccion: 'AV. PRUEBA 123', situacion: 'ACTIVO / HABIDO' }

// El RPC puede entregar una fila o una lista; el polling posterior usa maybeSingle.
for (const respuesta of [listo, [listo]]) {
  const { consultarDoc } = cargar('src/lib/consultaDoc.js', { './supabase': { supabase: { rpc: async () => ({ data: respuesta }) } } })
  const r = await consultarDoc('20601030013')
  assert.equal(r.ok, true)
  assert.equal(r.nombre, listo.nombre)
  assert.equal(r.direccion, listo.direccion)
}
let lecturas = 0
const { consultarDoc: consultarPendiente } = cargar('src/lib/consultaDoc.js', { './supabase': { supabase: {
  rpc: async () => ({ data: [{ estado: 'pendiente' }] }),
  from: () => ({ select() { return this }, eq() { return this }, maybeSingle: async () => ({ data: ++lecturas === 1 ? { estado: 'consultando' } : listo }) }),
} } })
assert.equal((await consultarPendiente('20601030013')).nombre, listo.nombre)
assert.equal(lecturas, 2)
assert.equal((await consultarPendiente('20601030013', { vivo: () => false })).ok, false)
assert.equal(lecturas, 2)
for (const rpc of [async () => { throw new Error('Sin red') }, async () => ({ error: { message: 'Could not find the function' } }), async () => ({ data: [{ estado: 'error', error: 'Proveedor sin cupo' }] })]) {
  const { consultarDoc } = cargar('src/lib/consultaDoc.js', { './supabase': { supabase: { rpc } } })
  const r = await consultarDoc('20601030013')
  assert.equal(r.ok, false)
  assert.ok(r.mensaje)
}

// Ejecuta el formulario React y sus eventos con hooks y transporte simulados.
// Se comprueba el payload real de pedirComprobante, incluyendo cambios durante consultas.
const principal = { id: 'a', full_name: 'ANA PRUEBA', doc_type: 'DNI', doc_number: '12345678', address: 'CALLE UNO', district: 'CALLERIA' }
const segundo = { id: 'b', full_name: 'LUIS PRUEBA', doc_type: 'CE', doc_number: '001234567', address: 'CALLE DOS', district: 'YARINACOCHA' }
function montar({ cliente, venta = { client: principal, co_client: segundo }, conVenta = true } = {}) {
  const slots = [], efectos = [], emitidos = [], consultas = []
  let cursor = 0, sucio = true, arbol, respuestaDoc = async () => ({ data: [listo] })
  const iguales = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
  const hooks = {
    useState(inicial) {
      const i = cursor++
      if (!slots[i]) slots[i] = { valor: typeof inicial === 'function' ? inicial() : inicial }
      return [slots[i].valor, v => {
        const nuevo = typeof v === 'function' ? v(slots[i].valor) : v
        if (!Object.is(nuevo, slots[i].valor)) { slots[i].valor = nuevo; sucio = true }
      }]
    },
    useRef(valor) { const i = cursor++; return slots[i] ||= { current: valor } },
    useMemo(fn, deps) {
      const i = cursor++
      if (!slots[i] || !iguales(slots[i].deps, deps)) slots[i] = { deps, valor: fn() }
      return slots[i].valor
    },
    useEffect(fn, deps) {
      const i = cursor++
      if (!slots[i] || !iguales(slots[i].deps, deps)) {
        const anterior = slots[i]
        slots[i] = { deps }
        efectos.push(() => { anterior?.limpiar?.(); slots[i].limpiar = fn() })
      }
    },
  }
  const db = {
    from(tabla) {
      return { select() { return this }, eq() { return this }, async limit() { return { data: [] } }, async maybeSingle() {
        return { data: tabla === 'sales' ? await venta : tabla === 'comprobantes' ? { id: 'emitido', estado: 'aceptado', pdf_url: 'prueba.pdf', tipo: 'boleta' } : listo }
      } }
    },
    async rpc(nombre, args) {
      if (nombre === 'pedir_consulta_doc') { consultas.push(args.p_doc); return respuestaDoc(args.p_doc) }
      assert.equal(nombre, 'pedir_comprobante')
      emitidos.push(args)
      return { data: 'emitido' }
    },
  }
  const compLib = cargar('src/lib/comprobantes.js', { react: hooks, './supabase': { supabase: db } })
  const docLib = cargar('src/lib/consultaDoc.js', { './supabase': { supabase: db } })
  const { EmitirComprobante } = cargar('src/components/Comprobante.jsx', {
    react: hooks, 'react-router-dom': { Link: 'a' }, '../lib/supabase': { supabase: db },
    '../lib/pagos': { soles: n => 'S/ ' + n }, '../lib/lotes': { fechaPe: f => f },
    '../lib/dialogos': {}, '../context/AuthContext': {}, '../context/ProjectContext': { logoProyecto: () => null },
    '../lib/consultaDoc': docLib, '../lib/comprobantes': { ...compLib,
      pagosParaJuntar: async () => [], emisorDelServidor: async () => null },
  })
  const props = { cliente, proyecto: { name: 'DEMO' }, lote: { mz: 'A', lt: '1' },
    grupo: { items: [{ id: 'pago', ...(conVenta ? { sale_id: 'venta' } : {}), amount: 500, date: '2026-12-02', income_type: 'cuota', installment: { installment_number: 1 } }] } }
  const nodos = n => !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodos) : [n, ...nodos(n.props?.children)]
  const texto = n => n == null || typeof n === 'boolean' ? '' : typeof n !== 'object' ? String(n) : Array.isArray(n) ? n.map(texto).join('') : texto(n.props?.children)
  return {
    emitidos, consultas,
    respuesta(fn) { respuestaDoc = fn },
    async flush() {
      for (let i = 0; i < 30; i++) {
        if (sucio) { cursor = 0; sucio = false; arbol = EmitirComprobante(props); efectos.splice(0).forEach(fn => fn()) }
        await new Promise(resolve => setImmediate(resolve))
        if (!sucio && !efectos.length) return
      }
      throw new Error('El formulario no se estabilizó')
    },
    campo(etiqueta, tipo = 'input') {
      const label = nodos(arbol).find(n => n.type === 'label' && texto(n).startsWith(etiqueta))
      assert.ok(label, 'Falta el campo: ' + etiqueta)
      return nodos(label).find(n => n.type === tipo)
    },
    boton(t) {
      const boton = nodos(arbol).find(n => n.type === 'button' && texto(n).startsWith(t))
      assert.ok(boton, 'Falta el botón: ' + t)
      return boton
    },
    haySelector() { return nodos(arbol).some(n => n.type === 'label' && texto(n).startsWith('¿A quién emitir')) },
  }
}

for (const cliente of [undefined, principal]) {
  const ui = montar({ cliente })
  await ui.flush()
  assert.ok(ui.haySelector())
  ui.campo('¿A quién emitir', 'select').props.onChange({ target: { value: '1' } })
  await ui.flush()
  assert.equal(ui.campo('Número').props.value, segundo.doc_number)
  assert.equal(ui.campo('Documento', 'select').props.value, '4')
  assert.equal(ui.campo('A nombre de').props.value, segundo.full_name)
  assert.equal(ui.campo('Dirección').props.value, 'CALLE DOS, YARINACOCHA')
  await ui.boton('Emitir boleta por').props.onClick()
  await ui.flush()
  assert.equal(ui.emitidos.length, 1)
  assert.equal(ui.emitidos[0].p_cliente.nombre, segundo.full_name)
  assert.equal(ui.emitidos[0].p_cliente.numero, segundo.doc_number)
  assert.equal(ui.emitidos[0].p_cliente.tipo_doc, '4')
}
for (const config of [{ venta: { client: principal, co_client: null } }, { cliente: principal, conVenta: false }]) {
  const ui = montar(config)
  await ui.flush()
  assert.equal(ui.haySelector(), false)
  assert.equal(ui.campo('A nombre de').props.value, principal.full_name)
}

let terminarVenta
const tardio = montar({ cliente: principal, venta: new Promise(resolve => { terminarVenta = resolve }) })
await tardio.flush()
tardio.campo('A nombre de').props.onChange({ target: { value: 'NOMBRE CORREGIDO' } })
await tardio.flush()
terminarVenta({ client: principal, co_client: segundo })
await tardio.flush()
assert.equal(tardio.campo('A nombre de').props.value, 'NOMBRE CORREGIDO')
assert.equal(tardio.campo('¿A quién emitir', 'select').props.value, '')

let terminarDni
const cambioTitular = montar()
await cambioTitular.flush()
cambioTitular.respuesta(() => new Promise(resolve => { terminarDni = resolve }))
cambioTitular.campo('Número').props.onChange({ target: { value: '87654321' } })
await cambioTitular.flush()
cambioTitular.campo('¿A quién emitir', 'select').props.onChange({ target: { value: '1' } })
await cambioTitular.flush()
terminarDni({ data: [{ ...listo, nombre: 'NOMBRE DE OTRO DNI' }] })
await cambioTitular.flush()
assert.equal(cambioTitular.campo('A nombre de').props.value, segundo.full_name)
assert.equal(cambioTitular.campo('Número').props.value, segundo.doc_number)

const ui = montar()
await ui.flush()
ui.boton('Factura').props.onClick()
await ui.flush()
ui.campo('RUC del cliente').props.onChange({ target: { value: '20601030013' } })
await ui.flush()
assert.equal(ui.campo('Razón social').props.value, listo.nombre)
assert.equal(ui.campo('Domicilio fiscal').props.value, listo.direccion)
assert.equal(ui.consultas.length, 1)

let resolverAnterior
ui.respuesta(() => new Promise(resolve => { resolverAnterior = resolve }))
ui.campo('RUC del cliente').props.onChange({ target: { value: '20100047218' } })
await ui.flush()
assert.equal(ui.campo('Razón social').props.value, '')
ui.campo('RUC del cliente').props.onChange({ target: { value: '123' } })
await ui.flush()
resolverAnterior({ data: [listo] })
await ui.flush()
assert.equal(ui.campo('Razón social').props.value, '')

ui.respuesta(async () => ({ data: [{ estado: 'error', error: 'Servicio ocupado' }] }))
ui.campo('RUC del cliente').props.onChange({ target: { value: '20601030013' } })
await ui.flush()
assert.equal(ui.campo('Razón social').props.value, '')
ui.respuesta(async () => ({ data: [listo] }))
await ui.boton('Buscar datos del RUC').props.onClick()
await ui.flush()
assert.equal(ui.campo('Razón social').props.value, listo.nombre)
await ui.boton('Emitir factura por').props.onClick()
await ui.flush()
assert.equal(ui.emitidos[0].p_tipo, 'factura')
assert.equal(ui.emitidos[0].p_cliente.numero, '20601030013')
assert.equal(ui.emitidos[0].p_cliente.nombre, listo.nombre)
assert.equal(ui.emitidos[0].p_cliente.direccion, listo.direccion)
console.log('Verificado: ambos titulares, CE, un solo titular, separación sin venta, payload de boleta/factura, autocompletado RUC, reintento, cancelación y respuestas de PostgREST.')
