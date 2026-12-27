import { CloudRain, Layers, RefreshCw, WifiOff } from 'lucide-react';
import { calcularEdadMinutos, formatearHoraDual } from '../../shared/geo.ts';
import type { EstadoDato, RadarPayload, SatelitePayload, SnapshotPayload } from '../../shared/tipos.ts';

interface BarraSuperiorProps {
  snapshot: SnapshotPayload | null;
  radar: RadarPayload | null;
  satelite: SatelitePayload | null;
  cargando: boolean;
  sinConexion: boolean;
  onReintentarTodo: () => void;
  onToggleCapas: () => void;
  capasAbierto: boolean;
}

function claseChip(estado: EstadoDato | undefined): string {
  switch (estado) {
    case 'OK':
      return 'border-bajo/40 bg-bajo/10 text-bajo';
    case 'ANTIGUO':
      return 'border-moderado/40 bg-moderado/10 text-moderado';
    case 'SIN_COBERTURA':
      return 'border-alto/40 bg-alto/10 text-alto';
    case 'ERROR':
      return 'border-critico/40 bg-critico/10 text-critico';
    default:
      return 'border-sin-datos/40 bg-sin-datos/10 text-sin-datos';
  }
}

function etiquetaChip(estado: EstadoDato | undefined, edadMin: number | null): string {
  if (!estado) return 'Cargando';
  if (estado === 'OK') return 'Activo';
  if (estado === 'ANTIGUO') return edadMin !== null ? `Hace ${edadMin} min` : 'Antiguo';
  if (estado === 'SIN_COBERTURA') return 'Sin cobertura';
  if (estado === 'ERROR') return 'Sin señal';
  return 'Sin datos';
}

export function BarraSuperior({
  snapshot,
  radar,
  satelite,
  cargando,
  sinConexion,
  onReintentarTodo,
  onToggleCapas,
  capasAbierto,
}: BarraSuperiorProps) {
  const estModelo = snapshot?.contrato.estado;
  const estRadar = radar?.contrato.estado;
  const estSat = satelite?.contrato.estado;
  const horaDato = snapshot?.contrato.hora_dato_utc ?? null;
  const edadModelo = calcularEdadMinutos(snapshot?.contrato.hora_consulta_utc ?? null);

  return (
    <header className="safe-pt z-20 flex flex-wrap items-center justify-between gap-2 border-b border-borde bg-superficie px-3 py-2 lg:px-4">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-acento/15 border border-acento/30 text-acento">
          <CloudRain className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-sm font-bold tracking-tight text-texto sm:text-base">
              Piura Lluvias
            </h1>
            <span className="hidden rounded bg-fondo px-1.5 py-0.5 font-mono text-[10px] text-texto2 border border-borde sm:inline">
              Radio 100 km
            </span>
          </div>
          <p className="truncate font-mono text-[11px] text-texto2 tabular-nums">
            {horaDato ? `Actualizado: ${formatearHoraDual(horaDato)}` : 'Consultando datos reales...'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap justify-end">
        {sinConexion && (
          <span className="inline-flex items-center gap-1 rounded-full border border-critico/50 bg-critico/15 px-2 py-0.5 text-[11px] font-medium text-critico">
            <WifiOff className="h-3 w-3" aria-hidden="true" />
            Sin internet
          </span>
        )}

        <div className="hidden md:flex items-center gap-1.5" aria-label="Estado de fuentes meteorológicas">
          <span
            title="Estimación de lluvia y viento del modelo numérico Open-Meteo"
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${claseChip(estModelo)}`}
          >
            Pronóstico: {etiquetaChip(estModelo, edadModelo)}
          </span>
          <span
            title="Radar público RainViewer (actualmente sin antena sobre Piura)"
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${claseChip(estRadar)}`}
          >
            Radar: {etiquetaChip(estRadar, null)}
          </span>
          <span
            title="Imágenes satelitales de nubes en tiempo casi real de la NASA"
            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${claseChip(estSat)}`}
          >
            Satélite NASA: {etiquetaChip(estSat, null)}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleCapas}
          aria-expanded={capasAbierto}
          aria-label="Configurar capas del mapa"
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            capasAbierto
              ? 'border-acento bg-acento/15 text-acento'
              : 'border-borde bg-fondo text-texto hover:border-acento/60'
          }`}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Capas</span>
        </button>

        <button
          type="button"
          onClick={onReintentarTodo}
          disabled={cargando}
          aria-label="Actualizar datos meteorológicos"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-borde bg-fondo px-2.5 py-1.5 text-xs font-medium text-texto hover:border-acento/60 disabled:opacity-50 transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span className="hidden sm:inline">Actualizar</span>
        </button>
      </div>
    </header>
  );
}
