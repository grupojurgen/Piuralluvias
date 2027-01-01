import { useCallback, useEffect, useRef, useState } from 'react';
import { consultaPuntoPeruSchema } from '../../shared/esquemas.ts';
import { redondearGrilla05 } from '../../shared/geo.ts';
import type { PuntoPeruPayload } from '../../shared/tipos.ts';

const CACHE_CLIENTE = new Map<string, { ts: number; data: PuntoPeruPayload }>();
const TTL_CACHE_CLIENTE_MS = 2 * 60 * 1000;

export function usePuntoPeru(coordenadas: { lat: number; lon: number } | null) {
  const [datos, setDatos] = useState<PuntoPeruPayload | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const lat = coordenadas?.lat ?? null;
  const lon = coordenadas?.lon ?? null;

  const consultar = useCallback(async (latNum: number, lonNum: number, forzar = false) => {
    const val = consultaPuntoPeruSchema.safeParse({ lat: latNum, lon: lonNum });
    if (!val.success) {
      setDatos(null);
      setError('Ubicación fuera del área cubierta en Perú.');
      return;
    }

    const clave = `${redondearGrilla05(latNum).toFixed(2)}:${redondearGrilla05(lonNum).toFixed(2)}`;
    const enCache = CACHE_CLIENTE.get(clave);
    if (!forzar && enCache && Date.now() - enCache.ts < TTL_CACHE_CLIENTE_MS) {
      setDatos(enCache.data);
      setError(null);
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setCargando(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/punto?lat=${encodeURIComponent(latNum.toFixed(4))}&lon=${encodeURIComponent(lonNum.toFixed(4))}`,
        {
          headers: { Accept: 'application/json' },
          signal: ctrl.signal,
        }
      );

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const json = (await res.json()) as PuntoPeruPayload;
      if (!ctrl.signal.aborted) {
        CACHE_CLIENTE.set(clave, { ts: Date.now(), data: json });
        setDatos(json);
        setError(json.contrato.estado === 'ERROR' ? (json.contrato.mensaje ?? 'Sin datos.') : null);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (!ctrl.signal.aborted) {
        setError('No se pudo consultar Open-Meteo para esta ubicación.');
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setCargando(false);
      }
    }
  }, []);

  useEffect(() => {
    if (lat === null || lon === null) {
      abortRef.current?.abort();
      setDatos(null);
      setCargando(false);
      setError(null);
      return;
    }
    void consultar(lat, lon, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [lat, lon, consultar]);

  const reintentar = useCallback(() => {
    if (lat !== null && lon !== null) {
      void consultar(lat, lon, true);
    }
  }, [lat, lon, consultar]);

  return {
    datos,
    cargando,
    error,
    reintentar,
  };
}
