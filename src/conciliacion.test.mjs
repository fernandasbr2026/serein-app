// Pruebas del motor de conciliación bancaria. Correr: node src/conciliacion.test.mjs
import assert from 'node:assert'
import { rutEnGlosa, afinidadNombre, combinacionQueSuma, sugerir, parTraspaso, repartirPago, detectarBanco, parseCartolaGenerica, estadoMovimiento } from './conciliacion.js'

let n = 0; const t = (name, f) => { f(); n++; console.log('OK   ' + name) }
const D = (id, nombre, rut, total, extra = {}) => ({ id, tipo: 'compra', folio: 'F-' + id, rut, nombre, fecha: '2026-11-03', total, abonado: 0, estado: 'Pendiente', ...extra })
const docs = [
  D(1, 'GRANALLAS CHILE SPA', '76.555.111-2', 1047200), D(2, 'GRANALLAS CHILE SPA', '76.555.111-2', 1047200, { fecha: '2026-11-04' }),
  D(3, 'GRANALLAS CHILE SPA', '76.555.111-2', 523600, { fecha: '2026-10-20', abonado: 523600 }),
  D(4, 'SHERWIN WILLIAMS CHILE SA', '92.123.000-4', 2915500), D(5, 'COPEC S.A.', '99.520.000-7', 142800),
  { id: 'v1', tipo: 'venta', folio: '4387', rut: '77.111.222-3', nombre: 'KRONOS MINING SA', fecha: '2026-10-07', total: 8330000, abonado: 0, estado: 'Pendiente' },
  { id: 'v2', tipo: 'venta', folio: '4380', rut: '76.123.456-7', nombre: 'CONSTRUCTORA LOS ANDES SPA', fecha: '2026-10-20', total: 5950000, abonado: 0, estado: 'Factoring', factoring: true },
  { id: 'v3', tipo: 'venta', folio: '4382', rut: '76.123.456-7', nombre: 'CONSTRUCTORA LOS ANDES SPA', fecha: '2026-10-25', total: 5950000, abonado: 0, estado: 'Factoring', factoring: true },
]
const M = (id, glosa, tipo, monto, extra = {}) => ({ id, banco: 'Santander', cuenta: '1', fecha: '2026-11-05', glosa, descripcion: glosa, tipo_movimiento: tipo, monto, ...extra })

t('RUT dentro de la glosa', () => { assert.strictEqual(rutEnGlosa('PAGO PROVEEDOR 76.555.111-2 GRANALLAS'), '765551112'); assert.strictEqual(rutEnGlosa('TRANSF A 76555111-2'), '765551112'); assert.strictEqual(rutEnGlosa('PAGO TAG'), '') })
t('afinidad por nombre ignora SPA / CHILE / PAGO', () => { assert.ok(afinidadNombre('PAGO PROVEEDOR GRANALLAS CHILE SPA', 'GRANALLAS CHILE SPA') >= 0.99); assert.ok(afinidadNombre('TRANSFERENCIA A SHERWIN WILLIAMS', 'SHERWIN WILLIAMS CHILE SA') >= 0.99); assert.strictEqual(afinidadNombre('PAGO TAG AUTOPISTA', 'GRANALLAS CHILE SPA'), 0) })
t('combinación que suma: 2 facturas = el cargo', () => { assert.deepStrictEqual(combinacionQueSuma(docs.slice(0, 3), 2094400).map(d => d.id), [1, 2]); assert.deepStrictEqual(combinacionQueSuma(docs.slice(0, 3), 999).map(d => d.id), []) })
t('sugerir cargo por nombre: 2 facturas exactas, la pagada no entra', () => { const s = sugerir(M(1, 'PAGO PROVEEDOR GRANALLAS CHILE SPA', 'Cargo', 2094400), docs); assert.deepStrictEqual(s.docs.map(d => d.id).sort(), [1, 2]); assert.ok(s.exacta); assert.match(s.motivo, /nombre/) })
t('sugerir cargo por RUT con monto distinto: propone la más cercana, no exacta', () => { const s = sugerir(M(2, 'TRANSF 76.555.111-2', 'Cargo', 900000), docs); assert.strictEqual(s.docs.length, 1); assert.ok(!s.exacta); assert.match(s.motivo, /RUT/) })
t('sugerir abono de venta por nombre del cliente', () => { const s = sugerir(M(3, 'ABONO TRANSFERENCIA KRONOS MINING SA', 'Abono', 8330000), docs); assert.deepStrictEqual(s.docs.map(d => d.id), ['v1']); assert.ok(s.exacta) })
t('abono de factoring: toma las factorizadas aunque abone menos', () => { const s = sugerir(M(4, 'ABONO FACTORING SECURITY OP 7781', 'Abono', 11602000), docs); assert.deepStrictEqual(s.docs.map(d => d.id).sort(), ['v2', 'v3']); assert.ok(!s.exacta); assert.match(s.motivo, /factoring/) })
t('sin calce: ninguna factura', () => { const s = sugerir(M(5, 'TRANSF A FERRETERIA EL SOL LTDA', 'Cargo', 388000), docs); assert.deepStrictEqual(s.docs, []) })
t('traspaso: encuentra el par contrario en otro banco', () => {
  const a = M(10, 'TRASPASO A: CTA 00-123 SANTANDER', 'Cargo', 5000000, { banco: 'Banco de Chile', fecha: '2026-11-10' })
  const b = M(11, 'TRASPASO DE: CTA 00-987 BANCO CHILE', 'Abono', 5000000, { banco: 'Santander', fecha: '2026-11-10' })
  assert.strictEqual(parTraspaso(a, [a, b, M(12, 'TRASPASO A: X', 'Cargo', 5000000, { fecha: '2026-11-10' })]).id, 11)
  assert.strictEqual(parTraspaso(M(13, 'PAGO COPEC', 'Cargo', 100), [a, b]), null)
})
t('repartir: completa vs. en orden hasta agotar', () => {
  assert.deepStrictEqual(repartirPago(1894400, [docs[0], docs[1]], 'completa'), [{ id: 1, monto: 1047200 }, { id: 2, monto: 1047200 }])
  assert.deepStrictEqual(repartirPago(1894400, [docs[0], docs[1]], 'repartir'), [{ id: 1, monto: 1047200 }, { id: 2, monto: 847200 }])
})
t('detecta el banco por el texto', () => { assert.strictEqual(detectarBanco('Cartola Banco Santander Chile'), 'Santander'); assert.strictEqual(detectarBanco('cartola_bci_nov.xlsx'), 'BCI'); assert.strictEqual(detectarBanco('BancoEstado cuenta corriente'), 'BancoEstado'); assert.strictEqual(detectarBanco('Estado de cuenta Banco de Chile'), 'Banco de Chile'); assert.strictEqual(detectarBanco('x'), '') })
t('lector genérico: fecha + glosa + cargo/abono/saldo', () => {
  const r = parseCartolaGenerica('05/11/2026 PAGO PROVEEDOR GRANALLAS CHILE 2.094.400 0 10.000.000\n06/11/2026 ABONO KRONOS MINING 0 8.330.000 18.330.000\n07/11 PAGO TAG -48.900\nSALDO FINAL 1.000', 2026)
  assert.strictEqual(r.movimientos.length, 3)
  assert.deepStrictEqual(r.movimientos.map(m => [m.fecha, m.tipo, m.monto]), [['2026-11-05', 'Cargo', 2094400], ['2026-11-06', 'Abono', 8330000], ['2026-11-07', 'Cargo', 48900]])
  assert.strictEqual(r.movimientos[0].glosa, 'PAGO PROVEEDOR GRANALLAS CHILE')
})
t('estado del movimiento', () => { assert.strictEqual(estadoMovimiento({ conciliacion: { tipo: 'facturas' } }, null), 'conciliado'); assert.strictEqual(estadoMovimiento({}, { docs: [1], exacta: true }), 'sugerido'); assert.strictEqual(estadoMovimiento({}, { docs: [], exacta: false }), 'sin_calce') })
console.log(`\n${n} pruebas OK`)
