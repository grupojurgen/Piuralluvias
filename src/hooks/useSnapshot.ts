import { useCallback, useEffect, useState } from 'react';
import type { SnapshotPayload } from '../../shared/tipos.ts';

export interface EstadoHook<T> {
  datos: T | null;
  cargando: boolean;
  error: string | null;
  sinConexion: boolean;
  reintentar: () => Promise<void>;
}

const INTERVALO_POLL_MS = 2 * 60 * 1000; // 2 min

export function useSnapshot(): EstadoHook<SnapshotPayload> {
  const [datos, setDatos] = useState<SnapshotPayload | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sinConexion, setSinConexion] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const cargar = useCallback(async (forzar = false) => {
    setCargando((prev) => prev || forzar);
    try {
      const res = await fetch('/api/snapshot', { cache: forzar ? 'no-cache' : 'default' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as SnapshotPayload;
      setDatos(json);
      setError(json.contrato.estado === 'ERROR' ? (json.contrato.mensaje ?? 'Error en Open-Meteo') : null);
      setSinConexion(false);
    } catch {
      setError('Sin conexión con el servidor de datos meteorológicos.');
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSinConexion(true);
      }
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(false);
    const id = setInterval(() => void cargar(false), INTERVALO_POLL_MS);

    const onOnline = () => {
      setSinConexion(false);
      void cargar(false);
    };
    const onOffline = () => setSinConexion(true);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [cargar]);

  return {
    datos,
    cargando,
    error,
    sinConexion,
    reintentar: () => cargar(true),
  };
}
