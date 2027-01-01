import { Pause, Play } from 'lucide-react';
import { formatearHoraCortaLT, formatearHoraDual } from '../../shared/geo.ts';

interface LineaTiempoProps {
  fuenteActiva: 'radar' | 'satelite_ir';
  etiquetaFuente: string;
  tiemposUtc: string[];
  indiceActual: number;
  reproduciendo: boolean;
  velocidad: 1 | 2;
  onCambiarIndice: (idx: number) => void;
  onToggleReproducir: () => void;
  onToggleVelocidad: () => void;
}

export function LineaTiempo({
  etiquetaFuente,
  tiemposUtc,
  indiceActual,
  reproduciendo,
  velocidad,
  onCambiarIndice,
  onToggleReproducir,
  onToggleVelocidad,
}: LineaTiempoProps) {
  if (tiemposUtc.length === 0) return null;

  const seguroIdx = Math.min(Math.max(indiceActual, 0), tiemposUtc.length - 1);
  const horaActual = tiemposUtc[seguroIdx] ?? null;
  const esMasReciente = seguroIdx === tiemposUtc.length - 1;

  return (
    <div
      className="flex items-center gap-2 sm:gap-2.5 rounded-xl border border-borde bg-superficie/95 px-2.5 py-2 shadow-xl backdrop-blur"
      aria-label="Línea de tiempo de imágenes satelitales observadas"
    >
      <button
        type="button"
        onClick={onToggleReproducir}
        aria-label={reproduciendo ? 'Pausar animación de nubes' : 'Reproducir animación de nubes'}
        className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg bg-acento text-fondo hover:brightness-110 transition"
      >
        {reproduciendo ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1.5 text-[11px]">
          <span className="truncate font-medium text-texto">{etiquetaFuente}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleVelocidad}
              aria-label={`Cambiar velocidad de animación (actual ${velocidad}x)`}
              title="Cambiar velocidad de reproducción (1x / 2x)"
              className="rounded border border-borde bg-fondo px-1.5 py-0.5 font-mono text-[10px] font-bold text-texto hover:border-acento hover:text-acento transition tabular-nums"
            >
              {velocidad}x
            </button>
            <span className="font-mono font-semibold text-acento tabular-nums">
              {formatearHoraCortaLT(horaActual)}
            </span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(tiemposUtc.length - 1, 0)}
          value={seguroIdx}
          onChange={(e) => onCambiarIndice(Number(e.target.value))}
          aria-label="Seleccionar cuadro temporal observado"
          className="mt-1 block w-full accent-[#38BDF8] cursor-pointer"
        />

        <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px] text-texto2 tabular-nums">
          <span className="truncate">{formatearHoraDual(horaActual)}</span>
          <span className={`shrink-0 ${esMasReciente ? 'text-bajo font-semibold' : ''}`}>
            {seguroIdx + 1}/{tiemposUtc.length}
            {esMasReciente ? ' · Actual' : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
