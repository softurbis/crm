import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { buscarPorDocumento, esPendiente, tieneFotoDni, faltanParaContrato } from '../lib/cobros'
import { aplicarDni } from '../lib/leerDni'
import { useLecturaDni, AvisoLecturaDni, SubirDni } from './LecturaDni'

const TIPOS_DOC = ['DNI', 'CE', 'PASAPORTE', 'RUC']
const ESTADOS_CIVILES = ['SOLTERO(A)', 'CASADO(A)', 'CONVIVIENTE', 'DIVORCIADO(A)', 'VIUDO(A)']
// lo que se trae de la ficha ya registrada cuando el documento es de otra persona guardada
const CAMPOS_FICHA = ['full_name', 'phone', 'phone2', 'phone2_relation', 'address', 'address_reference', 'district', 'province', 'department', 'civil_status', 'nationality', 'dni_url', 'dni_front_url', 'dni_back_url']
export const PARENTESCOS = ['MADRE', 'PADRE', 'ESPOSO(A)', 'CONVIVIENTE', 'HIJO(A)', 'HERMANO(A)', 'OTRO FAMILIAR', 'AMIGO(A)', 'EL MISMO COMPRADOR']
const lleno = v => v !== null && v !== undefined && String(v).trim() !== ''

// Busca clientes EN EL SERVIDOR por nombre o documento (la lista entera pasa de
// 1000 filas y el servidor la corta). Al elegir, trae la ficha completa.
export function BuscarCliente({ onElegir, excluir = [], placeholder = 'Busca por nombre o DNI (mínimo 3 letras)…' }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState([])
  const [buscando, setBuscando] = useState(false)
  useEffect(() => {
    const t = q.replace(/[,()*%]/g, ' ').trim()
    if (t.length < 3) { setRes([]); return }
    let vivo = true
    setBuscando(true)
    const h = setTimeout(async () => {
      const { data } = await supabase.from('clients').select('id, full_name, doc_type, doc_number, phone')
        .or(`full_name.ilike.*${t}*,doc_number.ilike.*${t}*`).order('full_name').limit(12)
      if (vivo) { setRes((data || []).filter(c => !excluir.includes(c.id))); setBuscando(false) }
    }, 300)
    return () => { vivo = false; clearTimeout(h) }
  }, [q])
  async function elegir(c) {
    const { data } = await supabase.from('clients').select('*').eq('id', c.id).single()
    setQ(''); setRes([])
    onElegir(data || c)
  }
  return (
    <div className="bsc" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
      <input className="search u-tt-n" value={q} placeholder={placeholder} onChange={e => setQ(e.target.value)}
        data-ayuda="Busca un cliente ya registrado por su nombre o por su número de documento (mínimo 3 letras o dígitos). Al elegirlo se traen todos los datos de su ficha." />
      {q.trim().length >= 3 && (
        <div className="bsc-menu glass" style={{ position: 'static', marginTop: 4 }}>
          {buscando && <p className="muted bsc-nada">Buscando…</p>}
          {!buscando && !res.length && <p className="muted bsc-nada">Nadie coincide con «{q}».</p>}
          <div className="bsc-lista">
            {res.map(c => (
              <button type="button" key={c.id} className="bsc-op" onClick={() => elegir(c)}>
                <span className="bsc-lbl">{c.full_name}</span>
                <span className="bsc-sub muted">{esPendiente(c) ? 'DNI pendiente' : `${c.doc_type} ${c.doc_number}`}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Los datos que pide el contrato. La persona puede venir de una separacion
// (solo nombre y celular), de un cliente ya registrado o ser nueva.
export default function FormPersona({ persona, setPersona, archivo, setArchivo, titulo, excluirDoc, onLeyendo }) {
  const [otra, setOtra] = useState(null)   // otra ficha con el mismo documento
  const dniIA = useLecturaDni()
  const ultima = useRef(persona)            // la persona al momento de llegar la lectura
  ultima.current = persona
  // quien usa el formulario no registra mientras la IA lee (si no, la lectura
  // llegaría después de guardar); al cerrarse el formulario deja de "leer"
  useEffect(() => { onLeyendo?.(dniIA.leyendo) }, [dniIA.leyendo])
  useEffect(() => () => onLeyendo?.(false), [])
  const set = (k, v) => setPersona(p => ({ ...p, [k]: v }))
  const tipoDoc = persona.doc_type && persona.doc_type !== 'PEND' ? persona.doc_type : 'DNI'
  const docVisible = persona.doc_type === 'PEND' ? '' : (persona.doc_number || '')
  const falta = faltanParaContrato(persona, archivo)
  const repetidoConTitular = excluirDoc && docVisible && docVisible.toUpperCase() === String(excluirDoc).toUpperCase()

  // Si el documento ya es de otra ficha, es la misma persona registrada antes:
  // se cargan SUS datos (nombre legal, domicilio, DNI) para revisarlos, en vez
  // de pisarlos con lo que se escribio rapido al separar. Lo que ella no tenga
  // se completa con lo de aqui.
  async function revisarDoc() {
    setOtra(null)
    if (!docVisible.trim()) return
    const c = await buscarPorDocumento(tipoDoc, docVisible)
    if (!c || c.id === persona.id) return
    setOtra(c)
    setPersona(p => {
      const n = { ...p }
      for (const k of CAMPOS_FICHA) if (lleno(c[k])) n[k] = c[k]
      return n
    })
  }

  // Lo que leyó la IA del DNI va al formulario. Si ese documento ya es de otra
  // ficha, primero se traen sus datos registrados (como revisarDoc) y encima va lo
  // del DNI, que es el dato legal.
  async function aplicarLectura(L) {
    const doc = L.es_documento ? L.numero_documento : null
    const ficha = doc ? await buscarPorDocumento(L.tipo_documento === 'CE' ? 'CE' : 'DNI', doc) : null
    const actual = ultima.current
    let base = actual
    if (ficha && ficha.id !== actual.id) {
      base = { ...actual }
      for (const k of CAMPOS_FICHA) if (lleno(ficha[k])) base[k] = ficha[k]
      setOtra(ficha)
    } else if (doc) setOtra(null)
    const r = aplicarDni(base, L)
    setPersona(r.nuevo)
    return r
  }
  const dniSubido = persona.dni_url ? [persona.dni_url] : [persona.dni_front_url, persona.dni_back_url].filter(Boolean)

  return (
    <div className="fp">
      {titulo && <p className="fl-lbl u-m-006">{titulo}</p>}
      <div className="form-grid">
        {/* el DNI va primero: al elegirlo la IA lo lee y llena los datos de abajo */}
        <div className="span2">
          <span className="muted small u-d-b u-mb-4">DNI (frente y reverso) · la IA lo lee y llena los datos</span>
          <SubirDni archivos={archivo} setArchivos={setArchivo} dniIA={dniIA} aplicar={aplicarLectura} />
          {tieneFotoDni(persona) && !archivo && (
            <span className="ok small" style={{ display: 'block', margin: '2px 0' }}>
              ✓ Ya está subida — <a href={persona.dni_url || persona.dni_front_url} target="_blank" rel="noreferrer">ver</a> (sube otra solo si hay que cambiarla)
              {!dniIA.leyendo && <> · <button type="button" className="link-btn" onClick={() => dniIA.leer(dniSubido, aplicarLectura)}>&#128269; leer sus datos</button></>}
            </span>
          )}
          <AvisoLecturaDni estado={dniIA.estado} />
        </div>
        <label>Tipo de documento
          <select value={tipoDoc} onChange={e => set('doc_type', e.target.value)}
            data-ayuda="Elige el documento de identidad: DNI (peruano, 8 dígitos), CE (carné de extranjería), pasaporte o RUC. Sale impreso en el contrato junto al número.">
            {TIPOS_DOC.map(t => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>N° de documento
          <input value={docVisible} inputMode={tipoDoc === 'DNI' ? 'numeric' : undefined} maxLength={tipoDoc === 'DNI' ? 8 : 20}
            data-ayuda="Escribe el número del documento (DNI: 8 dígitos). Al salir del campo se revisa si ya hay un cliente con ese documento: si existe, se cargan sus datos para no duplicar la ficha."
            onChange={e => setPersona(p => ({ ...p, doc_number: e.target.value.trim(), doc_type: tipoDoc }))} onBlur={revisarDoc} />
        </label>
        <label className="span2">Nombres y apellidos completos
          <input value={persona.full_name || ''} onChange={e => set('full_name', e.target.value)}
            data-ayuda="Escribe los nombres y apellidos completos tal como figuran en el DNI. Así salen impresos en el contrato de compraventa." />
        </label>
        <label>Celular principal
          <input value={persona.phone || ''} inputMode="tel" onChange={e => set('phone', e.target.value)}
            data-ayuda="Escribe el celular principal del cliente (9 dígitos, ej. 961234567). Es el número al que se le escribe por WhatsApp para cobranza y avisos." />
        </label>
        <label>Celular 2 <span className="muted small">(opcional)</span>
          <input value={persona.phone2 || ''} inputMode="tel" onChange={e => set('phone2', e.target.value)}
            data-ayuda="Opcional: otro celular de contacto (de un familiar o un segundo número) por si no responde el principal. Sale en el contrato como número de contacto secundario." />
        </label>
        <label className="span2">¿De quién es el celular 2? <span className="muted small">(mamá, papá, esposa…)</span>
          <input value={persona.phone2_relation || ''} list="parentescos-fp" placeholder="ej: MADRE" onChange={e => set('phone2_relation', e.target.value)}
            data-ayuda="Escribe o elige de quién es el celular 2: MADRE, PADRE, ESPOSA, HIJO… Puedes agregar el nombre. Sale en el contrato junto al número de contacto secundario." />
          <datalist id="parentescos-fp">{PARENTESCOS.map(v => <option key={v} value={v} />)}</datalist>
        </label>
        <label className="span2">Dirección (domicilio)
          <input value={persona.address || ''} placeholder="Jr. / Av. / AA.HH., Mz, Lt" onChange={e => set('address', e.target.value)}
            data-ayuda="Escribe el domicilio del cliente (calle o AA.HH., manzana y lote). Sale impreso en el contrato como su dirección legal." />
        </label>
        <label className="span2">Referencia del domicilio
          <input value={persona.address_reference || ''} placeholder="ej: frente al colegio, a media cuadra del mercado" onChange={e => set('address_reference', e.target.value)}
            data-ayuda="Escribe cómo ubicar la casa (ej. frente al colegio, a media cuadra del mercado). Sale en el contrato después de la dirección: «y cuya referencia es…»." />
        </label>
        <label>Distrito <input value={persona.district || ''} onChange={e => set('district', e.target.value)} data-ayuda="Escribe el distrito del domicilio (ej. Callería, Yarinacocha, Manantay). Completa la dirección que sale en el contrato." /></label>
        <label>Provincia <input value={persona.province || ''} onChange={e => set('province', e.target.value)} data-ayuda="Escribe la provincia del domicilio (ej. Coronel Portillo). Completa la dirección que sale en el contrato." /></label>
        <label>Departamento <input value={persona.department || ''} onChange={e => set('department', e.target.value)} data-ayuda="Escribe el departamento del domicilio (ej. Ucayali). Completa la dirección que sale en el contrato." /></label>
        <label>Estado civil
          <select value={persona.civil_status || ''} onChange={e => set('civil_status', e.target.value)}
            data-ayuda="Elige el estado civil según el DNI. Sale impreso en el contrato junto a los demás datos del comprador.">
            <option value="">- elegir -</option>
            {[...new Set([...ESTADOS_CIVILES, ...(persona.civil_status ? [persona.civil_status] : [])])].map(v => <option key={v}>{v}</option>)}
          </select>
        </label>
      </div>
      {otra && (
        <p className="hint small u-m-600">
          &#128279; Ese documento ya está registrado a nombre de <b>{otra.full_name}</b>. Es la misma persona:
          arriba se cargaron sus datos registrados — revísalos. Al registrar se usa esa ficha (no queda duplicada).
        </p>
      )}
      {repetidoConTitular && <p className="error small">El co-comprador no puede tener el mismo documento que el titular.</p>}
      {falta.length > 0
        ? <p className="fl-falta">&#9888; Falta para el contrato: {falta.join(', ')}</p>
        : <p className="ok small u-m-600">✓ Datos completos para el contrato</p>}
    </div>
  )
}
