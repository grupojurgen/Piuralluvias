type NivelLog = 'info' | 'warn' | 'error';

/**
 * Logger estructurado sin PII ni secretos (SPEC §4.3 vector #10).
 * Nunca recibe direcciones IP, tokens ni cuerpos de usuario.
 */
export function registrarEvento(
  nivel: NivelLog,
  evento: string,
  meta: Record<string, string | number | boolean | null> = {}
): void {
  const linea = JSON.stringify({
    ts: new Date().toISOString(),
    nivel,
    evento,
    ...meta,
  });

  if (nivel === 'error') {
    console.error(linea);
  } else if (nivel === 'warn') {
    console.warn(linea);
  } else {
    console.log(linea);
  }
}
