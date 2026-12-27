-- ============================================================================
-- Verificación adversarial de RLS y privilegios (ejecutar en el SQL Editor de Supabase
-- DESPUÉS de aplicar las migraciones). Simula exactamente lo que puede hacer alguien
-- con la clave pública `anon` desde curl. Todo ocurre dentro de una transacción que
-- se revierte: no deja datos.
--
-- Resultado esperado: un único NOTICE "OK: las 12 pruebas de acceso fallaron como se esperaba".
-- Cualquier "FALLO:" indica una brecha de control de acceso.
-- ============================================================================
begin;

-- Fila de prueba creada como superusuario para intentar leerla/editarla como anon.
insert into public.reportes_ciudadanos (id, categoria, lat, lon, origen_hash)
values ('00000000-0000-4000-8000-000000000001', 'calle_anegada', -5.194, -80.633, repeat('a', 64));

set local role anon;

do $$
declare
  v_total int;
  v_ok int := 0;
begin
  -- 1. INSERT directo
  begin
    insert into public.reportes_ciudadanos (categoria, lat, lon, origen_hash)
    values ('calle_anegada', -5.19, -80.63, repeat('b', 64));
    raise exception 'FALLO: anon pudo insertar en reportes_ciudadanos';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 2. UPDATE (manipular confirmaciones / estado / expiración)
  begin
    update public.reportes_ciudadanos set confirmaciones = 999, expira_en = now() + interval '30 days';
    raise exception 'FALLO: anon pudo actualizar reportes_ciudadanos';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 3. DELETE
  begin
    delete from public.reportes_ciudadanos;
    raise exception 'FALLO: anon pudo borrar reportes_ciudadanos';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 4. SELECT * (incluye origen_hash, columna no concedida)
  begin
    perform * from public.reportes_ciudadanos;
    raise exception 'FALLO: anon pudo hacer select * (origen_hash expuesto)';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 5. Leer origen_hash explícitamente
  begin
    perform origen_hash from public.reportes_ciudadanos;
    raise exception 'FALLO: anon pudo leer origen_hash';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 6. Leer cuotas
  begin
    perform * from public.cuotas;
    raise exception 'FALLO: anon pudo leer cuotas';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 7. Leer confirmaciones (contienen hashes de origen)
  begin
    perform * from public.confirmaciones_reporte;
    raise exception 'FALLO: anon pudo leer confirmaciones_reporte';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 8. Insertar confirmaciones (votar sin pasar por la función)
  begin
    insert into public.confirmaciones_reporte (reporte_id, origen_hash)
    values ('00000000-0000-4000-8000-000000000001', repeat('c', 64));
    raise exception 'FALLO: anon pudo insertar confirmaciones';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 9. Ejecutar crear_reporte (saltarse Turnstile y el servidor)
  begin
    perform public.crear_reporte('calle_anegada', -5.19, -80.63, null, null, repeat('d', 64));
    raise exception 'FALLO: anon pudo ejecutar crear_reporte';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 10. Ejecutar confirmar_reporte
  begin
    perform public.confirmar_reporte('00000000-0000-4000-8000-000000000001', repeat('e', 64));
    raise exception 'FALLO: anon pudo ejecutar confirmar_reporte';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 11. Ejecutar consumir_cuota (envenenar cuotas ajenas)
  begin
    perform public.consumir_cuota('reporte:' || repeat('f', 64), 3, 600);
    raise exception 'FALLO: anon pudo ejecutar consumir_cuota';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- 12. Modificar el catálogo de cuencas
  begin
    update public.cuencas set nombre = 'hackeado';
    raise exception 'FALLO: anon pudo modificar cuencas';
  exception when insufficient_privilege then v_ok := v_ok + 1; end;

  -- Control positivo: anon SÍ debe poder leer columnas públicas de reportes vigentes.
  select count(*) into v_total
    from (select id, categoria, lat, lon from public.reportes_ciudadanos) t;
  if v_total < 1 then
    raise exception 'FALLO: anon no puede leer reportes vigentes (la lectura pública está rota)';
  end if;

  raise notice 'OK: las % pruebas de acceso fallaron como se esperaba', v_ok;
end $$;

rollback;
