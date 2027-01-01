import {
  BOUNDING_BOX_PERU,
  BOUNDING_BOX_PIURA,
  CENTRO_PIURA,
  DISTANCIA_VINCULO_CUENCA_KM,
  RADIO_OPERATIVO_KM,
} from './constantes.js';
import type { CuencaFeature } from './tipos.js';

const RAD = Math.PI / 180;
const RADIO_TIERRA_KM = 6371.0088;

export function distanciaKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function dentroDeBoundingBox(lat: number, lon: number): boolean {
  return (
    lat >= BOUNDING_BOX_PIURA.latMin &&
    lat <= BOUNDING_BOX_PIURA.latMax &&
    lon >= BOUNDING_BOX_PIURA.lonMin &&
    lon <= BOUNDING_BOX_PIURA.lonMax
  );
}

export function dentroDeRadioOperativo(lat: number, lon: number): boolean {
  return (
    dentroDeBoundingBox(lat, lon) &&
    distanciaKm(CENTRO_PIURA.lat, CENTRO_PIURA.lon, lat, lon) <= RADIO_OPERATIVO_KM
  );
}

export function dentroDePeru(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= BOUNDING_BOX_PERU.latMin &&
    lat <= BOUNDING_BOX_PERU.latMax &&
    lon >= BOUNDING_BOX_PERU.lonMin &&
    lon <= BOUNDING_BOX_PERU.lonMax
  );
}

export function redondearCoord3(valor: number): number {
  return Math.round(valor * 1000) / 1000;
}

export function redondearGrilla05(valor: number): number {
  return Number((Math.round(valor * 20) / 20).toFixed(2));
}

/**
 * Proyecta un vector de desplazamiento C -> P en kilómetros en un plano local centrado en P.
 */
export function desplazarKmLocal(
  latC: number,
  lonC: number,
  latP: number,
  lonP: number
): { dx: number; dy: number } {
  const kmPorGradoLon = 111.32 * Math.cos(latP * RAD);
  const kmPorGradoLat = 110.574;
  return {
    dx: (lonP - lonC) * kmPorGradoLon,
    dy: (latP - latC) * kmPorGradoLat,
  };
}

/**
 * Genera el anillo GeoJSON del círculo operativo de radioKm alrededor de (lat, lon).
 */
export function crearCirculoGeoJSON(
  lat: number,
  lon: number,
  radioKm: number,
  pasos = 96
): { type: 'Feature'; properties: { radio_km: number }; geometry: { type: 'Polygon'; coordinates: [number, number][][] } } {
  const anillo: [number, number][] = [];
  const dLat = radioKm / 110.574;
  const dLon = radioKm / (111.32 * Math.cos(lat * RAD));
  for (let i = 0; i <= pasos; i++) {
    const ang = (i / pasos) * 2 * Math.PI;
    anillo.push([
      Number((lon + dLon * Math.cos(ang)).toFixed(5)),
      Number((lat + dLat * Math.sin(ang)).toFixed(5)),
    ]);
  }
  return {
    type: 'Feature',
    properties: { radio_km: radioKm },
    geometry: {
      type: 'Polygon',
      coordinates: [anillo],
    },
  };
}

/**
 * Calcula un centroide representativo de una cuenca GeoJSON (Point, Polygon o MultiPolygon).
 */
export function centroideCuenca(feature: CuencaFeature): { lat: number; lon: number } | null {
  const geom = feature.geometry;
  if (!geom) return null;

  if (geom.type === 'Point') {
    const [lon, lat] = geom.coordinates;
    return { lat, lon };
  }

  const extraerAnillo = (anillo: number[][]): { lat: number; lon: number } | null => {
    if (anillo.length === 0) return null;
    let sumLon = 0;
    let sumLat = 0;
    let count = 0;
    for (const pt of anillo) {
      const lon = pt[0];
      const lat = pt[1];
      if (typeof lon === 'number' && typeof lat === 'number') {
        sumLon += lon;
        sumLat += lat;
        count++;
      }
    }
    if (count === 0) return null;
    return { lat: sumLat / count, lon: sumLon / count };
  };

  if (geom.type === 'Polygon') {
    const outer = geom.coordinates[0];
    return outer ? extraerAnillo(outer) : null;
  }

  if (geom.type === 'MultiPolygon') {
    const firstPoly = geom.coordinates[0];
    const outer = firstPoly?.[0];
    return outer ? extraerAnillo(outer) : null;
  }

  return null;
}

/**
 * Encuentra el ID de la cuenca más cercana dentro del umbral (500 m por defecto).
 */
export function cuencaMasCercana(
  lat: number,
  lon: number,
  cuencas: CuencaFeature[],
  maxDistKm = DISTANCIA_VINCULO_CUENCA_KM
): string | null {
  let mejorId: string | null = null;
  let mejorDist = Number.POSITIVE_INFINITY;

  for (const c of cuencas) {
    const centro = centroideCuenca(c);
    if (!centro) continue;
    const d = distanciaKm(lat, lon, centro.lat, centro.lon);
    if (d <= maxDistKm && d < mejorDist) {
      mejorDist = d;
      mejorId = c.properties.id;
    }
  }
  return mejorId;
}

/**
 * Genera la grilla auxiliar regular de 0.25° recortada al radio de 100 km (SPEC §1.5).
 */
export function generarGrillaAuxiliar(
  pasoGrados = 0.25
): Array<{ id: string; lat: number; lon: number }> {
  const puntos: Array<{ id: string; lat: number; lon: number }> = [];
  let idx = 1;
  for (let lat = -6.25; lat <= -4.25; lat = Number((lat + pasoGrados).toFixed(4))) {
    for (let lon = -81.75; lon <= -79.5; lon = Number((lon + pasoGrados).toFixed(4))) {
      if (distanciaKm(CENTRO_PIURA.lat, CENTRO_PIURA.lon, lat, lon) <= RADIO_OPERATIVO_KM) {
        puntos.push({
          id: `AUX-${String(idx).padStart(2, '0')}`,
          lat,
          lon,
        });
        idx++;
      }
    }
  }
  return puntos;
}

/**
 * Formatea una marca ISO UTC en ambos husos según SPEC §1.2:
 * `14:30 UTC · 09:30 LT (UTC-5)`
 */
export function formatearHoraDual(isoUtc: string | null): string {
  if (!isoUtc) return 'Sin hora disponible';
  const fecha = new Date(isoUtc);
  if (Number.isNaN(fecha.getTime())) return 'Hora inválida';

  const fmtUtc = new Intl.DateTimeFormat('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(fecha);

  const fmtLima = new Intl.DateTimeFormat('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Lima',
  }).format(fecha);

  return `${fmtUtc} UTC · ${fmtLima} LT (UTC-5)`;
}

export function formatearHoraCortaLT(isoUtc: string | null): string {
  if (!isoUtc) return '—';
  const fecha = new Date(isoUtc);
  if (Number.isNaN(fecha.getTime())) return '—';
  const fmtLima = new Intl.DateTimeFormat('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Lima',
  }).format(fecha);
  return `${fmtLima} LT`;
}

export function calcularEdadMinutos(isoUtc: string | null, ahoraMs = Date.now()): number | null {
  if (!isoUtc) return null;
  const ts = Date.parse(isoUtc);
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((ahoraMs - ts) / 60000));
}

/**
 * Convierte lat/lon y zoom a coordenadas de tesela Web Mercator (x, y).
 */
export function latLonATesela(lat: number, lon: number, zoom: number): { x: number; y: number; z: number } {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = lat * RAD;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return { x, y, z: zoom };
}
