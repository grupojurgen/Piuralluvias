import type { NivelIRA, ResultadoETA } from '../tipos.js';

export interface EntradaTextoClaro {
  zona: string;
  nivel: NivelIRA;
  intensidad_mmh: number | null;
  eta: ResultadoETA | null;
  hora_texto: string;
  confirmado_en_suelo?: boolean;
}

export const VERSION_PLANTILLAS_TEXTO = '1.1.0';

/**
 * Traductor determinístico a lenguaje claro (sin LLM) evitando falsas alarmas:
 * cuando solo existe estimación del modelo Open-Meteo (sin radar terrestre ni reportes
 * confirmados en suelo), jamás afirma rotundamente "Está lloviendo".
 */
export function traducirEstado(entrada: EntradaTextoClaro): string {
  const { zona, nivel, intensidad_mmh, eta, hora_texto, confirmado_en_suelo = false } = entrada;

  // Regla 1: Sin datos
  if (nivel === 'sin_datos' || intensidad_mmh === null) {
    return `No hay datos recientes. No asumas que no llueve; mira la calle y los canales oficiales. (${hora_texto})`;
  }

  // Regla 2: Crítico e I >= 7.5
  if (nivel === 'critico' && intensidad_mmh >= 7.5) {
    return confirmado_en_suelo
      ? `Lluvia fuerte confirmada y aniego muy probable en ${zona}. No cruces agua empozada. (${hora_texto})`
      : `El modelo estima lluvia fuerte y riesgo crítico de aniego en ${zona}. No cruces agua empozada. (${hora_texto})`;
  }

  // Regla 3: Crítico o Alto, I < 0.5
  if ((nivel === 'critico' || nivel === 'alto') && intensidad_mmh < 0.5) {
    return `Sin lluvia relevante según modelo ahora, pero acumuló mucha agua previa en ${zona} y puede seguir empozada. (${hora_texto})`;
  }

  // Regla 4: Crítico (resto)
  if (nivel === 'critico') {
    return `Riesgo crítico de aniego estimado en ${zona}. Evita zonas bajas y no cruces agua empozada. (${hora_texto})`;
  }

  // Regla 5: Alto (resto)
  if (nivel === 'alto') {
    return `El modelo estima probable acumulación de agua en ${zona}. Conductores: tomen rutas alternas. (${hora_texto})`;
  }

  // Regla 6: Moderado e I >= 0.5 (sin afirmar "Está lloviendo" si no hay confirmación en suelo)
  if (nivel === 'moderado' && intensidad_mmh >= 0.5) {
    if (confirmado_en_suelo) {
      return `Vecinos confirman lluvia en suelo y posibles charcos en ${zona}. Reduce la velocidad. (${hora_texto})`;
    }
    if (intensidad_mmh > 2.5) {
      return `El modelo estima lluvia moderada en ${zona}; atento a posibles charcos. (${hora_texto})`;
    }
    return `El modelo estima posible lluvia ligera en ${zona} (sin confirmación en suelo). (${hora_texto})`;
  }

  // Regla 7: Moderado e I < 0.5
  if (nivel === 'moderado' && intensidad_mmh < 0.5) {
    return `Sin lluvia relevante según modelo ahora; atento a posibles charcos previos en ${zona}. (${hora_texto})`;
  }

  // Regla 8: ETA <= 60 min
  if (
    eta &&
    eta.estado === 'impacto_estimado' &&
    eta.minutos_estimados !== null &&
    eta.minutos_estimados <= 60 &&
    eta.rango_texto
  ) {
    return `El modelo estima posible llegada de lluvia a ${zona} en ${eta.rango_texto}. Ten listo tu plan. (${hora_texto})`;
  }

  // Regla 9: I >= 0.5 (nivel bajo)
  if (intensidad_mmh > 2.5) {
    return `El modelo estima lluvia moderada; atento a posibles charcos. (${hora_texto})`;
  }
  if (intensidad_mmh >= 0.5) {
    return `El modelo estima posible lluvia ligera en la zona (sin confirmación en suelo). (${hora_texto})`;
  }

  // Regla 10: < 0.5 mm/h
  return `Sin lluvia relevante según modelo en ${zona}. (${hora_texto})`;
}
