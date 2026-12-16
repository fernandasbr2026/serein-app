// Registros Fotográficos → protocolo (puro, con pruebas).
// Dónde queda cada cosa al cargar un registro en un protocolo:
//   Ambiental (fecha/hora, humedad, T°)  → amb.fecha / amb.horaInicio / amb.humedad / amb.tAmbiente
//   Fotos de granallado                   → PGP: fotosGranalla · PIG: fotos del check de granallado (o el primero)
//   Capa N (producto, hora, fotos)        → PGP: capas[N] (se crea si no existe)
//   Pintura terminada                     → PGP: fotosFinal (sale en el anexo de evidencia del PDF)
//   Certificados (PDF)                    → certificadosRegistro (lista en el protocolo)
// Nunca se borra nada del protocolo: las fotos se suman (sin repetir) y los
// textos solo se llenan si estaban vacíos.

export const MAX_FOTOS_SLOT = 4      // tope de FotoSlots en el protocolo
export const MAX_FOTOS_FINAL = 8

export const etapasVacias = () => ({
  ambiental: { modo: 'auto', fecha: '', hora: '', humedad: '', tAmbiente: '', tPieza: '', ptoRocio: '', leido: '', revisado: false, fotos: [] },
  granallado: { fotos: [] },
  capas: [{ nombre: 'Primera capa', producto: '', solicitado: '', modo: 'auto', fecha: '', hora: '', fotos: [], ambiental: { humedad: '', tAmbiente: '', tPieza: '', ptoRocio: '', leido: '', revisado: false, fotos: [] } }],
  final: { fotos: [] },
  certificados: [],
})

export const normalizarEtapas = e => {
  const v = etapasVacias()
  const x = e || {}
  return {
    ambiental: { ...v.ambiental, ...(x.ambiental || {}), fotos: (x.ambiental && x.ambiental.fotos) || [] },
    granallado: { fotos: (x.granallado && x.granallado.fotos) || [] },
    capas: Array.isArray(x.capas) && x.capas.length ? x.capas.map((c, i) => ({ ...v.capas[0], nombre: 'Capa ' + (i + 1), ...c, fotos: c.fotos || [], ambiental: { ...v.capas[0].ambiental, ...(c.ambiental || {}), fotos: (c.ambiental && c.ambiental.fotos) || [] } })) : v.capas,
    final: { fotos: (x.final && x.final.fotos) || [] },
    certificados: x.certificados || [],
  }
}

// Cuántas etapas tienen algo (para el «3 de 5») — las capas cuentan como una etapa si alguna tiene foto.
export function avance(etapas) {
  const e = normalizarEtapas(etapas)
  const tiene = a => (a || []).length > 0
  const pasos = [tiene(e.ambiental.fotos) || !!e.ambiental.hora, tiene(e.granallado.fotos), e.capas.some(c => tiene(c.fotos)), e.capas.length > 1 && e.capas.slice(1).some(c => tiene(c.fotos)), tiene(e.final.fotos) || tiene(e.certificados)]
  return { hechas: pasos.filter(Boolean).length, total: 5, pasos }
}
export const totalFotos = etapas => { const e = normalizarEtapas(etapas); return e.ambiental.fotos.length + e.granallado.fotos.length + e.capas.reduce((s, c) => s + c.fotos.length + ((c.ambiental && c.ambiental.fotos) || []).length, 0) + e.final.fotos.length }

// Aplica a un bloque ambiental (el general o el de una capa) lo que la IA leyó en la foto del instrumento:
// solo llena lo que estaba vacío y lo deja marcado como «leído de la foto» hasta que alguien lo confirme.
export function aplicarLecturaIA(bloque, datos) {
  const b = { ...(bloque || {}) }; const d = datos || {}; let puso = 0
  ;['humedad', 'tAmbiente', 'tPieza', 'ptoRocio'].forEach(k => { if (d[k] !== null && d[k] !== undefined && d[k] !== '' && !String(b[k] || '').trim()) { b[k] = String(d[k]); puso++ } })
  if (d.hora && b.modo === 'manual' && !b.hora) b.hora = d.hora
  if (puso) { b.leido = 'ia'; b.revisado = false }
  b.lecturaIA = { cuando: new Date().toISOString(), confianza: d.confianza || 'media', notas: d.notas || '', instrumento: d.instrumento || '', campos: puso }
  return { bloque: b, puso }
}

const urlDe = f => (typeof f === 'string' ? f : (f && (f.url || f.path)) || '')
const sumarFotos = (actuales, nuevas, max) => {
  const lista = [...(actuales || [])]
  const ya = new Set(lista.map(urlDe))
  for (const f of nuevas || []) { const u = urlDe(f); if (!u || ya.has(u)) continue; if (lista.length >= max) break; lista.push(u); ya.add(u) }
  return lista
}
const siVacio = (actual, nuevo) => (String(actual || '').trim() ? actual : (nuevo || actual || ''))
const normMarca = s => String(s || '').trim().toLowerCase()

// Devuelve el protocolo con el registro cargado y un resumen de lo que entró y lo que no cupo.
export function aplicarRegistro(protocolo, registro) {
  const p = JSON.parse(JSON.stringify(protocolo || {}))
  const e = normalizarEtapas(registro && registro.etapas)
  const res = { fotos: 0, sobraron: 0, capasNuevas: 0, avisos: [] }
  const contar = (antes, despues, nuevas) => { const n = despues.length - antes.length; res.fotos += n; res.sobraron += Math.max(0, (nuevas || []).filter(f => !antes.map(urlDe).includes(urlDe(f))).length - n) }

  // Ambiental
  p.amb = { ...(p.amb || {}) }
  if (e.ambiental.fecha) p.amb.fecha = siVacio(p.amb.fecha, e.ambiental.fecha)
  if (e.ambiental.hora) p.amb.horaInicio = siVacio(p.amb.horaInicio, e.ambiental.hora)
  if (e.ambiental.humedad) p.amb.humedad = siVacio(p.amb.humedad, e.ambiental.humedad)
  if (e.ambiental.tAmbiente) p.amb.tAmbiente = siVacio(p.amb.tAmbiente, e.ambiental.tAmbiente)
  if (e.ambiental.tPieza) p.amb.tPieza = siVacio(p.amb.tPieza, e.ambiental.tPieza)
  if (e.ambiental.ptoRocio) p.amb.ptoRocio = siVacio(p.amb.ptoRocio, e.ambiental.ptoRocio)
  if (e.ambiental.fotos.length) { const a = p.fotosAmbiental || []; p.fotosAmbiental = sumarFotos(a, e.ambiental.fotos, MAX_FOTOS_SLOT); contar(a, p.fotosAmbiental, e.ambiental.fotos) }

  // Granallado
  if (e.granallado.fotos.length) {
    if (p.tipo === 'PIG' && Array.isArray(p.checks) && p.checks.length) {
      const i = Math.max(0, p.checks.findIndex(c => /granall|perfil|limpieza/i.test(c.nombre || '')))
      const a = p.checks[i].fotos || []
      p.checks[i] = { ...p.checks[i], fotos: sumarFotos(a, e.granallado.fotos, MAX_FOTOS_SLOT) }
      contar(a, p.checks[i].fotos, e.granallado.fotos)
    } else {
      const a = p.fotosGranalla || []; p.fotosGranalla = sumarFotos(a, e.granallado.fotos, MAX_FOTOS_SLOT); contar(a, p.fotosGranalla, e.granallado.fotos)
    }
  }

  // Capas (solo PGP tiene capas)
  if (p.tipo !== 'PIG') {
    p.capas = Array.isArray(p.capas) ? p.capas : []
    e.capas.forEach((c, i) => {
      const ca = c.ambiental || { fotos: [] }
      if (!c.fotos.length && !c.producto && !c.hora && !ca.fotos.length && !ca.humedad) return
      if (!p.capas[i]) {
        p.capas[i] = { id: 'cap' + Date.now() + i + Math.floor(Math.random() * 999), nombre: c.nombre || ('Capa ' + (i + 1)), producto: c.producto || 'REZINC', solicitado: c.solicitado || '2 a 3 Mils', amb: { fecha: c.fecha || '', humedad: '', tAmbiente: '', tPieza: '', ptoRocio: '', horaInicio: c.hora || '' }, filas: [['', '', '', '', '', '', ''], ['', '', '', '', '', '', ''], ['', '', '', '', '', '', ''], ['', '', '', '', '', '', ''], ['', '', '', '', '', '', '']], fotos: [] }
        res.capasNuevas++
      }
      const cap = p.capas[i]
      cap.producto = siVacio(cap.producto === 'REZINC' && c.producto ? '' : cap.producto, c.producto)
      if (c.solicitado) cap.solicitado = siVacio(cap.solicitado === '2 a 3 Mils' && c.solicitado ? '' : cap.solicitado, c.solicitado)
      cap.amb = { ...(cap.amb || {}) }
      if (c.fecha) cap.amb.fecha = siVacio(cap.amb.fecha, c.fecha)
      if (c.hora) cap.amb.horaInicio = siVacio(cap.amb.horaInicio, c.hora)
      // Lecturas ambientales de la capa (foto del instrumento antes de pintar)
      ;['humedad', 'tAmbiente', 'tPieza', 'ptoRocio'].forEach(k => { if (ca[k]) cap.amb[k] = siVacio(cap.amb[k], ca[k]) })
      if (ca.fotos.length) { const fa = cap.fotosAmbiental || []; cap.fotosAmbiental = sumarFotos(fa, ca.fotos, MAX_FOTOS_SLOT); contar(fa, cap.fotosAmbiental, ca.fotos) }
      const a = cap.fotos || []; cap.fotos = sumarFotos(a, c.fotos, MAX_FOTOS_SLOT); contar(a, cap.fotos, c.fotos)
    })
  }

  // Pintura terminada y certificados
  if (e.final.fotos.length) { const a = p.fotosFinal || []; p.fotosFinal = sumarFotos(a, e.final.fotos, MAX_FOTOS_FINAL); contar(a, p.fotosFinal, e.final.fotos) }
  if (e.certificados.length) {
    const a = p.certificadosRegistro || []
    const ya = new Set(a.map(urlDe))
    p.certificadosRegistro = [...a, ...e.certificados.filter(c => !ya.has(urlDe(c))).map(c => ({ url: c.url, path: c.path, nombre: c.nombre || 'certificado.pdf' }))]
  }

  // Marca: se suma al campo de marcas del protocolo si no estaba
  const m = String((registro && registro.marca) || '').trim()
  if (m) {
    const marcas = Array.isArray(p.marcas) ? p.marcas : []
    const todas = marcas.flatMap(x => String(x || '').split(/[;,\n]+/)).map(normMarca)
    if (!todas.includes(normMarca(m))) p.marcas = [...marcas, m]
  }
  p.registroFotografico = { id: registro && registro.id, marca: m, cargado: new Date().toISOString() }
  if (res.sobraron > 0) res.avisos.push(res.sobraron + (res.sobraron === 1 ? ' foto no cupo' : ' fotos no cupieron') + ' (cada sección del protocolo admite ' + MAX_FOTOS_SLOT + '); siguen en el registro.')
  return { protocolo: p, resumen: res }
}
