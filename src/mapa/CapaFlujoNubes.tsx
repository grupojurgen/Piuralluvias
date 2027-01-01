import { useEffect, useRef } from 'react';
import { direccionHaciaDondeVanNubes } from '../../shared/reglas/viento.ts';

interface CapaFlujoNubesProps {
  visible: boolean;
  velocidadKmh: number | null;
  dirOrigenGrados: number | null;
  bearingMapaGrados: number;
}

interface ParticulaFlujo {
  x: number;
  y: number;
  edad: number;
  vidaMax: number;
  largo: number;
  fase: number;
  conFlecha: boolean;
}

function crearParticula(ancho: number, alto: number, aleatoriaEdad = true): ParticulaFlujo {
  const vidaMax = 75 + Math.random() * 65;
  return {
    x: Math.random() * Math.max(ancho, 1),
    y: Math.random() * Math.max(alto, 1),
    edad: aleatoriaEdad ? Math.random() * vidaMax : 0,
    vidaMax,
    largo: 16 + Math.random() * 18,
    fase: Math.random() * Math.PI * 2,
    conFlecha: Math.random() < 0.34,
  };
}

/**
 * Capa animada ligera estilo Windy sobre MapLibre GL.
 * Dibuja líneas y puntas de flujo moviéndose suavemente HACIA donde viajan las nubes
 * (`(wind_direction_700hPa + 180) % 360`), sin fugas de memoria ni re-renders de React.
 */
export function CapaFlujoNubes({
  visible,
  velocidadKmh,
  dirOrigenGrados,
  bearingMapaGrados,
}: CapaFlujoNubesProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paramsRef = useRef({
    velocidadKmh,
    dirOrigenGrados,
    bearingMapaGrados,
  });

  paramsRef.current = {
    velocidadKmh,
    dirOrigenGrados,
    bearingMapaGrados,
  };

  const tieneDatos =
    visible &&
    velocidadKmh !== null &&
    Number.isFinite(velocidadKmh) &&
    dirOrigenGrados !== null &&
    Number.isFinite(dirOrigenGrados);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !tieneDatos) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let ancho = 0;
    let alto = 0;
    let dpr = 1;
    let particulas: ParticulaFlujo[] = [];
    let rafId: number | null = null;
    let ultimoTs = 0;
    let pausadoPorPestana = typeof document !== 'undefined' ? document.hidden : false;

    const redimensionar = () => {
      const rect = canvas.getBoundingClientRect();
      ancho = Math.max(1, Math.floor(rect.width));
      alto = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);

      canvas.width = Math.floor(ancho * dpr);
      canvas.height = Math.floor(alto * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Densidad adaptativa: ~65 partículas en móvil 390px, ~120 en escritorio
      const objetivo = Math.min(130, Math.max(55, Math.round((ancho * alto) / 9500)));
      particulas = Array.from({ length: objetivo }, () => crearParticula(ancho, alto, true));
    };

    redimensionar();

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            redimensionar();
          })
        : null;
    ro?.observe(canvas);

    const manejarVisibilidad = () => {
      pausadoPorPestana = document.hidden;
      if (!pausadoPorPestana && rafId === null) {
        ultimoTs = 0;
        rafId = window.requestAnimationFrame(animar);
      }
    };
    document.addEventListener('visibilitychange', manejarVisibilidad);

    const animar = (ts: number) => {
      if (pausadoPorPestana) {
        rafId = null;
        return;
      }

      const dtSeg = ultimoTs > 0 ? Math.min((ts - ultimoTs) / 1000, 0.06) : 1 / 60;
      ultimoTs = ts;

      ctx.clearRect(0, 0, ancho, alto);

      const { velocidadKmh: vel, dirOrigenGrados: dirOrigen, bearingMapaGrados: bearing } =
        paramsRef.current;

      if (vel !== null && dirOrigen !== null) {
        // Regla crítica: (dir + 180) % 360 apunta HACIA donde van las nubes
        const haciaGrados = direccionHaciaDondeVanNubes(dirOrigen);
        const anguloPantallaRad = ((haciaGrados - bearing) * Math.PI) / 180;

        // En coordenadas de pantalla: 0° (Norte) => (0, -1), 90° (Este) => (+1, 0)
        const ux = Math.sin(anguloPantallaRad);
        const uy = -Math.cos(anguloPantallaRad);
        // Perpendicular suave para ondulación natural tipo corriente de aire
        const px = -uy;
        const py = ux;

        const estacionario = vel < 5;
        const pxPorSeg = estacionario ? 10 : Math.min(115, 22 + vel * 1.45);
        const trazoEscala = estacionario ? 0.55 : Math.min(1.45, 0.8 + vel / 45);

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (let i = 0; i < particulas.length; i++) {
          const p = particulas[i]!;
          p.edad += dtSeg * 60;

          if (p.edad >= p.vidaMax) {
            const nueva = crearParticula(ancho, alto, false);
            // Reingresar ligeramente desde el borde de barlovento o posición aleatoria
            if (!estacionario && Math.random() < 0.45) {
              nueva.x = ux >= 0 ? Math.random() * ancho * 0.35 : ancho - Math.random() * ancho * 0.35;
              nueva.y = uy >= 0 ? Math.random() * alto * 0.35 : alto - Math.random() * alto * 0.35;
            }
            particulas[i] = nueva;
            continue;
          }

          const onda = Math.sin(p.edad * 0.06 + p.fase) * (estacionario ? 2.5 : 5.5);
          p.x += (ux * pxPorSeg + px * onda) * dtSeg;
          p.y += (uy * pxPorSeg + py * onda) * dtSeg;

          // Envolver suavemente si sale del lienzo
          if (p.x < -30) p.x += ancho + 60;
          else if (p.x > ancho + 30) p.x -= ancho + 60;
          if (p.y < -30) p.y += alto + 60;
          else if (p.y > alto + 30) p.y -= alto + 60;

          // Curva de opacidad suave (fade-in y fade-out)
          const progreso = p.edad / p.vidaMax;
          const alpha = Math.sin(progreso * Math.PI) * (estacionario ? 0.32 : 0.62);
          if (alpha <= 0.03) continue;

          const largoActual = p.largo * trazoEscala;
          const colaX = p.x - ux * largoActual;
          const colaY = p.y - uy * largoActual;
          const ctrlX = (p.x + colaX) * 0.5 + px * (onda * 0.35);
          const ctrlY = (p.y + colaY) * 0.5 + py * (onda * 0.35);

          // Estela luminosa con gradiente cola -> punta
          const grad = ctx.createLinearGradient(colaX, colaY, p.x, p.y);
          grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
          grad.addColorStop(0.55, `rgba(125, 211, 252, ${(alpha * 0.55).toFixed(3)})`);
          grad.addColorStop(1, `rgba(224, 242, 254, ${alpha.toFixed(3)})`);

          ctx.strokeStyle = grad;
          ctx.lineWidth = estacionario ? 1.3 : 1.85;
          ctx.beginPath();
          ctx.moveTo(colaX, colaY);
          ctx.quadraticCurveTo(ctrlX, ctrlY, p.x, p.y);
          ctx.stroke();

          // Punta de flecha direccional sutil para lectura instantánea de dirección
          if (!estacionario && p.conFlecha && alpha > 0.25) {
            const tamFlecha = 4.2;
            const alaIzqX = p.x - ux * tamFlecha + px * (tamFlecha * 0.62);
            const alaIzqY = p.y - uy * tamFlecha + py * (tamFlecha * 0.62);
            const alaDerX = p.x - ux * tamFlecha - px * (tamFlecha * 0.62);
            const alaDerY = p.y - uy * tamFlecha - py * (tamFlecha * 0.62);

            ctx.strokeStyle = `rgba(224, 242, 254, ${(alpha * 0.92).toFixed(3)})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(alaIzqX, alaIzqY);
            ctx.lineTo(p.x, p.y);
            ctx.lineTo(alaDerX, alaDerY);
            ctx.stroke();
          }
        }
      }

      rafId = window.requestAnimationFrame(animar);
    };

    rafId = window.requestAnimationFrame(animar);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      ro?.disconnect();
      document.removeEventListener('visibilitychange', manejarVisibilidad);
    };
  }, [tieneDatos]);

  if (!tieneDatos) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
    />
  );
}
