import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import Logo from './Logo'
import { soles } from '../lib/pagos'
import { MESES, fechaPe, letras, detalleCuotas, fechasDeDeposito, referenciaContrato, contactosContrato, DEFAULT_TEMPLATE, COLS_VENTA_CONTRATO } from '../lib/contrato'
import { imprimirConPie, prepararArchivo, precargar } from '../lib/contratoArchivos'
import { avisar, confirmar, pedirDatos } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'

// **negrita** dentro de una linea de la plantilla
const conNegritas = t => t.split(/(\*\*[^*]+\*\*)/g).map((x, i) => (/^\*\*[^*]+\*\*$/.test(x) ? <b key={i}>{x.slice(2, -2)}</b> : x))

// El contrato de UNA venta, armado con la plantilla de su proyecto, listo para
// revisar, corregir a mano e imprimir. Lo abren la pantalla de Contratos y la
// ficha del lote (fase 3): trae todo lo que necesita con el id de la venta.
export default function ContratoModal({ saleId, onClose }) {
  const [gen, setGen] = useState(null)          // la venta
  const [proyecto, setProyecto] = useState(null)
  const [data, setData] = useState(null)
  const [editDoc, setEditDoc] = useState(false)
  const [error, setError] = useState(null)
  const [bajando, setBajando] = useState(null)  // 'pdf' | 'word' mientras se arma el archivo
  const [listo, setListo] = useState(null)      // { tipo, url, nombre }: el enlace "guardar" de respaldo
  const [formato, setFormato] = useState(null)  // 'normal' | 'poder' (solo si el proyecto tiene apoderado)
  const [nuevo, setNuevo] = useState(false)     // contrato nuevo sobre uno ya firmado
  const [diaPago, setDiaPago] = useState('15')  // '15' quincena | 'fin' fin de mes | 'otro' día elegido
  const [diaOtro, setDiaOtro] = useState('')
  const [cambiandoDia, setCambiandoDia] = useState(false)
  const { puedeCorregir, role } = useAuth()
  const hoja = useRef(null)
  useEffect(() => { precargar() }, [])
  // la dirección del archivo anterior se libera al armar otro o al cerrar
  useEffect(() => () => { if (listo?.url) URL.revokeObjectURL(listo.url) }, [listo])

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data: v, error: e } = await supabase.from('sales').select(COLS_VENTA_CONTRATO).eq('id', saleId).single()
      if (!vivo) return
      if (e || !v) { setError('No se pudo cargar la venta: ' + (e?.message || 'no existe')); return }
      const [p, inst, sep, acct, dep] = await Promise.all([
        supabase.from('projects').select('*').eq('id', v.lot.project_id).single(),
        supabase.from('installments').select('id, installment_number, due_date, amount, amount_paid, status').eq('sale_id', v.id).order('installment_number'),
        v.separation_id
          ? supabase.from('separations').select('amount, date').eq('id', v.separation_id).single()
          : Promise.resolve({ data: null }),
        supabase.from('financial_accounts').select('*').eq('project_id', v.lot.project_id).eq('active', true),
        // los depósitos de la separación y la inicial: su fecha es la del voucher
        supabase.from('daily_income').select('date, income_type')
          .or('sale_id.eq.' + v.id + (v.separation_id ? ',separation_id.eq.' + v.separation_id : ''))
          .in('income_type', ['separacion', 'inicial']),
      ])
      if (!vivo) return
      setGen(v); setProyecto(p.data || {})
      setData({ inst: inst.data || [], sep: sep.data, accts: acct.data || [], dep: dep.data || [] })
    })()
    return () => { vivo = false }
  }, [saleId])

  if (error || !gen || !data) return (
    <div className="modal-bg" onClick={onClose}>
      <div className="glass modal" onClick={e => e.stopPropagation()}>
        <p className={error ? 'error' : 'muted'}>{error || 'Armando el contrato…'}</p>
        <button className="btn-ghost" onClick={onClose}>Cerrar</button>
      </div>
    </div>
  )

  const p = proyecto || {}
  // Con el firmado ya subido no se regenera ese mismo contrato (30 sep): saldría
  // distinto del que el cliente firmó. Desde el 16 oct sí se puede armar un contrato
  // NUEVO que lo reemplace (Neshuya tras el plano nuevo): lo decide quien corrige, y
  // el firmado de antes queda en el historial al subir el nuevo (sql/150).
  // El poder también puede venir escrito en la plantilla (El Encanto, 30 dic: sociedad
  // conyugal): líneas que empiezan con {{SI_PODER}} / {{SI_SIN_PODER}}.
  const tplPoder = (p.contract_template || '').includes('{{SI_PODER}}')
  // En esos proyectos el contrato NUEVO va siempre con poder (decisión del dueño, 30 dic):
  // no se pregunta. La adenda sí pregunta, porque hay contratos viejos sin poder.
  const conPoder = !!p.representante_nombre
  if ((gen.signed_contract_url && !nuevo) || (conPoder && !formato)) return (
    <div className="modal-bg" onClick={onClose}>
      <div className="glass modal" onClick={e => e.stopPropagation()}>
        {gen.signed_contract_url && !nuevo
          ? <>
              <p><b>Este lote ya tiene su contrato firmado y subido.</b></p>
              <p><a href={gen.signed_contract_url} target="_blank" rel="noreferrer">Ver el contrato firmado</a></p>
              {puedeCorregir
                ? <>
                    <p className="muted small u-tt-n">Si el cliente tiene que firmar un contrato nuevo (por ejemplo, con el plano nuevo), genéralo aquí. Cuando subas el nuevo firmado, ese pasa a ser el vigente y el de ahora queda guardado en "contratos anteriores".</p>
                    <button className="btn-primary" onClick={() => setNuevo(true)}>&#128196; Generar contrato NUEVO</button>{' '}
                  </>
                : <p className="muted small">Para hacer un contrato nuevo que lo reemplace, pídeselo a la secretaria o al superusuario.</p>}
            </>
          : <>
              <p><b>¿Con qué formato se genera el contrato?</b></p>
              <div style={{ display: 'grid', gap: 8, margin: '10px 0' }}>
                <button className="btn-ghost u-ta-l u-tt-n" onClick={() => setFormato('normal')}>
                  <b>Formato de siempre</b><br /><span className="muted small">Vende y firma {p.titular_name || 'la titular'}.</span>
                </button>
                <button className="btn-ghost u-ta-l u-tt-n" onClick={() => setFormato('poder')}>
                  <b>Formato CON PODER</b><br /><span className="muted small">{p.representante_nombre
                    ? <>{p.titular_name || 'La titular'}, representada por {p.representante_nombre} según su poder; firma {p.representante_nombre}.</>
                    : <>Con el texto del poder que trae el contrato del proyecto; firma {p.titular_name || 'el titular'} por derecho propio y como apoderado.</>}</span>
                </button>
              </div>
            </>}
        <button className="btn-ghost" onClick={onClose}>Cerrar</button>
      </div>
    </div>
  )

  const hoy = new Date()
  const c = gen.client || {}
  const l = gen.lot || {}
  const poder = formato === 'poder' || (tplPoder && !p.representante_nombre)
  const b = l.boundaries || {}
  const med = b.medidas || {}
  const col = b.colindancias || {}
  const banco = data.accts.find(a => a.type === 'bank' && a.account_number) || data.accts[0] || {}
  // como el contrato modelo: "Caserío San Jacinto, distrito de Nauta, provincia de Loreto, departamento de Loreto"
  const domicilio = [c.address, c.district && 'distrito de ' + c.district, c.province && 'provincia de ' + c.province, c.department && 'departamento de ' + c.department]
    .filter(Boolean).join(', ') || '____________________'
  const persona = x => `${x.full_name}, de nacionalidad ${String(x.nationality || 'peruana').toLowerCase()}, identificado/a con ${x.doc_type || 'DNI'} N° ${x.doc_number}`
  const compradores = persona(c) + (gen.co_client ? `, y ${persona(gen.co_client)}` : '')

  const hoyStr = new Date().toISOString().slice(0, 10)
  const problemas = []
  if (!p.copia_literal_url) problemas.push('FALTA SUBIR LA PARTIDA REGISTRAL (Proyectos > Editar)')
  else if (!p.copia_literal_expiry || p.copia_literal_expiry < hoyStr) problemas.push('LA PARTIDA REGISTRAL ESTA VENCIDA O SIN FECHA DE VIGENCIA')
  if (p.carta_poder_url && (!p.poder_expiry || p.poder_expiry < hoyStr)) problemas.push('LA VIGENCIA DE PODER ESTA VENCIDA O SIN FECHA')
  // Solo AVISAN: el contrato se imprime igual aunque la partida o el poder esten
  // vencidos (decision del usuario, 25 sep 2026). Antes bloqueaban la impresion.

  const vars = {
    PROYECTO: p.name || '', VENDEDOR: p.titular_name || 'URBIS GROUP',
    VENDEDOR_DNI: p.titular_dni || '__________',
    VENDEDOR_DOMICILIO: p.office_address || '____________________',
    COMPRADORES: compradores, COMPRADOR_DOMICILIO: domicilio,
    COMPRADOR_REFERENCIA: referenciaContrato(c), COMPRADOR_CONTACTOS: contactosContrato(c),
    MZ: l.mz, LT: l.lt, AREA: l.area_m2,
    PRECIO: soles(gen.total_sale_price), PRECIO_LETRAS: letras(Number(gen.total_sale_price)),
    SEPARACION: data.sep ? soles(data.sep.amount) : 'S/ 0.00',
    SEPARACION_LETRAS: letras(Number(data.sep?.amount || 0)),
    // la fecha de cada depósito según su voucher (antes: el día en que se registró
    // la separación y la fecha de la venta)
    SEPARACION_FECHA: fechasDeDeposito(data.dep, 'separacion', data.sep?.date),
    INICIAL: soles(gen.initial_amount_paid), INICIAL_LETRAS: letras(Number(gen.initial_amount_paid || 0)),
    INICIAL_FECHA: fechasDeDeposito(data.dep, 'inicial', gen.sale_date),
    FECHA_VENTA: fechaPe(gen.sale_date),
    SALDO: soles(gen.financed_amount), SALDO_LETRAS: letras(Number(gen.financed_amount || 0)),
    NUM_CUOTAS: gen.installments_count,
    CUOTA: soles(gen.monthly_amount), CUOTAS_DETALLE: detalleCuotas(data.inst),
    PRIMERA_CUOTA: fechaPe(data.inst[0]?.due_date),
    PAGADO_FIRMA: soles(Number(data.sep?.amount || 0) + Number(gen.initial_amount_paid || 0)),
    ASESOR: gen.advisor?.full_name || gen.advisor?.code || '__________',
    MORA: Number(p.late_penalty_rate || 1.5).toFixed(2),
    PARTIDA: p.partida_number || '__________',
    DIA: hoy.getDate(), MES: MESES[hoy.getMonth()], ANIO: hoy.getFullYear(),
    // formato con poder: quien firma por la titular
    REPRESENTANTE: p.representante_nombre || '__________', REPRESENTANTE_DNI: p.representante_dni || '__________',
  }
  // quien firma como EL VENDEDOR: la titular, o su apoderado en el formato con poder
  const firmaVendedor = poder && p.representante_nombre ? { nombre: vars.REPRESENTANTE, dni: vars.REPRESENTANTE_DNI } : { nombre: vars.VENDEDOR, dni: vars.VENDEDOR_DNI }
  const fill = t => t.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] !== undefined ? String(vars[k]) : m)

  const TablaLote = (
    <table className="ctable" key="tl"><tbody>
      <tr><td><b>Manzana</b></td><td>{l.mz}</td></tr>
      <tr><td><b>Lote</b></td><td>{l.lt}</td></tr>
      <tr><td><b>Área aproximada</b></td><td>{l.area_m2} m²</td></tr>
      <tr><td><b>Frente</b></td><td>{med.frente || '-'} colinda con {col.frente || '-'}</td></tr>
      <tr><td><b>Derecha</b></td><td>{med.derecha || '-'} colinda con {col.derecha || '-'}</td></tr>
      <tr><td><b>Izquierda</b></td><td>{med.izquiera || med.izquierda || '-'} colinda con {col.izquiera || col.izquierda || '-'}</td></tr>
      <tr><td><b>Fondo</b></td><td>{med.fondo || '-'} colinda con {col.fondo || '-'}</td></tr>
    </tbody></table>
  )
  const TablaCuenta = (
    <table className="ctable" key="tc"><tbody>
      <tr><td><b>Banco</b></td><td>{banco.name || '-'}</td></tr>
      <tr><td><b>N. de cuenta</b></td><td>{banco.account_number || '-'}</td></tr>
      <tr><td><b>CCI</b></td><td>{banco.cci || '-'}</td></tr>
      <tr><td><b>Titular</b></td><td>{banco.holder_name || vars.VENDEDOR}</td></tr>
      <tr><td><b>WhatsApp oficial</b></td><td>{p.titular_phone || '-'}</td></tr>
    </tbody></table>
  )
  // primero EL VENDEDOR y después EL COMPRADOR, como en el contrato modelo
  // 16 dic: el dueño pidió el DOBLE de espacio para firmar (de ~13 mm a ~26 mm), en
  // la pantalla, el PDF (FIRMAR en contratoArchivos) y el Word. El segundo comprador
  // va en su propia fila para tener el mismo espacio que los demás.
  const aFirmar = { textAlign: 'center', paddingTop: '8em' }
  const Firmas = (<>
    <table className="ctable firmas" key="fi"><tbody><tr>
      <td style={aFirmar}>
        ______________________________<br /><b>EL VENDEDOR</b><br />{firmaVendedor.nombre}<br />DNI: {firmaVendedor.dni}
      </td>
      <td style={aFirmar}>
        ______________________________<br /><b>EL COMPRADOR</b><br />{c.full_name}<br />{c.doc_type || 'DNI'}: {c.doc_number}
      </td>
    </tr>
    {gen.co_client && (<tr>
      <td style={aFirmar}></td>
      <td style={aFirmar}>
        ______________________________<br /><b>EL COMPRADOR (2)</b><br />{gen.co_client.full_name}<br />{gen.co_client.doc_type || 'DNI'}: {gen.co_client.doc_number}
      </td>
    </tr>)}
    </tbody></table>
    {/* media hoja libre para los sellos notariales (16 dic): solo al imprimir; el PDF
        y el Word la dejan por su cuenta (contratoArchivos) */}
    <div className="sellos-notario" />
    </>
  )
  // El cronograma: UNA sola columna (una cuota por fila, pedido del 30 sep) que entra
  // en UNA hoja. Letra 9, más fina que el resto (pedido del dueño: con 10 la impresión
  // del navegador quedaba apenas más alta que la hoja, la tabla saltaba de hoja y
  // dejaba una hoja en blanco y la cuota 48 sola); si con 9 no entra, baja a 8, 7 o 6.
  // Cuenta: fila = letra × 1.15 + 0.9 mm (relleno y raya, vale para la impresión y el
  // PDF); 232 mm libres después del título y una línea de presentación, 240 si solo
  // va el título. El tamaño viaja en data-letra para que el PDF y el Word usen el mismo.
  const fechaCorta = iso => { const [y, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${y}` : '-' }
  const letraQueEntra = (filas, libre) => [9, 8, 7].find(t => (filas + 1) * (t * 1.15 * 0.3528 + 0.9) <= libre) || 6
  const tablaUnaHoja = (key, columnas, filas, libre = 232) => {
    const letra = letraQueEntra(filas.length, libre)
    return (
      <table className="ctable compacta" key={key} data-letra={letra} style={{ fontSize: letra + 'pt' }}>
        <thead><tr>{columnas.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>{filas.map((f, k) => <tr key={k}>{f.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
      </table>
    )
  }
  const Anexo1 = (
    <div key="a1">
      <h3 style={{ pageBreakBefore: 'always' }}>ANEXO 1: CRONOGRAMA DE PAGOS</h3>
      {tablaUnaHoja('ta1', ['Concepto', 'Monto', 'Vence', 'Estado'], [
        ...(data.sep ? [['Separación', soles(data.sep.amount), fechaCorta(data.sep.date), 'PAGADA']] : []),
        ['Inicial', soles(gen.initial_amount_paid), fechaCorta(gen.sale_date), 'PAGADA'],
        ...data.inst.map(i => ['Cuota ' + String(i.installment_number).padStart(2, '0'), soles(i.amount), fechaCorta(i.due_date), i.status === 'pagado' ? 'PAGADA' : '[  ]']),
      ], 240)}
    </div>
  )
  // El ANEXO 2 (ficha técnica de H.U.P.) se quitó de todos los contratos el 28 nov 2026
  // por pedido del dueño (sql/253). {{ANEXO_FICHA}} queda como bloque vacío: si alguna
  // plantilla vieja aún lo trae, no imprime nada.
  // antes: cuota, número, monto, día, mes y año en 6 columnas y letra 11 (no entraba
  // en una hoja); ahora cuota, monto y fecha de pago, finito y en una sola columna
  const TablaCronograma = tablaUnaHoja('tcr', ['Cuota', 'Monto', 'Fecha de pago'],
    data.inst.map(i => [String(i.installment_number), soles(i.amount), fechaCorta(i.due_date)]))
  const SaltoPagina = <div key="sp" style={{ pageBreakBefore: 'always', breakBefore: 'page' }} />
  const BLOQ = { TABLA_LOTE: TablaLote, TABLA_CUENTA: TablaCuenta, TABLA_CRONOGRAMA: TablaCronograma, FIRMAS: Firmas, ANEXO_CRONOGRAMA: Anexo1, ANEXO_FICHA: null, SALTO_PAGINA: SaltoPagina }

  // Como se lee la plantilla (cada proyecto tiene la suya):
  //   · {{BLOQUE}} solo en su linea        -> tabla automatica o salto de pagina
  //   · lineas que empiezan con "|"        -> tabla escrita en la plantilla
  //     (una fila "|---|---|" marca la de arriba como encabezado)
  //   · {{SI_SEPARACION}} / {{SI_CO_COMPRADOR}} al inicio -> la linea sale
  //     solo si la venta tuvo separacion / co-comprador
  //   · CLAUSULA... / ANEXO...             -> titulo;  **texto** -> negrita
  const tpl = p.contract_template || DEFAULT_TEMPLATE
  // Formato con poder (16 oct): "..., debidamente representada por <representante_texto>,
  // a quien en adelante se denominará EL VENDEDOR". Va donde la plantilla diga
  // {{REPRESENTACION}} o, si no lo dice, antes de esa frase la primera vez que aparece.
  // En el formato de siempre {{REPRESENTACION}} no deja nada.
  // "representada" (Yomaira) o "representado" (Junior, Brisas): según diga la línea de
  // EL VENDEDOR de la plantilla, "identificada" o "identificado" (modelo único, 25 nov).
  const lineaVendedor = tpl.split('\n').find(l => /EL VENDEDOR:/.test(l)) || ''
  const representad = /identificado\b/i.test(lineaVendedor) ? 'representado' : 'representada'
  const representacion = poder && !tplPoder ? ', debidamente ' + representad + ' por ' + (p.representante_texto || p.representante_nombre) : ''
  const FRASE_VENDEDOR = /,?\s*(a quien en adelante se denominar[aá] EL VENDEDOR)/i
  let representado = !poder || tplPoder
  const lineas = []
  for (const ln of tpl.split('\n')) {
    let t = ln.trim()
    if (!t) continue
    if (t.includes('{{REPRESENTACION}}')) { t = t.split('{{REPRESENTACION}}').join(representacion); representado = true }
    else if (!representado && FRASE_VENDEDOR.test(t)) {
      t = t.replace(FRASE_VENDEDOR, (m, frase) => representacion + ', ' + frase)
      representado = true
    }
    if (t.startsWith('{{SI_PODER}}')) { if (!poder) continue; t = t.slice(12).trim() }
    if (t.startsWith('{{SI_SIN_PODER}}')) { if (poder) continue; t = t.slice(16).trim() }
    if (t.startsWith('{{SI_SEPARACION}}')) { if (!data.sep) continue; t = t.slice(17).trim() }
    if (t.startsWith('{{SI_CO_COMPRADOR}}')) { if (!gen.co_client) continue; t = t.slice(19).trim() }
    if (t === '{{COMPRADOR_CONTACTOS}}' && !vars.COMPRADOR_CONTACTOS) continue
    lineas.push(t)
  }
  if (!representado) problemas.push('LA PLANTILLA NO TIENE DÓNDE PONER EL PODER: agrega {{REPRESENTACION}} en la línea de EL VENDEDOR (Contratos → plantilla)')
  // lo que la plantilla pide y la ficha del comprador no tiene (solo avisa)
  const faltaFicha = []
  if (tpl.includes('{{COMPRADOR_REFERENCIA}}') && !vars.COMPRADOR_REFERENCIA) faltaFicha.push('la referencia de su domicilio')
  if (tpl.includes('{{COMPRADOR_CONTACTOS}}')) {
    if (!String(c.phone || '').trim()) faltaFicha.push('el celular principal')
    if (!String(c.phone2 || '').trim()) faltaFicha.push('el celular 2')
    else if (!String(c.phone2_relation || '').trim()) faltaFicha.push('de quién es el celular 2')
  }
  const cuerpo = []
  let primera = true
  for (let i = 0; i < lineas.length; i++) {
    const t = lineas[i]
    if (t.startsWith('|')) {
      const filas = []
      while (i < lineas.length && lineas[i].startsWith('|')) filas.push(lineas[i++])
      i--
      const celdas = f => f.replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      const esSeparador = f => /^\|?\s*:?-{2,}/.test(f)
      const conEncabezado = filas.length > 1 && esSeparador(filas[1])
      const cuerpoT = filas.filter((f, k) => !(conEncabezado && k === 1)).map(celdas)
      const [enc, ...resto] = conEncabezado ? cuerpoT : [null, ...cuerpoT]
      cuerpo.push(
        <table className="ctable" key={'t' + i}>
          {enc && <thead><tr>{enc.map((c, k) => <th key={k}>{conNegritas(fill(c))}</th>)}</tr></thead>}
          <tbody>{resto.map((f, r) => (
            <tr key={r}>{f.map((c, k) => <td key={k}>{k === 0 && !enc ? <b>{conNegritas(fill(c))}</b> : conNegritas(fill(c))}</td>)}</tr>
          ))}</tbody>
        </table>
      )
      continue
    }
    const mb = t.match(/^\{\{(\w+)\}\}$/)
    if (mb && mb[1] in BLOQ) { if (BLOQ[mb[1]]) cuerpo.push(<div key={i}>{BLOQ[mb[1]]}</div>); continue }
    if (primera) { primera = false; cuerpo.push(<h2 className="u-ta-c" key={i}>{conNegritas(fill(t))}</h2>); continue }
    if (/^(CLAUSULA|CLÁUSULA|ANEXO)/i.test(t)) { cuerpo.push(<h3 key={i}>{conNegritas(fill(t))}</h3>); continue }
    cuerpo.push(<p key={i}>{conNegritas(fill(t))}</p>)
  }

  // ---- DÍA DE PAGO DEL CRONOGRAMA (4 nov) ----
  // Unos clientes pagan a la quincena, otros a fin de mes, otros un día fijo. Cambia
  // el DÍA de vencimiento de las cuotas que no están pagadas; cada cuota se queda en
  // su mes. Fin de mes = el último día de cada mes (28, 29, 30 o 31); un día que el
  // mes no tiene (31 en junio) cae en el último día de ese mes.
  const pendientes = data.inst.filter(i => i.status !== 'pagado')
  const conDia = (iso, dia) => {
    const [y, m] = String(iso).slice(0, 10).split('-').map(Number)
    const ult = new Date(y, m, 0).getDate()
    const d = dia === 'fin' ? ult : Math.min(Number(dia), ult)
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  async function cambiarDiaPago() {
    const dia = diaPago === 'otro' ? diaOtro : diaPago
    if (dia !== 'fin' && !(Number(dia) >= 1 && Number(dia) <= 31 && Number.isInteger(Number(dia)))) { await avisar('Escribe un día del 1 al 31.'); return }
    const cambios = pendientes.map(i => ({ i, nueva: conDia(i.due_date, dia) })).filter(x => x.nueva !== String(x.i.due_date).slice(0, 10))
    if (!cambios.length) { await avisar('Las cuotas pendientes ya vencen ese día: no hay nada que cambiar.'); return }
    const texto = dia === 'fin' ? 'el ÚLTIMO DÍA de cada mes' : 'el día ' + Number(dia) + ' de cada mes'
    const pagadas = data.inst.length - pendientes.length
    if (!await confirmar('Las ' + pendientes.length + ' cuotas pendientes pasan a vencer ' + texto + '.\n\n'
      + 'Cuota ' + cambios[0].i.installment_number + ': ' + fechaPe(cambios[0].i.due_date) + ' → ' + fechaPe(cambios[0].nueva) + '\n'
      + 'Cuota ' + cambios[cambios.length - 1].i.installment_number + ': ' + fechaPe(cambios[cambios.length - 1].i.due_date) + ' → ' + fechaPe(cambios[cambios.length - 1].nueva)
      + (pagadas ? '\n\nLas ' + pagadas + ' cuotas ya pagadas no se tocan.' : '') + '\n\n¿Cambiar el cronograma?')) return
    // con el contrato FIRMADO, el mismo candado que la ficha (C7): superusuario, motivo y quién autorizó
    let aut = null
    if (gen.signed_contract_url) {
      if (role !== 'superuser') { await avisar('El contrato de esta venta ya está FIRMADO: el plan de pago solo lo cambia el superusuario, con autorización registrada.', { tono: 'error' }); return }
      aut = await pedirDatos({ titulo: '🔏 CONTRATO FIRMADO', aceptar: 'Continuar', mensaje: 'Cambiar las fechas después de la firma queda registrado: el antes, el después, el motivo y quién lo autorizó.',
        campos: [{ clave: 'motivo', etiqueta: 'Motivo', tipo: 'largo', obligatorio: true, ayudaMouse: 'Por qué se cambian las fechas de las cuotas con el contrato ya firmado (mínimo 5 letras). Queda registrado junto con el antes y el después.' }, { clave: 'autorizo', etiqueta: '¿Quién lo autorizó?', obligatorio: true, placeholder: 'Gerencia, la socia del proyecto…', ayudaMouse: 'Nombre o cargo de quien dio el visto bueno para cambiar el plan de pago, ej. Gerencia o la socia del proyecto. Queda registrado.' }] })
      if (!aut) return
      if (String(aut.motivo || '').trim().length < 5 || !String(aut.autorizo || '').trim()) { await avisar('Escribe el motivo (mínimo 5 letras) y quién lo autorizó.'); return }
    }
    setCambiandoDia(true)
    const hoyStr = new Date().toISOString().slice(0, 10)
    try {
      for (const { i, nueva } of cambios) {
        const { error: e } = await supabase.from('installments').update({ due_date: nueva, status: nueva < hoyStr ? 'vencido' : 'pendiente' }).eq('id', i.id)
        if (e) throw new Error('cuota ' + i.installment_number + ': ' + e.message)
      }
      if (aut) await supabase.rpc('plan_pago_autorizar', { p_sale: gen.id, p_motivo: aut.motivo, p_autorizo: aut.autorizo }).then(() => {}, () => {})
      await supabase.from('activity_log').insert({ action: 'UPDATE', entity_type: 'installments', entity_id: gen.id, details: {
        cambio: 'dia_de_pago', lote: l.mz + '-' + l.lt, proyecto: p.name, dia: dia === 'fin' ? 'fin de mes' : Number(dia), cuotas: cambios.length,
        antes: cambios.map(x => x.i.installment_number + ':' + String(x.i.due_date).slice(0, 10)).join(' '),
      } }).then(() => {}, () => {})
      const { data: inst } = await supabase.from('installments').select('id, installment_number, due_date, amount, amount_paid, status').eq('sale_id', gen.id).order('installment_number')
      setData(d => ({ ...d, inst: inst || d.inst }))
      await avisar('✓ Cronograma cambiado: las cuotas vencen ' + texto + '. El contrato ya muestra las fechas nuevas.')
    } catch (e) {
      await avisar('No se pudo cambiar el cronograma (' + (e?.message || e) + '). Si algunas cuotas sí cambiaron, vuelve a aplicar.', { tono: 'error' })
      const { data: inst } = await supabase.from('installments').select('id, installment_number, due_date, amount, amount_paid, status').eq('sale_id', gen.id).order('installment_number')
      if (inst) setData(d => ({ ...d, inst }))
    } finally { setCambiandoDia(false) }
  }

  // PDF y Word salen de la hoja TAL COMO SE VE (con lo corregido a mano)
  const titulo = `Contrato ${p.name || ''} Mz ${l.mz} Lt ${l.lt} - ${c.full_name || ''}`
  // arriba de cada hoja (pedido del 30 sep); todos los proyectos son habilitación urbana progresiva
  const encabezado = 'Contrato de Compromiso de Compraventa - H.U.P. ' + (p.name || '').trim()
  // C6 (28 nov 2026, sql/251): "contrato generado" = alguien lo descargó o lo imprimió (la primera vez)
  const marcarGenerado = () => { if (gen?.id) supabase.from('sales').update({ contrato_generado_at: new Date().toISOString() }).eq('id', gen.id).is('contrato_generado_at', null).then(() => {}, () => {}) }
  async function descargar(tipo) {
    setEditDoc(false)
    setBajando(tipo)
    setListo(null)
    try {
      setListo({ tipo, ...(await prepararArchivo(tipo, hoja.current, titulo, encabezado)) })
      marcarGenerado()
    } catch (e) {
      const m = String(e?.message || e)
      // pestaña abierta desde antes de publicar una versión nueva: la librería vieja ya no está
      if (/dynamically imported module|Importing a module script|error loading dynamically|MIME type/i.test(m))
        await avisar('El panel se actualizó mientras lo tenías abierto: recarga la página (F5) y vuelve a descargar.', { tono: 'error' })
      else await avisar('No se pudo armar el ' + (tipo === 'pdf' ? 'PDF' : 'Word') + ': ' + m)
    } finally { setBajando(null) }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="glass modal print-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head no-print">
          <h2>Contrato{poder ? ' con poder' : ''}{nuevo ? ' NUEVO' : ''} - {c.full_name}</h2>
          <button className="btn-ghost" onClick={() => setEditDoc(!editDoc)}>{editDoc ? '✔ TERMINAR EDICIÓN' : '✎ EDITAR TEXTO'}</button>
          <button className="btn-ghost" disabled={!!bajando} onClick={() => descargar('pdf')}>{bajando === 'pdf' ? 'Armando PDF…' : '⬇ Descargar PDF'}</button>
          <button className="btn-ghost" disabled={!!bajando} onClick={() => descargar('word')}>{bajando === 'word' ? 'Armando Word…' : '⬇ Descargar Word'}</button>
          <button className="btn-primary" onClick={() => { setEditDoc(false); marcarGenerado(); setTimeout(() => imprimirConPie(encabezado), 100) }}>🖨 Imprimir</button>
          <button className="btn-ghost" onClick={onClose}>&#10005;</button>
        </div>
        {listo && (
          <p className="no-print ok" style={{ padding: '8px 12px', margin: '0 0 10px', borderRadius: 10, background: 'rgba(120,200,120,.08)', border: '1px solid rgba(120,200,120,.3)', textTransform: 'none' }}>
            ✓ {listo.tipo === 'pdf' ? 'PDF' : 'Word'} listo. Si no se descargó solo:{' '}
            <a href={listo.url} download={listo.nombre}><b>⬇ haz clic aquí para guardarlo</b></a>
            <button className="link-btn" style={{ marginLeft: 10 }} onClick={() => setListo(null)} aria-label="Cerrar aviso">✕</button>
          </p>
        )}
        {nuevo && (
          <p className="no-print warn" style={{ padding: '8px 12px', margin: '0 0 10px', borderRadius: 10, background: 'rgba(224,178,63,.1)', border: '1px solid rgba(224,178,63,.35)', textTransform: 'none' }}>
            &#9888; Contrato NUEVO para un lote que ya tiene uno firmado. Cuando el cliente lo firme, súbelo en la ficha con <b>&#128260; subir contrato nuevo</b>: pasa a ser el vigente y el anterior queda en <b>contratos anteriores</b>.
          </p>
        )}
        {problemas.length > 0 && (
          <div className="no-print" style={{ padding: '8px 12px', margin: '0 0 10px', borderRadius: 10, background: 'rgba(224,178,63,.1)', border: '1px solid rgba(224,178,63,.35)' }}>
            <p className="warn u-m0"><b>&#9888; Ojo con los documentos del proyecto</b> (el contrato se puede imprimir igual):</p>
            {problemas.map((x, i) => <p key={i} className="warn small" style={{ margin: '2px 0 0' }}>&#8226; {x}</p>)}
            <p className="muted small u-m-400">Se regularizan en PROYECTOS &#8594; EDITAR.</p>
          </div>
        )}
        {faltaFicha.length > 0 && (
          <p className="no-print warn u-tt-n" style={{ padding: '8px 12px', margin: '0 0 10px', borderRadius: 10, background: 'rgba(224,178,63,.1)', border: '1px solid rgba(224,178,63,.35)' }}>
            &#9888; En la ficha del comprador falta: <b>{faltaFicha.join(', ')}</b>. El contrato sale sin ese dato; complétalo en la ficha y vuelve a abrir el contrato.
          </p>
        )}
        {pendientes.length > 0 && (
          <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 12px', margin: '0 0 10px', borderRadius: 10, background: 'rgba(120,170,220,.08)', border: '1px solid rgba(120,170,220,.3)' }}>
            <b className="u-tt-n">&#128197; Día de pago de las cuotas:</b>
            <select value={diaPago} onChange={e => setDiaPago(e.target.value)} disabled={cambiandoDia}
              data-ayuda="Elige el día en que vencerán las cuotas pendientes: quincena (día 15), fin de mes (último día) u otro día. Se aplica al pulsar «Aplicar al cronograma»; las cuotas pagadas no cambian.">
              <option value="15">Quincena (día 15)</option>
              <option value="fin">Fin de mes (último día)</option>
              <option value="otro">Otro día…</option>
            </select>
            {diaPago === 'otro' && (
              <input type="number" min="1" max="31" placeholder="Día (1-31)" value={diaOtro} onChange={e => setDiaOtro(e.target.value)} style={{ width: 110 }} disabled={cambiandoDia}
                data-ayuda="Escribe el día del mes (1 a 31) en que vencerán las cuotas pendientes. Si el mes es más corto, vence en su último día. El contrato muestra las fechas nuevas al aplicar." />
            )}
            <button className="btn-ghost" onClick={cambiarDiaPago} disabled={cambiandoDia}>{cambiandoDia ? 'Cambiando…' : 'Aplicar al cronograma'}</button>
            <span className="muted small u-tt-n">Hoy vencen el día {Number(String(pendientes[0].due_date).slice(8, 10))}. Solo cambia las cuotas no pagadas.</span>
          </div>
        )}
        {editDoc && <p className="no-print" style={{ color: '#e0b34c', fontSize: 12, margin: '0 0 8px' }}>✎ MODO EDICIÓN: haz clic sobre el texto y corrige lo que necesites. Los cambios aplican a esta impresión.</p>}
        <div ref={hoja} className="print-area contract" contentEditable={editDoc} suppressContentEditableWarning
          style={editDoc ? { outline: '2px dashed #e0b34c', outlineOffset: 4 } : undefined}>
          <div className="contract-head" contentEditable={false}>
            {p.logo_url
              // crossOrigin + "?cors=1": con permiso para el PDF y el Word. La dirección distinta
              // es para que el navegador no reuse la copia que guardó SIN permiso (con esa, la
              // imagen ni siquiera se veía en pantalla, 30 sep). Si igual falla, se muestra
              // como antes: en pantalla nunca desaparece.
              ? <img src={p.logo_url + (p.logo_url.includes('?') ? '&' : '?') + 'cors=1'} alt="logo" crossOrigin="anonymous"
                  onError={e => { const i = e.currentTarget; if (i.crossOrigin) { i.removeAttribute('crossorigin'); i.src = p.logo_url } }}
                  style={{ height: 64, width: 'auto', maxWidth: 180, objectFit: 'contain' }} />
              : <Logo size={64} />}
            {/* solo el nombre del proyecto, en negrita (pedido del dueño, 30 sep) */}
            <div className="ch-name">{(p.name || 'URBIS GROUP').toUpperCase()}</div>
          </div>
          {cuerpo}
        </div>
      </div>
    </div>
  )
}
