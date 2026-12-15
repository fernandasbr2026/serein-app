-- 2026-12-15 · Conexión con CyE Consultores (kit entregado por CyE, 01_tablas.sql).
-- Cambio respecto del kit: las políticas quedan solo para gerencia/admin (public.es_gerencia_o_admin())
-- (el kit decía «ajústenlas a sus roles»): las fichas llevan datos sensibles.
-- Todo aditivo: no toca tablas existentes.
-- =============================================================================
-- 01_tablas.sql · se corre UNA vez en el SQL Editor de SU Supabase (el del cliente, no el de CyE).
-- Crea:
--   1. cye_envios  · cada envío a CyE y lo que CyE devuelve (contrato firmado, comprobante de la DT).
--   2. cye_fichas  · la ficha de ingreso del trabajador, campo por campo (si ya tienen una tabla de
--                    personal con estos datos, NO la creen: usen la suya y armen el envío desde ahí).
--   3. el bucket privado 'cye' donde llegan los PDF que devuelve CyE.
-- Las políticas de abajo dejan leer y escribir a cualquier usuario con sesión de SU sistema:
-- ajústenlas a sus roles (por ejemplo, solo RR.HH.).
-- =============================================================================

create table if not exists public.cye_envios (
  id uuid primary key default gen_random_uuid(),
  referencia text not null,                       -- su id de la ficha/contrato/anexo (la misma que se manda a CyE)
  tipo text not null check (tipo in ('ficha','contrato','anexo')),
  rut text not null default '',
  nombre text not null default '',
  enviado_por uuid default auth.uid(),
  enviado_at timestamptz not null default now(),
  ok boolean,                                     -- CyE lo recibió
  cye_id uuid,                                    -- el número con que CyE lo guardó
  faltan text[] not null default '{}',            -- lo que CyE dice que falta o vino mal
  respuesta jsonb,                                -- la respuesta completa de CyE
  estado text not null default 'enviada',         -- enviada · con_observaciones · error · aceptada · rechazada · firmado · registrado_dt
  contrato_firmado_ruta text,                     -- bucket cye: el PDF firmado que devuelve CyE
  comprobante_dt_ruta text,                       -- bucket cye: el comprobante del registro en la DT
  devuelto_at timestamptz
);
alter table public.cye_envios enable row level security;
create index if not exists cye_envios_ref on public.cye_envios (referencia, enviado_at desc);
drop policy if exists cye_envios_lee on public.cye_envios;
create policy cye_envios_lee on public.cye_envios for select to authenticated
  using (public.es_gerencia_o_admin());
-- (los inserta y actualiza solo la función enviar_a_cye / recibir_de_cye con la llave de servicio)

create table if not exists public.cye_fichas (
  id uuid primary key default gen_random_uuid(),   -- es la 'referencia' que se manda a CyE
  -- trabajador
  rut text,                                               -- Identifica al trabajador en el contrato, Previred, el LRE y la DT. Se…
  nombres text,                                           -- Contrato y registro en la DT.
  apellido_paterno text,                                  -- Contrato y registro en la DT.
  apellido_materno text,                                  -- Contrato y registro en la DT.
  fecha_nacimiento date,                                  -- Contrato, Previred (seguro de invalidez y sobrevivencia) y DT.
  sexo text,                                              -- Previred, LRE y DT.
  nacionalidad text,                                      -- Contrato y DT. Extranjeros: país.
  estado_civil text,                                      -- Contrato.
  telefono text,                                          -- Celular de 9 dígitos que empieza en 9. Mi DT no registra el contrato…
  email text,                                             -- Firma electrónica del contrato y envío de liquidaciones. Muy…
  direccion text,                                         -- Contrato y DT. Calle y número.
  comuna text,                                            -- Contrato, DT y Previred.
  region text,                                            -- DT.
  afp text,                                               -- Liquidación y Previred.
  salud text,                                             -- Liquidación y Previred. 'Fonasa' o el nombre de la isapre.
  isapre_plan_uf numeric,                                 -- Valor del plan en UF, solo si es isapre.
  pensionado boolean not null default false,              -- Liquidación y Previred (cambia las cotizaciones).
  discapacidad boolean not null default false,            -- Inscrita en el Registro Nacional de la Discapacidad. Lo pide Mi DT al…
  pension_invalidez boolean not null default false,       -- Lo pide Mi DT y va al LRE. Es un dato sensible.
  cambio_domicilio boolean not null default false,        -- Si se cambió de domicilio para tomar este trabajo. Lo pide Mi DT.
  banco text,                                             -- Pago del sueldo.
  tipo_cuenta text,                                       -- Pago del sueldo.
  numero_cuenta text,                                     -- Pago del sueldo.
  -- contrato (con prefijo c_ para no confundir con los del trabajador)
  c_cargo text,                                           -- Contrato, LRE y DT.
  c_funciones text,                                       -- Contrato. Si no viene, CyE las redacta a partir del cargo.
  c_fecha_inicio date,                                    -- Contrato, Previred y DT.
  c_tipo text,                                            -- Contrato y DT.
  c_fecha_termino date,                                   -- Contrato a plazo fijo.
  c_obra text,                                            -- Contrato por obra o faena: qué obra.
  c_sueldo_base numeric,                                  -- Contrato y liquidación. Pesos al mes (o por día u hora si tipo_sueldo…
  c_tipo_sueldo text,                                     -- Contrato y liquidación. Si no viene: mensual.
  c_horas_semanales numeric,                              -- Contrato y DT. Máximo legal 42 desde el 26-04-2026.
  c_distribucion_jornada text,                            -- Contrato.
  c_turno text,                                           -- Jornada excepcional o por turnos, si corresponde.
  c_gratificacion text,                                   -- Contrato y liquidación. Si no viene: art50 (25% con tope de 4,75…
  c_colacion numeric,                                     -- Asignación de colación mensual (no imponible).
  c_movilizacion numeric,                                 -- Asignación de movilización mensual (no imponible).
  c_otros_haberes jsonb not null default '[]'::jsonb,     -- Contrato y liquidación.
  c_lugar_trabajo text,                                   -- Contrato y DT: dirección o faena y comuna.
  c_centro_costo text,                                    -- Contabilidad.
  c_firmado boolean not null default false,               -- Solo cuando ustedes mandan el contrato hecho (tipo 'contrato'): true si…
  c_observaciones text,                                   -- Lo que CyE deba saber.
  -- control
  estado text not null default 'borrador',        -- borrador · enviada · con_observaciones · aceptada · firmado · registrado_dt
  creado_por uuid default auth.uid(),
  creado_at timestamptz not null default now(),
  actualizado_at timestamptz not null default now()
);
alter table public.cye_fichas enable row level security;
drop policy if exists cye_fichas_todo on public.cye_fichas;
create policy cye_fichas_todo on public.cye_fichas for all to authenticated
  using (public.es_gerencia_o_admin())
  with check (public.es_gerencia_o_admin());

-- bucket privado para lo que devuelve CyE
insert into storage.buckets (id, name, public) values ('cye', 'cye', false) on conflict (id) do nothing;
drop policy if exists cye_bucket_lee on storage.objects;
create policy cye_bucket_lee on storage.objects for select to authenticated
  using (bucket_id = 'cye' and public.es_gerencia_o_admin());
