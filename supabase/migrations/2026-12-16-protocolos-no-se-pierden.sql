-- ============================================================
-- Los protocolos de calidad de una OT no se pierden de golpe (2026-12-16)
-- ------------------------------------------------------------
-- El 2026-12-15 la OT-995 (Metalium) perdió dos veces sus protocolos PGP (21 → 0 a las
-- 10:07 y otra vez a las 23:10; además 21 → 18 a las 17:54). Causa: una sesión con la OT
-- atrasada en pantalla la guardó y la fusión campo por campo (sync.js, fusionarOts3) tomó
-- la ausencia de `protocolos` como un borrado. Los protocolos viven anidados dentro de cada
-- OT, así que la protección de app_state (que cuenta registros de primer nivel) no lo veía.
--
-- Este trigger repara en vez de rechazar: si una OT tenía 2 o más protocolos y el guardado
-- la deja sin ninguno, o le quita 3 o más de una vez, se vuelven a poner los que había.
-- Borrar protocolos de a uno (lo normal) sigue permitido. Cada reparación queda en
-- app_state_historial con motivo 'protocolos repuestos: …'.
-- Todo aditivo: no cambia tablas ni los otros triggers.
-- ============================================================

create or replace function public.app_state_protocolos_no_se_pierden()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  viejo jsonb; nuevo jsonb; arreglado jsonb; reparadas text;
begin
  if NEW.id <> 'serein_ots' or OLD.value is not distinct from NEW.value then return NEW; end if;
  begin
    viejo := OLD.value::jsonb; nuevo := NEW.value::jsonb;
  exception when others then return NEW; end;
  if jsonb_typeof(viejo) <> 'array' or jsonb_typeof(nuevo) <> 'array' then return NEW; end if;

  with v as (
    select o->>'id' as id, o->'protocolos' as prot,
           coalesce(jsonb_array_length(case when jsonb_typeof(o->'protocolos') = 'array' then o->'protocolos' end), 0) as c
      from jsonb_array_elements(viejo) o),
  n as (
    select o, ord,
           coalesce(jsonb_array_length(case when jsonb_typeof(o->'protocolos') = 'array' then o->'protocolos' end), 0) as c
      from jsonb_array_elements(nuevo) with ordinality t(o, ord)),
  j as (
    select n.o, n.ord, n.c as nc, v.c as vc, v.prot,
           (v.c >= 2 and (n.c = 0 or v.c - n.c >= 3)) as reparar
      from n left join v on v.id = n.o->>'id')
  select jsonb_agg(case when reparar then o || jsonb_build_object('protocolos', prot) else o end order by ord),
         string_agg(case when reparar then coalesce(o->>'numero', o->>'id') || ' de ' || nc || ' a ' || vc end, ', ')
    into arreglado, reparadas
    from j;

  if reparadas is not null then
    insert into app_state_historial (id, value, updated_at, motivo)
      values (OLD.id, OLD.value, OLD.updated_at, 'protocolos repuestos: ' || reparadas);
    NEW.value := arreglado::text;
  end if;
  return NEW;
end $$;

drop trigger if exists app_state_protocolos_trg on public.app_state;
create trigger app_state_protocolos_trg
  before update on public.app_state
  for each row execute function public.app_state_protocolos_no_se_pierden();

-- Verificación (solo lectura): triggers activos sobre app_state
select tgname from pg_trigger where tgrelid = 'public.app_state'::regclass and not tgisinternal order by 1;
