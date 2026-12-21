-- ============================================================
-- Registros anidados de una OT no se pierden por una pantalla atrasada (2026-12-22)
-- ------------------------------------------------------------
-- Fernanda: «desaparecen los registros que va haciendo la gente». En la nube no se borró
-- ningún bloque ni protocolo en 3 días (historial revisado): lo que pasa es que una pestaña
-- con la OT atrasada (dormida, o el celular) guarda su lista de protocolos o fotos COMPLETA
-- al agregar uno nuevo, y el registro que otra persona acababa de crear sale con el mismo
-- conteo (uno entra, uno sale). El freno de app_state cuenta registros de primer nivel y
-- el trigger anterior solo reponía protocolos cuando quedaban en 0 o bajaban 3 o más.
--
-- La corrección de fondo va en el ERP (sync.js y OTModule.jsx: las listas con id se fusionan
-- registro por registro). Este trigger es el segundo freno, para las pestañas que sigan con
-- la versión anterior hasta que recarguen: en `protocolos` y `fotos` de cada OT, si en un
-- mismo guardado se PIERDE al menos un registro y se GANA al menos otro (la firma de una
-- lista atrasada: en el ERP cada guardado agrega o quita UNO, nunca las dos cosas), los
-- perdidos se vuelven a poner. Borrar de a uno sigue permitido. Se mantienen las reglas
-- anteriores (vaciado, 3 o más de golpe). Cada reparación queda en app_state_historial.
-- Todo aditivo: reemplaza la función del trigger existente, no toca tablas.
-- ============================================================

create or replace function public.app_state_protocolos_no_se_pierden()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  viejo jsonb; nuevo jsonb; salida jsonb := '[]'::jsonb; o jsonb; v jsonb; campo text;
  va jsonb; na jsonb; perdidos jsonb; nganados int; nperdidos int; cv int; cn int;
  reparadas text := ''; viejos_por_id jsonb := '{}'::jsonb;
begin
  if NEW.id <> 'serein_ots' or OLD.value is not distinct from NEW.value then return NEW; end if;
  begin viejo := OLD.value::jsonb; nuevo := NEW.value::jsonb; exception when others then return NEW; end;
  if jsonb_typeof(viejo) <> 'array' or jsonb_typeof(nuevo) <> 'array' then return NEW; end if;

  select coalesce(jsonb_object_agg(x->>'id', x), '{}'::jsonb) into viejos_por_id
    from jsonb_array_elements(viejo) x where x ? 'id';

  for o in select * from jsonb_array_elements(nuevo) loop
    v := viejos_por_id -> (o->>'id');
    if v is not null then
      foreach campo in array array['protocolos', 'fotos'] loop
        va := case when jsonb_typeof(v->campo) = 'array' then v->campo else '[]'::jsonb end;
        na := case when jsonb_typeof(o->campo) = 'array' then o->campo else '[]'::jsonb end;
        cv := jsonb_array_length(va); cn := jsonb_array_length(na);
        if cv = 0 then continue; end if;
        -- Regla anterior (solo protocolos): vaciados o 3+ menos de golpe → se repone la lista entera.
        if campo = 'protocolos' and cv >= 2 and (cn = 0 or cv - cn >= 3) then
          o := o || jsonb_build_object(campo, va);
          reparadas := reparadas || coalesce(o->>'numero', o->>'id') || ' ' || campo || ' de ' || cn || ' a ' || cv || ', ';
          continue;
        end if;
        -- Regla nueva: se perdió al menos uno Y se ganó al menos otro en el mismo guardado → se reponen los perdidos.
        select coalesce(jsonb_agg(x), '[]'::jsonb), count(*) into perdidos, nperdidos
          from jsonb_array_elements(va) x
         where x ? 'id' and not exists (select 1 from jsonb_array_elements(na) y where y->>'id' = x->>'id');
        select count(*) into nganados
          from jsonb_array_elements(na) y
         where y ? 'id' and not exists (select 1 from jsonb_array_elements(va) x where x->>'id' = y->>'id');
        if nperdidos > 0 and nganados > 0 then
          o := o || jsonb_build_object(campo, na || perdidos);
          reparadas := reparadas || coalesce(o->>'numero', o->>'id') || ' ' || campo || ' repuestos ' || nperdidos || ', ';
        end if;
      end loop;
    end if;
    salida := salida || jsonb_build_array(o);
  end loop;

  if reparadas <> '' then
    insert into app_state_historial (id, value, updated_at, motivo)
      values (OLD.id, OLD.value, OLD.updated_at, 'protocolos repuestos: ' || rtrim(reparadas, ', '));
    NEW.value := salida::text;
  end if;
  return NEW;
end $$;

-- El trigger ya existe (2026-12-16); se vuelve a declarar por si acaso.
drop trigger if exists app_state_protocolos_trg on public.app_state;
create trigger app_state_protocolos_trg
  before update on public.app_state
  for each row execute function public.app_state_protocolos_no_se_pierden();

-- Verificación (solo lectura)
select tgname from pg_trigger where tgrelid = 'public.app_state'::regclass and not tgisinternal order by 1;
