import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { propiedadesCuencaSchema } from '../shared/esquemas.ts';
import { centroideCuenca, dentroDeRadioOperativo } from '../shared/geo.ts';
import type { CuencasGeoJSON } from '../shared/tipos.ts';

function validarAnilloCerrado(anillo: number[][], id: string): void {
  if (anillo.length < 4) {
    throw new Error(`${id}: polígono con menos de 4 vértices`);
  }
  const primero = anillo[0];
  const ultimo = anillo[anillo.length - 1];
  if (!primero || !ultimo || primero[0] !== ultimo[0] || primero[1] !== ultimo[1]) {
    throw new Error(`${id}: anillo de polígono no cerrado`);
  }
}

function main() {
  const raw = readFileSync(resolve('data/cuencas_ciegas_piura.geojson'), 'utf-8');
  const geo = JSON.parse(raw) as CuencasGeoJSON;

  if (geo.type !== 'FeatureCollection' || !Array.isArray(geo.features)) {
    throw new Error('cuencas_ciegas_piura.geojson no es un FeatureCollection válido');
  }
  if (geo.features.length !== 15) {
    throw new Error(`Se esperaban 15 cuencas prioritarias y hay ${geo.features.length}`);
  }

  const ids = new Set<string>();
  let conGeometria = 0;
  let pendientes = 0;

  for (const f of geo.features) {
    const props = propiedadesCuencaSchema.parse(f.properties);
    if (ids.has(props.id)) {
      throw new Error(`ID duplicado: ${props.id}`);
    }
    ids.add(props.id);

    if (f.geometry === null) {
      if (props.geometria_origen !== 'pendiente') {
        throw new Error(`${props.id}: geometry es null pero geometria_origen=${props.geometria_origen}`);
      }
      pendientes++;
      continue;
    }

    // Regla SPEC §2.2 y Fase 2: 0 coordenadas sin osm_id o revisor
    if (props.osm_id === null && !props.revisado_por) {
      throw new Error(`${props.id}: tiene geometría sin osm_id ni revisado_por`);
    }

    if (f.geometry.type === 'Polygon') {
      for (const anillo of f.geometry.coordinates) {
        validarAnilloCerrado(anillo, props.id);
      }
    } else if (f.geometry.type === 'MultiPolygon') {
      for (const poly of f.geometry.coordinates) {
        for (const anillo of poly) {
          validarAnilloCerrado(anillo, props.id);
        }
      }
    }

    const centro = centroideCuenca(f);
    if (!centro || !dentroDeRadioOperativo(centro.lat, centro.lon)) {
      throw new Error(`${props.id}: coordenadas fuera del bounding box o radio de 100 km`);
    }
    conGeometria++;
  }

  console.log(
    `✓ Validación GeoJSON aprobada: 15 cuencas (${conGeometria} geocodificadas con OSM, ${pendientes} pendientes con geometry:null).`
  );
}

main();
