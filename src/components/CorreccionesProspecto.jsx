import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { avisar, pedir } from '../lib/dialogos'
import { savedFx } from '../lib/saveFx'

// CORREGIR LO REGISTRADO EN UN PROSPECTO (31 dic 2026, sql/309, pedido del dueño): una nota,
// una visita o el celular se corrigen libremente las primeras 24 horas; después la corrección
// se manda con su motivo y espera el permiso de un jefe. Quién puede lo decide la base
// (prospecto_corregir); aquí solo se sabe de antemano para pedir el motivo de una vez.
export const HORAS_LIBRES = 24
export const TIPOS_NOTA = [['nota', '📝 Nota'], ['llamada', '📞 Llamada'], ['whatsapp', '💬 WhatsApp'], ['visita', '🚗 Visita']]
const TIPO = Object.fromEntries(TIPOS_NOTA)
const RESULTADO = { respondio: 'Respondió', no_respondio: 'No respondió' }
const cel = s => { const d = String(s || '').replace(/\D/g, ''); return d.length === 11 && d.startsWith('51') ? d.slice(2).replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : d }
const cuando = iso => new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' })

// manda la corrección: 'aplicada' | 'pendiente' | 'pide_permiso' | null (no salió, ya se avisó)
export async function corregir(lead, actividad, cambios, motivo) {
  const { data, error } = await supabase.rpc('prospecto_corregir', { p_lead: lead, p_actividad: actividad, p_cambios: cambios, p_motivo: motivo || null })
  if (error) { avisar(/schema cache/i.test(error.message) ? 'Falta correr sql/309 (correcciones de prospectos) en la base.' : error.message, { tono: 'error' }); return null }
  if (data.estado !== 'pide_permiso') savedFx()
  return data.estado
}

// "24 horas o jefe": si hay que pedir permiso se sabe antes de guardar
export function useLibre() {
  const { profile, esJefeReal } = useAuth()
  return (autor, desde) => esJefeReal || (autor === profile?.id && Date.now() - new Date(desde).getTime() < HORAS_LIBRES * 3600000)
}

// EL EDITOR DE UNA NOTA O VISITA, en el mismo sitio donde se lee
export function EditorNota({ lead, nota, pedido, onListo, onCerrar }) {
  const libre = useLibre()(nota.created_by, nota.created_at)
  const de = pedido?.despues || nota                       // si ya mandó una corrección, sigue desde esa
  const [f, setF] = useState({ note: de.note, tipo: de.tipo, resultado: de.resultado || null })
  const [motivo, setMotivo] = useState(pedido?.motivo || '')
  const [pide, setPide] = useState(!libre)
  const [ocupado, setOcupado] = useState(false)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))

  async function guardar() {
    setOcupado(true)
    const r = await corregir(lead, nota.id, { ...f, resultado: f.tipo === 'nota' ? null : f.resultado }, pide ? motivo.trim() : null)
    setOcupado(false)
    if (r === 'pide_permiso') setPide(true)                 // se cumplieron las 24 horas con el editor abierto
    else if (r) onListo(r)
  }

  return (
    <div className="pr-nota pr-editor">
      <div className="pr-chips u-m0">
        {TIPOS_NOTA.map(([v, t]) => <button key={v} type="button" className={'chip' + (f.tipo === v ? ' on' : '')} onClick={() => set('tipo', v)}>{t}</button>)}
      </div>
      {f.tipo !== 'nota' && (
        <div className="pr-chips u-m0">
          {Object.entries(RESULTADO).map(([v, t]) => <button key={v} type="button" className={'chip' + (f.resultado === v ? ' on' : '')} onClick={() => set('resultado', f.resultado === v ? null : v)}>{v === 'respondio' ? '✅ ' : '📵 '}{t}</button>)}
        </div>
      )}
      <textarea rows={3} autoFocus value={f.note} onChange={e => set('note', e.target.value)} aria-label="Texto de la nota"
        data-ayuda="Corrige aquí lo que escribiste. Arriba puedes cambiar si fue nota, llamada, WhatsApp o visita. Cómo estaba antes queda guardado." />
      {pide && (
        <label className="small">Ya pasaron {HORAS_LIBRES} horas: ¿por qué hay que corregirla?
          <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Me equivoqué de resultado, faltó un dato…"
            data-ayuda="Lo lee quien da el permiso. Al aprobarlo, la corrección se aplica sola; mientras tanto la nota sigue como está." />
        </label>
      )}
      <div className="u-d-f u-g-8 u-fwr">
        <button type="button" className="btn-primary" disabled={ocupado || !f.note.trim() || (pide && !motivo.trim())} onClick={guardar}>{ocupado ? 'Guardando…' : pide ? 'Pedir permiso' : 'Guardar corrección'}</button>
        <button type="button" className="btn-ghost" onClick={onCerrar}>Cancelar</button>
      </div>
    </div>
  )
}

// qué cambia: solo lo que es distinto
function Cambio({ c }) {
  const { antes: a, despues: d } = c
  if (!c.actividad_id) return <p className="pr-cambio">Celular: <s>{cel(a.phone)}</s> → <b>{cel(d.phone)}</b></p>
  return (
    <>
      {a.tipo !== d.tipo && <p className="pr-cambio">Tipo: <s>{TIPO[a.tipo]}</s> → <b>{TIPO[d.tipo]}</b></p>}
      {a.resultado !== d.resultado && <p className="pr-cambio">Resultado: <s>{RESULTADO[a.resultado] || 'sin marcar'}</s> → <b>{RESULTADO[d.resultado] || 'sin marcar'}</b></p>}
      {a.note !== d.note && <p className="pr-cambio"><s>{a.note}</s><br />→ <b>{d.note}</b></p>}
    </>
  )
}

const FIN = { aprobada: ['✅ Aprobada', '#6fdd9b'], rechazada: ['❌ No aprobada', '#ff8e7a'] }

// LA BANDEJA, arriba de Prospectos. El jefe: lo que espera su permiso. El vendedor: lo que
// pidió, y por 3 días lo que le contestaron. Sin nada que mostrar no se dibuja.
export default function CorreccionesProspecto({ esJefe, onAbrir, onCambio }) {
  const { profile } = useAuth()
  const [filas, setFilas] = useState([])
  const [gente, setGente] = useState({})
  const [ocupado, setOcupado] = useState(null)

  const cargar = useCallback(async () => {
    if (!profile?.id) return
    let q = supabase.from('prospecto_correcciones').select('*, lead:leads(full_name)').order('pedido_at')
    if (esJefe) q = q.eq('estado', 'pendiente')
    else q = q.eq('pedido_por', profile.id).or('estado.eq.pendiente,and(estado.in.(aprobada,rechazada),resuelto_at.gte.' + new Date(Date.now() - 3 * 86400000).toISOString() + ')')
    const { data, error } = await q.limit(100)
    if (error) { setFilas([]); return }                       // sin sql/309 la tabla no existe y no se ve nada
    setFilas(data || [])
    const ids = [...new Set((data || []).map(c => c.pedido_por))]
    if (esJefe && ids.length) supabase.from('profiles').select('id, full_name').in('id', ids).then(({ data }) => setGente(Object.fromEntries((data || []).map(p => [p.id, p.full_name]))))
  }, [esJefe, profile?.id])
  useEffect(() => {
    cargar()
    const volver = () => { if (!document.hidden) cargar() }
    window.addEventListener('urbis-prospectos', cargar)
    document.addEventListener('visibilitychange', volver)
    return () => { window.removeEventListener('urbis-prospectos', cargar); document.removeEventListener('visibilitychange', volver) }
  }, [cargar])

  async function resolver(c, aprobar) {
    let respuesta = null
    if (!aprobar) {
      respuesta = await pedir('¿Por qué no se aprueba?\n\nLo lee ' + (gente[c.pedido_por] || 'quien lo pidió') + ' en su pantalla de prospectos.', { titulo: 'No aprobar la corrección', obligatorio: true, tipo: 'largo', aceptar: 'No aprobar', ayudaMouse: 'El motivo por el que no se corrige. Es obligatorio y le sale al vendedor en sus prospectos por 3 días.' })
      if (respuesta === null) return
    }
    setOcupado(c.id)
    const { error } = await supabase.rpc('correccion_resolver', { p_id: c.id, p_aprobar: aprobar, p_respuesta: respuesta })
    setOcupado(null)
    if (error) avisar(error.message, { tono: 'error' }); else savedFx()
    onCambio()                                               // recarga la lista, el contador del menú y esta bandeja
  }

  if (!filas.length) return null
  return (
    <section className="glass pr-permisos">
      <h2>{esJefe ? `✏️ ${filas.length} ${filas.length === 1 ? 'corrección espera' : 'correcciones esperan'} tu permiso` : '✏️ Tus correcciones'}</h2>
      {filas.map(c => (
        <article key={c.id} className="pr-permiso">
          <p className="pr-nota-cab">
            {!esJefe && <b style={{ color: FIN[c.estado]?.[1] || '#e0b34c' }}>{FIN[c.estado]?.[0] || '⏳ Esperando permiso'} · </b>}
            {esJefe && <>{gente[c.pedido_por] || 'Vendedor'} · </>}{c.actividad_id ? TIPO[c.antes.tipo] : '📱 Celular'} de <button type="button" className="link-btn" onClick={() => onAbrir(c.lead_id)}>{c.lead?.full_name || 'ver prospecto'}</button> · {cuando(c.pedido_at)}
          </p>
          <Cambio c={c} />
          {c.motivo && <p className="pr-cambio muted">Motivo: {c.motivo}</p>}
          {!esJefe && c.respuesta && <p className="pr-cambio">Respuesta: <b>{c.respuesta}</b></p>}
          {esJefe && (
            <div className="u-d-f u-g-8 u-fwr">
              <button type="button" className="btn-primary" disabled={ocupado === c.id} onClick={() => resolver(c, true)}>Aprobar</button>
              <button type="button" className="btn-ghost" disabled={ocupado === c.id} onClick={() => resolver(c, false)}>No aprobar</button>
            </div>
          )}
        </article>
      ))}
    </section>
  )
}
