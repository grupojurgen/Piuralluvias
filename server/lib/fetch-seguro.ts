import { HOSTS_PERMITIDOS_SERVIDOR } from '../../shared/constantes.js';

const MAX_RESPUESTA_BYTES = 2 * 1024 * 1024; // 2 MB según SPEC §4.5
const TIMEOUT_DEFECTO_MS = 8000;

export interface OpcionesFetchSeguro {
  timeoutMs?: number;
  maxBytes?: number;
  supabaseHostPermitido?: string | null;
}

export class ErrorFetchSeguro extends Error {
  readonly codigo: string;
  readonly status?: number;

  constructor(codigo: string, mensaje: string, status?: number) {
    super(mensaje);
    this.name = 'ErrorFetchSeguro';
    this.codigo = codigo;
    this.status = status;
  }
}

function esHostPrivadoOLocal(host: string): boolean {
  const limpio = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    limpio === 'localhost' ||
    limpio.endsWith('.localhost') ||
    limpio.endsWith('.local') ||
    limpio.endsWith('.internal')
  ) {
    return true;
  }

  // Bloquear literales IPv6 (ningún proveedor permitido usa IP literal)
  if (limpio.includes(':')) {
    return true;
  }

  // Bloquear cualquier literal IPv4 (127.0.0.1, 169.254.169.254, 10.x, 192.168.x, etc.)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(limpio) || /^\d+$/.test(limpio)) {
    return true;
  }

  return false;
}

export function validarUrlPermitida(urlTexto: string, supabaseHostPermitido?: string | null): URL {
  let url: URL;
  try {
    url = new URL(urlTexto);
  } catch {
    throw new ErrorFetchSeguro('URL_INVALIDA', 'URL saliente inválida.');
  }

  if (url.protocol !== 'https:') {
    throw new ErrorFetchSeguro('PROTOCOLO_NO_PERMITIDO', 'Solo se permite HTTPS en peticiones salientes.');
  }

  if (url.username || url.password) {
    throw new ErrorFetchSeguro('CREDENCIALES_EN_URL', 'No se permiten credenciales incrustadas en la URL.');
  }

  const host = url.hostname.toLowerCase();
  if (esHostPrivadoOLocal(host)) {
    throw new ErrorFetchSeguro(
      'HOST_PRIVADO_BLOQUEADO',
      `Host local o IP literal bloqueada por política anti-SSRF: ${host}`
    );
  }

  const esHostBasePermitido = (HOSTS_PERMITIDOS_SERVIDOR as readonly string[]).includes(host);
  const supaLimpio = supabaseHostPermitido?.trim().toLowerCase() ?? '';
  const esHostSupabase =
    supaLimpio.length > 0 &&
    !esHostPrivadoOLocal(supaLimpio) &&
    supaLimpio.endsWith('.supabase.co') &&
    host === supaLimpio;

  if (!esHostBasePermitido && !esHostSupabase) {
    throw new ErrorFetchSeguro(
      'HOST_NO_PERMITIDO',
      `Host bloqueado por política anti-SSRF: ${host}`
    );
  }

  return url;
}

export async function fetchSeguro(
  urlTexto: string,
  init: RequestInit = {},
  opciones: OpcionesFetchSeguro = {}
): Promise<{ status: number; headers: Headers; bytes: Uint8Array }> {
  const url = validarUrlPermitida(urlTexto, opciones.supabaseHostPermitido);
  const timeoutMs = opciones.timeoutMs ?? TIMEOUT_DEFECTO_MS;
  const maxBytes = opciones.maxBytes ?? MAX_RESPUESTA_BYTES;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url.toString(), {
      ...init,
      redirect: 'manual',
      signal: controller.signal,
    });

    // Rechazar redirecciones explícitamente (anti-SSRF)
    if (res.status >= 300 && res.status < 400) {
      throw new ErrorFetchSeguro(
        'REDIRECCION_BLOQUEADA',
        `Redirección bloqueada (${res.status}) por política anti-SSRF.`,
        res.status
      );
    }

    const contentLength = res.headers.get('content-length');
    if (contentLength && Number(contentLength) > maxBytes) {
      throw new ErrorFetchSeguro(
        'RESPUESTA_EXCEDE_LIMITE',
        'La respuesta externa excede el límite de 2 MB.',
        res.status
      );
    }

    const reader = res.body?.getReader();
    if (!reader) {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > maxBytes) {
        throw new ErrorFetchSeguro('RESPUESTA_EXCEDE_LIMITE', 'Respuesta externa > 2 MB.', res.status);
      }
      return { status: res.status, headers: res.headers, bytes: buf };
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new ErrorFetchSeguro(
            'RESPUESTA_EXCEDE_LIMITE',
            'La respuesta externa excedió el límite de 2 MB durante la lectura.',
            res.status
          );
        }
        chunks.push(value);
      }
    }

    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.byteLength;
    }

    return { status: res.status, headers: res.headers, bytes };
  } catch (err) {
    if (err instanceof ErrorFetchSeguro) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ErrorFetchSeguro('TIMEOUT', `Tiempo de espera agotado (${timeoutMs} ms).`);
    }
    throw new ErrorFetchSeguro('RED_ERROR', 'No se pudo completar la consulta externa.');
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSeguroConReintentos(
  urlTexto: string,
  init: RequestInit = {},
  opciones: OpcionesFetchSeguro & { esperasMs?: number[] } = {}
): Promise<{ status: number; headers: Headers; bytes: Uint8Array }> {
  const esperas = opciones.esperasMs ?? [2000, 4000, 8000];
  let ultimoError: unknown;

  for (let intento = 0; intento <= esperas.length; intento++) {
    try {
      const res = await fetchSeguro(urlTexto, init, opciones);
      // Respetar 429 inmediatamente sin martillar al proveedor (SPEC §1.5)
      if (res.status === 429) {
        throw new ErrorFetchSeguro('RATE_LIMIT_EXTERNO', 'El proveedor externo respondió 429.', 429);
      }
      if (res.status >= 500 && intento < esperas.length) {
        await new Promise((r) => setTimeout(r, esperas[intento]));
        continue;
      }
      return res;
    } catch (err) {
      ultimoError = err;
      if (err instanceof ErrorFetchSeguro && (err.status === 429 || err.codigo === 'HOST_NO_PERMITIDO')) {
        throw err;
      }
      if (intento < esperas.length) {
        await new Promise((r) => setTimeout(r, esperas[intento]));
      }
    }
  }

  throw ultimoError instanceof Error
    ? ultimoError
    : new ErrorFetchSeguro('FALLO_REINTENTOS', 'Fallo tras reintentos.');
}

export function decodificarJson<T>(bytes: Uint8Array): T {
  const texto = new TextDecoder('utf-8').decode(bytes);
  return JSON.parse(texto) as T;
}
