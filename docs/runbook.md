# Runbook Operativo — Piura Lluvias

Procedimientos de respuesta rápida ante incidentes durante emergencias pluviales (SPEC.md Fase 4).

## 1. Apagar reportes ciudadanos sin desplegar código
Si se detecta spam masivo o abuso coordinado:

- **Cloudflare Workers**: cambiar la variable `FEATURE_REPORTES` a `false` en Dashboard → Workers & Pages → Settings → Variables (o `wrangler.toml` + `wrangler deploy`).
- **Vercel**: cambiar `FEATURE_REPORTES=false` en Project Settings → Environment Variables y redeployar.
- Efecto inmediato: `POST /api/reportes` y `POST /api/reportes/:id/confirmar` responden `503 REPORTES_DESACTIVADOS`, mientras el mapa, cuencas, IRA, satélite y lectura siguen operativos.

## 2. Ocultar un reporte abusivo en Supabase
Nunca borrar directamente si se necesita evidencia del incidente; cambiar `estado` a `'oculto'` (RLS lo vuelve invisible al instante para `anon`):

```sql
update public.reportes_ciudadanos
   set estado = 'oculto'
 where id = '<UUID_DEL_REPORTE>';
```

Para ocultar todos los reportes de un mismo `origen_hash` abusivo:

```sql
update public.reportes_ciudadanos
   set estado = 'oculto'
 where origen_hash = '<HASH_64_HEX>'
   and expira_en > now();
```

## 3. Rotación de secretos
Rotar trimestralmente o inmediatamente ante sospecha de exposición:

1. **`IP_HASH_SECRET`**: generar `openssl rand -hex 32` y cargar con `wrangler secret put IP_HASH_SECRET`. Impacto: reinicia las ventanas de cuota en curso.
2. **`TURNSTILE_SECRET_KEY`**: rotar en Cloudflare Turnstile Dashboard y actualizar `wrangler secret put TURNSTILE_SECRET_KEY`.
3. **`SUPABASE_SERVICE_ROLE_KEY`**: regenerar en Supabase Dashboard → Project Settings → API y actualizar `wrangler secret put SUPABASE_SERVICE_ROLE_KEY`. Verificar que **nunca** exista en el repositorio ni en `dist/` (`npm run build` falla automáticamente si aparece).

## 4. Verificación de salud y alertas recomendadas
- **Endpoint de salud**: `GET /api/salud` (sin exponer secretos ni trazas).
- **Fuente caída > 30 min**: monitorear `estado === 'ANTIGUO'` o `'ERROR'` en `/api/snapshot`, `/api/radar` y `/api/satelite`.
- **Cuota Open-Meteo > 60 %**: revisar logs JSON `open_meteo_principal_actualizado` y `open_meteo_principal_error` (especialmente HTTP `429`). Si Workers comparte IP de salida y recibe `429`, configurar `OPEN_METEO_API_KEY`.
- **Pico de `429` en `/api/reportes`**: revisar regla WAF en Cloudflare y, si persiste, activar modo Under Attack o deshabilitar `FEATURE_REPORTES=false`.

## 5. Restauración tras incidente
1. Confirmar que `pg_cron` sigue purgando `reportes_ciudadanos` expirados (`select * from cron.job;`).
2. Confirmar que `GET /api/snapshot`, `GET /api/radar`, `GET /api/satelite` y `GET /api/reportes` responden `200`.
3. Reactivar `FEATURE_REPORTES=true` cuando el tráfico vuelva a niveles normales.
