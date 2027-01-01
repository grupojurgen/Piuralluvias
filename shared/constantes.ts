export const CENTRO_PIURA = {
  lat: -5.1945,
  lon: -80.6328,
} as const;

export const RADIO_OPERATIVO_KM = 100;

export const BOUNDING_BOX_PIURA = {
  latMin: -6.2,
  latMax: -4.0,
  lonMin: -81.5,
  lonMax: -79.2,
} as const;

export const BOUNDING_BOX_PERU = {
  latMin: -18.5,
  latMax: 0.1,
  lonMin: -81.5,
  lonMax: -68.5,
} as const;

export const EXPLICACION_MMH =
  '1 mm/h equivale a 1 litro de agua por cada metro cuadrado en 1 hora';

export const UMBRAL_ANTIGUO_MIN = 20;
export const UMBRAL_SIN_DATOS_MIN = 60;

export const IRA_VERSION = '1.0.0-propuesta';

export const AVISO_NO_OFICIAL =
  'Monitor referencial complementario basado en modelos. No es una alerta oficial de SENAMHI ni del COER. Ante emergencia: Defensa Civil 115 · Bomberos 116 · Policía 105 · SAMU 106.';

export const CARTEL_SIN_COBERTURA_RADAR =
  'RainViewer no tiene radar sobre esta zona. La ausencia de color NO significa que no llueva.';

export const HOSTS_PERMITIDOS_SERVIDOR = [
  'api.open-meteo.com',
  'api.rainviewer.com',
  'tilecache.rainviewer.com',
  'gibs.earthdata.nasa.gov',
  'gibs-a.earthdata.nasa.gov',
  'gibs-b.earthdata.nasa.gov',
  'gibs-c.earthdata.nasa.gov',
  'satellitemaps.nesdis.noaa.gov',
  'challenges.cloudflare.com',
] as const;

export const HOSTS_RAINVIEWER_PERMITIDOS = [
  'tilecache.rainviewer.com',
] as const;

export const CATEGORIAS_REPORTE = [
  'lluvia_fuerte',
  'calle_anegada',
  'transito_lento',
  'via_bloqueada',
] as const;

export const ETIQUETAS_CATEGORIA: Record<(typeof CATEGORIAS_REPORTE)[number], string> = {
  lluvia_fuerte: 'Lluvia fuerte',
  calle_anegada: 'Calle anegada',
  transito_lento: 'Tránsito lento',
  via_bloqueada: 'Vía bloqueada',
};

export const ESTADOS_SARE = [
  'operativo_verificado',
  'no_operativo',
  'sin_sare_verificado',
  'por_verificar',
] as const;

export const ETIQUETAS_SARE: Record<(typeof ESTADOS_SARE)[number], string> = {
  operativo_verificado: 'Bombeo pluvial operativo',
  no_operativo: 'Bombeo pluvial fuera de servicio',
  sin_sare_verificado: 'Zona sin bombeo pluvial',
  por_verificar: 'Cuenca ciega urbana',
};

export const NOTA_REGEX = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 .,;:()¿?¡!/-]{1,80}$/;
export const NOTA_URL_PROHIBIDA = /(http|www\.|\.com|\.pe)/i;
export const NOTA_TELEFONO_PROHIBIDO = /[0-9]{7,}/;

export const MAX_CUERPO_BYTES = 2048;
export const DISTANCIA_VINCULO_CUENCA_KM = 0.5;
export const VIGENCIA_REPORTE_MS = 2 * 60 * 60 * 1000;
