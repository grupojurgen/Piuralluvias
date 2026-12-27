/**
 * Acelerador de refrescos hacia proveedores externos (anti "denegación de cartera").
 *
 * Garantiza que, sin importar cuántas peticiones lleguen, una misma fuente externa
 * no sea consultada desde el camino de petición más de una vez por ventana.
 * El cron programado no pasa por aquí: es el único que refresca de forma regular.
 */
const ultimosIntentos = new Map<string, number>();

export function puedeIntentarRefresco(clave: string, cooldownMs: number, ahoraMs = Date.now()): boolean {
  const previo = ultimosIntentos.get(clave);
  if (previo !== undefined && ahoraMs - previo < cooldownMs) {
    return false;
  }
  ultimosIntentos.set(clave, ahoraMs);
  return true;
}

/** Solo para pruebas. */
export function reiniciarAcelerador(): void {
  ultimosIntentos.clear();
}
