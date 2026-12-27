import type { KvStore } from './lib/kv.ts';

export interface ServerEnv {
  METEO_KV: KvStore;
  /**
   * Solo el valor exacto `development` habilita el modo degradado local
   * (almacén en memoria, Turnstile opcional). Cualquier otro valor, o su
   * ausencia, se trata como PRODUCCIÓN y falla cerrado.
   */
  APP_ENV?: string;
  APP_ORIGIN?: string;
  TURNSTILE_SECRET_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  IP_HASH_SECRET?: string;
  OPEN_METEO_API_KEY?: string;
  FEATURE_REPORTES?: string;
  FEATURE_NOTA?: string;
}

export function esVerdadero(valor: string | undefined, defecto: boolean): boolean {
  if (valor === undefined || valor === '') return defecto;
  return valor.toLowerCase() === 'true' || valor === '1';
}

export function esDesarrollo(env: ServerEnv): boolean {
  return env.APP_ENV === 'development';
}

function noVacio(valor: string | undefined): valor is string {
  return typeof valor === 'string' && valor.trim().length > 0;
}

function origenValido(valor: string | undefined): boolean {
  if (!noVacio(valor)) return false;
  try {
    const url = new URL(valor);
    return url.protocol === 'https:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function supabaseLecturaConfigurada(env: ServerEnv): boolean {
  return noVacio(env.SUPABASE_URL) && noVacio(env.SUPABASE_ANON_KEY);
}

export interface EstadoConfigEscritura {
  /** true si el servidor puede aceptar escrituras de forma segura. */
  listo: boolean;
  modo: 'supabase' | 'local_memoria' | 'no_configurado';
  turnstileRequerido: boolean;
  /** Nombres de variables faltantes. Solo para logs del servidor, nunca para el cliente. */
  faltantes: string[];
}

/**
 * Evalúa si las escrituras (reportes y confirmaciones) pueden habilitarse.
 * En producción exige TODAS las piezas de seguridad; si falta alguna, falla cerrado.
 */
export function evaluarConfigEscritura(env: ServerEnv): EstadoConfigEscritura {
  const supabaseOk =
    noVacio(env.SUPABASE_URL) && noVacio(env.SUPABASE_ANON_KEY) && noVacio(env.SUPABASE_SERVICE_ROLE_KEY);
  const turnstileOk = noVacio(env.TURNSTILE_SECRET_KEY);
  const ipSecretOk = noVacio(env.IP_HASH_SECRET) && env.IP_HASH_SECRET.trim().length >= 32;

  if (esDesarrollo(env)) {
    return {
      listo: true,
      modo: supabaseOk ? 'supabase' : 'local_memoria',
      turnstileRequerido: turnstileOk,
      faltantes: [],
    };
  }

  const faltantes: string[] = [];
  if (!noVacio(env.SUPABASE_URL)) faltantes.push('SUPABASE_URL');
  if (!noVacio(env.SUPABASE_ANON_KEY)) faltantes.push('SUPABASE_ANON_KEY');
  if (!noVacio(env.SUPABASE_SERVICE_ROLE_KEY)) faltantes.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!turnstileOk) faltantes.push('TURNSTILE_SECRET_KEY');
  if (!ipSecretOk) faltantes.push('IP_HASH_SECRET(>=32)');
  if (!origenValido(env.APP_ORIGIN)) faltantes.push('APP_ORIGIN');

  const listo = faltantes.length === 0;
  return {
    listo,
    modo: listo ? 'supabase' : 'no_configurado',
    turnstileRequerido: true,
    faltantes,
  };
}
