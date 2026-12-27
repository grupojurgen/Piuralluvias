import { describe, expect, it } from 'vitest';
import { crearReporteSchema } from '../../shared/esquemas.ts';

describe('crearReporteSchema — validación estricta AppSec (SPEC §4.5)', () => {
  it('acepta un reporte válido dentro de Piura', () => {
    const res = crearReporteSchema.safeParse({
      categoria: 'calle_anegada',
      lat: -5.1945,
      lon: -80.6328,
      nota: 'Agua acumulada frente al óvalo',
    });
    expect(res.success).toBe(true);
  });

  it('rechaza campos extra (anti asignación masiva)', () => {
    const res = crearReporteSchema.safeParse({
      categoria: 'calle_anegada',
      lat: -5.1945,
      lon: -80.6328,
      confirmaciones: 99,
      estado: 'visible',
    });
    expect(res.success).toBe(false);
  });

  it('rechaza coordenadas fuera del bounding box o radio de 100 km', () => {
    const lima = crearReporteSchema.safeParse({
      categoria: 'lluvia_fuerte',
      lat: -12.0464,
      lon: -77.0428,
    });
    expect(lima.success).toBe(false);

    // Dentro de bbox pero > 100 km del centro de Piura
    const lejano = crearReporteSchema.safeParse({
      categoria: 'lluvia_fuerte',
      lat: -4.05,
      lon: -79.25,
    });
    expect(lejano.success).toBe(false);
  });

  it('rechaza HTML, URLs o teléfonos en la nota', () => {
    const html = crearReporteSchema.safeParse({
      categoria: 'via_bloqueada',
      lat: -5.1945,
      lon: -80.6328,
      nota: '<script>alert(1)</script>',
    });
    expect(html.success).toBe(false);

    const url = crearReporteSchema.safeParse({
      categoria: 'via_bloqueada',
      lat: -5.1945,
      lon: -80.6328,
      nota: 'Ver en https://evil.com',
    });
    expect(url.success).toBe(false);

    const fono = crearReporteSchema.safeParse({
      categoria: 'via_bloqueada',
      lat: -5.1945,
      lon: -80.6328,
      nota: 'Llamar al 987654321',
    });
    expect(fono.success).toBe(false);
  });
});
