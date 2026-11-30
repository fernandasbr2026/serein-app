// Módulo Avance de Obra · pantalla que abre el cliente desde el enlace de
// invitación (E3): muestra su obra, le pide crear la contraseña y lo deja
// dentro del portal. El enlace sirve una sola vez y vence a los 7 días: la
// función de servidor es la que lo valida; aquí solo se muestra el resultado.
import React, { useEffect, useState } from 'react'
import { supabase } from '../supabase.js'
import { SEREIN } from '../theme-serein.js'
import LogoSerein from '../LogoSerein.jsx'
import * as api from './api.js'

const S = SEREIN
const inp = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', border: '1px solid ' + S.line, borderRadius: 10, fontSize: 14, background: '#fff', outline: 'none', fontFamily: S.fontBody }

export default function AceptarInvitacion({ token, onListo }) {
  const [info, setInfo] = useState(null) // respuesta de 'ver'
  const [err, setErr] = useState('')
  const [nombre, setNombre] = useState('')
  const [p1, setP1] = useState(''); const [p2, setP2] = useState('')
  const [trab, setTrab] = useState(false)
  const [hecho, setHecho] = useState(null) // respuesta de 'aceptar'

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
    <div style={{ minHeight: 'var(--alto-pantalla, 100vh)', background: 'radial-gradient(760px 460px at 88% -8%, rgba(247,119,22,.18), transparent 66%), radial-gradient(640px 420px at -8% 112%, rgba(247,119,22,.11), transparent 62%), #F5F6F8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: S.fontBody, padding: 20, color: S.text }}>
      <div style={{ width: '100%', maxWidth: 440 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 22 }}>
          <LogoSerein alto={54} />
          <p style={{ color: S.textFaint, fontSize: 11.5, margin: '14px 0 0', letterSpacing: 1.5, fontWeight: 600 }}>PORTAL DE AVANCE DE OBRA</p>
        </div>
        <div style={{ background: '#fff', border: '1px solid ' + S.line, borderRadius: 18, padding: 28, boxShadow: '0 1px 2px rgba(16,19,21,.04), 0 24px 48px -24px rgba(120,45,0,.28)' }}>
          {!info && !err && <div style={{ color: S.textSoft, fontSize: 13 }}>Revisando tu invitación…</div>}
          {info && info.ot && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11, letterSpacing: '.08em', color: S.textSoft, fontWeight: 700 }}>TU OBRA</div>
              <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 19, lineHeight: 1.2 }}><span style={{ color: S.orange }}>{info.ot.codigo}</span> · {info.ot.nombre}</div>
              {info.ot.cliente && <div style={{ fontSize: 12.5, color: S.textSoft }}>{info.ot.cliente}</div>}
            </div>
          )}
          {info && !vigente && !hecho && (
            <div style={{ background: S.redSoft, color: S.red, padding: '10px 12px', borderRadius: 8, fontSize: 13, lineHeight: 1.5 }}>
              {estado === 'usada' ? 'Este enlace ya se usó. Entra con tu correo o usuario y tu contraseña.' : estado === 'vencida' ? 'Este enlace venció (dura 7 días). Pide a SEREIN que te reenvíe la invitación.' : 'Esta invitación fue revocada por SEREIN.'}
              <div style={{ marginTop: 10 }}><button onClick={onListo} style={{ background: S.orange, color: '#fff', border: 0, borderRadius: 8, padding: '9px 14px', fontWeight: 700, cursor: 'pointer' }}>Ir a la pantalla de entrada</button></div>
            </div>
          )}
          {info && vigente && !hecho && (
            <>
              <div style={{ fontFamily: S.fontDisplay, fontWeight: 800, fontSize: 16 }}>Crea tu contraseña</div>
              <div style={{ fontSize: 12.5, color: S.textSoft, marginTop: 4, lineHeight: 1.5 }}>Con ella entrarás a tu obra en app.sereinspa.com{info.correo ? <> usando tu correo <b>{info.correo}</b></> : ''}. El enlace sirve una sola vez.</div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: S.textSoft, marginTop: 14 }}>Tu nombre</label>
              <input value={nombre} onChange={e => setNombre(e.target.value)} style={{ ...inp, marginTop: 6 }} placeholder="Nombre y apellido" autoComplete="name" />
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: S.textSoft, marginTop: 12 }}>Contraseña (mínimo 8 caracteres)</label>
              <input type="password" value={p1} onChange={e => setP1(e.target.value)} style={{ ...inp, marginTop: 6 }} autoComplete="new-password" />
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: S.textSoft, marginTop: 12 }}>Repite la contraseña</label>
              <input type="password" value={p2} onChange={e => setP2(e.target.value)} onKeyDown={e => e.key === 'Enter' && aceptar()} style={{ ...inp, marginTop: 6 }} autoComplete="new-password" />
              {err && <div style={{ color: S.red, fontSize: 13, marginTop: 10, lineHeight: 1.4 }}>{err}</div>}
              <button disabled={trab} onClick={aceptar} style={{ marginTop: 16, width: '100%', background: S.orange, color: '#fff', border: 0, borderRadius: 10, padding: 12, fontWeight: 700, fontSize: 14, cursor: 'pointer', opacity: trab ? .7 : 1 }}>{trab ? 'Creando tu acceso…' : 'Entrar a mi obra'}</button>
            </>
          )}
          {hecho && (
            <div style={{ fontSize: 13, lineHeight: 1.6 }}>
              <div style={{ background: S.greenSoft, color: S.green, padding: '10px 12px', borderRadius: 8 }}>{hecho.mensaje} Tu usuario es <b>{hecho.usuario}</b>.</div>
              {err && <div style={{ color: S.red, marginTop: 10 }}>{err}</div>}
              <div style={{ marginTop: 12 }}><button onClick={onListo} style={{ background: S.orange, color: '#fff', border: 0, borderRadius: 8, padding: '9px 14px', fontWeight: 700, cursor: 'pointer' }}>Ir a la pantalla de entrada</button></div>
            </div>
          )}
          {!info && err && <div style={{ color: S.red, fontSize: 13 }}>{err}<div style={{ marginTop: 10 }}><button onClick={onListo} style={{ background: S.orange, color: '#fff', border: 0, borderRadius: 8, padding: '9px 14px', fontWeight: 700, cursor: 'pointer' }}>Ir a la pantalla de entrada</button></div></div>}
        </div>
        <p style={{ textAlign: 'center', color: S.textFaint, fontSize: 11.5, marginTop: 14 }}>SEREIN Group · Si el enlace no funciona, escríbenos y te lo reenviamos.</p>
      </div>
    </div>
  )
}
