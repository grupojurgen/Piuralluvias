import type { ServerEnv } from '../server/env.js';
import { manejarPeticionApi } from '../server/index.js';
import { respuestaError } from '../server/lib/cabeceras.js';
import { KvMemoria } from '../server/lib/kv.js';
import { ipDesdeVercel } from '../server/lib/origen.js';

// Caché en memoria por instancia serverless para despliegues en Vercel Functions.
const kvInstancia = new KvMemoria();

function construirEnvVercel(): ServerEnv {
  return {
    METEO_KV: kvInstancia,
    APP_ENV: process.env.APP_ENV ?? 'production',
    APP_ORIGIN: process.env.APP_ORIGIN,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    IP_HASH_SECRET: process.env.IP_HASH_SECRET,
    OPEN_METEO_API_KEY: process.env.OPEN_METEO_API_KEY,
    FEATURE_REPORTES: process.env.FEATURE_REPORTES ?? 'true',
    FEATURE_NOTA: process.env.FEATURE_NOTA ?? 'false',
  };
}

async function despachar(request: Request): Promise<Response> {
  const esHttps = new URL(request.url).protocol === 'https:';
  const res = await manejarPeticionApi(request, construirEnvVercel(), ipDesdeVercel(request));
  return res ?? respuestaError('NO_ENCONTRADO', 'Endpoint no encontrado.', 404, esHttps);
}

export async function GET(request: Request): Promise<Response> {
  return despachar(request);
}

export async function POST(request: Request): Promise<Response> {
  return despachar(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return despachar(request);
}
