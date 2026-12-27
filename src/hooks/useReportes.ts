import { useCallback, useEffect, useState } from 'react';
import type { CategoriaReporte, ReportesListaPayload } from '../../shared/tipos.ts';

const INTERVALO_REPORTES_MS = 45 * 1000;

export interface EnvioReporteInput {
  categoria: CategoriaReporte;
  lat: number;
  lon: number;
  nota?: string;
  turnstileToken?: string;
}

export function useReportes() {
  const [datos, setDatos] = useState<ReportesListaPayload | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch('/api/reportes', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as ReportesListaPayload;
      setDatos(json);
      setError(null);
    } catch {
      setError('No se pudieron cargar los reportes ciudadanos.');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
    const id = setInterval(() => void cargar(), INTERVALO_REPORTES_MS);
    return () => clearInterval(id);
  }, [cargar]);

  const crearReporte = useCallback(
    async (
      input: EnvioReporteInput
    ): Promise<{ ok: true } | { ok: false; status: number; mensaje: string }> => {
      const payload: Record<string, unknown> = {
        categoria: input.categoria,
        lat: input.lat,
        lon: input.lon,
      };
      if (input.nota && input.nota.trim().length > 0) {
        payload.nota = input.nota.trim();
      }
      if (input.turnstileToken) {
        payload.turnstileToken = input.turnstileToken;
      }

      const res = await fetch('/api/reportes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        let mensaje = 'No se pudo publicar el reporte.';
        try {
          const errBody = (await res.json()) as { mensaje?: string };
          if (errBody.mensaje) mensaje = errBody.mensaje;
        } catch {
          // conservar mensaje genérico
        }
        return { ok: false, status: res.status, mensaje };
      }

      await cargar();
      return { ok: true };
    },
    [cargar]
  );

  const confirmarReporte = useCallback(
    async (
      id: string,
      turnstileToken?: string
    ): Promise<{ ok: true; confirmaciones: number } | { ok: false; mensaje: string }> => {
      const res = await fetch(`/api/reportes/${encodeURIComponent(id)}/confirmar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(turnstileToken ? { turnstileToken } : {}),
      });

      if (!res.ok) {
        let mensaje = 'No se pudo confirmar este reporte.';
        try {
          const errBody = (await res.json()) as { mensaje?: string };
          if (errBody.mensaje) mensaje = errBody.mensaje;
        } catch {
          // ignorar
        }
        return { ok: false, mensaje };
      }

      const json = (await res.json()) as { confirmaciones: number };
      await cargar();
      return { ok: true, confirmaciones: json.confirmaciones };
    },
    [cargar]
  );

  return {
    datos,
    cargando,
    error,
    reintentar: cargar,
    crearReporte,
    confirmarReporte,
  };
}
