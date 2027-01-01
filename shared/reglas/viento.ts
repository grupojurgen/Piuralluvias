import type { MallaVientoPeru, NodoMallaViento } from '../tipos.js';

export interface CardinalViento {
  nombre: string;
  abrev: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SO' | 'O' | 'NO';
}

export interface MovimientoNubesInfo {
  disponible: boolean;
  estacionario: boolean;
  velocidad_kmh: number | null;
  desde_grados: number | null;
  hacia_grados: number | null;
  cardinal: string | null;
  abrev: CardinalViento['abrev'] | null;
  texto: string;
}

export const CONFIG_MALLA_PERU = {
  latMin: -18.5,
  latMax: 0.0,
  lonMin: -81.8,
  lonMax: -68.5,
  filas: 8,
  columnas: 6,
} as const;

const SECTORES_CARDINALES: readonly CardinalViento[] = [
  { nombre: 'Norte', abrev: 'N' },
  { nombre: 'Noreste', abrev: 'NE' },
  { nombre: 'Este', abrev: 'E' },
  { nombre: 'Sureste', abrev: 'SE' },
  { nombre: 'Sur', abrev: 'S' },
  { nombre: 'Suroeste', abrev: 'SO' },
  { nombre: 'Oeste', abrev: 'O' },
  { nombre: 'Noroeste', abrev: 'NO' },
] as const;

/**
 * Genera los 48 nodos (6 columnas × 8 filas) que cubren todo el Perú
 * en orden fila-mayor: fila 0 = latMin (-18.5) -> fila 7 = latMax (0.0),
 * col 0 = lonMin (-81.8) -> col 5 = lonMax (-68.5).
 */
export function generarCoordenadasMallaPeru(): Array<{
  fila: number;
  columna: number;
  lat: number;
  lon: number;
}> {
  const { latMin, latMax, lonMin, lonMax, filas, columnas } = CONFIG_MALLA_PERU;
  const pasoLat = (latMax - latMin) / (filas - 1);
  const pasoLon = (lonMax - lonMin) / (columnas - 1);
  const puntos: Array<{ fila: number; columna: number; lat: number; lon: number }> = [];

  for (let r = 0; r < filas; r++) {
    const lat = Number((latMin + r * pasoLat).toFixed(4));
    for (let c = 0; c < columnas; c++) {
      const lon = Number((lonMin + c * pasoLon).toFixed(4));
      puntos.push({ fila: r, columna: c, lat, lon });
    }
  }
  return puntos;
}

/**
 * REGLA METEOROLÓGICA CRÍTICA:
 * `wind_direction` en Open-Meteo indica de DÓNDE VIENE el viento.
 * Se aplica `(dir + 180) % 360` para obtener HACIA DÓNDE VAN las nubes.
 */
export function direccionHaciaDondeVanNubes(dirOrigenGrados: number): number {
  const normOrigen = ((dirOrigenGrados % 360) + 360) % 360;
  return (normOrigen + 180) % 360;
}

export function obtenerCardinalEspanol(gradosHacia: number): CardinalViento {
  const norm = ((gradosHacia % 360) + 360) % 360;
  const idx = Math.round(norm / 45) % 8;
  return SECTORES_CARDINALES[idx]!;
}

/**
 * Convierte velocidad (km/h) y dirección de origen de Open-Meteo (grados)
 * al vector cartesiano de desplazamiento de nubes `(u, v)` en km/h:
 * - `u`: componente hacia el Este (+Este, -Oeste)
 * - `v`: componente hacia el Norte (+Norte, -Sur)
 */
export function vientoOrigenAVectorUV(
  velocidadKmh: number,
  dirOrigenGrados: number
): { u: number; v: number; desde_grados: number; hacia_grados: number } {
  const desde = ((dirOrigenGrados % 360) + 360) % 360;
  const hacia = direccionHaciaDondeVanNubes(desde);
  const rad = (hacia * Math.PI) / 180;
  const u = velocidadKmh * Math.sin(rad);
  const v = velocidadKmh * Math.cos(rad);
  return {
    u: Number(u.toFixed(3)),
    v: Number(v.toFixed(3)),
    desde_grados: Number(desde.toFixed(1)),
    hacia_grados: Number(hacia.toFixed(1)),
  };
}

/**
 * Reconstruye magnitud, rumbo y texto ciudadano a partir de un vector `(u, v)` interpolado.
 */
export function vectorUVAMovimientoNubes(
  u: number | null | undefined,
  v: number | null | undefined
): MovimientoNubesInfo {
  if (
    u === null ||
    u === undefined ||
    !Number.isFinite(u) ||
    v === null ||
    v === undefined ||
    !Number.isFinite(v)
  ) {
    return {
      disponible: false,
      estacionario: false,
      velocidad_kmh: null,
      desde_grados: null,
      hacia_grados: null,
      cardinal: null,
      abrev: null,
      texto: 'Movimiento de nubes sin datos',
    };
  }

  const velocidad = Math.hypot(u, v);
  const haciaRaw = ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360;
  const hacia = Number(haciaRaw.toFixed(1));
  const desde = Number(((haciaRaw + 180) % 360).toFixed(1));
  const sector = obtenerCardinalEspanol(hacia);
  const velRedondeada = Math.round(velocidad);

  if (velocidad < 5) {
    return {
      disponible: true,
      estacionario: true,
      velocidad_kmh: Number(velocidad.toFixed(1)),
      desde_grados: desde,
      hacia_grados: hacia,
      cardinal: sector.nombre,
      abrev: sector.abrev,
      texto: 'Nubes casi estacionarias',
    };
  }

  return {
    disponible: true,
    estacionario: false,
    velocidad_kmh: Number(velocidad.toFixed(1)),
    desde_grados: desde,
    hacia_grados: hacia,
    cardinal: sector.nombre,
    abrev: sector.abrev,
    texto: `Nubes hacia el ${sector.nombre} (${sector.abrev}) · ${velRedondeada} km/h`,
  };
}

/**
 * Interpolación bilineal estrictamente sobre componentes vectoriales `(u, v)`
 * usando los 4 nodos vecinos de la malla regular. Evita por completo el error
 * de discontinuidad angular en el cruce 359° <-> 1°.
 */
export function interpolarMallaBilineal(
  malla: MallaVientoPeru | null | undefined,
  lat: number,
  lon: number
): { u: number; v: number; magnitud_kmh: number; hacia_grados: number } | null {
  if (!malla || malla.filas < 2 || malla.columnas < 2) return null;
  if (malla.nodos.length < malla.filas * malla.columnas) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  if (
    lat < malla.lat_min ||
    lat > malla.lat_max ||
    lon < malla.lon_min ||
    lon > malla.lon_max
  ) {
    return null;
  }

  const posFila = ((lat - malla.lat_min) / (malla.lat_max - malla.lat_min)) * (malla.filas - 1);
  const posCol = ((lon - malla.lon_min) / (malla.lon_max - malla.lon_min)) * (malla.columnas - 1);

  const r0 = Math.min(Math.max(Math.floor(posFila), 0), malla.filas - 2);
  const c0 = Math.min(Math.max(Math.floor(posCol), 0), malla.columnas - 2);
  const r1 = r0 + 1;
  const c1 = c0 + 1;

  const ty = Math.min(Math.max(posFila - r0, 0), 1);
  const tx = Math.min(Math.max(posCol - c0, 0), 1);

  const n00: NodoMallaViento | undefined = malla.nodos[r0 * malla.columnas + c0];
  const n10: NodoMallaViento | undefined = malla.nodos[r0 * malla.columnas + c1];
  const n01: NodoMallaViento | undefined = malla.nodos[r1 * malla.columnas + c0];
  const n11: NodoMallaViento | undefined = malla.nodos[r1 * malla.columnas + c1];

  const esquinas: Array<{ nodo: NodoMallaViento | undefined; peso: number }> = [
    { nodo: n00, peso: (1 - tx) * (1 - ty) },
    { nodo: n10, peso: tx * (1 - ty) },
    { nodo: n01, peso: (1 - tx) * ty },
    { nodo: n11, peso: tx * ty },
  ];

  let sumaU = 0;
  let sumaV = 0;
  let sumaPesos = 0;

  for (const { nodo, peso } of esquinas) {
    if (
      nodo &&
      nodo.u_kmh !== null &&
      Number.isFinite(nodo.u_kmh) &&
      nodo.v_kmh !== null &&
      Number.isFinite(nodo.v_kmh)
    ) {
      sumaU += nodo.u_kmh * peso;
      sumaV += nodo.v_kmh * peso;
      sumaPesos += peso;
    }
  }

  if (sumaPesos <= 0) return null;

  const u = sumaU / sumaPesos;
  const v = sumaV / sumaPesos;
  const magnitud_kmh = Math.hypot(u, v);
  const hacia_grados = ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360;

  return {
    u,
    v,
    magnitud_kmh,
    hacia_grados,
  };
}

/**
 * Describe en lenguaje claro hacia dónde viajan las nubes a ~3 km de altura (700 hPa).
 */
export function describirMovimientoNubes(
  velocidadKmh: number | null | undefined,
  dirOrigenGrados: number | null | undefined
): MovimientoNubesInfo {
  if (
    velocidadKmh === null ||
    velocidadKmh === undefined ||
    !Number.isFinite(velocidadKmh) ||
    velocidadKmh < 0 ||
    dirOrigenGrados === null ||
    dirOrigenGrados === undefined ||
    !Number.isFinite(dirOrigenGrados)
  ) {
    return {
      disponible: false,
      estacionario: false,
      velocidad_kmh: null,
      desde_grados: null,
      hacia_grados: null,
      cardinal: null,
      abrev: null,
      texto: 'Movimiento de nubes sin datos',
    };
  }

  const vec = vientoOrigenAVectorUV(velocidadKmh, dirOrigenGrados);
  return vectorUVAMovimientoNubes(vec.u, vec.v);
}
