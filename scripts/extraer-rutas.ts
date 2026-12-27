import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PuntoGrillaConfig, RutaFeature, RutasGeoJSON } from '../shared/tipos.ts';

interface OsrmResponse {
  code: string;
  routes?: Array<{
    distance: number;
    geometry: {
      type: 'LineString';
      coordinates: [number, number][];
    };
  }>;
}

function esperar(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function obtenerRutaOSRM(
  origen: { lat: number; lon: number },
  destino: { lat: number; lon: number }
): Promise<{ distanciaKm: number; coordinates: [number, number][] }> {
  const url = `https://router.project-osrm.org/route/v1/driving/${origen.lon},${origen.lat};${destino.lon},${destino.lat}?overview=simplified&geometries=geojson`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'PiuraLluviasMonitor/1.0',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`OSRM HTTP ${res.status}`);
  }
  const data = (await res.json()) as OsrmResponse;
  const primera = data.routes?.[0];
  if (data.code !== 'Ok' || !primera) {
    throw new Error(`OSRM sin ruta válida: ${data.code}`);
  }
  return {
    distanciaKm: Number((primera.distance / 1000).toFixed(1)),
    coordinates: primera.geometry.coordinates.map(([lon, lat]) => [
      Number(lon.toFixed(5)),
      Number(lat.toFixed(5)),
    ]),
  };
}

async function main() {
  const raw = JSON.parse(readFileSync(resolve('data/puntos_grilla.json'), 'utf-8')) as {
    puntos: PuntoGrillaConfig[];
  };
  const porId = new Map(raw.puntos.map((p) => [p.id, p]));
  const piura = porId.get('piura_centro');
  if (!piura) throw new Error('Falta piura_centro en data/puntos_grilla.json');

  const pares: Array<{ id: string; nombre: string; destinoId: string }> = [
    { id: 'piura-paita', nombre: 'Piura – Paita', destinoId: 'paita' },
    { id: 'piura-sullana', nombre: 'Piura – Sullana', destinoId: 'sullana' },
    { id: 'piura-chulucanas', nombre: 'Piura – Chulucanas', destinoId: 'chulucanas' },
  ];

  const hoy = new Date().toISOString().slice(0, 10);
  const features: RutaFeature[] = [];

  for (const par of pares) {
    const dest = porId.get(par.destinoId);
    if (!dest) throw new Error(`Falta destino ${par.destinoId}`);
    await esperar(800);
    const r = await obtenerRutaOSRM(piura, dest);
    console.log(`  ✓ ${par.nombre}: ${r.distanciaKm} km (${r.coordinates.length} vértices OSM)`);
    features.push({
      type: 'Feature',
      properties: {
        id: par.id,
        nombre: par.nombre,
        origen: piura.nombre,
        destino: dest.nombre,
        distancia_km: r.distanciaKm,
        fuente: 'OpenStreetMap / OSRM',
        revisado_en: hoy,
      },
      geometry: {
        type: 'LineString',
        coordinates: r.coordinates,
      },
    });
  }

  const coleccion: RutasGeoJSON = {
    type: 'FeatureCollection',
    features,
  };
  writeFileSync(resolve('data/rutas.geojson'), `${JSON.stringify(coleccion, null, 2)}\n`, 'utf-8');
  console.log('Archivo data/rutas.geojson generado correctamente.');
}

main().catch((err) => {
  console.error('Error extrayendo rutas:', err);
  process.exit(1);
});
