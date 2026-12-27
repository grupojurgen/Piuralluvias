import { AlertCircle, Car, Clock, Route } from 'lucide-react';
import { ETIQUETAS_CATEGORIA } from '../../shared/constantes.ts';
import { formatearHoraCortaLT } from '../../shared/geo.ts';
import type { EstadoTramoRuta, EvaluacionRuta, RutaFeature } from '../../shared/tipos.ts';

interface ModoRutaProps {
  rutas: RutaFeature[];
  rutaActivaId: string;
  velocidadKmh: number;
  evaluacion: EvaluacionRuta | null;
  onCambiarRuta: (id: string) => void;
  onCambiarVelocidad: (v: number) => void;
}

const ETIQUETA_TRAMO: Record<EstadoTramoRuta, { texto: string; clase: string }> = {
  sin_senal: { texto: 'Sin señal de lluvia', clase: 'text-bajo border-bajo/40 bg-bajo/10' },
  posible_lluvia: { texto: 'Posible lluvia', clase: 'text-moderado border-moderado/40 bg-moderado/10' },
  lluvia_probable: { texto: 'Lluvia probable', clase: 'text-critico border-critico/40 bg-critico/10' },
  sin_datos: { texto: 'Sin datos', clase: 'text-sin-datos border-sin-datos/40 bg-sin-datos/10' },
};

export function ModoRuta({
  rutas,
  rutaActivaId,
  velocidadKmh,
  evaluacion,
  onCambiarRuta,
  onCambiarVelocidad,
}: ModoRutaProps) {
  return (
    <div className="space-y-3 p-3">
      <div className="rounded-xl border border-borde bg-fondo p-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <Route className="h-4 w-4 text-acento" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-texto">Modo Ruta Interurbana</h2>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          {rutas.map((r) => {
            const activa = r.properties.id === rutaActivaId;
            return (
              <button
                key={r.properties.id}
                type="button"
                onClick={() => onCambiarRuta(r.properties.id)}
                className={`flex min-h-[44px] items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                  activa
                    ? 'border-acento bg-acento/15 text-texto font-semibold'
                    : 'border-borde bg-superficie text-texto2 hover:text-texto'
                }`}
              >
                <span>{r.properties.nombre}</span>
                <span className="font-mono tabular-nums">{r.properties.distancia_km} km</span>
              </button>
            );
          })}
        </div>

        <div className="pt-1">
          <label
            htmlFor="velocidad-ruta"
            className="flex items-center justify-between text-xs text-texto2"
          >
            <span className="inline-flex items-center gap-1.5">
              <Car className="h-3.5 w-3.5" aria-hidden="true" />
              Velocidad media estimada
            </span>
            <span className="font-mono font-semibold text-texto tabular-nums">{velocidadKmh} km/h</span>
          </label>
          <input
            id="velocidad-ruta"
            type="range"
            min={30}
            max={90}
            step={10}
            value={velocidadKmh}
            onChange={(e) => onCambiarVelocidad(Number(e.target.value))}
            className="mt-1.5 w-full accent-[#38BDF8]"
          />
        </div>
      </div>

      {/* Aviso obligatorio SPEC §2.4 */}
      <div className="rounded-xl border border-moderado/40 bg-moderado/10 p-2.5 text-xs text-moderado flex items-start gap-2">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          Nunca garantiza vía transitable. Las quebradas secas y carreteras pueden cortarse por lluvias en la cuenca alta aunque no llueva en el tramo.
        </p>
      </div>

      {evaluacion && (
        <div className="rounded-xl border border-borde bg-fondo p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-texto">{evaluacion.nombre}</p>
              <p className="inline-flex items-center gap-1 font-mono text-[11px] text-texto2 tabular-nums">
                <Clock className="h-3 w-3" aria-hidden="true" />
                ~{evaluacion.duracion_min} min · muestreo cada 5 km
              </p>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${ETIQUETA_TRAMO[evaluacion.peor_estado].clase}`}
            >
              {ETIQUETA_TRAMO[evaluacion.peor_estado].texto}
            </span>
          </div>

          {evaluacion.reportes_en_ruta.length > 0 && (
            <div className="rounded-lg border border-critico/40 bg-critico/10 p-2.5 space-y-1">
              <p className="text-xs font-semibold text-critico">
                {evaluacion.reportes_en_ruta.length} reportes ciudadanos a ≤ 1 km de la ruta
              </p>
              {evaluacion.reportes_en_ruta.map((rep) => (
                <p key={rep.id} className="text-[11px] text-texto">
                  • {ETIQUETAS_CATEGORIA[rep.categoria]} ({formatearHoraCortaLT(rep.creado_en)})
                </p>
              ))}
            </div>
          )}

          <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
            {evaluacion.muestras.map((m) => (
              <div
                key={m.km}
                className="flex items-center justify-between rounded-lg border border-borde/70 bg-superficie/60 px-2.5 py-1.5 text-xs"
              >
                <span className="font-mono text-texto2 tabular-nums">
                  km {m.km} · {formatearHoraCortaLT(m.hora_paso_utc)}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-texto2 tabular-nums">
                    {m.precip_esperada_mm !== null ? `${m.precip_esperada_mm.toFixed(1)} mm` : '—'}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${ETIQUETA_TRAMO[m.estado].clase}`}
                  >
                    {ETIQUETA_TRAMO[m.estado].texto}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
