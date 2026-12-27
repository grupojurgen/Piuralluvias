import { Pause, Play } from 'lucide-react';
import { formatearHoraCortaLT, formatearHoraDual } from '../../shared/geo.ts';

interface LineaTiempoProps {
  fuenteActiva: 'radar' | 'satelite_ir';
  etiquetaFuente: string;
  tiemposUtc: string[];
  indiceActual: number;
  reproduciendo: boolean;
  onCambiarIndice: (idx: number) => void;
  onToggleReproducir: () => void;
}

export function LineaTiempo({
  fuenteActiva,
  etiquetaFuente,
  tiemposUtc,
  indiceActual,
  reproduciendo,
  onCambiarIndice,
  onToggleReproducir,
}: LineaTiempoProps) {
  if (tiemposUtc.length === 0) return null;

  const seguroIdx = Math.min(Math.max(indiceActual, 0), tiemposUtc.length - 1);
  const horaActual = tiemposUtc[seguroIdx] ?? null;

  return (
    <div
      className="flex items-center gap-3 rounded-xl border border-borde bg-superficie/95 px-3 py-2 shadow-xl backdrop-blur"
      aria-label="Línea de tiempo de cuadros observados"
    >
      <button
        type="button"
        onClick={onToggleReproducir}
        aria-label={reproduciendo ? 'Pausar animación' : 'Reproducir animación de cuadros pasados'}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-acento text-fondo hover:brightness-110 transition"
      >
        {reproduciendo ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate font-medium text-texto">
            {etiquetaFuente}{' '}
            <span className="text-texto2">
              ({fuenteActiva === 'radar' ? 'hora de generación' : 'observado pasado'})
            </span>
          </span>
          <span className="shrink-0 font-mono font-semibold text-acento tabular-nums">
            {formatearHoraCortaLT(horaActual)}
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(tiemposUtc.length - 1, 0)}
          value={seguroIdx}
          onChange={(e) => onCambiarIndice(Number(e.target.value))}
          aria-label="Seleccionar cuadro temporal observado"
          className="mt-1 w-full accent-[#38BDF8]"
        />

        <div className="flex items-center justify-between font-mono text-[10px] text-texto2 tabular-nums">
          <span>{formatearHoraDual(horaActual)}</span>
          <span>
            Cuadro {seguroIdx + 1}/{tiemposUtc.length} · Solo pasado
          </span>
        </div>
      </div>
    </div>
  );
}
