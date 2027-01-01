import { describe, expect, it } from 'vitest';
import { consultaPuntoPeruSchema, crearReporteSchema } from '../../shared/esquemas.ts';
import { dentroDePeru, dentroDeRadioOperativo } from '../../shared/geo.ts';
import { clasificarIntensidadLluvia } from '../../shared/reglas/lluvia.ts';
import {
  describirMovimientoNubes,
  direccionHaciaDondeVanNubes,
} from '../../shared/reglas/viento.ts';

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
    // Miami fuera de Perú
    expect(consultaPuntoPeruSchema.safeParse({ lat: 25.7617, lon: -80.1918 }).success).toBe(false);
    // Cusco permitido para clima, pero bloqueado para reportes ciudadanos de Piura
    expect(
      crearReporteSchema.safeParse({
        categoria: 'lluvia_fuerte',
        lat: -13.532,
        lon: -71.9675,
      }).success
    ).toBe(false);
  });
});

describe('Dirección y movimiento de nubes a 700 hPa — regla (dir + 180) % 360', () => {
  it('invierte exactamente la dirección de origen de Open-Meteo hacia el destino de las nubes', () => {
    expect(direccionHaciaDondeVanNubes(0)).toBe(180); // viene del Norte -> va al Sur
    expect(direccionHaciaDondeVanNubes(135)).toBe(315); // viene del Sureste -> va al Noroeste
    expect(direccionHaciaDondeVanNubes(270)).toBe(90); // viene del Oeste -> va al Este
  });

  it('formatea el texto ciudadano con rumbo invertido y detecta nubes casi estacionarias (< 5 km/h)', () => {
    const haciaNoroeste = describirMovimientoNubes(22, 135);
    expect(haciaNoroeste.hacia_grados).toBe(315);
    expect(haciaNoroeste.abrev).toBe('NO');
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
