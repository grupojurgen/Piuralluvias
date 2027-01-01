import { useCallback, useState } from 'react';
import { dentroDePeru, dentroDeRadioOperativo } from '../../shared/geo.ts';
import { ciudadMasCercana } from '../lib/distritos.ts';

export type CodigoErrorGeo =
  | 'PERMISO_DENEGADO'
  | 'NO_SOPORTADO'
  | 'TIEMPO_AGOTADO'
  | 'FUERA_DE_PERU'
  | null;

export interface UbicacionUsuario {
  lat: number;
  lon: number;
  precision_m: number | null;
  dentro_piura: boolean;
  dentro_peru: boolean;
  /** Compatible con consumidores existentes: true en cualquier punto válido del Perú. */
  dentro_area: boolean;
  origen: 'gps' | 'manual';
  etiqueta: string;
}

/**
 * Geolocalización compatible con Safari iOS, Android y escritorio para todo el Perú.
 * IMPORTANTE (Safari iOS): `navigator.geolocation.getCurrentPosition` se invoca de forma
 * estrictamente síncrona dentro del handler de clic del usuario, sin promesas previas.
 */
export function useGeolocalizacion() {
  const [ubicacion, setUbicacion] = useState<UbicacionUsuario | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codigoError, setCodigoError] = useState<CodigoErrorGeo>(null);

  const solicitar = useCallback((onUbicado?: (u: UbicacionUsuario) => void) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setCodigoError('NO_SOPORTADO');
      setError('Tu navegador no permite detectar ubicación por GPS. Elige tu ciudad o distrito.');
      return;
    }

    setCargando(true);
    setError(null);
    setCodigoError(null);

    // Invocación directa y síncrona en el evento de usuario (obligatorio en Safari iOS)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const enPeru = dentroDePeru(lat, lon);
        const enPiura = dentroDeRadioOperativo(lat, lon);
        const cercana = ciudadMasCercana(lat, lon);

        const etiqueta = !enPeru
          ? 'Ubicación fuera del Perú'
          : cercana.distanciaKm <= 35
            ? `Tu ubicación GPS · ${cercana.opcion.nombre}`
            : `Tu ubicación GPS (${lat.toFixed(3)}, ${lon.toFixed(3)})`;

        const nueva: UbicacionUsuario = {
          lat,
          lon,
          precision_m: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
          dentro_piura: enPiura,
          dentro_peru: enPeru,
          dentro_area: enPeru,
          origen: 'gps',
          etiqueta,
        };

        setUbicacion(nueva);
        setCargando(false);

        if (!enPeru) {
          setCodigoError('FUERA_DE_PERU');
          setError('Tu GPS detectó una ubicación fuera del Perú. Elige una ciudad peruana en la lista.');
          return;
        }

        setCodigoError(null);
        setError(null);
        onUbicado?.(nueva);
      },
      (err) => {
        setCargando(false);
        if (err.code === 1 /* PERMISSION_DENIED */) {
          setCodigoError('PERMISO_DENEGADO');
          setError(
            'Permiso de ubicación bloqueado. En iPhone (Safari): Ajustes → Privacidad y seguridad → Localización → Sitios web de Safari → Al usar.'
          );
        } else {
          setCodigoError('TIEMPO_AGOTADO');
          setError(
            'No se pudo obtener señal GPS a tiempo. En iPhone verifica Ajustes → Privacidad → Localización → Safari, o elige tu ciudad.'
          );
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  }, []);

  const fijarUbicacionManual = useCallback((lat: number, lon: number, etiqueta: string) => {
    const enPeru = dentroDePeru(lat, lon);
    const enPiura = dentroDeRadioOperativo(lat, lon);
    setCodigoError(enPeru ? null : 'FUERA_DE_PERU');
    setError(enPeru ? null : 'El punto seleccionado está fuera del territorio del Perú.');
    setUbicacion({
      lat,
      lon,
      precision_m: null,
      dentro_piura: enPiura,
      dentro_peru: enPeru,
      dentro_area: enPeru,
      origen: 'manual',
      etiqueta,
    });
  }, []);

  const limpiarUbicacion = useCallback(() => {
    setUbicacion(null);
    setError(null);
    setCodigoError(null);
  }, []);

  const cerrarAvisoError = useCallback(() => {
    setError(null);
    setCodigoError(null);
  }, []);

  return {
    ubicacion,
    cargando,
    error,
    codigoError,
    solicitar,
    fijarUbicacionManual,
    limpiarUbicacion,
    cerrarAvisoError,
  };
}
