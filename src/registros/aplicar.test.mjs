import test from 'node:test'
import assert from 'node:assert/strict'
import { aplicarRegistro, avance, normalizarEtapas, totalFotos, aplicarLecturaIA } from './aplicar.js'

const foto = (n, extra = {}) => ({ path: 'registros/r1/' + n + '.jpg', url: 'https://x/' + n + '.jpg', fecha: '2026-12-15', hora: '10:4' + n, modo: 'auto', ...extra })
const registro = () => ({ id: 'r1', marca: 'V-13', etapas: {
  ambiental: { modo: 'auto', fecha: '2026-12-15', hora: '08:12', humedad: '55', tAmbiente: '18', fotos: [foto(1)] },
  granallado: { fotos: [foto(2), foto(3)] },
  capas: [{ nombre: 'Primera capa', producto: 'REZINC', solicitado: '2 a 3 Mils', fecha: '2026-12-15', hora: '10:40', fotos: [foto(4)] }, { nombre: 'Capa 2', producto: 'ACRITÓN', solicitado: '3 a 4 Mils', fecha: '2026-12-15', hora: '15:00', fotos: [foto(5), foto(6)] }],
  final: { fotos: [foto(7)] },
  certificados: [{ path: 'registros/r1/c.pdf', url: 'https://x/c.pdf', nombre: 'Cert.pdf' }],
} })
const pgp = () => ({ id: 'p1', tipo: 'PGP', amb: { fecha: '', humedad: '', horaInicio: '' }, fotosGranalla: [], capas: [{ id: 'c1', nombre: 'Primera capa', producto: 'REZINC', solicitado: '2 a 3 Mils', amb: { fecha: '' }, fotos: ['https://x/vieja.jpg'] }], marcas: ['V-12'] })

test('PGP: ambiental, granalla, capas (crea la segunda), final, certificados y marca', () => {
  const { protocolo: p, resumen } = aplicarRegistro(pgp(), registro())
  assert.equal(p.amb.fecha, '2026-12-15'); assert.equal(p.amb.horaInicio, '08:12'); assert.equal(p.amb.humedad, '55'); assert.equal(p.amb.tAmbiente, '18')
  assert.deepEqual(p.fotosGranalla, ['https://x/2.jpg', 'https://x/3.jpg'])
  assert.equal(p.capas.length, 2)
  assert.deepEqual(p.capas[0].fotos, ['https://x/vieja.jpg', 'https://x/4.jpg'])
  assert.equal(p.capas[1].producto, 'ACRITÓN'); assert.equal(p.capas[1].amb.horaInicio, '15:00'); assert.equal(p.capas[1].fotos.length, 2)
  assert.deepEqual(p.fotosFinal, ['https://x/7.jpg'])
  assert.equal(p.certificadosRegistro[0].nombre, 'Cert.pdf')
  assert.deepEqual(p.marcas, ['V-12', 'V-13'])
  assert.equal(resumen.capasNuevas, 1); assert.equal(resumen.fotos, 7); assert.equal(resumen.sobraron, 0)
})

test('no pisa lo que ya estaba escrito y no repite fotos', () => {
  const base = pgp(); base.amb.fecha = '2026-12-01'; base.fotosGranalla = ['https://x/2.jpg']
  const { protocolo: p, resumen } = aplicarRegistro(base, registro())
  assert.equal(p.amb.fecha, '2026-12-01')
  assert.deepEqual(p.fotosGranalla, ['https://x/2.jpg', 'https://x/3.jpg'])
  assert.equal(resumen.fotos, 6)
  const otra = aplicarRegistro(p, registro())
  assert.equal(otra.resumen.fotos, 0)
})

test('respeta el tope de 4 fotos por sección y avisa', () => {
  const r = registro(); r.etapas.granallado.fotos = [1, 2, 3, 4, 5, 6].map(n => foto('g' + n))
  const { protocolo: p, resumen } = aplicarRegistro(pgp(), r)
  assert.equal(p.fotosGranalla.length, 4); assert.equal(resumen.sobraron, 2); assert.match(resumen.avisos[0], /2 fotos no cupieron/)
})

test('PIG: granallado va al check de granallado y no crea capas', () => {
  const pig = { id: 'p2', tipo: 'PIG', amb: {}, checks: [{ nombre: 'Control aire', fotos: [] }, { nombre: 'Perfil de anclaje / granallado', fotos: [] }] }
  const { protocolo: p } = aplicarRegistro(pig, registro())
  assert.equal(p.checks[1].fotos.length, 2); assert.equal(p.checks[0].fotos.length, 0)
  assert.equal(p.capas, undefined)
  assert.equal(p.amb.horaInicio, '08:12')
})

test('avance y total de fotos', () => {
  assert.deepEqual(avance(registro().etapas).hechas, 5)
  assert.equal(totalFotos(registro().etapas), 7)
  assert.equal(avance(normalizarEtapas(null)).hechas, 0)
  assert.equal(normalizarEtapas(null).capas.length, 1)
})

test('capa con foto ambiental propia: lecturas y fotos van a la capa del PGP', () => {
  const reg = { id: 'r9', marca: 'V-20', etapas: { ambiental: { fotos: [], tPieza: '21', ptoRocio: '9.5' }, capas: [{ nombre: 'Primera capa', producto: 'REZINC', fotos: [{ url: 'c1' }], ambiental: { humedad: '48', tAmbiente: '19', tPieza: '20', ptoRocio: '8', fotos: [{ url: 'a1' }, { url: 'a2' }] } }] } }
  const { protocolo: p, resumen } = aplicarRegistro({ tipo: 'PGP', capas: [] }, reg)
  assert.equal(p.amb.tPieza, '21'); assert.equal(p.amb.ptoRocio, '9.5')
  assert.equal(p.capas[0].amb.humedad, '48'); assert.equal(p.capas[0].amb.ptoRocio, '8')
  assert.deepEqual(p.capas[0].fotosAmbiental, ['a1', 'a2']); assert.deepEqual(p.capas[0].fotos, ['c1'])
  assert.equal(resumen.fotos, 3); assert.equal(totalFotos(reg.etapas), 3)
})

test('lectura de la IA solo llena lo vacío y queda marcada para revisar', () => {
  const { bloque, puso } = aplicarLecturaIA({ humedad: '60', tAmbiente: '', modo: 'manual', hora: '' }, { humedad: 55, tAmbiente: 18.5, tPieza: null, ptoRocio: 7, hora: '09:40', confianza: 'alta' })
  assert.equal(bloque.humedad, '60'); assert.equal(bloque.tAmbiente, '18.5'); assert.equal(bloque.ptoRocio, '7'); assert.equal(bloque.tPieza, undefined)
  assert.equal(bloque.hora, '09:40'); assert.equal(bloque.leido, 'ia'); assert.equal(bloque.revisado, false); assert.equal(puso, 2)
  assert.equal(aplicarLecturaIA({ humedad: '1', tAmbiente: '2', tPieza: '3', ptoRocio: '4' }, { humedad: 9 }).puso, 0)
})
