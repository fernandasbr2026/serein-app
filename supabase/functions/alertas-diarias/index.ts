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
// Cobranza (2026-12-22, Fernanda: «los correos quiero ver yo primero antes de enviar
// automático»): por defecto NO se le escribe solo a ningún cliente. La función arma la lista
// de correos que tocan hoy (una etapa por factura) y la deja en el resumen y en el panel
// Facturas › Cobranza, donde ella los revisa, corrige y envía. Solo si el secreto
// COBRANZA_AUTO vale «on» vuelve el envío automático de antes:
// Cobranza automática (2026-12-21): además manda a cada cliente con correo la cobranza de
// sus facturas vencidas, una vez por etapa (vencida / segundo aviso / Boletín Comercial),
// y lista en el resumen los clientes sin correo. Body { cobranza:false } la salta.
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

// ---------- Cobranza automática (2026-12-21) ----------
// Misma lógica que src/alarmas.js (etapaCobranza / textoAvisoCobro): a cada factura vencida
// con saldo se le manda UN correo por etapa al correo guardado del cliente en Clientes y
// Proveedores (serein_contactos.clientes). El registro queda en cobranza_envios (índice
// único por área+número+etapa para los automáticos: nunca se repite una etapa).
// Calendario de cobranza (Fernanda, 2026-12-22): día 1 amable · día 7 se reitera el amable ·
// día 15 formal (advierte gestiones al superar los 20 días) · día 21 revisión interna, sin
// correo automático al cliente. Claves de etapa sin cambio para no romper cobranza_envios.
const DIAS_FORMAL = 15, DIAS_REVISION = 21, DIAS_BOLETIN = 20;
const etapaCobranza = (dias: number) => dias >= 0 ? "por_vencer" : dias > -7 ? "vencida" : dias > -DIAS_FORMAL ? "segundo" : dias > -DIAS_REVISION ? "boletin" : "revision";
const nombreEtapa = (e: string) => ({ por_vencer: "Recordatorio", vencida: "Cobranza amable (día 1)", segundo: "Reiteración amable (día 7)", boletin: "Cobranza formal (día 15)", revision: "Revisión interna (21+ días)" } as Record<string, string>)[e] || e;
const normNombre = (s: unknown) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const correoDeCliente = (clientes: any[], nombre: unknown) => { const c = clientes.find((k) => k && normNombre(k.nombre) === normNombre(nombre)); return c ? String(c.correo || "").trim() : ""; };
const correoValido = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
function textoCobranza(x: any, dias: number, saldo: number, empresa = "SEREIN GROUP") {
  // Textos redactados por Fernanda (2026-12-22); mismos que src/alarmas.js.
  const etapa = etapaCobranza(dias);
  const formal = etapa === "boletin" || etapa === "revision";
  const bruto = brutoDe(x);
  const venc = dias >= 0 ? ` · vence el ${fechaCL(x.vencimiento)}` : ` · vencida el ${fechaCL(x.vencimiento)} (${-dias} día${-dias === 1 ? "" : "s"} de atraso)`;
  const detalle = `• Factura N° ${x.numero}${x.oc ? ` · OC ${x.oc}` : ""} · emitida el ${fechaCL(x.fecha_emision)}${venc} · ${clp(bruto)}${saldo < bruto ? ` (saldo pendiente ${clp(saldo)})` : ""}`;
  const factoring = x.estado === "Factoring" ? `\n\nImportante: esta factura fue cedida a factoring, por lo que el pago debe hacerse a la entidad de factoring indicada en el documento, no a ${empresa}.` : "";
  const nombre = String(x.cliente || "").trim() || "cliente";
  const firma = `Saludos cordiales,\n\nDepartamento de Administración y Finanzas\n${empresa}`;
  if (formal) {
    const asunto = `${empresa} · Saldo vencido · Factura N° ${x.numero}`;
    const cuerpo = `Estimado/a ${nombre}:\n\nJunto con saludar y esperando que se encuentre muy bien, nos ponemos nuevamente en contacto respecto a los siguientes documentos, que a la fecha mantienen un saldo vencido pendiente de regularización.\n\n${detalle}${factoring}\n\nAgradeceríamos contar a la brevedad con una programación de pago o, en caso de que los documentos ya se encuentren cancelados, recibir el comprobante de pago en respuesta a este mismo correo.\n\nAsimismo, informamos que, de acuerdo con nuestras políticas internas de crédito y cobranza, los documentos que superen los ${DIAS_BOLETIN} días de atraso estarán sujetos a gestiones adicionales de cobranza, incluida su eventual publicación en el Boletín Comercial, cuando legalmente proceda.\n\nNuestro interés es mantener una buena relación comercial y evitar llegar a dichas instancias, por lo que agradecemos su colaboración para regularizar los saldos pendientes.\n\nQuedamos atentos a su pronta respuesta.\n\n${firma}`;
    return { etapa, asunto, cuerpo };
  }
  const asunto = `${empresa} · ${etapa === "segundo" ? "Reiteración: programación" : "Programación"} de pago · Factura N° ${x.numero}`;
  const cuerpo = `Estimado/a ${nombre}:\n\nJunto con saludar y esperando que se encuentre muy bien, quisiera solicitar información respecto a la programación de pago de los siguientes documentos, que a la fecha figuran pendientes en nuestro sistema.\n\n${detalle}${factoring}\n\nAgradeceríamos confirmar la fecha estimada de pago o, en caso de que los documentos ya se encuentren cancelados, enviar el comprobante de pago en respuesta a este mismo correo, con el fin de actualizar nuestros registros.\n\nDesde ya, agradecemos su gestión y quedamos atentos a sus comentarios.\n\n${firma}`;
  return { etapa, asunto, cuerpo };
}
// ---------- Pendientes de limpieza de datos (2026-12-21) ----------
// Mismas reglas que src/alarmas.js › pendientesLimpieza: van en el correo con su encargado.
const DIAS_GRACIA_OT = 7;
const ventaNetaOT = (ot: any) => { const cot = num(ot.montoCotizado); const vs = Array.isArray(ot.ventas) ? ot.ventas : []; if (!vs.length) return cot; const fact = vs.reduce((a: number, v: any) => a + num(v.neta), 0); return ot.estado === "Cerrada" ? fact : Math.max(cot, fact); };
const otConFactura = (ot: any) => (Array.isArray(ot.ventas) ? ot.ventas : []).some((v: any) => String(v.folio || "").trim() && v.folio !== "s/f");
const otVigente = (ot: any) => ot && !ot.eliminada && !ot.porRevisar;
const folioDe = (x: unknown) => String(x || "").replace(/\D/g, "");
type Grupo = { titulo: string; encargado: string; donde: string; items: string[] };
function pendientesLimpieza(ots: any[], ocs: any[], sinFactura: any[], sinCorreo: any[], cotizaciones: any[], hoy: string): Grupo[] {
  const g: Grupo[] = [];
  const sinMonto = ots.filter((ot) => otVigente(ot) && ot.estado !== "Cerrada" && ventaNetaOT(ot) <= 0 && (!ot.fecha || (diasPara(ot.fecha, hoy) !== null && -(diasPara(ot.fecha, hoy) as number) >= DIAS_GRACIA_OT)));
  if (sinMonto.length) g.push({ titulo: "OT activas sin monto de venta", encargado: "Comercial / jefe de OT", donde: "Órdenes de Trabajo › ficha › Comercial", items: sinMonto.map((ot) => `${ot.numero} · ${ot.cliente || "—"} · ${ot.area || ""}`) });
  const cerradas = ots.filter((ot) => otVigente(ot) && ot.estado === "Cerrada" && !otConFactura(ot) && (num(ot.montoCotizado) > 0 || (Array.isArray(ot.ventas) && ot.ventas.length)));
  if (cerradas.length) g.push({ titulo: "OT cerradas sin factura", encargado: "Facturación", donde: "Órdenes de Trabajo › ficha › Comercial", items: cerradas.map((ot) => `${ot.numero} · ${ot.cliente || "—"} · ${clp(num(ot.montoCotizado))}`) });
  if (sinFactura.length) g.push({ titulo: "OC sin factura del proveedor", encargado: "Compras / Pagos", donde: "Órdenes de Compra › columna Factura", items: sinFactura.map((x) => `OC ${x.oc.numero} · ${x.oc.proveedor || "—"} · ${clp(x.total)} · hace ${x.dias} d`) });
  if (sinCorreo.length) g.push({ titulo: "Clientes con facturas por cobrar sin correo", encargado: "Finanzas / Comercial", donde: "Facturas › Cobranza › Clientes sin correo", items: sinCorreo.map((k) => `${k.cliente} · ${k.facturas} factura(s) · ${k.vencidas} vencida(s) · ${clp(k.saldo)}`) });
  const conOT = new Set(ots.filter(otVigente).flatMap((ot) => [folioDe(ot.cotizacion), folioDe(ot.numero)]).filter(Boolean));
  const aprobadas = cotizaciones.filter((c) => c && c.estado === "Aprobada" && folioDe(c.folio) && !conOT.has(folioDe(c.folio)));
  if (aprobadas.length) g.push({ titulo: "Cotizaciones aprobadas sin OT", encargado: "Comercial", donde: "Cotizaciones › Crear OT", items: aprobadas.map((c) => `COT ${c.folio} · ${c.cliente || "—"} · ${fechaCL(c.fecha)}`) });
  return g;
}
// Todas las vías (auto y las hechas a mano desde el ERP): si ella ya mandó la etapa, no se vuelve a proponer.
async function yaEnviadas(): Promise<Set<string>> {
  const r = await fetch(url() + "/rest/v1/cobranza_envios?select=area,numero,etapa&limit=5000", { headers: H() });
  if (!r.ok) return new Set();
  const filas = await r.json();
  return new Set((Array.isArray(filas) ? filas : []).map((f: any) => f.area + "|" + f.numero + "|" + f.etapa));
}
async function registrarEnvio(fila: Record<string, unknown>) {
  const r = await fetch(url() + "/rest/v1/cobranza_envios", { method: "POST", headers: { ...H(), Prefer: "return=minimal" }, body: JSON.stringify(fila) });
  return r.ok;
}
async function mandarCorreo(apiKey: string, from: string, copia: string[], para: string, asunto: string, cuerpo: string, pie: string) {
  const html = `<div style="font-family:Inter,Arial,sans-serif;color:#191C20;max-width:680px;line-height:1.5"><div style="border-bottom:3px solid #F77716;padding-bottom:8px;margin-bottom:14px;font-weight:700;letter-spacing:.5px">SEREIN GROUP</div><div style="white-space:pre-wrap;font-size:14px">${esc(cuerpo)}</div><div style="margin-top:18px;font-size:11px;color:#8A939E">${esc(pie)}</div></div>`;
  const payload: any = { from, to: [para], subject: asunto, html, text: cuerpo };
  if (copia.length) { payload.cc = copia; payload.reply_to = copia[0]; }
  const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error("Resend " + res.status + ": " + (await res.text()).slice(0, 160));
  const d = await res.json().catch(() => ({}));
  return d && d.id ? String(d.id) : null;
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
    const contactos = (await bloque("serein_contactos")) || {};
    const otsBloque = await bloque("serein_ots");
    const ots: any[] = Array.isArray(otsBloque) ? otsBloque : [];
    const cotBloque = await bloque("serein_cotizaciones");
    const cotizaciones: any[] = Array.isArray(cotBloque) ? cotBloque : [];
    const clientes: any[] = Array.isArray(contactos.clientes) ? contactos.clientes : [];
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
      cobros.push({ x, area, dias, saldo, factoring: x.estado === "Factoring", correo: correoDeCliente(clientes, x.cliente) });
    }
    cobros.sort((a, b) => a.dias - b.dias);

    const apiKey = (Deno.env.get("RESEND_API_KEY") || "").trim();
    const from = (Deno.env.get("ALERTAS_EMAIL_FROM") || "").trim();
    const to = (Deno.env.get("ALERTAS_EMAIL_TO") || "").trim();
    const fromCob = (Deno.env.get("COBRANZA_EMAIL_FROM") || from).trim();
    const copiaCob = (Deno.env.get("COBRANZA_EMAIL_TO") || to).split(",").map((s) => s.trim()).filter(correoValido);

    // --- Cobranza automática: una etapa por factura vencida, solo clientes con correo ---
    const enviadas: any[] = [], fallidas: any[] = [];
    // Desde el día 21 ya no se le escribe solo al cliente: pasa a revisión interna (sección aparte del resumen).
    const vencidasConCorreo = cobros.filter((c) => c.dias < 0 && c.dias > -DIAS_REVISION && correoValido(c.correo));
    const enRevision = cobros.filter((c) => c.dias <= -DIAS_REVISION);
    // Apagada salvo que el secreto COBRANZA_AUTO diga «on»: ella revisa cada correo antes de enviarlo.
    const cobranzaAuto = /^(on|si|sí|yes|true|1)$/i.test((Deno.env.get("COBRANZA_AUTO") || "").trim());
    const cobranzaApagada = !cobranzaAuto;
    const hacerCobranza = body.enviar !== false && body.cobranza !== false && cobranzaAuto && apiKey && fromCob;
    // Correos que tocan hoy y nadie ha mandado todavía (ni el ERP ni a mano): van al resumen como «por revisar».
    const hechas = vencidasConCorreo.length ? await yaEnviadas() : new Set<string>();
    const porRevisar: any[] = [];
    for (const c of vencidasConCorreo) {
      const t = textoCobranza(c.x, c.dias, c.saldo);
      if (hechas.has(c.area + "|" + c.x.numero + "|" + t.etapa)) continue;
      porRevisar.push({ numero: c.x.numero, cliente: c.x.cliente, correo: c.correo, etapa: t.etapa, asunto: t.asunto, saldo: c.saldo, dias: c.dias, area: c.area });
    }
    if (hacerCobranza && vencidasConCorreo.length) {
      let n = 0;
      for (const c of vencidasConCorreo) {
        const t = textoCobranza(c.x, c.dias, c.saldo);
        const clave = c.area + "|" + c.x.numero + "|" + t.etapa;
        if (hechas.has(clave)) continue;
        if (n >= 80) break; // tope por corrida, por si un día hay cientos
        try {
          const id = await mandarCorreo(apiKey, fromCob, copiaCob, c.correo, t.asunto, t.cuerpo, `Cobranza enviada por la administración de SEREIN Group · Factura N° ${c.x.numero} · ${nombreEtapa(t.etapa)}.`);
          await registrarEnvio({ area: c.area, factura_id: c.x.id ? String(c.x.id) : null, numero: String(c.x.numero), cliente: c.x.cliente || null, correo: c.correo, etapa: t.etapa, dias: c.dias, saldo: c.saldo, via: "auto", quien: acceso.quien, resend_id: id });
          enviadas.push({ numero: c.x.numero, cliente: c.x.cliente, correo: c.correo, etapa: t.etapa, saldo: c.saldo, dias: c.dias });
          n++;
          await new Promise((r) => setTimeout(r, 600)); // Resend: no más de ~2 por segundo
        } catch (e) { fallidas.push({ numero: c.x.numero, cliente: c.x.cliente, error: String((e as Error)?.message || e).slice(0, 160) }); }
      }
    }
    // Clientes con facturas por cobrar y sin correo: no reciben cobranza automática.
    const sinCorreoMap = new Map<string, any>();
    for (const c of cobros) { if (c.correo || !String(c.x.cliente || "").trim()) continue; const k = normNombre(c.x.cliente); const p = sinCorreoMap.get(k) || { cliente: String(c.x.cliente).trim(), facturas: 0, vencidas: 0, saldo: 0 }; p.facturas++; if (c.dias < 0) p.vencidas++; p.saldo += c.saldo; sinCorreoMap.set(k, p); }
    const sinCorreo = [...sinCorreoMap.values()].sort((a, b) => b.vencidas - a.vencidas || b.saldo - a.saldo);

    const limpieza = pendientesLimpieza(ots, ocs, sinFactura, sinCorreo, cotizaciones, hoy);
    const resumen = { hoy, cobranzaApagada, limpieza: limpieza.map((g) => ({ titulo: g.titulo, encargado: g.encargado, n: g.items.length })), pagos: pagos.length, pagosVencidos: pagos.filter((p) => (p.dias as number) < 0).length, sinFactura: sinFactura.length, cobros: cobros.length, cobrosVencidos: cobros.filter((c) => c.dias < 0).length, totalPagos: pagos.reduce((a, p) => a + p.total, 0), totalCobros: cobros.reduce((a, c) => a + c.saldo, 0), cobranzasEnviadas: enviadas.length, cobranzasFallidas: fallidas.length, cobranzasPorRevisar: porRevisar.length, clientesSinCorreo: sinCorreo.length, enviadas, fallidas, porRevisar: porRevisar.slice(0, 80), sinCorreo: sinCorreo.slice(0, 50) };
    const hay = pagos.length + sinFactura.length + cobros.length + limpieza.length > 0;
    if (body.enviar === false || !hay) return json({ ok: true, enviado: false, ...resumen, quien: acceso.quien });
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
      tabla(["OC", "Proveedor", "Emitida", "Total"], sinFactura.slice(0, 40).map((s) => `<tr><td ${td}><b>${esc(s.oc.numero)}</b></td><td ${td}>${esc(s.oc.proveedor || "—")}</td><td ${td}>${fechaCL(s.oc.fecha)} (hace ${s.dias} d)</td><td ${td}>${clp(s.total)}</td></tr>`)));
    if (cobros.length) html += seccion(`Cobros a clientes: ${cobros.length} factura(s) vencen en ${VENTANA} días o ya vencieron (${clp(resumen.totalCobros)})`, "#C5453D",
      tabla(["Factura", "Cliente", "Área", "Vencimiento", "Saldo", "Correo"], cobros.map((c) => `<tr><td ${td}><b>${esc(c.x.numero)}</b>${c.factoring ? " <span style='font-size:10px;color:#C2570B'>FACTORING</span>" : ""}</td><td ${td}>${esc(c.x.cliente || "—")}</td><td ${td}>${esc(c.area)}</td><td ${td} style="color:${col(c.dias)};font-weight:700">${fechaCL(c.x.vencimiento)} · ${txtDias(c.dias)}</td><td ${td}>${clp(c.saldo)}</td><td ${td}>${c.correo ? esc(c.correo) : "<span style='color:#C5453D'>sin correo</span>"}</td></tr>`)));
    if (porRevisar.length) html += seccion(`Correos de cobranza para revisar y enviar hoy: ${porRevisar.length} (no se mandan solos)`, "#1F5FA8",
      tabla(["Factura", "Cliente", "Etapa", "Saldo", "Correo del cliente"], porRevisar.slice(0, 60).map((e) => `<tr><td ${td}><b>${esc(e.numero)}</b></td><td ${td}>${esc(e.cliente || "—")}</td><td ${td}>${esc(nombreEtapa(e.etapa))}</td><td ${td}>${clp(e.saldo)}</td><td ${td}>${esc(e.correo)}</td></tr>`)) + `<div style="font-size:12px;color:#6B7280;margin-top:4px">En el ERP: Facturas › Cobranza › «Para revisar hoy». Cada uno se abre como borrador: se corrige el texto, se elige el tono y se envía.</div>`);
    if (enviadas.length || fallidas.length) html += seccion(`Cobranzas enviadas hoy a clientes: ${enviadas.length}${fallidas.length ? ` · ${fallidas.length} con error` : ""}`, "#1B6E3A",
      tabla(["Factura", "Cliente", "Etapa", "Saldo", "Correo"], [...enviadas.map((e) => `<tr><td ${td}><b>${esc(e.numero)}</b></td><td ${td}>${esc(e.cliente || "—")}</td><td ${td}>${esc(nombreEtapa(e.etapa))}</td><td ${td}>${clp(e.saldo)}</td><td ${td}>${esc(e.correo)}</td></tr>`), ...fallidas.map((f) => `<tr><td ${td}><b>${esc(f.numero)}</b></td><td ${td}>${esc(f.cliente || "—")}</td><td ${td} colspan="3" style="color:#C5453D">No se pudo enviar: ${esc(f.error)}</td></tr>`)]));
    if (enRevision.length) html += seccion(`Revisión interna: ${enRevision.length} factura(s) con ${DIAS_REVISION} días o más de atraso (ya no reciben correo automático)`, "#5B4A8A",
      tabla(["Factura", "Cliente", "Área", "Vencimiento", "Saldo"], enRevision.map((c) => `<tr><td ${td}><b>${esc(c.x.numero)}</b></td><td ${td}>${esc(c.x.cliente || "—")}</td><td ${td}>${esc(c.area)}</td><td ${td} style="color:#C5453D;font-weight:700">${fechaCL(c.x.vencimiento)} · ${txtDias(c.dias)}</td><td ${td}>${clp(c.saldo)}</td></tr>`)) + `<div style="font-size:12px;color:#6B7280;margin-top:4px">Decidir las gestiones de cobranza que correspondan (Boletín Comercial u otras). En el ERP: Facturas › Cobranza, botón de correo para escribir uno a mano.</div>`);
    if (sinCorreo.length) html += seccion(`Clientes sin correo (${sinCorreo.length}): no reciben la cobranza automática`, "#D9600A",
      tabla(["Cliente", "Facturas", "Vencidas", "Saldo"], sinCorreo.slice(0, 40).map((k) => `<tr><td ${td}><b>${esc(k.cliente)}</b></td><td ${td}>${k.facturas}</td><td ${td} style="color:${k.vencidas ? "#C5453D" : "#191C20"}">${k.vencidas}</td><td ${td}>${clp(k.saldo)}</td></tr>`)) + `<div style="font-size:12px;color:#6B7280;margin-top:4px">Se cargan en el ERP: Facturas › Cobranza › «Clientes sin correo» (o en Clientes y Proveedores).</div>`);
    if (limpieza.length) html += seccion(`Datos por limpiar (${limpieza.reduce((a, g) => a + g.items.length, 0)}): quién y dónde`, "#8A5A0B",
      limpieza.map((g) => `<div style="margin:8px 0 10px"><div style="font-size:13px"><b>${esc(g.titulo)}</b> (${g.items.length}) · <span style="color:#B7791F;font-weight:700">${esc(g.encargado)}</span> · <span style="color:#6B7280">${esc(g.donde)}</span></div><div style="font-size:12px;color:#374151;margin-top:3px">${g.items.slice(0, 12).map(esc).join(" &nbsp;|&nbsp; ")}${g.items.length > 12 ? ` &nbsp;|&nbsp; <i>y ${g.items.length - 12} más (se ven en el ERP)</i>` : ""}</div></div>`).join(""));
    html += `<div style="margin-top:18px;font-size:11px;color:#8A939E">Se revisa cada mañana. Calendario de cobranza: correo amable al día 1, reiteración al día 7, correo formal al día ${DIAS_FORMAL} y revisión interna desde el día ${DIAS_REVISION}; cada etapa se propone una sola vez. ${cobranzaApagada ? "Ningún correo se manda solo al cliente: la administración los revisa y envía desde el ERP." : "Envío automático ENCENDIDO (secreto COBRANZA_AUTO=on)."} En el ERP: Proveedores y Pagos › Resumen, Órdenes de Compra (columna Factura) y Facturas › Cobranza.</div></div>`;
    const asunto = `[ERP Serein] ${resumen.pagosVencidos + resumen.cobrosVencidos > 0 ? "VENCIDOS · " : ""}${pagos.length} pago(s), ${cobros.length} cobro(s), ${porRevisar.length} cobranza(s) por revisar${enviadas.length ? `, ${enviadas.length} enviada(s)` : ""}, ${sinFactura.length} OC sin factura · ${fechaCL(hoy)}`;
    const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: to.split(",").map((s) => s.trim()).filter(Boolean), subject: asunto, html }) });
    if (!res.ok) return json({ ok: false, error: "Resend respondió " + res.status + ": " + (await res.text()).slice(0, 200), ...resumen });
    return json({ ok: true, enviado: true, ...resumen, quien: acceso.quien });
  } catch (err) {
    console.error("alertas-diarias error:", err);
    return json({ ok: false, error: String((err as Error)?.message || err) });
  }
});
