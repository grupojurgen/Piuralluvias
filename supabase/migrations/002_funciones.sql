-- 002_funciones.sql — Funciones SECURITY DEFINER con search_path vacío
create or replace function public.consumir_cuota(p_clave text, p_max int, p_seg int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ventana timestamptz;
  v_n int;
begin
  v_ventana := to_timestamp(floor(extract(epoch from now()) / p_seg) * p_seg);
  insert into public.cuotas as c (clave, ventana) values (p_clave, v_ventana)
  on conflict (clave, ventana) do update set contador = c.contador + 1
  returning c.contador into v_n;
  return v_n <= p_max;
end
$$;

create or replace function public.crear_reporte(
  p_categoria public.categoria_reporte,
  p_lat numeric,
  p_lon numeric,
  p_cuenca text,
  p_nota text,
  p_origen text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.consumir_cuota('reporte:' || p_origen, 3, 600) then
    raise exception 'RATE_LIMIT';
  end if;

  insert into public.reportes_ciudadanos
    (categoria, lat, lon, cuenca_id, nota, origen_hash)
  values
    (p_categoria, round(p_lat, 3), round(p_lon, 3), p_cuenca, p_nota, p_origen)
  returning id into v_id;

  return v_id;
end
$$;

create or replace function public.confirmar_reporte(p_id uuid, p_origen text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total int;
begin
  if not public.consumir_cuota('confirma:' || p_origen, 10, 600) then
    raise exception 'RATE_LIMIT';
  end if;

  perform 1 from public.reportes_ciudadanos
   where id = p_id
     and estado = 'visible'
     and expira_en > now()
     and origen_hash <> p_origen
   for update;

  if not found then
    raise exception 'NO_CONFIRMABLE';
  end if;

  insert into public.confirmaciones_reporte (reporte_id, origen_hash)
  values (p_id, p_origen)
  on conflict do nothing;

  update public.reportes_ciudadanos
     set confirmaciones = (
       select count(*) from public.confirmaciones_reporte
        where reporte_id = p_id
     )
   where id = p_id
  returning confirmaciones into v_total;

  return v_total;
end
$$;
