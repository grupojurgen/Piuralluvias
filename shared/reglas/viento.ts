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

  const desde = Number((((dirOrigenGrados % 360) + 360) % 360).toFixed(1));
  const hacia = Number(direccionHaciaDondeVanNubes(desde).toFixed(1));
  const velRedondeada = Math.round(velocidadKmh);
  const sector = obtenerCardinalEspanol(hacia);

  if (velocidadKmh < 5) {
    return {
      disponible: true,
      estacionario: true,
      velocidad_kmh: Number(velocidadKmh.toFixed(1)),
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
    velocidad_kmh: Number(velocidadKmh.toFixed(1)),
    desde_grados: desde,
    hacia_grados: hacia,
    cardinal: sector.nombre,
    abrev: sector.abrev,
    texto: `Nubes hacia el ${sector.nombre} (${sector.abrev}) · ${velRedondeada} km/h`,
  };
}
