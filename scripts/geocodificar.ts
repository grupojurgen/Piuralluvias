import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { BOUNDING_BOX_PIURA, CENTRO_PIURA } from '../shared/constantes.ts';
import { dentroDeRadioOperativo } from '../shared/geo.ts';
import type { CuencaFeature, CuencasGeoJSON, PuntoGrillaConfig } from '../shared/tipos.ts';

const USER_AGENT = 'PiuraLluviasMonitor/1.0 (+https://github.com/piura-lluvias; contacto@piura-lluvias.local)';
const VIEWBOX_REGION = `${BOUNDING_BOX_PIURA.lonMin},${BOUNDING_BOX_PIURA.latMax},${BOUNDING_BOX_PIURA.lonMax},${BOUNDING_BOX_PIURA.latMin}`;
// Área metropolitana Piura / Castilla / Veintiséis de Octubre para evitar homónimos rurales a 90 km
const VIEWBOX_PIURA_URBANA = '-80.73,-5.12,-80.55,-5.26';

interface NominatimResultado {
  osm_type?: string;
  osm_id?: number;
  class?: string;
  type?: string;
  lat: string;
  lon: string;
  display_name: string;
  geojson?:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] }
    | { type: string; coordinates: unknown };
}

function esperar(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function consultarNominatim(
  query: string,
  opciones: { viewbox?: string; preferirLocalidad?: boolean } = {}
): Promise<NominatimResultado | null> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('polygon_geojson', '1');
  url.searchParams.set('countrycodes', 'pe');
  url.searchParams.set('bounded', '1');
  url.searchParams.set('viewbox', opciones.viewbox ?? VIEWBOX_REGION);
  url.searchParams.set('limit', '5');
  if (opciones.preferirLocalidad) {
    url.searchParams.set('featuretype', 'settlement');
  }
  url.searchParams.set('q', query);

  const res = await fetch(url.toString(), {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status} para "${query}"`);
  }

  const datos = (await res.json()) as NominatimResultado[];
  if (opciones.preferirLocalidad) {
    const localidad = datos.find(
      (item) =>
        item.class === 'place' &&
        ['city', 'town', 'suburb', 'village'].includes(item.type ?? '') &&
        dentroDeRadioOperativo(Number(item.lat), Number(item.lon))
    );
    if (localidad) return localidad;
  }

  for (const item of datos) {
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon) && dentroDeRadioOperativo(lat, lon)) {
      return item;
    }
  }
  return null;
}

const PUNTOS_A_GEOCODIFICAR = [
  { id: 'castilla', nombre: 'Castilla', distrito: 'Castilla', queries: ['Castilla, Piura, Perú'] },
  {
    id: 'veintiseis_octubre',
    nombre: 'Veintiséis de Octubre',
    distrito: '26 de Octubre',
    queries: ['Veintiséis de Octubre, Piura, Perú', '26 de Octubre, Piura, Perú'],
  },
  { id: 'catacaos', nombre: 'Catacaos', distrito: 'Catacaos', queries: ['Catacaos, Piura, Perú'] },
  { id: 'sullana', nombre: 'Sullana', distrito: 'Sullana', queries: ['Sullana, Piura, Perú'] },
  { id: 'paita', nombre: 'Paita', distrito: 'Paita', queries: ['Paita, Piura, Perú'] },
  {
    id: 'tambogrande',
    nombre: 'Tambogrande',
    distrito: 'Tambogrande',
    queries: ['Tambogrande, Piura, Perú'],
  },
  {
    id: 'chulucanas',
    nombre: 'Chulucanas',
    distrito: 'Chulucanas',
    queries: ['Chulucanas, Piura, Perú'],
  },
  { id: 'sechura', nombre: 'Sechura', distrito: 'Sechura', queries: ['Sechura, Piura, Perú'] },
];

interface CuencaDefinicion {
  id: string;
  nombre: string;
  distrito: string;
  codigo_municipal: string | null;
  referencia: string;
  sare_nota_prensa: string | null;
  punto_grilla_id: string;
  queries: string[];
}

const CUENCAS_DEF: CuencaDefinicion[] = [
  {
    id: 'CC01',
    nombre: 'El Chilcal',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Urb. El Chilcal / Av. Gullman',
    sare_nota_prensa: 'Prensa (El Peruano/El Tiempo) cita SARE operativo; pendiente confirmación municipal.',
    punto_grilla_id: 'piura_centro',
    queries: ['El Chilcal, Piura, Perú', 'Avenida Gullman, Piura, Perú'],
  },
  {
    id: 'CC02',
    nombre: 'Ignacio Merino',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Urb. Ignacio Merino / Dos Grifos / Av. Cáceres',
    sare_nota_prensa: 'Prensa cita SARE operativo; pendiente confirmación municipal.',
    punto_grilla_id: 'piura_centro',
    queries: ['Ignacio Merino, Piura, Perú', 'Urbanización Ignacio Merino, Piura, Perú'],
  },
  {
    id: 'CC03',
    nombre: 'Plaza Tres Culturas',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Centro, Calle Lima',
    sare_nota_prensa: null,
    punto_grilla_id: 'piura_centro',
    queries: ['Plaza Tres Culturas, Piura, Perú', 'Calle Lima, Piura, Perú'],
  },
  {
    id: 'CC04',
    nombre: 'El Golf',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Urb. El Golf',
    sare_nota_prensa: 'Sin confirmar en prensa; revisar catálogo municipal.',
    punto_grilla_id: 'piura_centro',
    queries: ['El Golf, Piura, Perú', 'Urbanización El Golf, Piura, Perú'],
  },
  {
    id: 'CC05',
    nombre: 'Los Rosales',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Urb. Los Rosales',
    sare_nota_prensa: 'Sin confirmar en prensa; revisar catálogo municipal.',
    punto_grilla_id: 'piura_centro',
    queries: ['Los Rosales, Piura, Perú', 'Urbanización Los Rosales, Piura, Perú'],
  },
  {
    id: 'CC06',
    nombre: '4 de Octubre',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'A.H. 4 de Octubre',
    sare_nota_prensa: 'Sin confirmar en prensa; revisar catálogo municipal.',
    punto_grilla_id: 'piura_centro',
    queries: ['4 de Octubre, Piura, Perú', 'Cuatro de Octubre, Piura, Perú'],
  },
  {
    id: 'CC07',
    nombre: 'La Rinconada',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Sector La Rinconada',
    sare_nota_prensa: 'Sin confirmar en prensa; revisar catálogo municipal.',
    punto_grilla_id: 'piura_centro',
    queries: ['La Rinconada, Piura, Perú'],
  },
  {
    id: 'CC08',
    nombre: 'Asilo de Ancianos',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Zona Asilo de Ancianos',
    sare_nota_prensa: 'Sin confirmar en prensa; revisar catálogo municipal.',
    punto_grilla_id: 'piura_centro',
    queries: ['Asilo de Ancianos, Piura, Perú', 'Hogar de Ancianos, Piura, Perú'],
  },
  {
    id: 'CC09',
    nombre: 'Los Algarrobos',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'A.H. Los Algarrobos IV Etapa',
    sare_nota_prensa: null,
    punto_grilla_id: 'piura_centro',
    queries: ['Los Algarrobos, Piura, Perú'],
  },
  {
    id: 'CC10',
    nombre: 'Sánchez Cerro / Jr. Tacna',
    distrito: 'Piura',
    codigo_municipal: null,
    referencia: 'Mercados y eje céntrico',
    sare_nota_prensa: null,
    punto_grilla_id: 'piura_centro',
    queries: ['Avenida Sánchez Cerro, Piura, Perú', 'Jirón Tacna, Piura, Perú'],
  },
  {
    id: 'CC11',
    nombre: 'La Primavera (CB-19)',
    distrito: 'Castilla',
    codigo_municipal: 'CB-19',
    referencia: 'A.H. La Primavera',
    sare_nota_prensa: null,
    punto_grilla_id: 'castilla',
    queries: ['La Primavera, Castilla, Piura, Perú'],
  },
  {
    id: 'CC12',
    nombre: 'El Indio / Chiclayito',
    distrito: 'Castilla',
    codigo_municipal: null,
    referencia: 'Sector sur',
    sare_nota_prensa: null,
    punto_grilla_id: 'castilla',
    queries: ['El Indio, Castilla, Piura, Perú', 'Chiclayito, Castilla, Piura, Perú'],
  },
  {
    id: 'CC13',
    nombre: 'Av. Irazola',
    distrito: 'Castilla',
    codigo_municipal: null,
    referencia: 'Eje Av. Irazola',
    sare_nota_prensa: null,
    punto_grilla_id: 'castilla',
    queries: ['Avenida Luis Montero, Castilla, Piura, Perú', 'Avenida Ramón Castilla, Castilla, Piura, Perú', 'Irazola, Castilla, Piura, Perú'],
  },
  {
    id: 'CC14',
    nombre: '31 de Enero',
    distrito: '26 de Octubre',
    codigo_municipal: null,
    referencia: 'A.H. y Dren 31 de Enero',
    sare_nota_prensa: 'Sin confirmar en prensa; revisar catálogo municipal.',
    punto_grilla_id: 'veintiseis_octubre',
    queries: ['31 de Enero, Veintiséis de Octubre, Piura, Perú', '31 de Enero, Piura, Perú'],
  },
  {
    id: 'CC15',
    nombre: 'Cinco Esquinas',
    distrito: '26 de Octubre',
    codigo_municipal: null,
    referencia: 'Las Dalias / Los Polvorines',
    sare_nota_prensa: 'Prensa cita SARE operativo; pendiente confirmación municipal.',
    punto_grilla_id: 'veintiseis_octubre',
    queries: ['Las Dalias, Veintiséis de Octubre, Piura, Perú', 'Los Polvorines, Piura, Perú', 'Cinco Esquinas, Piura, Perú'],
  },
];

async function main() {
  const hoy = new Date().toISOString().slice(0, 10);
  mkdirSync(resolve('data'), { recursive: true });

  console.log('1/2 Geocodificando puntos de grilla principal (respetando 1 req/s de Nominatim)...');
  const puntosGrilla: PuntoGrillaConfig[] = [
    {
      id: 'piura_centro',
      nombre: 'Piura Centro',
      distrito: 'Piura',
      lat: CENTRO_PIURA.lat,
      lon: CENTRO_PIURA.lon,
      osm_tipo: null,
      osm_id: null,
      revisado_por: 'SPEC.md (centro operativo)',
      revisado_en: hoy,
    },
  ];

  for (const p of PUNTOS_A_GEOCODIFICAR) {
    let encontrado: NominatimResultado | null = null;
    for (const q of p.queries) {
      await esperar(1150);
      encontrado = await consultarNominatim(q, {
        viewbox: VIEWBOX_REGION,
        preferirLocalidad: true,
      });
      if (encontrado) break;
    }
    if (!encontrado) {
      // Fallback sin featuretype=settlement si Nominatim solo tiene límite distrital
      for (const q of p.queries) {
        await esperar(1150);
        encontrado = await consultarNominatim(q, { viewbox: VIEWBOX_REGION });
        if (encontrado) break;
      }
    }
    if (!encontrado) {
      throw new Error(`No se pudo geocodificar el punto obligatorio: ${p.nombre}`);
    }
    puntosGrilla.push({
      id: p.id,
      nombre: p.nombre,
      distrito: p.distrito,
      lat: Number(Number(encontrado.lat).toFixed(5)),
      lon: Number(Number(encontrado.lon).toFixed(5)),
      osm_tipo: encontrado.osm_type ?? null,
      osm_id: encontrado.osm_id ?? null,
      revisado_por: 'nominatim-osm',
      revisado_en: hoy,
    });
    console.log(`  ✓ ${p.nombre}: ${encontrado.lat}, ${encontrado.lon} (OSM ${encontrado.osm_type}/${encontrado.osm_id})`);
  }

  writeFileSync(
    resolve('data/puntos_grilla.json'),
    `${JSON.stringify({ atribucion: '© OpenStreetMap contributors (ODbL)', generado_en: hoy, puntos: puntosGrilla }, null, 2)}\n`,
    'utf-8'
  );

  console.log('\n2/2 Geocodificando 15 cuencas prioritarias (nunca inventando coordenadas)...');
  const features: CuencaFeature[] = [];

  for (const c of CUENCAS_DEF) {
    let encontrado: NominatimResultado | null = null;
    for (const q of c.queries) {
      await esperar(1150);
      encontrado = await consultarNominatim(q, { viewbox: VIEWBOX_PIURA_URBANA });
      if (encontrado) break;
    }

    if (!encontrado) {
      console.log(`  · ${c.id} ${c.nombre}: SIN RESULTADO INEQUÍVOCO → geometry: null (pendiente)`);
      features.push({
        type: 'Feature',
        properties: {
          id: c.id,
          nombre: c.nombre,
          distrito: c.distrito,
          codigo_municipal: c.codigo_municipal,
          referencia: c.referencia,
          sare_estado: 'por_verificar',
          sare_fuente: null,
          sare_fecha: null,
          sare_nota_prensa: c.sare_nota_prensa,
          geometria_origen: 'pendiente',
          osm_tipo: null,
          osm_id: null,
          revisado_por: null,
          revisado_en: null,
          punto_grilla_id: c.punto_grilla_id,
        },
        geometry: null,
      });
      continue;
    }

    const lat = Number(Number(encontrado.lat).toFixed(5));
    const lon = Number(Number(encontrado.lon).toFixed(5));
    const esPoligono =
      encontrado.geojson &&
      (encontrado.geojson.type === 'Polygon' || encontrado.geojson.type === 'MultiPolygon');

    const geometry: CuencaFeature['geometry'] = esPoligono
      ? (encontrado.geojson as CuencaFeature['geometry'])
      : { type: 'Point', coordinates: [lon, lat] };

    console.log(
      `  ✓ ${c.id} ${c.nombre}: ${esPoligono ? encontrado.geojson?.type : 'Point'} (${lat}, ${lon}) [OSM ${encontrado.osm_type}/${encontrado.osm_id}]`
    );

    features.push({
      type: 'Feature',
      properties: {
        id: c.id,
        nombre: c.nombre,
        distrito: c.distrito,
        codigo_municipal: c.codigo_municipal,
        referencia: c.referencia,
        sare_estado: 'por_verificar',
        sare_fuente: null,
        sare_fecha: null,
        sare_nota_prensa: c.sare_nota_prensa,
        geometria_origen: esPoligono ? 'osm_poligono' : 'osm_punto',
        osm_tipo: encontrado.osm_type ?? null,
        osm_id: encontrado.osm_id ?? null,
        revisado_por: 'nominatim-osm',
        revisado_en: hoy,
        punto_grilla_id: c.punto_grilla_id,
      },
      geometry,
    });
  }

  const geojson: CuencasGeoJSON = {
    type: 'FeatureCollection',
    features,
  };

  writeFileSync(
    resolve('data/cuencas_ciegas_piura.geojson'),
    `${JSON.stringify(geojson, null, 2)}\n`,
    'utf-8'
  );
  console.log('\nArchivos generados correctamente en data/.');
}

main().catch((err) => {
  console.error('Error en geocodificación:', err);
  process.exit(1);
});
