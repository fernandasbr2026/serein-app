// Módulo Avance de Obra · «Importar avance» (R12): subir el CSV transcrito
// desde la foto del listado de taller → vista previa fila por fila (válida /
// rechazada con motivo / ya existe) → confirmar. Solo se cargan las válidas;
// las rechazadas se descargan como CSV para corregirlas. Las fotos de respaldo
// quedan ligadas al parte por el nombre de archivo de la columna `foto` y son
// internas. Todo queda en avance.importaciones y se puede deshacer completo.
import React, { useState, useRef } from 'react'
import * as api from './api.js'
import { S, Card, Eyebrow, Pill, Btn, Nota, Aviso } from './ui.jsx'
import { fmtFecha, hoyISO } from './calc.js'
import { leerCSV, validarImportacion, rechazadasCSV, plantillaCSV, nombreArchivoAvance } from './importar.js'

export function descargarTexto(nombre, texto, tipo = 'text/csv;charset=utf-8') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([texto], { type: tipo })); a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 500)
}
const TONO = { ok: 'verde', rechazada: 'rojo', existe: 'gris' }
const TXT = { ok: 'válida', rechazada: 'rechazada', existe: 'ya existe' }

export default function ImportarAvance({ datos, userId, onCerrar, onListo }) {
  const ot = datos.ot
  const [archivo, setArchivo] = useState(null)
  const [val, setVal] = useState(null)        // resultado de validarImportacion
  const [fotos, setFotos] = useState([])      // File[]
  const [paso, setPaso] = useState('elegir')  // elegir | previa | cargando | listo
  const [progreso, setProgreso] = useState('')
  const [resultado, setResultado] = useState(null)
  const [err, setErr] = useState('')
  const refCSV = useRef(null), refFotos = useRef(null)

  const leer = async f => {
    if (!f) return
    setErr(''); setArchivo(f)
    try {
      const texto = await f.text()
      const v = validarImportacion(leerCSV(texto), { codigoOT: ot.codigo, procesos: datos.procesos, partes: datos.partes || [], hoy: hoyISO() })
      if (v.error) { setErr(v.error); setVal(null); setPaso('elegir'); return }
      if (!v.filas.length) { setErr('El archivo no tiene filas de datos.'); setVal(null); return }
      setVal(v); setPaso('previa')
    } catch (e) { setErr('No se pudo leer el archivo: ' + (e.message || e)) }
  }
  const fotoDe = nombre => { if (!nombre) return null; const n = String(nombre).trim().toLowerCase(); return fotos.find(f => f.name.toLowerCase() === n) || null }
  const sinPareja = fotos.filter(f => !(val?.filas || []).some(r => r.parte && r.parte.foto && r.parte.foto.toLowerCase() === f.name.toLowerCase()))

  const confirmar = async () => {
    if (!val) return
    const validas = val.filas.filter(r => r.estado === 'ok')
    if (!validas.length) { setErr('No hay filas válidas que cargar.'); return }
    setPaso('cargando'); setErr('')
    const rechazadas = val.filas.filter(r => r.estado === 'rechazada').map(r => ({ fila: r.n, motivo: r.motivo, datos: r.datos }))
    let imp = null, ok = 0
    try {
      imp = await api.crearImportacion({ ot_id: ot.id, archivo: archivo.name, filas_total: val.filas.length, filas_ok: 0, filas_rechazadas: rechazadas.length, rechazadas, creado_por: userId || null })
      for (let i = 0; i < validas.length; i++) {
        const r = validas[i]; const p = r.parte
        setProgreso('Cargando ' + (i + 1) + ' de ' + validas.length + ' · ' + p.proceso + ' N° ' + p.n_parte)
        const rutas = []
        const f = fotoDe(p.foto)
        if (f) { try { rutas.push(await api.subirFotoParte(ot.id, imp.id, f)) } catch (e) { console.warn('foto', e) } }
        try {
          await api.registrarParte({ ot_id: ot.id, proceso_id: p.proceso_id, fecha: p.fecha, cantidad: p.cantidad, unidad: p.unidad, zona: p.zona, eje: p.eje, marca: p.marca, detalle: p.detalle, responsable: p.responsable, n_parte: p.n_parte, formato: p.formato, fotos: rutas, importacion_id: imp.id, creado_por: userId || null })
          ok++
        } catch (e) {
          // La base aplica las mismas reglas (R7); si rechaza algo que la vista previa dejó pasar, queda como rechazada con el motivo real.
          rechazadas.push({ fila: r.n, motivo: api.errorLegible(e), datos: r.datos })
        }
      }
      await api.actualizarImportacion(imp.id, { filas_ok: ok, filas_rechazadas: rechazadas.length, rechazadas })
      await api.crearRegistro({ ot_id: ot.id, fecha: hoyISO(), titulo: 'Importación de avance · ' + archivo.name, detalle: ok + ' fila(s) cargadas · ' + rechazadas.length + ' rechazadas · ' + val.existentes + ' ya existían', respaldo: fotos.length ? fotos.length + ' foto(s) de respaldo' : null, origen: 'importacion', interno: true }).catch(() => {})
      setResultado({ ok, rechazadas, existentes: val.existentes, fotos: fotos.length })
      setPaso('listo')
      onListo && onListo()
    } catch (e) { setErr('ERROR: ' + api.errorLegible(e)); setPaso('previa') }
  }

  const th = { fontSize: 10, textTransform: 'uppercase', letterSpacing: '.08em', color: S.textFaint, fontWeight: 700, textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid ' + S.line, whiteSpace: 'nowrap' }
  const td = { padding: '5px 8px', borderBottom: '1px solid ' + S.lineSoft, fontSize: 12, verticalAlign: 'top' }
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: '#0B0B0Aeb', backdropFilter: 'blur(8px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} className="av-raiz" style={{ background: S.panel, border: '1px solid ' + S.orange, width: 'min(1080px, 100%)', maxHeight: '92vh', overflow: 'auto', boxShadow: S.shadowMd, fontFamily: S.fontBody, color: S.text, backgroundImage: 'none' }}>
        <div style={{ padding: '16px 22px', borderBottom: '1px solid ' + S.line, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div><Eyebrow>{ot.codigo} · {ot.nombre}</Eyebrow><div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 18 }}>Importar avance desde archivo</div></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn tipo="s" onClick={() => descargarTexto(nombreArchivoAvance(ot.codigo), plantillaCSV(ot.codigo, datos.procesos))} title="CSV con las columnas y una fila por proceso con su total vigente">Descargar plantilla</Btn>
            <Btn onClick={onCerrar}>Cerrar</Btn>
          </div>
        </div>
        <input ref={refCSV} type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => { leer(e.target.files && e.target.files[0]); e.target.value = '' }} />
        <input ref={refFotos} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { setFotos(Array.from(e.target.files || [])); e.target.value = '' }} />
        <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {paso === 'elegir' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div onClick={() => refCSV.current && refCSV.current.click()} style={{ border: '1px dashed ' + S.orange, background: S.orangeSoft, padding: 22, textAlign: 'center', cursor: 'pointer' }}>
                  <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 14 }}>1 · Archivo de importación (.csv)</div>
                  <Nota style={{ marginTop: 4 }}>UTF-8, separador «;», una fila por parte, decimales con coma. Nombre sugerido: {nombreArchivoAvance(ot.codigo)}</Nota>
                </div>
                <div onClick={() => refFotos.current && refFotos.current.click()} style={{ border: '1px dashed ' + S.line, background: S.panel2, padding: 22, textAlign: 'center', cursor: 'pointer' }}>
                  <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 14 }}>2 · Fotos de respaldo (opcional)</div>
                  <Nota style={{ marginTop: 4 }}>{fotos.length ? fotos.length + ' foto(s) elegidas: ' + fotos.map(f => f.name).join(', ') : 'Se ligan a cada parte por el nombre de la columna «foto». Son internas: el cliente no las ve.'}</Nota>
                </div>
              </div>
              <Card title="Formato del archivo" pad={false}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 760 }}>
                    <thead><tr>{['Columna', 'Obligatoria', 'Contenido'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                    <tbody>{[
                      ['ot', 'sí', 'Código de la OT (' + ot.codigo + '). Debe coincidir con la OT abierta.'], ['n_parte', 'sí', 'N° del parte del formato físico.'], ['fecha', 'sí', 'AAAA-MM-DD, no futura.'],
                      ['proceso', 'sí', 'ING PER SUM COR ARM SOL PIN MON INT TER'], ['cantidad', 'sí', 'Número mayor que cero (coma decimal).'], ['unidad', 'sí', 'kg (o la unidad del proceso).'],
                      ['zona', 'no', 'Zona o frente.'], ['eje', 'no', 'Eje o tramo.'], ['marca', 'no', 'Marca de la pieza (sirve para colorear el 3D pieza a pieza).'], ['responsable', 'sí', 'Quién firmó el parte.'],
                      ['formato', 'no', 'F01 a F04.'], ['observacion', 'no', 'Texto libre.'], ['foto', 'no', 'Nombre del archivo de la foto de respaldo.'],
                    ].map(([c, o, t]) => <tr key={c}><td style={{ ...td, fontFamily: S.fontMono, color: S.orange }}>{c}</td><td style={td}>{o}</td><td style={{ ...td, color: S.textSoft }}>{t}</td></tr>)}</tbody>
                  </table>
                </div>
                <Nota style={{ padding: '8px 12px' }}>Reglas: no superar el total del proceso ni al proceso anterior, fecha no futura, proceso existente (las mismas del parte manual). Una fila con ot + n_parte + proceso ya cargados se marca «ya existe» y no se vuelve a sumar.</Nota>
              </Card>
            </>
          )}

          {paso !== 'elegir' && val && (
            <>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontFamily: S.fontMono, fontSize: 12 }}>{archivo?.name}</span>
                <Pill tono="verde">{val.ok} válidas</Pill>
                <Pill tono={val.rechazadas ? 'rojo' : 'gris'}>{val.rechazadas} rechazadas</Pill>
                <Pill tono="gris">{val.existentes} ya existen</Pill>
                {fotos.length > 0 && <Pill tono="azul">{fotos.length} fotos{sinPareja.length ? ' · ' + sinPareja.length + ' sin parte' : ''}</Pill>}
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  {val.rechazadas > 0 && <Btn tipo="s" onClick={() => descargarTexto('rechazadas_' + (archivo?.name || 'avance.csv'), rechazadasCSV(val.filas))}>Descargar rechazadas (CSV)</Btn>}
                  {paso === 'previa' && <Btn tipo="s" onClick={() => refFotos.current && refFotos.current.click()}>{fotos.length ? 'Cambiar fotos' : 'Agregar fotos de respaldo'}</Btn>}
                  {paso === 'previa' && <Btn tipo="s" onClick={() => { setVal(null); setArchivo(null); setPaso('elegir') }}>Elegir otro archivo</Btn>}
                </span>
              </div>
              <div style={{ overflowX: 'auto', border: '1px solid ' + S.line }}>
                <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 900 }}>
                  <thead><tr>{['#', 'Estado', 'N° parte', 'Fecha', 'Proceso', 'Cantidad', 'Zona / eje', 'Marca', 'Responsable', 'Formato', 'Foto', 'Motivo'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>{val.filas.map(r => { const f = r.datos; const foto = fotoDe(f.foto); return (
                    <tr key={r.n} style={{ opacity: r.estado === 'existe' ? .6 : 1 }}>
                      <td style={{ ...td, color: S.textFaint, fontFamily: S.fontMono }}>{r.n}</td>
                      <td style={td}><Pill tono={TONO[r.estado]}>{TXT[r.estado]}</Pill></td>
                      <td style={{ ...td, fontFamily: S.fontMono }}>{f.n_parte}</td>
                      <td style={{ ...td, fontFamily: S.fontMono }}>{/^\d{4}-\d{2}-\d{2}$/.test(f.fecha) ? fmtFecha(f.fecha) : f.fecha}</td>
                      <td style={{ ...td, fontFamily: S.fontDisplay, fontWeight: 800 }}>{String(f.proceso || '').toUpperCase()}</td>
                      <td style={{ ...td, textAlign: 'right', fontFamily: S.fontMono }}>{f.cantidad} {f.unidad}</td>
                      <td style={td}>{[f.zona, f.eje].filter(Boolean).join(' · ')}</td>
                      <td style={td}>{f.marca}</td>
                      <td style={td}>{f.responsable}</td>
                      <td style={td}>{f.formato}</td>
                      <td style={td}>{f.foto ? <span style={{ color: foto ? S.green : S.amber }} title={foto ? 'foto elegida' : 'no se eligió esta foto'}>{f.foto}</span> : ''}</td>
                      <td style={{ ...td, color: r.estado === 'rechazada' ? S.red : S.textSoft, maxWidth: 260 }}>{r.motivo}</td>
                    </tr>) })}</tbody>
                </table>
              </div>
            </>
          )}
          {err && <Aviso>{err}</Aviso>}
          {paso === 'cargando' && <Aviso tono="naranja">{progreso || 'Cargando…'}</Aviso>}
          {paso === 'listo' && resultado && (
            <Aviso tono={resultado.rechazadas.length ? 'naranja' : 'verde'}>
              Importación terminada: {resultado.ok} parte(s) cargados, {resultado.rechazadas.length} rechazadas, {resultado.existentes} ya existían{resultado.fotos ? ', ' + resultado.fotos + ' foto(s) de respaldo' : ''}. El avance de cada proceso ya se actualizó y la importación quedó en Registros; puedes deshacerla completa desde «Carga de avance».
            </Aviso>
          )}
        </div>
        <div style={{ padding: '14px 22px', borderTop: '1px solid ' + S.line, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Btn onClick={onCerrar}>{paso === 'listo' ? 'Listo' : 'Cancelar'}</Btn>
          {paso === 'previa' && <Btn tipo="p" disabled={!val || !val.ok} onClick={confirmar}>Confirmar y cargar {val?.ok || 0} fila(s)</Btn>}
        </div>
      </div>
    </div>
  )
}
