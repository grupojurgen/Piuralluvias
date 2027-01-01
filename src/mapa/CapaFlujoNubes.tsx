import { useEffect, useRef } from 'react';
import type maplibregl from 'maplibre-gl';
import { interpolarMallaBilineal } from '../../shared/reglas/viento.ts';
import type { MallaVientoPeru } from '../../shared/tipos.ts';

interface CapaFlujoNubesProps {
  visible: boolean;
  mapa: maplibregl.Map | null;
  mapaListo: boolean;
  malla: MallaVientoPeru | null;
}

const LUT_COLS = 18;
const LUT_ROWS = 22;

/**
 * Convierte magnitud real del viento (km/h) a rapidez visual en pantalla (px/s).
 * Las zonas casi estacionarias (< 5 km/h, ej. Arequipa a 4 km/h) se mueven muy lento
 * y sutil frente a corrientes activas de 15–25+ km/h.
 */
function velocidadPantallaPxSeg(magKmh: number): number {
  if (magKmh < 5) {
    return 2.5 + magKmh * 1.25; // ~2.5 a 8.7 px/s
  }
  return Math.min(88, 9.5 + (magKmh - 5) * 2.15);
}

/**
 * Campo vectorial 2D espacial estilo Windy para todo el Perú sobre MapLibre GL.
 * - Interpola bilinealmente componentes `(u, v)` en km/h desde la malla real de 48 nodos (700 hPa).
 * - Cero asignaciones por cuadro en `requestAnimationFrame` (buffers `Float32Array` + solo 4 trazos batch por frame).
 * - Respeta `prefers-reduced-motion`, pausa en `document.hidden`, y se resincroniza en `movestart`/`moveend`/`zoomend`.
 */
export function CapaFlujoNubes({ visible, mapa, mapaListo, malla }: CapaFlujoNubesProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const habilitado = Boolean(visible && mapa && mapaListo && malla && malla.nodos.length > 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !habilitado || !mapa || !malla) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let ancho = 1;
    let alto = 1;
    let dpr = 1;
    let numParticulas = 0;

    // Estado plano de partículas en Float32Array (cero presión sobre el GC en Safari iOS)
    let partX = new Float32Array(0);
    let partY = new Float32Array(0);
    let partEdad = new Float32Array(0);
    let partVida = new Float32Array(0);

    // Tabla precalculada en espacio de pantalla (LUT_ROWS x LUT_COLS) reconstruida solo en moveend/resize
    const totalLut = LUT_COLS * LUT_ROWS;
    const lutVx = new Float32Array(totalLut);
    const lutVy = new Float32Array(totalLut);
    const lutMag = new Float32Array(totalLut);
    const lutValido = new Uint8Array(totalLut);

    let rafId: number | null = null;
    let ultimoTs = 0;
    let mapaEnMovimiento = false;
    let pestanaOculta = typeof document !== 'undefined' ? document.hidden : false;

    const mediaReduced =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let movimientoReducido = mediaReduced?.matches ?? false;

    const sembrarParticula = (idx: number, edadAleatoria: boolean) => {
      const vida = 55 + Math.random() * 65;
      partX[idx] = Math.random() * ancho;
      partY[idx] = Math.random() * alto;
      partVida[idx] = vida;
      partEdad[idx] = edadAleatoria ? Math.random() * vida : 0;
    };

    const inicializarParticulas = (edadAleatoria: boolean) => {
      // Optimización móvil estricta: ~300 partículas en móvil (< 768px) vs ~680 en escritorio
      const esMovil = ancho < 768;
      const objetivo = esMovil
        ? Math.min(340, Math.max(250, Math.round((ancho * alto) / 1050)))
        : Math.min(780, Math.max(600, Math.round((ancho * alto) / 1450)));

      if (objetivo !== numParticulas) {
        numParticulas = objetivo;
        partX = new Float32Array(numParticulas);
        partY = new Float32Array(numParticulas);
        partEdad = new Float32Array(numParticulas);
        partVida = new Float32Array(numParticulas);
      }

      for (let i = 0; i < numParticulas; i++) {
        sembrarParticula(i, edadAleatoria);
      }
    };

    /**
     * Reconstruye la grilla local de velocidades en pantalla proyectando el vector `(u, v)`
     * bilineal real en cada nodo de pantalla (compatible con zoom Perú, zoom calle y vista 3D).
     */
    const reconstruirCampoPantalla = () => {
      const pasoX = ancho / (LUT_COLS - 1);
      const pasoY = alto / (LUT_ROWS - 1);

      for (let r = 0; r < LUT_ROWS; r++) {
        const py = r * pasoY;
        for (let c = 0; c < LUT_COLS; c++) {
          const px = c * pasoX;
          const idx = r * LUT_COLS + c;

          const ll = mapa.unproject([px, py]);
          const vec = interpolarMallaBilineal(malla, ll.lat, ll.lng);

          if (!vec || vec.magnitud_kmh < 0.05) {
            lutValido[idx] = vec ? 1 : 0;
            lutVx[idx] = 0;
            lutVy[idx] = 0;
            lutMag[idx] = vec ? vec.magnitud_kmh : 0;
            continue;
          }

          // Proyectar un desplazamiento geográfico diferencial real (u -> Este, v -> Norte)
          const invMag = 1 / vec.magnitud_kmh;
          const cosLat = Math.max(Math.cos((ll.lat * Math.PI) / 180), 0.2);
          const pasoGrados = 0.05;
          const dLat = vec.v * invMag * pasoGrados;
          const dLon = (vec.u * invMag * pasoGrados) / cosLat;

          const p0 = mapa.project(ll);
          const p1 = mapa.project([ll.lng + dLon, ll.lat + dLat]);
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const norm = Math.hypot(dx, dy);

          if (norm < 1e-4) {
            lutValido[idx] = 0;
            lutVx[idx] = 0;
            lutVy[idx] = 0;
            lutMag[idx] = 0;
            continue;
          }

          const rapidez = velocidadPantallaPxSeg(vec.magnitud_kmh);
          lutValido[idx] = 1;
          lutVx[idx] = (dx / norm) * rapidez;
          lutVy[idx] = (dy / norm) * rapidez;
          lutMag[idx] = vec.magnitud_kmh;
        }
      }
    };

    const muestrearPantalla = (
      x: number,
      y: number
    ): { valido: boolean; vx: number; vy: number; mag: number } => {
      if (x < 0 || x > ancho || y < 0 || y > alto) {
        return { valido: false, vx: 0, vy: 0, mag: 0 };
      }

      const gx = (x / ancho) * (LUT_COLS - 1);
      const gy = (y / alto) * (LUT_ROWS - 1);
      const c0 = Math.min(Math.max(Math.floor(gx), 0), LUT_COLS - 2);
      const r0 = Math.min(Math.max(Math.floor(gy), 0), LUT_ROWS - 2);
      const tx = gx - c0;
      const ty = gy - r0;

      const i00 = r0 * LUT_COLS + c0;
      const i10 = i00 + 1;
      const i01 = i00 + LUT_COLS;
      const i11 = i01 + 1;

      if (
        !lutValido[i00] &&
        !lutValido[i10] &&
        !lutValido[i01] &&
        !lutValido[i11]
      ) {
        return { valido: false, vx: 0, vy: 0, mag: 0 };
      }

      const w00 = (1 - tx) * (1 - ty) * lutValido[i00]!;
      const w10 = tx * (1 - ty) * lutValido[i10]!;
      const w01 = (1 - tx) * ty * lutValido[i01]!;
      const w11 = tx * ty * lutValido[i11]!;
      const wSum = w00 + w10 + w01 + w11;

      if (wSum <= 0.15) {
        return { valido: false, vx: 0, vy: 0, mag: 0 };
      }

      const invW = 1 / wSum;
      return {
        valido: true,
        vx: (lutVx[i00]! * w00 + lutVx[i10]! * w10 + lutVx[i01]! * w01 + lutVx[i11]! * w11) * invW,
        vy: (lutVy[i00]! * w00 + lutVy[i10]! * w10 + lutVy[i01]! * w01 + lutVy[i11]! * w11) * invW,
        mag:
          (lutMag[i00]! * w00 + lutMag[i10]! * w10 + lutMag[i01]! * w01 + lutMag[i11]! * w11) *
          invW,
      };
    };

    const dibujarModoEstaticoReducido = () => {
      ctx.clearRect(0, 0, ancho, alto);
      const paso = ancho < 768 ? 58 : 68;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let y = paso * 0.6; y < alto - 20; y += paso) {
        for (let x = paso * 0.6; x < ancho - 20; x += paso) {
          const m = muestrearPantalla(x, y);
          if (!m.valido || m.mag < 1) continue;
          const norm = Math.hypot(m.vx, m.vy);
          if (norm < 1e-3) continue;
          const ux = m.vx / norm;
          const uy = m.vy / norm;
          const px = -uy;
          const py = ux;
          const largo = m.mag < 5 ? 7 : 12;

          ctx.strokeStyle =
            m.mag < 5 ? 'rgba(148, 163, 184, 0.38)' : 'rgba(125, 211, 252, 0.68)';
          ctx.lineWidth = m.mag < 5 ? 1.2 : 1.6;
          ctx.beginPath();
          ctx.moveTo(x - ux * largo * 0.5, y - uy * largo * 0.5);
          ctx.lineTo(x + ux * largo * 0.5, y + uy * largo * 0.5);
          if (m.mag >= 5) {
            const ptaX = x + ux * largo * 0.5;
            const ptaY = y + uy * largo * 0.5;
            ctx.moveTo(ptaX - ux * 4 + px * 2.6, ptaY - uy * 4 + py * 2.6);
            ctx.lineTo(ptaX, ptaY);
            ctx.lineTo(ptaX - ux * 4 - px * 2.6, ptaY - uy * 4 - py * 2.6);
          }
          ctx.stroke();
        }
      }
    };

    const redimensionarYSincronizar = (reiniciarPosiciones: boolean) => {
      const rect = canvas.getBoundingClientRect();
      ancho = Math.max(1, Math.floor(rect.width));
      alto = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);

      if (canvas.width !== Math.floor(ancho * dpr) || canvas.height !== Math.floor(alto * dpr)) {
        canvas.width = Math.floor(ancho * dpr);
        canvas.height = Math.floor(alto * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, ancho, alto);

      reconstruirCampoPantalla();
      if (reiniciarPosiciones || numParticulas === 0) {
        inicializarParticulas(true);
      }

      if (movimientoReducido) {
        dibujarModoEstaticoReducido();
      }
    };

    const detenerRaf = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const animar = (ts: number) => {
      if (pestanaOculta || movimientoReducido || mapaEnMovimiento) {
        rafId = null;
        return;
      }

      const dt = ultimoTs > 0 ? Math.min((ts - ultimoTs) / 1000, 0.05) : 1 / 60;
      ultimoTs = ts;

      // Estela suave estilo Windy (trail fade progresivo sin limpiar de golpe)
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.915)';
      ctx.fillRect(0, 0, ancho, alto);
      ctx.globalCompositeOperation = 'source-over';

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Agrupar trazos en 3 niveles de intensidad + puntas direccionales (solo 4 llamadas GPU por frame)
      const bSuave = new Path2D();
      const bMedio = new Path2D();
      const bFuerte = new Path2D();
      const bFlechas = new Path2D();

      let cSuave = 0;
      let cMedio = 0;
      let cFuerte = 0;
      let cFlechas = 0;

      for (let i = 0; i < numParticulas; i++) {
        partEdad[i]! += dt * 60;
        if (partEdad[i]! >= partVida[i]!) {
          sembrarParticula(i, false);
          continue;
        }

        const x = partX[i]!;
        const y = partY[i]!;
        const muestra = muestrearPantalla(x, y);

        if (!muestra.valido) {
          sembrarParticula(i, false);
          continue;
        }

        const nx = x + muestra.vx * dt;
        const ny = y + muestra.vy * dt;

        partX[i] = nx;
        partY[i] = ny;

        if (nx < 0 || nx > ancho || ny < 0 || ny > alto) {
          sembrarParticula(i, false);
          continue;
        }

        if (muestra.mag < 5) {
          bSuave.moveTo(x, y);
          bSuave.lineTo(nx, ny);
          cSuave++;
        } else if (muestra.mag < 14) {
          bMedio.moveTo(x, y);
          bMedio.lineTo(nx, ny);
          cMedio++;
        } else {
          bFuerte.moveTo(x, y);
          bFuerte.lineTo(nx, ny);
          cFuerte++;
        }

        // Puntas de dirección sutiles en un subconjunto de partículas activas
        if (muestra.mag >= 5 && i % 18 === 0 && partEdad[i]! > 12) {
          const norm = Math.hypot(muestra.vx, muestra.vy);
          if (norm > 1e-3) {
            const ux = muestra.vx / norm;
            const uy = muestra.vy / norm;
            const px = -uy;
            const py = ux;
            const tam = 3.6;
            bFlechas.moveTo(nx - ux * tam + px * 2.3, ny - uy * tam + py * 2.3);
            bFlechas.lineTo(nx, ny);
            bFlechas.lineTo(nx - ux * tam - px * 2.3, ny - uy * tam - py * 2.3);
            cFlechas++;
          }
        }
      }

      if (cSuave > 0) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
        ctx.lineWidth = 1.1;
        ctx.stroke(bSuave);
      }
      if (cMedio > 0) {
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.56)';
        ctx.lineWidth = 1.5;
        ctx.stroke(bMedio);
      }
      if (cFuerte > 0) {
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.84)';
        ctx.lineWidth = 1.9;
        ctx.stroke(bFuerte);
      }
      if (cFlechas > 0) {
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.72)';
        ctx.lineWidth = 1.35;
        ctx.stroke(bFlechas);
      }

      rafId = window.requestAnimationFrame(animar);
    };

    const iniciarRaf = () => {
      if (!pestanaOculta && !movimientoReducido && !mapaEnMovimiento && rafId === null) {
        ultimoTs = 0;
        rafId = window.requestAnimationFrame(animar);
      }
    };

    redimensionarYSincronizar(true);
    iniciarRaf();

    const alIniciarMovimientoMapa = () => {
      mapaEnMovimiento = true;
      detenerRaf();
      ctx.clearRect(0, 0, ancho, alto);
    };

    const alTerminarMovimientoMapa = () => {
      mapaEnMovimiento = false;
      reconstruirCampoPantalla();
      ctx.clearRect(0, 0, ancho, alto);
      for (let i = 0; i < numParticulas; i++) {
        sembrarParticula(i, true);
      }
      if (movimientoReducido) {
        dibujarModoEstaticoReducido();
      } else {
        iniciarRaf();
      }
    };

    mapa.on('movestart', alIniciarMovimientoMapa);
    mapa.on('moveend', alTerminarMovimientoMapa);

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            redimensionarYSincronizar(true);
            iniciarRaf();
          })
        : null;
    ro?.observe(canvas);

    const manejarVisibilidad = () => {
      pestanaOculta = document.hidden;
      if (pestanaOculta) {
        detenerRaf();
      } else {
        ctx.clearRect(0, 0, ancho, alto);
        iniciarRaf();
      }
    };
    document.addEventListener('visibilitychange', manejarVisibilidad);

    const manejarMotionPreference = (ev: MediaQueryListEvent) => {
      movimientoReducido = ev.matches;
      if (movimientoReducido) {
        detenerRaf();
        dibujarModoEstaticoReducido();
      } else {
        ctx.clearRect(0, 0, ancho, alto);
        iniciarRaf();
      }
    };
    mediaReduced?.addEventListener('change', manejarMotionPreference);

    return () => {
      detenerRaf();
      mapa.off('movestart', alIniciarMovimientoMapa);
      mapa.off('moveend', alTerminarMovimientoMapa);
      ro?.disconnect();
      document.removeEventListener('visibilitychange', manejarVisibilidad);
      mediaReduced?.removeEventListener('change', manejarMotionPreference);
    };
  }, [habilitado, mapa, malla]);

  if (!habilitado) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
    />
  );
}
