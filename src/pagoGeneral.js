// Pago general repartido en varias OT (2026-12-12).
// Un cliente transfiere UNA vez por varias OT: se registra una sola vez y se
// divide. Modelo (mismo criterio que el prorrateo de compras): un abono por
// proyecto en p.abonos, cada uno con su parte en `monto`, más
// `pagoGeneral = { id, total, partes: [{ ot, monto }] }` para mostrar
// «parte de un pago de 5.000.000 · 3 OT» y poder borrar las partes juntas.
import { redondear, repartirIguales, repartirProporcional } from './prorrateo.js'

export const nuevoIdPago = () => 'pg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

// Total con IVA de una factura (exenta => monto = neto). Igual que en AbonosOT.
export const totalFactura = f => Math.round(f.monto || (f.neto || 0) * 1.19)

// Lo que le falta por cobrar a una OT: facturas con IVA menos lo ya abonado.
export function pendienteDe(facturasOT, abonos) {
  const fact = (facturasOT || []).reduce((s, f) => s + totalFactura(f), 0)
  const ab = (abonos || []).reduce((s, a) => s + (Number(a.monto) || 0), 0)
  return Math.max(0, fact - ab)
}

// Reparte `total` entre las filas elegidas según el saldo pendiente de cada
// una: primero cubre lo que falta; si sobra, el resto va a partes iguales.
export function repartirPorPendiente(total, pendientes) {
  const t = redondear(total)
  const ps = (pendientes || []).map(x => Math.max(0, redondear(x)))
  if (!ps.length) return []
  const sumaP = ps.reduce((a, b) => a + b, 0)
  if (sumaP === 0) return repartirIguales(t, ps.length)
  if (t <= sumaP) return repartirProporcional(t, ps)
  const extra = repartirIguales(t - sumaP, ps.length)
  return ps.map((p, i) => p + extra[i])
}

export function validarPago(total, filas) {
  const t = redondear(total)
  if (!(t > 0)) return 'Falta el monto del pago.'
  if (!filas || filas.length < 1) return 'Elige al menos una OT.'
  const ots = filas.map(f => String(f.ot || '').trim())
  if (ots.some(o => !o)) return 'Hay una fila sin OT.'
  if (new Set(ots).size !== ots.length) return 'Hay dos filas con la misma OT.'
  if (filas.some(f => !(redondear(f.monto) > 0))) return 'Todas las partes deben ser mayores que cero.'
  const suma = filas.reduce((a, f) => a + redondear(f.monto), 0)
  if (suma !== t) return 'La suma de las partes (' + suma.toLocaleString('es-CL') + ') no coincide con el pago (' + t.toLocaleString('es-CL') + ').'
  return ''
}

// Arma los abonos (uno por OT) de un pago general.
export function abonosDePago(filas, base, total, id = nuevoIdPago()) {
  const partes = filas.map(f => ({ ot: String(f.ot).trim(), monto: redondear(f.monto) }))
  const pagoGeneral = { id, total: redondear(total), partes }
  return partes.map((pt, i) => ({ ...base, id: id + '-' + i, monto: pt.monto, pagoGeneral }))
}

export function etiquetaPago(a) {
  const pg = a && a.pagoGeneral
  if (!pg) return ''
  const n = (pg.partes || []).length
  return 'parte de un pago de ' + redondear(pg.total).toLocaleString('es-CL') + ' · ' + n + ' OT'
}
export const detallePago = a => (((a && a.pagoGeneral) || {}).partes || []).map(p => 'OT ' + p.ot + ' · ' + redondear(p.monto).toLocaleString('es-CL')).join('\n')
