-- ============================================================
-- SEREIN · OC del cliente que llegan modificadas (2026-12-17)
-- Antes, una OC con el mismo número que ya estaba leída se guardaba como
-- «descartada / repetida», así que la primera versión ganaba siempre. Ahora
-- la función correos-ingresar guarda la versión nueva (si cambian montos,
-- detalle, NV o fecha), marca la anterior como reemplazada y hereda su OT;
-- el ERP pone al día la OT (ventasOT.js › aplicarOCRevisada). Todo aditivo.
-- ============================================================
alter table public.correo_documentos
  add column if not exists reemplaza_id uuid references public.correo_documentos(id),
  add column if not exists reemplazada_por uuid references public.correo_documentos(id),
  add column if not exists reemplazada_en timestamptz;
create index if not exists correo_documentos_reemplaza_idx on public.correo_documentos (reemplaza_id) where reemplaza_id is not null;
select count(*) filter (where reemplaza_id is not null) as revisiones from public.correo_documentos;
