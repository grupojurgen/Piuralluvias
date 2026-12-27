export function construirCSP(esHttps: boolean): string {
  const directivas = [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob: https://tilecache.rainviewer.com https://gibs.earthdata.nasa.gov https://gibs-a.earthdata.nasa.gov https://gibs-b.earthdata.nasa.gov https://gibs-c.earthdata.nasa.gov https://satellitemaps.nesdis.noaa.gov https://tiles.openfreemap.org https://s3.amazonaws.com",
    "connect-src 'self' https://tilecache.rainviewer.com https://gibs.earthdata.nasa.gov https://gibs-a.earthdata.nasa.gov https://gibs-b.earthdata.nasa.gov https://gibs-c.earthdata.nasa.gov https://satellitemaps.nesdis.noaa.gov https://tiles.openfreemap.org https://s3.amazonaws.com",
    "font-src 'self'",
    "worker-src 'self'",
    'frame-src https://challenges.cloudflare.com',
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  if (esHttps) {
    directivas.push('upgrade-insecure-requests');
  }

  return directivas.join('; ');
}

export function cabecerasSeguridad(esHttps: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': construirCSP(esHttps),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
      'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };

  if (esHttps) {
    headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
  }

  return headers;
}

export function respuestaJson(
  cuerpo: unknown,
  status = 200,
  opciones: { cacheControl?: string; esHttps?: boolean } = {}
): Response {
  const headers = new Headers(cabecerasSeguridad(opciones.esHttps ?? false));
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', opciones.cacheControl ?? 'no-store');
  return new Response(JSON.stringify(cuerpo), { status, headers });
}

export function respuestaError(
  codigo: string,
  mensaje: string,
  status: number,
  esHttps = false,
  retryAfterSeg?: number
): Response {
  const res = respuestaJson({ codigo, mensaje }, status, {
    cacheControl: 'no-store',
    esHttps,
  });
  if (retryAfterSeg !== undefined) {
    res.headers.set('Retry-After', String(retryAfterSeg));
  }
  return res;
}
