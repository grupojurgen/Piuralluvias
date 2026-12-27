import type { ServerEnv } from './env.ts';
import { registrarEvento } from './lib/log.ts';
import { refrescarRainViewer } from './rutas/radar.ts';
import { refrescarSatelite } from './rutas/satelite.ts';
import { refrescarOpenMeteoAuxiliar, refrescarOpenMeteoPrincipal } from './rutas/snapshot.ts';

/**
 * Ejecuta la ingesta programada en Cloudflare Workers Cron Triggers (SPEC §1.1).
 * El consumo de cuotas externas depende del cron, nunca del número de visitantes.
 */
export async function ejecutarCron(cronExpr: string, env: ServerEnv): Promise<void> {
  registrarEvento('info', 'cron_inicio', { cron: cronExpr });

  const tareas: Promise<unknown>[] = [];

  if (cronExpr === '*/5 * * * *') {
    tareas.push(refrescarRainViewer(env.METEO_KV));
  } else if (cronExpr === '*/10 * * * *') {
    tareas.push(refrescarOpenMeteoPrincipal(env.METEO_KV, env.OPEN_METEO_API_KEY));
    tareas.push(refrescarSatelite(env.METEO_KV));
  } else if (cronExpr === '*/30 * * * *') {
    tareas.push(refrescarOpenMeteoAuxiliar(env.METEO_KV, env.OPEN_METEO_API_KEY));
  } else {
    // Refresco completo de respaldo
    tareas.push(refrescarRainViewer(env.METEO_KV));
    tareas.push(refrescarOpenMeteoPrincipal(env.METEO_KV, env.OPEN_METEO_API_KEY));
    tareas.push(refrescarSatelite(env.METEO_KV));
    tareas.push(refrescarOpenMeteoAuxiliar(env.METEO_KV, env.OPEN_METEO_API_KEY));
  }

  const resultados = await Promise.allSettled(tareas);
  const fallos = resultados.filter((r) => r.status === 'rejected').length;
  registrarEvento(fallos > 0 ? 'warn' : 'info', 'cron_fin', {
    cron: cronExpr,
    total: resultados.length,
    fallos,
  });
}
