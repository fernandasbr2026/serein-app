// ============================================================
// SEREIN · Resumen diario de alarmas de pagos y cobros (2026-12-17)
// Supabase Edge Function — alertas-diarias
// ============================================================
// La llama pg_cron cada mañana (migración 2026-12-17-alertas-diarias-cron.sql) y
// también el botón «Enviar resumen por correo» de Proveedores y Pagos. Lee los
// bloques del ERP guardados en app_state (serein_pp = OC a proveedores,
// serein_facturas = facturas de venta por área) y repite el mismo cálculo que
// src/alarmas.js en el navegador:
//   - OC a crédito sin pagar que vencen dentro de 15 días o ya vencieron.
//   - OC emitidas hace 7+ días sin número de factura del proveedor.
//   - Facturas de venta con saldo por cobrar que vencen dentro de 15 días o ya vencieron.
// Si hay algo, manda UN correo a ALERTAS_EMAIL_TO (administración) con Resend.
// Body: { enviar?: boolean }  → con enviar:false solo devuelve los conteos (prueba).
// Al desplegar: «Verify JWT» queda ACTIVADO (el cron manda la clave service_role legacy desde la bóveda, que la pasarela acepta; la app manda la sesión).
// ============================================================
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const VENTANA = 15, GRACIA = 7;
const url = () => Deno.env.get("SUPABASE_URL") || "";
const srv = () => (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
const H = () => ({ apikey: srv(), Authorization: "Bearer " + srv(), "Content-Type": "application/json" });
const hoyChile = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const num = (v: any) => { const n = Number(String(v == null ? "" : v).replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const clp = (n: number) => "$" + Math.round(n || 0).toLocaleString("es-CL");
const fechaCL = (s: any) => /^\d{4}-\d{2}-\d{2}/.test(String(s || "")) ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(0, 4) : String(s || "—");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const utc = (s: any) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
const diasPara = (venc: any, hoy: string) => { const v = utc(venc), h = utc(hoy); return v === null || h === null ? null : Math.round((v - h) / 86400000); };
const sumarDias = (f: string, d: number) => { const t = utc(f); if (t === null) return ""; return new Date(t + d * 86400000).toISOString().slice(0, 10); };

// --- mismas reglas que src/alarmas.js ---
const itemTotal = (it: any) => Math.max(0, Math.round(Math.max(0, num(it.cantidad)) * Math.max(0, num(it.precio)) - Math.max(0, num(it.descuento))));
const netoOC = (oc: any) => (oc.items && oc.items.length) ? oc.items.reduce((a: number, it: any) => a + itemTotal(it), 0) : ((oc.neto != null && oc.neto !== "") ? num(oc.neto) : Math.round(num(oc.monto) / 1.19));
const totalOC = (oc: any) => netoOC(oc) + Math.round(netoOC(oc) * 0.19);
const esContado = (oc: any) => oc.formaPago ? oc.formaPago === "contado" : (oc.plazo != null && num(oc.plazo) === 0);
const vencOC = (oc: any) => oc.vencimiento || (oc.fecha ? sumarDias(oc.fecha, esContado(oc) ? 0 : num(oc.plazo) || 30) : "");
const pendientePago = (oc: any) => !["Pagada", "Cancelada", "Anulada"].includes(oc.estadoPago) && totalOC(oc) > 0;
const conFactura = (oc: any) => Array.isArray(oc.facturas) && oc.facturas.length > 0;
const brutoDe = (x: any) => { const b = num(x.monto); if (b > 0) return Math.round(b); const n = num(x.neto); return x.iva === "exenta" ? Math.round(n) : Math.round(n * 1.19); };
const saldoCobro = (x: any) => {
  if (!x || x.estado === "Anulada" || x.estado === "Pagado") return 0;
  const b = brutoDe(x);
  if (x.estado === "Factoring") return b;
  const ab = (x.abonos || []).reduce((a: number, y: any) => a + num(y.monto), 0) + (x.ncAplicadas || []).reduce((a: number, y: any) => a + num(y.monto), 0);
  return Math.max(0, b - ab);
};

async function autorizar(req: Request): Promise<{ ok: true; quien: string } | { ok: false; error: string }> {
  const auth = (req.headers.get("Authorization") || "").trim();
  const tk = auth.replace(/^Bearer\s+/i, "");
  if (!tk) return { ok: false, error: "Falta la autorización." };
  if (srv() && tk === srv()) return { ok: true, quien: "cron" };
  try { const p = tk.split(".")[1]; if (p) { const j = JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/"))); if (j && j.role === "service_role") return { ok: true, quien: "cron" }; } } catch (_e) { /* no es JWT */ }
  const u = await fetch(url() + "/auth/v1/user", { headers: { Authorization: auth, apikey: (Deno.env.get("SUPABASE_ANON_KEY") || "").trim() || srv() } });
  if (!u.ok) return { ok: false, error: "Tu sesión no es válida o venció." };
  const uid = String((await u.json())?.id || "");
  const p = await fetch(url() + "/rest/v1/perfiles?select=tipo&id=eq." + encodeURIComponent(uid), { headers: H() });
  const filas = p.ok ? await p.json() : [];
  const tipo = String((Array.isArray(filas) && filas[0] && filas[0].tipo) || "");
  if (!["gerencia", "admin"].includes(tipo)) return { ok: false, error: "Solo gerencia o administración pueden mandar el resumen." };
  return { ok: true, quien: uid };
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const acceso = await autorizar(req);
    if (!acceso.ok) return json({ ok: false, error: acceso.error });
    let body: any = {}; try { body = await req.json(); } catch (_e) { body = {}; }
    const hoy = hoyChile();
    const pp = (await bloque("serein_pp")) || {};
    const facturasPorArea = (await bloque("serein_facturas")) || {};
    const ocs: any[] = Array.isArray(pp.ocs) ? pp.ocs : [];

    const pagos = ocs.filter((oc) => oc && !esContado(oc) && pendientePago(oc)).map((oc) => ({ oc, vencimiento: vencOC(oc), dias: diasPara(vencOC(oc), hoy), total: totalOC(oc), conFactura: conFactura(oc) }))
      .filter((p) => p.dias !== null && (p.dias as number) <= VENTANA).sort((a, b) => (a.dias as number) - (b.dias as number));
    const sinFactura = ocs.filter((oc) => oc && !["Anulada", "Pagada", "Cancelada"].includes(oc.estadoPago) && totalOC(oc) > 0 && !conFactura(oc) && diasPara(oc.fecha, hoy) !== null && -(diasPara(oc.fecha, hoy) as number) >= GRACIA)
      .map((oc) => ({ oc, dias: -(diasPara(oc.fecha, hoy) as number), total: totalOC(oc) })).sort((a, b) => b.dias - a.dias);
    const cobros: any[] = [];
    for (const [area, lista] of Object.entries(facturasPorArea)) for (const x of (Array.isArray(lista) ? lista : []) as any[]) {
      if (!x || !x.vencimiento) continue;
      const saldo = saldoCobro(x); if (saldo <= 0) continue;
      const dias = diasPara(x.vencimiento, hoy); if (dias === null || dias > VENTANA) continue;
      cobros.push({ x, area, dias, saldo, factoring: x.estado === "Factoring" });
    }
    cobros.sort((a, b) => a.dias - b.dias);
    const resumen = { hoy, pagos: pagos.length, pagosVencidos: pagos.filter((p) => (p.dias as number) < 0).length, sinFactura: sinFactura.length, cobros: cobros.length, cobrosVencidos: cobros.filter((c) => c.dias < 0).length, totalPagos: pagos.reduce((a, p) => a + p.total, 0), totalCobros: cobros.reduce((a, c) => a + c.saldo, 0) };
    const hay = pagos.length + sinFactura.length + cobros.length > 0;
    if (body.enviar === false || !hay) return json({ ok: true, enviado: false, ...resumen, quien: acceso.quien });

    const apiKey = (Deno.env.get("RESEND_API_KEY") || "").trim();
    const from = (Deno.env.get("ALERTAS_EMAIL_FROM") || "").trim();
    const to = (Deno.env.get("ALERTAS_EMAIL_TO") || "").trim();
    if (!apiKey || !from || !to) return json({ ok: false, error: "Faltan los secretos RESEND_API_KEY, ALERTAS_EMAIL_FROM o ALERTAS_EMAIL_TO.", ...resumen });

    const td = 'style="padding:6px 10px;border-bottom:1px solid #DFE4EA;font-size:13px"';
    const col = (d: number) => d < 0 ? "#C5453D" : d <= 5 ? "#D9600A" : "#B7791F";
    const txtDias = (d: number) => d < 0 ? `vencida hace ${-d} d` : d === 0 ? "vence hoy" : `vence en ${d} d`;
    const seccion = (titulo: string, color: string, cuerpo: string) => `<h3 style="margin:18px 0 6px;font-size:15px;color:${color}">${titulo}</h3>${cuerpo}`;
    const tabla = (cab: string[], filas: string[]) => `<table style="border-collapse:collapse;width:100%"><thead><tr>${cab.map((c) => `<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #DFE4EA;font-size:11px;color:#6B7280;text-transform:uppercase">${c}</th>`).join("")}</tr></thead><tbody>${filas.join("")}</tbody></table>`;
    let html = `<div style="font-family:Inter,Arial,sans-serif;color:#191C20;max-width:760px"><div style="border-bottom:3px solid #F77716;padding-bottom:8px;margin-bottom:8px"><div style="font-weight:700;letter-spacing:.5px">SEREIN GROUP · ERP</div><div style="font-size:13px;color:#6B7280">Alarmas de pagos y cobros · ${fechaCL(hoy)}</div></div>`;
    if (pagos.length) html += seccion(`Pagos a proveedores: ${pagos.length} OC a crédito vencen en ${VENTANA} días o ya vencieron (${clp(resumen.totalPagos)})`, "#C5453D",
      tabla(["OC", "Proveedor", "Vencimiento", "Total", "Factura prov."], pagos.map((p) => `<tr><td ${td}><b>${esc(p.oc.numero)}</b></td><td ${td}>${esc(p.oc.proveedor || "—")}</td><td ${td} style="color:${col(p.dias as number)};font-weight:700">${fechaCL(p.vencimiento)} · ${txtDias(p.dias as number)}</td><td ${td}>${clp(p.total)}</td><td ${td}>${p.conFactura ? "sí" : "<span style='color:#C5453D'>no</span>"}</td></tr>`)));
    if (sinFactura.length) html += seccion(`OC sin número de factura del proveedor: ${sinFactura.length}`, "#D9600A",
      tabla(["OC", "Proveedor", "Emitida", "Total"], sinFactura.slice(0, 40).map((s) => `<tr><td ${td}><b>${esc(s.oc.numero)}</b></td><td ${td}>${esc(s.oc.proveedor || "—")}</td><td ${td}>${fechaCL(s.oc.fecha)} (hace ${s.dias} d)</td><td ${td}>${clp(s.total)}</td></tr>`)) + (sinFactura.length > 40 ? `<div style="font-size:12px;color:#6B7280">y ${sinFactura.length - 40} más</div>` : ""));
    if (cobros.length) html += seccion(`Cobros a clientes: ${cobros.length} factura(s) vencen en ${VENTANA} días o ya vencieron (${clp(resumen.totalCobros)})`, "#C5453D",
      tabla(["Factura", "Cliente", "Área", "Vencimiento", "Saldo"], cobros.map((c) => `<tr><td ${td}><b>${esc(c.x.numero)}</b>${c.factoring ? " <span style='font-size:10px;color:#C2570B'>FACTORING</span>" : ""}</td><td ${td}>${esc(c.x.cliente || "—")}</td><td ${td}>${esc(c.area)}</td><td ${td} style="color:${col(c.dias)};font-weight:700">${fechaCL(c.x.vencimiento)} · ${txtDias(c.dias)}</td><td ${td}>${clp(c.saldo)}</td></tr>`)));
    html += `<div style="margin-top:18px;font-size:11px;color:#8A939E">Se revisa cada mañana. En el ERP: Proveedores y Pagos › Resumen, Órdenes de Compra (columna Factura) y Facturas › «Por cobrar en 15 días» (desde ahí se avisa al cliente).</div></div>`;
    const asunto = `[ERP Serein] ${resumen.pagosVencidos + resumen.cobrosVencidos > 0 ? "VENCIDOS · " : ""}${pagos.length} pago(s), ${cobros.length} cobro(s), ${sinFactura.length} OC sin factura · ${fechaCL(hoy)}`;
    const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: to.split(",").map((s) => s.trim()).filter(Boolean), subject: asunto, html }) });
    if (!res.ok) return json({ ok: false, error: "Resend respondió " + res.status + ": " + (await res.text()).slice(0, 200), ...resumen });
    return json({ ok: true, enviado: true, ...resumen, quien: acceso.quien });
  } catch (err) {
    console.error("alertas-diarias error:", err);
    return json({ ok: false, error: String((err as Error)?.message || err) });
  }
});
