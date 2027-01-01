import { describe, expect, it } from 'vitest';
import { consultaPuntoPeruSchema, crearReporteSchema } from '../../shared/esquemas.ts';
import { dentroDePeru, dentroDeRadioOperativo } from '../../shared/geo.ts';
import { clasificarIntensidadLluvia } from '../../shared/reglas/lluvia.ts';
import {
  CONFIG_MALLA_PERU,
  describirMovimientoNubes,
  direccionHaciaDondeVanNubes,
  generarCoordenadasMallaPeru,
  interpolarMallaBilineal,
  vectorUVAMovimientoNubes,
  vientoOrigenAVectorUV,
} from '../../shared/reglas/viento.ts';
import type { MallaVientoPeru } from '../../shared/tipos.ts';

describe('Cobertura en todo el Perú vs. cerco estricto de reportes en Piura', () => {
  it('acepta consultas meteorológicas en cualquier ciudad del Perú (Piura, Lima, Cusco, Arequipa, Trujillo, Iquitos)', () => {
    const ciudades = [
      { nombre: 'Piura', lat: -5.1945, lon: -80.6328, enPiura: true },
      { nombre: 'Lima', lat: -12.0464, lon: -77.0428, enPiura: false },
      { nombre: 'Cusco', lat: -13.532, lon: -71.9675, enPiura: false },
      { nombre: 'Arequipa', lat: -16.409, lon: -71.5375, enPiura: false },
      { nombre: 'Trujillo', lat: -8.116, lon: -79.03, enPiura: false },
      { nombre: 'Iquitos', lat: -3.7491, lon: -73.2538, enPiura: false },
    ];

    for (const c of ciudades) {
      expect(dentroDePeru(c.lat, c.lon)).toBe(true);
      expect(consultaPuntoPeruSchema.safeParse({ lat: c.lat, lon: c.lon }).success).toBe(true);
      expect(dentroDeRadioOperativo(c.lat, c.lon)).toBe(c.enPiura);
    }
  });

  it('rechaza consultas meteorológicas fuera del Perú y mantiene reportes restringidos a Piura', () => {
    expect(consultaPuntoPeruSchema.safeParse({ lat: 25.7617, lon: -80.1918 }).success).toBe(false);
    expect(
      crearReporteSchema.safeParse({
        categoria: 'lluvia_fuerte',
        lat: -13.532,
        lon: -71.9675,
      }).success
    ).toBe(false);
  });
});

describe('Conversión (dir + 180) -> (u, v) e interpolación bilineal 2D', () => {
  it('genera exactamente 48 nodos (6 columnas × 8 filas) cubriendo todo el Perú', () => {
    const nodos = generarCoordenadasMallaPeru();
    expect(nodos).toHaveLength(48);
    expect(nodos[0]).toEqual({
      fila: 0,
      columna: 0,
      lat: CONFIG_MALLA_PERU.latMin,
      lon: CONFIG_MALLA_PERU.lonMin,
    });
    expect(nodos[47]).toEqual({
      fila: 7,
      columna: 5,
      lat: CONFIG_MALLA_PERU.latMax,
      lon: CONFIG_MALLA_PERU.lonMax,
    });
  });

  it('convierte correctamente viento de origen Open-Meteo a componentes (u, v) de movimiento de nubes', () => {
    // Viento viene del Este (90°) a 20 km/h -> nubes van al Oeste (270°): u = -20, v = 0
    const alOeste = vientoOrigenAVectorUV(20, 90);
    expect(alOeste.hacia_grados).toBe(270);
    expect(alOeste.u).toBeCloseTo(-20, 2);
    expect(alOeste.v).toBeCloseTo(0, 2);

    // Viento viene del Sur (180°) a 15 km/h -> nubes van al Norte (0°): u = 0, v = +15
    const alNorte = vientoOrigenAVectorUV(15, 180);
    expect(alNorte.hacia_grados).toBe(0);
    expect(alNorte.u).toBeCloseTo(0, 2);
    expect(alNorte.v).toBeCloseTo(15, 2);
  });

  it('resuelve sin error de discontinuidad el cruce angular 350° <-> 10° interpolando (u, v)', () => {
    // Nodos oeste: viento desde 170° -> nubes hacia 350° (NNO)
    // Nodos este: viento desde 190° -> nubes hacia 10° (NNE)
    // El punto medio DEBE apuntar al Norte (~0°/360°), jamás a 180° Sur.
    const oeste = vientoOrigenAVectorUV(20, 170); // hacia 350°
    const este = vientoOrigenAVectorUV(20, 190); // hacia 10°

    const malla2x2: MallaVientoPeru = {
      lat_min: -12,
      lat_max: -10,
      lon_min: -78,
      lon_max: -76,
      filas: 2,
      columnas: 2,
      nodos: [
        {
          lat: -12,
          lon: -78,
          u_kmh: oeste.u,
          v_kmh: oeste.v,
          velocidad_kmh: 20,
          desde_grados: 170,
          hacia_grados: 350,
        },
        {
          lat: -12,
          lon: -76,
          u_kmh: este.u,
          v_kmh: este.v,
          velocidad_kmh: 20,
          desde_grados: 190,
          hacia_grados: 10,
        },
        {
          lat: -10,
          lon: -78,
          u_kmh: oeste.u,
          v_kmh: oeste.v,
          velocidad_kmh: 20,
          desde_grados: 170,
          hacia_grados: 350,
        },
        {
          lat: -10,
          lon: -76,
          u_kmh: este.u,
          v_kmh: este.v,
          velocidad_kmh: 20,
          desde_grados: 190,
          hacia_grados: 10,
        },
      ],
    };

    const centro = interpolarMallaBilineal(malla2x2, -11, -77);
    expect(centro).not.toBeNull();
    expect(centro!.u).toBeCloseTo(0, 2);
    expect(centro!.v).toBeGreaterThan(19);
    // Ángulo resultante ~0° (o ~360°), nunca cercano a 180°
    const distANorte = Math.min(centro!.hacia_grados, 360 - centro!.hacia_grados);
    expect(distANorte).toBeLessThan(0.5);

    const info = vectorUVAMovimientoNubes(centro!.u, centro!.v);
    expect(info.abrev).toBe('N');
    expect(info.texto).toBe('Nubes hacia el Norte (N) · 20 km/h');
  });

  it('curva suavemente entre flujo Sur->Norte (costa) y Este->Oeste (norte) y devuelve null fuera de la malla', () => {
    const alNorte = vientoOrigenAVectorUV(20, 180); // u=0, v=+20
    const alOeste = vientoOrigenAVectorUV(20, 90); // u=-20, v=0

    const mallaCurva: MallaVientoPeru = {
      lat_min: -14,
      lat_max: -4,
      lon_min: -81,
      lon_max: -75,
      filas: 2,
      columnas: 2,
      nodos: [
        // Fila sur (-14): flujo hacia el Norte
        { lat: -14, lon: -81, u_kmh: alNorte.u, v_kmh: alNorte.v, velocidad_kmh: 20, desde_grados: 180, hacia_grados: 0 },
        { lat: -14, lon: -75, u_kmh: alNorte.u, v_kmh: alNorte.v, velocidad_kmh: 20, desde_grados: 180, hacia_grados: 0 },
        // Fila norte (-4): flujo hacia el Oeste
        { lat: -4, lon: -81, u_kmh: alOeste.u, v_kmh: alOeste.v, velocidad_kmh: 20, desde_grados: 90, hacia_grados: 270 },
        { lat: -4, lon: -75, u_kmh: alOeste.u, v_kmh: alOeste.v, velocidad_kmh: 20, desde_grados: 90, hacia_grados: 270 },
      ],
    };

    // En la mitad (-9): transición diagonal hacia el Noroeste (315°)
    const medio = interpolarMallaBilineal(mallaCurva, -9, -78);
    expect(medio).not.toBeNull();
    expect(medio!.hacia_grados).toBeCloseTo(315, 1);

    // Fuera de la malla: no inventa vectores
    expect(interpolarMallaBilineal(mallaCurva, -22, -78)).toBeNull();
  });

  it('invierte la dirección de origen y detecta nubes casi estacionarias (< 5 km/h)', () => {
    expect(direccionHaciaDondeVanNubes(0)).toBe(180);
    expect(direccionHaciaDondeVanNubes(135)).toBe(315);

    const haciaNoroeste = describirMovimientoNubes(22, 135);
    expect(haciaNoroeste.texto).toBe('Nubes hacia el Noroeste (NO) · 22 km/h');

    const estacionaria = describirMovimientoNubes(3.4, 90);
    expect(estacionaria.estacionario).toBe(true);
    expect(estacionaria.texto).toBe('Nubes casi estacionarias');
  });
});

describe('Categorías ciudadanas de intensidad de lluvia (mm/h)', () => {
  it('clasifica exactamente los 5 rangos solicitados', () => {
    expect(clasificarIntensidadLluvia(0).etiqueta).toBe('Sin lluvia');
    expect(clasificarIntensidadLluvia(0.4).etiqueta).toBe('Sin lluvia');
    expect(clasificarIntensidadLluvia(0.5).etiqueta).toBe('Débil');
    expect(clasificarIntensidadLluvia(2.4).etiqueta).toBe('Débil');
    expect(clasificarIntensidadLluvia(2.5).etiqueta).toBe('Moderada');
    expect(clasificarIntensidadLluvia(7.5).etiqueta).toBe('Moderada');
    expect(clasificarIntensidadLluvia(7.6).etiqueta).toBe('Fuerte');
    expect(clasificarIntensidadLluvia(20).etiqueta).toBe('Fuerte');
    expect(clasificarIntensidadLluvia(20.5).etiqueta).toBe('Muy fuerte');
    expect(clasificarIntensidadLluvia(null).etiqueta).toBe('Sin datos');
  });
});
