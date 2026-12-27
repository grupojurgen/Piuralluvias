-- 006_endurecimiento.sql — Topes anti-saturación del mapa (auditoría Red Team, dic 2026)
--
-- Además de la cuota por origen (3 / 10 min), se limita:
--   * por celda de ~110 m (coordenadas a 3 decimales): 6 reportes por hora
--   * global: 600 reportes cada 10 minutos para todo el sistema
-- Así un atacante con muchas IPs no puede tapizar una calle ni el mapa entero con pines falsos.
-- create or replace conserva los GRANT/REVOKE de 003_rls.sql.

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
  v_lat numeric := round(p_lat, 3);
  v_lon numeric := round(p_lon, 3);
begin
  if not public.consumir_cuota('reporte:' || p_origen, 3, 600) then
    raise exception 'RATE_LIMIT';
  end if;

  if not public.consumir_cuota('celda:' || v_lat::text || ',' || v_lon::text, 6, 3600) then
    raise exception 'RATE_LIMIT_CELDA';
  end if;

  if not public.consumir_cuota('global', 600, 600) then
    raise exception 'RATE_LIMIT_GLOBAL';
  end if;

  -- creado_en y expira_en los fija la base de datos (default now()); el cliente no los controla.
  insert into public.reportes_ciudadanos
    (categoria, lat, lon, cuenca_id, nota, origen_hash)
  values
    (p_categoria, v_lat, v_lon, p_cuenca, p_nota, p_origen)
  returning id into v_id;

  return v_id;
end
$$;

-- Reafirmar privilegios mínimos por si el script se ejecuta de forma aislada.
revoke execute on function
  public.crear_reporte(public.categoria_reporte, numeric, numeric, text, text, text)
  from public, anon, authenticated;
grant execute on function
  public.crear_reporte(public.categoria_reporte, numeric, numeric, text, text, text)
  to service_role;
