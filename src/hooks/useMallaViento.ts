import { useCallback, useEffect, useState } from 'react';
import type { MallaVientoPayload } from '../../shared/tipos.ts';

const INTERVALO_POLL_MALLA_MS = 15 * 60 * 1000;

/**
 * Carga una sola vez la malla 2D de 48 nodos (700 hPa) para todo el Perú
 * y la refresca pasivamente cada 15 minutos. Cero peticiones al arrastrar o hacer zoom.
 */
export function useMallaViento() {
  const [datos, setDatos] = useState<MallaVientoPayload | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetch('/api/malla-viento', {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as MallaVientoPayload;
      setDatos(json);
      setError(
        json.contrato.estado === 'ERROR'
          ? (json.contrato.mensaje ?? 'Malla de viento no disponible.')
          : null
      );
    } catch {
      setError('No se pudo cargar la malla nacional de viento en altura.');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
    const id = window.setInterval(() => {
      if (!document.hidden) {
        void cargar();
      }
    }, INTERVALO_POLL_MALLA_MS);
    return () => window.clearInterval(id);
  }, [cargar]);

  return {
    datos,
    cargando,
    error,
    reintentar: cargar,
  };
}
