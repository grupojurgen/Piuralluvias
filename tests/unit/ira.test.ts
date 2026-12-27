import { describe, expect, it } from 'vitest';
import { calcularIRA } from '../../shared/reglas/ira.ts';

describe('calcularIRA — 7 casos exactos de SPEC.md §2.3', () => {
  it('Caso 1: Seco → IRA 0 (Bajo)', () => {
    const r = calcularIRA({
      intensidad_mmh: 0,
      a1_mm: 0,
      a6_mm: 0,
      a24_mm: 0,
      a72_mm: 0,
      sare_estado: 'por_verificar',
    });
    expect(r.ira).toBe(0);
    expect(r.nivel).toBe('bajo');
    expect(r.icono).toBe('✓');
  });

  it('Caso 2: Llovizna → IRA 6 (Bajo)', () => {
    const r = calcularIRA({
      intensidad_mmh: 1,
      a1_mm: 1,
      a6_mm: 1,
      a24_mm: 1,
      a72_mm: 1,
      sare_estado: 'por_verificar',
    });
    expect(r.ira).toBe(6);
    expect(r.nivel).toBe('bajo');
  });

  it('Caso 3: Lluvia moderada → IRA 26 (Moderado)', () => {
    const r = calcularIRA({
      intensidad_mmh: 4,
      a1_mm: 4,
      a6_mm: 4,
      a24_mm: 4,
      a72_mm: 4,
      sare_estado: 'por_verificar',
    });
    expect(r.ira).toBe(26);
    expect(r.nivel).toBe('moderado');
    expect(r.icono).toBe('!');
  });

  it('Caso 4: 8 mm en 1 h sin SARE → IRA 59 (Alto)', () => {
    const r = calcularIRA({
      intensidad_mmh: 8,
      a1_mm: 8,
      a6_mm: 8,
      a24_mm: 8,
      a72_mm: 8,
      sare_estado: 'sin_sare_verificado',
    });
    expect(r.ira).toBe(59);
    expect(r.nivel).toBe('alto');
    expect(r.icono).toBe('▲');
  });

  it('Caso 5: 8 mm en 1 h con SARE operativo (A1 >= 5, Fd=1.00) → IRA 52 (Alto)', () => {
    const r = calcularIRA({
      intensidad_mmh: 8,
      a1_mm: 8,
      a6_mm: 8,
      a24_mm: 8,
      a72_mm: 8,
      sare_estado: 'operativo_verificado',
    });
    expect(r.ira).toBe(52);
    expect(r.nivel).toBe('alto');
  });

  it('Caso 6: Extrema → IRA 100 (Crítico)', () => {
    const r = calcularIRA({
      intensidad_mmh: 30,
      a1_mm: 40,
      a6_mm: 60,
      a24_mm: 65,
      a72_mm: 65,
      sare_estado: 'operativo_verificado',
    });
    expect(r.ira).toBe(100);
    expect(r.nivel).toBe('critico');
    expect(r.icono).toBe('■');
  });

  it('Caso 7: Seco tras diluvio (A24=45 → piso 50) → IRA 50 (Alto)', () => {
    const r = calcularIRA({
      intensidad_mmh: 0,
      a1_mm: 0,
      a6_mm: 0,
      a24_mm: 45,
      a72_mm: 60,
      sare_estado: 'por_verificar',
    });
    expect(r.ira).toBe(50);
    expect(r.nivel).toBe('alto');
  });

  it('Dato faltante (null) o caducado (>60 min) devuelve sin_datos, nunca 0', () => {
    const rNull = calcularIRA({
      intensidad_mmh: null,
      a1_mm: 0,
      a6_mm: 0,
      a24_mm: 0,
      a72_mm: 0,
      sare_estado: 'por_verificar',
    });
    expect(rNull.ira).toBeNull();
    expect(rNull.nivel).toBe('sin_datos');
    expect(rNull.icono).toBe('?');

    const rStale = calcularIRA({
      intensidad_mmh: 0,
      a1_mm: 0,
      a6_mm: 0,
      a24_mm: 0,
      a72_mm: 0,
      sare_estado: 'por_verificar',
      datos_caducados: true,
    });
    expect(rStale.ira).toBeNull();
    expect(rStale.nivel).toBe('sin_datos');
  });
});
