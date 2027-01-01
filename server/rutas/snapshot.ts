import type { z } from 'zod';
import {
  CENTRO_PIURA,
  IRA_VERSION,
  UMBRAL_ANTIGUO_MIN,
  UMBRAL_SIN_DATOS_MIN,
} from '../../shared/constantes.js';
import { openMeteoPuntoSchema, openMeteoRespuestaSchema } from '../../shared/esquemas.js';
import {
  calcularEdadMinutos,
  centroideCuenca,
  formatearHoraDual,
  generarGrillaAuxiliar,
} from '../../shared/geo.js';
import { calcularETA } from '../../shared/reglas/eta.js';
import { calcularIRA } from '../../shared/reglas/ira.js';
import { traducirEstado } from '../../shared/reglas/textos.js';
import type {
  CeldaAuxiliar,
  CuencaEvaluada,
  EstadoDato,
  MetricasLluvia,
  NivelIRA,
  PuntoGrillaEstado,
  SnapshotPayload,
} from '../../shared/tipos.js';
import { CUENCAS_GEOJSON, PUNTOS_GRILLA } from '../datos-estaticos.js';
import { puedeIntentarRefresco } from '../lib/acelerador.js';
import { decodificarJson, fetchSeguroConReintentos } from '../lib/fetch-seguro.js';
import type { KvStore } from '../lib/kv.js';
import { registrarEvento } from '../lib/log.js';

const KV_KEY_SNAPSHOT = 'snapshot_open_meteo_v1';
const KV_KEY_AUXILIAR = 'auxiliar_open_meteo_v1';
const INTERVALO_REFRESCO_MS = 10 * 60 * 1000;
const INTERVALO_AUXILIAR_MS = 30 * 60 * 1000;

interface SnapshotCacheado {
  hora_dato_utc: string;
  hora_consulta_utc: string;
  puntos_principales: PuntoGrillaEstado[];
}

interface AuxiliarCacheado {
  hora_consulta_utc: string;
  celdas: CeldaAuxiliar[];
}

const PUNTOS_AUXILIARES = generarGrillaAuxiliar(0.25);

const PRIORIDAD_NIVEL: Record<NivelIRA, number> = {
  sin_datos: -1,
  bajo: 0,
  moderado: 1,
  alto: 2,
  critico: 3,
};

function sumarUltimasHorasCompletas(
  tiempos: number[],
  valores: Array<number | null>,
  ahoraSeg: number,
  horas: number
): number | null {
  // Última hora completa transcurrida: timestamp < inicio de la hora actual
  const horaActualInicio = Math.floor(ahoraSeg / 3600) * 3600;
  const indices: number[] = [];

  for (let i = 0; i < tiempos.length; i++) {
    const t = tiempos[i];
    if (typeof t === 'number' && t < horaActualInicio) {
      indices.push(i);
    }
  }

  if (indices.length < horas) return null;

  const seleccionados = indices.slice(indices.length - horas);
  let suma = 0;
  for (const idx of seleccionados) {
    const v = valores[idx];
    if (v === null || v === undefined || !Number.isFinite(v)) {
      return null;
    }
    suma += v;
  }

  return Number(suma.toFixed(2));
}

export function extraerMetricasPunto(
  puntoApi: z.infer<typeof openMeteoPuntoSchema>,
  ahoraSeg: number
): MetricasLluvia {
  const cur = puntoApi.current;
  const hr = puntoApi.hourly;

  const intervalo = cur?.interval && cur.interval > 0 ? cur.interval : 900;
  const precipActual = cur?.precipitation;
  const intensidadMmh =
    typeof precipActual === 'number' && Number.isFinite(precipActual)
      ? Number(((precipActual * 3600) / intervalo).toFixed(2))
      : null;

  const tiempos = hr?.time ?? [];
  const precips = hr?.precipitation ?? [];
  const v700Speed = hr?.wind_speed_700hPa ?? [];
  const v700Dir = hr?.wind_direction_700hPa ?? [];

  const a1 = sumarUltimasHorasCompletas(tiempos, precips, ahoraSeg, 1);
  const a6 = sumarUltimasHorasCompletas(tiempos, precips, ahoraSeg, 6);
  const a24 = sumarUltimasHorasCompletas(tiempos, precips, ahoraSeg, 24);
  const a72 = sumarUltimasHorasCompletas(tiempos, precips, ahoraSeg, 72);

  // Viento 700 hPa de la hora más cercana al momento actual
  let idxCercano = -1;
  let menorDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < tiempos.length; i++) {
    const t = tiempos[i];
    if (typeof t !== 'number') continue;
    const diff = Math.abs(t - ahoraSeg);
    if (diff < menorDiff) {
      menorDiff = diff;
      idxCercano = i;
    }
  }

  const v700s = idxCercano >= 0 ? (v700Speed[idxCercano] ?? null) : null;
  const v700d = idxCercano >= 0 ? (v700Dir[idxCercano] ?? null) : null;

  // Pronóstico horario futuro (próximas horas >= ahoraSeg)
  const pronosticoHorario: Array<{ hora_utc: string; precip_mm: number | null }> = [];
  let primeraHoraPronosticoMin: number | null = null;
  for (let i = 0; i < tiempos.length; i++) {
    const t = tiempos[i];
    if (typeof t !== 'number' || t < ahoraSeg) continue;
    const p = precips[i] ?? null;
    pronosticoHorario.push({
      hora_utc: new Date(t * 1000).toISOString(),
      precip_mm: p !== null && Number.isFinite(p) ? Number(p.toFixed(2)) : null,
    });
    if (primeraHoraPronosticoMin === null && p !== null && p >= 0.5) {
      primeraHoraPronosticoMin = Math.max(0, Math.round((t - ahoraSeg) / 60));
    }
  }

  return {
    intensidad_mmh: intensidadMmh,
    a1_mm: a1,
    a6_mm: a6,
    a24_mm: a24,
    a72_mm: a72,
    weather_code: cur?.weather_code ?? null,
    viento_10m_kmh: cur?.wind_speed_10m ?? null,
    viento_10m_dir: cur?.wind_direction_10m ?? null,
    rafagas_10m_kmh: cur?.wind_gusts_10m ?? null,
    viento_700hpa_kmh: v700s,
    viento_700hpa_dir: v700d,
    celda_lat: Number(puntoApi.latitude.toFixed(4)),
    celda_lon: Number(puntoApi.longitude.toFixed(4)),
    intervalo_seg: intervalo,
    primera_hora_pronostico_min: primeraHoraPronosticoMin,
    pronostico_horario: pronosticoHorario.slice(0, 8),
  };
}

export function construirUrlOpenMeteo(
  coords: Array<{ lat: number; lon: number }>,
  pastHours: number,
  forecastHours: number,
  apiKey?: string
): string {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', coords.map((c) => c.lat.toFixed(4)).join(','));
  url.searchParams.set('longitude', coords.map((c) => c.lon.toFixed(4)).join(','));
  url.searchParams.set(
    'current',
    'precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
  );
  url.searchParams.set('hourly', 'precipitation,wind_speed_700hPa,wind_direction_700hPa');
  url.searchParams.set('past_hours', String(pastHours));
  url.searchParams.set('forecast_hours', String(forecastHours));
  url.searchParams.set('timezone', 'GMT');
  url.searchParams.set('timeformat', 'unixtime');
  url.searchParams.set('wind_speed_unit', 'kmh');
  if (apiKey && apiKey.trim().length > 0) {
    url.searchParams.set('apikey', apiKey.trim());
  }
  return url.toString();
}

export async function refrescarOpenMeteoPrincipal(
  kv: KvStore,
  apiKey?: string
): Promise<SnapshotCacheado> {
  const url = construirUrlOpenMeteo(PUNTOS_GRILLA, 72, 7, apiKey);
  const res = await fetchSeguroConReintentos(url, {}, { timeoutMs: 9000, esperasMs: [1500, 3000] });
  if (res.status !== 200) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }

  const parsed = openMeteoRespuestaSchema.parse(decodificarJson(res.bytes));
  const lista = Array.isArray(parsed) ? parsed : [parsed];
  const ahoraMs = Date.now();
  const ahoraSeg = Math.floor(ahoraMs / 1000);

  const puntos: PuntoGrillaEstado[] = PUNTOS_GRILLA.map((cfg, idx) => {
    const dato = lista[idx];
    const metricas = dato
      ? extraerMetricasPunto(dato, ahoraSeg)
      : {
          intensidad_mmh: null,
          a1_mm: null,
          a6_mm: null,
          a24_mm: null,
          a72_mm: null,
          weather_code: null,
          viento_10m_kmh: null,
          viento_10m_dir: null,
          rafagas_10m_kmh: null,
          viento_700hpa_kmh: null,
          viento_700hpa_dir: null,
          celda_lat: null,
          celda_lon: null,
          intervalo_seg: null,
          primera_hora_pronostico_min: null,
          pronostico_horario: [],
        };

    return {
      id: cfg.id,
      nombre: cfg.nombre,
      lat: cfg.lat,
      lon: cfg.lon,
      metricas,
      comparte_celda_con: [],
    };
  });

  // Detectar puntos que comparten la misma celda del modelo (SPEC §1.5)
  for (const p of puntos) {
    if (p.metricas.celda_lat === null || p.metricas.celda_lon === null) continue;
    p.comparte_celda_con = puntos
      .filter(
        (otro) =>
          otro.id !== p.id &&
          otro.metricas.celda_lat === p.metricas.celda_lat &&
          otro.metricas.celda_lon === p.metricas.celda_lon
      )
      .map((otro) => otro.nombre);
  }

  const horaDatoSeg = lista[0]?.current?.time ?? ahoraSeg;
  const cacheado: SnapshotCacheado = {
    hora_dato_utc: new Date(horaDatoSeg * 1000).toISOString(),
    hora_consulta_utc: new Date(ahoraMs).toISOString(),
    puntos_principales: puntos,
  };

  // KV sin borrado (SPEC §1.5): cada dato lleva su edad
  await kv.put(KV_KEY_SNAPSHOT, JSON.stringify(cacheado));
  registrarEvento('info', 'open_meteo_principal_actualizado', {
    puntos: puntos.length,
    hora_dato_utc: cacheado.hora_dato_utc,
  });
  return cacheado;
}

export async function refrescarOpenMeteoAuxiliar(
  kv: KvStore,
  apiKey?: string
): Promise<AuxiliarCacheado> {
  const url = construirUrlOpenMeteo(PUNTOS_AUXILIARES, 1, 2, apiKey);
  const res = await fetchSeguroConReintentos(url, {}, { timeoutMs: 9000, esperasMs: [1500, 3000] });
  if (res.status !== 200) {
    throw new Error(`Open-Meteo auxiliar HTTP ${res.status}`);
  }

  const parsed = openMeteoRespuestaSchema.parse(decodificarJson(res.bytes));
  const lista = Array.isArray(parsed) ? parsed : [parsed];
  const ahoraSeg = Math.floor(Date.now() / 1000);

  const celdas: CeldaAuxiliar[] = PUNTOS_AUXILIARES.map((cfg, idx) => {
    const dato = lista[idx];
    if (!dato) {
      return {
        id: cfg.id,
        lat: cfg.lat,
        lon: cfg.lon,
        intensidad_mmh: null,
        viento_700hpa_kmh: null,
        viento_700hpa_dir: null,
      };
    }
    const met = extraerMetricasPunto(dato, ahoraSeg);
    return {
      id: cfg.id,
      lat: cfg.lat,
      lon: cfg.lon,
      intensidad_mmh: met.intensidad_mmh,
      viento_700hpa_kmh: met.viento_700hpa_kmh,
      viento_700hpa_dir: met.viento_700hpa_dir,
    };
  });

  const cacheado: AuxiliarCacheado = {
    hora_consulta_utc: new Date().toISOString(),
    celdas,
  };
  await kv.put(KV_KEY_AUXILIAR, JSON.stringify(cacheado));
  return cacheado;
}

export function construirSnapshotPayload(
  principal: SnapshotCacheado | null,
  auxiliar: AuxiliarCacheado | null,
  ahoraMs = Date.now(),
  errorUpstream?: string
): SnapshotPayload {
  const ahoraIso = new Date(ahoraMs).toISOString();

  if (!principal) {
    return {
      contrato: {
        fuente: 'open-meteo',
        tipo: 'modelo',
        hora_dato_utc: null,
        hora_consulta_utc: ahoraIso,
        estado: 'ERROR',
        valor: null,
        mensaje: errorUpstream ?? 'Sin conexión con Open-Meteo y sin snapshot previo disponible.',
      },
    };
  }

  const edadMin = calcularEdadMinutos(principal.hora_consulta_utc, ahoraMs) ?? 999;
  let estado: EstadoDato = 'OK';
  if (edadMin > UMBRAL_SIN_DATOS_MIN) {
    estado = 'SIN_DATOS';
  } else if (edadMin > UMBRAL_ANTIGUO_MIN) {
    estado = 'ANTIGUO';
  }

  const datosCaducados = estado === 'SIN_DATOS';
  const horaTexto = formatearHoraDual(principal.hora_dato_utc);
  const puntosPorId = new Map(principal.puntos_principales.map((p) => [p.id, p]));

  // Combinar celdas principales + auxiliares para el cálculo de ETA
  const todasLasCeldas: CeldaAuxiliar[] = [
    ...(auxiliar?.celdas ?? []),
    ...principal.puntos_principales.map((p) => ({
      id: `MAIN-${p.id}`,
      lat: p.lat,
      lon: p.lon,
      intensidad_mmh: p.metricas.intensidad_mmh,
      viento_700hpa_kmh: p.metricas.viento_700hpa_kmh,
      viento_700hpa_dir: p.metricas.viento_700hpa_dir,
    })),
  ];

  const piuraCentro = puntosPorId.get('piura_centro') ?? principal.puntos_principales[0] ?? null;
  const etaCentro = calcularETA({
    destinoLat: CENTRO_PIURA.lat,
    destinoLon: CENTRO_PIURA.lon,
    intensidadActualDestino: piuraCentro?.metricas.intensidad_mmh ?? null,
    primeraHoraPronosticoMin: piuraCentro?.metricas.primera_hora_pronostico_min ?? null,
    celdas: todasLasCeldas,
    datosCaducados,
  });

  const cuencasEvaluadas: CuencaEvaluada[] = CUENCAS_GEOJSON.features.map((f) => {
    const props = f.properties;
    const punto = puntosPorId.get(props.punto_grilla_id) ?? piuraCentro;
    const centro = centroideCuenca(f);
    const met = punto?.metricas ?? null;

    const ira = calcularIRA({
      intensidad_mmh: met?.intensidad_mmh ?? null,
      a1_mm: met?.a1_mm ?? null,
      a6_mm: met?.a6_mm ?? null,
      a24_mm: met?.a24_mm ?? null,
      a72_mm: met?.a72_mm ?? null,
      sare_estado: props.sare_estado,
      datos_caducados: datosCaducados,
    });

    const etaCuenca = calcularETA({
      destinoLat: centro?.lat ?? CENTRO_PIURA.lat,
      destinoLon: centro?.lon ?? CENTRO_PIURA.lon,
      intensidadActualDestino: met?.intensidad_mmh ?? null,
      primeraHoraPronosticoMin: met?.primera_hora_pronostico_min ?? null,
      celdas: todasLasCeldas,
      datosCaducados,
    });

    const textoClaro = traducirEstado({
      zona: props.nombre,
      nivel: ira.nivel,
      intensidad_mmh: met?.intensidad_mmh ?? null,
      eta: etaCuenca,
      hora_texto: horaTexto,
    });

    return {
      id: props.id,
      nombre: props.nombre,
      distrito: props.distrito,
      referencia: props.referencia,
      sare_estado: props.sare_estado,
      sare_fuente: props.sare_fuente,
      sare_nota_prensa: props.sare_nota_prensa,
      geometria_origen: props.geometria_origen,
      tiene_geometria: f.geometry !== null,
      centroide: centro,
      punto_grilla_id: props.punto_grilla_id,
      metricas: datosCaducados ? null : met,
      ira,
      eta: etaCuenca,
      texto_claro: textoClaro,
    };
  });

  // Ordenar cuencas de mayor IRA a menor IRA
  cuencasEvaluadas.sort((a, b) => (b.ira.ira ?? -1) - (a.ira.ira ?? -1));

  let peorCuenca: CuencaEvaluada | null = null;
  for (const c of cuencasEvaluadas) {
    if (!peorCuenca || PRIORIDAD_NIVEL[c.ira.nivel] > PRIORIDAD_NIVEL[peorCuenca.ira.nivel]) {
      peorCuenca = c;
    } else if (
      PRIORIDAD_NIVEL[c.ira.nivel] === PRIORIDAD_NIVEL[peorCuenca.ira.nivel] &&
      (c.ira.ira ?? -1) > (peorCuenca.ira.ira ?? -1)
    ) {
      peorCuenca = c;
    }
  }

  let maxIntensidad: number | null = null;
  for (const p of principal.puntos_principales) {
    const val = p.metricas.intensidad_mmh;
    if (val !== null && (maxIntensidad === null || val > maxIntensidad)) {
      maxIntensidad = val;
    }
  }

  const precipitacionActiva = !datosCaducados && maxIntensidad !== null && maxIntensidad >= 0.1;
  const textoResumen = traducirEstado({
    zona: peorCuenca && (peorCuenca.ira.ira ?? 0) >= 25 ? peorCuenca.nombre : 'Piura',
    nivel: peorCuenca?.ira.nivel ?? 'sin_datos',
    intensidad_mmh: datosCaducados ? null : (piuraCentro?.metricas.intensidad_mmh ?? null),
    eta: etaCentro,
    hora_texto: horaTexto,
  });

  return {
    contrato: {
      fuente: 'open-meteo',
      tipo: 'modelo',
      hora_dato_utc: principal.hora_dato_utc,
      hora_consulta_utc: principal.hora_consulta_utc,
      estado,
      mensaje:
        errorUpstream
          ? `Sin conexión reciente con Open-Meteo. Mostrando último dato válido (${horaTexto}).`
          : estado === 'ANTIGUO'
            ? `Dato del modelo con más de ${UMBRAL_ANTIGUO_MIN} minutos de antigüedad.`
            : estado === 'SIN_DATOS'
              ? `Dato del modelo caducado (> ${UMBRAL_SIN_DATOS_MIN} min).`
              : undefined,
      valor: {
        ira_version: IRA_VERSION,
        puntos_principales: principal.puntos_principales,
        celdas_auxiliares: auxiliar?.celdas ?? [],
        cuencas: cuencasEvaluadas,
        resumen_piura: {
          peor_nivel: peorCuenca?.ira.nivel ?? 'sin_datos',
          peor_ira: peorCuenca?.ira.ira ?? null,
          peor_cuenca_nombre: peorCuenca?.nombre ?? null,
          texto_claro: textoResumen,
          precipitacion_activa: precipitacionActiva,
          max_intensidad_mmh: datosCaducados ? null : maxIntensidad,
          eta_centro: etaCentro,
        },
      },
    },
  };
}

let enVueloPrincipal: Promise<SnapshotCacheado> | null = null;
let enVueloAuxiliar: Promise<AuxiliarCacheado> | null = null;

export async function obtenerSnapshot(
  kv: KvStore,
  apiKey?: string,
  forzar = false
): Promise<SnapshotPayload> {
  const rawPrincipal = await kv.get(KV_KEY_SNAPSHOT);
  let principal: SnapshotCacheado | null = rawPrincipal
    ? (JSON.parse(rawPrincipal) as SnapshotCacheado)
    : null;

  const rawAux = await kv.get(KV_KEY_AUXILIAR);
  let auxiliar: AuxiliarCacheado | null = rawAux ? (JSON.parse(rawAux) as AuxiliarCacheado) : null;

  const ahoraMs = Date.now();
  const necesitaPrincipal =
    forzar ||
    !principal ||
    ahoraMs - Date.parse(principal.hora_consulta_utc) >= INTERVALO_REFRESCO_MS;
  const necesitaAux =
    forzar ||
    !auxiliar ||
    ahoraMs - Date.parse(auxiliar.hora_consulta_utc) >= INTERVALO_AUXILIAR_MS;

  let errorUpstream: string | undefined;

  if (necesitaPrincipal && puedeIntentarRefresco('open-meteo-principal', 60_000, ahoraMs)) {
    try {
      if (!enVueloPrincipal) {
        enVueloPrincipal = refrescarOpenMeteoPrincipal(kv, apiKey).finally(() => {
          enVueloPrincipal = null;
        });
      }
      principal = await enVueloPrincipal;
    } catch {
      errorUpstream = 'No se pudo actualizar el modelo meteorológico.';
      registrarEvento('warn', 'open_meteo_principal_error', {});
    }
  }

  if (necesitaAux && puedeIntentarRefresco('open-meteo-auxiliar', 120_000, ahoraMs)) {
    try {
      if (!enVueloAuxiliar) {
        enVueloAuxiliar = refrescarOpenMeteoAuxiliar(kv, apiKey).finally(() => {
          enVueloAuxiliar = null;
        });
      }
      auxiliar = await enVueloAuxiliar;
    } catch {
      registrarEvento('warn', 'open_meteo_auxiliar_error', {});
    }
  }

  return construirSnapshotPayload(principal, auxiliar, Date.now(), errorUpstream);
}
