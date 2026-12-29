import {
  CENTRO_PIURA,
  HOSTS_RAINVIEWER_PERMITIDOS,
} from '../../shared/constantes.js';
import { rainViewerRespuestaSchema } from '../../shared/esquemas.js';
import { latLonATesela } from '../../shared/geo.js';
import type { EstadoCoberturaRadar, RadarPayload } from '../../shared/tipos.js';
import { PUNTOS_GRILLA } from '../datos-estaticos.js';
import { puedeIntentarRefresco } from '../lib/acelerador.js';
import { decodificarJson, fetchSeguroConReintentos } from '../lib/fetch-seguro.js';
import type { KvStore } from '../lib/kv.js';
import { registrarEvento } from '../lib/log.js';

const KV_KEY_RADAR = 'radar_rainviewer_v1';
const INTERVALO_REFRESCO_MS = 5 * 60 * 1000;
const MAX_EDAD_FALLBACK_MS = 30 * 60 * 1000;

interface RadarCacheado {
  hora_consulta_utc: string;
  host: string;
  generated: number;
  cuadros_pasados: Array<{ time: number; hora_generacion_utc: string; path: string }>;
  cobertura: EstadoCoberturaRadar;
  cobertura_detalle: string;
}

/**
 * Decodifica una tesela PNG 256x256 de máscara de cobertura de RainViewer usando
 * Web DecompressionStream('deflate') (disponible en Node 20+ y Cloudflare Workers).
 * Devuelve el valor alfa (0..255) del píxel (px, py), donde 0 = transparente (cubierto)
 * y > 0 = oscuro/opaco (sin cobertura de radar).
 */
async function decodificarAlfaPngEnPuntos(
  pngBytes: Uint8Array,
  puntosPx: Array<{ x: number; y: number }>
): Promise<number[] | null> {
  // Verificar firma PNG
  if (
    pngBytes.byteLength < 33 ||
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return null;
  }

  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Uint8Array[] = [];
  let trnsChunk: Uint8Array | null = null;

  let offset = 8;
  while (offset + 8 <= pngBytes.byteLength) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(
      pngBytes[offset + 4]!,
      pngBytes[offset + 5]!,
      pngBytes[offset + 6]!,
      pngBytes[offset + 7]!
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > pngBytes.byteLength) break;

    if (type === 'IHDR' && length >= 13) {
      width = view.getUint32(dataStart);
      height = view.getUint32(dataStart + 4);
      bitDepth = pngBytes[dataStart + 8]!;
      colorType = pngBytes[dataStart + 9]!;
    } else if (type === 'IDAT') {
      idatChunks.push(pngBytes.subarray(dataStart, dataEnd));
    } else if (type === 'tRNS') {
      trnsChunk = pngBytes.subarray(dataStart, dataEnd);
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4; // +4 CRC
  }

  if (width === 0 || height === 0 || bitDepth !== 8 || idatChunks.length === 0) {
    return null;
  }

  // Concatenar IDAT
  const totalLen = idatChunks.reduce((acc, c) => acc + c.byteLength, 0);
  const compressed = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of idatChunks) {
    compressed.set(c, pos);
    pos += c.byteLength;
  }

  // Descomprimir zlib con DecompressionStream('deflate')
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  void writer.write(compressed);
  void writer.close();

  const rawBuf = new Uint8Array(await new Response(ds.readable).arrayBuffer());

  // Bytes por píxel según colorType PNG
  const bpp =
    colorType === 6 ? 4 : colorType === 4 ? 2 : colorType === 3 ? 1 : colorType === 2 ? 3 : 1;
  const stride = width * bpp;
  const pixels = new Uint8Array(height * stride);

  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };

  for (let y = 0; y < height; y++) {
    const rowStartRaw = y * (stride + 1);
    const filter = rawBuf[rowStartRaw] ?? 0;
    const rowStartOut = y * stride;

    for (let i = 0; i < stride; i++) {
      const xVal = rawBuf[rowStartRaw + 1 + i] ?? 0;
      const a = i >= bpp ? (pixels[rowStartOut + i - bpp] ?? 0) : 0;
      const b = y > 0 ? (pixels[rowStartOut - stride + i] ?? 0) : 0;
      const c = y > 0 && i >= bpp ? (pixels[rowStartOut - stride + i - bpp] ?? 0) : 0;

      let recon = xVal;
      if (filter === 1) recon = (xVal + a) & 0xff;
      else if (filter === 2) recon = (xVal + b) & 0xff;
      else if (filter === 3) recon = (xVal + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (xVal + paeth(a, b, c)) & 0xff;
      pixels[rowStartOut + i] = recon;
    }
  }

  return puntosPx.map(({ x, y }) => {
    const cx = Math.min(Math.max(Math.floor(x), 0), width - 1);
    const cy = Math.min(Math.max(Math.floor(y), 0), height - 1);
    const idx = cy * stride + cx * bpp;

    if (colorType === 6) {
      return pixels[idx + 3] ?? 255; // RGBA alpha
    }
    if (colorType === 4) {
      return pixels[idx + 1] ?? 255; // Gray+Alpha
    }
    if (colorType === 3) {
      const palIdx = pixels[idx] ?? 0;
      if (trnsChunk && palIdx < trnsChunk.byteLength) {
        return trnsChunk[palIdx] ?? 255;
      }
      return 255;
    }
    return 255;
  });
}

function latLonAPixelEnTesela(
  lat: number,
  lon: number,
  zoom: number
): { tx: number; ty: number; px: number; py: number } {
  const n = 2 ** zoom;
  const xFloat = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tx = Math.floor(xFloat);
  const ty = Math.floor(yFloat);
  return {
    tx,
    ty,
    px: Math.floor((xFloat - tx) * 256),
    py: Math.floor((yFloat - ty) * 256),
  };
}

/**
 * Muestrea la máscara real de cobertura de RainViewer en Piura centro y los 9 puntos
 * de grilla según SPEC §1.3 Regla 1.
 */
async function verificarCoberturaRainViewer(
  host: string
): Promise<{ estado: EstadoCoberturaRadar; detalle: string }> {
  const zoom = 7;
  const muestras = [
    { nombre: 'Centro', lat: CENTRO_PIURA.lat, lon: CENTRO_PIURA.lon },
    ...PUNTOS_GRILLA.map((p) => ({ nombre: p.nombre, lat: p.lat, lon: p.lon })),
  ];

  // Agrupar puntos por tesela para minimizar peticiones
  const porTesela = new Map<string, Array<{ px: number; py: number }>>();
  for (const m of muestras) {
    const info = latLonAPixelEnTesela(m.lat, m.lon, zoom);
    const key = `${info.tx}/${info.ty}`;
    const arr = porTesela.get(key) ?? [];
    arr.push({ px: info.px, py: info.py });
    porTesela.set(key, arr);
  }

  let cubiertos = 0;
  let totalEvaluados = 0;

  for (const [key, pts] of porTesela.entries()) {
    const [tx, ty] = key.split('/');
    const url = `${host}/v2/coverage/0/256/${zoom}/${tx}/${ty}/0/0_0.png`;
    try {
      const res = await fetchSeguroConReintentos(url, {}, { timeoutMs: 5000, esperasMs: [1000] });
      if (res.status !== 200) continue;
      const alfas = await decodificarAlfaPngEnPuntos(
        res.bytes,
        pts.map((p) => ({ x: p.px, y: p.py }))
      );
      if (!alfas) continue;
      for (const a of alfas) {
        totalEvaluados++;
        // En la máscara de RainViewer: transparente (alfa < 128) = cubierto, oscuro opaco = sin cobertura
        if (a < 128) {
          cubiertos++;
        }
      }
    } catch {
      // Si falla una tesela, seguimos con las demás
    }
  }

  if (totalEvaluados === 0) {
    return {
      estado: 'SIN_COBERTURA',
      detalle: 'No se pudo confirmar cobertura de radar RainViewer sobre Piura.',
    };
  }

  if (cubiertos === 0) {
    return {
      estado: 'SIN_COBERTURA',
      detalle: `Máscara de cobertura RainViewer (z=7): 0/${totalEvaluados} puntos cubiertos en Piura.`,
    };
  }
  if (cubiertos === totalEvaluados) {
    return {
      estado: 'CUBIERTO',
      detalle: `Máscara de cobertura RainViewer (z=7): ${cubiertos}/${totalEvaluados} puntos cubiertos.`,
    };
  }
  return {
    estado: 'PARCIAL',
    detalle: `Cobertura parcial RainViewer (z=7): ${cubiertos}/${totalEvaluados} puntos cubiertos.`,
  };
}

export async function refrescarRainViewer(kv: KvStore): Promise<RadarCacheado> {
  const res = await fetchSeguroConReintentos(
    'https://api.rainviewer.com/public/weather-maps.json',
    {},
    { timeoutMs: 6000, esperasMs: [2000, 4000] }
  );

  if (res.status !== 200) {
    throw new Error(`RainViewer HTTP ${res.status}`);
  }

  const parsed = rainViewerRespuestaSchema.parse(decodificarJson(res.bytes));
  const hostUrl = new URL(parsed.host);
  const hostNormalizado = hostUrl.hostname.toLowerCase();

  // SPEC §1.3 Regla 5: validar que host pertenezca a la lista permitida antes de usarlo
  if (!(HOSTS_RAINVIEWER_PERMITIDOS as readonly string[]).includes(hostNormalizado)) {
    throw new Error(`Host RainViewer no permitido: ${hostNormalizado}`);
  }

  const hostSeguro = `https://${hostNormalizado}`;
  const cobertura = await verificarCoberturaRainViewer(hostSeguro);

  const cuadrosPasados = parsed.radar.past.slice(-13).map((c) => ({
    time: c.time,
    hora_generacion_utc: new Date(c.time * 1000).toISOString(),
    path: c.path,
  }));

  const cacheado: RadarCacheado = {
    hora_consulta_utc: new Date().toISOString(),
    host: hostSeguro,
    generated: parsed.generated,
    cuadros_pasados: cuadrosPasados,
    cobertura: cobertura.estado,
    cobertura_detalle: cobertura.detalle,
  };

  await kv.put(KV_KEY_RADAR, JSON.stringify(cacheado));
  registrarEvento('info', 'rainviewer_actualizado', {
    cuadros: cuadrosPasados.length,
    cobertura: cobertura.estado,
  });
  return cacheado;
}

let enVueloRadar: Promise<RadarCacheado> | null = null;

export async function obtenerRadar(kv: KvStore, forzar = false): Promise<RadarPayload> {
  const raw = await kv.get(KV_KEY_RADAR);
  let cacheado: RadarCacheado | null = raw ? (JSON.parse(raw) as RadarCacheado) : null;

  const ahoraMs = Date.now();
  const necesitaRefresco =
    forzar ||
    !cacheado ||
    ahoraMs - Date.parse(cacheado.hora_consulta_utc) >= INTERVALO_REFRESCO_MS;

  let errorUpstream: string | undefined;

  if (necesitaRefresco && puedeIntentarRefresco('rainviewer-radar', 60_000, ahoraMs)) {
    try {
      if (!enVueloRadar) {
        enVueloRadar = refrescarRainViewer(kv).finally(() => {
          enVueloRadar = null;
        });
      }
      cacheado = await enVueloRadar;
    } catch {
      errorUpstream = 'No se pudo consultar el servicio de radar.';
      registrarEvento('warn', 'rainviewer_error', {});
    }
  }

  if (!cacheado) {
    return {
      contrato: {
        fuente: 'rainviewer',
        tipo: 'observacion_radar',
        hora_dato_utc: null,
        hora_consulta_utc: new Date(ahoraMs).toISOString(),
        estado: 'ERROR',
        valor: null,
        mensaje: errorUpstream ?? 'No se pudo obtener metadatos de RainViewer.',
      },
    };
  }

  const edadMs = ahoraMs - Date.parse(cacheado.hora_consulta_utc);
  const excedeFallback = edadMs > MAX_EDAD_FALLBACK_MS;
  const ultimoCuadro = cacheado.cuadros_pasados[cacheado.cuadros_pasados.length - 1];
  const horaDatoUtc = ultimoCuadro?.hora_generacion_utc ?? new Date(cacheado.generated * 1000).toISOString();

  const estado =
    errorUpstream || excedeFallback
      ? 'ERROR'
      : cacheado.cobertura === 'SIN_COBERTURA'
        ? 'SIN_COBERTURA'
        : 'OK';

  // Confirmar también tesela centro para debug transparente
  const tCentro = latLonATesela(CENTRO_PIURA.lat, CENTRO_PIURA.lon, 7);

  return {
    contrato: {
      fuente: 'rainviewer',
      tipo: 'observacion_radar',
      hora_dato_utc: horaDatoUtc,
      hora_consulta_utc: cacheado.hora_consulta_utc,
      estado,
      mensaje:
        errorUpstream
          ? `Error consultando RainViewer. Último cuadro disponible (${horaDatoUtc}).`
          : cacheado.cobertura === 'SIN_COBERTURA'
            ? cacheado.cobertura_detalle
            : undefined,
      valor: excedeFallback
        ? null
        : {
            host: cacheado.host,
            generated: cacheado.generated,
            cuadros_pasados: cacheado.cuadros_pasados,
            cobertura: cacheado.cobertura,
            cobertura_detalle: `${cacheado.cobertura_detalle} [z7:${tCentro.x}/${tCentro.y}]`,
            url_plantilla_tesela: `${cacheado.host}{path}/256/{z}/{x}/{y}/2/1_1.png`,
            url_cobertura_tesela: `${cacheado.host}/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png`,
            maxzoom: 7,
          },
    },
  };
}
