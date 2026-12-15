// Fichas de ingreso para CyE Consultores (2026-12-15). Lógica pura, sin React.
// El catálogo de campos viene del kit de CyE (src/cyeCampos.json): nombre exacto,
// tipo, obligatorio y listas. Aquí se le agregan etiquetas en español, el
// agrupado de la pantalla y las validaciones que el kit exige (RUT con dígito
// verificador, celular de 9 dígitos que empieza en 9, fecha de término salvo
// contrato indefinido).
import CAMPOS from './cyeCampos.js'

export const ETIQUETAS = {
  rut: 'RUT', nombres: 'Nombres', apellido_paterno: 'Apellido paterno', apellido_materno: 'Apellido materno',
  fecha_nacimiento: 'Fecha de nacimiento', sexo: 'Sexo', nacionalidad: 'Nacionalidad', estado_civil: 'Estado civil',
  telefono: 'Celular', email: 'Correo', direccion: 'Dirección (calle y número)', comuna: 'Comuna', region: 'Región',
  afp: 'AFP', salud: 'Salud (Fonasa o isapre)', isapre_plan_uf: 'Plan isapre (UF)', pensionado: 'Es pensionado(a)',
  discapacidad: 'Discapacidad inscrita en el Registro Nacional', pension_invalidez: 'Recibe pensión de invalidez',
  cambio_domicilio: 'Se cambió de domicilio por este trabajo', banco: 'Banco', tipo_cuenta: 'Tipo de cuenta', numero_cuenta: 'Número de cuenta',
  cargo: 'Cargo', funciones: 'Funciones', fecha_inicio: 'Fecha de inicio', tipo: 'Tipo de contrato', fecha_termino: 'Fecha de término',
  obra: 'Obra o faena (si es por obra)', sueldo_base: 'Sueldo base ($)', tipo_sueldo: 'Sueldo por', horas_semanales: 'Horas semanales',
  distribucion_jornada: 'Distribución de la jornada', turno: 'Turno (si aplica)', gratificacion: 'Gratificación', colacion: 'Colación mensual ($)',
  movilizacion: 'Movilización mensual ($)', otros_haberes: 'Otros haberes', lugar_trabajo: 'Lugar de trabajo', centro_costo: 'Centro de costo',
  firmado: 'Ya viene firmado', observaciones: 'Observaciones para CyE',
}
export const VALORES_BONITOS = {
  'plazo_fijo': 'Plazo fijo', 'indefinido': 'Indefinido', 'obra': 'Por obra o faena', 'mensual': 'Mes', 'dia': 'Día', 'hora': 'Hora',
  'art50': 'Art. 50 (25 % con tope 4,75 IMM)', 'art47': 'Art. 47 (30 % de utilidades)', 'no': 'Sin gratificación',
  'M': 'Masculino', 'F': 'Femenino', 'corriente': 'Cuenta corriente', 'vista': 'Cuenta vista', 'rut': 'Cuenta RUT', 'ahorro': 'Cuenta de ahorro',
}
export const ESTADOS = {
  borrador: { txt: 'Borrador', color: '#6B7280', bg: '#F3F4F6' },
  enviada: { txt: 'Enviada a CyE', color: '#0E7A8F', bg: '#E0F2F6' },
  con_observaciones: { txt: 'Con observaciones', color: '#B45309', bg: '#FEF3C7' },
  aceptada: { txt: 'Aceptada por CyE', color: '#047857', bg: '#D1FAE5' },
  rechazada: { txt: 'Rechazada', color: '#B91C1C', bg: '#FEE2E2' },
  firmado: { txt: 'Contrato firmado', color: '#047857', bg: '#D1FAE5' },
  registrado_dt: { txt: 'Registrado en la DT', color: '#065F46', bg: '#A7F3D0' },
  error: { txt: 'Error al enviar', color: '#B91C1C', bg: '#FEE2E2' },
  prueba: { txt: 'Prueba', color: '#6B7280', bg: '#F3F4F6' },
}

// Columna real en cye_fichas: las del contrato llevan prefijo c_.
export const columna = (seccion, campo) => (seccion === 'contrato' ? 'c_' + campo : campo)

const def = (seccion, campo) => (CAMPOS[seccion] || []).find(c => c.campo === campo) || {}
const campo = (seccion, nombre, extra = {}) => ({ seccion, campo: nombre, col: columna(seccion, nombre), etiqueta: ETIQUETAS[nombre] || nombre, ...def(seccion, nombre), ...extra })

// Grupos de la pantalla, en el orden en que se llenan.
export const GRUPOS = [
  { id: 'persona', titulo: 'Datos personales', campos: ['rut', 'nombres', 'apellido_paterno', 'apellido_materno', 'fecha_nacimiento', 'sexo', 'nacionalidad', 'estado_civil', 'telefono', 'email', 'direccion', 'comuna', 'region'].map(n => campo('trabajador', n)) },
  { id: 'prevision', titulo: 'Previsión y salud', campos: ['afp', 'salud', 'isapre_plan_uf', 'pensionado', 'discapacidad', 'pension_invalidez', 'cambio_domicilio'].map(n => campo('trabajador', n)) },
  { id: 'pago', titulo: 'Cuenta para el sueldo', campos: ['banco', 'tipo_cuenta', 'numero_cuenta'].map(n => campo('trabajador', n)) },
  { id: 'contrato', titulo: 'Contrato', campos: ['cargo', 'funciones', 'fecha_inicio', 'tipo', 'fecha_termino', 'obra', 'sueldo_base', 'tipo_sueldo', 'horas_semanales', 'distribucion_jornada', 'turno', 'gratificacion', 'colacion', 'movilizacion', 'lugar_trabajo', 'centro_costo', 'observaciones'].map(n => campo('contrato', n)) },
]
export const TODOS = GRUPOS.flatMap(g => g.campos)

// ---------- validaciones ----------
export function rutValido(rut) {
  const limpio = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase()
  if (limpio.length < 8) return false
  const cuerpo = limpio.slice(0, -1), dv = limpio.slice(-1)
  let suma = 0, mul = 2
  for (let i = cuerpo.length - 1; i >= 0; i--) { suma += Number(cuerpo[i]) * mul; mul = mul === 7 ? 2 : mul + 1 }
  const r = 11 - (suma % 11)
  const esperado = r === 11 ? '0' : r === 10 ? 'K' : String(r)
  return dv === esperado
}
export function rutFormato(rut) {
  const limpio = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase()
  if (limpio.length < 2) return limpio
  const cuerpo = limpio.slice(0, -1), dv = limpio.slice(-1)
  return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv
}
// Celular chileno: 9 dígitos que empiezan en 9 (acepta +56 y espacios al escribir; se guarda limpio).
export function celularLimpio(t) {
  let d = String(t || '').replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('56')) d = d.slice(2)
  return d
}
export const celularValido = t => /^9\d{8}$/.test(celularLimpio(t))
export const correoValido = t => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(t || '').trim())

const vacio = v => v === null || v === undefined || String(v).trim() === ''

// Devuelve la lista de problemas {col, etiqueta, msg}. Vacía = lista para enviar.
export function validarFicha(f) {
  const out = []
  const falta = c => out.push({ col: c.col, etiqueta: c.etiqueta, msg: 'Falta ' + c.etiqueta.toLowerCase() })
  for (const c of TODOS) {
    const v = f[c.col]
    const obligatorio = c.obligatorio === true
    if (c.campo === 'fecha_termino') { if (vacio(v) && f.c_tipo && f.c_tipo !== 'indefinido') falta(c); continue }
    if (c.campo === 'obra') { if (vacio(v) && f.c_tipo === 'obra') out.push({ col: c.col, etiqueta: c.etiqueta, msg: 'Indica la obra o faena del contrato' }); continue }
    if (c.campo === 'distribucion_jornada') { if (vacio(v) && vacio(f.c_turno)) out.push({ col: c.col, etiqueta: c.etiqueta, msg: 'Indica cómo se distribuye la jornada (o el turno, si trabaja por turnos)' }); continue }
    if (c.campo === 'isapre_plan_uf') { if (!vacio(f.salud) && !/fonasa/i.test(f.salud) && !(Number(v) > 0)) out.push({ col: c.col, etiqueta: c.etiqueta, msg: 'Indica el valor del plan de isapre en UF' }); continue }
    if (obligatorio && c.tipo !== 'sí/no' && vacio(v)) { falta(c); continue }
  }
  if (!vacio(f.rut) && !rutValido(f.rut)) out.push({ col: 'rut', etiqueta: 'RUT', msg: 'El RUT no es válido (revisa el dígito verificador)' })
  if (!vacio(f.telefono) && !celularValido(f.telefono)) out.push({ col: 'telefono', etiqueta: 'Celular', msg: 'El celular debe tener 9 dígitos y empezar en 9 (sin él la DT no registra el contrato)' })
  if (!vacio(f.email) && !correoValido(f.email)) out.push({ col: 'email', etiqueta: 'Correo', msg: 'El correo no parece válido' })
  if (!vacio(f.c_horas_semanales) && Number(f.c_horas_semanales) > 42) out.push({ col: 'c_horas_semanales', etiqueta: 'Horas semanales', msg: 'El máximo legal es 42 horas' })
  if (!vacio(f.c_sueldo_base) && !(Number(f.c_sueldo_base) > 0)) out.push({ col: 'c_sueldo_base', etiqueta: 'Sueldo base', msg: 'El sueldo base debe ser mayor que cero' })
  if (!vacio(f.c_fecha_termino) && !vacio(f.c_fecha_inicio) && f.c_fecha_termino < f.c_fecha_inicio) out.push({ col: 'c_fecha_termino', etiqueta: 'Fecha de término', msg: 'La fecha de término es anterior al inicio' })
  return out
}

// Deja la ficha como la quiere CyE antes de guardar: RUT con puntos y guion, celular limpio, números como números.
export function normalizarFicha(f) {
  const n = { ...f }
  if (!vacio(n.rut)) n.rut = rutFormato(n.rut)
  if (!vacio(n.telefono)) n.telefono = celularLimpio(n.telefono)
  if (!vacio(n.email)) n.email = String(n.email).trim().toLowerCase()
  for (const c of TODOS) {
    if (c.tipo === 'número') n[c.col] = vacio(n[c.col]) ? null : Number(String(n[c.col]).replace(/\./g, '').replace(',', '.'))
    if (c.tipo === 'sí/no') n[c.col] = !!n[c.col]
    if (c.tipo === 'fecha' && vacio(n[c.col])) n[c.col] = null
    if (c.tipo === 'texto' && vacio(n[c.col])) n[c.col] = null
  }
  if (n.c_tipo === 'indefinido') n.c_fecha_termino = null
  return n
}

// Ficha nueva a partir de un trabajador de Asistencia (nombre, cargo, nacionalidad), para no escribir dos veces.
export function fichaDesdeTrabajador(t) {
  const partes = String((t && t.nombre) || '').trim().split(/\s+/)
  let nombres = '', ap = '', am = ''
  if (partes.length >= 4) { nombres = partes.slice(0, -2).join(' '); ap = partes[partes.length - 2]; am = partes[partes.length - 1] }
  else if (partes.length === 3) { nombres = partes[0]; ap = partes[1]; am = partes[2] }
  else if (partes.length === 2) { nombres = partes[0]; ap = partes[1] }
  else nombres = partes[0] || ''
  return { nombres, apellido_paterno: ap, apellido_materno: am, nacionalidad: (t && t.nacionalidad) || 'Chilena', c_cargo: (t && (t.cargo || t.cargoNombre)) || '', c_tipo_sueldo: 'mensual', c_gratificacion: 'art50', c_horas_semanales: 42, c_tipo: 'plazo_fijo', c_lugar_trabajo: '', rut: (t && t.rut) || '' }
}

export const nombreCompleto = f => [f.nombres, f.apellido_paterno, f.apellido_materno].filter(Boolean).join(' ')
