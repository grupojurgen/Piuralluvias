import puntosRaw from '../../data/puntos_grilla.json';
import type { PuntoGrillaConfig } from '../../shared/tipos.ts';

export interface DistritoOpcion {
  id: string;
  slug: string;
  nombre: string;
  distritoCuencas: 'todos' | 'Piura' | 'Castilla' | '26 de Octubre';
  lat: number;
  lon: number;
}

const SLUGS_POR_ID: Record<string, string> = {
  piura_centro: 'piura',
  castilla: 'castilla',
  veintiseis_octubre: '26-de-octubre',
  catacaos: 'catacaos',
  sullana: 'sullana',
  paita: 'paita',
  tambogrande: 'tambogrande',
  chulucanas: 'chulucanas',
  sechura: 'sechura',
};

const FILTRO_CUENCAS_POR_ID: Record<string, DistritoOpcion['distritoCuencas']> = {
  piura_centro: 'Piura',
  castilla: 'Castilla',
  veintiseis_octubre: '26 de Octubre',
};

const PUNTOS = (puntosRaw as { puntos: PuntoGrillaConfig[] }).puntos;

export const DISTRITOS_DISPONIBLES: DistritoOpcion[] = PUNTOS.map((p) => ({
  id: p.id,
  slug: SLUGS_POR_ID[p.id] ?? p.id,
  nombre: p.nombre,
  distritoCuencas: FILTRO_CUENCAS_POR_ID[p.id] ?? 'todos',
  lat: p.lat,
  lon: p.lon,
}));

export const DISTRITO_DEFECTO: DistritoOpcion = DISTRITOS_DISPONIBLES[0]!;

export function obtenerDistritoPorId(id: string): DistritoOpcion {
  return DISTRITOS_DISPONIBLES.find((d) => d.id === id) ?? DISTRITO_DEFECTO;
}

/**
 * Lee y valida `?distrito=` de la URL contra la lista cerrada de distritos geocodificados.
 * Cualquier valor desconocido o malicioso se ignora de forma segura.
 */
export function leerDistritoDesdeUrl(search: string): DistritoOpcion {
  const params = new URLSearchParams(search);
  const raw = params.get('distrito')?.trim().toLowerCase();
  if (!raw || raw.length > 40) return DISTRITO_DEFECTO;

  const normalizado = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const encontrado = DISTRITOS_DISPONIBLES.find(
    (d) =>
      d.slug === normalizado ||
      d.id === normalizado ||
      d.nombre
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') === normalizado
  );
  return encontrado ?? DISTRITO_DEFECTO;
}

export function construirUrlDistrito(distrito: DistritoOpcion): string {
  const url = new URL(window.location.href);
  if (distrito.id === DISTRITO_DEFECTO.id) {
    url.searchParams.delete('distrito');
  } else {
    url.searchParams.set('distrito', distrito.slug);
  }
  return url.toString();
}
