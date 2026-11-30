// Portal del cliente del Módulo Avance de Obra (perfil tipo 'cliente').
// App COMPLETAMENTE APARTE del resto del ERP, mismo criterio que
// SubcontratoApp.jsx y TallerExternoApp.jsx: nunca importa Dashboard.jsx ni
// nada que dependa de sync.js/app_state. Solo lee el esquema `avance`, y las
// políticas de la base ya le entregan únicamente las OT publicadas en las que
// es miembro, sin nada marcado como interno.
import React, { useState, useEffect } from 'react'
import { LogOut, MessageSquare } from 'lucide-react'
import { S as SEREIN, EstilosMaqueta, useFuentesMaqueta } from './avance/ui.jsx'
import VistaCliente from './avance/VistaCliente.jsx'
import ChatMaestro from './avance/ChatMaestro.jsx'
import { listarOts, cargarOT, responderAprobacion, errorLegible, miMembresia, claveCambiada, enviarAlertasCorreo } from './avance/api.js'
import { supabase } from './supabase.js'
import { resumenOT } from './avance/calc.js'

export default function ClienteObraApp({ perfil, email, onLogout, userId }) {
  const [ots, setOts] = useState([])
  const [otId, setOtId] = useState('')
  const [chat, setChat] = useState(false)
  const [datos, setDatos] = useState(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [debeCambiar, setDebeCambiar] = useState(false)
  const [p1, setP1] = useState(''); const [p2, setP2] = useState(''); const [errClave, setErrClave] = useState(''); const [cambiando, setCambiando] = useState(false)

  useFuentesMaqueta()
  useEffect(() => { miMembresia().then(ms => setDebeCambiar(ms.some(m => m.debe_cambiar_clave))).catch(() => {}) }, [])
  const cambiarClave = async () => {
    setErrClave('')
    if (p1.length < 8) { setErrClave('La clave nueva debe tener al menos 8 caracteres.'); return }
    if (p1 !== p2) { setErrClave('Las dos claves no coinciden.'); return }
    setCambiando(true)
    try { const { error: e1 } = await supabase.auth.updateUser({ password: p1 }); if (e1) throw e1; await claveCambiada(); setDebeCambiar(false); setP1(''); setP2('') }
    catch (e) { setErrClave(e.message || String(e)) } finally { setCambiando(false) }
  }

  useEffect(() => {
    let vivo = true
    listarOts().then(rows => { if (!vivo) return; setOts(rows); if (rows.length === 1) setOtId(rows[0].id) })
      .catch(e => vivo && setError(errorLegible(e))).finally(() => vivo && setCargando(false))
    return () => { vivo = false }
  }, [])

  const recargar = () => { if (!otId) { setDatos(null); return } cargarOT(otId).then(setDatos).catch(e => setError(errorLegible(e))) }
  useEffect(() => { recargar() }, [otId]) // eslint-disable-line react-hooks/exhaustive-deps

  const responder = async (aprobacionId, accion, comentario) => {
    await responderAprobacion(aprobacionId, userId, accion, comentario)
    recargar()
    // R6: comentario o rechazo ⇒ correo inmediato a Gerencia de Proyectos (la alerta la crea la base; aquí solo se dispara el envío).
    if (accion !== 'ok') enviarAlertasCorreo().catch(() => {})
  }

  const resumen = datos && datos.ot ? resumenOT(datos) : null
  return (
    <div className="av-raiz" style={{ minHeight: '100vh', fontFamily: SEREIN.fontBody, color: SEREIN.text }}>
      <EstilosMaqueta />
      <div style={{ background: '#0B0B0Af2', borderBottom: '1px solid ' + SEREIN.line, padding: '12px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, position: 'sticky', top: 0, zIndex: 20, backdropFilter: 'blur(8px)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" fill="#3C3C3B" /><path d="M7 7l8 8-8 8" fill="none" stroke="#E87722" strokeWidth="3.2" /><path d="M14 7l8 8-8 8" fill="none" stroke="#F2EFEA" strokeWidth="3.2" /></svg>
          <div>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 800, fontSize: 17, letterSpacing: '.18em' }}>SEREIN</div>
            <div style={{ fontSize: 10, color: SEREIN.textFaint, fontFamily: SEREIN.fontMono, letterSpacing: '.2em' }}>PORTAL DE TU OBRA · {String(perfil.nombre || email).toUpperCase()}</div>
          </div>
        </div>
        <button onClick={onLogout} style={{ background: 'none', border: '1px solid ' + SEREIN.line, color: SEREIN.textSoft, padding: '7px 12px', cursor: 'pointer', fontSize: 11, fontFamily: SEREIN.fontDisplay, letterSpacing: '.14em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6 }}><LogOut size={14} /> Salir</button>
      </div>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '20px 16px' }}>
        {error && <div style={{ background: SEREIN.redSoft, color: SEREIN.red, padding: '10px 14px', borderLeft: '2px solid ' + SEREIN.red, fontSize: 13, marginBottom: 16 }}>{error}</div>}
        {debeCambiar ? (
          <div style={{ background: SEREIN.panel, border: '1px solid ' + SEREIN.orange, padding: 22, maxWidth: 440, margin: '0 auto', boxShadow: SEREIN.shadowMd }}>
            <div style={{ fontFamily: SEREIN.fontDisplay, fontWeight: 800, fontSize: 18, letterSpacing: '.06em', textTransform: 'uppercase' }}>Crea tu <span style={{ color: SEREIN.orange }}>clave personal</span></div>
            <div style={{ fontSize: 12.5, color: SEREIN.textSoft, marginTop: 4 }}>Entraste con la clave inicial que te entregó SEREIN. Por seguridad, elige una clave propia antes de continuar.</div>
            <input type="password" value={p1} onChange={e => setP1(e.target.value)} placeholder="Clave nueva (mínimo 8 caracteres)" autoComplete="new-password" style={{ width: '100%', boxSizing: 'border-box', border: '1px solid ' + SEREIN.line, padding: 10, fontSize: 13, marginTop: 12, background: SEREIN.panel2, color: SEREIN.text, fontFamily: SEREIN.fontMono }} />
            <input type="password" value={p2} onChange={e => setP2(e.target.value)} placeholder="Repite la clave" autoComplete="new-password" style={{ width: '100%', boxSizing: 'border-box', border: '1px solid ' + SEREIN.line, padding: 10, fontSize: 13, marginTop: 8, background: SEREIN.panel2, color: SEREIN.text, fontFamily: SEREIN.fontMono }} />
            {errClave && <div style={{ color: SEREIN.red, fontSize: 12, marginTop: 6 }}>{errClave}</div>}
            <button disabled={cambiando} onClick={cambiarClave} style={{ marginTop: 12, width: '100%', background: SEREIN.orange, color: SEREIN.onOrange, border: 0, padding: 11, fontWeight: 700, cursor: 'pointer', fontFamily: SEREIN.fontDisplay, letterSpacing: '.14em', textTransform: 'uppercase', fontSize: 12 }}>{cambiando ? 'Guardando…' : 'Guardar clave y entrar'}</button>
          </div>
        ) : cargando ? <div style={{ color: SEREIN.textFaint, fontSize: 13 }}>Cargando…</div>
          : !ots.length ? <div style={{ background: SEREIN.panel, border: '1px solid ' + SEREIN.line, padding: 16, fontSize: 13, color: SEREIN.textSoft }}>Todavía no hay ninguna obra publicada para tu cuenta. Si crees que es un error, escríbenos a SEREIN.</div>
          : (
            <>
              {ots.length > 1 && (
                <select value={otId} onChange={e => setOtId(e.target.value)} style={{ border: '1px solid ' + SEREIN.line, padding: '8px 10px', fontSize: 13, minWidth: 260, marginBottom: 14, background: SEREIN.panel2, color: SEREIN.text, fontFamily: SEREIN.fontMono }}>
                  <option value="">Elegir obra…</option>
                  {ots.map(o => <option key={o.id} value={o.id}>{o.codigo} · {o.nombre}</option>)}
                </select>
              )}
              {datos && datos.ot && <VistaCliente datos={datos} resumen={resumen} modo="cliente" onResponder={responder} usuario={perfil.nombre || email} />}
              {datos && datos.ot && !chat && (
                <button onClick={() => setChat(true)} title="Pregunta sobre tu obra" style={{ position: 'fixed', right: 18, bottom: 18, background: SEREIN.orange, color: SEREIN.onOrange, border: 0, padding: '12px 18px', fontWeight: 700, fontSize: 11.5, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 0 24px #E8772266', zIndex: 800, fontFamily: SEREIN.fontDisplay, letterSpacing: '.14em', textTransform: 'uppercase' }}><MessageSquare size={16} /> Pregunta sobre tu obra</button>
              )}
              {chat && datos && datos.ot && <ChatMaestro otId={datos.ot.id} otCodigo={datos.ot.codigo} modo="cliente" resumen={resumen} onCerrar={() => setChat(false)} />}
            </>
          )}
      </div>
    </div>
  )
}
