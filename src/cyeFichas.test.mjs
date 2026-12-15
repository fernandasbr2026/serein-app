import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rutValido, rutFormato, celularValido, celularLimpio, validarFicha, normalizarFicha, fichaDesdeTrabajador, TODOS } from './cyeFichas.js'

const completa = () => ({
  rut: '12.345.678-5', nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: 'Inventada', fecha_nacimiento: '1990-05-20', sexo: 'F', nacionalidad: 'Chilena', estado_civil: 'soltero(a)',
  telefono: '+56 9 1234 5678', email: 'ana@ejemplo.cl', direccion: 'Calle 1', comuna: 'Maipú', region: 'Metropolitana', afp: 'Modelo', salud: 'Fonasa',
  banco: 'BancoEstado', tipo_cuenta: 'rut', numero_cuenta: '12345678',
  c_cargo: 'Ayudante', c_funciones: 'Preparar superficies', c_fecha_inicio: '2026-12-15', c_tipo: 'plazo_fijo', c_fecha_termino: '2027-01-31', c_sueldo_base: '600.000', c_tipo_sueldo: 'mensual',
  c_horas_semanales: 42, c_distribucion_jornada: 'L-V 8 a 17', c_gratificacion: 'art50', c_lugar_trabajo: 'Planta',
})

test('rut: dígito verificador y formato', () => {
  assert.equal(rutValido('11.111.111-1'), true)
  assert.equal(rutValido('12345678-5'), true)
  assert.equal(rutValido('12.345.678-9'), false)
  assert.equal(rutValido('1-9'), false)
  assert.equal(rutFormato('123456785'), '12.345.678-5')
})

test('celular: 9 dígitos que empiezan en 9, acepta +56', () => {
  assert.equal(celularLimpio('+56 9 1234 5678'), '912345678')
  assert.equal(celularValido('912345678'), true)
  assert.equal(celularValido('812345678'), false)
  assert.equal(celularValido('9123'), false)
})

test('validarFicha: completa pasa; detecta lo que CyE devolvería', () => {
  assert.deepEqual(validarFicha(completa()), [])
  const sinCorreo = completa(); delete sinCorreo.email
  assert.ok(validarFicha(sinCorreo).some(p => p.col === 'email'))
  const indef = { ...completa(), c_tipo: 'indefinido', c_fecha_termino: '' }
  assert.deepEqual(validarFicha(indef), [])
  const plazoSinFin = { ...completa(), c_fecha_termino: '' }
  assert.ok(validarFicha(plazoSinFin).some(p => p.col === 'c_fecha_termino'))
  const isapre = { ...completa(), salud: 'Colmena' }
  assert.ok(validarFicha(isapre).some(p => p.col === 'isapre_plan_uf'))
  assert.deepEqual(validarFicha({ ...isapre, isapre_plan_uf: 3.2 }), [])
  assert.ok(validarFicha({ ...completa(), c_horas_semanales: 45 }).some(p => p.col === 'c_horas_semanales'))
  assert.ok(validarFicha({ ...completa(), rut: '12.345.678-9' }).some(p => p.col === 'rut'))
  assert.equal(validarFicha({}).length >= 20, true)
})

test('normalizarFicha: formato de CyE', () => {
  const n = normalizarFicha({ ...completa(), rut: '123456785', c_tipo: 'indefinido' })
  assert.equal(n.rut, '12.345.678-5')
  assert.equal(n.telefono, '912345678')
  assert.equal(n.c_sueldo_base, 600000)
  assert.equal(n.c_fecha_termino, null)
  assert.equal(n.pensionado, false)
  assert.equal(TODOS.length, 40)
})

test('fichaDesdeTrabajador: separa nombres y apellidos', () => {
  assert.deepEqual([fichaDesdeTrabajador({ nombre: 'Dario Daza' }).nombres, fichaDesdeTrabajador({ nombre: 'Dario Daza' }).apellido_paterno], ['Dario', 'Daza'])
  const t = fichaDesdeTrabajador({ nombre: 'Juan Pablo Pérez Soto', cargo: 'Maestro', nacionalidad: 'Peruana' })
  assert.deepEqual([t.nombres, t.apellido_paterno, t.apellido_materno, t.c_cargo, t.nacionalidad], ['Juan Pablo', 'Pérez', 'Soto', 'Maestro', 'Peruana'])
})

test('jornada: distribución o turno', () => {
  const sin = { ...completa(), c_distribucion_jornada: '' }
  assert.ok(validarFicha(sin).some(p => p.col === 'c_distribucion_jornada'))
  assert.deepEqual(validarFicha({ ...sin, c_turno: '7x7' }), [])
})
