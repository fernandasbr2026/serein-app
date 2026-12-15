import React, { useState, useEffect, useMemo, useRef } from 'react'
import { Plus, Send, Trash2, RefreshCw, FileText, Download, ArrowLeft, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { supabase } from './supabase.js'
import { SEREIN } from './theme-serein.js'
import CAMPOS from './cyeCampos.js'
import { GRUPOS, ESTADOS, VALORES_BONITOS, validarFicha, normalizarFicha, fichaDesdeTrabajador, nombreCompleto, rutFormato } from './cyeFichas.js'

// ============================================================
// FICHAS DE INGRESO · envío a CyE Consultores (2026-12-15)
// La ficha se completa aquí (tabla cye_fichas), se valida con las reglas del
// kit de CyE y el botón «Enviar a CyE» llama a la función de borde
// enviar_a_cye, que es la única que conoce la llave. Lo que CyE devuelve
// (contrato firmado, comprobante de la DT) llega por recibir_de_cye al
// bucket privado `cye` y se muestra abajo con enlaces de corta duración.
// ============================================================
const C = { naranja: SEREIN.orange, carbon: SEREIN.text, verde: SEREIN.green, rojo: SEREIN.red, gris: SEREIN.textFaint, azul: '#0E7A8F' }
const inp = { padding: '8px 10px', border: '1px solid #DFE4EA', borderRadius: 6, fontSize: 13, boxSizing: 'border-box', width: '100%', background: '#fff' }
const btn = (bg, color = '#fff', extra = {}) => ({ background: bg, color, border: bg === 'none' ? '1px solid #DFE4EA' : 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, ...extra })
const fmtFecha = s => { if (!s) return ''; const [a, m, d] = String(s).slice(0, 10).split('-'); return d && m ? `${d}/${m}/${a}` : s }
const clp = n => '$' + Math.round(n || 0).toLocaleString('es-CL')
const ISAPRES = ['Fonasa', 'Banmédica', 'Colmena', 'Consalud', 'Cruz Blanca', 'Nueva Masvida', 'Vida Tres', 'Esencial']
const BANCOS = ['BancoEstado', 'Banco de Chile', 'Santander', 'BCI', 'Scotiabank', 'Itaú', 'Banco Falabella', 'Banco Ripley', 'Banco Security', 'Banco BICE', 'Banco Internacional', 'Coopeuch', 'Mercado Pago', 'Tenpo']
const REGIONES = ['Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo', 'Valparaíso', 'Metropolitana', "O'Higgins", 'Maule', 'Ñuble', 'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos', 'Aysén', 'Magallanes']

function Badge({ estado }) {
  const e = ESTADOS[estado] || { txt: estado || '—', color: C.gris, bg: '#F3F4F6' }
  return <span style={{ background: e.bg, color: e.color, borderRadius: 20, padding: '3px 10px', fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{e.txt}</span>
}

export default function FichasIngresoCyE({ trabajadores = [], usuario = '' }) {
  const [fichas, setFichas] = useState(null)
  const [sel, setSel] = useState(null) // ficha abierta (objeto) o null
  const [busca, setBusca] = useState('')
  const [fEstado, setFEstado] = useState('')
  const cargar = async () => {
    const { data, error } = await supabase.from('cye_fichas').select('*').order('creado_at', { ascending: false })
    if (error) { setFichas({ error: error.message }); return }
    setFichas(data || [])
  }
  useEffect(() => { cargar() }, [])

  const lista = useMemo(() => {
    if (!Array.isArray(fichas)) return []
    const q = busca.trim().toLowerCase()
    return fichas.filter(f => (!fEstado || f.estado === fEstado) && (!q || (nombreCompleto(f) + ' ' + (f.rut || '') + ' ' + (f.c_cargo || '')).toLowerCase().includes(q)))
  }, [fichas, busca, fEstado])
  const conteo = useMemo(() => { const c = {}; (Array.isArray(fichas) ? fichas : []).forEach(f => { c[f.estado] = (c[f.estado] || 0) + 1 }); return c }, [fichas])

  if (sel) return <FichaForm inicial={sel} trabajadores={trabajadores} onVolver={async (recargar) => { setSel(null); if (recargar) await cargar() }} />

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        {[['borrador', 'Borradores'], ['con_observaciones', 'Con observaciones'], ['enviada', 'Enviadas'], ['aceptada', 'Aceptadas'], ['firmado', 'Firmadas'], ['registrado_dt', 'Registradas en la DT']].map(([k, l]) => (
          <button key={k} onClick={() => setFEstado(fEstado === k ? '' : k)} style={{ background: fEstado === k ? ESTADOS[k].bg : '#fff', border: '1px solid ' + (fEstado === k ? ESTADOS[k].color : '#DFE4EA'), borderRadius: 10, padding: '10px 14px', cursor: 'pointer', textAlign: 'left', minWidth: 130 }}>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 800, fontSize: 18, color: ESTADOS[k].color, lineHeight: 1.1 }}>{conteo[k] || 0}</div>
            <div style={{ fontSize: 11, color: C.gris }}>{l}</div>
          </button>
        ))}
      </div>
      <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 10, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 14, textTransform: 'uppercase' }}>Fichas de ingreso · CyE Consultores</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input placeholder="Buscar nombre, RUT o cargo…" value={busca} onChange={e => setBusca(e.target.value)} style={{ ...inp, width: 230 }} />
            <select defaultValue="" onChange={e => { const t = trabajadores.find(x => x.id === e.target.value); if (t) setSel({ ...fichaDesdeTrabajador(t), c_sueldo_base: t.sueldo || null, estado: 'borrador' }); e.target.value = '' }} style={{ ...inp, width: 220 }} title="Crear una ficha con los datos que ya tiene Asistencia">
              <option value="">Nueva desde un trabajador…</option>
              {trabajadores.map(t => <option key={t.id} value={t.id}>{t.nombre}{t.cargo ? ' · ' + t.cargo : ''}</option>)}
            </select>
            <button onClick={() => setSel({ estado: 'borrador', nacionalidad: 'Chilena', c_tipo: 'plazo_fijo', c_tipo_sueldo: 'mensual', c_gratificacion: 'art50', c_horas_semanales: 42 })} style={btn(C.azul)}><Plus size={14} /> Nueva ficha</button>
          </div>
        </div>
        {fichas === null && <div style={{ fontSize: 13, color: C.gris }}>Cargando…</div>}
        {fichas && fichas.error && <div style={{ fontSize: 13, color: C.rojo }}>No pude leer las fichas: {fichas.error}. Si es la primera vez, falta correr el SQL del kit de CyE.</div>}
        {Array.isArray(fichas) && lista.length === 0 && <div style={{ fontSize: 13, color: C.gris }}>{fichas.length === 0 ? 'Todavía no hay fichas. Crea la primera con «Nueva ficha» o desde un trabajador de Asistencia.' : 'Ninguna ficha coincide con el filtro.'}</div>}
        {lista.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr style={{ borderBottom: '1px solid #E4E8ED' }}>{['Trabajador', 'RUT', 'Cargo', 'Inicio', 'Contrato', 'Sueldo base', 'Estado', 'Actualizada', ''].map((h, i) => <th key={i} style={{ textAlign: 'left', padding: '6px 8px', fontSize: 10.5, color: C.gris, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
              <tbody>
                {lista.map(f => (
                  <tr key={f.id} onClick={() => setSel(f)} style={{ borderBottom: '1px solid #EEF1F4', cursor: 'pointer' }}>
                    <td style={{ padding: '7px 8px', fontWeight: 600 }}>{nombreCompleto(f) || <span style={{ color: C.gris, fontWeight: 400 }}>(sin nombre)</span>}</td>
                    <td style={{ padding: '7px 8px', fontFamily: "'JetBrains Mono',monospace", fontSize: 12 }}>{f.rut || ''}</td>
                    <td style={{ padding: '7px 8px' }}>{f.c_cargo || ''}</td>
                    <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>{fmtFecha(f.c_fecha_inicio)}</td>
                    <td style={{ padding: '7px 8px' }}>{VALORES_BONITOS[f.c_tipo] || f.c_tipo || ''}</td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>{f.c_sueldo_base ? clp(f.c_sueldo_base) : ''}</td>
                    <td style={{ padding: '7px 8px' }}><Badge estado={f.estado} /></td>
                    <td style={{ padding: '7px 8px', color: C.gris, whiteSpace: 'nowrap', fontSize: 12 }}>{fmtFecha(f.actualizado_at)}</td>
                    <td style={{ padding: '7px 8px', color: C.azul, fontSize: 12, whiteSpace: 'nowrap' }}>Abrir →</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div style={{ fontSize: 11.5, color: C.gris, marginTop: 10, lineHeight: 1.5 }}>
        Flujo: la ficha se completa aquí → «Enviar a CyE» → CyE redacta el contrato, lo hace firmar electrónicamente y lo registra en la Dirección del Trabajo → el contrato firmado y el comprobante vuelven solos a esta pantalla.
      </div>
    </div>
  )
}

function Campo({ c, valor, onChange, error, refs }) {
  const id = 'cye-' + c.col
  const lbl = <label htmlFor={id} style={{ fontSize: 11.5, color: error ? C.rojo : C.gris, display: 'block', marginBottom: 3 }}>{c.etiqueta}{c.obligatorio === true ? <span style={{ color: C.naranja }}> *</span> : ''}</label>
  const st = { ...inp, borderColor: error ? C.rojo : '#DFE4EA' }
  const ref = el => { refs.current[c.col] = el }
  if (c.tipo === 'sí/no') return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, padding: '8px 0', cursor: 'pointer' }}>
      <input id={id} ref={ref} type="checkbox" checked={!!valor} onChange={e => onChange(e.target.checked)} /> {c.etiqueta}
    </label>
  )
  if (c.valores) return (
    <div>{lbl}<select id={id} ref={ref} value={valor || ''} onChange={e => onChange(e.target.value)} style={st}>
      <option value="">— elige —</option>
      {c.valores.map(v => <option key={v} value={v}>{VALORES_BONITOS[v] || v}</option>)}
    </select></div>
  )
  if (c.campo === 'funciones' || c.campo === 'distribucion_jornada' || c.campo === 'observaciones') return (
    <div style={{ gridColumn: '1 / -1' }}>{lbl}<textarea id={id} ref={ref} value={valor || ''} onChange={e => onChange(e.target.value)} rows={2} style={{ ...st, resize: 'vertical' }} placeholder={c.ejemplo || ''} /></div>
  )
  const lista = c.campo === 'salud' ? ISAPRES : c.campo === 'banco' ? BANCOS : c.campo === 'region' ? REGIONES : null
  return (
    <div>{lbl}
      <input id={id} ref={ref} list={lista ? id + '-lista' : undefined} type={c.tipo === 'fecha' ? 'date' : c.tipo === 'número' ? 'number' : c.campo === 'email' ? 'email' : 'text'}
        value={valor === null || valor === undefined ? '' : valor} onChange={e => onChange(e.target.value)} style={st}
        placeholder={c.campo === 'telefono' ? '9 1234 5678' : c.campo === 'rut' ? '12.345.678-5' : (typeof c.ejemplo === 'string' ? c.ejemplo : '')} inputMode={c.tipo === 'número' ? 'decimal' : undefined} />
      {lista && <datalist id={id + '-lista'}>{lista.map(v => <option key={v} value={v} />)}</datalist>}
    </div>
  )
}

function FichaForm({ inicial, trabajadores, onVolver }) {
  const [f, setF] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [prueba, setPrueba] = useState(true)
  const [resp, setResp] = useState(null)     // última respuesta de CyE
  const [msg, setMsg] = useState('')
  const [envios, setEnvios] = useState([])
  const [tocado, setTocado] = useState(false)
  const refs = useRef({})
  const problemas = useMemo(() => validarFicha(f), [f])
  const porCol = useMemo(() => Object.fromEntries(problemas.map(p => [p.col, p.msg])), [problemas])
  const set = (col, v) => setF(s => ({ ...s, [col]: v }))
  const esNueva = !f.id
  const bloqueada = ['aceptada', 'firmado', 'registrado_dt'].includes(f.estado)

  const cargarEnvios = async id => {
    if (!id) return
    const { data } = await supabase.from('cye_envios').select('*').eq('referencia', id).order('enviado_at', { ascending: false })
    setEnvios(data || [])
  }
  useEffect(() => { cargarEnvios(f.id) }, [f.id])

  const guardar = async (silencioso = false) => {
    setGuardando(true); setMsg('')
    const n = normalizarFicha(f)
    const fila = {}
    GRUPOS.forEach(g => g.campos.forEach(c => { fila[c.col] = n[c.col] === undefined ? null : n[c.col] }))
    fila.actualizado_at = new Date().toISOString()
    let r
    if (esNueva) r = await supabase.from('cye_fichas').insert({ ...fila, estado: 'borrador' }).select().single()
    else r = await supabase.from('cye_fichas').update(fila).eq('id', f.id).select().single()
    setGuardando(false)
    if (r.error) { setMsg('No se pudo guardar: ' + r.error.message); return null }
    const guardada = { ...f, ...(r.data || {}), ...fila }
    setF(guardada)
    if (!silencioso) setMsg('Ficha guardada.')
    return guardada
  }

  const enviar = async () => {
    setTocado(true)
    if (problemas.length) { const p = problemas[0]; const el = refs.current[p.col]; if (el && el.focus) el.focus(); return }
    const g = await guardar(true)
    if (!g) return
    setEnviando(true); setResp(null); setMsg('')
    const { data, error } = await supabase.functions.invoke('enviar_a_cye', { body: { ficha_id: g.id, prueba } })
    setEnviando(false)
    if (error) { setResp({ ok: false, error: 'No se pudo llamar a la función enviar_a_cye: ' + (error.message || error) }); return }
    setResp(data)
    if (data && data.ok && !prueba) setF(s => ({ ...s, estado: data.faltan && data.faltan.length ? 'con_observaciones' : 'enviada' }))
    cargarEnvios(g.id)
  }

  const consultarEstado = async () => {
    setEnviando(true)
    const { data, error } = await supabase.functions.invoke('enviar_a_cye', { body: { accion: 'estado', referencia: f.id, tipo: 'ficha' } })
    setEnviando(false)
    setResp(error ? { ok: false, error: String(error.message || error) } : { ...data, consulta: true })
  }

  const eliminar = async () => {
    if (!window.confirm('¿Eliminar esta ficha? Solo se borra de aquí; si ya se envió, CyE conserva su copia.')) return
    const { error } = await supabase.from('cye_fichas').delete().eq('id', f.id)
    if (error) { setMsg('No se pudo eliminar: ' + error.message); return }
    onVolver(true)
  }

  const bajar = async ruta => {
    const { data, error } = await supabase.storage.from('cye').createSignedUrl(ruta, 300)
    if (error || !data || !data.signedUrl) { window.alert('No se pudo abrir el archivo' + (error ? ': ' + error.message : '')); return }
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <button onClick={() => onVolver(true)} style={btn('none', C.carbon)}><ArrowLeft size={14} /> Volver a la lista</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 15, textTransform: 'uppercase' }}>{nombreCompleto(f) || 'Ficha nueva'}</span>
          <Badge estado={f.estado || 'borrador'} />
        </div>
      </div>

      {bloqueada && <div style={{ background: '#D1FAE5', border: '1px solid #6EE7B7', borderRadius: 8, padding: '10px 14px', fontSize: 12.5, marginBottom: 12 }}>CyE ya tomó esta ficha. Si hay que corregir algo, guarda el cambio y vuelve a enviarla: CyE recibe la nueva versión y actualiza la ficha del trabajador.</div>}

      {GRUPOS.map(g => (
        <div key={g.id} style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 10, padding: 16, marginBottom: 12 }}>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 13, textTransform: 'uppercase', marginBottom: 10, color: C.carbon }}>{g.titulo}</div>
          <div style={grid}>
            {g.campos.filter(c => !(c.campo === 'fecha_termino' && f.c_tipo === 'indefinido') && !(c.campo === 'obra' && f.c_tipo !== 'obra') && !(c.campo === 'isapre_plan_uf' && (!f.salud || /fonasa/i.test(f.salud)))).map(c => (
              <Campo key={c.col} c={c} valor={f[c.col]} onChange={v => set(c.col, v)} error={tocado && porCol[c.col]} refs={refs} />
            ))}
          </div>
          {g.id === 'prevision' && <div style={{ fontSize: 11, color: C.gris, marginTop: 8 }}>Discapacidad y pensión de invalidez son datos sensibles: se mandan a CyE solo porque la Dirección del Trabajo los pide para registrar el contrato.</div>}
        </div>
      ))}

      <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 10, padding: 16, marginBottom: 12 }}>
        {problemas.length > 0 ? (
          <div style={{ background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, padding: '10px 14px', marginBottom: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#92400E', display: 'flex', alignItems: 'center', gap: 6 }}><AlertTriangle size={14} /> Falta completar {problemas.length} {problemas.length === 1 ? 'dato' : 'datos'} antes de enviar</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: '#92400E' }}>
              {problemas.map(p => <li key={p.col} style={{ cursor: 'pointer' }} onClick={() => { setTocado(true); const el = refs.current[p.col]; if (el && el.focus) el.focus() }}>{p.msg}</li>)}
            </ul>
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: C.verde, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}><CheckCircle2 size={14} /> La ficha tiene todo lo que CyE pide.</div>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button onClick={() => guardar(false)} disabled={guardando} style={btn('none', C.carbon)}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          <button onClick={enviar} disabled={enviando || problemas.length > 0} title={problemas.length ? 'Completa los datos que faltan' : ''} style={btn(problemas.length ? '#CBD2D6' : C.verde, '#fff', { cursor: problemas.length ? 'not-allowed' : 'pointer' })}><Send size={14} /> {enviando ? 'Enviando…' : prueba ? 'Enviar a CyE (prueba)' : 'Enviar a CyE'}</button>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: C.gris, cursor: 'pointer' }} title="CyE recibe y valida la ficha pero no la toma ni avisa a nadie">
            <input type="checkbox" checked={prueba} onChange={e => setPrueba(e.target.checked)} /> Solo prueba (CyE valida, no la toma)
          </label>
          {!esNueva && <button onClick={consultarEstado} disabled={enviando} style={btn('none', C.carbon)}><RefreshCw size={13} /> Consultar estado en CyE</button>}
          {!esNueva && !bloqueada && <button onClick={eliminar} style={btn('none', C.rojo, { marginLeft: 'auto' })}><Trash2 size={13} /> Eliminar</button>}
        </div>
        {msg && <div style={{ fontSize: 12.5, color: msg.startsWith('No') ? C.rojo : C.verde, marginTop: 8 }}>{msg}</div>}
        {resp && (
          <div data-resp style={{ marginTop: 12, borderRadius: 8, padding: '10px 14px', fontSize: 12.5, background: !resp.ok ? '#FEE2E2' : (resp.faltan && resp.faltan.length ? '#FEF3C7' : '#D1FAE5'), border: '1px solid ' + (!resp.ok ? '#FCA5A5' : (resp.faltan && resp.faltan.length ? '#FCD34D' : '#6EE7B7')) }}>
            {!resp.ok ? <div><b>CyE no la recibió.</b> {resp.error || 'Error desconocido.'}{/401/.test(String(resp.error)) || /llave/i.test(String(resp.error)) ? ' Revisa la llave CYE_LLAVE con CyE.' : ''}</div>
              : resp.consulta ? <div><b>Estado en CyE:</b> {ESTADOS[resp.estado] ? ESTADOS[resp.estado].txt : resp.estado}{resp.motivo ? ' · ' + resp.motivo : ''}{resp.faltan && resp.faltan.length ? ' · falta: ' + resp.faltan.join(', ') : ''}</div>
              : resp.faltan && resp.faltan.length ? (<div><b>CyE la recibió{resp.estado === 'prueba' ? ' (prueba)' : ''}, pero observa lo siguiente:</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{resp.faltan.map((x, i) => <li key={i}>{x}</li>)}</ul><div style={{ marginTop: 6 }}>Corrige y vuelve a enviar: el reenvío reemplaza al anterior.</div></div>)
              : <div><b>CyE recibió la ficha completa{resp.estado === 'prueba' ? ' (prueba: no la toma ni avisa a nadie)' : ''}.</b>{resp.id ? ' Nº CyE ' + resp.id.slice(0, 8) + '…' : ''}{resp.estado !== 'prueba' ? ' En unos minutos pasa a la ficha del trabajador y CyE prepara el contrato.' : ''}</div>}
          </div>
        )}
        {prueba && <div style={{ fontSize: 11, color: C.gris, marginTop: 8 }}>Destilda «Solo prueba» para el envío real. CyE pidió que el primer envío real sea después de firmar el acuerdo de tratamiento de datos personales.</div>}
      </div>

      {envios.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #DFE4EA', borderRadius: 10, padding: 16, marginBottom: 12 }}>
          <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 600, fontSize: 13, textTransform: 'uppercase', marginBottom: 10 }}>Envíos y documentos devueltos</div>
          {envios.map(e => {
            const dev = e.respuesta && e.respuesta.devolucion
            return (
              <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 0', borderBottom: '1px solid #EEF1F4', fontSize: 12.5 }}>
                <div>
                  <div><b>{fmtFecha(e.enviado_at)}</b> · <Badge estado={e.estado} />{e.faltan && e.faltan.length ? <span style={{ color: '#92400E' }}> · falta: {e.faltan.join(', ')}</span> : ''}</div>
                  {dev && <div style={{ color: C.gris, marginTop: 3 }}>CyE respondió el {fmtFecha(dev.cuando)}: {ESTADOS[dev.evento] ? ESTADOS[dev.evento].txt : dev.evento}{dev.motivo ? ' · ' + dev.motivo : ''}{dev.datos && dev.datos.folio_dt ? ' · folio DT ' + dev.datos.folio_dt : ''}</div>}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {e.contrato_firmado_ruta && <button onClick={() => bajar(e.contrato_firmado_ruta)} style={btn('none', C.azul)}><FileText size={13} /> Contrato firmado</button>}
                  {e.comprobante_dt_ruta && <button onClick={() => bajar(e.comprobante_dt_ruta)} style={btn('none', C.azul)}><Download size={13} /> Comprobante DT</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
