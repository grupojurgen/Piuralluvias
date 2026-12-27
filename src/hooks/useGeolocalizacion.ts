import { useCallback, useState } from 'react';
import { dentroDeRadioOperativo } from '../../shared/geo.ts';

export interface UbicacionUsuario {
  lat: number;
  lon: number;
  precision_m: number | null;
  dentro_area: boolean;
  origen: 'gps' | 'manual';
  etiqueta: string;
}

/**
 * Geolocalización opcional iniciada solo por el usuario (SPEC §2.4), con respaldo
 * manual inmediato por distrito o toque en el mapa cuando una PC geolocaliza su IP en Lima.
 * Se calcula únicamente en el navegador y jamás se envía al servidor para estimar llegada de lluvia.
 */
export function useGeolocalizacion() {
  const [ubicacion, setUbicacion] = useState<UbicacionUsuario | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const solicitar = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Tu navegador no permite detectar ubicación automática. Elige tu distrito o marca un punto en el mapa.');
      return;
    }

    setCargando(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const dentro = dentroDeRadioOperativo(lat, lon);
        setUbicacion({
          lat,
          lon,
          precision_m: Math.round(pos.coords.accuracy),
          dentro_area: dentro,
          origen: 'gps',
          etiqueta: dentro ? 'Tu ubicación GPS' : 'Ubicación detectada fuera de Piura',
        });
        setCargando(false);
      },
      (err) => {
        setCargando(false);
        if (err.code === err.PERMISSION_DENIED) {
          setError('Permiso de ubicación no concedido. Puedes elegir tu distrito o tocar el mapa.');
        } else {
          setError('No se pudo detectar tu ubicación automática. Elige tu distrito o toca el mapa.');
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 60000,
      }
    );
  }, []);

  const fijarUbicacionManual = useCallback((lat: number, lon: number, etiqueta: string) => {
    const dentro = dentroDeRadioOperativo(lat, lon);
    setError(dentro ? null : 'El punto elegido está fuera del radio de 100 km de Piura.');
    setUbicacion({
      lat,
      lon,
      precision_m: null,
      dentro_area: dentro,
      origen: 'manual',
      etiqueta,
    });
  }, []);

  const limpiarUbicacion = useCallback(() => {
    setUbicacion(null);
    setError(null);
  }, []);

  return {
    ubicacion,
    cargando,
    error,
    solicitar,
    fijarUbicacionManual,
    limpiarUbicacion,
  };
}
