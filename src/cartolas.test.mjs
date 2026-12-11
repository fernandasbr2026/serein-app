// node src/cartolas.test.mjs — lectores de cartolas con filas modeladas en los archivos reales (2026-12-11)
import assert from 'node:assert/strict'
import { parseNumero, parseFecha, leerCartolaExcel, leerCartolaPDF, cuadre, quitarRepetidos } from './cartolas.js'
let n = 0; const t = (nombre, fn) => { fn(); n++; console.log('ok', nombre) }

t('parseNumero: formatos chilenos y americanos', () => {
  assert.equal(parseNumero('1.234.567'), 1234567); assert.equal(parseNumero('-6,000,000'), -6000000)
  assert.equal(parseNumero('$ 5,000,000'), 5000000); assert.equal(parseNumero('-2562'), -2562); assert.equal(parseNumero(''), 0); assert.equal(parseNumero('1.234,50'), 1235)
})
t('parseFecha: dd-mm-aaaa, dd/mm con año, aaaammdd', () => {
  assert.equal(parseFecha('01-10-2026'), '2026-10-01'); assert.equal(parseFecha('01/06', '2026'), '2026-06-01'); assert.equal(parseFecha('20261031'), '2026-10-31'); assert.equal(parseFecha('Fecha'), '')
})
t('Scotiabank .xls: cabecera en la fila 16, cargos negativos, saldos deducidos', () => {
  const filas = [['', 'Fecha consulta', '17-11-2026'], ['', 'Desde', '20261001'], ['', 'Hasta', '20261031'], [''], ['', 'Fecha', 'Descripción', 'N° Doc.', 'Cargos', 'Abonos', 'Saldo'], [''],
    ['', '01-10-2026', 'IMPUESTO LINEA 710138737761', '5956617378', '-2562', '', '-2562'], ['', '01-10-2026', 'TRANSFERENCIA DE LINEA CREDITO', '5957031912', '', '2562', '0'], ['', '15-10-2026', 'TEF 76860656-0 SERVICIOS REVES', '5987739933', '', '3722434', '3722434']]
  const r = leerCartolaExcel(filas, 'typeDescOCTUBRE.xls')
  assert.equal(r.banco, 'Scotiabank'); assert.equal(r.movimientos.length, 3); assert.deepEqual(r.movimientos.map(m => m.tipo), ['Cargo', 'Abono', 'Abono'])
  assert.equal(r.movimientos[0].monto, 2562); assert.equal(r.desde, '2026-10-01'); assert.equal(cuadre(r).ok, true)
})
t('Santander .xlsx: monto con signo + C/A, corta en «Resumen comisiones», saldos del encabezado', () => {
  const filas = [['Cartolas históricas de Cuentas Corrientes'], ['Número cartola: 69', null, 'Fecha desde: 30/09/2026', 'Fecha hasta: 30/10/2026'], ['Saldos'], ['SALDO INICIAL', 'DEPÓSITOS', 'OTROS ABONOS', 'CHEQUES', 'OTROS CARGOS', 'IMPUESTOS', 'SALDO FINAL'], ['1,000,000', '0', '500,000', '0', '-240,647', '0', '1,259,353'],
    ['Detalle movimientos'], ['MONTO', 'DESCRIPCIÓN MOVIMIENTO', null, 'FECHA', 'N° DOCUMENTO', 'SUCURSAL', null, 'CARGO/ABONO'],
    ['-200,000', '0768606560 Transf a Serein Itaú', null, '01/10/2026', '0', 'Agustinas', null, 'C'], ['500,000', 'Abono de cliente', null, '03/10/2026', '0', 'Agustinas', null, 'A'], ['-40,647', 'COM.MANTENCION PLAN', null, '28/10/2026', '0', 'Agustinas', null, 'C'],
    ['Resumen comisiones'], ['MONTO', 'DESCRIPCIÓN MOVIMIENTO', null, 'FECHA', 'N° DOCUMENTO', 'SUCURSAL', null, 'CARGO/ABONO'], ['-40.647', 'COM.MANTENCION PLAN', null, '28/10/2026', '0', 'Agustinas', null, 'C'], ['Saldos diarios'], ['SALDO', 'FECHA'], ['800,000', '01/10/2026']]
  const r = leerCartolaExcel(filas, 'CartolaHistCtaCte-000079792888-0069.xlsx')
  assert.equal(r.banco, 'Santander'); assert.equal(r.movimientos.length, 3, 'la comisión del resumen no se repite')
  assert.deepEqual(r.movimientos.map(m => m.tipo), ['Cargo', 'Abono', 'Cargo']); assert.equal(r.saldoInicial, 1000000); assert.equal(r.saldoFinal, 1259353); assert.equal(cuadre(r).ok, true)
  assert.equal(r.desde, '2026-09-30'); assert.equal(r.hasta, '2026-10-30')
})
t('Itaú .xls: cabecera en dos filas, fechas dd/mm sin año, montos con $', () => {
  const filas = [['           Itaú Empresas'], ['Cuenta Corriente  0225305456'], ['Cartola Histórica', 'Período', '01/06/2026 - 30/06/2026'], ['Monto disponible', 'Fecha vencimiento', 'Saldo anterior cuenta corriente'], ['$ 1,548,352', '', '-$ 1,525,410'], ['Movimientos'],
    ['Fecha', 'Número de', 'Sucursal', 'Descripción', 'Depósitos', 'Giros', 'Saldo diario'], [null, 'operación', null, null, 'o abonos', 'o cargos'],
    ['01/06', '568138968', '1980', 'Transferencia De Servicios Rev', '$ 5,000,000', '$ 0', '$ 3,474,590'], ['02/06', '568139429', '1980', 'Pago proveedor', '$ 0', '$ 1,000,000', '$ 2,474,590']]
  const r = leerCartolaExcel(filas, '0225305456_30JUN2026.xls')
  assert.equal(r.banco, 'Itaú'); assert.equal(r.movimientos.length, 2); assert.equal(r.movimientos[0].fecha, '2026-06-01'); assert.equal(r.movimientos[0].tipo, 'Abono'); assert.equal(r.movimientos[1].tipo, 'Cargo')
  assert.equal(r.movimientos[1].monto, 1000000); assert.equal(r.saldoInicial, -1525410); assert.equal(cuadre(r).ok, true)
})
t('Banco de Chile PDF: columnas por borde derecho, saldo inicial, sucursal separada', () => {
  const it = (x, y, str, w = 30) => ({ x, y, w, str })
  const pag = [it(21, 539, 'FECHA', 28), it(88, 539, 'DETALLE DE TRANSACCION', 112), it(354, 538, 'MONTO CHEQUES', 72), it(433, 538, 'MONTO DEPOSITOS', 79), it(539, 538, 'SALDO', 28), it(10, 600, 'DESDE : 30/04/2026 HASTA : 29/05/2026', 200),
    it(23, 512, '30/04', 18), it(58, 512, 'SALDO INICIAL', 50), it(520, 512, '24.056.905', 47),
    it(23, 502, '04/05', 18), it(58, 502, 'TRASPASO A:Serein Scotiabank', 103), it(232, 502, 'INTERNET', 35), it(396, 501, '5.000.000', 31),
    it(23, 412, '04/05', 18), it(58, 412, 'TRASPASO DE:INMOBILIARIA E INVERSI', 135), it(232, 412, 'INTERNET', 35), it(482, 412, '250.000', 25), it(525, 412, '19.306.905', 42),
    it(23, 300, '29/05', 18), it(58, 300, 'SALDO FINAL', 50), it(525, 300, '19.306.905', 42)]
  const r = leerCartolaPDF([pag], 'CartolaEmitida (13).pdf')
  assert.equal(r.banco, 'Banco de Chile'); assert.equal(r.movimientos.length, 2)
  assert.deepEqual(r.movimientos.map(m => [m.tipo, m.monto, m.sucursal]), [['Cargo', 5000000, 'INTERNET'], ['Abono', 250000, 'INTERNET']])
  assert.equal(r.movimientos[0].glosa, 'TRASPASO A:Serein Scotiabank'); assert.equal(r.desde, '2026-04-30'); assert.equal(cuadre(r).ok, true)
})
t('quitarRepetidos: omite los que ya están guardados (misma fecha, banco, tipo, monto y glosa)', () => {
  const ex = [{ banco: 'Santander', fecha: '2026-10-01', tipo_movimiento: 'Cargo', monto: 6000000, glosa: 'Transf a Serein Itaú' }]
  const nu = [{ banco: 'Santander', fecha: '2026-10-01', tipo_movimiento: 'Cargo', monto: 6000000, glosa: 'Transf a Serein Itaú' }, { banco: 'Santander', fecha: '2026-10-01', tipo_movimiento: 'Cargo', monto: 6000000, glosa: 'Transf a Serein Itaú' }, { banco: 'Santander', fecha: '2026-10-02', tipo_movimiento: 'Cargo', monto: 100, glosa: 'otro' }]
  const r = quitarRepetidos(nu, ex); assert.equal(r.repetidos.length, 1); assert.equal(r.nuevos.length, 2, 'el segundo igual del mismo día es un movimiento distinto')
})
console.log(n + ' pruebas de cartolas OK')
