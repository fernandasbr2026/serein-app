-- 2026-12-12 · Correos: en cada orden de compra recibida de un cliente se anota si ya se facturó y con qué factura.
-- Solo agrega columnas; no borra ni renombra nada.
alter table public.correo_documentos add column if not exists facturada boolean not null default false;
alter table public.correo_documentos add column if not exists factura_folio text;
alter table public.correo_documentos add column if not exists factura_fecha date;
-- Libro de Compras: de dónde salió cada factura (xml = subida como DTE del SII desde Órdenes de Compra).
alter table public.libro_compras add column if not exists origen text;
