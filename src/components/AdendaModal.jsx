import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import Logo from './Logo'
import { soles } from '../lib/pagos'
import { MESES, letras, detalleCuotas, referenciaContrato, DEFAULT_TEMPLATE } from '../lib/contrato'
import { imprimirConPie, prepararArchivo, precargar } from '../lib/contratoArchivos'
import { avisar } from '../lib/dialogos'
import { useAuth } from '../context/AuthContext'

// ============================================================================
// LA ADENDA DE UNA VENTA                                          [30 dic 2026]
// ----------------------------------------------------------------------------
// Cuando el contrato firmado ya no dice lo mismo que el sistema (el plano cambió
// el número o los linderos del lote, o se cambió el cronograma), no se firma un
// contrato nuevo: se firma una ADENDA. Formato aprobado por el dueño el 30 dic
// 2026 (el de El Encanto, Mz N): membrete del proyecto, antecedentes (lo que dice
// el contrato), el lote como está HOY, la forma de pago si cambió, ratificación,
// firmas y, si cambió el cronograma, el anexo.
// Arriba va un formulario con "lo que dice el contrato firmado": eso no está en
// el sistema (el lote ya tiene los datos de hoy), se copia del papel una vez y
// queda guardado en sales.adenda_pendiente (sql/296) junto con la alerta.
// El PDF, el Word y la impresión salen por el mismo camino que el contrato.
// ============================================================================

const conNegritas = t => String(t).split(/(\*\*[^*]+\*\*)/g).map((x, i) => (/^\*\*[^*]+\*\*$/.test(x) ? <b key={i}>{x.slice(2, -2)}</b> : x))
const COLS = 'id, total_sale_price, initial_amount_paid, financed_amount, installments_count, monthly_amount, sale_date, status, signed_contract_url, contrato_generado_at, adenda_pendiente, client:clients!sales_client_id_fkey(*), co_client:clients!sales_co_client_id_fkey(*), lot:lots!inner(id, mz, lt, area_m2, boundaries, project_id, aviso)'
const VACIO = { numero: '1', fecha: '', mz: '', lt: '', area: '', frente: '', derecha: '', izquierda: '', fondo: '', motivo: '', ubicacion: false, plan: false, plan_antes: '' }

export default function AdendaModal({ saleId, equiv = [], onClose, alGuardar }) {
  const [gen, setGen] = useState(null)
  const [proyecto, setProyecto] = useState(null)
  const [inst, setInst] = useState([])
  const [f, setF] = useState(VACIO)
  const [error, setError] = useState(null)
  const [editDoc, setEditDoc] = useState(false)
  const [bajando, setBajando] = useState(null)
  const [listo, setListo] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [formato, setFormato] = useState(null)   // 'normal' | 'poder': se pregunta al abrir, igual que el contrato
  const { puedeCorregir } = useAuth()
  const hoja = useRef(null)
  useEffect(() => { precargar() }, [])
  useEffect(() => () => { if (listo?.url) URL.revokeObjectURL(listo.url) }, [listo])

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data: v, error: e } = await supabase.from('sales').select(COLS).eq('id', saleId).single()
      if (!vivo) return
      if (e || !v) { setError('No se pudo cargar la venta: ' + (e?.message || 'no existe')); return }
      const [p, i] = await Promise.all([
        supabase.from('projects').select('*').eq('id', v.lot.project_id).single(),
        supabase.from('installments').select('id, installment_number, due_date, amount, status').eq('sale_id', v.id).order('installment_number'),
      ])
      if (!vivo) return
      const col = v.lot.boundaries?.colindancias || {}
      const g = v.adenda_pendiente?.contrato || {}
      // el número que tenía el lote cuando se firmó: el último renombre del plano (sql/255)
      const antes = String([...equiv].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).pop()?.antes || '').match(/^(.+)-(\w+)$/)
      const fc = new Date((v.contrato_generado_at || v.sale_date || '').slice(0, 10) + 'T12:00:00')
      setF({
        ...VACIO,
        numero: String(v.adenda_pendiente?.numero || 1),
        fecha: g.fecha || (isNaN(fc) ? '' : `el mes de ${MESES[fc.getMonth()]} de ${fc.getFullYear()}`),
        mz: g.mz || antes?.[1] || v.lot.mz, lt: g.lt || antes?.[2] || v.lot.lt,
        area: g.area || String(v.lot.area_m2 ?? ''),
        frente: g.frente || col.frente || '', derecha: g.derecha || col.derecha || '',
        izquierda: g.izquierda || col.izquierda || col.izquiera || '', fondo: g.fondo || col.fondo || '',
        motivo: v.adenda_pendiente?.motivo || '',
        ubicacion: !!v.adenda_pendiente?.ubicacion_cambia, plan: !!v.adenda_pendiente?.plan_cambia, plan_antes: g.plan || '',
      })
      setGen(v); setProyecto(p.data || {}); setInst(i.data || [])
    })()
    return () => { vivo = false }
  }, [saleId])

  if (error || !gen) return (
    <div className="modal-bg" onClick={onClose}>
      <div className="glass modal" onClick={e => e.stopPropagation()}>
        <p className={error ? 'error' : 'muted'}>{error || 'Armando la adenda…'}</p>
        <button className="btn-ghost" onClick={onClose}>Cerrar</button>
      </div>
    </div>
  )

  const p = proyecto || {}, c = gen.client || {}, l = gen.lot || {}
  // Misma metodología que el contrato (ContratoModal): si el proyecto tiene apoderado,
  // primero se elige el formato; CON PODER agrega "debidamente representada por…" a la
  // línea de EL VENDEDOR y firma el apoderado.
  const tplPoder = (p.contract_template || '').includes('{{SI_PODER}}')
  const conPoder = !!p.representante_nombre || tplPoder
  if (conPoder && !formato) return (
    <div className="modal-bg" onClick={onClose}>
      <div className="glass modal" onClick={e => e.stopPropagation()}>
        <p><b>¿Con qué formato se genera la adenda?</b></p>
        <p className="muted small u-tt-n">Usa el mismo formato con el que se firmó el contrato.</p>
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
        <button className="btn-ghost" onClick={onClose}>Cerrar</button>
      </div>
    </div>
  )
  const med = l.boundaries?.medidas || {}, col = l.boundaries?.colindancias || {}
  const lado = k => (k === 'izquierda' ? [med.izquierda || med.izquiera, col.izquierda || col.izquiera] : [med[k], col[k]])
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const tpl = p.contract_template || DEFAULT_TEMPLATE
  const poder = formato === 'poder' && conPoder
  // líneas {{SI_PODER}} / {{SI_SIN_PODER}} de la plantilla: solo las del formato elegido
  const lineasTpl = tpl.split('\n').map(x => x.trim()).filter(Boolean)
    .filter(x => !(x.startsWith('{{SI_PODER}}') && !poder) && !(x.startsWith('{{SI_SIN_PODER}}') && poder))
    .map(x => x.replace(/^\{\{SI_(SIN_)?PODER\}\}/, '').trim())

  // las partes salen de la plantilla del contrato del proyecto (mismo texto que firmó el cliente)
  const domicilio = [c.address, c.district && 'distrito de ' + c.district, c.province && 'provincia de ' + c.province, c.department && 'departamento de ' + c.department].filter(Boolean).join(', ') || '____________________'
  const persona = x => `${x.full_name}, de nacionalidad ${String(x.nationality || 'peruana').toLowerCase()}, identificado/a con ${x.doc_type || 'DNI'} N° ${x.doc_number}`
  const vars = {
    PROYECTO: p.name || '', VENDEDOR: p.titular_name || 'URBIS GROUP', VENDEDOR_DNI: p.titular_dni || '__________',
    VENDEDOR_DOMICILIO: p.office_address || '____________________',
    COMPRADORES: persona(c) + (gen.co_client ? `, y ${persona(gen.co_client)}` : ''), COMPRADOR_DOMICILIO: domicilio,
    COMPRADOR_REFERENCIA: referenciaContrato(c), PARTIDA: p.partida_number || '__________',
  }
  // el texto del poder, igual que en el contrato: "representada" o "representado" según
  // diga la línea de EL VENDEDOR de la plantilla; va donde esté {{REPRESENTACION}} o,
  // si no está, antes de "a quien en adelante se denominará EL VENDEDOR"
  const lineaVendTpl = lineasTpl.find(x => /EL VENDEDOR:/.test(x)) || `**EL VENDEDOR:** {{VENDEDOR}}, identificado/a con DNI N.° {{VENDEDOR_DNI}}, con domicilio en {{VENDEDOR_DOMICILIO}}{{REPRESENTACION}}, a quien en adelante se denominará **EL VENDEDOR**; y de la otra parte:`
  const representad = /identificado\b/i.test(lineaVendTpl) ? 'representado' : 'representada'
  const representacion = poder && !tplPoder ? ', debidamente ' + representad + ' por ' + (p.representante_texto || p.representante_nombre) : ''
  const FRASE_VENDEDOR = /,?\s*((?:\*\*)?a quien en adelante se denominar[aá] (?:\*\*)?EL VENDEDOR)/i
  const conPoderPuesto = lineaVendTpl.includes('{{REPRESENTACION}}')
    ? lineaVendTpl.split('{{REPRESENTACION}}').join(representacion)
    : (poder && !tplPoder ? lineaVendTpl.replace(FRASE_VENDEDOR, (m, frase) => representacion + ', ' + frase) : lineaVendTpl)
  const fill = t => t.replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m))
  const nombreContrato = fill(lineasTpl[0] || 'CONTRATO PRIVADO DE COMPROMISO DE COMPRAVENTA DE LOTE')
  const lineaVendedor = fill(conPoderPuesto)
  const lineaComprador = fill(lineasTpl.find(x => /EL COMPRADOR:/.test(x)) || `**EL COMPRADOR:** ${vars.COMPRADORES}, con domicilio en ${vars.COMPRADOR_DOMICILIO}, a quien en adelante se denominará **EL COMPRADOR**.`)
  const firmaVendedor = poder && p.representante_nombre ? { nombre: p.representante_nombre, dni: p.representante_dni || '__________' } : { nombre: vars.VENDEDOR, dni: vars.VENDEDOR_DNI }

  const mismoLote = String(f.mz).trim().toUpperCase() === String(l.mz).toUpperCase() && String(f.lt).trim() === String(l.lt)
  const mismaArea = Number(f.area) === Number(l.area_m2)
  const prevéAdenda = /mediante adenda/i.test(tpl)
  const motivo = f.motivo.trim() || ('El plano de lotización de EL PROYECTO fue actualizado, lo que modificó '
    + (mismoLote ? 'las colindancias' : 'la numeración y las colindancias') + (mismaArea ? '' : ' y el área') + ' del lote materia de EL CONTRATO.'
    + (prevéAdenda ? ' El numeral 4.2 de EL CONTRATO establece que las variaciones de medidas, linderos, nomenclatura o numeración serán incorporadas mediante adenda.' : ''))
  const planHoy = detalleCuotas(inst)
  const nRat = f.plan ? 'CUARTA' : 'TERCERA', nr = f.plan ? 4 : 3
  const fechaCorta = iso => { const [y, m, d] = String(iso || '').split('-'); return d ? `${d}/${m}/${y}` : '-' }
  const letra = [9, 8, 7].find(t => (inst.length + 1) * (t * 1.15 * 0.3528 + 0.9) <= 232) || 6

  async function guardar(silencio) {
    setGuardando(true)
    const adenda = {
      ...(gen.adenda_pendiente || {}), desde: gen.adenda_pendiente?.desde || new Date().toISOString().slice(0, 10),
      numero: Number(f.numero) || 1, motivo: f.motivo.trim() || null, ubicacion_cambia: f.ubicacion, plan_cambia: f.plan,
      contrato: { fecha: f.fecha, mz: f.mz, lt: f.lt, area: f.area, frente: f.frente, derecha: f.derecha, izquierda: f.izquierda, fondo: f.fondo, plan: f.plan_antes },
    }
    const { error: e } = await supabase.from('sales').update({ adenda_pendiente: adenda }).eq('id', gen.id)
    setGuardando(false)
    if (e) { if (!silencio) await avisar('No se pudo guardar: ' + e.message, { tono: 'error' }); return }
    setGen(g => ({ ...g, adenda_pendiente: adenda })); alGuardar?.()
    if (!silencio) await avisar('✓ Datos de la adenda guardados. La alerta de FALTA ADENDA sigue en la ficha hasta que marques que ya está firmada.')
  }

  const titulo = `Adenda ${p.name || ''} Mz ${l.mz} Lt ${l.lt} - ${c.full_name || ''}`
  const encabezado = 'Adenda al Contrato de Compromiso de Compraventa - H.U.P. ' + (p.name || '').trim()
  async function descargar(tipo) {
    setEditDoc(false); setBajando(tipo); setListo(null)
    try {
      setListo({ tipo, ...(await prepararArchivo(tipo, hoja.current, titulo, encabezado)) })
      if (puedeCorregir) guardar(true)
    } catch (e) {
      const m = String(e?.message || e)
      if (/dynamically imported module|Importing a module script|error loading dynamically|MIME type/i.test(m))
        await avisar('El panel se actualizó mientras lo tenías abierto: recarga la página (F5) y vuelve a descargar.', { tono: 'error' })
      else await avisar('No se pudo armar el ' + (tipo === 'pdf' ? 'PDF' : 'Word') + ': ' + m)
    } finally { setBajando(null) }
  }

  const campo = (k, etiqueta, ayuda, ancho = 150) => (
    <label className="u-tt-n" style={{ display: 'grid', gap: 2, fontSize: 12 }}>{etiqueta}
      <input value={f[k]} onChange={e => set(k, e.target.value)} style={{ width: ancho }} data-ayuda={ayuda} />
    </label>
  )
  const aFirmar = { textAlign: 'center', paddingTop: '8em' }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="glass modal print-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head no-print">
          <h2>Adenda{poder ? ' con poder' : ''} - {c.full_name}</h2>
          <button className="btn-ghost" onClick={() => setEditDoc(!editDoc)}>{editDoc ? '✔ TERMINAR EDICIÓN' : '✎ EDITAR TEXTO'}</button>
          <button className="btn-ghost" disabled={!!bajando} onClick={() => descargar('pdf')}>{bajando === 'pdf' ? 'Armando PDF…' : '⬇ Descargar PDF'}</button>
          <button className="btn-ghost" disabled={!!bajando} onClick={() => descargar('word')}>{bajando === 'word' ? 'Armando Word…' : '⬇ Descargar Word'}</button>
          <button className="btn-primary" onClick={() => { setEditDoc(false); if (puedeCorregir) guardar(true); setTimeout(() => imprimirConPie(encabezado), 100) }}>🖨 Imprimir</button>
          <button className="btn-ghost" onClick={onClose}>&#10005;</button>
        </div>
        {listo && (
          <p className="no-print ok" style={{ padding: '8px 12px', margin: '0 0 10px', borderRadius: 10, background: 'rgba(120,200,120,.08)', border: '1px solid rgba(120,200,120,.3)', textTransform: 'none' }}>
            ✓ {listo.tipo === 'pdf' ? 'PDF' : 'Word'} listo. Si no se descargó solo:{' '}
            <a href={listo.url} download={listo.nombre}><b>⬇ haz clic aquí para guardarlo</b></a>
          </p>
        )}
        <div className="no-print" style={{ padding: '10px 12px', margin: '0 0 10px', borderRadius: 10, background: 'rgba(224,178,63,.08)', border: '1px solid rgba(224,178,63,.35)' }}>
          <p className="u-m0 u-tt-n"><b>📄 Lo que dice el CONTRATO FIRMADO</b> <span className="muted small">(cópialo del papel; el lote de HOY lo pone el sistema)</span>
            {gen.signed_contract_url && <> · <a href={gen.signed_contract_url} target="_blank" rel="noreferrer">ver el contrato firmado</a></>}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
            {campo('numero', 'Adenda N.°', 'Número de esta adenda para este contrato: 1 si es la primera, 2 si ya firmó otra antes.', 70)}
            {campo('fecha', 'El contrato se firmó en…', 'Cuándo se firmó el contrato, como debe leerse en la adenda. Ej.: «el mes de noviembre de 2026» o «fecha 12 de noviembre de 2026».', 230)}
            {campo('mz', 'Manzana', 'La manzana que dice el contrato firmado (puede ser distinta a la de hoy si el plano cambió).', 70)}
            {campo('lt', 'Lote', 'El número de lote que dice el contrato firmado.', 70)}
            {campo('area', 'Área (m²)', 'El área en m² que dice el contrato firmado.', 90)}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
            {campo('frente', 'Frente colinda con', 'Con qué colinda el FRENTE según el contrato firmado. Ej.: JR. ARGENTINA.', 190)}
            {campo('derecha', 'Derecha colinda con', 'Con qué colinda la DERECHA según el contrato firmado. Ej.: LA MZ N LT 1.', 190)}
            {campo('izquierda', 'Izquierda colinda con', 'Con qué colinda la IZQUIERDA según el contrato firmado.', 190)}
            {campo('fondo', 'Fondo colinda con', 'Con qué colinda el FONDO según el contrato firmado.', 190)}
          </div>
          <label className="u-tt-n" style={{ display: 'grid', gap: 2, fontSize: 12, margin: '8px 0' }}>Motivo de la adenda (vacío = el plano de lotización fue actualizado)
            <textarea rows={2} value={f.motivo} onChange={e => set('motivo', e.target.value)}
              data-ayuda="Por qué se firma la adenda, con el texto que debe salir en el punto 1.3. Si lo dejas vacío sale el motivo de siempre: el plano de lotización fue actualizado." /></label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
            <label className="u-tt-n" style={{ fontSize: 12 }}><input type="checkbox" checked={f.ubicacion} onChange={e => set('ubicacion', e.target.checked)}
              data-ayuda="Márcalo si el lote de hoy está en OTRO sitio que el que describe el contrato (no solo cambió el número). La adenda dirá que el comprador conoce y acepta la ubicación nueva." /> El lote cambia de ubicación (el cliente la acepta)</label>
            <label className="u-tt-n" style={{ fontSize: 12 }}><input type="checkbox" checked={f.plan} onChange={e => set('plan', e.target.checked)}
              data-ayuda="Márcalo si las cuotas de hoy ya no son las del contrato firmado. La adenda lleva la forma de pago nueva y el cronograma de hoy como anexo." /> Cambió el cronograma de pagos</label>
            {f.plan && campo('plan_antes', 'El contrato decía', 'Las cuotas como las dice el contrato firmado. Ej.: 47 cuotas mensuales de S/ 337.00 y 1 cuota de S/ 311.00.', 330)}
            {conPoder && (
              <label className="u-tt-n" style={{ fontSize: 12 }}>Formato{' '}
                <select value={formato} onChange={e => setFormato(e.target.value)} data-ayuda="El formato de la adenda, igual que en el contrato: el de siempre (firma la titular) o CON PODER (firma el apoderado y se nombra su poder).">
                  <option value="normal">De siempre: firma {p.titular_name || 'la titular'}</option>
                  <option value="poder">CON PODER: firma {p.representante_nombre || p.titular_name}</option>
                </select></label>
            )}
            {puedeCorregir && <button className="btn-ghost" onClick={() => guardar(false)} disabled={guardando}>{guardando ? 'Guardando…' : '💾 Guardar estos datos'}</button>}
          </div>
        </div>
        {editDoc && <p className="no-print" style={{ color: '#e0b34c', fontSize: 12, margin: '0 0 8px' }}>✎ MODO EDICIÓN: haz clic sobre el texto y corrige lo que necesites. Los cambios aplican a esta impresión.</p>}

        <div ref={hoja} className="print-area contract" contentEditable={editDoc} suppressContentEditableWarning
          style={editDoc ? { outline: '2px dashed #e0b34c', outlineOffset: 4 } : undefined}>
          <div className="contract-head" contentEditable={false}>
            {p.logo_url
              ? <img src={p.logo_url + (p.logo_url.includes('?') ? '&' : '?') + 'cors=1'} alt="logo" crossOrigin="anonymous"
                  onError={e => { const i = e.currentTarget; if (i.crossOrigin) { i.removeAttribute('crossorigin'); i.src = p.logo_url } }}
                  style={{ height: 64, width: 'auto', maxWidth: 180, objectFit: 'contain' }} />
              : <Logo size={64} />}
            <div className="ch-name">{(p.name || 'URBIS GROUP').toUpperCase()}</div>
          </div>
          <h2 className="u-ta-c">ADENDA N.° {f.numero || 1} AL {nombreContrato}</h2>
          <p>Conste por el presente instrumento privado la Adenda al Contrato de Compromiso de Compraventa de Lote en Habilitación Urbana Progresiva, con Reserva de Propiedad, que celebran de una parte:</p>
          <p>{conNegritas(lineaVendedor)}</p>
          <p>{conNegritas(lineaComprador)}</p>
          <p>Las partes celebran la presente adenda bajo los términos y condiciones siguientes:</p>

          <h3>CLÁUSULA PRIMERA: ANTECEDENTES</h3>
          <p>1.1. En {f.fecha || '____________________'} las partes suscribieron el {nombreContrato} (en adelante, <b>EL CONTRATO</b>), respecto del lote identificado como <b>Manzana {f.mz}, Lote {f.lt}</b>, de {f.area} m², por el precio total de {soles(gen.total_sale_price)} ({letras(Number(gen.total_sale_price))} SOLES).</p>
          <p>1.2. En EL CONTRATO el lote se describió con los linderos siguientes: frente con {f.frente || '__________'}; derecha con {f.derecha || '__________'}; izquierda con {f.izquierda || '__________'}; y fondo con {f.fondo || '__________'}.</p>
          <p>1.3. {motivo}</p>

          <h3>CLÁUSULA SEGUNDA: OBJETO DE LA ADENDA</h3>
          <p>Por la presente adenda las partes acuerdan precisar la descripción del lote materia de EL CONTRATO conforme al plano de lotización vigente. En consecuencia, la descripción del lote de EL CONTRATO queda redactada así:</p>
          <table className="ctable"><tbody>
            <tr><td><b>Manzana</b></td><td>{l.mz}</td></tr>
            <tr><td><b>Lote</b></td><td>{l.lt}</td></tr>
            <tr><td><b>Área aproximada</b></td><td>{l.area_m2} m²</td></tr>
            {['frente', 'derecha', 'izquierda', 'fondo'].map(k => (
              <tr key={k}><td><b>{k[0].toUpperCase() + k.slice(1)}</b></td><td>{lado(k)[0] || '-'} colinda con {lado(k)[1] || '-'}</td></tr>
            ))}
          </tbody></table>
          {f.ubicacion
            ? <p>2.1. <b>EL COMPRADOR</b> declara haber sido informado de la ubicación del lote Manzana {l.mz}, Lote {l.lt} en el plano de lotización vigente, cuyo frente da a {col.frente || '__________'}; declara conocerla y aceptarla, y reconoce que este es el lote materia de EL CONTRATO. El precio del lote no varía.</p>
            : <p>2.1. La presente precisión no modifica la ubicación ni el precio del lote; únicamente actualiza su {mismoLote ? '' : 'numeración y '}descripción conforme al plano de lotización vigente.</p>}

          {f.plan && <>
            <h3>CLÁUSULA TERCERA: FORMA DE PAGO DEL SALDO</h3>
            <p>3.1. Las partes acuerdan modificar la forma de pago del saldo financiado de {soles(gen.financed_amount)} ({letras(Number(gen.financed_amount || 0))} SOLES){f.plan_antes ? `, prevista en EL CONTRATO (${f.plan_antes})` : ''}, la que queda establecida en {inst.length} cuotas: {planHoy}, conforme al cronograma del Anexo 1 de la presente adenda, que reemplaza al cronograma de EL CONTRATO.</p>
            <p>3.2. El precio total del lote, la cuota inicial pagada y el saldo financiado no varían.</p>
          </>}

          <h3>CLÁUSULA {nRat}: RATIFICACIÓN</h3>
          <p>{nr}.1. Las partes ratifican EL CONTRATO en todas sus demás cláusulas y anexos, los que se mantienen vigentes en todo lo que no haya sido modificado por la presente adenda. El precio total del lote y los pagos efectuados a la fecha se mantienen sin variación.</p>
          <p>{nr}.2. La presente adenda forma parte integrante de EL CONTRATO.</p>
          <p>Leída la presente adenda por las partes y encontrándola conforme a su voluntad, la suscriben por duplicado en la ciudad de Pucallpa, a los ______ días del mes de ____________________ del 20____.</p>
          <div>
            <table className="ctable firmas"><tbody><tr>
              <td style={aFirmar}>______________________________<br /><b>EL VENDEDOR</b><br />{firmaVendedor.nombre}<br />DNI: {firmaVendedor.dni}</td>
              <td style={aFirmar}>______________________________<br /><b>EL COMPRADOR</b><br />{c.full_name}<br />{c.doc_type || 'DNI'}: {c.doc_number}</td>
            </tr>
            {gen.co_client && (<tr>
              <td style={aFirmar}></td>
              <td style={aFirmar}>______________________________<br /><b>EL COMPRADOR (2)</b><br />{gen.co_client.full_name}<br />{gen.co_client.doc_type || 'DNI'}: {gen.co_client.doc_number}</td>
            </tr>)}
            </tbody></table>
          </div>
          {f.plan && (
            <div>
              <h3 style={{ pageBreakBefore: 'always' }}>ANEXO 1: CRONOGRAMA DE PAGOS</h3>
              <table className="ctable compacta" data-letra={letra} style={{ fontSize: letra + 'pt' }}>
                <thead><tr><th>Cuota</th><th>Monto</th><th>Fecha de pago</th><th>Estado</th></tr></thead>
                <tbody>{inst.map(i => (
                  <tr key={i.id}><td>{String(i.installment_number).padStart(2, '0')}</td><td>{soles(i.amount)}</td><td>{fechaCorta(i.due_date)}</td><td>{i.status === 'pagado' ? 'PAGADA' : '[  ]'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
