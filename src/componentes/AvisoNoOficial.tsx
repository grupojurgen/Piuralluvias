import { AlertTriangle } from 'lucide-react';
import { AVISO_NO_OFICIAL } from '../../shared/constantes.ts';

interface AvisoNoOficialProps {
  compacto?: boolean;
}

export function AvisoNoOficial({ compacto = false }: AvisoNoOficialProps) {
  return (
    <div
      role="note"
      aria-label="Aviso de servicio no oficial"
      className={`border-b border-borde bg-[#161F32] text-texto2 ${
        compacto ? 'px-3 py-1.5 text-[11px] leading-snug' : 'px-4 py-2 text-xs leading-relaxed'
      }`}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-moderado mt-0.5" aria-hidden="true" />
        <p className="flex-1">
          <span className="font-semibold text-texto">Referencial, no oficial.</span>{' '}
          {AVISO_NO_OFICIAL}{' '}
          <a
            href="https://www.senamhi.gob.pe/?p=aviso-meteorologico"
            target="_blank"
            rel="noopener noreferrer"
            className="text-acento underline underline-offset-2 hover:brightness-110"
          >
            Avisos SENAMHI
          </a>
        </p>
      </div>
    </div>
  );
}
