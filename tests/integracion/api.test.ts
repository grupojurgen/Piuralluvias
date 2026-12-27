import { describe, expect, it } from 'vitest';
import type { ServerEnv } from '../../server/env.ts';
import { manejarPeticionApi } from '../../server/index.ts';
import { validarUrlPermitida } from '../../server/lib/fetch-seguro.ts';
import { KvMemoria } from '../../server/lib/kv.ts';
import { ipDesdeCloudflare, ipDesdeVercel } from '../../server/lib/origen.ts';
import { construirSnapshotPayload } from '../../server/rutas/snapshot.ts';

function crearEnvDesarrollo(overrides: Partial<ServerEnv> = {}): ServerEnv {
  return {
    METEO_KV: new KvMemoria(),
    APP_ENV: 'development',
    APP_ORIGIN: 'http://localhost:4173',
    FEATURE_REPORTES: 'true',
    FEATURE_NOTA: 'false',
    ...overrides,
  };
}

describe('Seguridad API, Fail-Closed y SSRF (SPEC §4.5)', () => {
  it('bloquea SSRF hacia hosts no permitidos, IPs privadas/literales, HTTP plano o metadatos cloud', () => {
    expect(() => validarUrlPermitida('http://api.open-meteo.com/v1/forecast')).toThrow();
    expect(() => validarUrlPermitida('https://169.254.169.254/latest/meta-data/')).toThrow();
    expect(() => validarUrlPermitida('https://127.0.0.1/admin', '127.0.0.1')).toThrow();
    expect(() => validarUrlPermitida('https://[::1]/admin', '[::1]')).toThrow();
    expect(() => validarUrlPermitida('https://localhost/api', 'localhost')).toThrow();
    expect(() => validarUrlPermitida('https://evil.example.com/data', 'evil.example.com')).toThrow();
    expect(() => validarUrlPermitida('https://user:pass@api.open-meteo.com/')).toThrow();
    expect(() => validarUrlPermitida('https://api.open-meteo.com/v1/forecast')).not.toThrow();
    expect(() =>
      validarUrlPermitida('https://abcxyz.supabase.co/rest/v1/reportes_ciudadanos', 'abcxyz.supabase.co')
    ).not.toThrow();
  });

  it('ignora cabeceras falsificadas X-Forwarded-For / CF-Connecting-IP en adaptador Vercel', () => {
    const reqFalsificada = new Request('https://piura.vercel.app/api/reportes', {
      method: 'POST',
      headers: {
        'cf-connecting-ip': '1.2.3.4',
        'x-forwarded-for': '5.6.7.8',
        'x-real-ip': '198.51.100.44',
      },
    });
    expect(ipDesdeVercel(reqFalsificada)).toBe('198.51.100.44');
    expect(ipDesdeCloudflare(reqFalsificada)).toBe('1.2.3.4');
  });

  it('FALLA CERRADO en producción si faltan credenciales de Supabase/Turnstile/IP_HASH_SECRET', async () => {
    const envProdSinSecretos: ServerEnv = {
      METEO_KV: new KvMemoria(),
      APP_ENV: 'production',
      APP_ORIGIN: 'https://piura.vercel.app',
      FEATURE_REPORTES: 'true',
    };

    const getRes = await manejarPeticionApi(
      new Request('https://piura.vercel.app/api/reportes'),
      envProdSinSecretos,
      '198.51.100.10'
    );
    expect(getRes?.status).toBe(200);
    const getBody = (await getRes?.json()) as {
      reportes_habilitados: boolean;
      modo: string;
    };
    expect(getBody.reportes_habilitados).toBe(false);
    expect(getBody.modo).toBe('no_configurado');

    const postRes = await manejarPeticionApi(
      new Request('https://piura.vercel.app/api/reportes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://piura.vercel.app',
        },
        body: JSON.stringify({ categoria: 'calle_anegada', lat: -5.194, lon: -80.633 }),
      }),
      envProdSinSecretos,
      '198.51.100.10'
    );
    expect(postRes?.status).toBe(503);
  });

  it('rechaza POST sin Origin válido (403), payload > 2KB (413), campos extra (400) y fuera de rango (400)', async () => {
    const env = crearEnvDesarrollo();

    const sinOrigin = await manejarPeticionApi(
      new Request('http://localhost:4173/api/reportes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoria: 'calle_anegada', lat: -5.19, lon: -80.63 }),
      }),
      env,
      '127.0.0.1'
    );
    expect(sinOrigin?.status).toBe(403);

    const gigante = await manejarPeticionApi(
      new Request('http://localhost:4173/api/reportes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({
          categoria: 'calle_anegada',
          lat: -5.19,
          lon: -80.63,
          relleno: 'A'.repeat(3000),
        }),
      }),
      env,
      '127.0.0.1'
    );
    expect(gigante?.status).toBe(413);

    const campoExtra = await manejarPeticionApi(
      new Request('http://localhost:4173/api/reportes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({
          categoria: 'calle_anegada',
          lat: -5.19,
          lon: -80.63,
          confirmaciones: 99,
        }),
      }),
      env,
      '127.0.0.1'
    );
    expect(campoExtra?.status).toBe(400);

    const fueraDeRango = await manejarPeticionApi(
      new Request('http://localhost:4173/api/reportes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({
          categoria: 'calle_anegada',
          lat: -12.04,
          lon: -77.04,
        }),
      }),
      env,
      '127.0.0.1'
    );
    expect(fueraDeRango?.status).toBe(400);
  });

  it('aplica cuota de 3 reportes/10 min (4.º → 429), tope por celda, impide autoconfirmación y deduplica confirmaciones', async () => {
    const env = crearEnvDesarrollo({ IP_HASH_SECRET: 'secreto-de-prueba-32-caracteres-minimo' });
    const ipAutor = '203.0.113.10';
    const ipVecino = '203.0.113.20';

    const crear = (ip: string) =>
      manejarPeticionApi(
        new Request('http://localhost:4173/api/reportes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://localhost:4173',
          },
          body: JSON.stringify({
            categoria: 'calle_anegada',
            lat: -5.18928,
            lon: -80.64578,
          }),
        }),
        env,
        ip
      );

    const r1 = await crear(ipAutor);
    const r2 = await crear(ipAutor);
    const r3 = await crear(ipAutor);
    const r4 = await crear(ipAutor);

    expect(r1?.status).toBe(201);
    expect(r2?.status).toBe(201);
    expect(r3?.status).toBe(201);
    expect(r4?.status).toBe(429);
    expect(r4?.headers.get('Retry-After')).toBe('600');

    const body1 = (await r1?.json()) as { id: string; cuenca_id: string | null };
    expect(body1.cuenca_id).toBe('CC01');

    // Tope por celda (~110 m): tras 6 reportes en la misma esquina desde distintas IPs, el 7.º se frena con 429
    expect((await crear('203.0.113.31'))?.status).toBe(201);
    expect((await crear('203.0.113.32'))?.status).toBe(201);
    expect((await crear('203.0.113.33'))?.status).toBe(201);
    expect((await crear('203.0.113.34'))?.status).toBe(429);

    // Autoconfirmación rechazada
    const autoConf = await manejarPeticionApi(
      new Request(`http://localhost:4173/api/reportes/${body1.id}/confirmar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({}),
      }),
      env,
      ipAutor
    );
    expect(autoConf?.status).toBe(409);

    // Confirmación de vecino suma 1 y segunda del mismo vecino no suma
    const conf1 = await manejarPeticionApi(
      new Request(`http://localhost:4173/api/reportes/${body1.id}/confirmar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({}),
      }),
      env,
      ipVecino
    );
    expect(conf1?.status).toBe(200);
    expect(((await conf1?.json()) as { confirmaciones: number }).confirmaciones).toBe(1);

    const conf2 = await manejarPeticionApi(
      new Request(`http://localhost:4173/api/reportes/${body1.id}/confirmar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({}),
      }),
      env,
      ipVecino
    );
    expect(conf2?.status).toBe(200);
    expect(((await conf2?.json()) as { confirmaciones: number }).confirmaciones).toBe(1);
  });

  it('Turnstile configurado rechaza solicitudes sin token (403) y FEATURE_REPORTES=false devuelve 503', async () => {
    const envTurnstile = crearEnvDesarrollo({ TURNSTILE_SECRET_KEY: 'secret-activo' });
    const sinToken = await manejarPeticionApi(
      new Request('http://localhost:4173/api/reportes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({ categoria: 'lluvia_fuerte', lat: -5.19, lon: -80.63 }),
      }),
      envTurnstile,
      '127.0.0.1'
    );
    expect(sinToken?.status).toBe(403);

    const envApagado = crearEnvDesarrollo({ FEATURE_REPORTES: 'false' });
    const apagado = await manejarPeticionApi(
      new Request('http://localhost:4173/api/reportes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:4173',
        },
        body: JSON.stringify({ categoria: 'lluvia_fuerte', lat: -5.19, lon: -80.63 }),
      }),
      envApagado,
      '127.0.0.1'
    );
    expect(apagado?.status).toBe(503);
  });

  it('Snapshot cambia a ANTIGUO (>20 min) y SIN_DATOS (>60 min) con IRA null, nunca 0', () => {
    const t0 = Date.parse('2026-12-27T00:00:00.000Z');
    const principal = {
      hora_dato_utc: new Date(t0).toISOString(),
      hora_consulta_utc: new Date(t0).toISOString(),
      puntos_principales: [
        {
          id: 'piura_centro',
          nombre: 'Piura Centro',
          lat: -5.1945,
          lon: -80.6328,
          comparte_celda_con: [],
          metricas: {
            intensidad_mmh: 0,
            a1_mm: 0,
            a6_mm: 0,
            a24_mm: 0,
            a72_mm: 0,
            weather_code: 0,
            viento_10m_kmh: 10,
            viento_10m_dir: 180,
            rafagas_10m_kmh: 15,
            viento_700hpa_kmh: 12,
            viento_700hpa_dir: 90,
            celda_lat: -5.17,
            celda_lon: -80.64,
            intervalo_seg: 900,
            primera_hora_pronostico_min: null,
            pronostico_horario: [],
          },
        },
      ],
    };

    const a25Min = construirSnapshotPayload(principal, null, t0 + 25 * 60 * 1000);
    expect(a25Min.contrato.estado).toBe('ANTIGUO');
    expect(a25Min.contrato.valor?.resumen_piura.peor_ira).toBe(0);

    const a65Min = construirSnapshotPayload(principal, null, t0 + 65 * 60 * 1000);
    expect(a65Min.contrato.estado).toBe('SIN_DATOS');
    expect(a65Min.contrato.valor?.resumen_piura.peor_ira).toBeNull();
    expect(a65Min.contrato.valor?.resumen_piura.peor_nivel).toBe('sin_datos');
  });
});
