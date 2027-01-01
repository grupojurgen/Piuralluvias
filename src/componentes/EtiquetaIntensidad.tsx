import { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { EXPLICACION_MMH } from '../../shared/constantes.ts';
import { clasificarIntensidadLluvia } from '../../shared/reglas/lluvia.ts';

interface EtiquetaIntensidadProps {
  mmh: number | null | undefined;
  tamano?: 'grande' | 'compacto';
  mostrarAyuda?: boolean;
}

/**
 * Muestra un valor en mm/h junto a su categoría ciudadana en español
 * (Sin lluvia, Débil, Moderada, Fuerte, Muy fuerte) y un botón de ayuda (?) accesible en móvil y PC.
 */
export function EtiquetaIntensidad({
  mmh,
  tamano = 'compacto',
  mostrarAyuda = true,
}: EtiquetaIntensidadProps) {
  const [ayudaAbierta, setAyudaAbierta] = useState(false);
  const info = clasificarIntensidadLluvia(mmh);
  const tieneValor = mmh !== null && mmh !== undefined && Number.isFinite(mmh);

  return (
    <span className="inline-flex flex-col">
      <span className="inline-flex items-center gap-1.5 flex-wrap">
        <span
          className={
            tamano === 'grande'
              ? 'font-mono text-2xl font-bold tabular-nums text-texto'
              : 'font-mono text-xs font-semibold tabular-nums text-texto'
          }
        >
          {tieneValor ? `${mmh.toFixed(1)} mm/h` : '— mm/h'}
        </span>

        <span
          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold leading-none ${info.clasePill}`}
        >
          {info.etiqueta}
        </span>

        {mostrarAyuda && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAyudaAbierta((v) => !v);
            }}
            title={EXPLICACION_MMH}
            aria-label={`Qué significa mm/h: ${EXPLICACION_MMH}`}
            aria-expanded={ayudaAbierta}
            className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-borde bg-superficie text-texto2 hover:border-acento hover:text-acento transition"
          >
            <HelpCircle className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </span>

      {mostrarAyuda && ayudaAbierta && (
        <span
          role="note"
          className="mt-1 rounded-md border border-acento/30 bg-acento/10 px-2 py-1 text-[10px] font-normal text-texto leading-snug"
        >
          {EXPLICACION_MMH}.
        </span>
      )}
    </span>
  );
}
