-- ============================================================
-- OC del cliente (correo) → factura cruzada sola y OT creada sola (2026-12-16)
-- Todo aditivo: columnas nuevas en correo_documentos, nada se borra ni renombra.
-- ============================================================

-- Cruce automático con facturas de Santa Rosa / Istria / Proyectos / Libro de Ventas.
-- factura_auto: la marca la puso el cruce (no una persona). factura_origen: de dónde salió.
-- factura_quitada: alguien quitó una marca automática a mano; el cruce no la vuelve a poner.
alter table public.correo_documentos add column if not exists factura_auto boolean not null default false;
alter table public.correo_documentos add column if not exists factura_origen text;
alter table public.correo_documentos add column if not exists factura_quitada boolean not null default false;

-- OT creada automáticamente desde esta OC.
-- ot_numero: número de la OT (o 'pendiente:<ms>' mientras una sesión la está creando: así dos
-- sesiones abiertas no crean dos OT de la misma OC; si pasa de 10 min se considera abandonada).
-- ot_omitir: la persona eliminó la OT automática → esta OC no vuelve a generar otra.
alter table public.correo_documentos add column if not exists ot_numero text;
alter table public.correo_documentos add column if not exists ot_id text;
alter table public.correo_documentos add column if not exists ot_creada_en timestamptz;
alter table public.correo_documentos add column if not exists ot_omitir boolean not null default false;

create index if not exists correo_documentos_oc_sin_ot on public.correo_documentos (estado)
  where tipo = 'oc' and ot_numero is null and not ot_omitir;
