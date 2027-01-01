import puntosRaw from '../../data/puntos_grilla.json';
import { distanciaKm } from '../../shared/geo.ts';
import type { PuntoGrillaConfig } from '../../shared/tipos.ts';

export interface DistritoOpcion {
  id: string;
  slug: string;
  nombre: string;
  region: string;
  esPiura: boolean;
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

export const DISTRITOS_PIURA: DistritoOpcion[] = PUNTOS.map((p) => ({
  id: p.id,
  slug: SLUGS_POR_ID[p.id] ?? p.id,
  nombre: p.nombre,
  region: 'Piura',
  esPiura: true,
  distritoCuencas: FILTRO_CUENCAS_POR_ID[p.id] ?? 'todos',
  lat: p.lat,
  lon: p.lon,
}));

export const CIUDADES_PERU: DistritoOpcion[] = [
  { id: 'tumbes', slug: 'tumbes', nombre: 'Tumbes', region: 'Tumbes', esPiura: false, distritoCuencas: 'todos', lat: -3.5669, lon: -80.4515 },
  { id: 'chiclayo', slug: 'chiclayo', nombre: 'Chiclayo', region: 'Lambayeque', esPiura: false, distritoCuencas: 'todos', lat: -6.7714, lon: -79.8409 },
  { id: 'trujillo', slug: 'trujillo', nombre: 'Trujillo', region: 'La Libertad', esPiura: false, distritoCuencas: 'todos', lat: -8.116, lon: -79.03 },
  { id: 'cajamarca', slug: 'cajamarca', nombre: 'Cajamarca', region: 'Cajamarca', esPiura: false, distritoCuencas: 'todos', lat: -7.1638, lon: -78.5003 },
  { id: 'huaraz', slug: 'huaraz', nombre: 'Huaraz', region: 'Áncash', esPiura: false, distritoCuencas: 'todos', lat: -9.5278, lon: -77.5278 },
  { id: 'lima', slug: 'lima', nombre: 'Lima', region: 'Lima', esPiura: false, distritoCuencas: 'todos', lat: -12.0464, lon: -77.0428 },
  { id: 'huancayo', slug: 'huancayo', nombre: 'Huancayo', region: 'Junín', esPiura: false, distritoCuencas: 'todos', lat: -12.0651, lon: -75.2049 },
  { id: 'ica', slug: 'ica', nombre: 'Ica', region: 'Ica', esPiura: false, distritoCuencas: 'todos', lat: -14.0678, lon: -75.7286 },
  { id: 'ayacucho', slug: 'ayacucho', nombre: 'Ayacucho', region: 'Ayacucho', esPiura: false, distritoCuencas: 'todos', lat: -13.1588, lon: -74.2232 },
  { id: 'cusco', slug: 'cusco', nombre: 'Cusco', region: 'Cusco', esPiura: false, distritoCuencas: 'todos', lat: -13.532, lon: -71.9675 },
  { id: 'arequipa', slug: 'arequipa', nombre: 'Arequipa', region: 'Arequipa', esPiura: false, distritoCuencas: 'todos', lat: -16.409, lon: -71.5375 },
  { id: 'puno', slug: 'puno', nombre: 'Puno', region: 'Puno', esPiura: false, distritoCuencas: 'todos', lat: -15.8402, lon: -70.0219 },
  { id: 'tacna', slug: 'tacna', nombre: 'Tacna', region: 'Tacna', esPiura: false, distritoCuencas: 'todos', lat: -18.0146, lon: -70.2536 },
  { id: 'tarapoto', slug: 'tarapoto', nombre: 'Tarapoto', region: 'San Martín', esPiura: false, distritoCuencas: 'todos', lat: -6.4825, lon: -76.3736 },
  { id: 'pucallpa', slug: 'pucallpa', nombre: 'Pucallpa', region: 'Ucayali', esPiura: false, distritoCuencas: 'todos', lat: -8.3791, lon: -74.5539 },
  { id: 'iquitos', slug: 'iquitos', nombre: 'Iquitos', region: 'Loreto', esPiura: false, distritoCuencas: 'todos', lat: -3.7491, lon: -73.2538 },
];

export const DISTRITOS_DISPONIBLES: DistritoOpcion[] = [...DISTRITOS_PIURA, ...CIUDADES_PERU];

export const DISTRITO_DEFECTO: DistritoOpcion = DISTRITOS_PIURA[0]!;

export function obtenerDistritoPorId(id: string): DistritoOpcion {
  return DISTRITOS_DISPONIBLES.find((d) => d.id === id) ?? DISTRITO_DEFECTO;
}

export function ciudadMasCercana(
  lat: number,
  lon: number
): { opcion: DistritoOpcion; distanciaKm: number } {
  let mejor = DISTRITO_DEFECTO;
  let menor = Number.POSITIVE_INFINITY;
  for (const d of DISTRITOS_DISPONIBLES) {
    const dist = distanciaKm(lat, lon, d.lat, d.lon);
    if (dist < menor) {
      menor = dist;
      mejor = d;
    }
  }
  return { opcion: mejor, distanciaKm: menor };
}

/**
 * Lee y valida `?distrito=` de la URL contra la lista cerrada de distritos y ciudades del Perú.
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
