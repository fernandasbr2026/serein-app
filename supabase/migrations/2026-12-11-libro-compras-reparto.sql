-- Prorrateo de compras (2026-12-11): una factura del libro repartida en varias OT / centros de costo.
-- Solo agrega una columna; no borra ni renombra nada.
--   reparto = [{ "ot": "1031", "cc": "A1", "pct": 50, "monto": 1225000 }, ...]  (null = una sola OT, como hasta hoy)
-- ot_id / cc_ot siguen guardando la PRIMERA parte, así lo que ya filtra por ot_id no se rompe.
alter table public.libro_compras add column if not exists reparto jsonb;
comment on column public.libro_compras.reparto is 'Prorrateo de la factura en varias OT/CC: [{ot,cc,pct,monto}]; null = una sola OT (ot_id/cc_ot).';
