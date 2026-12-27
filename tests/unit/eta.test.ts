import { describe, expect, it } from 'vitest';
import { CENTRO_PIURA } from '../../shared/constantes.ts';
import { calcularETA } from '../../shared/reglas/eta.ts';

describe('calcularETA — vientos cardinales, estacionaria y alejándose (SPEC §2.4)', () => {
  it('Viento desde el Norte (0°): celda al norte avanza hacia Piura', () => {
    const r = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 0,
      primeraHoraPronosticoMin: 60,
      celdas: [
        {
          id: 'N1',
          lat: CENTRO_PIURA.lat + 0.2, // ~22 km al norte
          lon: CENTRO_PIURA.lon,
          intensidad_mmh: 4,
          viento_700hpa_kmh: 22,
          viento_700hpa_dir: 0, // viene del N -> va hacia el S
        },
      ],
    });
    expect(r.estado).toBe('impacto_estimado');
    expect(r.minutos_estimados).toBeGreaterThanOrEqual(55);
    expect(r.minutos_estimados).toBeLessThanOrEqual(65);
    expect(r.confianza).toBe('media');
  });

  it('Viento desde el Este (90°): celda al este avanza hacia Piura', () => {
    const r = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 0,
      primeraHoraPronosticoMin: null,
      celdas: [
        {
          id: 'E1',
          lat: CENTRO_PIURA.lat,
          lon: CENTRO_PIURA.lon + 0.25, // ~27.7 km al este
          intensidad_mmh: 3,
          viento_700hpa_kmh: 28,
          viento_700hpa_dir: 90, // viene del E -> va hacia el O
        },
      ],
    });
    expect(r.estado).toBe('impacto_estimado');
    expect(r.confianza).toBe('baja');
  });

  it('Viento desde el Sur (180°): celda al sur avanza hacia Piura', () => {
    const r = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 0,
      primeraHoraPronosticoMin: 40,
      celdas: [
        {
          id: 'S1',
          lat: CENTRO_PIURA.lat - 0.15,
          lon: CENTRO_PIURA.lon,
          intensidad_mmh: 2,
          viento_700hpa_kmh: 25,
          viento_700hpa_dir: 180,
        },
      ],
    });
    expect(r.estado).toBe('impacto_estimado');
  });

  it('Viento desde el Oeste (270°): celda al oeste avanza hacia Piura', () => {
    const r = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 0,
      primeraHoraPronosticoMin: 30,
      celdas: [
        {
          id: 'W1',
          lat: CENTRO_PIURA.lat,
          lon: CENTRO_PIURA.lon - 0.15,
          intensidad_mmh: 2,
          viento_700hpa_kmh: 30,
          viento_700hpa_dir: 270,
        },
      ],
    });
    expect(r.estado).toBe('impacto_estimado');
  });

  it('Viento < 5 km/h devuelve lluvia estacionaria sin ETA', () => {
    const r = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 0,
      primeraHoraPronosticoMin: null,
      celdas: [
        {
          id: 'EST1',
          lat: CENTRO_PIURA.lat + 0.1,
          lon: CENTRO_PIURA.lon,
          intensidad_mmh: 5,
          viento_700hpa_kmh: 3,
          viento_700hpa_dir: 0,
        },
      ],
    });
    expect(r.estado).toBe('estacionaria');
    expect(r.mensaje).toContain('estacionaria');
  });

  it('Celda alejándose devuelve sin lluvia relevante acercándose en 3 h', () => {
    const r = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 0,
      primeraHoraPronosticoMin: null,
      celdas: [
        {
          id: 'ALEJ',
          lat: CENTRO_PIURA.lat + 0.2, // al norte
          lon: CENTRO_PIURA.lon,
          intensidad_mmh: 8,
          viento_700hpa_kmh: 25,
          viento_700hpa_dir: 180, // sopla desde el sur hacia el norte (se aleja)
        },
      ],
    });
    expect(r.estado).toBe('sin_llegada');
    expect(r.mensaje).toContain('próximas 3 h');
  });

  it('Intensidad 0.5–2.5 mm/h sin confirmación en suelo usa lenguaje de estimación prudente', () => {
    const rLigera = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 1.2,
      primeraHoraPronosticoMin: 0,
      celdas: [],
    });
    expect(rLigera.estado).toBe('lloviendo_ahora');
    expect(rLigera.mensaje).toBe(
      'El modelo estima posible lluvia ligera en la zona (sin confirmación en suelo)'
    );

    const rModerada = calcularETA({
      destinoLat: CENTRO_PIURA.lat,
      destinoLon: CENTRO_PIURA.lon,
      intensidadActualDestino: 3.4,
      primeraHoraPronosticoMin: 0,
      celdas: [],
    });
    expect(rModerada.mensaje).toBe('El modelo estima lluvia moderada; atento a posibles charcos');
  });
});
