import { UMBRAL_ANTIGUO_MIN, UMBRAL_SIN_DATOS_MIN } from '../../shared/constantes.js';
import { openMeteoMallaVientoRespuestaSchema } from '../../shared/esquemas.js';
import { calcularEdadMinutos } from '../../shared/geo.js';
import {
  CONFIG_MALLA_PERU,
  generarCoordenadasMallaPeru,
  vientoOrigenAVectorUV,
} from '../../shared/reglas/viento.js';
import type {
  EstadoDato,
  MallaVientoPayload,
  MallaVientoPeru,
  NodoMallaViento,
} from '../../shared/tipos.js';
import { puedeIntentarRefresco } from '../lib/acelerador.js';
import { decodificarJson, fetchSeguroConReintentos } from '../lib/fetch-seguro.js';
import type { KvStore } from '../lib/kv.js';
import { registrarEvento } from '../lib/log.js';

const KV_KEY_MALLA_VIENTO = 'malla_viento_peru_700hpa_v1';
const INTERVALO_REFRESCO_MALLA_MS = 15 * 60 * 1000;

const COORDENADAS_MALLA = generarCoordenadasMallaPeru();

interface MallaCacheada {
  hora_dato_utc: string;
  hora_consulta_utc: string;
  malla: MallaVientoPeru;
}

function construirUrlBatchMalla700hPa(apiKey?: string): string {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', COORDENADAS_MALLA.map((p) => p.lat.toFixed(4)).join(','));
  url.searchParams.set('longitude', COORDENADAS_MALLA.map((p) => p.lon.toFixed(4)).join(','));
  url.searchParams.set('hourly', 'wind_speed_700hPa,wind_direction_700hPa');
  url.searchParams.set('past_hours', '1');
  url.searchParams.set('forecast_hours', '2');
  url.searchParams.set('timezone', 'GMT');
  url.searchParams.set('timeformat', 'unixtime');
  url.searchParams.set('wind_speed_unit', 'kmh');
  if (apiKey && apiKey.trim().length > 0) {
    url.searchParams.set('apikey', apiKey.trim());
  }
  return url.toString();
}

export async function refrescarMallaVientoPeru(
  kv: KvStore,
  apiKey?: string
): Promise<MallaCacheada> {
  const url = construirUrlBatchMalla700hPa(apiKey);
  const res = await fetchSeguroConReintentos(url, {}, { timeoutMs: 9500, esperasMs: [1500] });
  if (res.status !== 200) {
    throw new Error(`Open-Meteo malla 700 hPa HTTP ${res.status}`);
  }

  const parsed = openMeteoMallaVientoRespuestaSchema.parse(decodificarJson(res.bytes));
  const ahoraMs = Date.now();
  const ahoraSeg = Math.floor(ahoraMs / 1000);

  let horaDatoSeg = ahoraSeg;

  const nodos: NodoMallaViento[] = COORDENADAS_MALLA.map((coord, idx) => {
    const item = parsed[idx];
    if (!item) {
      return {
        lat: coord.lat,
        lon: coord.lon,
        u_kmh: null,
        v_kmh: null,
        velocidad_kmh: null,
        desde_grados: null,
        hacia_grados: null,
      };
    }

    const tiempos = item.hourly.time;
    const velocidades = item.hourly.wind_speed_700hPa;
    const direcciones = item.hourly.wind_direction_700hPa;

    let mejorIdx = -1;
    let menorDiff = Number.POSITIVE_INFINITY;
    for (let i = 0; i < tiempos.length; i++) {
      const t = tiempos[i];
      if (typeof t !== 'number') continue;
      const diff = Math.abs(t - ahoraSeg);
      if (diff < menorDiff) {
        menorDiff = diff;
        mejorIdx = i;
      }
    }

    if (idx === 0 && mejorIdx >= 0 && typeof tiempos[mejorIdx] === 'number') {
      horaDatoSeg = tiempos[mejorIdx]!;
    }

    const vel = mejorIdx >= 0 ? (velocidades[mejorIdx] ?? null) : null;
    const dir = mejorIdx >= 0 ? (direcciones[mejorIdx] ?? null) : null;

    if (
      vel === null ||
      !Number.isFinite(vel) ||
      vel < 0 ||
      dir === null ||
      !Number.isFinite(dir)
    ) {
      return {
        lat: coord.lat,
        lon: coord.lon,
        u_kmh: null,
        v_kmh: null,
        velocidad_kmh: null,
        desde_grados: null,
        hacia_grados: null,
      };
    }

    const uv = vientoOrigenAVectorUV(vel, dir);
    return {
      lat: coord.lat,
      lon: coord.lon,
      u_kmh: uv.u,
      v_kmh: uv.v,
      velocidad_kmh: Number(vel.toFixed(1)),
      desde_grados: uv.desde_grados,
      hacia_grados: uv.hacia_grados,
    };
  });

  const cacheado: MallaCacheada = {
    hora_dato_utc: new Date(horaDatoSeg * 1000).toISOString(),
    hora_consulta_utc: new Date(ahoraMs).toISOString(),
    malla: {
      lat_min: CONFIG_MALLA_PERU.latMin,
      lat_max: CONFIG_MALLA_PERU.latMax,
      lon_min: CONFIG_MALLA_PERU.lonMin,
      lon_max: CONFIG_MALLA_PERU.lonMax,
      filas: CONFIG_MALLA_PERU.filas,
      columnas: CONFIG_MALLA_PERU.columnas,
      nodos,
    },
  };

  await kv.put(KV_KEY_MALLA_VIENTO, JSON.stringify(cacheado));
  registrarEvento('info', 'open_meteo_malla_viento_actualizada', {
    nodos: nodos.length,
    hora_dato_utc: cacheado.hora_dato_utc,
  });

  return cacheado;
}

let enVueloMalla: Promise<MallaCacheada> | null = null;

export async function obtenerMallaVientoPeru(
  kv: KvStore,
  apiKey?: string,
  forzar = false
): Promise<MallaVientoPayload> {
  const raw = await kv.get(KV_KEY_MALLA_VIENTO);
  let cacheado: MallaCacheada | null = raw ? (JSON.parse(raw) as MallaCacheada) : null;

  const ahoraMs = Date.now();
  const necesitaRefresco =
    forzar ||
    !cacheado ||
    ahoraMs - Date.parse(cacheado.hora_consulta_utc) >= INTERVALO_REFRESCO_MALLA_MS;

  let errorUpstream: string | undefined;

  if (necesitaRefresco && puedeIntentarRefresco('open-meteo-malla-700hpa', 60_000, ahoraMs)) {
    try {
      if (!enVueloMalla) {
        enVueloMalla = refrescarMallaVientoPeru(kv, apiKey).finally(() => {
          enVueloMalla = null;
        });
      }
      cacheado = await enVueloMalla;
    } catch {
      errorUpstream = 'No se pudo actualizar la malla nacional de viento a 700 hPa.';
      registrarEvento('warn', 'open_meteo_malla_viento_error', {});
    }
  }

  if (!cacheado) {
    return {
      contrato: {
        fuente: 'open-meteo',
        tipo: 'modelo',
        hora_dato_utc: null,
        hora_consulta_utc: new Date(ahoraMs).toISOString(),
        estado: 'ERROR',
        valor: null,
        mensaje:
          errorUpstream ?? 'Malla de viento en altura no disponible temporalmente en Open-Meteo.',
      },
    };
  }

  const edadMin = calcularEdadMinutos(cacheado.hora_consulta_utc, ahoraMs) ?? 999;
  let estado: EstadoDato = 'OK';
  if (edadMin > UMBRAL_SIN_DATOS_MIN) {
    estado = 'SIN_DATOS';
  } else if (edadMin > UMBRAL_ANTIGUO_MIN) {
    estado = 'ANTIGUO';
  }

  return {
    contrato: {
      fuente: 'open-meteo',
      tipo: 'modelo',
      hora_dato_utc: cacheado.hora_dato_utc,
      hora_consulta_utc: cacheado.hora_consulta_utc,
      estado,
      mensaje: errorUpstream,
      valor: cacheado.malla,
    },
  };
}
