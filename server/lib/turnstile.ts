import { z } from 'zod';
import { decodificarJson, fetchSeguro } from './fetch-seguro.js';

const siteverifySchema = z.object({
  success: z.boolean(),
  hostname: z.string().optional(),
  action: z.string().optional(),
  'error-codes': z.array(z.string()).optional(),
});

export interface ResultadoTurnstile {
  valido: boolean;
  modoDegradado: boolean;
  motivo?: string;
}

/**
 * Verifica un token de Cloudflare Turnstile en el servidor (SPEC §4.5).
 *
 * FALLA CERRADO: sin secreto configurado se rechaza, salvo que el llamador
 * indique explícitamente desarrollo local (`permitirSinSecreto`).
 * Exige coincidencia exacta de hostname y acción cuando se esperan.
 */
export async function verificarTurnstile(opciones: {
  secretKey?: string;
  token?: string;
  remoteIp: string;
  hostnameEsperado?: string;
  accionEsperada?: string;
  permitirSinSecreto: boolean;
}): Promise<ResultadoTurnstile> {
  const { secretKey, token, remoteIp, hostnameEsperado, accionEsperada, permitirSinSecreto } = opciones;

  if (!secretKey || secretKey.trim().length === 0) {
    if (permitirSinSecreto) {
      return { valido: true, modoDegradado: true, motivo: 'Turnstile no configurado (desarrollo local).' };
    }
    return { valido: false, modoDegradado: false, motivo: 'La verificación antispam no está configurada.' };
  }

  if (!token || token.trim().length === 0) {
    return { valido: false, modoDegradado: false, motivo: 'Falta la verificación antispam.' };
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', secretKey);
    form.set('response', token);
    form.set('remoteip', remoteIp);

    const res = await fetchSeguro(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      },
      { timeoutMs: 5000 }
    );

    if (res.status !== 200) {
      return { valido: false, modoDegradado: false, motivo: 'El servicio antispam no respondió correctamente.' };
    }

    const parsed = siteverifySchema.safeParse(decodificarJson(res.bytes));
    if (!parsed.success || !parsed.data.success) {
      return { valido: false, modoDegradado: false, motivo: 'Verificación antispam rechazada o expirada.' };
    }

    if (hostnameEsperado && (parsed.data.hostname ?? '').toLowerCase() !== hostnameEsperado.toLowerCase()) {
      return { valido: false, modoDegradado: false, motivo: 'La verificación antispam no corresponde a este sitio.' };
    }

    if (accionEsperada && parsed.data.action !== accionEsperada) {
      return { valido: false, modoDegradado: false, motivo: 'La verificación antispam no corresponde a esta acción.' };
    }

    return { valido: true, modoDegradado: false };
  } catch {
    return { valido: false, modoDegradado: false, motivo: 'No se pudo contactar al servicio antispam.' };
  }
}
