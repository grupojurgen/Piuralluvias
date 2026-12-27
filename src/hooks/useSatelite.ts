import { useCallback, useEffect, useState } from 'react';
import type { SatelitePayload } from '../../shared/tipos.ts';

const INTERVALO_SATELITE_MS = 10 * 60 * 1000;

export function useSatelite() {
  const [datos, setDatos] = useState<SatelitePayload | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async (forzar = false) => {
    if (forzar) setCargando(true);
    try {
      const res = await fetch('/api/satelite', { cache: forzar ? 'no-cache' : 'default' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as SatelitePayload;
      setDatos(json);
      setError(json.contrato.estado === 'ERROR' ? (json.contrato.mensaje ?? 'Error de satélite') : null);
    } catch {
      setError('No se pudo consultar NASA GIBS.');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(false);
    const id = setInterval(() => void cargar(false), INTERVALO_SATELITE_MS);
    return () => clearInterval(id);
  }, [cargar]);

  return { datos, cargando, error, reintentar: () => cargar(true) };
}
