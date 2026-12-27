import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, MapPin, Navigation, X } from 'lucide-react';
import { CATEGORIAS_REPORTE, ETIQUETAS_CATEGORIA } from '../../shared/constantes.ts';
import { crearReporteSchema } from '../../shared/esquemas.ts';
import { redondearCoord3 } from '../../shared/geo.ts';
import type { CategoriaReporte } from '../../shared/tipos.ts';
import type { EnvioReporteInput } from '../hooks/useReportes.ts';

interface HojaReporteProps {
  abierto: boolean;
  coordenada: { lat: number; lon: number };
  modoAlmacen: 'supabase' | 'local_memoria' | 'no_configurado';
  reportesHabilitados: boolean;
  motivoNoDisponible?: string | null;
  notaHabilitada: boolean;
  turnstileRequerido: boolean;
  sinConexion: boolean;
  onCerrar: () => void;
  onUsarGps: () => void;
  onEnviar: (
    input: EnvioReporteInput
  ) => Promise<{ ok: true } | { ok: false; status: number; mensaje: string }>;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          action?: string;
          theme?: 'dark' | 'light';
          callback: (token: string) => void;
          'expired-callback'?: () => void;
        }
      ) => string;
      remove: (widgetId: string) => void;
    };
  }
}

export function HojaReporte({
  abierto,
  coordenada,
  modoAlmacen,
  reportesHabilitados,
  motivoNoDisponible,
  notaHabilitada,
  turnstileRequerido,
  sinConexion,
  onCerrar,
  onUsarGps,
  onEnviar,
}: HojaReporteProps) {
  const [categoria, setCategoria] = useState<CategoriaReporte>('calle_anegada');
  const [nota, setNota] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(undefined);
  const [enviando, setEnviando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [exito, setExito] = useState(false);

  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() || '';

  useEffect(() => {
    if (!abierto || !siteKey || !reportesHabilitados) return;

    const montarWidget = () => {
      if (!turnstileRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: siteKey,
        action: 'crear_reporte',
        theme: 'dark',
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(undefined),
      });
    };

    if (window.turnstile) {
      montarWidget();
    } else {
      const existente = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      if (!existente) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = montarWidget;
        document.head.appendChild(script);
      } else {
        existente.addEventListener('load', montarWidget, { once: true });
      }
    }

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [abierto, siteKey, reportesHabilitados]);

  if (!abierto) return null;

  const latRed = redondearCoord3(coordenada.lat);
  const lonRed = redondearCoord3(coordenada.lon);

  const manejarSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorForm(null);

    if (sinConexion) {
      setErrorForm('Sin conexión a internet. No es posible publicar el reporte.');
      return;
    }

    const candidato: EnvioReporteInput = {
      categoria,
      lat: latRed,
      lon: lonRed,
      ...(notaHabilitada && nota.trim().length > 0 ? { nota: nota.trim() } : {}),
      ...(turnstileToken ? { turnstileToken } : {}),
    };

    const validacion = crearReporteSchema.safeParse(candidato);
    if (!validacion.success) {
      setErrorForm(validacion.error.issues[0]?.message ?? 'Revisa los datos seleccionados.');
      return;
    }

    if (turnstileRequerido && !turnstileToken) {
      setErrorForm('Completa la verificación antispam antes de publicar.');
      return;
    }

    setEnviando(true);
    try {
      const res = await onEnviar(candidato);
      if (res.ok) {
        setExito(true);
        setNota('');
        setTimeout(() => {
          setExito(false);
          onCerrar();
        }, 1200);
      } else {
        setErrorForm(res.mensaje);
      }
    } catch {
      setErrorForm('No se pudo conectar con el servidor. Tu selección sigue guardada.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-reporte"
      className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-md rounded-t-2xl border border-borde bg-superficie p-4 shadow-2xl sm:bottom-5 sm:right-5 sm:left-auto sm:rounded-2xl safe-pb"
    >
      <div className="flex items-center justify-between gap-2 border-b border-borde pb-2.5">
        <div>
          <h2 id="titulo-reporte" className="text-base font-bold text-texto">
            Reportar situación en tu calle
          </h2>
          <p className="text-[11px] text-texto2">
            Visible por 2 horas · Anónimo · Ayuda a otros vecinos
          </p>
        </div>
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar ventana de reporte"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-borde bg-fondo text-texto2 hover:text-texto"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!reportesHabilitados || modoAlmacen === 'no_configurado' ? (
        <div className="mt-3 space-y-3">
          <div className="flex items-start gap-2.5 rounded-xl border border-moderado/40 bg-moderado/10 p-3 text-xs text-texto leading-relaxed">
            <Info className="h-4 w-4 shrink-0 text-moderado mt-0.5" aria-hidden="true" />
            <p>
              {motivoNoDisponible ??
                'Los reportes vecinales no están habilitados en este momento. Puedes seguir consultando el mapa, el satélite NASA y las 15 zonas inundables en vivo.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            className="w-full min-h-[44px] rounded-xl border border-borde bg-fondo px-4 py-2 text-xs font-semibold text-texto hover:border-acento"
          >
            Entendido
          </button>
        </div>
      ) : exito ? (
        <div className="my-6 flex flex-col items-center gap-2 text-center">
          <CheckCircle2 className="h-10 w-10 text-bajo" />
          <p className="text-sm font-semibold text-texto">Reporte publicado</p>
          <p className="text-xs text-texto2">Aparecerá en el mapa durante las próximas 2 horas.</p>
        </div>
      ) : (
        <form onSubmit={(e) => void manejarSubmit(e)} className="mt-3 space-y-3">
          {modoAlmacen === 'local_memoria' && (
            <div className="flex items-start gap-2 rounded-lg border border-acento/35 bg-acento/10 p-2 text-[11px] text-acento">
              <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Entorno local de prueba: los reportes se guardan temporalmente en memoria.</span>
            </div>
          )}

          <div>
            <span className="block text-xs font-medium text-texto2 mb-1.5">
              1. ¿Qué está pasando en el lugar?
            </span>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIAS_REPORTE.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoria(cat)}
                  className={`min-h-[48px] rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    categoria === cat
                      ? 'border-acento bg-acento text-fondo'
                      : 'border-borde bg-fondo text-texto hover:border-acento/60'
                  }`}
                >
                  {ETIQUETAS_CATEGORIA[cat]}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-borde bg-fondo p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs text-texto">
                <MapPin className="h-3.5 w-3.5 text-acento" aria-hidden="true" />
                <span>2. Ubicación aproximada (~110 m)</span>
              </div>
              <button
                type="button"
                onClick={onUsarGps}
                className="inline-flex items-center gap-1 rounded border border-borde px-2 py-1 text-[11px] text-acento hover:border-acento"
              >
                <Navigation className="h-3 w-3" aria-hidden="true" />
                Usar GPS
              </button>
            </div>
            <p className="mt-1 font-mono text-xs text-texto2 tabular-nums">
              {latRed.toFixed(3)}, {lonRed.toFixed(3)} · Toca el mapa para mover el pin
            </p>
          </div>

          {notaHabilitada && (
            <div>
              <label htmlFor="nota-reporte" className="block text-xs font-medium text-texto2 mb-1">
                Comentario breve opcional (máx. 80 letras, sin enlaces ni teléfonos)
              </label>
              <input
                id="nota-reporte"
                type="text"
                maxLength={80}
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                placeholder="Ej. Agua cubre la pista frente al parque"
                className="w-full rounded-lg border border-borde bg-fondo px-3 py-2 text-xs text-texto placeholder:text-texto2/60 focus:border-acento focus:outline-none"
              />
            </div>
          )}

          {siteKey && <div ref={turnstileRef} className="flex justify-center" />}

          {errorForm && (
            <p
              role="alert"
              className="rounded-lg border border-critico/40 bg-critico/15 px-3 py-2 text-xs text-critico"
            >
              {errorForm}
            </p>
          )}

          <button
            type="submit"
            disabled={enviando || sinConexion}
            className="w-full min-h-[48px] rounded-xl bg-acento px-4 py-2.5 text-sm font-bold text-fondo hover:brightness-110 disabled:opacity-50 transition"
          >
            {enviando ? 'Publicando...' : 'Publicar reporte (2 h)'}
          </button>

          <p className="text-[10px] leading-snug text-texto2">
            Privacidad (Ley 29733): redondeamos la ubicación a ~110 metros para proteger tu domicilio y nunca guardamos tu dirección IP.
          </p>
        </form>
      )}
    </div>
  );
}
