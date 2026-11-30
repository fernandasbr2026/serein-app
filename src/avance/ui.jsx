// Módulo Avance de Obra · piezas visuales compartidas (vista interna y
// cliente) con el TEMA DE LA MAQUETA de Gerencia de Proyectos (sección 4 del
// documento de conformidad, 2026-11-30): tema único oscuro dentro de la
// pantalla del módulo (el resto del ERP no cambia), paneles con esquinas
// marcadas y título en mayúsculas pequeñas, tipografías Oxanium (títulos y
// cifras), IBM Plex Sans Condensed (texto) y JetBrains Mono (datos, fechas y
// códigos), color por proceso igual en cadena, tablas y 3D, y animaciones de
// entrada (las cifras cuentan hasta su valor, la curva se dibuja, las filas
// entran en secuencia; todo se apaga con prefers-reduced-motion).
import React, { useEffect, useRef, useState } from 'react'

// Tokens de la maqueta (variables CSS de su <style>), con los nombres que ya
// usaba el módulo para no reescribir cada pantalla.
export const S = {
  bg: '#0B0B0A', panel: '#151413', panel2: '#100F0E', paper: '#151413', fog: '#100F0E', fog2: '#22211F',
  line: '#2E2D2B', lineSoft: '#22211F',
  text: '#F2EFEA', textSoft: '#A9A49B', textFaint: '#6B675F',
  orange: '#E87722', orangeDark: '#E87722', orangeSoft: '#2A1A0E', onOrange: '#1A0C02',
  ink: '#3C3C3B', steel: '#3C3C3B', plan: '#C9CFD3',
  amber: '#FFD23F', amberSoft: '#2A2410',
  red: '#FF5A4E', redSoft: '#2A1412',
  green: '#46EFA0', greenSoft: '#0F2A1E',
  blue: '#7DD3FC', blueSoft: '#0F2230',
  radius: 2, radiusSm: 2, radiusPill: 2,
  shadow: 'none', shadowMd: '0 20px 70px #000c, 0 0 34px #E8772230',
  fontDisplay: "'Oxanium', 'Eurostile', 'Arial Narrow', sans-serif",
  fontBody: "'IBM Plex Sans Condensed', 'Arial Narrow', Arial, sans-serif",
  fontMono: "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace",
}
// Color por proceso (sección 4): ING PER SUM COR ARM SOL PIN MON INT TER.
export const COLOR_PROC = { ING: '#94A3B8', PER: '#A78BFA', SUM: '#2F6BFF', COR: '#7DD3FC', ARM: '#FDE047', SOL: '#E87722', PIN: '#0FB5A6', MON: '#A3E635', INT: '#FB7185', TER: '#FFFFFF' }
export const PENDIENTE_3D = '#2A2826'
// Un color por partida contractual (EDP, informes): se mantiene por compatibilidad.
export const COLOR_PARTIDA = { prov: '#E87722', mon: '#A3E635', pin: '#0FB5A6', int: '#FB7185', ter: '#FFFFFF' }
export const COLOR_PARTIDA_SUAVE = { prov: '#2A1A0E', mon: '#1C2A0E', pin: '#0E2624', int: '#2A1418', ter: '#2A2A2A' }
export const colorProceso = p => COLOR_PROC[p?.codigo] || COLOR_PARTIDA[p?.partida] || S.orange

// Fuentes de la maqueta (Google Fonts): se cargan una sola vez al abrir el módulo.
const FUENTES = 'https://fonts.googleapis.com/css2?family=Oxanium:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;700&family=IBM+Plex+Sans+Condensed:wght@400;500;600&display=swap'
export function useFuentesMaqueta() {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById('avance-fuentes')) return
    const l = document.createElement('link'); l.id = 'avance-fuentes'; l.rel = 'stylesheet'; l.href = FUENTES; document.head.appendChild(l)
  }, [])
}
// Estilos globales del tema (animaciones y retícula). Se insertan una vez.
export const CSS_MAQUETA = `
@keyframes av-boot{from{opacity:0;transform:translateY(8px) scale(.992);filter:blur(6px)}to{opacity:1;transform:none;filter:none}}
@keyframes av-fila{from{opacity:0;transform:translateX(-6px)}to{opacity:1;transform:none}}
@keyframes av-trazo{to{stroke-dashoffset:0}}
@keyframes av-sube{from{transform:scaleY(.001)}to{transform:scaleY(1)}}
@keyframes av-blink{50%{opacity:.35}}
@keyframes av-scan{from{left:-22%}to{left:100%}}
.av-vista{animation:av-boot .5s ease-out}
.av-fila{animation:av-fila .35s ease-out both}
.av-trazo{stroke-dasharray:2000;stroke-dashoffset:2000;animation:av-trazo 1.6s cubic-bezier(.2,.8,.2,1) forwards}
.av-sube{transform-origin:bottom;animation:av-sube 1.4s cubic-bezier(.2,.8,.2,1) both}
.av-panel{position:relative;background:${S.panel};border:1px solid ${S.line};min-width:0;transition:border-color .25s;
  background-image:linear-gradient(${S.orange},${S.orange}),linear-gradient(${S.orange},${S.orange}),linear-gradient(${S.orange},${S.orange}),linear-gradient(${S.orange},${S.orange}),linear-gradient(${S.orange},${S.orange}),linear-gradient(${S.orange},${S.orange}),linear-gradient(${S.orange},${S.orange}),linear-gradient(${S.orange},${S.orange});
  background-size:14px 1.5px,1.5px 14px,14px 1.5px,1.5px 14px,14px 1.5px,1.5px 14px,14px 1.5px,1.5px 14px;
  background-position:-1px -1px,-1px -1px,calc(100% + 1px) -1px,calc(100% + 1px) -1px,-1px calc(100% + 1px),-1px calc(100% + 1px),calc(100% + 1px) calc(100% + 1px),calc(100% + 1px) calc(100% + 1px);
  background-repeat:no-repeat}
.av-panel:hover{border-color:#6E3A12}
.av-panel::after{content:"";position:absolute;top:-1px;right:-1px;width:18px;height:18px;pointer-events:none;background:linear-gradient(225deg,${S.bg} 45%,${S.orange} 45% 53%,transparent 53%)}
.av-raiz{background:${S.bg};color:${S.text};color-scheme:dark;
  background-image:radial-gradient(1200px 600px at 70% -10%,#E8772218,transparent 60%),linear-gradient(#2A282433 1px,transparent 1px),linear-gradient(90deg,#2A282433 1px,transparent 1px);
  background-size:auto,32px 32px,32px 32px}
.av-raiz input,.av-raiz select,.av-raiz textarea{color-scheme:dark}
.av-raiz select option{background:${S.panel2};color:${S.text}}
.av-raiz ::placeholder{color:${S.textFaint}}
.av-raiz input[type=date]::-webkit-calendar-picker-indicator{filter:invert(.8)}
.av-raiz input[type=checkbox]{accent-color:${S.orange}}
.av-raiz a{color:${S.orange}}
.av-raiz ::-webkit-scrollbar{height:8px;width:8px}.av-raiz ::-webkit-scrollbar-thumb{background:${S.line}}
.av-enlace{display:inline-flex;align-items:center;gap:7px;color:${S.green}}
.av-enlace i{width:7px;height:7px;border-radius:50%;background:${S.green};box-shadow:0 0 8px ${S.green};animation:av-blink 1.6s infinite}
.av-tabs{position:relative}
.av-tabs::after{content:"";position:absolute;left:0;bottom:-2px;height:1px;width:22%;background:linear-gradient(90deg,transparent,${S.orange},transparent);animation:av-scan 7s linear infinite;pointer-events:none}
@media (prefers-reduced-motion: reduce){.av-raiz *{animation:none!important;transition:none!important}.av-trazo{stroke-dashoffset:0}.av-sube{transform:none}}
`
export const EstilosMaqueta = () => <style>{CSS_MAQUETA}</style>

// Cifra que cuenta hasta su valor al aparecer (1,3 s, ease-out cúbico), como el countUp de la maqueta.
export function useContador(valor, { duracion = 1300, decimales = 0 } = {}) {
  const [v, setV] = useState(0)
  const prev = useRef(null)
  useEffect(() => {
    const n = Number(valor); if (!Number.isFinite(n)) { setV(valor); return }
    const rm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (rm || prev.current === n) { setV(n); prev.current = n; return }
    const desde = Number.isFinite(prev.current) ? prev.current : 0, t0 = performance.now(); let raf = 0
    const paso = t => { const k = Math.min(1, (t - t0) / duracion), e = 1 - Math.pow(1 - k, 3); setV(desde + (n - desde) * e); if (k < 1) raf = requestAnimationFrame(paso); else prev.current = n }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [valor, duracion])
  return Number.isFinite(Number(valor)) ? Number(v.toFixed(decimales)) : valor
}
// Texto "15,5 %" / "$89,3 MM" / "48 / 133" animado: separa el primer número y lo cuenta.
export function Cifra({ texto, style }) {
  const m = String(texto ?? '').match(/^([^0-9-]*)(-?[\d.]+(?:,\d+)?)(.*)$/)
  const num = m ? Number(m[2].replace(/\./g, '').replace(',', '.')) : NaN
  const dec = m && m[2].includes(',') ? m[2].split(',')[1].length : 0
  const v = useContador(Number.isFinite(num) ? num : 0, { decimales: dec })
  if (!m || !Number.isFinite(num)) return <span style={style}>{texto}</span>
  return <span style={style}>{m[1]}{v.toLocaleString('es-CL', { minimumFractionDigits: dec, maximumFractionDigits: dec })}{m[3]}</span>
}

export const Card = ({ title, right, children, style, pad = true }) => (
  <div className="av-panel" style={{ borderRadius: S.radius, ...style }}>
    {(title || right) && (
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, padding: '12px 16px 10px', borderBottom: '1px solid ' + S.lineSoft, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontFamily: S.fontDisplay, fontSize: 12, textTransform: 'uppercase', letterSpacing: '.2em', fontWeight: 700, color: S.text, display: 'flex', alignItems: 'center', gap: 9 }}><i style={{ width: 6, height: 6, background: S.orange, boxShadow: '0 0 8px ' + S.orange, flex: 'none' }} />{title}</h3>
        <div style={{ fontSize: 11, color: S.textFaint, display: 'flex', gap: 8, alignItems: 'center', fontFamily: S.fontMono, letterSpacing: '.04em', flexWrap: 'wrap' }}>{right}</div>
      </div>
    )}
    <div style={pad ? { padding: '12px 16px 14px' } : null}>{children}</div>
  </div>
)
export const Eyebrow = ({ children, style }) => <div style={{ fontSize: 9.5, letterSpacing: '.18em', textTransform: 'uppercase', color: S.textFaint, fontWeight: 600, fontFamily: S.fontDisplay, ...style }}>{children}</div>
export const Pill = ({ tono = 'gris', children, style }) => {
  const t = { verde: [S.greenSoft, S.green, '#46EFA055'], naranja: [S.orangeSoft, S.orange, '#E8772255'], gris: ['transparent', S.textFaint, '#3A3834'], azul: [S.blueSoft, S.blue, '#7DD3FC55'], rojo: [S.redSoft, S.red, '#FF5A4E66'], ambar: [S.amberSoft, S.amber, '#FFD23F55'] }[tono] || ['transparent', S.textFaint, '#3A3834']
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 8px', fontSize: 10.5, fontWeight: 600, whiteSpace: 'nowrap', background: t[0], color: t[1], border: '1px solid ' + t[2], fontFamily: S.fontMono, letterSpacing: '.04em', ...style }}>{children}</span>
}
export const Btn = ({ tipo, children, style, ...p }) => {
  const base = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 11, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', border: '1px solid ' + S.line, background: 'transparent', color: S.textSoft, cursor: p.disabled ? 'not-allowed' : 'pointer', opacity: p.disabled ? 0.5 : 1, fontFamily: S.fontDisplay, borderRadius: 0, whiteSpace: 'nowrap' }
  const v = tipo === 'p' ? { background: S.orange, borderColor: S.orange, color: S.onOrange } : tipo === 'g' ? { borderColor: S.orange, color: S.orange, background: S.orangeSoft } : tipo === 'ok' ? { borderColor: S.green, color: S.green } : tipo === 'no' ? { color: S.red, borderColor: '#FF5A4E66' } : tipo === 's' ? { padding: '4px 9px', fontSize: 10 } : {}
  return <button {...p} style={{ ...base, ...v, ...style }}>{children}</button>
}
export const inp = { border: '1px solid ' + S.line, borderRadius: 0, padding: '8px 10px', fontSize: 13, fontFamily: S.fontMono, background: S.panel2, color: S.text, width: '100%', boxSizing: 'border-box', outline: 'none' }
export const Campo = ({ label, children, style }) => <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, ...style }}><Eyebrow>{label}</Eyebrow>{children}</label>
export const Nota = ({ children, style }) => <div style={{ fontSize: 11, lineHeight: 1.55, color: S.textFaint, fontFamily: S.fontMono, ...style }}>{children}</div>
export const Aviso = ({ tono = 'rojo', children }) => {
  const c = tono === 'rojo' ? S.red : tono === 'verde' ? S.green : tono === 'naranja' ? S.amber : S.orange
  return <div style={{ borderLeft: '2px solid ' + c, background: tono === 'rojo' ? S.redSoft : tono === 'verde' ? S.greenSoft : S.amberSoft, color: c, padding: '9px 12px', fontSize: 12.5, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{children}</div>
}

// Interruptor sí/no (cuadrado, como .tg de la maqueta)
export const Switch = ({ on, onChange, title }) => (
  <span role="switch" aria-checked={!!on} title={title} onClick={() => onChange && onChange(!on)}
    style={{ display: 'inline-block', width: 34, height: 18, border: '1px solid ' + (on ? S.orange : S.line), background: S.panel2, position: 'relative', cursor: 'pointer', verticalAlign: 'middle', transition: 'border-color .2s' }}>
    <i style={{ position: 'absolute', top: 2, left: on ? 18 : 2, width: 12, height: 12, background: on ? S.orange : S.textFaint, boxShadow: on ? '0 0 8px ' + S.orange : 'none', transition: 'left .2s, background .2s' }} />
  </span>
)

// Luces de liberación INT / EXT (estado con color + texto, nunca solo color)
export const ESTADO_LIB = { ok: ['Liberado', S.green], run: ['En proceso', S.orange], pend: ['Pendiente', S.amber], blk: ['Bloqueado', S.red], na: ['No aplica', '#2E2C29'] }
export const Luz = ({ estado = 'pend', etiqueta }) => {
  const [t, c] = ESTADO_LIB[estado] || ESTADO_LIB.pend
  const apagada = estado === 'na' || !estado
  return <span title={etiqueta + ': ' + t} style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 3, fontSize: 8.5, color: S.textFaint, fontWeight: 600, letterSpacing: '.06em', fontFamily: S.fontMono }}>
    <i style={{ width: 9, height: 9, borderRadius: '50%', background: apagada ? '#2E2C29' : c, boxShadow: apagada ? 'none' : '0 0 8px ' + c, animation: estado === 'blk' ? 'av-blink 1s infinite' : 'none' }} />{etiqueta}
  </span>
}

// «Estanque» de un proceso: el relleno a rayas sube con el avance (animado);
// una marca clara señala dónde debería ir según el programa.
export const Estanque = ({ p, plan, color, alto = 120 }) => {
  const av = Math.max(0, Math.min(1, p.avance || 0))
  const pl = Math.max(0, Math.min(1, plan || 0))
  const id = 'rayas-' + p.codigo
  const h = (alto - 8) * av
  return (
    <svg width="46" height={alto} viewBox={`0 0 46 ${alto}`} style={{ display: 'block' }} role="img" aria-label={`${p.nombre}: ${Math.round(av * 100)} % real, ${Math.round(pl * 100)} % programado`}>
      <defs><pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="4" fill={color} /><rect y="4" width="6" height="2" fill={color} opacity=".35" /></pattern></defs>
      <rect x="10" y="4" width="26" height={alto - 8} fill={S.panel2} stroke="#3A3834" />
      <g className="av-sube" style={{ transformBox: 'fill-box' }}>
        <rect x="10" y={4 + (alto - 8) - h} width="26" height={h} fill={`url(#${id})`} style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      </g>
      {pl > 0 && <line x1="4" x2="42" y1={4 + (alto - 8) * (1 - pl)} y2={4 + (alto - 8) * (1 - pl)} stroke={S.plan} strokeWidth="2" style={{ filter: `drop-shadow(0 0 4px ${S.plan})` }} />}
    </svg>
  )
}

// Barras verticales (cifras)
export const Barras = ({ datos, color = S.orange, alto = 64, suave = false }) => {
  const max = Math.max(1e-9, ...datos.map(d => d.v))
  const w = 100 / datos.length
  return (
    <svg viewBox={`0 0 100 ${alto}`} width="100%" height={alto} preserveAspectRatio="none" style={{ display: 'block' }}>
      {datos.map((d, i) => { const h = Math.max(1.5, (d.v / max) * (alto - 4)); return <rect key={i} className="av-sube" style={{ animationDelay: (i * 60) + 'ms', transformBox: 'fill-box' }} x={i * w + w * 0.2} y={alto - h} width={w * 0.6} height={h} fill={d.color || color} opacity={suave && d.v === 0 ? .3 : 1}><title>{d.l}: {d.t || d.v}</title></rect> })}
    </svg>
  )
}
// Dona (plazo consumido)
export const Dona = ({ pct, color = S.orange, tam = 72, grosor = 9, texto }) => {
  const r = (tam - grosor) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, pct || 0))
  return (
    <svg width={tam} height={tam} viewBox={`0 0 ${tam} ${tam}`} role="img" aria-label={texto}>
      <circle cx={tam / 2} cy={tam / 2} r={r} fill="none" stroke={S.fog2} strokeWidth={grosor} />
      <circle cx={tam / 2} cy={tam / 2} r={r} fill="none" stroke={color} strokeWidth={grosor} strokeDasharray={`${c * v} ${c}`} transform={`rotate(-90 ${tam / 2} ${tam / 2})`} style={{ filter: `drop-shadow(0 0 5px ${color})`, transition: 'stroke-dasharray 1.6s cubic-bezier(.2,.8,.2,1)' }} />
      <text x="50%" y="52%" dominantBaseline="middle" textAnchor="middle" fontFamily={S.fontDisplay} fontWeight="800" fontSize={tam * 0.22} fill={S.text}>{texto}</text>
    </svg>
  )
}
// Curva plan (gris claro) vs real (naranja con brillo) en el tiempo; la real se dibuja de izquierda a derecha.
export const Curva = ({ puntos, alto = 110 }) => {
  if (!puntos || !puntos.length) return null
  const W = 600, H = alto, px = x => x * W, py = y => H - 4 - y * (H - 10)
  const linea = k => puntos.filter(p => p[k] != null).map((p, i) => (i ? 'L' : 'M') + px(p.x).toFixed(1) + ' ' + py(p[k]).toFixed(1)).join(' ')
  const reales = puntos.filter(p => p.real != null)
  const ult = reales[reales.length - 1]
  const area = reales.length ? linea('real') + ` L ${px(ult.x).toFixed(1)} ${py(0)} L ${px(reales[0].x).toFixed(1)} ${py(0)} Z` : ''
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block', background: `linear-gradient(to top, ${S.lineSoft} 1px, transparent 1px) 0 0 / 100% ${(H - 10) / 4}px` }}>
      <defs><linearGradient id="av-ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={S.orange} stopOpacity=".35" /><stop offset="1" stopColor={S.orange} stopOpacity="0" /></linearGradient></defs>
      <path d={linea('plan')} fill="none" stroke={S.plan} strokeWidth="1.6" opacity=".9" />
      {area && <path d={area} fill="url(#av-ga)" />}
      {reales.length > 0 && <path className="av-trazo" d={linea('real')} fill="none" stroke={S.orange} strokeWidth="2.4" style={{ filter: `drop-shadow(0 0 6px ${S.orange})` }} />}
      {ult && <><line x1={px(ult.x)} x2={px(ult.x)} y1="0" y2={H} stroke={S.textSoft} strokeDasharray="1 3" opacity=".7" /><circle cx={px(ult.x)} cy={py(ult.real)} r="4.5" fill={S.orange} style={{ filter: `drop-shadow(0 0 6px ${S.orange})` }} /></>}
    </svg>
  )
}

// Tarjeta de cifra (KPI) estilo .kv de la maqueta: etiqueta pequeña, cifra Oxanium grande que cuenta hasta su valor.
export const Kpi = ({ l, v, s, acento, oscuro, children, style }) => (
  <div className="av-panel" style={{ padding: '14px 16px', minWidth: 0, borderColor: acento ? S.orange : S.line, ...style }}>
    <div style={{ fontSize: 10.5, letterSpacing: '.18em', textTransform: 'uppercase', fontWeight: 600, color: S.textFaint, fontFamily: S.fontDisplay }}>{l}</div>
    <div style={{ fontFamily: S.fontDisplay, fontSize: 30, fontWeight: 800, marginTop: 6, lineHeight: 1.05, letterSpacing: '.02em', fontVariantNumeric: 'tabular-nums', color: acento ? S.orange : S.text, textShadow: acento ? '0 0 18px ' + S.orange + '88' : 'none' }}><Cifra texto={v} /></div>
    {s && <div style={{ fontSize: 11.5, marginTop: 4, color: S.textSoft, fontFamily: S.fontMono }}>{s}</div>}
    {children}
  </div>
)

// Tabs numerados «01 COMANDO · 02 MODELO 3D…» (barra de la maqueta).
export const TabsNum = ({ tabs, sel, onSel }) => (
  <div className="av-tabs" style={{ display: 'flex', gap: 2, borderBottom: '1px solid ' + S.line, flexWrap: 'wrap', overflowX: 'auto' }}>
    {tabs.map((t, i) => (
      <button key={t.id} onClick={() => onSel(t.id)} style={{ background: 'none', border: 0, borderBottom: '2px solid ' + (sel === t.id ? S.orange : 'transparent'), marginBottom: -1, padding: '10px 14px 11px', fontFamily: S.fontDisplay, fontSize: 12, fontWeight: 600, letterSpacing: '.16em', textTransform: 'uppercase', color: sel === t.id ? S.orange : S.textFaint, cursor: 'pointer', whiteSpace: 'nowrap', display: 'flex', gap: 8, alignItems: 'center', textShadow: sel === t.id ? '0 0 12px #E8772288' : 'none' }}>
        <span style={{ color: sel === t.id ? S.textSoft : S.textFaint, fontSize: 9.5, fontFamily: S.fontMono, letterSpacing: 0 }}>{String(i + 1).padStart(2, '0')}</span>{t.t}
        {t.n > 0 && <span style={{ background: S.red, color: '#fff', borderRadius: 9, padding: '0 5px', fontSize: 10, fontFamily: S.fontMono, boxShadow: '0 0 10px ' + S.red }}>{t.n}</span>}
      </button>
    ))}
  </div>
)
