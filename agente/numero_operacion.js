// ============================================================================
// QUÉ NÚMERO DEL VOUCHER ES EL DE LA OPERACIÓN                     [21 dic 2026]
// ----------------------------------------------------------------------------
// Va dentro de las instrucciones de los tres que leen vouchers: el de Cobrar
// (lector_vouchers.js), el de gastos (lector_comprobantes.js) y el agente de cobranza.
// Con el número mal leído, dos pagos distintos parecen el mismo (sql/278):
//   · Banco de la Nación en ventanilla: se tomaba el "RP" de arriba, que se repite en
//     depósitos distintos (0385999 a las 16:45 y a las 16:46 del 03/12).
//   · BBVA: el número sale partido en dos líneas ("0000025" y "44" = 000002544) y se
//     guardaba solo la primera.
// ============================================================================
module.exports = `Casos en que es fácil equivocarse de número:
  · Banco de la Nación, depósito en ventanilla (papel con "S/A.", "RP:", "ORDENANTE" y "EJECUTANTE"): el "RP" de arriba a la derecha NO es el número de operación, se repite en depósitos distintos. El que vale es el número de 9 dígitos que está solo, al pie, en la línea que sigue a la de la hora (por ejemplo 308700064). Si esa línea está cortada o no se lee, el número queda vacío: nunca pongas el RP en su lugar.
  · Banco de la Nación, agente o comercio (papel con "COMERCIO" y "OPERACION"): el que dice OPERACION, no el REF ni la clave de validación.
  · BBVA en el celular: si el número está partido en dos líneas ("0000025" y debajo "44"), es uno solo: júntalo completo, con sus ceros (000002544).`
