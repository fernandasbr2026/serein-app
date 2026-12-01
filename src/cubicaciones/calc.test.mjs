// node src/cubicaciones/calc.test.mjs — con los números de la hoja de INGOMAR (30-11-2026)
import assert from 'node:assert'
import * as c from './calc.js'
let n = 0; const t = (name, f) => { f(); n++; console.log('OK   ' + name) }
const near = (a, b, tol = 0.006) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b)
const L = (cas, veces = '1') => ({ casillas: cas, veces })

t('casilla: coma decimal, pi y vacío', () => { near(c.valorCasilla('2,45'), 2.45, 1e-9); near(c.valorCasilla('pi'), Math.PI, 1e-9); near(c.valorCasilla('PI'), Math.PI, 1e-9); assert.strictEqual(c.valorCasilla(''), null); assert.ok(Number.isNaN(c.valorCasilla('abc'))) })
t('casilla: 2pi y pi/2 se entienden', () => { near(c.valorCasilla('2pi'), 2 * Math.PI, 1e-9); near(c.valorCasilla('pi/2'), Math.PI / 2, 1e-9) })
t('casilla: no ejecuta nada raro', () => { assert.ok(Number.isNaN(c.valorCasilla('alert(1)'))); assert.ok(Number.isNaN(c.valorCasilla('window'))) })
t('línea 4,0 × 2,25 = 9,00', () => near(c.totalLinea(L(['4,0', '2,25', '', ''])), 9))
t('línea 4,0 × 0,70 × pi = 8,80', () => near(c.totalLinea(L(['4,0', '0,70', 'pi', ''])), 8.796))
t('línea 0,12 × 0,25 × 4 veces = 0,12', () => near(c.totalLinea(L(['0,12', '0,25', '', ''], '4')), 0.12))
t('línea vacía = 0; línea con texto inválido = ¿?', () => { assert.strictEqual(c.totalLinea(L(['', '', '', ''])), 0); assert.ok(Number.isNaN(c.totalLinea(L(['2', 'x', '', ''])))) })
const spool = { nombre: 'Spool 153', cantidad: '2', ext: [L(['4,0', '2,25']), L(['2,45', '0,12']), L(['2,80', '0,25']), L(['2,80', '0,33']), L(['0,12', '0,25'], '4')], int: [L(['4,0', '0,70', 'pi'])] }
t('spool: ext 11,03 e int 8,80 por pieza; ×2 = 22,06 y 17,59', () => { const r = c.totalesMarca(spool); near(r.extPieza, 11.03, 0.01); near(r.intPieza, 8.80, 0.01); near(r.extTotal, 22.06, 0.02); near(r.intTotal, 17.59, 0.02); assert.strictEqual(r.piezas, 2) })
const m23 = { nombre: '23', cantidad: '35', ext: [L(['0,77', '0,37'], '2'), L(['2,28', '0,025'])], int: [] }
t('marca 23: 0,63 por pieza × 35 = 22,0', () => { const r = c.totalesMarca(m23); near(r.extPieza, 0.6268, 0.001); near(r.extTotal, 21.94, 0.05) })
t('cubicación suma las marcas', () => { const s = c.totalesCubicacion([spool, m23]); assert.strictEqual(s.piezas, 37); near(s.total, 22.06 + 17.59 + 21.94, 0.1) })
t('marca vacía: 2 bloques × 4 líneas × 4 casillas', () => { const m = c.marcaVacia('x'); assert.strictEqual(m.ext.length, 4); assert.strictEqual(m.int.length, 4); assert.strictEqual(m.ext[0].casillas.length, 4) })
console.log(`RESULTADO: ${n} pruebas OK, 0 fallas`)
