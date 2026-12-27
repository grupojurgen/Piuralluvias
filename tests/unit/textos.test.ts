import { describe, expect, it } from 'vitest';
import { traducirEstado } from '../../shared/reglas/textos.ts';

const HORA = '14:30 UTC · 09:30 LT (UTC-5)';

describe('traducirEstado — reglas determinísticas sin falsas alarmas', () => {
  it('Regla 1: Sin datos', () => {
    expect(
      traducirEstado({ zona: 'El Chilcal', nivel: 'sin_datos', intensidad_mmh: null, eta: null, hora_texto: HORA })
    ).toContain('No hay datos recientes');
  });

  it('Regla 2: Crítico e I >= 7.5 (estimación prudente sin confirmación en suelo)', () => {
    expect(
      traducirEstado({ zona: 'El Chilcal', nivel: 'critico', intensidad_mmh: 8, eta: null, hora_texto: HORA })
    ).toContain('El modelo estima lluvia fuerte y riesgo crítico de aniego en El Chilcal');
  });

  it('Regla 3: Crítico o Alto, I < 0.5', () => {
    expect(
      traducirEstado({ zona: 'El Chilcal', nivel: 'alto', intensidad_mmh: 0, eta: null, hora_texto: HORA })
    ).toContain('Sin lluvia relevante según modelo ahora, pero acumuló mucha agua previa en El Chilcal');
  });

  it('Regla 4: Crítico (resto)', () => {
    expect(
      traducirEstado({ zona: 'El Chilcal', nivel: 'critico', intensidad_mmh: 3, eta: null, hora_texto: HORA })
    ).toContain('Riesgo crítico de aniego estimado en El Chilcal');
  });

  it('Regla 5: Alto (resto)', () => {
    expect(
      traducirEstado({ zona: 'Ignacio Merino', nivel: 'alto', intensidad_mmh: 4, eta: null, hora_texto: HORA })
    ).toContain('El modelo estima probable acumulación de agua en Ignacio Merino');
  });

  it('Regla 6: Moderado diferencia 0.5–2.5 mm/h vs > 2.5 mm/h sin afirmar "Está lloviendo"', () => {
    const ligera = traducirEstado({
      zona: 'Piura',
      nivel: 'moderado',
      intensidad_mmh: 1.5,
      eta: null,
      hora_texto: HORA,
    });
    expect(ligera).toContain('El modelo estima posible lluvia ligera en Piura (sin confirmación en suelo)');
    expect(ligera).not.toContain('Está lloviendo');

    const moderada = traducirEstado({
      zona: 'Piura',
      nivel: 'moderado',
      intensidad_mmh: 3.2,
      eta: null,
      hora_texto: HORA,
    });
    expect(moderada).toContain('El modelo estima lluvia moderada en Piura; atento a posibles charcos');
  });

  it('Regla 7: Moderado e I < 0.5', () => {
    expect(
      traducirEstado({ zona: 'Piura', nivel: 'moderado', intensidad_mmh: 0, eta: null, hora_texto: HORA })
    ).toContain('Sin lluvia relevante según modelo ahora');
  });

  it('Regla 8: ETA <= 60 min', () => {
    expect(
      traducirEstado({
        zona: 'Piura',
        nivel: 'bajo',
        intensidad_mmh: 0,
        eta: {
          estado: 'impacto_estimado',
          minutos_estimados: 40,
          rango_texto: '30–50 min',
          confianza: 'media',
          mensaje: '',
          celda_origen_id: 'AUX-01',
        },
        hora_texto: HORA,
      })
    ).toContain('posible llegada de lluvia a Piura en 30–50 min');
  });

  it('Regla 9: Nivel bajo diferencia 0.5–2.5 mm/h y > 2.5 mm/h exactamente según lo pedido', () => {
    expect(
      traducirEstado({ zona: 'Piura', nivel: 'bajo', intensidad_mmh: 0.8, eta: null, hora_texto: HORA })
    ).toContain('El modelo estima posible lluvia ligera en la zona (sin confirmación en suelo)');

    expect(
      traducirEstado({ zona: 'Piura', nivel: 'bajo', intensidad_mmh: 3.0, eta: null, hora_texto: HORA })
    ).toContain('El modelo estima lluvia moderada; atento a posibles charcos');
  });

  it('Regla 10: < 0.5 mm/h muestra "Sin lluvia relevante según modelo" e incluye hora', () => {
    const txt = traducirEstado({
      zona: 'Piura',
      nivel: 'bajo',
      intensidad_mmh: 0.2,
      eta: null,
      hora_texto: HORA,
    });
    expect(txt).toContain('Sin lluvia relevante según modelo en Piura');
    expect(txt).toContain(HORA);
  });
});
