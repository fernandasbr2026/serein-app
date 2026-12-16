// Aviso dentro de la pestaña Calidad de la OT (2026-12-16): si la OT tiene
// registros fotográficos, Jocelyn elige la marca y el protocolo (PGP o PIG)
// y las fotos se cargan donde corresponden (ver aplicar.js). Nada se borra
// del protocolo; después sigue completándolo como siempre.
import React, { useState, useEffect } from 'react'
import * as api from './api.js'
import { aplicarRegistro, avance, totalFotos, normalizarEtapas } from './aplicar.js'

const T = { o: '#F77716', od: '#D9600A', os: '#FDECDD', line: '#DFE4EA', ts: '#5A636E', tf: '#9AA3AD', g: '#1B9E5D', gs: '#E6F7EE', b: '#2B5FB3', bs: '#EAF1FB', r: '#C5453D' }
const fmtFecha = s => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return d + '-' + m + '-' + y }

export default function RegistrosParaProtocolos({ ot, protocolos = [], onAplicar, usuarioEmail = '' }) {
  const [regs, setRegs] = useState(null)
  const [abrir, setAbrir] = useState(false)
  const [sel, setSel] = useState(null)       // id del registro
  const [protoId, setProtoId] = useState('')
  const [msg, setMsg] = useState('')
  const [ok, setOk] = useState('')
  const cargar = () => { if (!ot || !ot.numero) return; api.listarDeOT(ot.numero).then(setRegs).catch(() => setRegs([])) }
  useEffect(() => { cargar() }, [ot && ot.numero])
  const candidatos = protocolos.filter(p => p.tipo === 'PGP' || p.tipo === 'PIG')
  useEffect(() => { if (!protoId && candidatos.length) setProtoId(candidatos[candidatos.length - 1].id) }, [candidatos.length])
  if (!regs || regs.length === 0) return null

  const aplicar = async () => {
    const reg = regs.find(r => r.id === sel); const proto = candidatos.find(p => p.id === protoId)
    if (!reg || !proto) { setMsg('Elige la marca y el protocolo.'); return }
    const { protocolo, resumen } = aplicarRegistro(proto, reg)
    onAplicar(protocolo)
    const usado = [...(reg.usado_en || []), { protocoloId: proto.id, docNro: proto.docNro || '', tipo: proto.tipo, fecha: new Date().toISOString(), por: usuarioEmail }]
    try { const r = await api.guardar(reg.id, { usado_en: usado }); const fila = r && r.id ? r : { ...reg, usado_en: usado }; setRegs(rs => rs.map(x => x.id === fila.id ? fila : x)) } catch (e) {}
    setOk('Listo: ' + resumen.fotos + (resumen.fotos === 1 ? ' foto cargada' : ' fotos cargadas') + ' de la marca ' + reg.marca + ' en ' + (proto.docNro || proto.tipo) + (resumen.capasNuevas ? ' · ' + resumen.capasNuevas + (resumen.capasNuevas === 1 ? ' capa nueva' : ' capas nuevas') : '') + '.' + (resumen.avisos.length ? ' ' + resumen.avisos.join(' ') : ''))
    setAbrir(false); setMsg('')
  }
  const marcasTxt = regs.map(r => r.marca).filter(Boolean).join(', ')
  const pill = (txt, c, bg) => <span style={{ background: bg, color: c, borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{txt}</span>

  return (<div style={{ marginBottom: 10 }}>
    <div style={{ background: '#FDF1E8', borderLeft: '4px solid ' + T.o, borderRadius: 8, padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12.5 }}>
      <div><b>Esta OT tiene registros fotográficos de {regs.length === 1 ? '1 marca' : regs.length + ' marcas'}</b> ({marcasTxt}). <span style={{ color: T.ts }}>Elige una y sus fotos se cargan en el protocolo.</span></div>
      <button type="button" onClick={() => { setAbrir(a => !a); setOk(''); cargar() }} style={{ background: T.o, color: '#fff', border: 'none', borderRadius: 8, padding: '7px 12px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5 }}>{abrir ? 'Cerrar' : 'Cargar registro'}</button>
    </div>
    {ok && <div style={{ background: T.gs, color: '#146C40', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, marginTop: 6, fontWeight: 600 }}>{ok}</div>}
    {abrir && (<div style={{ background: '#fff', border: '1px solid ' + T.line, borderRadius: 12, padding: 14, marginTop: 8, boxShadow: '0 12px 32px rgba(0,0,0,.08)' }}>
      <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 2 }}>¿Qué marca va en este protocolo?</div>
      <div style={{ fontSize: 12, color: T.ts, marginBottom: 10 }}>Las fotos quedan en su sección (ambiental, granalla, cada capa, pintura terminada y certificados). Nada se borra de lo que ya escribiste; lo que ya tenía un valor se respeta.</div>
      {regs.map(r => { const e = normalizarEtapas(r.etapas); const av = avance(e); const on = sel === r.id; const usado = (r.usado_en || []).length
        const muestra = [...e.ambiental.fotos, ...e.granallado.fotos, ...e.capas.flatMap(c => c.fotos), ...e.final.fotos].slice(0, 4)
        return (<button key={r.id} type="button" onClick={() => setSel(r.id)} style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', textAlign: 'left', border: '1px solid ' + (on ? T.o : T.line), background: on ? '#FFFAF6' : '#fff', borderRadius: 10, padding: '9px 11px', marginBottom: 6, cursor: 'pointer', fontFamily: 'inherit' }}>
          <span style={{ width: 18, height: 18, borderRadius: '50%', border: '2px solid ' + (on ? T.o : '#CBD2DA'), background: on ? T.o : '#fff', boxShadow: on ? 'inset 0 0 0 3px #fff' : 'none', flex: 'none' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{r.marca} {av.hechas >= 5 ? pill('completa · ' + totalFotos(e) + ' fotos', T.g, T.gs) : pill(av.hechas + ' de 5 etapas · ' + totalFotos(e) + ' fotos', T.od, T.os)} {usado ? pill('ya cargada en ' + (r.usado_en[usado - 1].docNro || 'un protocolo'), T.b, T.bs) : null}</div>
            <div style={{ fontSize: 11.5, color: T.ts, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[e.ambiental.hora ? 'Ambiental ' + fmtFecha(e.ambiental.fecha) + ' ' + e.ambiental.hora : null, e.granallado.fotos.length ? 'Granallado' : null, ...e.capas.filter(c => c.fotos.length || c.producto).map((c, i) => (c.nombre || 'Capa ' + (i + 1)) + (c.producto ? ' ' + c.producto : '')), e.final.fotos.length ? 'Pintura final' : null, e.certificados.length ? e.certificados.length + ' certificado' + (e.certificados.length > 1 ? 's' : '') : null].filter(Boolean).join(' · ') || 'Sin fotos todavía'}</div>
          </div>
          <div style={{ display: 'flex', gap: 3, flex: 'none' }}>{muestra.map((f, i) => <img key={i} src={f.url} alt={r.ot_numero + ' · Marca ' + r.marca} data-no-visor style={{ width: 40, height: 32, objectFit: 'cover', borderRadius: 4 }} />)}</div>
        </button>) })}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <span style={{ fontSize: 12, color: T.ts }}>En el protocolo:</span>
        {candidatos.length ? <select value={protoId} onChange={e => setProtoId(e.target.value)} style={{ padding: '7px 9px', border: '1px solid ' + T.line, borderRadius: 8, fontSize: 12.5, fontFamily: 'inherit' }}>{candidatos.map(p => <option key={p.id} value={p.id}>{p.tipo === 'PIG' ? 'Inicio de granalla' : 'Granallado y pintura'} · {p.docNro || 'sin número'}{(p.marcas || []).length ? ' · ' + p.marcas.join(', ') : ''}</option>)}</select>
          : <span style={{ fontSize: 12, color: T.r }}>Primero crea el protocolo con los botones de arriba (+ PGP o + PIG) y vuelve a «Cargar registro».</span>}
        <div style={{ flex: 1 }} />
        <button type="button" onClick={() => setAbrir(false)} style={{ background: '#fff', border: '1px solid ' + T.line, borderRadius: 8, padding: '7px 12px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5 }}>Cancelar</button>
        <button type="button" disabled={!sel || !candidatos.length} onClick={aplicar} style={{ background: T.g, color: '#fff', border: 'none', borderRadius: 8, padding: '7px 12px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, opacity: sel && candidatos.length ? 1 : .5 }}>Cargar fotos{sel ? ' de ' + (regs.find(r => r.id === sel) || {}).marca : ''}</button>
      </div>
      {msg && <div style={{ color: T.r, fontSize: 12, marginTop: 6 }}>{msg}</div>}
    </div>)}
  </div>)
}
