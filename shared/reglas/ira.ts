import { IRA_VERSION } from '../constantes.ts';
import type { EstadoSare, NivelIRA, ResultadoIRA } from '../tipos.ts';

export interface EntradaIRA {
  intensidad_mmh: number | null;
  a1_mm: number | null;
  a6_mm: number | null;
  a24_mm: number | null;
  a72_mm: number | null;
  sare_estado: EstadoSare;
  datos_caducados?: boolean;
}

function normalizar(valor: number, umbral: number): number {
  if (umbral <= 0) return 0;
  return Math.min(Math.max(valor, 0) / umbral, 1);
}

export function factorDrenaje(sareEstado: EstadoSare, a1Mm: number): number {
  switch (sareEstado) {
    case 'sin_sare_verificado':
    case 'no_operativo':
      return 1.15;
    case 'por_verificar':
      return 1.0;
    case 'operativo_verificado':
      return a1Mm < 5 ? 0.9 : 1.0;
  }
}

export function pisoEmpozamiento(a24Mm: number, a72Mm: number): number {
  if (a24Mm >= 30) return 50;
  if (a72Mm >= 20) return 25;
  return 0;
}

export function metadatosNivel(nivel: NivelIRA): {
  icono: '✓' | '!' | '▲' | '■' | '?';
  etiqueta: string;
  significado: string;
} {
  switch (nivel) {
    case 'bajo':
      return {
        icono: '✓',
        etiqueta: 'Bajo',
        significado: 'Sin señal relevante de aniego',
      };
    case 'moderado':
      return {
        icono: '!',
        etiqueta: 'Moderado',
        significado: 'Posibles charcos; conducir con precaución',
      };
    case 'alto':
      return {
        icono: '▲',
        etiqueta: 'Alto',
        significado: 'Probable aniego; evitar la zona si se puede',
      };
    case 'critico':
      return {
        icono: '■',
        etiqueta: 'Crítico',
        significado: 'Aniego muy probable; no cruzar agua empozada',
      };
    case 'sin_datos':
      return {
        icono: '?',
        etiqueta: 'Sin datos',
        significado: 'Faltan datos recientes del modelo',
      };
  }
}

export function nivelDesdeIRA(ira: number | null): NivelIRA {
  if (ira === null || Number.isNaN(ira)) return 'sin_datos';
  if (ira <= 24) return 'bajo';
  if (ira <= 49) return 'moderado';
  if (ira <= 74) return 'alto';
  return 'critico';
}

/**
 * Calcula el Índice de Riesgo de Aniego (IRA, 0–100) exactamente según SPEC.md §2.3.
 */
export function calcularIRA(entrada: EntradaIRA): ResultadoIRA {
  const {
    intensidad_mmh,
    a1_mm,
    a6_mm,
    a24_mm,
    a72_mm,
    sare_estado,
    datos_caducados,
  } = entrada;

  if (
    datos_caducados ||
    intensidad_mmh === null ||
    a1_mm === null ||
    a6_mm === null ||
    a24_mm === null ||
    a72_mm === null
  ) {
    const meta = metadatosNivel('sin_datos');
    return {
      ira: null,
      nivel: 'sin_datos',
      ...meta,
      base: null,
      factor_drenaje: null,
      piso: null,
      version: IRA_VERSION,
    };
  }

  const base =
    100 *
    (0.35 * normalizar(a1_mm, 10) +
      0.25 * normalizar(a6_mm, 25) +
      0.15 * normalizar(a24_mm, 50) +
      0.25 * normalizar(intensidad_mmh, 15));

  const fd = factorDrenaje(sare_estado, a1_mm);
  const piso = pisoEmpozamiento(a24_mm, a72_mm);
  const ira = Math.round(Math.max(piso, Math.min(100, base * fd)));
  const nivel = nivelDesdeIRA(ira);
  const meta = metadatosNivel(nivel);

  return {
    ira,
    nivel,
    ...meta,
    base: Number(base.toFixed(2)),
    factor_drenaje: fd,
    piso,
    version: IRA_VERSION,
  };
}
