// Pruebas del importador de avance por archivo (R12). Correr: node src/avance/importar.test.mjs
import assert from 'node:assert'
import { leerCSV, validarImportacion, plantillaCSV, rechazadasCSV, aCSV } from './importar.js'

const procesos = [
  { id: 'p-sum', codigo: 'SUM', nombre: 'Suministro', unidad: 'kg', cantidad_total: 100000, avance: 0.5, predecesor: null },
  { id: 'p-cor', codigo: 'COR', nombre: 'Corte', unidad: 'kg', cantidad_total: 100000, avance: 0.3, predecesor: 'SUM' },
  { id: 'p-arm', codigo: 'ARM', nombre: 'Armado', unidad: 'kg', cantidad_total: 100000, avance: 0.1, predecesor: 'COR' },
  { id: 'p-sol', codigo: 'SOL', nombre: 'Soldadura', unidad: 'kg', cantidad_total: 100000, avance: 0.05, predecesor: 'ARM' },
]
const hoy = '2026-12-10'
const ejemplo = `ot;n_parte;fecha;proceso;cantidad;unidad;zona;eje;marca;responsable;formato;observacion;foto
OT914;0031;2026-12-09;ARM;1850,5;kg;Zona B;G3-G4;V-112;J. Pérez;F02;;parte_0031.jpg
OT914;0032;2026-12-09;SOL;920;kg;Zona B;G3;;J. Pérez;F03;;parte_0032.jpg
`
let n = 0; const t = (name, f) => { f(); n++; console.log('OK   ' + name) }

t('lee el CSV del ejemplo del documento (;, coma decimal, BOM)', () => {
  const r = leerCSV('﻿' + ejemplo)
  assert.strictEqual(r.columnas.length, 13)
  assert.strictEqual(r.filas.length, 2)
  assert.strictEqual(r.filas[0].cantidad, '1850,5')
  assert.strictEqual(r.filas[0].n, 2)
})
t('el ejemplo da dos filas válidas (aceptación R12)', () => {
  const v = validarImportacion(leerCSV(ejemplo), { codigoOT: 'OT914', procesos, partes: [], hoy })
  assert.strictEqual(v.error, '')
  assert.strictEqual(v.ok, 2); assert.strictEqual(v.rechazadas, 0)
  assert.strictEqual(v.filas[0].parte.cantidad, 1850.5)
  assert.strictEqual(v.filas[0].parte.formato, 'F02')
  assert.strictEqual(v.filas[1].parte.proceso_id, 'p-sol')
})
t('repetir la importación marca ambas como «ya existe» (aceptación R12)', () => {
  const partes = [{ proceso_id: 'p-arm', n_parte: '0031' }, { proceso_id: 'p-sol', n_parte: '32' }]
  const v = validarImportacion(leerCSV(ejemplo), { codigoOT: 'OT914', procesos, partes, hoy })
  assert.strictEqual(v.existentes, 2); assert.strictEqual(v.ok, 0)
})
t('rechaza con motivo: OT distinta, proceso desconocido, fecha futura, cantidad 0, unidad distinta', () => {
  const csv = `ot;n_parte;fecha;proceso;cantidad;unidad;responsable
OT915;1;2026-12-01;ARM;100;kg;A
OT914;2;2026-12-01;XXX;100;kg;A
OT914;3;2026-12-31;ARM;100;kg;A
OT914;4;2026-12-01;ARM;0;kg;A
OT914;5;2026-12-01;ARM;100;m²;A
OT914;6;2026-12-01;ARM;100;kg;A`
  const v = validarImportacion(leerCSV(csv), { codigoOT: 'OT914', procesos, hoy })
  assert.strictEqual(v.rechazadas, 5); assert.strictEqual(v.ok, 1)
  assert.match(v.filas[0].motivo, /no es la OT abierta/)
  assert.match(v.filas[1].motivo, /Proceso desconocido/)
  assert.match(v.filas[2].motivo, /Fecha futura/)
  assert.match(v.filas[3].motivo, /Cantidad inválida/)
  assert.match(v.filas[4].motivo, /unidad/)
})
t('no supera al predecesor ni el total, acumulando dentro del archivo (R7)', () => {
  // ARM va en 10 %, COR en 30 %: 15.000 kg suben ARM a 25 % (ok); otros 10.000 lo dejarían en 35 % > COR.
  const csv = `ot;n_parte;fecha;proceso;cantidad;unidad;responsable
OT914;1;2026-12-01;ARM;15000;kg;A
OT914;2;2026-12-01;ARM;10000;kg;A
OT914;3;2026-12-01;SUM;60000;kg;A`
  const v = validarImportacion(leerCSV(csv), { codigoOT: 'OT914', procesos, hoy })
  assert.strictEqual(v.filas[0].estado, 'ok')
  assert.match(v.filas[1].motivo, /proceso anterior/)
  assert.match(v.filas[2].motivo, /Supera el total/)
})
t('duplicado dentro del mismo archivo se rechaza', () => {
  const csv = `ot;n_parte;fecha;proceso;cantidad;unidad;responsable
OT914;7;2026-12-01;ARM;100;kg;A
OT914;7;2026-12-01;ARM;100;kg;A`
  const v = validarImportacion(leerCSV(csv), { codigoOT: 'OT914', procesos, hoy })
  assert.strictEqual(v.ok, 1); assert.match(v.filas[1].motivo, /Repetida dentro del archivo/)
})
t('faltan columnas obligatorias → error claro', () => {
  const v = validarImportacion(leerCSV('ot;fecha\nOT914;2026-12-01'), { codigoOT: 'OT914', procesos, hoy })
  assert.match(v.error, /n_parte/)
})
t('plantilla y CSV de rechazadas se vuelven a leer', () => {
  const pl = leerCSV(plantillaCSV('OT914', procesos, hoy))
  assert.strictEqual(pl.filas.length, 4); assert.strictEqual(pl.filas[0].proceso, 'SUM')
  const v = validarImportacion(leerCSV('ot;n_parte;fecha;proceso;cantidad;unidad;responsable\nOT915;1;2026-12-01;ARM;100;kg;"Pérez; J."'), { codigoOT: 'OT914', procesos, hoy })
  const re = leerCSV(rechazadasCSV(v.filas))
  assert.strictEqual(re.filas[0].responsable, 'Pérez; J.'); assert.match(re.filas[0].motivo, /OT abierta/)
  assert.ok(aCSV([{ ot: 'x' }]).startsWith('﻿'))
})
console.log(`\n${n} pruebas OK`)
