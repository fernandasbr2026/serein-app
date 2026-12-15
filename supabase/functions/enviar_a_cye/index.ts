/* =============================================================================
   enviar_a_cye · función de borde para SU Supabase (la del cliente)
   La llama el botón «Enviar a CyE» de su sistema, con la sesión del usuario. Esta función le agrega la llave de su
   empresa (que vive solo aquí, como secreto CYE_LLAVE: nunca en el navegador), la manda a CyE y anota el resultado
   en cye_envios.

   Publicar:   supabase functions deploy enviar_a_cye            (verify_jwt queda en true: solo usuarios con sesión)
   Secretos:   supabase secrets set CYE_LLAVE=<la llave que les entregó CyE por otro canal>
               (o en el panel: Edge Functions › Secrets). SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya vienen.

   Desde su pantalla:
     const { data, error } = await supabase.functions.invoke('enviar_a_cye', { body: { ficha_id: '<id de cye_fichas>' } });
   o, si arman el envío desde su propia tabla de personal (ver campos.json):
     await supabase.functions.invoke('enviar_a_cye', { body: {
       tipo: 'ficha' | 'contrato' | 'anexo', referencia: '<su id>', prueba: false,
       trabajador: { rut, nombres, … }, contrato: { cargo, … }, anexo: { … },
       documento: { bucket: '<su bucket>', ruta: '<ruta del PDF>', nombre: 'Contrato.pdf' }   // o { nombre, base64 }
     } });
     await supabase.functions.invoke('enviar_a_cye', { body: { accion: 'estado', referencia: '<su id>', tipo: 'ficha' } });
   Respuesta: la de CyE → { ok, id, estado, faltan: [...], aviso }  o  { ok:false, error }.
   ============================================================================= */

const CYE_URL = Deno.env.get('CYE_URL') || 'https://rrslsblamnsizszlvjrp.supabase.co/functions/v1/ingreso_entrada';
const CYE_LLAVE = Deno.env.get('CYE_LLAVE') || '';
const URL_SB = Deno.env.get('SUPABASE_URL') || '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, 'Content-Type': 'application/json' } });
const rest = (path: string, init: RequestInit = {}) =>
  fetch(URL_SB + '/rest/v1/' + path, { ...init, headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json', ...(init.headers || {}) } });

/* de una fila de cye_fichas al formato de CyE: columnas sin prefijo → trabajador; con c_ → contrato */
function desdeFicha(f: Record<string, unknown>) {
  const trabajador: Record<string, unknown> = {}, contrato: Record<string, unknown> = {};
  const fuera = new Set(['id', 'estado', 'creado_por', 'creado_at', 'actualizado_at']);
  for (const [k, v] of Object.entries(f)) {
    if (fuera.has(k) || v === null || v === '') continue;
    if (k.startsWith('c_')) contrato[k.slice(2)] = v; else trabajador[k] = v;
  }
  return { tipo: 'ficha', referencia: String(f.id), trabajador, contrato };
}

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Usa POST' }, 405);
  if (!CYE_LLAVE) return json({ ok: false, error: 'Falta el secreto CYE_LLAVE en esta función' }, 500);
  try {
    /* quién envía (la sesión ya la revisó Supabase: verify_jwt = true) */
    const u = await fetch(URL_SB + '/auth/v1/user', { headers: { apikey: SERVICE, Authorization: req.headers.get('Authorization') || '' } });
    const user = u.ok ? await u.json() : null;
    if (!user?.id) return json({ ok: false, error: 'Sin sesión' }, 401);

    const B = await req.json().catch(() => ({}));
    let cuerpo: any;
    if (B.accion === 'estado') {
      cuerpo = { accion: 'estado', id: B.id, referencia: B.referencia, tipo: B.tipo };
    } else if (B.ficha_id) {
      const r = await rest('cye_fichas?id=eq.' + encodeURIComponent(B.ficha_id) + '&select=*');
      const f = (await r.json())[0];
      if (!f) return json({ ok: false, error: 'No existe esa ficha' }, 404);
      cuerpo = { ...desdeFicha(f), prueba: B.prueba === true };
    } else {
      cuerpo = { tipo: B.tipo, referencia: String(B.referencia || ''), prueba: B.prueba === true, trabajador: B.trabajador || {}, contrato: B.contrato || {}, anexo: B.anexo || undefined };
    }
    /* el PDF: o viene en base64, o se toma de su propio storage */
    const D = B.documento;
    if (D && D.base64) cuerpo.documento = { nombre: D.nombre || 'documento.pdf', tipo_mime: 'application/pdf', base64: D.base64 };
    else if (D && D.bucket && D.ruta) {
      const r = await fetch(URL_SB + '/storage/v1/object/' + D.bucket + '/' + String(D.ruta).split('/').map(encodeURIComponent).join('/'), { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE } });
      if (!r.ok) return json({ ok: false, error: 'No se pudo leer el PDF de su storage (' + r.status + ')' }, 500);
      cuerpo.documento = { nombre: D.nombre || String(D.ruta).split('/').pop(), tipo_mime: 'application/pdf', base64: b64(new Uint8Array(await r.arrayBuffer())) };
    }

    /* a CyE */
    const resp = await fetch(CYE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cye-llave': CYE_LLAVE }, body: JSON.stringify(cuerpo) });
    const R = await resp.json().catch(() => ({ ok: false, error: 'CyE respondió ' + resp.status }));
    if (B.accion === 'estado') return json(R, resp.status);

    /* anotar el envío */
    const t = cuerpo.trabajador || {};
    const estado = !R.ok ? 'error' : (R.faltan && R.faltan.length ? 'con_observaciones' : 'enviada');
    await rest('cye_envios', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      referencia: cuerpo.referencia || '', tipo: cuerpo.tipo, rut: String(t.rut || ''), nombre: [t.nombres, t.apellido_paterno, t.apellido_materno].filter(Boolean).join(' '),
      enviado_por: user.id, ok: !!R.ok, cye_id: R.id || null, faltan: R.faltan || [], respuesta: R, estado: cuerpo.prueba ? 'prueba' : estado,
    }) });
    if (B.ficha_id && R.ok && !cuerpo.prueba) await rest('cye_fichas?id=eq.' + encodeURIComponent(B.ficha_id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado, actualizado_at: new Date().toISOString() }) });
    return json(R, resp.status);
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
