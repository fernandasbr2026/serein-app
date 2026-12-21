// ============================================================
// SEREIN · Aviso de cobro al cliente por correo (2026-12-17)
// Supabase Edge Function — aviso-cobro-cliente
// ============================================================
// La llama el módulo Facturas («Por cobrar en 15 días» › Correo). Recibe el
// destinatario y el texto ya revisado por la persona y lo manda con Resend
// desde el remitente del ERP (ALERTAS_EMAIL_FROM) con copia a administración
// (ALERTAS_EMAIL_TO), para que quede constancia. Solo gerencia / admin /
// comercial. Nunca inventa texto: manda exactamente lo que se le pasa.
// Al desplegar: «Verify JWT» puede quedar activado (se llama con la sesión).
// ============================================================
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const PERMITIDOS = ["gerencia", "admin", "comercial"];
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

async function autorizarPeticion(req: Request): Promise<{ ok: true; uid: string; tipo: string; email: string } | { ok: false; error: string }> {
  const auth = (req.headers.get("Authorization") || "").trim();
  if (!/^Bearer\s+\S+/i.test(auth)) return { ok: false, error: "Debes iniciar sesión para usar esta función." };
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = (Deno.env.get("SUPABASE_ANON_KEY") || "").trim();
  const srv = (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  try {
    const u = await fetch(url + "/auth/v1/user", { headers: { Authorization: auth, apikey: anon || srv } });
    if (!u.ok) return { ok: false, error: "Tu sesión no es válida o venció: vuelve a iniciar sesión." };
    const user = await u.json();
    const uid = user && user.id ? String(user.id) : "";
    if (!uid) return { ok: false, error: "Tu sesión no es válida: vuelve a iniciar sesión." };
    const p = await fetch(url + "/rest/v1/perfiles?select=tipo&id=eq." + encodeURIComponent(uid), { headers: { apikey: srv, Authorization: "Bearer " + srv } });
    const filas = p.ok ? await p.json() : [];
    const tipo = String((Array.isArray(filas) && filas[0] && filas[0].tipo) || "");
    if (!tipo || !PERMITIDOS.includes(tipo)) return { ok: false, error: "Tu perfil no tiene permiso para avisar a clientes." };
    return { ok: true, uid, tipo, email: String(user.email || "") };
  } catch (_e) { return { ok: false, error: "No se pudo comprobar tu sesión. Inténtalo de nuevo." }; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const acceso = await autorizarPeticion(req);
    if (!acceso.ok) return json({ ok: false, error: acceso.error });
    const body = await req.json();
    const para = String(body.para || "").trim();
    const asunto = String(body.asunto || "").trim().slice(0, 200);
    const cuerpo = String(body.cuerpo || "").trim().slice(0, 6000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) return json({ ok: false, error: "El correo del cliente no es válido." });
    if (!asunto || !cuerpo) return json({ ok: false, error: "Falta el asunto o el texto del aviso." });
    const apiKey = (Deno.env.get("RESEND_API_KEY") || "").trim();
    // Cobranza (2026-12-21): remitente y copia propios si existen los secretos COBRANZA_EMAIL_*; si no, los del ERP.
    const from = (Deno.env.get("COBRANZA_EMAIL_FROM") || Deno.env.get("ALERTAS_EMAIL_FROM") || "").trim();
    const copia = (Deno.env.get("COBRANZA_EMAIL_TO") || Deno.env.get("ALERTAS_EMAIL_TO") || "").trim();
    const etapa = ["por_vencer", "vencida", "segundo", "boletin"].includes(String(body.etapa || "")) ? String(body.etapa) : "";
    if (!apiKey || !from) return json({ ok: false, error: "Faltan los secretos RESEND_API_KEY o ALERTAS_EMAIL_FROM en las funciones." });
    const html = `<div style="font-family:Inter,Arial,sans-serif;color:#191C20;max-width:680px;line-height:1.5"><div style="border-bottom:3px solid #F77716;padding-bottom:8px;margin-bottom:14px;font-weight:700;letter-spacing:.5px">SEREIN GROUP</div><div style="white-space:pre-wrap;font-size:14px">${esc(cuerpo)}</div><div style="margin-top:18px;font-size:11px;color:#8A939E">Aviso enviado desde la administración de SEREIN Group${body.factura ? " · Factura N° " + esc(body.factura) : ""}.</div></div>`;
    const payload: any = { from, to: [para], subject: asunto, html, text: cuerpo };
    if (copia) { payload.cc = copia.split(",").map((s) => s.trim()).filter(Boolean); payload.reply_to = payload.cc[0]; }
    const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    if (!res.ok) return json({ ok: false, error: "Resend respondió " + res.status + ": " + (await res.text()).slice(0, 200) });
    const data = await res.json().catch(() => ({}));
    // Deja constancia en cobranza_envios (la misma tabla que usa el envío automático de alertas-diarias).
    if (etapa && body.factura) {
      try {
        const url = Deno.env.get("SUPABASE_URL") || "";
        const srv = (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
        await fetch(url + "/rest/v1/cobranza_envios", { method: "POST", headers: { apikey: srv, Authorization: "Bearer " + srv, "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ area: String(body.area || "").slice(0, 40) || "—", factura_id: body.facturaId ? String(body.facturaId) : null, numero: String(body.factura), cliente: String(body.cliente || "").slice(0, 200) || null, correo: para, etapa, dias: Number.isFinite(Number(body.dias)) ? Math.round(Number(body.dias)) : null, saldo: Number.isFinite(Number(body.saldo)) ? Number(body.saldo) : null, via: "erp", quien: acceso.email || acceso.uid, resend_id: data && data.id ? String(data.id) : null }) });
      } catch (_e) { /* el registro no debe botar un correo ya enviado */ }
    }
    return json({ ok: true, id: data && data.id, para, quien: acceso.email || acceso.uid });
  } catch (err) {
    console.error("aviso-cobro-cliente error:", err);
    return json({ ok: false, error: String((err as Error)?.message || err) });
  }
});
