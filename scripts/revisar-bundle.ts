import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PATRONES_PROHIBIDOS_BUNDLE = [
  /SUPABASE_SERVICE_ROLE_KEY/,
  /TURNSTILE_SECRET_KEY/,
  /IP_HASH_SECRET/,
  /OPEN_METEO_API_KEY/,
  /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]*service_role/,
];

const PATRONES_PROHIBIDOS_SRC = [
  { regex: /dangerouslySetInnerHTML/, motivo: 'Uso prohibido de dangerouslySetInnerHTML (XSS)' },
  { regex: /\.innerHTML\s*=/, motivo: 'Uso prohibido de innerHTML (XSS)' },
  { regex: /\.setHTML\s*\(/, motivo: 'Uso prohibido de MapLibre setHTML (XSS)' },
  { regex: /SUPABASE_SERVICE_ROLE_KEY/, motivo: 'Secreto de servidor referenciado en src/' },
  { regex: /TURNSTILE_SECRET_KEY/, motivo: 'Secreto Turnstile referenciado en src/' },
  { regex: /IP_HASH_SECRET/, motivo: 'Secreto IP_HASH_SECRET referenciado en src/' },
  { regex: /tests\/fixtures/, motivo: 'Importación prohibida de fixtures en producción (SPEC §1.6)' },
];

function recorrerArchivos(dir: string): string[] {
  const salida: string[] = [];
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    const st = statSync(ruta);
    if (st.isDirectory()) {
      salida.push(...recorrerArchivos(ruta));
    } else {
      salida.push(ruta);
    }
  }
  return salida;
}

function main() {
  const errores: string[] = [];

  // 1. Revisar código fuente cliente (src/)
  const archivosSrc = recorrerArchivos(resolve('src')).filter((f) => /\.(ts|tsx|js|jsx)$/.test(f));
  for (const archivo of archivosSrc) {
    const contenido = readFileSync(archivo, 'utf-8');
    for (const regla of PATRONES_PROHIBIDOS_SRC) {
      if (regla.regex.test(contenido)) {
        errores.push(`[SRC] ${archivo}: ${regla.motivo}`);
      }
    }
  }

  // 2. Revisar imports de fixtures en server/
  const archivosServer = recorrerArchivos(resolve('server')).filter((f) => /\.(ts|js)$/.test(f));
  for (const archivo of archivosServer) {
    const contenido = readFileSync(archivo, 'utf-8');
    if (/tests\/fixtures/.test(contenido)) {
      errores.push(`[SERVER] ${archivo}: Importación prohibida de fixtures en producción`);
    }
  }

  // 3. Revisar bundle compilado (dist/)
  const distDir = resolve('dist');
  const archivosDist = recorrerArchivos(distDir).filter((f) => /\.(js|css|html)$/.test(f));
  for (const archivo of archivosDist) {
    const contenido = readFileSync(archivo, 'utf-8');
    for (const patron of PATRONES_PROHIBIDOS_BUNDLE) {
      if (patron.test(contenido)) {
        errores.push(`[DIST] ${archivo}: Patrón sensible detectado (${patron.source})`);
      }
    }
  }

  if (errores.length > 0) {
    console.error('❌ Auditoría AppSec de build fallida:');
    for (const e of errores) console.error('  -', e);
    process.exit(1);
  }

  console.log(
    `✓ Auditoría AppSec aprobada (${archivosSrc.length} archivos src, ${archivosDist.length} archivos dist revisados, 0 hallazgos).`
  );
}

main();
