// ============================================================
// SEREIN · Seguimiento automático de cotizaciones (2026-12-22)
// Supabase Edge Function — seguimiento-cotizaciones
// ============================================================
// La llama pg_cron cada mañana (migración 2026-12-22-seguimiento-cotizaciones.sql)
// y también el ERP (botón «Probar» o un envío manual). Lee serein_cotizaciones y
// serein_contactos desde app_state (solo lectura) y, para cada cotización con
// «Hacer seguimiento» que sigue sin respuesta:
//   1) a los N días manda un correo breve al cliente (N = segPlazoCorreo; 5, o 3 si es cliente nuevo),
//   2) a los M días manda el mensaje de cierre con tres botones por WhatsApp (M = segPlazoWsp; 12 u 8).
//      Si el número no puede mandar plantillas todavía (Meta) o el cliente no tiene WhatsApp,
//      el mismo mensaje sale por correo pidiendo que responda con una de las tres opciones.
//   3) a los 21 días (45 si contestó «Aún lo evalúo») deja una fila «cierre» que el ERP
//      convierte en estado «Sin respuesta».
// Cada paso deja una fila en cotizaciones_seguimiento (índice único: nunca se repite).
// La función NO escribe en app_state: el estado lo cambia el ERP al leer las filas pendientes.
// Se corta sola cuando la cotización deja de estar en «Alta/Baja probabilidad», cuando el
// cliente contestó «Sí» o «No», o cuando alguien pulsó «Pausar seguimiento» (segPausado).
// Body: { enviar?: boolean }  → enviar:false solo devuelve qué mandaría (prueba).
//       { cotId, etapa: 'correo'|'whatsapp' } → manda ese paso ahora (desde el ERP, via 'erp').
// Secretos: RESEND_API_KEY, SEGUIMIENTO_EMAIL_FROM (o COBRANZA_EMAIL_FROM / ALERTAS_EMAIL_FROM),
// SEGUIMIENTO_EMAIL_TO (copia y respuesta; o WSP_EMAIL_TO / ALERTAS_EMAIL_TO), WSP_TOKEN,
// WSP_PHONE_ID, WSP_PLANTILLA_SEGUIMIENTO (nombre de la plantilla aprobada en Meta; sin ella
// el paso 2 va por correo), WSP_PLANTILLA_IDIOMA (por defecto «es»).
// Al desplegar: «Verify JWT» queda ACTIVADO (el cron manda la clave service_role; la app, la sesión).
// ============================================================
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const env = (k: string) => (Deno.env.get(k) || "").trim();
const url = () => env("SUPABASE_URL");
const srv = () => env("SERVICE_ROLE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
const H = () => ({ apikey: srv(), Authorization: "Bearer " + srv(), "Content-Type": "application/json" });
const GRAPH = "https://graph.facebook.com/v21.0";
const hoyChile = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const utc = (s: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
const diasDesde = (f: unknown, hoy: string) => { const a = utc(f), b = utc(hoy); return a === null || b === null ? null : Math.round((b - a) / 86400000); };
const fechaCL = (s: unknown) => /^\d{4}-\d{2}-\d{2}/.test(String(s || "")) ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(0, 4) : String(s || "—");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const normNombre = (s: unknown) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const correoValido = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
// Teléfono chileno a formato Meta (569XXXXXXXX): acepta «+56 9 1234 5678», «912345678», «56912345678».
const normTel = (v: unknown) => { let d = String(v || "").replace(/\D/g, ""); if (d.length === 9 && d.startsWith("9")) d = "56" + d; if (d.length === 8) d = "569" + d; return /^56\d{9}$/.test(d) ? d : ""; };

const ESTADOS_ABIERTOS = ["Alta probabilidad de cierre", "Baja probabilidad de cierre"];
const DIAS_CIERRE = 21, DIAS_CIERRE_EVALUANDO = 45;
const PLAZOS = { correo: 5, whatsapp: 12, correoNuevo: 3, whatsappNuevo: 8 };
const BOTONES = ["Sí, avancemos", "Aún lo evalúo", "No por ahora"];

async function autorizar(req: Request): Promise<{ ok: true; quien: string } | { ok: false; error: string }> {
  const auth = (req.headers.get("Authorization") || "").trim();
  const tk = auth.replace(/^Bearer\s+/i, "");
  if (!tk) return { ok: false, error: "Falta la autorización." };
  if (srv() && tk === srv()) return { ok: true, quien: "cron" };
  try { const p = tk.split(".")[1]; if (p) { const j = JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/"))); if (j && j.role === "service_role") return { ok: true, quien: "cron" }; } } catch (_e) { /* no es JWT */ }
  const u = await fetch(url() + "/auth/v1/user", { headers: { Authorization: auth, apikey: env("SUPABASE_ANON_KEY") || srv() } });
  if (!u.ok) return { ok: false, error: "Tu sesión no es válida o venció." };
  const usr = await u.json();
  const p = await fetch(url() + "/rest/v1/perfiles?select=tipo&id=eq." + encodeURIComponent(String(usr?.id || "")), { headers: H() });
  const filas = p.ok ? await p.json() : [];
  const tipo = String((Array.isArray(filas) && filas[0] && filas[0].tipo) || "");
  if (!["gerencia", "admin", "comercial"].includes(tipo)) return { ok: false, error: "Solo gerencia, administración o comercial pueden mandar seguimientos." };
  return { ok: true, quien: String(usr?.email || usr?.id || "erp") };
}
async function bloque(id: string): Promise<any> {
  const r = await fetch(url() + "/rest/v1/app_state?select=value&id=eq." + id + "&limit=1", { headers: H() });
  if (!r.ok) return null;
  const f = await r.json();
  const v = Array.isArray(f) && f[0] ? f[0].value : null;
  if (v == null) return null;
  if (typeof v === "string") { try { return JSON.parse(v); } catch (_e) { return null; } }
  return v;
}
async function filasSeguimiento(): Promise<any[]> {
  const r = await fetch(url() + "/rest/v1/cotizaciones_seguimiento?select=cot_id,etapa,respuesta,via,enviado_at&order=enviado_at.desc&limit=10000", { headers: H() });
  if (!r.ok) return [];
  const f = await r.json();
  return Array.isArray(f) ? f : [];
}
async function registrar(fila: Record<string, unknown>) {
  const r = await fetch(url() + "/rest/v1/cotizaciones_seguimiento", { method: "POST", headers: { ...H(), Prefer: "return=minimal" }, body: JSON.stringify(fila) });
  if (!r.ok) throw new Error("No se pudo registrar el envío: " + (await r.text()).slice(0, 160));
}

// ---------- Textos ----------
// Firma: el vendedor de la cotización; si es «Venta general» firma la empresa.
const firmaDe = (c: any) => { const v = String(c.vendedor || "").trim(); return v && v !== "Venta general" ? v : "SEREIN GROUP"; };
// Nombre: la persona que pidió la cotización (campo «Atención»); si no hay, el nombre de la empresa (decisión de Fernanda, 2026-12-22).
const nombreDe = (c: any) => String(c.atencion || "").trim() || String(c.cliente || "").trim() || "cliente";
const servicioDe = (c: any) => { const it = Array.isArray(c.items) && c.items[0] ? c.items[0] : {}; const d = String(it.detalle || "").replace(/\s+/g, " ").trim(); return d ? d.slice(0, 70).toLowerCase() : "el servicio solicitado"; };
function textoCorreo(c: any) {
  const asunto = `SEREIN Group · Cotización N° ${c.folio}: ¿pudo revisarla?`;
  // Texto redactado por Fernanda (2026-12-22).
  const cuerpo = `Estimado/a ${nombreDe(c)}:\n\nJunto con saludar y esperando que se encuentre muy bien, quisiera realizar seguimiento a la cotización N° ${c.folio}, enviada el ${fechaCL(c.fecha)}, correspondiente a ${servicioDe(c)}.\n\nAgradeceríamos conocer el estado de evaluación de nuestra propuesta y saber si existe algún aspecto técnico o comercial que podamos revisar para ajustarnos a los requerimientos de su proyecto.\n\nQuedamos a disposición para resolver cualquier consulta y evaluar alternativas que nos permitan avanzar en conjunto.\n\nSaludos cordiales,\n\n${firmaDe(c)}\nSEREIN GROUP\nwww.sereingroup.cl`;
  return { asunto, cuerpo };
}
function textoCierre(c: any) {
  // Texto redactado por Fernanda (2026-12-22); los tres botones van debajo.
  const texto = `Estimado/a ${nombreDe(c)}, muy buenos días.\n\nLe saluda ${firmaDe(c)} de SEREIN GROUP.\n\nQuisiera consultar por el estado de evaluación de nuestra cotización N° ${c.folio}, correspondiente a ${servicioDe(c)}.\n\nEn caso de requerir algún ajuste técnico o comercial, estamos disponibles para revisar nuestra propuesta.\n\nAgradecemos su tiempo y quedamos atentos a sus comentarios.`;
  const asunto = `SEREIN Group · Cotización N° ${c.folio}: ¿cómo avanzó?`;
  const cuerpoCorreo = texto + `\n\nBasta con responder este correo con una de estas tres opciones: «${BOTONES[0]}», «${BOTONES[1]}» o «${BOTONES[2]}».\n\nSaludos cordiales,\n\n${firmaDe(c)}\nSEREIN GROUP\nwww.sereingroup.cl`;
  return { texto, asunto, cuerpoCorreo };
}

// ---------- Envíos ----------
async function mandarCorreo(para: string, asunto: string, cuerpo: string, pie: string) {
  const apiKey = env("RESEND_API_KEY"), from = env("SEGUIMIENTO_EMAIL_FROM") || env("COBRANZA_EMAIL_FROM") || env("ALERTAS_EMAIL_FROM");
  if (!apiKey || !from) throw new Error("Faltan RESEND_API_KEY o el remitente (SEGUIMIENTO_EMAIL_FROM / ALERTAS_EMAIL_FROM).");
  const copia = (env("SEGUIMIENTO_EMAIL_TO") || env("WSP_EMAIL_TO") || env("ALERTAS_EMAIL_TO")).split(",").map((s) => s.trim()).filter(correoValido);
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#191C20;max-width:680px;line-height:1.5"><div style="border-bottom:3px solid #F77716;padding-bottom:8px;margin-bottom:14px;font-weight:700;letter-spacing:.5px">SEREIN GROUP</div><div style="white-space:pre-wrap;font-size:14px">${esc(cuerpo)}</div><div style="margin-top:18px;font-size:11px;color:#8A939E">${esc(pie)}</div></div>`;
  const payload: any = { from, to: [para], subject: asunto, html, text: cuerpo };
  if (copia.length) { payload.cc = copia; payload.reply_to = copia[0]; }
  const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error("Resend " + res.status + ": " + (await res.text()).slice(0, 160));
  const d = await res.json().catch(() => ({}));
  return d && d.id ? String(d.id) : null;
}
async function wspPost(body: unknown) {
  const r = await fetch(GRAPH + "/" + env("WSP_PHONE_ID") + "/messages", { method: "POST", headers: { Authorization: "Bearer " + env("WSP_TOKEN"), "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Meta " + r.status + ": " + JSON.stringify(d).slice(0, 220));
  return (d.messages && d.messages[0] && d.messages[0].id) || null;
}
// Si el cliente nos escribió en las últimas 24 h se puede mandar un mensaje libre con botones;
// si no, Meta exige una plantilla aprobada (WSP_PLANTILLA_SEGUIMIENTO). Sin ninguna de las dos → null.
async function mandarWhatsApp(tel: string, c: any): Promise<{ id: string | null; como: string } | null> {
  if (!env("WSP_TOKEN") || !env("WSP_PHONE_ID")) return null;
  const t = textoCierre(c);
  let ventana = false;
  try {
    const r = await fetch(url() + "/rest/v1/wsp_conversaciones?select=ultimo_mensaje_at&telefono=eq." + tel + "&limit=1", { headers: H() });
    const f = r.ok ? await r.json() : [];
    const u = Array.isArray(f) && f[0] ? Date.parse(f[0].ultimo_mensaje_at || "") : NaN;
    ventana = Number.isFinite(u) && Date.now() - u < 23 * 3600 * 1000;
  } catch (_e) { ventana = false; }
  if (ventana) {
    const id = await wspPost({ messaging_product: "whatsapp", to: tel, type: "interactive", interactive: { type: "button", body: { text: t.texto.slice(0, 1024) }, action: { buttons: BOTONES.map((b, i) => ({ type: "reply", reply: { id: "seg" + i, title: b } })) } } });
    return { id, como: "ventana" };
  }
  const plantilla = env("WSP_PLANTILLA_SEGUIMIENTO");
  if (!plantilla) return null;
  const limpio = (s: string) => s.replace(/[\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  const id = await wspPost({ messaging_product: "whatsapp", to: tel, type: "template", template: { name: plantilla, language: { code: env("WSP_PLANTILLA_IDIOMA") || "es" }, components: [{ type: "body", // Plantilla de Meta con 4 variables: {{1}} nombre, {{2}} vendedor, {{3}} folio, {{4}} servicio.
  parameters: [nombreDe(c), firmaDe(c), String(c.folio), servicioDe(c)].map((x) => ({ type: "text", text: limpio(String(x)).slice(0, 120) })) }] } });
  return { id, como: "plantilla" };
}

// ---------- Reglas por cotización ----------
function esClienteNuevo(c: any, cotizaciones: any[]) {
  const n = normNombre(c.cliente);
  if (!n) return true;
  return !cotizaciones.some((x) => x && x.id !== c.id && normNombre(x.cliente) === n && x.estado === "Aprobada" && String(x.fecha || "") <= String(c.fecha || ""));
}
function plan(c: any, cotizaciones: any[]) {
  const nuevo = c.segClienteNuevo === true || (c.segClienteNuevo !== false && esClienteNuevo(c, cotizaciones));
  const pc = Number(c.segPlazoCorreo) > 0 ? Number(c.segPlazoCorreo) : (nuevo ? PLAZOS.correoNuevo : PLAZOS.correo);
  const pw = Number(c.segPlazoWsp) > 0 ? Number(c.segPlazoWsp) : (nuevo ? PLAZOS.whatsappNuevo : PLAZOS.whatsapp);
  return { nuevo, correo: pc, whatsapp: Math.max(pw, pc), cierre: DIAS_CIERRE };
}
const correoDe = (c: any, clientes: any[]) => { const v = String(c.correoCliente || "").trim(); if (correoValido(v)) return v; const k = clientes.find((x) => x && normNombre(x.nombre) === normNombre(c.cliente)); const w = k ? String(k.correo || "").trim() : ""; return correoValido(w) ? w : ""; };
const telDe = (c: any, clientes: any[]) => normTel(c.wspTelefono) || (() => { const k = clientes.find((x) => x && normNombre(x.nombre) === normNombre(c.cliente)); return k ? normTel(k.telefono) : ""; })();

type Hecho = { folio: string; cliente: string; etapa: string; canal: string; destino: string; como?: string };
async function pasoCorreo(c: any, correo: string, quien: string, via: string, hechos: Hecho[], fallos: any[]) {
  const t = textoCorreo(c);
  try {
    const id = await mandarCorreo(correo, t.asunto, t.cuerpo, `Seguimiento automático de la cotización N° ${c.folio} · SEREIN Group. Si ya respondió, ignore este mensaje.`);
    await registrar({ cot_id: String(c.id), folio: String(c.folio || ""), cliente: c.cliente || null, etapa: "correo", canal: "correo", destino: correo, cuerpo: t.asunto + "\n\n" + t.cuerpo, via, quien, resend_id: id });
    hechos.push({ folio: String(c.folio), cliente: String(c.cliente || ""), etapa: "correo", canal: "correo", destino: correo });
  } catch (e) { fallos.push({ folio: c.folio, cliente: c.cliente, etapa: "correo", error: String((e as Error)?.message || e).slice(0, 160) }); }
}
async function pasoCierre(c: any, correo: string, tel: string, quien: string, via: string, hechos: Hecho[], fallos: any[]) {
  const t = textoCierre(c);
  try {
    let w: { id: string | null; como: string } | null = null;
    if (tel) { try { w = await mandarWhatsApp(tel, c); } catch (e) { fallos.push({ folio: c.folio, cliente: c.cliente, etapa: "whatsapp", error: "WhatsApp falló, se intenta por correo: " + String((e as Error)?.message || e).slice(0, 140) }); w = null; } }
    if (w) {
      await registrar({ cot_id: String(c.id), folio: String(c.folio || ""), cliente: c.cliente || null, etapa: "whatsapp", canal: "whatsapp", destino: tel, cuerpo: t.texto + "\n[" + BOTONES.join(" · ") + "]", via, quien, wa_id: w.id });
      hechos.push({ folio: String(c.folio), cliente: String(c.cliente || ""), etapa: "whatsapp", canal: "whatsapp", destino: "+" + tel, como: w.como });
      return;
    }
    if (!correo) { fallos.push({ folio: c.folio, cliente: c.cliente, etapa: "whatsapp", error: "Sin WhatsApp habilitado ni correo válido." }); return; }
    const id = await mandarCorreo(correo, t.asunto, t.cuerpoCorreo, `Seguimiento automático de la cotización N° ${c.folio} · SEREIN Group.`);
    await registrar({ cot_id: String(c.id), folio: String(c.folio || ""), cliente: c.cliente || null, etapa: "whatsapp", canal: "correo", destino: correo, cuerpo: t.asunto + "\n\n" + t.cuerpoCorreo, via, quien, resend_id: id });
    hechos.push({ folio: String(c.folio), cliente: String(c.cliente || ""), etapa: "whatsapp", canal: "correo", destino: correo });
  } catch (e) { fallos.push({ folio: c.folio, cliente: c.cliente, etapa: "whatsapp", error: String((e as Error)?.message || e).slice(0, 160) }); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const acceso = await autorizar(req);
    if (!acceso.ok) return json({ ok: false, error: acceso.error });
    let body: any = {}; try { body = await req.json(); } catch (_e) { body = {}; }
    const hoy = hoyChile();
    const cotBloque = await bloque("serein_cotizaciones");
    const cotizaciones: any[] = Array.isArray(cotBloque) ? cotBloque : [];
    const contactos = (await bloque("serein_contactos")) || {};
    const clientes: any[] = Array.isArray(contactos.clientes) ? contactos.clientes : [];
    const filas = await filasSeguimiento();
    const porCot = new Map<string, any[]>();
    for (const f of filas) { const l = porCot.get(String(f.cot_id)) || []; l.push(f); porCot.set(String(f.cot_id), l); }
    const tiene = (c: any, etapa: string) => (porCot.get(String(c.id)) || []).some((f) => f.etapa === etapa);
    const respuesta = (c: any) => { const r = (porCot.get(String(c.id)) || []).find((f) => f.etapa === "respuesta"); return r ? String(r.respuesta || "") : ""; };
    const hechos: Hecho[] = [], fallos: any[] = [], cierres: any[] = [], pendientes: any[] = [];

    // Envío manual de un paso desde el ERP
    if (body.cotId && (body.etapa === "correo" || body.etapa === "whatsapp")) {
      const c = cotizaciones.find((x) => x && String(x.id) === String(body.cotId));
      if (!c) return json({ ok: false, error: "No encontré esa cotización en la base." });
      const correo = correoDe(c, clientes), tel = telDe(c, clientes);
      if (body.etapa === "correo") { if (!correo) return json({ ok: false, error: "La cotización no tiene un correo válido del cliente." }); await pasoCorreo(c, correo, acceso.quien, "erp", hechos, fallos); }
      else await pasoCierre(c, correo, tel, acceso.quien, "erp", hechos, fallos);
      return json({ ok: fallos.length === 0, hechos, fallos, error: fallos[0] ? fallos[0].error : undefined });
    }

    const abiertas = cotizaciones.filter((c) => c && c.seguimiento === true && !c.segPausado && ESTADOS_ABIERTOS.includes(String(c.estado || "")) && utc(c.fecha) !== null);
    for (const c of abiertas) {
      const r = respuesta(c);
      if (r === "si" || r === "no") continue; // ya contestó: el ERP refleja la respuesta; no se insiste
      const dias = diasDesde(c.fecha, hoy) as number;
      const p = plan(c, cotizaciones);
      const correo = correoDe(c, clientes), tel = telDe(c, clientes);
      const paso1 = dias >= p.correo && !tiene(c, "correo");
      const paso2 = dias >= p.whatsapp && !tiene(c, "whatsapp");
      const paso3 = dias >= (r === "evaluando" ? DIAS_CIERRE_EVALUANDO : p.cierre) && !tiene(c, "cierre");
      if (body.enviar === false) { if (paso1 || paso2 || paso3) pendientes.push({ folio: c.folio, cliente: c.cliente, dias, nuevo: p.nuevo, plazos: p, correo: correo || "(sin correo)", tel: tel || "(sin WhatsApp)", paso1, paso2, paso3 }); continue; }
      if (paso1) { if (correo) await pasoCorreo(c, correo, acceso.quien, "auto", hechos, fallos); else fallos.push({ folio: c.folio, cliente: c.cliente, etapa: "correo", error: "Sin correo válido del cliente." }); }
      if (paso2) await pasoCierre(c, correo, tel, acceso.quien, "auto", hechos, fallos);
      if (paso3) {
        try { await registrar({ cot_id: String(c.id), folio: String(c.folio || ""), cliente: c.cliente || null, etapa: "cierre", canal: "sistema", via: "auto", quien: acceso.quien, aplicado: false, cuerpo: `Sin respuesta después de ${dias} días` }); cierres.push({ folio: c.folio, cliente: c.cliente, dias }); }
        catch (e) { fallos.push({ folio: c.folio, cliente: c.cliente, etapa: "cierre", error: String((e as Error)?.message || e).slice(0, 160) }); }
      }
      if (hechos.length >= 60) break; // tope por corrida
      await new Promise((rs) => setTimeout(rs, 400)); // Resend: no más de ~2 por segundo
    }
    const resumen = { hoy, abiertas: abiertas.length, enviados: hechos.length, cierres: cierres.length, fallos: fallos.length, hechos, cierresDetalle: cierres, fallosDetalle: fallos, pendientes, quien: acceso.quien };
    if (body.enviar === false || (!hechos.length && !cierres.length && !fallos.length)) return json({ ok: true, enviado: false, ...resumen });

    // Resumen interno a comercial/administración de lo que salió hoy.
    const to = (env("SEGUIMIENTO_EMAIL_TO") || env("WSP_EMAIL_TO") || env("ALERTAS_EMAIL_TO")).split(",").map((s) => s.trim()).filter(correoValido);
    const apiKey = env("RESEND_API_KEY"), from = env("SEGUIMIENTO_EMAIL_FROM") || env("COBRANZA_EMAIL_FROM") || env("ALERTAS_EMAIL_FROM");
    if (apiKey && from && to.length) {
      const td = 'style="padding:6px 10px;border-bottom:1px solid #DFE4EA;font-size:13px"';
      const fila = (cols: string[]) => `<tr>${cols.map((x) => `<td ${td}>${x}</td>`).join("")}</tr>`;
      const tabla = (cab: string[], filas: string[]) => `<table style="border-collapse:collapse;width:100%"><thead><tr>${cab.map((c) => `<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #DFE4EA;font-size:11px;color:#6B7280;text-transform:uppercase">${c}</th>`).join("")}</tr></thead><tbody>${filas.join("")}</tbody></table>`;
      let html = `<div style="font-family:Inter,Arial,sans-serif;color:#191C20;max-width:760px"><div style="border-bottom:3px solid #F77716;padding-bottom:8px;margin-bottom:8px"><div style="font-weight:700;letter-spacing:.5px">SEREIN GROUP · ERP</div><div style="font-size:13px;color:#6B7280">Seguimiento de cotizaciones · ${fechaCL(hoy)}</div></div>`;
      if (hechos.length) html += `<h3 style="margin:18px 0 6px;font-size:15px;color:#1B6E3A">Mensajes enviados a clientes: ${hechos.length}</h3>` + tabla(["Cotización", "Cliente", "Paso", "Por", "A"], hechos.map((h) => fila([`<b>N° ${esc(h.folio)}</b>`, esc(h.cliente), h.etapa === "correo" ? "Recordatorio" : "Cierre con 3 opciones", esc(h.canal + (h.como ? " (" + h.como + ")" : "")), esc(h.destino)])));
      if (cierres.length) html += `<h3 style="margin:18px 0 6px;font-size:15px;color:#8A5A0B">Pasan a «Sin respuesta»: ${cierres.length}</h3>` + tabla(["Cotización", "Cliente", "Días"], cierres.map((x) => fila([`<b>N° ${esc(x.folio)}</b>`, esc(x.cliente), String(x.dias)]))) + `<div style="font-size:12px;color:#6B7280;margin-top:4px">El cambio se ve en el ERP al abrir Cotizaciones. Si el cliente vuelve, basta con cambiar el estado a mano.</div>`;
      if (fallos.length) html += `<h3 style="margin:18px 0 6px;font-size:15px;color:#C5453D">No se pudo mandar: ${fallos.length}</h3>` + tabla(["Cotización", "Cliente", "Paso", "Motivo"], fallos.map((f) => fila([`<b>N° ${esc(f.folio)}</b>`, esc(f.cliente), esc(f.etapa), esc(f.error)])));
      html += `<div style="margin-top:18px;font-size:11px;color:#8A939E">Se revisa cada mañana. Recordatorio por correo a los 5 días (3 si el cliente es nuevo), cierre con tres opciones a los 12 (8), «Sin respuesta» a los 21. Se corta al aprobar, rechazar, pausar o cuando el cliente contesta.</div></div>`;
      const asunto = `[ERP Serein] Seguimiento de cotizaciones: ${hechos.length} enviado(s), ${cierres.length} sin respuesta${fallos.length ? `, ${fallos.length} con error` : ""} · ${fechaCL(hoy)}`;
      await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ from, to, subject: asunto, html }) }).catch(() => null);
    }
    return json({ ok: true, enviado: true, ...resumen });
  } catch (err) {
    console.error("seguimiento-cotizaciones error:", err);
    return json({ ok: false, error: String((err as Error)?.message || err) });
  }
});
