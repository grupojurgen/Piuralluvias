import { desplazarKmLocal, distanciaKm } from '../geo.js';
import type {
  CeldaAuxiliar,
  EstadoTramoRuta,
  EvaluacionRuta,
  MuestraRuta,
  PuntoGrillaEstado,
  ReporteCiudadano,
  ResultadoETA,
  RutaFeature,
} from '../tipos.js';

const RAD = Math.PI / 180;

export interface EntradaETA {
  destinoLat: number;
  destinoLon: number;
  intensidadActualDestino: number | null;
  primeraHoraPronosticoMin: number | null;
  celdas: CeldaAuxiliar[];
  datosCaducados?: boolean;
  confirmadoEnSuelo?: boolean;
}

function formatearRangoMinutos(tMin: number): string {
  const minR = Math.round((0.7 * tMin) / 10) * 10;
  const maxR = Math.round((1.3 * tMin) / 10) * 10;
  if (minR <= 0 && maxR <= 0) return '< 10 min';
  if (minR <= 0) return `≤ ${maxR} min`;
  if (minR === maxR) return `~${minR} min`;
  return `${minR}–${maxR} min`;
}

/**
 * Estima el tiempo de llegada (ETA) de celdas activas (≥ 0.5 mm/h) hacia un destino P
 * usando el vector de viento a 700 hPa según SPEC.md §2.4.
 */
export function calcularETA(entrada: EntradaETA): ResultadoETA {
  const {
    destinoLat,
    destinoLon,
    intensidadActualDestino,
    primeraHoraPronosticoMin,
    celdas,
    datosCaducados,
    confirmadoEnSuelo = false,
  } = entrada;

  if (datosCaducados || intensidadActualDestino === null) {
    return {
      estado: 'sin_datos',
      minutos_estimados: null,
      rango_texto: null,
      confianza: null,
      mensaje: 'Sin datos recientes para estimar llegada.',
      celda_origen_id: null,
    };
  }

  if (intensidadActualDestino >= 0.5) {
    const mensajeEstimado = confirmadoEnSuelo
      ? 'Lluvia activa confirmada por reportes en zona'
      : intensidadActualDestino > 2.5
        ? 'El modelo estima lluvia moderada; atento a posibles charcos'
        : 'El modelo estima posible lluvia ligera en la zona (sin confirmación en suelo)';

    return {
      estado: 'lloviendo_ahora',
      minutos_estimados: 0,
      rango_texto: 'En curso (estimado)',
      confianza: confirmadoEnSuelo ? 'media' : 'baja',
      mensaje: mensajeEstimado,
      celda_origen_id: null,
    };
  }

  let mejorT = Number.POSITIVE_INFINITY;
  let mejorCeldaId: string | null = null;
  let hayCeldaEstacionaria = false;

  for (const celda of celdas) {
    if (celda.intensidad_mmh === null || celda.intensidad_mmh < 0.5) continue;
    const s = celda.viento_700hpa_kmh;
    const theta = celda.viento_700hpa_dir;
    if (s === null || theta === null) continue;

    if (s < 5) {
      hayCeldaEstacionaria = true;
      continue;
    }

    // Dirección meteorológica: de dónde viene el viento.
    const rad = theta * RAD;
    const u = -s * Math.sin(rad); // componente este (km/h)
    const v = -s * Math.cos(rad); // componente norte (km/h)
    const vHatX = u / s;
    const vHatY = v / s;

    const { dx, dy } = desplazarKmLocal(celda.lat, celda.lon, destinoLat, destinoLon);
    const avance = dx * vHatX + dy * vHatY;
    const desvio = Math.abs(dx * vHatY - dy * vHatX);

    if (avance > 0 && desvio <= 10 + 0.2 * avance) {
      const t = (avance / s) * 60;
      if (t <= 180 && t < mejorT) {
        mejorT = t;
        mejorCeldaId = celda.id;
      }
    }
  }

  if (mejorCeldaId !== null && Number.isFinite(mejorT)) {
    const rango = formatearRangoMinutos(mejorT);
    const confianza: 'media' | 'baja' =
      primeraHoraPronosticoMin !== null && Math.abs(primeraHoraPronosticoMin - mejorT) <= 60
        ? 'media'
        : 'baja';

    return {
      estado: 'impacto_estimado',
      minutos_estimados: Math.round(mejorT),
      rango_texto: rango,
      confianza,
      mensaje: `Posible llegada en ${rango} (confianza ${confianza})`,
      celda_origen_id: mejorCeldaId,
    };
  }

  if (hayCeldaEstacionaria) {
    return {
      estado: 'estacionaria',
      minutos_estimados: null,
      rango_texto: null,
      confianza: null,
      mensaje: 'Posible lluvia casi estacionaria cerca (sin hora de llegada estimable)',
      celda_origen_id: null,
    };
  }

  return {
    estado: 'sin_llegada',
    minutos_estimados: null,
    rango_texto: null,
    confianza: null,
    mensaje: 'Sin lluvia relevante acercándose en las próximas 3 h (según modelo)',
    celda_origen_id: null,
  };
}

/**
 * Muestrea una polilínea GeoJSON cada `pasoKm` km.
 */
export function muestrearLineaCadaKm(
  coords: [number, number][],
  pasoKm = 5
): Array<{ km: number; lat: number; lon: number }> {
  if (coords.length === 0) return [];
  const primero = coords[0];
  if (!primero) return [];

  const resultado: Array<{ km: number; lat: number; lon: number }> = [
    { km: 0, lat: primero[1], lon: primero[0] },
  ];

  let acumulado = 0;
  let siguienteMarca = pasoKm;

  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    if (!prev || !curr) continue;
    const segDist = distanciaKm(prev[1], prev[0], curr[1], curr[0]);
    if (segDist <= 0) continue;

    while (acumulado + segDist >= siguienteMarca) {
      const frac = (siguienteMarca - acumulado) / segDist;
      const lon = prev[0] + (curr[0] - prev[0]) * frac;
      const lat = prev[1] + (curr[1] - prev[1]) * frac;
      resultado.push({ km: siguienteMarca, lat, lon });
      siguienteMarca += pasoKm;
    }
    acumulado += segDist;
  }

  const ultimo = coords[coords.length - 1];
  if (ultimo && (resultado.length === 1 || acumulado - (resultado[resultado.length - 1]?.km ?? 0) > 1)) {
    resultado.push({ km: Number(acumulado.toFixed(1)), lat: ultimo[1], lon: ultimo[0] });
  }

  return resultado;
}

const ORDEN_SEVERIDAD_RUTA: Record<EstadoTramoRuta, number> = {
  sin_datos: 0,
  sin_senal: 1,
  posible_lluvia: 2,
  lluvia_probable: 3,
};

/**
 * Evalúa una ruta interurbana muestreando cada 5 km (SPEC §2.4 Modo Ruta).
 */
export function evaluarRuta(
  ruta: RutaFeature,
  velocidadKmh: number,
  puntosPrincipales: PuntoGrillaEstado[],
  celdasAuxiliares: CeldaAuxiliar[],
  reportes: ReporteCiudadano[],
  datosCaducados: boolean,
  ahoraMs = Date.now()
): EvaluacionRuta {
  const velSegura = Math.min(Math.max(velocidadKmh, 20), 110);
  const puntosMuestra = muestrearLineaCadaKm(ruta.geometry.coordinates, 5);
  const reportesUnicos = new Map<string, ReporteCiudadano>();

  const muestras: MuestraRuta[] = puntosMuestra.map((m) => {
    const minPaso = (m.km / velSegura) * 60;
    const horaPasoMs = ahoraMs + minPaso * 60000;
    const horaPasoUtc = new Date(horaPasoMs).toISOString();

    let cercanos = 0;
    for (const r of reportes) {
      if (distanciaKm(m.lat, m.lon, r.lat, r.lon) <= 1) {
        cercanos++;
        reportesUnicos.set(r.id, r);
      }
    }

    if (datosCaducados || puntosPrincipales.length === 0) {
      return {
        km: m.km,
        lat: m.lat,
        lon: m.lon,
        hora_paso_utc: horaPasoUtc,
        estado: 'sin_datos',
        precip_esperada_mm: null,
        reportes_cercanos: cercanos,
      };
    }

    // Punto de grilla principal más cercano para leer el pronóstico horario
    let masCercano = puntosPrincipales[0]!;
    let mejorD = Number.POSITIVE_INFINITY;
    for (const p of puntosPrincipales) {
      const d = distanciaKm(m.lat, m.lon, p.lat, p.lon);
      if (d < mejorD) {
        mejorD = d;
        masCercano = p;
      }
    }

    // Buscar la hora pronosticada más cercana a horaPasoMs
    let precipHoraPaso: number | null = masCercano.metricas.intensidad_mmh;
    let menorDiffMs = Number.POSITIVE_INFINITY;
    for (const h of masCercano.metricas.pronostico_horario) {
      const ts = Date.parse(h.hora_utc);
      if (Number.isNaN(ts)) continue;
      const diff = Math.abs(ts - horaPasoMs);
      if (diff < menorDiffMs) {
        menorDiffMs = diff;
        precipHoraPaso = h.precip_mm;
      }
    }

    // Combinar con ETA de celdas activas para esa posición
    const etaMuestra = calcularETA({
      destinoLat: m.lat,
      destinoLon: m.lon,
      intensidadActualDestino: masCercano.metricas.intensidad_mmh,
      primeraHoraPronosticoMin: masCercano.metricas.primera_hora_pronostico_min,
      celdas: celdasAuxiliares,
      datosCaducados,
    });

    let estado: EstadoTramoRuta = 'sin_senal';
    if (precipHoraPaso === null) {
      estado = 'sin_datos';
    } else if (precipHoraPaso >= 2.5 || etaMuestra.estado === 'lloviendo_ahora') {
      estado = 'lluvia_probable';
    } else if (
      precipHoraPaso >= 0.5 ||
      (etaMuestra.estado === 'impacto_estimado' &&
        etaMuestra.minutos_estimados !== null &&
        Math.abs(etaMuestra.minutos_estimados - minPaso) <= 45)
    ) {
      estado = 'posible_lluvia';
    }

    return {
      km: m.km,
      lat: m.lat,
      lon: m.lon,
      hora_paso_utc: horaPasoUtc,
      estado,
      precip_esperada_mm: precipHoraPaso !== null ? Number(precipHoraPaso.toFixed(1)) : null,
      reportes_cercanos: cercanos,
    };
  });

  let peorEstado: EstadoTramoRuta = datosCaducados ? 'sin_datos' : 'sin_senal';
  for (const m of muestras) {
    if (ORDEN_SEVERIDAD_RUTA[m.estado] > ORDEN_SEVERIDAD_RUTA[peorEstado]) {
      peorEstado = m.estado;
    }
  }
  if (muestras.length > 0 && muestras.every((m) => m.estado === 'sin_datos')) {
    peorEstado = 'sin_datos';
  }

  return {
    id: ruta.properties.id,
    nombre: ruta.properties.nombre,
    distancia_km: ruta.properties.distancia_km,
    velocidad_kmh: velSegura,
    duracion_min: Math.round((ruta.properties.distancia_km / velSegura) * 60),
    peor_estado: peorEstado,
    reportes_en_ruta: Array.from(reportesUnicos.values()),
    muestras,
  };
}
