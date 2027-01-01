import { ejecutarCron } from './cron.js';
import type { ServerEnv } from './env.js';
import { cabecerasSeguridad, respuestaError, respuestaJson } from './lib/cabeceras.js';
import { ipDesdeCloudflare } from './lib/origen.js';
import { manejarConfirmarReporte } from './rutas/confirmar.js';
import { obtenerMallaVientoPeru } from './rutas/malla-viento.js';
import { manejarConsultarPuntoPeru } from './rutas/punto.js';
import { obtenerRadar } from './rutas/radar.js';
import { manejarCrearReporte, manejarListarReportes } from './rutas/reportes.js';
import { manejarSalud } from './rutas/salud.js';
import { obtenerSatelite } from './rutas/satelite.js';
import { obtenerSnapshot } from './rutas/snapshot.js';

/**
 * Enrutador único de la API, independiente de la plataforma.
 *
 * @param ipCliente IP del cliente obtenida por el ADAPTADOR de la plataforma desde
 *   una fuente no falsificable (cf-connecting-ip en Cloudflare, x-real-ip en Vercel,
 *   socket en local). El núcleo nunca lee cabeceras de IP por su cuenta.
 */
export async function manejarPeticionApi(
  request: Request,
  env: ServerEnv,
  ipCliente: string | null
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const esHttps = url.protocol === 'https:';

  if (!path.startsWith('/api/')) {
    return null;
  }

  // Sin CORS: no se responde a preflight (SPEC §4.3 vector #8)
  if (request.method === 'OPTIONS') {
    return respuestaError('METODO_NO_PERMITIDO', 'Método no permitido.', 405, esHttps);
  }

  // Los GET de datos NUNCA fuerzan consultas a proveedores externos: el servidor decide
  // cuándo refrescar (cron + acelerador). Parámetros como ?reintentar= se ignoran.
  if (path === '/api/snapshot' && request.method === 'GET') {
    const data = await obtenerSnapshot(env.METEO_KV, env.OPEN_METEO_API_KEY);
    return respuestaJson(data, 200, { cacheControl: 'public, max-age=60, s-maxage=120', esHttps });
  }

  if (path === '/api/punto' && request.method === 'GET') {
    return manejarConsultarPuntoPeru(url, env, esHttps, ipCliente);
  }

  if (path === '/api/malla-viento' && request.method === 'GET') {
    const data = await obtenerMallaVientoPeru(env.METEO_KV, env.OPEN_METEO_API_KEY);
    return respuestaJson(data, 200, {
      cacheControl: 'public, max-age=300, s-maxage=900',
      esHttps,
    });
  }

  if (path === '/api/radar' && request.method === 'GET') {
    const data = await obtenerRadar(env.METEO_KV);
    return respuestaJson(data, 200, { cacheControl: 'public, max-age=120', esHttps });
  }

  if (path === '/api/satelite' && request.method === 'GET') {
    const data = await obtenerSatelite(env.METEO_KV);
    return respuestaJson(data, 200, { cacheControl: 'public, max-age=300', esHttps });
  }

  if (path === '/api/reportes' && request.method === 'GET') {
    return manejarListarReportes(env, esHttps);
  }

  if (path === '/api/reportes' && request.method === 'POST') {
    return manejarCrearReporte(request, env, esHttps, ipCliente);
  }

  const confirmarMatch = /^\/api\/reportes\/([^/]{1,64})\/confirmar$/.exec(path);
  if (confirmarMatch && request.method === 'POST') {
    return manejarConfirmarReporte(request, confirmarMatch[1] ?? '', env, esHttps, ipCliente);
  }

  if (path === '/api/salud' && request.method === 'GET') {
    return manejarSalud(env, esHttps);
  }

  return respuestaError('RUTA_NO_ENCONTRADA', 'Endpoint no encontrado.', 404, esHttps);
}

interface WorkerEnv extends ServerEnv {
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
}

/** Adaptador Cloudflare Workers (destino de producción principal, SPEC §5.1). */
export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const apiRes = await manejarPeticionApi(request, env, ipDesdeCloudflare(request));
    if (apiRes) return apiRes;

    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      const esHttps = new URL(request.url).protocol === 'https:';
      for (const [k, v] of Object.entries(cabecerasSeguridad(esHttps))) {
        headers.set(k, v);
      }
      return new Response(assetRes.body, { status: assetRes.status, statusText: assetRes.statusText, headers });
    }

    return respuestaError('NO_ENCONTRADO', 'Recurso no encontrado.', 404, true);
  },

  async scheduled(controller: { cron: string }, env: WorkerEnv): Promise<void> {
    await ejecutarCron(controller.cron, env);
  },
};
