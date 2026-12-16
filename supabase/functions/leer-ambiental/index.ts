// ============================================================
// SEREIN · Lectura de la foto ambiental con IA
// Supabase Edge Function — leer-ambiental
// ============================================================
// Jocelyn fotografía el instrumento (higrómetro / termómetro de contacto /
// medidor de punto de rocío) antes de cada capa. Esta función mira la foto
// y devuelve los valores que se ven en la pantalla: % humedad, T° ambiente,
// T° de la pieza (superficie), punto de rocío y la hora si aparece. Nunca
// escribe en la base: la app precarga los valores marcados «leídos de la
// foto» y la persona los confirma o corrige.
//
// Requiere el secreto ANTHROPIC_API_KEY (el mismo de extraer-oc y compañía).
// ============================================================

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MODEL = "claude-sonnet-5";

const PROMPT = `Estás mirando la foto de un instrumento de medición ambiental tomada en una planta de granallado y pintura industrial en Chile (SEREIN Group). Puede ser un termohigrómetro, un medidor de punto de rocío (tipo Elcometer 319, PosiTector DPM, Testo, PCE) o un termómetro de contacto o infrarrojo. También puede haber más de un instrumento, o una pizarra o papel con los valores escritos a mano.

Devuelve SOLO un JSON con EXACTAMENTE esta forma (sin markdown ni comentarios):
{
  "humedad": number | null,
  "tAmbiente": number | null,
  "tPieza": number | null,
  "ptoRocio": number | null,
  "hora": string | null,
  "fecha": string | null,
  "instrumento": string | null,
  "confianza": "alta" | "media" | "baja",
  "notas": string
}

Reglas:
- "humedad": humedad relativa en % (RH, %RH, Hr). "tAmbiente": temperatura del aire en °C (Ta, Air, Amb, T). "tPieza": temperatura de la superficie o pieza en °C (Ts, Surface, Sup, T superficie). "ptoRocio": punto de rocío en °C (Td, Dew, DP, PR). Si el instrumento muestra la diferencia Ts-Td no la confundas con el punto de rocío.
- Si la temperatura está en °F, conviértela a °C con un decimal.
- "hora" en formato HH:MM de 24 horas y "fecha" en AAAA-MM-DD, solo si se ven en la pantalla del instrumento o escritas; si no, null.
- "instrumento": marca o modelo si se lee; si no, una descripción corta ("termohigrómetro digital").
- Si un número no se lee con claridad, pon null en ese campo y explícalo en "notas"; es mejor dejarlo vacío que adivinar. La confianza es "baja" si algún valor importante quedó en duda.
- Si la foto no muestra ningún instrumento ni valores, deja todo en null, confianza "baja" y dilo en "notas".
- Responde SOLO el JSON.`;

const MIME_IMAGEN = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

// Autorización (mismo criterio que las otras funciones de IA del ERP, auditoría 2026-10-27).
const PERMITIDOS: string[] = ["gerencia", "admin", "comercial", "proyectos", "jefe", "supervisor"];
const MAX_ARCHIVOS = 3;
const MAX_MB_ARCHIVOS = 12;
async function autorizarPeticion(req: Request): Promise<{ ok: true; uid: string; tipo: string } | { ok: false; error: string }> {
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
    if (!tipo || !PERMITIDOS.includes(tipo)) return { ok: false, error: "Tu perfil no tiene permiso para usar esta función." };
    return { ok: true, uid, tipo };
  } catch (_e) { return { ok: false, error: "No se pudo comprobar tu sesión. Inténtalo de nuevo." }; }
}
function limitarArchivos(archivos: any[]) {
  if (!Array.isArray(archivos)) return;
  if (archivos.length > MAX_ARCHIVOS) throw new Error("Máximo " + MAX_ARCHIVOS + " fotos por lectura.");
  const bytes = archivos.reduce((a: number, x: any) => a + Math.floor(String((x && x.base64) || "").length * 3 / 4), 0);
  if (bytes > MAX_MB_ARCHIVOS * 1024 * 1024) throw new Error("Las fotos superan " + MAX_MB_ARCHIVOS + " MB: súbelas con menor resolución.");
}
async function registrarUsoIA(funcion: string, modelo: string | null, uso: any, referencia: string, ok: boolean, error?: string) {
  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const srv = (Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
    await fetch(url + "/rest/v1/ia_uso", {
      method: "POST",
      headers: { apikey: srv, Authorization: "Bearer " + srv, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        funcion, modelo,
        tokens_entrada: uso?.input_tokens ?? null, tokens_salida: uso?.output_tokens ?? null,
        tokens_cache_escritura: uso?.cache_creation_input_tokens ?? null, tokens_cache_lectura: uso?.cache_read_input_tokens ?? null,
        referencia, ok, error: error ? String(error).slice(0, 300) : null,
      }),
    });
  } catch (_e) { /* sin registro */ }
}

const num = (v: any) => { if (v === null || v === undefined || v === "") return null; const n = Number(String(v).replace(",", ".").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? Math.round(n * 10) / 10 : null; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const acceso = await autorizarPeticion(req);
  if (!acceso.ok) return new Response(JSON.stringify({ ok: false, error: acceso.error }), { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
  if (req.method !== "POST") return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), { status: 405, headers: { ...CORS, "Content-Type": "application/json" } });

  try {
    const apiKey = (Deno.env.get("ANTHROPIC_API_KEY") || "").trim();
    if (!apiKey) throw new Error("Falta el secreto ANTHROPIC_API_KEY en este proyecto Supabase (Edge Functions > Secrets).");
    const body = await req.json();
    const archivos = Array.isArray(body.archivos) ? body.archivos : [];
    limitarArchivos(archivos);
    if (!archivos.length) throw new Error("Falta la foto.");
    const contenido = archivos.filter((a: any) => MIME_IMAGEN.has(a.mimeType || "")).map((a: any) => ({ type: "image", source: { type: "base64", media_type: a.mimeType, data: a.base64 } }));
    if (!contenido.length) throw new Error("La foto debe ser JPG, PNG o WEBP.");

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 600, messages: [{ role: "user", content: [...contenido, { type: "text", text: PROMPT }] }] }),
    });
    if (!res.ok) { const detalle = await res.text(); registrarUsoIA("leer-ambiental", MODEL, null, acceso.uid, false, detalle.slice(0, 200)); throw new Error("La IA respondió " + res.status + ": " + detalle.slice(0, 300)); }
    const data = await res.json();
    registrarUsoIA("leer-ambiental", MODEL, data && data.usage, acceso.uid, true);
    const texto = (data.content || []).map((b: any) => b.text || "").join("").trim();
    const limpio = texto.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
    let d: any;
    try { d = JSON.parse(limpio); } catch (_e) { throw new Error("La IA no devolvió un JSON válido: " + limpio.slice(0, 200)); }
    const datos = {
      humedad: num(d.humedad), tAmbiente: num(d.tAmbiente), tPieza: num(d.tPieza), ptoRocio: num(d.ptoRocio),
      hora: typeof d.hora === "string" && /^\d{1,2}:\d{2}/.test(d.hora) ? d.hora.slice(0, 5).padStart(5, "0") : null,
      fecha: typeof d.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? d.fecha : null,
      instrumento: d.instrumento ? String(d.instrumento).slice(0, 80) : null,
      confianza: ["alta", "media", "baja"].includes(d.confianza) ? d.confianza : "media",
      notas: d.notas ? String(d.notas).slice(0, 300) : "",
    };
    return new Response(JSON.stringify({ ok: true, datos }), { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("leer-ambiental error:", err);
    return new Response(JSON.stringify({ ok: false, error: String((err as any)?.message || err) }), { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
  }
});
