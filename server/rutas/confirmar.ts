import { confirmarReporteBodySchema, uuidParamSchema } from '../../shared/esquemas.js';
import { esDesarrollo, evaluarConfigEscritura, type ServerEnv } from '../env.js';
import { respuestaError, respuestaJson } from '../lib/cabeceras.js';
import { registrarEvento } from '../lib/log.js';
import { calcularOrigenHash, leerJsonSeguro } from '../lib/origen.js';
import {
  confirmarReporteMemoria,
  confirmarReporteSupabase,
  ErrorRepositorioReportes,
} from '../lib/supabase.js';
import { verificarTurnstile } from '../lib/turnstile.js';
import { precondicionesEscritura } from './reportes.js';

export async function manejarConfirmarReporte(
  request: Request,
  idParam: string,
  env: ServerEnv,
  esHttps: boolean,
  ipCliente: string | null
): Promise<Response> {
  const pre = precondicionesEscritura(request, env, esHttps, ipCliente);
  if (pre.error) return pre.error;

  const idParsed = uuidParamSchema.safeParse(idParam);
  if (!idParsed.success) {
    return respuestaError('ID_INVALIDO', 'Identificador de reporte inválido.', 400, esHttps);
  }

  const cuerpo = await leerJsonSeguro(request);
  if (!cuerpo.ok) {
    return respuestaError(cuerpo.codigo, cuerpo.mensaje, cuerpo.status, esHttps);
  }

  const bodyParsed = confirmarReporteBodySchema.safeParse(cuerpo.data);
  if (!bodyParsed.success) {
    return respuestaError('DATOS_INVALIDOS', 'Cuerpo de confirmación inválido.', 400, esHttps);
  }

  const turnstile = await verificarTurnstile({
    secretKey: env.TURNSTILE_SECRET_KEY,
    token: bodyParsed.data.turnstileToken,
    remoteIp: pre.ip,
    hostnameEsperado: env.APP_ORIGIN ? new URL(env.APP_ORIGIN).hostname : undefined,
    accionEsperada: 'confirmar_reporte',
    permitirSinSecreto: esDesarrollo(env),
  });

  if (!turnstile.valido) {
    return respuestaError('TURNSTILE_RECHAZADO', turnstile.motivo ?? 'Verificación antispam fallida.', 403, esHttps);
  }

  const origenHash = await calcularOrigenHash(pre.ip, env.IP_HASH_SECRET);
  const config = evaluarConfigEscritura(env);

  try {
    const confirmaciones =
      config.modo === 'supabase'
        ? await confirmarReporteSupabase(
            { url: env.SUPABASE_URL!, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY! },
            idParsed.data,
            origenHash
          )
        : confirmarReporteMemoria(idParsed.data, origenHash);

    registrarEvento('info', 'reporte_confirmado', { confirmaciones });
    return respuestaJson({ id: idParsed.data, confirmaciones }, 200, { cacheControl: 'no-store', esHttps });
  } catch (err) {
    if (err instanceof ErrorRepositorioReportes) {
      return respuestaError(err.codigo, err.message, err.status, esHttps, err.status === 429 ? 600 : undefined);
    }
    return respuestaError('ERROR_INTERNO', 'No se pudo confirmar el reporte.', 500, esHttps);
  }
}
