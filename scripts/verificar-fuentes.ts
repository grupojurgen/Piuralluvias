import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { CENTRO_PIURA } from '../shared/constantes.ts';
import { latLonATesela } from '../shared/geo.ts';

async function main() {
  mkdirSync(resolve('docs'), { recursive: true });
  const lineas: string[] = [
    '# Verificación de fuentes reales (SPEC.md Fase 1)',
    '',
    `Fecha de verificación UTC: \`${new Date().toISOString()}\``,
    '',
  ];

  // 1. RainViewer
  console.log('Verificando RainViewer...');
  const rvRes = await fetch('https://api.rainviewer.com/public/weather-maps.json');
  const rvJson = (await rvRes.json()) as {
    version: string;
    generated: number;
    host: string;
    radar: { past: Array<{ time: number; path: string }> };
  };
  const tile = latLonATesela(CENTRO_PIURA.lat, CENTRO_PIURA.lon, 7);
  const covUrl = `${rvJson.host}/v2/coverage/0/256/${tile.z}/${tile.x}/${tile.y}/0/0_0.png`;
  const covRes = await fetch(covUrl);
  const covBuf = new Uint8Array(await covRes.arrayBuffer());
  const covCors = covRes.headers.get('access-control-allow-origin') ?? '(no presente)';

  lineas.push('## 1. RainViewer Public API');
  lineas.push(`- Estado HTTP metadatos: \`${rvRes.status}\``);
  lineas.push(`- \`version\`: \`${rvJson.version}\`, \`host\`: \`${rvJson.host}\`, cuadros pasados: \`${rvJson.radar.past.length}\``);
  lineas.push(`- Tesela cobertura z=7 (${tile.x}/${tile.y}): HTTP \`${covRes.status}\`, tamaño \`${covBuf.byteLength}\` bytes, CORS \`${covCors}\``);
  lineas.push('');

  // 2. Open-Meteo
  console.log('Verificando Open-Meteo...');
  const omUrl = `https://api.open-meteo.com/v1/forecast?latitude=${CENTRO_PIURA.lat}&longitude=${CENTRO_PIURA.lon}&current=precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m&hourly=precipitation,wind_speed_700hPa,wind_direction_700hPa&past_hours=72&forecast_hours=7&timezone=GMT&timeformat=unixtime&wind_speed_unit=kmh`;
  const omRes = await fetch(omUrl);
  const omJson = (await omRes.json()) as {
    latitude: number;
    longitude: number;
    current?: { time: number; interval: number; precipitation: number; weather_code: number; wind_speed_10m: number };
    hourly?: { time: number[]; precipitation: (number | null)[] };
  };
  lineas.push('## 2. Open-Meteo Forecast API');
  lineas.push(`- Estado HTTP: \`${omRes.status}\``);
  lineas.push(`- Celda devuelta para Piura centro: \`${omJson.latitude}, ${omJson.longitude}\``);
  lineas.push(`- \`current.interval\`: \`${omJson.current?.interval}\` s, \`current.precipitation\`: \`${omJson.current?.precipitation}\` mm`);
  lineas.push(`- Horas en \`hourly.time\`: \`${omJson.hourly?.time.length ?? 0}\``);
  lineas.push('');

  // 3. NASA GIBS DescribeDomains
  console.log('Verificando NASA GIBS...');
  const irDomUrl = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/wmts.cgi?SERVICE=WMTS&REQUEST=DescribeDomains&VERSION=1.0.0&LAYER=GOES-East_ABI_Band13_Clean_Infrared&TILEMATRIXSET=GoogleMapsCompatible_Level6';
  const imergDomUrl = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/wmts.cgi?SERVICE=WMTS&REQUEST=DescribeDomains&VERSION=1.0.0&LAYER=IMERG_Precipitation_Rate_30min&TILEMATRIXSET=GoogleMapsCompatible_Level6';
  const [irDomRes, imergDomRes] = await Promise.all([fetch(irDomUrl), fetch(imergDomUrl)]);
  const irDomXml = await irDomRes.text();
  const imergDomXml = await imergDomRes.text();

  // Probar también Level7 o Level8 para Band13 si Level6 falla
  let irAltStatus = '';
  if (irDomRes.status !== 200 || !irDomXml.includes('Domain')) {
    const alt = await fetch('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/wmts.cgi?SERVICE=WMTS&REQUEST=DescribeDomains&VERSION=1.0.0&LAYER=GOES-East_ABI_Band13_Clean_Infrared&TILEMATRIXSET=GoogleMapsCompatible_Level7');
    irAltStatus = ` (Level7 HTTP ${alt.status})`;
  }

  lineas.push('## 3. NASA GIBS WMTS');
  lineas.push(`- GOES-East Band13 DescribeDomains (Level6): HTTP \`${irDomRes.status}\`${irAltStatus}`);
  lineas.push('```xml');
  lineas.push(irDomXml.slice(0, 600));
  lineas.push('```');
  lineas.push(`- IMERG 30min DescribeDomains (Level6): HTTP \`${imergDomRes.status}\``);
  lineas.push('```xml');
  lineas.push(imergDomXml.slice(0, 600));
  lineas.push('```');
  lineas.push('');

  // 4. OpenFreeMap
  console.log('Verificando OpenFreeMap...');
  const ofmRes = await fetch('https://tiles.openfreemap.org/styles/dark');
  const ofmJson = (await ofmRes.json()) as { name?: string; glyphs?: string; sprite?: string; sources?: Record<string, { url?: string }> };
  lineas.push('## 4. OpenFreeMap Estilo Base');
  lineas.push(`- URL: \`https://tiles.openfreemap.org/styles/dark\` → HTTP \`${ofmRes.status}\``);
  lineas.push(`- \`glyphs\`: \`${ofmJson.glyphs ?? 'n/a'}\``);
  lineas.push(`- \`sprite\`: \`${ofmJson.sprite ?? 'n/a'}\``);
  lineas.push(`- \`sources\`: \`${JSON.stringify(ofmJson.sources ?? {})}\``);

  writeFileSync(resolve('docs/fuentes.md'), `${lineas.join('\n')}\n`, 'utf-8');
  console.log('✓ Informe escrito en docs/fuentes.md');
  console.log('\n--- Resumen rápido ---');
  console.log('RainViewer:', rvRes.status, rvJson.host, 'cov:', covRes.status, covBuf.byteLength, 'bytes', 'CORS:', covCors);
  console.log('Open-Meteo:', omRes.status, 'interval:', omJson.current?.interval, 'precip:', omJson.current?.precipitation);
  console.log('GIBS IR:', irDomRes.status, irDomXml.slice(0, 250).replace(/\s+/g, ' '));
  console.log('GIBS IMERG:', imergDomRes.status, imergDomXml.slice(0, 250).replace(/\s+/g, ' '));
  console.log('OpenFreeMap:', ofmRes.status, 'glyphs:', ofmJson.glyphs, 'sources:', JSON.stringify(ofmJson.sources));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
