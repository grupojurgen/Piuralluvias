import { MAX_CUERPO_BYTES } from '../../shared/constantes.js';

// Secreto fijo SOLO para desarrollo local. En producción evaluarConfigEscritura()
// impide llegar aquí sin un IP_HASH_SECRET real de al menos 32 caracteres.
const SECRETO_DESARROLLO = 'desarrollo-local-no-usar-en-produccion-0000';

const FORMATO_IP = /^[0-9a-fA-F:.]{2,45}$/;

function ipValida(valor: string | null): string | null {
  if (!valor) return null;
  const limpio = valor.trim();
  return FORMATO_IP.test(limpio) ? limpio : null;
}

/**
 * Cloudflare Workers: `cf-connecting-ip` lo escribe el borde de Cloudflare y el
 * cliente no puede falsificarlo. Ninguna otra cabecera es confiable aquí.
 */
export function ipDesdeCloudflare(request: Request): string | null {
  return ipValida(request.headers.get('cf-connecting-ip'));
}

/**
 * Vercel: `x-real-ip` lo escribe la plataforma. Se ignoran a propósito
 * `cf-connecting-ip` y `x-forwarded-for` enviados por el cliente, que en Vercel
 * llegan intactos y permitirían rotar la identidad para evadir las cuotas.
 */
export function ipDesdeVercel(request: Request): string | null {
  const real = ipValida(request.headers.get('x-real-ip'));
  if (real) return real;
  const vercel = request.headers.get('x-vercel-forwarded-for');
  return ipValida(vercel ? (vercel.split(',')[0] ?? null) : null);
}

/**
 * Calcula origen_hash = HMAC-SHA256(IP_HASH_SECRET, fecha_UTC || IP).
 * La IP en claro jamás se persiste ni se escribe en logs (SPEC §3.3).
 */
export async function calcularOrigenHash(
  ip: string,
  ipHashSecret: string | undefined,
  ahora = new Date()
): Promise<string> {
  const secreto = ipHashSecret && ipHashSecret.trim().length >= 32 ? ipHashSecret.trim() : SECRETO_DESARROLLO;
  const fechaUtc = ahora.toISOString().slice(0, 10);
  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secreto),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const firma = await crypto.subtle.sign('HMAC', key, encoder.encode(`${fechaUtc}|${ip}`));
  return Array.from(new Uint8Array(firma), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Anti-CSRF: exige cabecera Origin igual al propio origen o a APP_ORIGIN. */
export function validarOrigenPeticion(request: Request, appOrigin?: string): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  if (origin === new URL(request.url).origin) return true;
  return Boolean(appOrigin && origin === appOrigin.replace(/\/+$/, ''));
}

/**
 * Lee el cuerpo como flujo y corta en cuanto supera el límite, sin cargar en
 * memoria cuerpos gigantes enviados con `Transfer-Encoding: chunked`.
 */
async function leerTextoLimitado(request: Request, maxBytes: number): Promise<string | null | 'UTF8_INVALIDO'> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    partes.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const p of partes) {
    bytes.set(p, offset);
    offset += p.byteLength;
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return 'UTF8_INVALIDO';
  }
}

export async function leerJsonSeguro(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; codigo: string; mensaje: string }> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return {
      ok: false,
      status: 415,
      codigo: 'CONTENT_TYPE_INVALIDO',
      mensaje: 'Se requiere Content-Type: application/json.',
    };
  }

  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > MAX_CUERPO_BYTES) {
    return {
      ok: false,
      status: 413,
      codigo: 'PAYLOAD_EXCEDIDO',
      mensaje: 'El cuerpo de la solicitud supera el límite de 2 KB.',
    };
  }

  const texto = await leerTextoLimitado(request, MAX_CUERPO_BYTES);
  if (texto === null) {
    return {
      ok: false,
      status: 413,
      codigo: 'PAYLOAD_EXCEDIDO',
      mensaje: 'El cuerpo de la solicitud supera el límite de 2 KB.',
    };
  }
  if (texto === 'UTF8_INVALIDO') {
    return { ok: false, status: 400, codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo no es texto UTF-8 válido.' };
  }

  try {
    return { ok: true, data: JSON.parse(texto) };
  } catch {
    return { ok: false, status: 400, codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo no es JSON válido.' };
  }
}
