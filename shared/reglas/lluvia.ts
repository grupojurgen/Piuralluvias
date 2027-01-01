export type CategoriaIntensidadLluvia =
  | 'sin_lluvia'
  | 'debil'
  | 'moderada'
  | 'fuerte'
  | 'muy_fuerte'
  | 'sin_datos';

export interface ClasificacionIntensidad {
  categoria: CategoriaIntensidadLluvia;
  etiqueta: string;
  claseColor: string;
  clasePill: string;
}

/**
 * Clasifica un valor de intensidad de precipitación en mm/h en lenguaje ciudadano claro:
 * < 0.5: Sin lluvia · 0.5–2.4: Débil · 2.5–7.5: Moderada · 7.6–20: Fuerte · > 20: Muy fuerte
 */
export function clasificarIntensidadLluvia(mmh: number | null | undefined): ClasificacionIntensidad {
  if (mmh === null || mmh === undefined || !Number.isFinite(mmh) || mmh < 0) {
    return {
      categoria: 'sin_datos',
      etiqueta: 'Sin datos',
      claseColor: 'text-sin-datos',
      clasePill: 'border-sin-datos/40 bg-sin-datos/15 text-sin-datos',
    };
  }

  // Redondear a 1 decimal para evitar ambigüedad en bordes como 2.46 -> 2.5 o 7.54 -> 7.5
  const v = Math.round(mmh * 10) / 10;

  if (v < 0.5) {
    return {
      categoria: 'sin_lluvia',
      etiqueta: 'Sin lluvia',
      claseColor: 'text-texto2',
      clasePill: 'border-borde bg-superficie text-texto2',
    };
  }
  if (v < 2.5) {
    return {
      categoria: 'debil',
      etiqueta: 'Débil',
      claseColor: 'text-acento',
      clasePill: 'border-acento/40 bg-acento/15 text-acento',
    };
  }
  if (v <= 7.5) {
    return {
      categoria: 'moderada',
      etiqueta: 'Moderada',
      claseColor: 'text-moderado',
      clasePill: 'border-moderado/40 bg-moderado/15 text-moderado',
    };
  }
  if (v <= 20) {
    return {
      categoria: 'fuerte',
      etiqueta: 'Fuerte',
      claseColor: 'text-alto',
      clasePill: 'border-alto/40 bg-alto/15 text-alto',
    };
  }
  return {
    categoria: 'muy_fuerte',
    etiqueta: 'Muy fuerte',
    claseColor: 'text-critico',
    clasePill: 'border-critico/50 bg-critico/15 text-critico',
  };
}

export function formatearIntensidadConCategoria(mmh: number | null | undefined): string {
  if (mmh === null || mmh === undefined || !Number.isFinite(mmh)) {
    return 'Sin datos';
  }
  const info = clasificarIntensidadLluvia(mmh);
  return `${mmh.toFixed(1)} mm/h (${info.etiqueta})`;
}
