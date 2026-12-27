# Piura Lluvias — Monitor de Lluvias y Aniegos

Monitor meteorológico táctico y referencial para la región Piura (centro operativo `-5.1945, -80.6328`, radio `100 km`), construido siguiendo estrictamente [SPEC.md](./SPEC.md).

> **Aviso importante:** Monitor referencial complementario basado en modelos. **No es una alerta oficial de SENAMHI ni del COER.** Ante emergencia: Defensa Civil 115 · Bomberos 116 · Policía 105 · SAMU 106.

## Capacidades principales
- **Cero datos simulados**: consume exclusivamente APIs reales (Open-Meteo, RainViewer con verificación real de máscara de cobertura sobre Piura, y NASA GIBS GOES-East IR + GPM IMERG).
- **Mapa 3D MapLibre GL** con OpenFreeMap Dark (sin API key), perímetro operativo de 100 km, worker CSP local (`/maplibre-gl-csp-worker.js`) y relieve 3D Terrarium opcional.
- **15 Cuencas Ciegas Prioritarias de Piura**: geocodificadas con OSM Nominatim (sin coordenadas inventadas; las no resueltas se muestran como `pendiente`), cálculo transparente del **Índice de Riesgo de Aniego (IRA, 0–100)**, estimador **ETA** con viento a 700 hPa, **Modo Ruta** (Piura–Paita, Piura–Sullana, Piura–Chulucanas) y traductor determinístico de 10 reglas (sin LLM).
- **Reportes ciudadanos seguros**: validación estricta con Zod (`z.strictObject` + bounding box + Haversine 100 km), Cloudflare Turnstile (con modo degradado claro en local), cuotas atómicas (3 reportes / 10 min, 10 confirmaciones / 10 min), hash diario HMAC-SHA256 de IP y SQL con RLS de mínimo privilegio.

## Scripts útiles

```bash
npm install
npm run dev           # Desarrollo local con Vite + API /api/* integrada
npm run typecheck     # Verificación estricta TypeScript (tsc --noEmit)
npm run validate:data # Validación GeoJSON de las 15 cuencas
npm test              # Pruebas unitarias e integración (Vitest)
npm run build         # tsc + Vite build + auditoría AppSec del bundle (scripts/revisar-bundle.ts)
npm run preview       # Servidor local de producción con cabeceras CSP reales (http://localhost:4173)
```

## Despliegue en producción
1. Ejecuta [supabase/schema.sql](./supabase/schema.sql) (o las migraciones modulares en `supabase/migrations/`) en tu proyecto Supabase.
2. Configura las variables públicas (`VITE_*`) y secretos de servidor documentados en [.env.example](./.env.example).
3. Despliega en **Cloudflare Workers / Pages** (`wrangler.toml` + `public/_headers`) o **Vercel** (`vercel.json` + `api/[...route].ts`).
4. Consulta [docs/runbook.md](./docs/runbook.md) para rotación de secretos, moderación y apagado rápido de reportes, y [docs/privacidad.md](./docs/privacidad.md) para el aviso Ley 29733.
