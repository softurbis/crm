import io
R = r'C:\Claude\Projects\Sistema CRM\crm' + '\\'

def abrir(p):
    s = io.open(R + p, encoding='utf-8', newline='').read()
    return s.replace('\r\n', '\n'), '\r\n' in s

def guardar(p, s, c):
    io.open(R + p, 'w', encoding='utf-8', newline='').write(s.replace('\n', '\r\n') if c else s)

def rep(s, a, b, n=1):
    assert s.count(a) == n, (s.count(a), a[:110])
    return s.replace(a, b)

# 1) CobroModal: el lote apartado en bloque se separa y se vende; la reserva verbal se usa AL registrar
p = 'src\\components\\CobroModal.jsx'; s, c = abrir(p)
s = rep(s, "if (modo === 'separacion' && ahora?.status !== 'disponible') throw",
        "const apartado = ahora?.status === 'reservado' && (!detail.reserva || modo === 'separacion')   // en bloque (sql/255), o la reserva verbal que se está usando\n      if (modo === 'separacion' && ahora?.status !== 'disponible' && !apartado) throw")
s = rep(s, "if (esInicial && !['disponible', 'separado'].includes(ahora?.status)) throw",
        "if (esInicial && !['disponible', 'separado'].includes(ahora?.status) && !apartado) throw")
s = rep(s, "          pidOp, lote, pago, vence, advisorId, recordarA, secs, profile, leadId: hallado?.lead?.id,\n          clienteId: clienteSel !== 'nuevo'",
        "          pidOp, lote, pago, vence, advisorId, recordarA, secs, profile, leadId: hallado?.lead?.id, reserva: detail.reserva || null,\n          clienteId: clienteSel !== 'nuevo'")
guardar(p, s, c)

p = 'src\\lib\\cobros.js'; s, c = abrir(p)
s = rep(s, "profile, leadId }) {\n  subida = subida || await subirVoucher(pago)\n  if (!clienteId) clienteId = (await crearPendiente(nuevaPersona)).id\n",
        "profile, leadId, reserva = null }) {\n  subida = subida || await subirVoucher(pago)\n  if (!clienteId) clienteId = (await crearPendiente(nuevaPersona)).id\n"
        "  // 1 dic 2026: la reserva verbal se suelta recién aquí (antes se soltaba al abrir la ventana y, si\n  // se cancelaba, el lote quedaba disponible). Si algo falla, vuelve a quedar como estaba.\n"
        "  if (reserva) {\n    const { error } = await supabase.rpc('liberar_reserva', { p_reserva: reserva.id, p_estado: 'separada' })\n    if (error) throw new Error('No se pudo usar la reserva: ' + error.message)\n  }\n"
        "  const devolverReserva = async () => {\n    if (!reserva) return\n    await supabase.from('reservas').update({ estado: 'vigente', resuelta_at: null }).eq('id', reserva.id)\n    await supabase.from('lots').update({ status: 'reservado' }).eq('id', lote.id)\n  }\n")
s = rep(s, "  if (e1) throw new Error('No se pudo crear la separación: ' + e1.message)\n", "  if (e1) { await devolverReserva(); throw new Error('No se pudo crear la separación: ' + e1.message) }\n")
s = rep(s, "    const { error: eDel } = await supabase.from('separations').delete().eq('id', sep.id)\n", "    const { error: eDel } = await supabase.from('separations').delete().eq('id', sep.id)\n    if (!eDel) await devolverReserva()\n")
guardar(p, s, c)

p = 'src\\pages\\FichaLote.jsx'; s, c = abrir(p)
s = rep(s, """    reload()
    // separar: el lote ya quedó disponible; se abre el cobro de la separación
    if (estado === 'separada') setTimeout(() => { setCobro('separacion'); avisar('Separa a nombre de ' + res.cliente_nombre + (res.telefono ? ' (' + res.telefono + ')' : '') + '.') }, 900)
  }""", """    reload()
  }""")
s = rep(s, "onClick={() => resolverReserva('separada')}>&#10133; Separar (usa la reserva)", "onClick={() => setCobro('separacion')}>&#10133; Separar (usa la reserva)")
s = rep(s, "await logCambio('lots', sel.id, { cambio: estado === 'separada' ? 'reserva_a_separacion' : 'reserva_liberada',", "await logCambio('lots', sel.id, { cambio: 'reserva_liberada',")
guardar(p, s, c)

# 2) Comisiones: el filtro PAGADAS y "— Sin ligar —"
p = 'src\\pages\\Commissions.jsx'; s, c = abrir(p)
s = rep(s, '<option value="pagada">PAGADAS</option>', '<option value="pagado">PAGADAS</option>')
s = rep(s, "etiqueta: 'Gasto PAGO DE COMISIÓN', tipo: 'opcion', obligatorio: true,", "etiqueta: 'Gasto PAGO DE COMISIÓN', tipo: 'opcion',")
guardar(p, s, c)

# 3) Contrato nuevo → Día de pago: el mismo candado del plan firmado
p = 'src\\components\\ContratoModal.jsx'; s, c = abrir(p)
s = rep(s, "import { avisar, confirmar } from '../lib/dialogos'", "import { avisar, confirmar, pedirDatos } from '../lib/dialogos'")
s = rep(s, "const { puedeCorregir } = useAuth()", "const { puedeCorregir, role } = useAuth()")
s = rep(s, "    setCambiandoDia(true)\n    const hoyStr", """    // con el contrato FIRMADO, el mismo candado que la ficha (C7): superusuario, motivo y quién autorizó
    let aut = null
    if (gen.signed_contract_url) {
      if (role !== 'superuser') { await avisar('El contrato de esta venta ya está FIRMADO: el plan de pago solo lo cambia el superusuario, con autorización registrada.', { tono: 'error' }); return }
      aut = await pedirDatos({ titulo: '🔏 CONTRATO FIRMADO', aceptar: 'Continuar', mensaje: 'Cambiar las fechas después de la firma queda registrado: el antes, el después, el motivo y quién lo autorizó.',
        campos: [{ clave: 'motivo', etiqueta: 'Motivo', tipo: 'largo', obligatorio: true }, { clave: 'autorizo', etiqueta: '¿Quién lo autorizó?', obligatorio: true, placeholder: 'Gerencia, la socia del proyecto…' }] })
      if (!aut) return
      if (String(aut.motivo || '').trim().length < 5 || !String(aut.autorizo || '').trim()) { await avisar('Escribe el motivo (mínimo 5 letras) y quién lo autorizó.'); return }
    }
    setCambiandoDia(true)
    const hoyStr""")
s = rep(s, "      await supabase.from('activity_log').insert({ action: 'UPDATE', entity_type: 'installments', entity_id: gen.id, details: {\n        cambio: 'dia_de_pago',",
        "      if (aut) await supabase.rpc('plan_pago_autorizar', { p_sale: gen.id, p_motivo: aut.motivo, p_autorizo: aut.autorizo }).then(() => {}, () => {})\n      await supabase.from('activity_log').insert({ action: 'UPDATE', entity_type: 'installments', entity_id: gen.id, details: {\n        cambio: 'dia_de_pago',")
guardar(p, s, c)
p = 'src\\pages\\FichaLote.jsx'; s, c = abrir(p)
s = rep(s, "    if (!r || String(r.motivo || '').trim().length < 5 || !String(r.autorizo || '').trim()) return { ok: false }\n",
        "    if (!r) return { ok: false }\n    if (String(r.motivo || '').trim().length < 5 || !String(r.autorizo || '').trim()) { await avisar('Escribe el motivo (mínimo 5 letras) y quién lo autorizó.'); return { ok: false } }\n")
guardar(p, s, c)

# 4) Tareas: ✕ pregunta; MI DÍA y SEMANA son siempre del mes de hoy; cambiar de mes cambia el día elegido
p = 'src\\pages\\Secretarias.jsx'; s, c = abrir(p)
s = rep(s, "  const quitarTarea = async t => { await supabase", "  const quitarTarea = async t => { if (!await confirmar('¿Borrar la tarea «' + t.title + '»? Se borra con su historial y su evidencia.', { peligro: true, aceptar: 'Sí, borrar' })) return; await supabase")
s = rep(s, "    setMes(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'))\n  }\n", "    const m = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')\n    setMes(m); setDiaSel(m === hoy.slice(0, 7) ? hoy : m + '-01')   // + PROGRAMAR va al mes que se está viendo\n  }\n")
s = rep(s, "onClick={() => setVista(v)}>{l}</button>", "onClick={() => { setVista(v); if ((v === 'midia' || v === 'semana') && mes !== hoy.slice(0, 7)) { setMes(hoy.slice(0, 7)); setDiaSel(hoy) } }}>{l}</button>")
guardar(p, s, c)

# 5) Vendedores: sin proyecto marcado, el panel no le muestra precios → se exige uno
p = 'src\\pages\\EquipoVentas.jsx'; s, c = abrir(p)
s = rep(s, "Proyectos que vende (sin marcar = todos)", "Proyectos que vende (marca al menos uno)")
s = rep(s, 'title="Proyectos que ve. Sin marcar ninguno, ve todos."', 'title="Proyectos que vende. Sin ninguno marcado no ve precios ni lotes."')
guardar(p, s, c)

# 6) La lista de espera es del equipo: el vendedor no la tiene en su menú y podía abrirla a mano
p = 'src\\App.jsx'; s, c = abrir(p)
s = rep(s, "<Route path=\"lista-espera\" element={<Vedada para={a => ['socio', 'facturacion'].includes(a.role)}>", "<Route path=\"lista-espera\" element={<Vedada para={a => ['socio', 'facturacion', 'asesor'].includes(a.role)}>")
guardar(p, s, c)

# 7) Bot: "resumen" es de todos (el de mantenimiento, del admin o con /) y las consultas usan el día de Lima
p = 'agente\\index.js'; s, c = abrir(p)
s = rep(s, "  if (/^\\/?(actualizar|reiniciar|estado|vivo|apagar|unificar|control|bot|pausa|resumen)$/i.test(t)) {\n    const esAdmin = ADMIN && String(phone).slice(-9) === ADMIN.slice(-9)\n",
        "  // sin la barra, solo el admin: \"resumen\" o \"pausa\" de los demás es una consulta o una respuesta\n  const esAdmin = ADMIN && String(phone).slice(-9) === ADMIN.slice(-9)\n  if (/^\\/?(actualizar|reiniciar|estado|vivo|apagar|unificar|control|bot|pausa|resumen)$/i.test(t) && (esAdmin || t.startsWith('/'))) {\n")
i = s.index('async function comandoDirecto('); j = s.index('\n}\n', i)
cuerpo = s[i:j]; n = cuerpo.count('new Date().toISOString().slice(0, 10)')
s = s[:i] + cuerpo.replace('new Date().toISOString().slice(0, 10)', 'secHoy()') + s[j:]
print('fechas a Lima:', n)
guardar(p, s, c)
print('OK')
