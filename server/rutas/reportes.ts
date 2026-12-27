import { crearReporteSchema } from '../../shared/esquemas.ts';
import { cuencaMasCercana, redondearCoord3 } from '../../shared/geo.ts';
import type { ReportesListaPayload } from '../../shared/tipos.ts';
import { CUENCAS_GEOJSON } from '../datos-estaticos.ts';
import {
  esDesarrollo,
  esVerdadero,
  evaluarConfigEscritura,
  supabaseLecturaConfigurada,
  type ServerEnv,
} from '../env.ts';
import { respuestaError, respuestaJson } from '../lib/cabeceras.ts';
import { registrarEvento } from '../lib/log.ts';
import { calcularOrigenHash, leerJsonSeguro, validarOrigenPeticion } from '../lib/origen.ts';
import {
  crearReporteMemoria,
  crearReporteSupabase,
  ErrorRepositorioReportes,
  listarReportesMemoria,
  listarReportesSupabase,
} from '../lib/supabase.ts';
import { verificarTurnstile } from '../lib/turnstile.ts';

export const MOTIVO_NO_CONFIGURADO =
  'Los reportes ciudadanos aún no están habilitados en este sitio. Puedes seguir consultando el mapa y las zonas de riesgo.';

/**
 * Comprobaciones comunes a toda escritura. Devuelve una respuesta de error
 * si algo impide escribir de forma segura (falla cerrado), o null si se puede seguir.
 */
export function precondicionesEscritura(
  request: Request,
  env: ServerEnv,
  esHttps: boolean,
  ipCliente: string | null
): { error: Response } | { error: null; ip: string } {
  if (!esVerdadero(env.FEATURE_REPORTES, true)) {
    return {
      error: respuestaError(
        'REPORTES_DESACTIVADOS',
        'El envío de reportes está pausado temporalmente por el equipo operador.',
        503,
        esHttps
      ),
    };
  }

  const config = evaluarConfigEscritura(env);
  if (!config.listo) {
    registrarEvento('error', 'escritura_bloqueada_config_incompleta', { faltantes: config.faltantes.join(',') });
    return { error: respuestaError('SERVICIO_NO_CONFIGURADO', MOTIVO_NO_CONFIGURADO, 503, esHttps) };
  }

  if (!validarOrigenPeticion(request, env.APP_ORIGIN)) {
    return { error: respuestaError('ORIGEN_NO_PERMITIDO', 'Origen de solicitud no autorizado.', 403, esHttps) };
  }

  const ip = ipCliente ?? (esDesarrollo(env) ? '127.0.0.1' : null);
  if (!ip) {
    registrarEvento('error', 'escritura_sin_ip_confiable', {});
    return { error: respuestaError('ORIGEN_NO_IDENTIFICABLE', 'No se pudo validar la solicitud.', 403, esHttps) };
  }

  return { error: null, ip };
}

export async function manejarListarReportes(env: ServerEnv, esHttps: boolean): Promise<Response> {
  const config = evaluarConfigEscritura(env);
  const reportesHabilitados = esVerdadero(env.FEATURE_REPORTES, true) && config.listo;
  const leerDeSupabase = supabaseLecturaConfigurada(env);

  try {
    const reportes = leerDeSupabase
      ? await listarReportesSupabase({ url: env.SUPABASE_URL!, anonKey: env.SUPABASE_ANON_KEY! })
      : config.modo === 'local_memoria'
        ? listarReportesMemoria()
        : [];

    const payload: ReportesListaPayload = {
      reportes,
      hora_consulta_utc: new Date().toISOString(),
      modo: config.modo,
      reportes_habilitados: reportesHabilitados,
      motivo_no_disponible: reportesHabilitados
        ? null
        : !esVerdadero(env.FEATURE_REPORTES, true)
          ? 'El envío de reportes está pausado temporalmente por el equipo operador.'
          : MOTIVO_NO_CONFIGURADO,
      nota_habilitada: esVerdadero(env.FEATURE_NOTA, false),
      turnstile_requerido: config.turnstileRequerido,
    };

    return respuestaJson(payload, 200, { cacheControl: 'public, max-age=30', esHttps });
  } catch (err) {
    registrarEvento('error', 'reportes_lectura_error', {
      motivo: err instanceof Error ? err.name : 'desconocido',
    });
    return respuestaError('ERROR_LECTURA_REPORTES', 'No se pudieron obtener los reportes vigentes.', 502, esHttps);
  }
}

export async function manejarCrearReporte(
  request: Request,
  env: ServerEnv,
  esHttps: boolean,
  ipCliente: string | null
): Promise<Response> {
  // Orden (SPEC §4.5): configuración → origen → tamaño → Zod → Turnstile → hash → BD (cuota + inserción)
  const pre = precondicionesEscritura(request, env, esHttps, ipCliente);
  if (pre.error) return pre.error;

  const cuerpo = await leerJsonSeguro(request);
  if (!cuerpo.ok) {
    return respuestaError(cuerpo.codigo, cuerpo.mensaje, cuerpo.status, esHttps);
  }

  const parsed = crearReporteSchema.safeParse(cuerpo.data);
  if (!parsed.success) {
    return respuestaError(
      'DATOS_INVALIDOS',
      parsed.error.issues[0]?.message ?? 'Los datos del reporte no son válidos.',
      400,
      esHttps
    );
  }

  const notaFinal = esVerdadero(env.FEATURE_NOTA, false) ? (parsed.data.nota ?? null) : null;

  const turnstile = await verificarTurnstile({
    secretKey: env.TURNSTILE_SECRET_KEY,
    token: parsed.data.turnstileToken,
    remoteIp: pre.ip,
    hostnameEsperado: env.APP_ORIGIN ? new URL(env.APP_ORIGIN).hostname : undefined,
    accionEsperada: 'crear_reporte',
    permitirSinSecreto: esDesarrollo(env),
  });

  if (!turnstile.valido) {
    return respuestaError('TURNSTILE_RECHAZADO', turnstile.motivo ?? 'Verificación antispam fallida.', 403, esHttps);
  }

  const origenHash = await calcularOrigenHash(pre.ip, env.IP_HASH_SECRET);
  const latRed = redondearCoord3(parsed.data.lat);
  const lonRed = redondearCoord3(parsed.data.lon);
  const cuencaId = cuencaMasCercana(latRed, lonRed, CUENCAS_GEOJSON.features);
  const config = evaluarConfigEscritura(env);

  try {
    if (config.modo === 'supabase') {
      const id = await crearReporteSupabase(
        { url: env.SUPABASE_URL!, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY! },
        { categoria: parsed.data.categoria, lat: latRed, lon: lonRed, cuencaId, nota: notaFinal, origenHash }
      );
      registrarEvento('info', 'reporte_creado', { modo: 'supabase', categoria: parsed.data.categoria });
      return respuestaJson({ id, cuenca_id: cuencaId, modo: 'supabase' }, 201, { cacheControl: 'no-store', esHttps });
    }

    // Solo alcanzable con APP_ENV=development (evaluarConfigEscritura lo garantiza).
    const creado = crearReporteMemoria({
      categoria: parsed.data.categoria,
      lat: latRed,
      lon: lonRed,
      cuencaId,
      nota: notaFinal,
      origenHash,
    });
    registrarEvento('info', 'reporte_creado', { modo: 'local_memoria', categoria: parsed.data.categoria });
    return respuestaJson(
      { id: creado.id, cuenca_id: cuencaId, modo: 'local_memoria', turnstile_degradado: turnstile.modoDegradado },
      201,
      { cacheControl: 'no-store', esHttps }
    );
  } catch (err) {
    if (err instanceof ErrorRepositorioReportes) {
      return respuestaError(err.codigo, err.message, err.status, esHttps, err.status === 429 ? 600 : undefined);
    }
    registrarEvento('error', 'reporte_creacion_fallida', {});
    return respuestaError('ERROR_INTERNO', 'No se pudo procesar el reporte ciudadano.', 500, esHttps);
  }
}
