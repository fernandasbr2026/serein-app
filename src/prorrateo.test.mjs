// Pruebas del prorrateo de compras. Correr: node src/prorrateo.test.mjs
import assert from 'node:assert'
import { repartirIguales, repartirProporcional, aplicarCambio, validarReparto, partesACompras, etiquetaProrrateo, resumenReparto, parteDeOT, conMontos, sumaMontos } from './prorrateo.js'

let n = 0; const t = (name, f) => { f(); n++; console.log('OK   ' + name) }

t('partes iguales cuadran al peso (la última absorbe el resto)', () => {
  assert.deepStrictEqual(repartirIguales(2450000, 3), [816666, 816666, 816668])
  assert.strictEqual(repartirIguales(100, 3).reduce((a, b) => a + b, 0), 100)
})
t('proporcional a m²; sin m² en alguna OT cae a partes iguales', () => {
  assert.deepStrictEqual(repartirProporcional(2450000, [500, 300, 200]), [1225000, 735000, 490000])
  assert.deepStrictEqual(repartirProporcional(300, [100, 0, 50]), [100, 100, 100])
})
t('escribir % calcula el monto y la última fila se ajusta sola (maqueta 1)', () => {
  let fs = conMontos([{ ot: '1031', cc: 'A1' }, { ot: '1034', cc: 'A1' }, { ot: '959', cc: 'A3' }], repartirIguales(2450000, 3), 2450000)
  fs = aplicarCambio(fs, 0, 'pct', 50, 2450000)
  fs = aplicarCambio(fs, 1, 'pct', 30, 2450000)
  assert.deepStrictEqual(fs.map(f => f.monto), [1225000, 735000, 490000])
  assert.deepStrictEqual(fs.map(f => f.pct), [50, 30, 20])
})
t('escribir un monto calcula el % y cuadra', () => {
  let fs = conMontos([{ ot: 'a', cc: 'A1' }, { ot: 'b', cc: 'A1' }], [0, 0], 1000)
  fs = aplicarCambio(fs, 0, 'monto', 250, 1000)
  assert.strictEqual(fs[0].pct, 25); assert.strictEqual(fs[1].monto, 750); assert.strictEqual(sumaMontos(fs), 1000)
})
t('editar la última fila no la re-ajusta (deja ver que no cuadra)', () => {
  let fs = conMontos([{ ot: 'a', cc: 'A1' }, { ot: 'b', cc: 'A1' }], [500, 500], 1000)
  fs = aplicarCambio(fs, 1, 'monto', 100, 1000)
  assert.strictEqual(sumaMontos(fs), 600)
  assert.match(validarReparto(fs, 1000), /no coincide/)
})
t('validación: 2 OT mínimo, OT y CC obligatorios, sin OT+CC repetidos, partes > 0', () => {
  assert.match(validarReparto([{ ot: 'a', cc: 'A1', monto: 100 }], 100), /al menos dos/)
  assert.match(validarReparto([{ ot: 'a', cc: 'A1', monto: 50 }, { ot: '', cc: 'A1', monto: 50 }], 100), /sin OT/)
  assert.match(validarReparto([{ ot: 'a', cc: 'A1', monto: 50 }, { ot: 'a', cc: 'A1', monto: 50 }], 100), /misma OT/)
  assert.match(validarReparto([{ ot: 'a', cc: 'A1', monto: 100 }, { ot: 'b', cc: 'A1', monto: 0 }], 100), /mayores que cero/)
  assert.strictEqual(validarReparto([{ ot: 'a', cc: 'A1', monto: 60 }, { ot: 'b', cc: 'A2', monto: 40 }], 100), '')
})
t('una compra por parte, cada una con su monto, abonado proporcional y la misma etiqueta', () => {
  const cs = partesACompras([{ ot: '1031', cc: 'A1', monto: 1225000 }, { ot: '1034', cc: 'A1', monto: 735000 }, { ot: '959', cc: 'A3', monto: 490000 }], { proveedor: 'SHERWIN', folio: 'F-88213', abonado: 2450000 * 1.19 }, 2450000, 'pr1')
  assert.strictEqual(cs.length, 3)
  assert.deepStrictEqual(cs.map(c => c.monto), [1225000, 735000, 490000])
  assert.strictEqual(cs.reduce((a, c) => a + c.abonado, 0), 2915500)
  assert.strictEqual(cs[0].prorrateo.id, 'pr1'); assert.strictEqual(cs[2].prorrateo.partes.length, 3)
  assert.strictEqual(etiquetaProrrateo(cs[0]), 'prorrateada 50 % de 2.450.000 · 3 OT')
  assert.strictEqual(resumenReparto(cs[0].prorrateo.partes), '1031 50 % · 1034 30 % · 959 20 %')
  assert.strictEqual(parteDeOT(cs[0].prorrateo.partes, '1034'), 735000)
  assert.strictEqual(etiquetaProrrateo({ monto: 5 }), '')
})
console.log(`\n${n} pruebas OK`)
