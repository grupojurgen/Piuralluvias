import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import type { ServerEnv } from './env.ts';
import { manejarPeticionApi } from './index.ts';
import { cabecerasSeguridad } from './lib/cabeceras.ts';
import { KvMemoria } from './lib/kv.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const kv = new KvMemoria();

function crearEnvLocal(puerto: number): ServerEnv {
  return {
    METEO_KV: kv,
    APP_ENV: process.env.APP_ENV ?? 'development',
    APP_ORIGIN: process.env.APP_ORIGIN ?? `http://localhost:${puerto}`,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    IP_HASH_SECRET: process.env.IP_HASH_SECRET,
    OPEN_METEO_API_KEY: process.env.OPEN_METEO_API_KEY,
    FEATURE_REPORTES: process.env.FEATURE_REPORTES ?? 'true',
    FEATURE_NOTA: process.env.FEATURE_NOTA ?? 'false',
  };
}

async function leerCuerpoNode(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    chunks.push(buf);
    if (total > 8192) break;
  }
  return Buffer.concat(chunks);
}

async function enviarRespuestaWeb(webRes: Response, nodeRes: ServerResponse): Promise<void> {
  nodeRes.statusCode = webRes.status;
  webRes.headers.forEach((val, key) => {
    nodeRes.setHeader(key, val);
  });
  const buf = Buffer.from(await webRes.arrayBuffer());
  nodeRes.end(buf);
}

const PUERTO = Number(process.env.PORT ?? 4173);
const DIST_DIR = resolve('dist');
const envLocal = crearEnvLocal(PUERTO);

const server = createServer(async (req, res) => {
  try {
    const host = req.headers.host ?? `localhost:${PUERTO}`;
    const urlStr = `http://${host}${req.url ?? '/'}`;
    const urlObj = new URL(urlStr);

    if (urlObj.pathname.startsWith('/api/')) {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }
      const bodyBuf = await leerCuerpoNode(req);
      const webReq = new Request(urlStr, {
        method: req.method,
        headers,
        body: bodyBuf ? bodyBuf.toString('utf-8') : undefined,
      });
      const apiRes = await manejarPeticionApi(
        webReq,
        envLocal,
        req.socket.remoteAddress ?? '127.0.0.1'
      );
      if (apiRes) {
        await enviarRespuestaWeb(apiRes, res);
        return;
      }
    }

    // Servir estáticos compilados en dist/ con cabeceras estrictas (CSP real)
    const relPath = urlObj.pathname === '/' ? 'index.html' : urlObj.pathname.replace(/^\/+/, '');
    const limpio = normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    let archivo = join(DIST_DIR, limpio);

    if (!archivo.startsWith(DIST_DIR) || !existsSync(archivo) || statSync(archivo).isDirectory()) {
      archivo = join(DIST_DIR, 'index.html');
    }

    const ext = extname(archivo).toLowerCase();
    const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
    const contenido = readFileSync(archivo);

    const secHeaders = cabecerasSeguridad(false);
    for (const [k, v] of Object.entries(secHeaders)) {
      res.setHeader(k, v);
    }
    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Cache-Control',
      ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable'
    );
    res.statusCode = 200;
    res.end(contenido);
  } catch (err) {
    console.error('Error en servidor local:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ codigo: 'ERROR_SERVIDOR', mensaje: 'Error interno.' }));
  }
});

server.listen(PUERTO, '127.0.0.1', () => {
  console.log(`Piura Lluvias escuchando en http://localhost:${PUERTO}`);
});
