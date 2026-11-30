// Módulo Avance de Obra · pantalla que abre el cliente desde el enlace de
// invitación (E3): muestra su obra, le pide crear la contraseña y lo deja
// dentro del portal. El enlace sirve una sola vez y vence a los 7 días: la
// función de servidor es la que lo valida; aquí solo se muestra el resultado.
import React, { useEffect, useState } from 'react'
import { supabase } from '../supabase.js'
import * as api from './api.js'
import { S, EstilosMaqueta, useFuentesMaqueta } from './ui.jsx'

const inp = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', border: '1px solid ' + S.line, fontSize: 14, background: S.panel2, color: S.text, outline: 'none', fontFamily: S.fontMono }

export default function AceptarInvitacion({ token, onListo }) {
  const [info, setInfo] = useState(null) // respuesta de 'ver'
  const [err, setErr] = useState('')
  const [nombre, setNombre] = useState('')
  const [p1, setP1] = useState(''); const [p2, setP2] = useState('')
  const [trab, setTrab] = useState(false)
  const [hecho, setHecho] = useState(null) // respuesta de 'aceptar'
  useFuentesMaqueta()

  useEffect(() => {
    let vivo = true
    api.verInvitacion(token).then(r => { if (!vivo) return; setInfo(r); setNombre(r.nombre || '') }).catch(e => vivo && setErr(api.errorLegible(e)))
    return () => { vivo = false }
  }, [token])

  const aceptar = async () => {
    setErr('')
    if (p1.length < 8) { setErr('La contraseña debe tener al menos 8 caracteres.'); return }
    if (p1 !== p2) { setErr('Las dos contraseñas no coinciden.'); return }
    setTrab(true)
    try {
      const r = await api.aceptarInvitacion(token, p1, nombre.trim() || null)
      setHecho(r)
      // Entra de inmediato con la contraseña que acaba de elegir (si la cuenta ya existía, con la suya de siempre).
      const { error } = await supabase.auth.signInWithPassword({ email: r.email, password: p1 })
      if (error) { if (r.existente) setErr('Tu cuenta ya existía: entra con tu contraseña de siempre usando ' + r.usuario + '.'); else setErr('El acceso quedó creado pero no pude iniciar sesión: ' + error.message) ; return }
      onListo && onListo()
    } catch (e) { setErr(api.errorLegible(e)) } finally { setTrab(false) }
  }

  const estado = info?.estado
  const vigente = estado === 'vigente'
  return (
    <div className="av-raiz" style={{ minHeight: 'var(--alto-pantalla, 100vh)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: S.fontBody, padding: 20, color: S.text }}>
      <EstilosMaqueta />
      <div style={{ width: '100%', maxWidth: 460 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 22 }}>
          <svg width="46" height="46" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" fill="#3C3C3B" /><path d="M7 7l8 8-8 8" fill="none" stroke="#E87722" strokeWidth="3.2" /><path d="M14 7l8 8-8 8" fill="none" stroke="#F2EFEA" strokeWidth="3.2" /></svg>
          <p style={{ color: S.textFaint, fontSize: 10.5, margin: '14px 0 0', letterSpacing: '.2em', fontWeight: 600, fontFamily: S.fontMono }}>SEREIN · PORTAL DE AVANCE DE OBRA</p>
        </div>
        <div className="av-vista" style={{ background: S.panel, border: '1px solid ' + S.orange, padding: 28, boxShadow: S.shadowMd }}>
          {!info && !err && <div style={{ color: S.textSoft, fontSize: 13 }}>Revisando tu invitación…</div>}
          {info && info.ot && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 9.5, letterSpacing: '.2em', color: S.textFaint, fontWeight: 600, fontFamily: S.fontDisplay }}>TU OBRA</div>
              <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 21, lineHeight: 1.15, letterSpacing: '.04em', textTransform: 'uppercase' }}><span style={{ color: S.orange }}>{info.ot.codigo}</span> · {info.ot.nombre}</div>
              {info.ot.cliente && <div style={{ fontSize: 12.5, color: S.textSoft }}>{info.ot.cliente}</div>}
            </div>
          )}
          {info && !vigente && !hecho && (
            <div style={{ background: S.redSoft, color: S.red, padding: '10px 12px', borderLeft: '2px solid ' + S.red, fontSize: 13, lineHeight: 1.5 }}>
              {estado === 'usada' ? 'Este enlace ya se usó. Entra con tu correo o usuario y tu contraseña.' : estado === 'vencida' ? 'Este enlace venció (dura 7 días). Pide a SEREIN que te reenvíe la invitación.' : 'Esta invitación fue revocada por SEREIN.'}
              <div style={{ marginTop: 10 }}><button onClick={onListo} style={{ background: S.orange, color: S.onOrange, border: 0, padding: '9px 14px', fontWeight: 700, cursor: 'pointer', fontFamily: S.fontDisplay, letterSpacing: '.14em', textTransform: 'uppercase', fontSize: 11 }}>Ir a la pantalla de entrada</button></div>
            </div>
          )}
          {info && vigente && !hecho && (
            <>
              <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 18, letterSpacing: '.06em', textTransform: 'uppercase' }}>Crea tu <span style={{ color: S.orange }}>contraseña</span></div>
              <div style={{ fontSize: 12.5, color: S.textSoft, marginTop: 4, lineHeight: 1.5 }}>Con ella entrarás a tu obra en app.sereinspa.com{info.correo ? <> usando tu correo <b>{info.correo}</b></> : ''}. El enlace sirve una sola vez.</div>
              <label style={{ display: 'block', fontSize: 9.5, fontWeight: 600, color: S.textFaint, marginTop: 14, letterSpacing: '.2em', fontFamily: S.fontDisplay }}>TU NOMBRE</label>
              <input value={nombre} onChange={e => setNombre(e.target.value)} style={{ ...inp, marginTop: 6 }} placeholder="Nombre y apellido" autoComplete="name" />
              <label style={{ display: 'block', fontSize: 9.5, fontWeight: 600, color: S.textFaint, marginTop: 12, letterSpacing: '.2em', fontFamily: S.fontDisplay }}>CONTRASEÑA (MÍNIMO 8 CARACTERES)</label>
              <input type="password" value={p1} onChange={e => setP1(e.target.value)} style={{ ...inp, marginTop: 6 }} autoComplete="new-password" />
              <label style={{ display: 'block', fontSize: 9.5, fontWeight: 600, color: S.textFaint, marginTop: 12, letterSpacing: '.2em', fontFamily: S.fontDisplay }}>REPITE LA CONTRASEÑA</label>
              <input type="password" value={p2} onChange={e => setP2(e.target.value)} onKeyDown={e => e.key === 'Enter' && aceptar()} style={{ ...inp, marginTop: 6 }} autoComplete="new-password" />
              {err && <div style={{ color: S.red, fontSize: 13, marginTop: 10, lineHeight: 1.4 }}>{err}</div>}
              <button disabled={trab} onClick={aceptar} style={{ marginTop: 16, width: '100%', background: S.orange, color: S.onOrange, border: 0, padding: 12, fontWeight: 700, fontSize: 12, cursor: 'pointer', opacity: trab ? .7 : 1, fontFamily: S.fontDisplay, letterSpacing: '.14em', textTransform: 'uppercase' }}>{trab ? 'Creando tu acceso…' : 'Entrar a mi obra'}</button>
            </>
          )}
          {hecho && (
            <div style={{ fontSize: 13, lineHeight: 1.6 }}>
              <div style={{ background: S.greenSoft, color: S.green, padding: '10px 12px', borderLeft: '2px solid ' + S.green }}>{hecho.mensaje} Tu usuario es <b>{hecho.usuario}</b>.</div>
              {err && <div style={{ color: S.red, marginTop: 10 }}>{err}</div>}
              <div style={{ marginTop: 12 }}><button onClick={onListo} style={{ background: S.orange, color: S.onOrange, border: 0, padding: '9px 14px', fontWeight: 700, cursor: 'pointer', fontFamily: S.fontDisplay, letterSpacing: '.14em', textTransform: 'uppercase', fontSize: 11 }}>Ir a la pantalla de entrada</button></div>
            </div>
          )}
          {!info && err && <div style={{ color: S.red, fontSize: 13 }}>{err}<div style={{ marginTop: 10 }}><button onClick={onListo} style={{ background: S.orange, color: S.onOrange, border: 0, padding: '9px 14px', fontWeight: 700, cursor: 'pointer', fontFamily: S.fontDisplay, letterSpacing: '.14em', textTransform: 'uppercase', fontSize: 11 }}>Ir a la pantalla de entrada</button></div></div>}
        </div>
        <p style={{ textAlign: 'center', color: S.textFaint, fontSize: 11, marginTop: 14, fontFamily: S.fontMono }}>SEREIN Group · Si el enlace no funciona, escríbenos y te lo reenviamos.</p>
      </div>
    </div>
  )
}
