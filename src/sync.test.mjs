import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fusionarOts3, protocolosSospechosos, fusionar3 } from './sync.js'

const prot = n => Array.from({ length: n }, (_, i) => ({ codigo: 'PGP ' + (300 + i) + '-2026', tipo: 'PGP' }))
const j = JSON.stringify
// null = «igual a lo local»: se usa lo local
const fus = (b, l, n) => JSON.parse(fusionarOts3(j(b), j(l), j(n)) ?? j(l))

test('una copia atrasada sin la llave protocolos no borra los de la nube (OT-995, 2026-12-15)', () => {
  const nube = [{ id: 'a', numero: 'OT-995', oc: '1', protocolos: prot(21) }]
  const base = nube
  const local = [{ id: 'a', numero: 'OT-995', oc: '2' }] // esta sesión cambió la OC pero su OT no traía protocolos
  const r = fus(base, local, nube)
  assert.equal(r[0].oc, '2')
  assert.equal(r[0].protocolos.length, 21)
})

test('protocolos vaciados o 3 o más menos de golpe se conservan; borrar de a uno sigue valiendo', () => {
  const base = [{ id: 'a', numero: 'OT-995', protocolos: prot(21) }]
  const nube = base
  const vaciada = [{ id: 'a', numero: 'OT-995', protocolos: [] }]
  assert.equal(fus(base, vaciada, nube)[0].protocolos.length, 21)
  const menos3 = [{ id: 'a', numero: 'OT-995', protocolos: prot(18) }]
  assert.equal(fus(base, menos3, nube)[0].protocolos.length, 21)
  const menos1 = [{ id: 'a', numero: 'OT-995', protocolos: prot(20) }]
  assert.equal(fus(base, menos1, nube)[0].protocolos.length, 20)
  const unoSolo = [{ id: 'a', numero: 'OT-995', protocolos: prot(1) }]
  assert.equal(fus(unoSolo, [{ id: 'a', numero: 'OT-995', protocolos: [] }], unoSolo)[0].protocolos.length, 0, 'borrar el único protocolo sí se permite')
})

test('los demás campos siguen fusionándose campo por campo', () => {
  const base = [{ id: 'a', oc: '1', nv: '5', protocolos: prot(2) }]
  const nube = [{ id: 'a', oc: '1', nv: '9', protocolos: prot(3) }] // otra sesión cambió la NV y agregó un protocolo
  const local = [{ id: 'a', oc: '7', nv: '5', protocolos: prot(2) }] // esta sesión cambió la OC
  const r = fus(base, local, nube)
  assert.deepEqual([r[0].oc, r[0].nv, r[0].protocolos.length], ['7', '9', 3])
  assert.equal(protocolosSospechosos(undefined, prot(2)), true)
  assert.equal(protocolosSospechosos(prot(2), prot(1)), false)
})

const protId = ids => ids.map(i => ({ id: 'pr' + i, codigo: 'PGP ' + i + '-2026', tipo: 'PGP' }))

test('un registro agregado por otra persona dentro de la OT no se pierde cuando esta sesión agrega otro (2026-12-22)', () => {
  const base = [{ id: 'a', numero: 'OT-1015', protocolos: protId([1, 2]) }]
  const nube = [{ id: 'a', numero: 'OT-1015', protocolos: protId([1, 2, 3]) }]   // Jocelyn creó la 3 desde el celular
  const local = [{ id: 'a', numero: 'OT-1015', protocolos: protId([1, 2, 4]) }]  // la oficina creó la 4 con la lista atrasada
  const r = fus(base, local, nube)
  assert.deepEqual(r[0].protocolos.map(p => p.id).sort(), ['pr1', 'pr2', 'pr3', 'pr4'])
})

test('lo que esta sesión editó o quitó dentro de la lista sigue valiendo', () => {
  const base = [{ id: 'a', protocolos: protId([1, 2, 3]), fotos: [{ id: 'f1', n: 1 }] }]
  const nube = [{ id: 'a', protocolos: [...protId([1, 2, 3]), { id: 'pr9', codigo: 'PGP 9-2026', tipo: 'PGP' }], fotos: [{ id: 'f1', n: 1 }, { id: 'f2', n: 2 }] }]
  const local = [{ id: 'a', protocolos: [{ ...protId([1])[0], firmado: true }, protId([3])[0]], fotos: [{ id: 'f1', n: 1 }] }] // editó la 1, borró la 2
  const r = fus(base, local, nube)
  assert.deepEqual(r[0].protocolos.map(p => p.id).sort(), ['pr1', 'pr3', 'pr9'])
  assert.equal(r[0].protocolos.find(p => p.id === 'pr1').firmado, true)
  assert.deepEqual(r[0].fotos.map(f => f.id), ['f1', 'f2'])
})

test('la misma regla rige dentro de los ítems de los demás bloques (abonos de una factura)', () => {
  const b = { 'Santa Rosa': [{ id: 'x', numero: '1900', abonos: [{ id: 'ab1', monto: 1 }] }] }
  const n = { 'Santa Rosa': [{ id: 'x', numero: '1900', abonos: [{ id: 'ab1', monto: 1 }, { id: 'ab2', monto: 2 }] }] }
  const l = { 'Santa Rosa': [{ id: 'x', numero: '1900', abonos: [{ id: 'ab1', monto: 1 }, { id: 'ab3', monto: 3 }] }] }
  const r = JSON.parse(fusionar3('serein_facturas', j(b), j(l), j(n)))
  assert.deepEqual(r['Santa Rosa'][0].abonos.map(a => a.id).sort(), ['ab1', 'ab2', 'ab3'])
})
