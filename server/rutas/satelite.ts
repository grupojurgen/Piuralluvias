import type { CapaSateliteInfo, SatelitePayload } from '../../shared/tipos.ts';
import { puedeIntentarRefresco } from '../lib/acelerador.ts';
import { fetchSeguroConReintentos } from '../lib/fetch-seguro.ts';
import type { KvStore } from '../lib/kv.ts';
import { registrarEvento } from '../lib/log.ts';

const KV_KEY_SATELITE = 'satelite_gibs_v1';
const INTERVALO_REFRESCO_MS = 10 * 60 * 1000;

const HOSTS_GIBS = [
  'https://gibs.earthdata.nasa.gov',
  'https://gibs-a.earthdata.nasa.gov',
  'https://gibs-b.earthdata.nasa.gov',
  'https://gibs-c.earthdata.nasa.gov',
] as const;

const CAPA_IR = 'GOES-East_ABI_Band13_Clean_Infrared';
const CAPA_IMERG = 'IMERG_Precipitation_Rate_30min';

interface SateliteCacheado {
  hora_consulta_utc: string;
  ir: CapaSateliteInfo;
  imerg: CapaSateliteInfo;
}

function parsearDuracionIsoMs(iso: string): number {
  const m = /^PT(\d+)([MH])$/.exec(iso.trim());
  if (!m) return 10 * 60 * 1000;
  const val = Number(m[1]);
  return m[2] === 'H' ? val * 3600 * 1000 : val * 60 * 1000;
}

/**
 * Extrae las últimas N marcas de tiempo válidas desde el XML de NASA GIBS DescribeDomains.
 * Nunca adivina marcas de tiempo (SPEC §1.4).
 */
export function extraerTiemposDeDescribeDomains(xml: string, maxCuadros: number): string[] {
  const match = /<Domain>([^<]+)<\/Domain>/.exec(xml);
  if (!match?.[1]) return [];

  const tokens = match[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const resultados: string[] = [];

  for (let i = tokens.length - 1; i >= 0 && resultados.length < maxCuadros; i--) {
    const token = tokens[i]!;
    const partes = token.split('/');
    if (partes.length === 1) {
      if (!Number.isNaN(Date.parse(partes[0]!))) {
        resultados.push(partes[0]!);
      }
      continue;
    }

    if (partes.length >= 2) {
      const inicioMs = Date.parse(partes[0]!);
      const finMs = Date.parse(partes[1]!);
      const pasoMs = partes[2] ? parsearDuracionIsoMs(partes[2]) : 10 * 60 * 1000;
      if (Number.isNaN(inicioMs) || Number.isNaN(finMs) || pasoMs <= 0) continue;

      for (let t = finMs; t >= inicioMs && resultados.length < maxCuadros; t -= pasoMs) {
        resultados.push(new Date(t).toISOString().replace('.000Z', 'Z'));
      }
    }
  }

  return resultados.reverse();
}

async function consultarDescribeDomainsGibs(
  capa: string,
  maxCuadros: number
): Promise<{ hostUsado: string; tiempos: string[] } | null> {
  for (const host of HOSTS_GIBS) {
    const url =
      `${host}/wmts/epsg3857/best/wmts.cgi` +
      `?SERVICE=WMTS&REQUEST=DescribeDomains&VERSION=1.0.0` +
      `&LAYER=${encodeURIComponent(capa)}` +
      `&TILEMATRIXSET=GoogleMapsCompatible_Level6`;

    try {
      const res = await fetchSeguroConReintentos(url, {}, { timeoutMs: 8000, esperasMs: [1000] });
      if (res.status !== 200) continue;
      const xml = new TextDecoder('utf-8').decode(res.bytes);
      const tiempos = extraerTiemposDeDescribeDomains(xml, maxCuadros);
      if (tiempos.length > 0) {
        return { hostUsado: host, tiempos };
      }
    } catch {
      // Probar siguiente espejo gibs-a/b/c (SPEC §1.4 Fallback)
    }
  }

  return null;
}

export async function refrescarSatelite(kv: KvStore): Promise<SateliteCacheado> {
  const [resIr, resImerg] = await Promise.all([
    consultarDescribeDomainsGibs(CAPA_IR, 12),
    consultarDescribeDomainsGibs(CAPA_IMERG, 6),
  ]);

  const ahoraMs = Date.now();
  const ahoraIso = new Date(ahoraMs).toISOString();

  let ir: CapaSateliteInfo;
  if (resIr) {
    const ultimo = resIr.tiempos[resIr.tiempos.length - 1] ?? null;
    const retrasoH =
      ultimo !== null ? Number(((ahoraMs - Date.parse(ultimo)) / 3600000).toFixed(1)) : null;

    ir = {
      id: CAPA_IR,
      nombre: 'GOES-East Infrarrojo (Banda 13)',
      descripcion: 'Temperatura del tope de nube (no mide lluvia directamente).',
      estado: 'OK',
      hora_dato_utc: ultimo,
      retraso_horas: retrasoH,
      tiempos_disponibles: resIr.tiempos,
      url_plantilla_wmts: `${resIr.hostUsado}/wmts/epsg3857/best/${CAPA_IR}/default/{time}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`,
      maxzoom: 6,
    };
  } else {
    // Fallback NOAA/NESDIS según SPEC §1.4
    ir = {
      id: 'ABI13_Last_24hr',
      nombre: 'NOAA/NESDIS ABI Banda 13 (Respaldo)',
      descripcion: 'Respaldo satelital infrarrojo ante indisponibilidad de NASA GIBS.',
      estado: 'ERROR',
      hora_dato_utc: null,
      retraso_horas: null,
      tiempos_disponibles: [],
      url_plantilla_wmts: null,
      maxzoom: 6,
      es_respaldo_noaa: true,
    };
  }

  let imerg: CapaSateliteInfo;
  if (resImerg) {
    const ultimo = resImerg.tiempos[resImerg.tiempos.length - 1] ?? null;
    const retrasoH =
      ultimo !== null ? Number(((ahoraMs - Date.parse(ultimo)) / 3600000).toFixed(1)) : null;

    imerg = {
      id: CAPA_IMERG,
      nombre: 'NASA GPM IMERG (30 min)',
      descripcion:
        retrasoH !== null
          ? `Estimación satelital de hace ~${retrasoH} h (no alimenta el IRA ni la ETA).`
          : 'Estimación satelital con retraso de 4–6 h (no alimenta el IRA ni la ETA).',
      estado: 'OK',
      hora_dato_utc: ultimo,
      retraso_horas: retrasoH,
      tiempos_disponibles: resImerg.tiempos,
      url_plantilla_wmts: `${resImerg.hostUsado}/wmts/epsg3857/best/${CAPA_IMERG}/default/{time}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`,
      maxzoom: 6,
    };
  } else {
    imerg = {
      id: CAPA_IMERG,
      nombre: 'NASA GPM IMERG (30 min)',
      descripcion: 'No disponible temporalmente desde NASA GIBS.',
      estado: 'ERROR',
      hora_dato_utc: null,
      retraso_horas: null,
      tiempos_disponibles: [],
      url_plantilla_wmts: null,
      maxzoom: 6,
    };
  }

  const cacheado: SateliteCacheado = {
    hora_consulta_utc: ahoraIso,
    ir,
    imerg,
  };

  await kv.put(KV_KEY_SATELITE, JSON.stringify(cacheado));
  registrarEvento('info', 'gibs_satelite_actualizado', {
    ir_estado: ir.estado,
    ir_cuadros: ir.tiempos_disponibles.length,
    imerg_estado: imerg.estado,
    imerg_cuadros: imerg.tiempos_disponibles.length,
  });

  return cacheado;
}

let enVueloSatelite: Promise<SateliteCacheado> | null = null;

export async function obtenerSatelite(kv: KvStore, forzar = false): Promise<SatelitePayload> {
  const raw = await kv.get(KV_KEY_SATELITE);
  let cacheado: SateliteCacheado | null = raw ? (JSON.parse(raw) as SateliteCacheado) : null;

  const ahoraMs = Date.now();
  const necesitaRefresco =
    forzar ||
    !cacheado ||
    ahoraMs - Date.parse(cacheado.hora_consulta_utc) >= INTERVALO_REFRESCO_MS;

  if (necesitaRefresco && puedeIntentarRefresco('gibs-satelite', 60_000, ahoraMs)) {
    try {
      if (!enVueloSatelite) {
        enVueloSatelite = refrescarSatelite(kv).finally(() => {
          enVueloSatelite = null;
        });
      }
      cacheado = await enVueloSatelite;
    } catch {
      registrarEvento('warn', 'gibs_satelite_error', {});
    }
  }

  if (!cacheado) {
    return {
      contrato: {
        fuente: 'gibs-ir',
        tipo: 'observacion_satelite',
        hora_dato_utc: null,
        hora_consulta_utc: new Date(ahoraMs).toISOString(),
        estado: 'ERROR',
        valor: null,
        mensaje: 'No se pudo consultar NASA GIBS.',
      },
    };
  }

  const estadoGeneral =
    cacheado.ir.estado === 'OK' || cacheado.imerg.estado === 'OK' ? 'OK' : 'ERROR';

  return {
    contrato: {
      fuente: 'gibs-ir',
      tipo: 'observacion_satelite',
      hora_dato_utc: cacheado.ir.hora_dato_utc ?? cacheado.imerg.hora_dato_utc,
      hora_consulta_utc: cacheado.hora_consulta_utc,
      estado: estadoGeneral,
      valor: {
        ir: cacheado.ir,
        imerg: cacheado.imerg,
      },
    },
  };
}
