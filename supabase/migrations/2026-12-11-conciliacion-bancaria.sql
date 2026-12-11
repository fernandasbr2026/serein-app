-- Conciliación bancaria (2026-12-11). Solo agrega columnas; no borra ni renombra nada.
-- movimientos_bancarios.conciliacion: con qué se concilió el movimiento
--   { tipo: 'facturas'|'traspaso'|'sin_documento', modo: 'completa'|'repartir',
--     docs: [{ tipo: 'compra'|'venta', id, folio, rut, nombre, monto }], par_id, diferencia, fecha, por }
alter table public.movimientos_bancarios add column if not exists conciliacion jsonb;
alter table public.movimientos_bancarios add column if not exists conciliado_en timestamptz;
-- Abonos recibidos/pagados por factura (permiten pagos parciales) y de dónde salió el pago.
alter table public.libro_compras add column if not exists abonado numeric not null default 0;
alter table public.libro_compras add column if not exists fecha_pago date;
alter table public.libro_compras add column if not exists banco_pago text;
alter table public.libro_ventas  add column if not exists abonado numeric not null default 0;
alter table public.libro_ventas  add column if not exists fecha_pago date;
alter table public.libro_ventas  add column if not exists banco_pago text;
create index if not exists idx_mb_conciliado on public.movimientos_bancarios ((conciliacion is not null));
