import type { IncomingMessage, ServerResponse } from 'node:http';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import type { ServerEnv } from './server/env.ts';
import { manejarPeticionApi } from './server/index.ts';
import { KvMemoria } from './server/lib/kv.ts';

function apiDevMiddleware(): Plugin {
  const kv = new KvMemoria();

  return {
    name: 'piura-lluvias-api-middleware',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (!req.url?.startsWith('/api/')) {
          next();
          return;
        }

        const host = req.headers.host ?? 'localhost:5173';
        const urlStr = `http://${host}${req.url}`;
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (typeof v === 'string') headers.set(k, v);
          else if (Array.isArray(v)) headers.set(k, v.join(', '));
        }

        let body: string | undefined;
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          body = Buffer.concat(chunks).toString('utf-8');
        }

        const env: ServerEnv = {
          METEO_KV: kv,
          APP_ENV: process.env.APP_ENV ?? 'development',
          APP_ORIGIN: process.env.APP_ORIGIN ?? `http://${host}`,
          TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
          SUPABASE_URL: process.env.SUPABASE_URL,
          SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
          SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
          IP_HASH_SECRET: process.env.IP_HASH_SECRET,
          OPEN_METEO_API_KEY: process.env.OPEN_METEO_API_KEY,
          FEATURE_REPORTES: process.env.FEATURE_REPORTES ?? 'true',
          FEATURE_NOTA: process.env.FEATURE_NOTA ?? 'false',
        };

        const webReq = new Request(urlStr, {
          method: req.method,
          headers,
          body,
        });

        const webRes = await manejarPeticionApi(
          webReq,
          env,
          req.socket.remoteAddress ?? '127.0.0.1'
        );

        if (!webRes) {
          next();
          return;
        }

        res.statusCode = webRes.status;
        webRes.headers.forEach((val, key) => {
          res.setHeader(key, val);
        });
        const buf = Buffer.from(await webRes.arrayBuffer());
        res.end(buf);
      });
    },
  };
}

function geojsonPlugin(): Plugin {
  return {
    name: 'geojson-json-loader',
    transform(code, id) {
      if (id.endsWith('.geojson')) {
        return { code: `export default ${code};`, map: null };
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [geojsonPlugin(), react(), apiDevMiddleware()],
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          maplibre: ['maplibre-gl'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});
