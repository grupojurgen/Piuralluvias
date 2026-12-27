import { useCallback, useEffect, useState } from 'react';
import type { RadarPayload } from '../../shared/tipos.ts';

const INTERVALO_RADAR_MS = 5 * 60 * 1000;

export function useRadar() {
  const [datos, setDatos] = useState<RadarPayload | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async (forzar = false) => {
    if (forzar) setCargando(true);
    try {
      const res = await fetch('/api/radar', { cache: forzar ? 'no-cache' : 'default' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as RadarPayload;
      setDatos(json);
      setError(json.contrato.estado === 'ERROR' ? (json.contrato.mensaje ?? 'Error de radar') : null);
    } catch {
      setError('No se pudo consultar el radar RainViewer.');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(false);
    const id = setInterval(() => void cargar(false), INTERVALO_RADAR_MS);
    return () => clearInterval(id);
  }, [cargar]);

  return { datos, cargando, error, reintentar: () => cargar(true) };
}
