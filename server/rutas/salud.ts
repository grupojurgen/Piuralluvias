import { esVerdadero, evaluarConfigEscritura, type ServerEnv } from '../env.ts';
import { respuestaJson } from '../lib/cabeceras.ts';

/** Salud pública sin detalles internos (no revela qué variables faltan). */
export async function manejarSalud(env: ServerEnv, esHttps: boolean): Promise<Response> {
  const tieneSnapshot = Boolean(await env.METEO_KV.get('snapshot_open_meteo_v1'));
  const tieneRadar = Boolean(await env.METEO_KV.get('radar_rainviewer_v1'));
  const tieneSatelite = Boolean(await env.METEO_KV.get('satelite_gibs_v1'));
  const config = evaluarConfigEscritura(env);

  return respuestaJson(
    {
      estado: 'ok',
      hora_utc: new Date().toISOString(),
      fuentes_en_cache: { open_meteo: tieneSnapshot, rainviewer: tieneRadar, gibs: tieneSatelite },
      reportes_disponibles: esVerdadero(env.FEATURE_REPORTES, true) && config.listo,
    },
    200,
    { cacheControl: 'public, max-age=30', esHttps }
  );
}
