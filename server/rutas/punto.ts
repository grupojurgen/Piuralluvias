import { UMBRAL_ANTIGUO_MIN, UMBRAL_SIN_DATOS_MIN } from '../../shared/constantes.js';
import { consultaPuntoPeruSchema, openMeteoRespuestaSchema } from '../../shared/esquemas.js';
import {
  calcularEdadMinutos,
  dentroDeRadioOperativo,
  redondearCoord3,
  redondearGrilla05,
} from '../../shared/geo.js';
import type { EstadoDato, MetricasLluvia, PuntoPeruPayload } from '../../shared/tipos.js';
import type { ServerEnv } from '../env.js';
import { respuestaError, respuestaJson } from '../lib/cabeceras.js';
import { decodificarJson, fetchSeguroConReintentos } from '../lib/fetch-seguro.js';
import type { KvStore } from '../lib/kv.js';
import { registrarEvento } from '../lib/log.js';
import { construirUrlOpenMeteo, extraerMetricasPunto } from './snapshot.js';

const INTERVALO_CACHE_PUNTO_MS = 10 * 60 * 1000;
const VENTANA_CUOTA_IP_MS = 60 * 1000;
const MAX_CONSULTAS_NUEVAS_POR_IP_MIN = 20;

interface PuntoCacheado {
  hora_dato_utc: string;
  hora_consulta_utc: string;
  lat_grilla: number;
  lon_grilla: number;
  metricas: MetricasLluvia;
}

const enVueloPorCelda = new Map<string, Promise<PuntoCacheado>>();
const cuotaIpMemoria = new Map<string, { inicioMs: number; conteo: number }>();

function verificarCuotaIpUpstream(ip: string | null, ahoraMs: number): boolean {
  const clave = ip ?? 'anon';
  if (cuotaIpMemoria.size > 2000) {
    for (const [k, v] of cuotaIpMemoria.entries()) {
      if (ahoraMs - v.inicioMs > VENTANA_CUOTA_IP_MS) {
        cuotaIpMemoria.delete(k);
      }
    }
  }
  const actual = cuotaIpMemoria.get(clave);
  if (!actual || ahoraMs - actual.inicioMs > VENTANA_CUOTA_IP_MS) {
    cuotaIpMemoria.set(clave, { inicioMs: ahoraMs, conteo: 1 });
    return true;
  }
  if (actual.conteo >= MAX_CONSULTAS_NUEVAS_POR_IP_MIN) {
    return false;
  }
  actual.conteo += 1;
  return true;
}

async function consultarPuntoUpstream(
  kv: KvStore,
  kvKey: string,
  latGrilla: number,
  lonGrilla: number,
  apiKey?: string
): Promise<PuntoCacheado> {
  const url = construirUrlOpenMeteo([{ lat: latGrilla, lon: lonGrilla }], 72, 7, apiKey);
  const res = await fetchSeguroConReintentos(url, {}, { timeoutMs: 8500, esperasMs: [1200] });
  if (res.status !== 200) {
    throw new Error(`Open-Meteo punto HTTP ${res.status}`);
  }

  const parsed = openMeteoRespuestaSchema.parse(decodificarJson(res.bytes));
  const dato = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!dato) {
    throw new Error('Respuesta vacía de Open-Meteo');
  }

  const ahoraMs = Date.now();
  const ahoraSeg = Math.floor(ahoraMs / 1000);
  const metricas = extraerMetricasPunto(dato, ahoraSeg);
  const horaDatoSeg = dato.current?.time ?? ahoraSeg;

  const cacheado: PuntoCacheado = {
    hora_dato_utc: new Date(horaDatoSeg * 1000).toISOString(),
    hora_consulta_utc: new Date(ahoraMs).toISOString(),
    lat_grilla: latGrilla,
    lon_grilla: lonGrilla,
    metricas,
  };

  await kv.put(kvKey, JSON.stringify(cacheado), { expirationTtl: 3600 });
  return cacheado;
}

export async function manejarConsultarPuntoPeru(
  url: URL,
  env: ServerEnv,
  esHttps: boolean,
  ipCliente: string | null
): Promise<Response> {
  const rawLat = url.searchParams.get('lat')?.trim() ?? '';
  const rawLon = url.searchParams.get('lon')?.trim() ?? '';

  if (!rawLat || !rawLon || rawLat.length > 16 || rawLon.length > 16) {
    return respuestaError(
      'COORDENADAS_INVALIDAS',
      'Debes indicar coordenadas válidas dentro del Perú (lat y lon).',
      400,
      esHttps
    );
  }

  const validacion = consultaPuntoPeruSchema.safeParse({
    lat: Number(rawLat),
    lon: Number(rawLon),
  });

  if (!validacion.success) {
    const msg = validacion.error.issues[0]?.message ?? 'Coordenadas fuera del territorio del Perú.';
    return respuestaError('COORDENADAS_FUERA_DE_PERU', msg, 400, esHttps);
  }

  const lat = redondearCoord3(validacion.data.lat);
  const lon = redondearCoord3(validacion.data.lon);
  const latGrilla = redondearGrilla05(lat);
  const lonGrilla = redondearGrilla05(lon);
  const kvKey = `punto_peru_v1:${latGrilla.toFixed(2)}:${lonGrilla.toFixed(2)}`;

  const ahoraMs = Date.now();
  const rawCache = await env.METEO_KV.get(kvKey);
  let cacheado: PuntoCacheado | null = rawCache ? (JSON.parse(rawCache) as PuntoCacheado) : null;

  const necesitaRefresco =
    !cacheado || ahoraMs - Date.parse(cacheado.hora_consulta_utc) >= INTERVALO_CACHE_PUNTO_MS;

  let errorUpstream: string | undefined;

  if (necesitaRefresco) {
    if (!verificarCuotaIpUpstream(ipCliente, ahoraMs)) {
      if (!cacheado) {
        return respuestaError(
          'LIMITE_CONSULTAS',
          'Demasiadas consultas seguidas. Espera unos segundos e inténtalo de nuevo.',
          429,
          esHttps
        );
      }
    } else {
      try {
        let promesa = enVueloPorCelda.get(kvKey);
        if (!promesa) {
          promesa = consultarPuntoUpstream(
            env.METEO_KV,
            kvKey,
            latGrilla,
            lonGrilla,
            env.OPEN_METEO_API_KEY
          ).finally(() => {
            enVueloPorCelda.delete(kvKey);
          });
          enVueloPorCelda.set(kvKey, promesa);
        }
        cacheado = await promesa;
      } catch {
        errorUpstream = 'No se pudo consultar Open-Meteo para esta ubicación en este momento.';
        registrarEvento('warn', 'open_meteo_punto_peru_error', {
          lat_grilla: latGrilla,
          lon_grilla: lonGrilla,
        });
      }
    }
  }

  if (!cacheado) {
    const payloadError: PuntoPeruPayload = {
      contrato: {
        fuente: 'open-meteo',
        tipo: 'modelo',
        hora_dato_utc: null,
        hora_consulta_utc: new Date(ahoraMs).toISOString(),
        estado: 'ERROR',
        valor: null,
        mensaje: errorUpstream ?? 'Sin datos disponibles para esta ubicación.',
      },
    };
    return respuestaJson(payloadError, 200, { cacheControl: 'no-store', esHttps });
  }

  const edadMin = calcularEdadMinutos(cacheado.hora_consulta_utc, ahoraMs) ?? 999;
  let estado: EstadoDato = 'OK';
  if (edadMin > UMBRAL_SIN_DATOS_MIN) {
    estado = 'SIN_DATOS';
  } else if (edadMin > UMBRAL_ANTIGUO_MIN) {
    estado = 'ANTIGUO';
  }

  const payload: PuntoPeruPayload = {
    contrato: {
      fuente: 'open-meteo',
      tipo: 'modelo',
      hora_dato_utc: cacheado.hora_dato_utc,
      hora_consulta_utc: cacheado.hora_consulta_utc,
      estado,
      mensaje: errorUpstream,
      valor: {
        lat,
        lon,
        lat_grilla: cacheado.lat_grilla,
        lon_grilla: cacheado.lon_grilla,
        dentro_piura: dentroDeRadioOperativo(lat, lon),
        metricas: cacheado.metricas,
      },
    },
  };

  return respuestaJson(payload, 200, {
    cacheControl: 'public, max-age=180, s-maxage=300',
    esHttps,
  });
}
