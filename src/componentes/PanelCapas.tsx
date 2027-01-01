import { Box, X } from 'lucide-react';
import { formatearHoraDual } from '../../shared/geo.ts';
import type { RadarPayload, SatelitePayload } from '../../shared/tipos.ts';
import type { CapasVisibles } from '../mapa/MapaBase.tsx';

interface PanelCapasProps {
  abierto: boolean;
  capas: CapasVisibles;
  opacidadNubes: number;
  radar: RadarPayload | null;
  satelite: SatelitePayload | null;
  onCambiarCapa: (clave: keyof CapasVisibles, valor: boolean) => void;
  onCambiarOpacidadNubes: (valor: number) => void;
  onCerrar: () => void;
}

export function PanelCapas({
  abierto,
  capas,
  opacidadNubes,
  radar,
  satelite,
  onCambiarCapa,
  onCambiarOpacidadNubes,
  onCerrar,
}: PanelCapasProps) {
  if (!abierto) return null;

  const ir = satelite?.contrato.valor?.ir;
  const imerg = satelite?.contrato.valor?.imerg;

  const opciones: Array<{
    clave: keyof CapasVisibles;
    titulo: string;
    subtitulo: string;
  }> = [
    {
      clave: 'flujoNubes',
      titulo: 'Movimiento animado de nubes',
      subtitulo: 'Líneas de flujo hacia donde viajan las nubes en altura (~3 km) en todo el Perú',
    },
    {
      clave: 'sateliteIr',
      titulo: 'Satélite NASA — Nubes en tiempo casi real',
      subtitulo: ir?.hora_dato_utc
        ? `Cobertura todo el Perú (cada 10 min) · ${formatearHoraDual(ir.hora_dato_utc)}`
        : 'Cobertura satelital continua de nubes en todo el Perú cada 10 min',
    },
    {
      clave: 'cuencas',
      titulo: '15 Zonas inundables de Piura',
      subtitulo: 'Referencia histórica de cuencas ciegas agrupadas según el zoom',
    },
    {
      clave: 'sateliteImerg',
      titulo: 'Lluvia satelital NASA (estimación reciente)',
      subtitulo: imerg?.retraso_horas
        ? `Imagen de hace ~${imerg.retraso_horas} h · Solo referencia visual`
        : 'Llega con 4 a 6 h de retraso · Solo referencia visual',
    },
    {
      clave: 'radar',
      titulo: 'Radar de lluvia RainViewer',
      subtitulo:
        radar?.contrato.valor?.cobertura === 'SIN_COBERTURA'
          ? 'Sin antena de radar sobre Piura (muestra zona sin cobertura)'
          : 'Últimas 2 horas observadas',
    },
    {
      clave: 'modelo',
      titulo: 'Pronóstico por localidad (Piura)',
      subtitulo: 'Lluvia estimada en mm/h para Piura, Sullana, Paita, Chulucanas y más',
    },
    {
      clave: 'rutas',
      titulo: 'Carreteras principales (Piura)',
      subtitulo: 'Piura–Paita · Piura–Sullana · Piura–Chulucanas',
    },
    {
      clave: 'reportes',
      titulo: 'Reportes de vecinos en Piura (últimas 2 h)',
      subtitulo: 'Borde naranja: por confirmar · Rojo sólido: confirmado por vecinos',
    },
  ];

  return (
    <aside
      aria-label="Selector de capas y fuentes"
      className="fixed right-3 top-28 z-30 w-80 max-w-[calc(100vw-1.5rem)] max-h-[75vh] overflow-y-auto rounded-2xl border border-borde bg-superficie/95 p-3.5 shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between border-b border-borde pb-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-texto">Capas del mapa</h2>
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar panel de capas"
          className="rounded-lg p-1 text-texto2 hover:bg-fondo hover:text-texto"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2.5 space-y-2">
        {opciones.map((op) => (
          <div key={op.clave} className="space-y-1.5">
            <label className="flex items-start gap-2.5 rounded-lg border border-borde/70 bg-fondo/80 p-2 cursor-pointer hover:border-acento/50">
              <input
                type="checkbox"
                checked={capas[op.clave]}
                onChange={(e) => onCambiarCapa(op.clave, e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#38BDF8]"
              />
              <span className="min-w-0">
                <span className="block text-xs font-medium text-texto">{op.titulo}</span>
                <span className="block text-[10px] text-texto2 leading-snug">{op.subtitulo}</span>
              </span>
            </label>

            {op.clave === 'sateliteIr' && (capas.sateliteIr || capas.sateliteImerg) && (
              <div className="rounded-lg border border-borde/70 bg-fondo/60 px-2.5 py-2">
                <label
                  htmlFor="slider-opacidad-nubes"
                  className="flex items-center justify-between text-[11px] text-texto"
                >
                  <span className="font-medium">Opacidad de nubes</span>
                  <span className="font-mono font-semibold text-acento tabular-nums">
                    {Math.round(opacidadNubes * 100)}%
                  </span>
                </label>
                <input
                  id="slider-opacidad-nubes"
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  value={Math.round(opacidadNubes * 100)}
                  onChange={(e) => onCambiarOpacidadNubes(Number(e.target.value) / 100)}
                  aria-label="Ajustar opacidad de nubes del satélite"
                  className="mt-1 block w-full accent-[#38BDF8] cursor-pointer"
                />
              </div>
            )}
          </div>
        ))}

        <label className="flex items-start gap-2.5 rounded-lg border border-acento/30 bg-acento/5 p-2 cursor-pointer">
          <input
            type="checkbox"
            checked={capas.modo3d}
            onChange={(e) => onCambiarCapa('modo3d', e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#38BDF8]"
          />
          <span className="min-w-0">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-acento">
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              Vista 3D (relieve y edificios)
            </span>
            <span className="block text-[10px] text-texto2 leading-snug">
              Solo referencia visual. Piura es muy plana y el relieve 3D no marca calles inundables.
            </span>
          </span>
        </label>
      </div>

      {/* Atribuciones obligatorias (SPEC §1.3, §1.4, §1.5, §2.2) */}
      <div className="mt-3 border-t border-borde pt-2.5 text-[10px] leading-relaxed text-texto2 space-y-1">
        <p className="font-semibold text-texto">Fuentes de datos</p>
        <p>
          •{' '}
          <a
            href="https://www.rainviewer.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-acento underline"
          >
            Weather data by RainViewer
          </a>{' '}
          (uso personal/educativo)
        </p>
        <p>• Pronóstico numérico: Open-Meteo (CC BY 4.0, no comercial)</p>
        <p>• Satélite: NASA EOSDIS GIBS (GOES-East) y NASA GPM IMERG</p>
        <p>• Cartografía: OpenFreeMap · © OpenStreetMap contributors (ODbL)</p>
        <p className="font-mono text-texto2/70">
          Versión {import.meta.env.VITE_APP_VERSION || '1.0.0'}
        </p>
      </div>
    </aside>
  );
}
