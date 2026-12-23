import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import AlertaTelegram from './AlertaTelegram'

// LOS AVISOS DE ARRIBA, EN UNA SOLA LÍNEA (22 dic 2026). Antes la franja de firmas, la de pagos y
// la de Telegram se apilaban: con 5 proyectos, la socia abría Pagos en el celular y no veía ni un
// pago. Ahora cada aviso es un botón corto; al tocarlo se abre su lista (las tarjetas de siempre)
// y se cierra sola al ir a otra pantalla. Con un solo proyecto, el botón lleva directo a Gastos.
const cuenta = l => l.reduce((s, p) => s + p.n, 0)
const suma = l => l.reduce((s, p) => s + Number(p.total || 0), 0)

export default function AvisosArriba({ porFirmar, porPagar, esSocia, soles, onIr, telegram }) {
  const { pathname } = useLocation()
  const [ver, setVer] = useState(null)            // 'firma' | 'pago' | null
  useEffect(() => { setVer(null) }, [pathname])
  if (!porFirmar.length && !porPagar.length && !telegram) return null

  const tocar = (tipo, l) => l.length === 1 ? onIr(l[0].id) : setVer(v => v === tipo ? null : tipo)
  const Boton = (tipo, l, icono, texto, ayuda) => l.length > 0 && (
    <button type="button" className={'av-b ' + tipo + (ver === tipo ? ' on' : '')} aria-expanded={l.length > 1 ? ver === tipo : undefined}
      data-ayuda={ayuda} onClick={() => tocar(tipo, l)}>
      <span aria-hidden="true">{icono}</span><b>{cuenta(l)}</b> {texto}
      <span className="av-monto">{soles(suma(l))}</span>
      <span className="av-flecha" aria-hidden="true">{l.length === 1 ? '→' : ver === tipo ? '▴' : '▾'}</span>
    </button>
  )
  const lista = ver === 'firma' ? porFirmar : ver === 'pago' ? porPagar : []

  return (
    <div className="avisos">
      {Boton('firma', porFirmar, '✍', 'por firmar', 'Gastos que esperan tu firma. Toca para ver en qué proyecto están.')}
      {Boton('pago', porPagar, '💸', 'por pagar', 'Gastos aprobados a los que les falta el pago y su voucher. Toca para ver en qué proyecto están.')}
      {telegram && <AlertaTelegram corta />}
      {lista.length > 0 && (
        <div className="av-lista">
          {lista.map(p => (
            <button key={p.id} type="button" className={'tp-card' + (ver === 'pago' ? ' pago' : '')} onClick={() => { setVer(null); onIr(p.id) }}>
              <b className="tp-proy">{p.name}</b>
              <span className="tp-monto">{soles(p.total)}</span>
              <span className="tp-n">{p.n} {p.n === 1 ? 'solicitud' : 'solicitudes'}</span>
              <span className="tp-ir">{ver === 'pago' ? 'Pagar y subir voucher' : esSocia ? 'Revisar y firmar' : 'Firmar ahora'} →</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
