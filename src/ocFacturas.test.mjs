// node src/ocFacturas.test.mjs — enlace automático OC ↔ factura
import assert from 'node:assert/strict'
import { sugerirEnlaces, aplicarEnlaces, estadoFactura, otsDeOC } from './ocFacturas.js'
let n = 0; const t = (nombre, fn) => { fn(); n++; console.log('ok', nombre) }
const oc = (id, numero, rut, neto, extra = {}) => ({ id, numero, rut, neto, fecha: '2026-11-01', estadoPago: 'Pendiente', proveedor: 'PROV', ...extra })
const fila = (id, folio, rut, neto, fecha = '2026-11-05', extra = {}) => ({ id, document_number: folio, provider_rut: rut, neto, emission_date: fecha, document_type: '33', provider_name: 'PROV', ...extra })

t('segura: mismo RUT y monto exacto, única OC', () => {
  const ocs = [oc('a', '601', '76.555.111-2', 880000), oc('b', '602', '99.520.000-7', 120000)]
  const { seguras, posibles } = sugerirEnlaces(ocs, [fila(1, '1120', '76555111-2', 880000)])
  assert.equal(seguras.length, 1); assert.equal(seguras[0].oc.id, 'a'); assert.equal(posibles.length, 0)
  const r = aplicarEnlaces(ocs, [], seguras); assert.equal(r.cambios, 1); assert.equal(r.ocs[0].facturas[0].libroId, 1); assert.equal(r.ocs[0].facturas[0].auto, true)
  assert.equal(estadoFactura(r.ocs[0]).estado, 'completa')
})
t('posible: mismo proveedor, monto distinto → no se liga sola', () => {
  const { seguras, posibles } = sugerirEnlaces([oc('a', '601', '76.555.111-2', 880000)], [fila(1, '1120', '76.555.111-2', 500000)])
  assert.equal(seguras.length, 0); assert.equal(posibles.length, 1); assert.equal(posibles[0].oc.id, 'a')
})
t('dos OC con el mismo monto → posible, no segura', () => {
  const ocs = [oc('a', '601', '76.555.111-2', 880000), oc('b', '602', '76.555.111-2', 880000, { fecha: '2026-11-02' })]
  const { seguras, posibles } = sugerirEnlaces(ocs, [fila(1, '1120', '76.555.111-2', 880000)])
  assert.equal(seguras.length, 0); assert.equal(posibles.length, 1); assert.equal(posibles[0].motivo, 'varias OC con ese monto')
})
t('dos facturas que completan una OC: la primera segura por el total que falta no; parcial queda posible', () => {
  const ocs = [oc('a', '601', '76.555.111-2', 1760000)]
  const { seguras, posibles } = sugerirEnlaces(ocs, [fila(1, '1120', '76.555.111-2', 880000), fila(2, '1127', '76.555.111-2', 880000, '2026-11-06')])
  assert.equal(seguras.length, 0); assert.equal(posibles.length, 2)
})
t('no liga: OC anulada, nota de crédito, OC ya completa, factura de otro RUT, factura muy anterior a la OC', () => {
  const ocs = [oc('a', '601', '76.555.111-2', 880000, { estadoPago: 'Anulada' }), oc('b', '602', '76.555.111-2', 880000, { facturas: [{ libroId: 9, folio: '1', neto: 880000 }] }), oc('c', '603', '76.555.111-2', 880000, { fecha: '2026-12-01' })]
  const { seguras, posibles } = sugerirEnlaces(ocs, [fila(1, '1120', '76.555.111-2', 880000), fila(2, '77', '76.555.111-2', 880000, '2026-11-05', { document_type: '61' }), fila(3, '5', '11.111.111-1', 880000)])
  assert.equal(seguras.length, 0); assert.equal(posibles.length, 0)
})
t('folio escrito a mano se completa con el id del libro cuando llega', () => {
  const ocs = [oc('a', '601', '76.555.111-2', 880000, { facturas: [{ libroId: null, folio: '1120', neto: 0, rut: '' }] })]
  const libro = [fila(1, '1120', '76.555.111-2', 880000)]
  assert.equal(sugerirEnlaces(ocs, libro).seguras.length, 0, 'ya está ligada por folio')
  const r = aplicarEnlaces(ocs, libro, []); assert.equal(r.cambios, 1); assert.equal(r.ocs[0].facturas[0].libroId, 1); assert.equal(r.ocs[0].facturas[0].neto, 880000)
})
t('estadoFactura: sin / parcial / completa / excede; otsDeOC', () => {
  assert.equal(estadoFactura(oc('a', '1', 'x', 1000000)).estado, 'sin')
  assert.equal(estadoFactura(oc('a', '1', 'x', 1000000, { facturas: [{ neto: 400000 }] })).estado, 'parcial')
  assert.equal(estadoFactura(oc('a', '1', 'x', 1000000, { facturas: [{ neto: 1005000 }] })).estado, 'completa')
  assert.equal(estadoFactura(oc('a', '1', 'x', 1000000, { facturas: [{ neto: 1300000 }] })).estado, 'excede')
  assert.deepEqual(otsDeOC({ asignaciones: [{ ot: '641', pct: 50 }, { ot: '663', pct: 50 }] }), { texto: '641 · 663', ots: ['641', '663'] })
  assert.equal(otsDeOC({ categoria: 'EPP' }).texto, 'Mensual'); assert.equal(otsDeOC({}).texto, '')
})
console.log(n + ' pruebas de ocFacturas OK')
