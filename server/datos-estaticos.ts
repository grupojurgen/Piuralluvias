import { readFileSync } from 'node:fs';
import type { CuencasGeoJSON, PuntoGrillaConfig, RutasGeoJSON } from '../shared/tipos.js';

function cargarJsonRelativo<T>(rutaRelativa: string): T {
  const url = new URL(rutaRelativa, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf-8')) as T;
}

const puntosRaw = cargarJsonRelativo<{ puntos: PuntoGrillaConfig[] }>('../data/puntos_grilla.json');

export const PUNTOS_GRILLA: PuntoGrillaConfig[] = puntosRaw.puntos;
export const CUENCAS_GEOJSON: CuencasGeoJSON = cargarJsonRelativo<CuencasGeoJSON>(
  '../data/cuencas_ciegas_piura.geojson'
);
export const RUTAS_GEOJSON: RutasGeoJSON = cargarJsonRelativo<RutasGeoJSON>('../data/rutas.geojson');
