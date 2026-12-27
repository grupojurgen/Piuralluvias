import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const origen = resolve('node_modules/maplibre-gl/dist/maplibre-gl-csp-worker.js');
const destino = resolve('public/maplibre-gl-csp-worker.js');

if (!existsSync(origen)) {
  console.error('No se encontró maplibre-gl-csp-worker.js en node_modules/maplibre-gl/dist/.');
  process.exit(1);
}

mkdirSync(resolve('public'), { recursive: true });
copyFileSync(origen, destino);
console.log('✓ Worker CSP de MapLibre GL copiado a public/maplibre-gl-csp-worker.js');
