import { useState } from 'react';
import { ChevronDown, ChevronUp, Palette } from 'lucide-react';
import type { RadarPayload, SatelitePayload } from '../../shared/tipos.ts';
import type { CapasVisibles } from '../mapa/MapaBase.tsx';

interface LeyendaMapaProps {
  capas: CapasVisibles;
  radar: RadarPayload | null;
  satelite: SatelitePayload | null;
}

/**
 * Leyenda visual obligatoria en el mapa para toda capa activa,
 * usando las paletas oficiales de NASA (Clean IR Band 13 y GPM IMERG)
 * y RainViewer (Universal Blue).
 */
export function LeyendaMapa({ capas, radar, satelite }: LeyendaMapaProps) {
  const [abierta, setAbierta] = useState(true);

  const radarConCobertura =
    capas.radar &&
    radar?.contrato.valor &&
    radar.contrato.valor.cobertura !== 'SIN_COBERTURA' &&
    radar.contrato.valor.cuadros_pasados.length > 0;

  const irActiva = capas.sateliteIr && satelite?.contrato.valor?.ir.estado === 'OK';
  const imergActiva = capas.sateliteImerg && satelite?.contrato.valor?.imerg.estado === 'OK';
  const cuencasActivas = capas.cuencas;

  if (!cuencasActivas && !irActiva && !imergActiva && !radarConCobertura) {
    return null;
  }

  return (
    <div
      aria-label="Leyenda de colores del mapa"
      className="pointer-events-auto rounded-xl border border-borde bg-superficie/95 shadow-xl backdrop-blur text-texto max-w-[270px]"
    >
      <button
        type="button"
        onClick={() => setAbierta((v) => !v)}
        aria-expanded={abierta}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold"
      >
        <span className="inline-flex items-center gap-1.5">
          <Palette className="h-3.5 w-3.5 text-acento" aria-hidden="true" />
          <span>Leyenda del mapa</span>
        </span>
        {abierta ? (
          <ChevronDown className="h-3.5 w-3.5 text-texto2" />
        ) : (
          <ChevronUp className="h-3.5 w-3.5 text-texto2" />
        )}
      </button>

      {abierta && (
        <div className="border-t border-borde px-3 py-2.5 space-y-2.5 text-[11px]">
          {cuencasActivas && (
            <div className="space-y-1">
              <p className="font-semibold text-texto">Zonas inundables (riesgo 0–100)</p>
              <div className="grid grid-cols-2 gap-1 text-[10px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-bajo shrink-0" />
                  <span>✓ Bajo (0–24)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-moderado shrink-0" />
                  <span>! Moderado (25–49)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-alto shrink-0" />
                  <span>▲ Alto (50–74)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-critico shrink-0" />
                  <span>■ Crítico (75–100)</span>
                </span>
              </div>
            </div>
          )}

          {irActiva && (
            <div className="space-y-1">
              <p className="font-semibold text-texto">Satélite NASA (nubes en tiempo casi real)</p>
              <div
                className="h-2.5 w-full rounded border border-borde/60"
                style={{
                  background:
                    'linear-gradient(to right, #3a3a3a 0%, #9e9e9e 24%, #00a6ce 40%, #00aa26 54%, #ffe600 68%, #ff1a00 80%, #4d0000 90%, #f59ad5 96%, #ffffff 100%)',
                }}
              />
              <div className="flex justify-between text-[10px] text-texto2">
                <span>Despejado</span>
                <span>Nube media</span>
                <span>Tormenta alta</span>
              </div>
              <p className="text-[10px] text-texto2/85 leading-tight">
                Colores intensos indican nubes muy altas y frías (posible tormenta), no confirman lluvia en suelo.
              </p>
            </div>
          )}

          {imergActiva && (
            <div className="space-y-1">
              <p className="font-semibold text-texto">
                Lluvia satelital NASA (hace ~{satelite?.contrato.valor?.imerg.retraso_horas ?? 5} h)
              </p>
              <div
                className="h-2.5 w-full rounded border border-borde/60"
                style={{
                  background:
                    'linear-gradient(to right, #008e2e 0%, #68cb00 22%, #daea00 44%, #ffa809 64%, #ff0707 82%, #7d0000 100%)',
                }}
              />
              <div className="flex justify-between text-[10px] text-texto2">
                <span>Débil</span>
                <span>Moderada</span>
                <span>Fuerte (&gt;15 mm/h)</span>
              </div>
            </div>
          )}

          {radarConCobertura && (
            <div className="space-y-1">
              <p className="font-semibold text-texto">Radar de lluvia (RainViewer)</p>
              <div
                className="h-2.5 w-full rounded border border-borde/60"
                style={{
                  background:
                    'linear-gradient(to right, #88ddee 0%, #00a3e0 22%, #005588 42%, #ffee00 60%, #ff4400 78%, #c10000 90%, #ff77ff 100%)',
                }}
              />
              <div className="flex justify-between text-[10px] text-texto2">
                <span>Llovizna</span>
                <span>Moderada</span>
                <span>Fuerte</span>
                <span>Intensa</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
