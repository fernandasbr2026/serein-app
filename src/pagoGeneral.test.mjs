import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pendienteDe, repartirPorPendiente, validarPago, abonosDePago, etiquetaPago } from './pagoGeneral.js'

test('pendienteDe: facturas con IVA menos abonos', () => {
  assert.equal(pendienteDe([{ neto: 1000000 }, { monto: 595000 }], [{ monto: 500000 }]), 1190000 + 595000 - 500000)
  assert.equal(pendienteDe([{ neto: 100 }], [{ monto: 999 }]), 0)
})

test('repartirPorPendiente: proporcional si no alcanza, cubre y reparte el sobrante si sobra', () => {
  assert.deepEqual(repartirPorPendiente(1000, [600, 400]), [600, 400])
  assert.deepEqual(repartirPorPendiente(500, [600, 400]), [300, 200])
  assert.deepEqual(repartirPorPendiente(1200, [600, 400]), [700, 500])
  assert.deepEqual(repartirPorPendiente(900, [0, 0, 0]), [300, 300, 300])
  const r = repartirPorPendiente(1000, [333, 333, 334]); assert.equal(r.reduce((a, b) => a + b, 0), 1000)
})

test('validarPago', () => {
  assert.match(validarPago(0, []), /monto/)
  assert.match(validarPago(100, []), /al menos una/)
  assert.match(validarPago(100, [{ ot: '1', monto: 50 }, { ot: '1', monto: 50 }]), /misma OT/)
  assert.match(validarPago(100, [{ ot: '1', monto: 60 }, { ot: '2', monto: 50 }]), /no coincide/)
  assert.equal(validarPago(100, [{ ot: '1', monto: 60 }, { ot: '2', monto: 40 }]), '')
  assert.equal(validarPago(100, [{ ot: '1', monto: 100 }]), '')
})

test('abonosDePago: un abono por OT con el mismo pagoGeneral', () => {
  const ab = abonosDePago([{ ot: '914', monto: 600 }, { ot: '1030', monto: 400 }], { fecha: '2026-12-12', banco: 'Chile', metodo: 'Transferencia' }, 1000, 'pgX')
  assert.equal(ab.length, 2)
  assert.deepEqual(ab.map(a => a.id), ['pgX-0', 'pgX-1'])
  assert.deepEqual(ab.map(a => a.monto), [600, 400])
  assert.equal(ab[0].pagoGeneral, ab[1].pagoGeneral)
  assert.equal(ab[0].pagoGeneral.total, 1000)
  assert.equal(ab[0].fecha, '2026-12-12')
  assert.equal(etiquetaPago(ab[0]), 'parte de un pago de 1.000 · 2 OT')
  assert.equal(etiquetaPago({}), '')
})
