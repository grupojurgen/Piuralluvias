import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  MapPin,
  Plus,
  Route as RouteIcon,
} from 'lucide-react';
import rutasRaw from '../data/rutas.geojson';
import { CARTEL_SIN_COBERTURA_RADAR, CENTRO_PIURA } from '../shared/constantes.ts';
import { evaluarRuta } from '../shared/reglas/eta.ts';
import type { RutasGeoJSON } from '../shared/tipos.ts';
import { AvisoNoOficial } from './componentes/AvisoNoOficial.tsx';
import { BarraSuperior } from './componentes/BarraSuperior.tsx';
import { HojaReporte } from './componentes/HojaReporte.tsx';
import { LeyendaMapa } from './componentes/LeyendaMapa.tsx';
import { LineaTiempo } from './componentes/LineaTiempo.tsx';
import { ModoRuta } from './componentes/ModoRuta.tsx';
import { PanelCapas } from './componentes/PanelCapas.tsx';
import { PanelCuencas } from './componentes/PanelCuencas.tsx';
import { useGeolocalizacion } from './hooks/useGeolocalizacion.ts';
import { useRadar } from './hooks/useRadar.ts';
import { useReportes } from './hooks/useReportes.ts';
import { useSatelite } from './hooks/useSatelite.ts';
import { useSnapshot } from './hooks/useSnapshot.ts';
import {
  construirUrlDistrito,
  leerDistritoDesdeUrl,
  obtenerDistritoPorId,
} from './lib/distritos.ts';
import { MapaBase, type CapasVisibles, type ModoSeleccionMapa } from './mapa/MapaBase.tsx';

const RUTAS_GEO = rutasRaw as RutasGeoJSON;

export function App() {
  const snapshotHook = useSnapshot();
  const radarHook = useRadar();
  const sateliteHook = useSatelite();
  const reportesHook = useReportes();
  const geoHook = useGeolocalizacion();

  const [distritoActivoId, setDistritoActivoId] = useState<string>(
    () => leerDistritoDesdeUrl(window.location.search).id
  );
  const [pestana, setPestana] = useState<'cuencas' | 'rutas'>('cuencas');
  const [panelEscritorioAbierto, setPanelEscritorioAbierto] = useState(true);
  const [hojaMovilExpandida, setHojaMovilExpandida] = useState(false);
  const [capasAbierto, setCapasAbierto] = useState(false);
  const [cuencaSeleccionadaId, setCuencaSeleccionadaId] = useState<string | null>(null);
  const [errorTesela, setErrorTesela] = useState<string | null>(null);
  const [eligiendoPuntoEta, setEligiendoPuntoEta] = useState(false);

  // Modo Ruta
  const [rutaActivaId, setRutaActivaId] = useState<string>(
    RUTAS_GEO.features[0]?.properties.id ?? 'piura-paita'
  );
  const [velocidadRuta, setVelocidadRuta] = useState<number>(60);

  // Capas visibles (3D apagado por defecto en móvil — SPEC §5.1)
  const [capas, setCapas] = useState<CapasVisibles>({
    radar: true,
    sateliteIr: true,
    sateliteImerg: false,
    modelo: true,
    cuencas: true,
    rutas: false,
    reportes: true,
    modo3d: false,
  });

  // Línea de tiempo (solo cuadros pasados observados)
  const [reproduciendo, setReproduciendo] = useState(false);
  const [indiceRadar, setIndiceRadar] = useState(0);
  const [indiceIr, setIndiceIr] = useState(0);

  // Flujo de reporte ciudadano
  const [reporteAbierto, setReporteAbierto] = useState(false);
  const [coordReporte, setCoordReporte] = useState<{ lat: number; lon: number }>({
    lat: CENTRO_PIURA.lat,
    lon: CENTRO_PIURA.lon,
  });

  const distritoActivo = useMemo(
    () => obtenerDistritoPorId(distritoActivoId),
    [distritoActivoId]
  );

  // Sincronizar URL compartible (?distrito=...) y título de pestaña al cambiar distrito
  useEffect(() => {
    const nuevaUrl = construirUrlDistrito(distritoActivo);
    window.history.replaceState(null, '', nuevaUrl);
    document.title =
      distritoActivo.id === 'piura_centro'
        ? 'Piura Lluvias — Monitor de Lluvias y Aniegos'
        : `${distritoActivo.nombre} — Piura Lluvias`;
  }, [distritoActivo]);

  const cambiarDistrito = useCallback((id: string) => {
    setDistritoActivoId(id);
    setCuencaSeleccionadaId(null);
  }, []);

  const cuadrosRadar = radarHook.datos?.contrato.valor?.cuadros_pasados ?? [];
  const tiemposIr = sateliteHook.datos?.contrato.valor?.ir.tiempos_disponibles ?? [];
  const sinCoberturaRadar = radarHook.datos?.contrato.valor?.cobertura === 'SIN_COBERTURA';
  const reportesHabilitados = reportesHook.datos?.reportes_habilitados ?? false;

  useEffect(() => {
    if (cuadrosRadar.length > 0) {
      setIndiceRadar(cuadrosRadar.length - 1);
    }
  }, [cuadrosRadar.length]);

  useEffect(() => {
    if (tiemposIr.length > 0) {
      setIndiceIr(tiemposIr.length - 1);
    }
  }, [tiemposIr.length]);

  useEffect(() => {
    if (sinCoberturaRadar) {
      setCapas((prev) => (prev.sateliteIr ? prev : { ...prev, sateliteIr: true }));
    }
  }, [sinCoberturaRadar]);

  useEffect(() => {
    if (pestana === 'rutas') {
      setCapas((prev) => (prev.rutas ? prev : { ...prev, rutas: true }));
    }
  }, [pestana]);

  useEffect(() => {
    if (geoHook.ubicacion?.dentro_area && geoHook.ubicacion.origen === 'gps') {
      setCoordReporte({
        lat: geoHook.ubicacion.lat,
        lon: geoHook.ubicacion.lon,
      });
    }
  }, [geoHook.ubicacion]);

  const fuenteTimeline: 'radar' | 'satelite_ir' =
    !sinCoberturaRadar && capas.radar && cuadrosRadar.length > 0 ? 'radar' : 'satelite_ir';

  const tiemposTimeline = useMemo(
    () =>
      fuenteTimeline === 'radar'
        ? cuadrosRadar.map((c) => c.hora_generacion_utc)
        : tiemposIr,
    [fuenteTimeline, cuadrosRadar, tiemposIr]
  );

  useEffect(() => {
    if (!reproduciendo || tiemposTimeline.length <= 1) return;
    const id = setInterval(() => {
      if (fuenteTimeline === 'radar') {
        setIndiceRadar((prev) => (prev + 1) % cuadrosRadar.length);
      } else {
        setIndiceIr((prev) => (prev + 1) % tiemposIr.length);
      }
    }, 850);
    return () => clearInterval(id);
  }, [reproduciendo, fuenteTimeline, cuadrosRadar.length, tiemposIr.length, tiemposTimeline.length]);

  const rutaActivaFeature = useMemo(
    () => RUTAS_GEO.features.find((r) => r.properties.id === rutaActivaId) ?? RUTAS_GEO.features[0],
    [rutaActivaId]
  );

  const evaluacionRutaActiva = useMemo(() => {
    if (!rutaActivaFeature) return null;
    const snapVal = snapshotHook.datos?.contrato.valor;
    const caducado = snapshotHook.datos?.contrato.estado === 'SIN_DATOS' || !snapVal;
    return evaluarRuta(
      rutaActivaFeature,
      velocidadRuta,
      snapVal?.puntos_principales ?? [],
      snapVal?.celdas_auxiliares ?? [],
      reportesHook.datos?.reportes ?? [],
      caducado
    );
  }, [rutaActivaFeature, velocidadRuta, snapshotHook.datos, reportesHook.datos?.reportes]);

  const reintentarTodo = useCallback(() => {
    setErrorTesela(null);
    void snapshotHook.reintentar();
    void radarHook.reintentar();
    void sateliteHook.reintentar();
    void reportesHook.reintentar();
  }, [snapshotHook, radarHook, sateliteHook, reportesHook]);

  const cambiarCapa = useCallback((clave: keyof CapasVisibles, valor: boolean) => {
    setCapas((prev) => ({ ...prev, [clave]: valor }));
  }, []);

  const modoSeleccionMapa: ModoSeleccionMapa = eligiendoPuntoEta
    ? 'ubicacion_eta'
    : reporteAbierto && reportesHabilitados
      ? 'reporte'
      : null;

  const manejarClicCoordenadaMapa = useCallback(
    (lat: number, lon: number) => {
      if (eligiendoPuntoEta) {
        geoHook.fijarUbicacionManual(
          lat,
          lon,
          `Punto en el mapa (${lat.toFixed(3)}, ${lon.toFixed(3)})`
        );
        setEligiendoPuntoEta(false);
        return;
      }
      if (reporteAbierto) {
        setCoordReporte({ lat, lon });
      }
    },
    [eligiendoPuntoEta, geoHook, reporteAbierto]
  );

  const puntoDistritoActivo = useMemo(() => {
    const lista = snapshotHook.datos?.contrato.valor?.puntos_principales ?? [];
    return lista.find((p) => p.id === distritoActivo.id) ?? lista[0] ?? null;
  }, [snapshotHook.datos?.contrato.valor?.puntos_principales, distritoActivo.id]);
  const reportesLista = reportesHook.datos?.reportes ?? [];

  return (
    <div className="flex h-full w-full flex-col bg-fondo text-texto overflow-hidden">
      <BarraSuperior
        snapshot={snapshotHook.datos}
        radar={radarHook.datos}
        satelite={sateliteHook.datos}
        cargando={snapshotHook.cargando || radarHook.cargando || sateliteHook.cargando}
        sinConexion={snapshotHook.sinConexion}
        distritoActivo={distritoActivo}
        onCambiarDistrito={cambiarDistrito}
        onReintentarTodo={reintentarTodo}
        onToggleCapas={() => setCapasAbierto((v) => !v)}
        capasAbierto={capasAbierto}
      />

      <AvisoNoOficial compacto />

      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Panel lateral escritorio (≥ 1024px) */}
        <aside
          aria-label="Panel de zonas inundables y rutas"
          className={`hidden lg:flex flex-col border-r border-borde bg-superficie transition-all duration-200 ${
            panelEscritorioAbierto ? 'w-[360px] shrink-0' : 'w-0 overflow-hidden border-r-0'
          }`}
        >
          <div className="flex border-b border-borde p-1.5 gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setPestana('cuencas')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                pestana === 'cuencas'
                  ? 'bg-acento text-fondo'
                  : 'text-texto2 hover:bg-fondo hover:text-texto'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              Zonas (15)
            </button>
            <button
              type="button"
              onClick={() => setPestana('rutas')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                pestana === 'rutas'
                  ? 'bg-acento text-fondo'
                  : 'text-texto2 hover:bg-fondo hover:text-texto'
              }`}
            >
              <RouteIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Rutas (3)
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {pestana === 'cuencas' ? (
              <PanelCuencas
                snapshot={snapshotHook.datos}
                cargando={snapshotHook.cargando}
                error={snapshotHook.error}
                reportes={reportesLista}
                distritoActivo={distritoActivo}
                cuencaSeleccionadaId={cuencaSeleccionadaId}
                eligiendoPuntoEta={eligiendoPuntoEta}
                onSeleccionarCuenca={setCuencaSeleccionadaId}
                onCambiarDistrito={cambiarDistrito}
                onReintentar={() => void snapshotHook.reintentar()}
                ubicacionUsuario={geoHook.ubicacion}
                cargandoGeo={geoHook.cargando}
                errorGeo={geoHook.error}
                onSolicitarGeo={geoHook.solicitar}
                onElegirUbicacionManual={geoHook.fijarUbicacionManual}
                onToggleElegirEnMapa={() => {
                  setReporteAbierto(false);
                  setEligiendoPuntoEta((v) => !v);
                }}
              />
            ) : (
              <ModoRuta
                rutas={RUTAS_GEO.features}
                rutaActivaId={rutaActivaId}
                velocidadKmh={velocidadRuta}
                evaluacion={evaluacionRutaActiva}
                onCambiarRuta={setRutaActivaId}
                onCambiarVelocidad={setVelocidadRuta}
              />
            )}
          </div>
        </aside>

        {/* Botón colapsar/expandir panel en escritorio */}
        <button
          type="button"
          onClick={() => setPanelEscritorioAbierto((v) => !v)}
          aria-label={panelEscritorioAbierto ? 'Ocultar panel lateral' : 'Mostrar panel lateral'}
          className="hidden lg:flex absolute top-3 z-20 h-9 w-7 items-center justify-center rounded-r-lg border border-l-0 border-borde bg-superficie/95 text-texto2 hover:text-acento shadow-md transition"
          style={{ left: panelEscritorioAbierto ? '360px' : '0px' }}
        >
          {panelEscritorioAbierto ? (
            <ChevronLeft className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </button>

        {/* Mapa principal */}
        <main className="relative flex-1 min-w-0 h-full">
          <MapaBase
            capas={capas}
            cuencas={snapshotHook.datos?.contrato.valor?.cuencas ?? []}
            puntosModelo={snapshotHook.datos?.contrato.valor?.puntos_principales ?? []}
            horaDatoModeloUtc={snapshotHook.datos?.contrato.hora_dato_utc ?? null}
            radar={radarHook.datos}
            satelite={sateliteHook.datos}
            reportes={reportesLista}
            reportesHabilitados={reportesHabilitados}
            evaluacionRutaActiva={evaluacionRutaActiva}
            indiceCuadroRadar={indiceRadar}
            indiceCuadroIr={indiceIr}
            cuencaSeleccionadaId={cuencaSeleccionadaId}
            distritoEnfocado={{
              id: distritoActivo.id,
              lat: distritoActivo.lat,
              lon: distritoActivo.lon,
            }}
            modoSeleccionMapa={modoSeleccionMapa}
            ubicacionSeleccionada={coordReporte}
            ubicacionEtaManual={
              geoHook.ubicacion?.dentro_area
                ? { lat: geoHook.ubicacion.lat, lon: geoHook.ubicacion.lon }
                : null
            }
            onSeleccionarCuenca={setCuencaSeleccionadaId}
            onElegirCoordenadaMapa={manejarClicCoordenadaMapa}
            onConfirmarReporte={(id) => reportesHook.confirmarReporte(id)}
            onErrorTesela={setErrorTesela}
          />

          {/* Cartel fijo obligatorio cuando RainViewer no tiene cobertura sobre Piura */}
          {sinCoberturaRadar && (
            <div
              role="status"
              className="pointer-events-auto absolute top-3 left-3 right-14 lg:left-10 lg:max-w-lg z-10 flex items-start gap-2 rounded-xl border border-alto/50 bg-superficie/95 px-3 py-2 text-xs text-alto shadow-lg backdrop-blur"
            >
              <AlertOctagon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">{CARTEL_SIN_COBERTURA_RADAR}</p>
                <p className="text-[11px] text-texto2 mt-0.5">
                  Respaldo activo: Satélite NASA de nubes en vivo + pronóstico Open-Meteo.
                </p>
              </div>
            </div>
          )}

          {errorTesela && (
            <div
              role="alert"
              className="absolute top-20 left-3 right-14 lg:left-10 lg:max-w-lg z-10 rounded-xl border border-critico/50 bg-critico/15 px-3 py-2 text-xs text-critico backdrop-blur"
            >
              {errorTesela}
            </div>
          )}

          {/* Leyenda visual obligatoria de las capas activas */}
          <div className="hidden sm:block absolute left-3 bottom-24 lg:left-4 lg:bottom-24 z-10">
            <LeyendaMapa
              capas={capas}
              radar={radarHook.datos}
              satelite={sateliteHook.datos}
            />
          </div>

          {/* Línea de tiempo flotante (solo imágenes reales pasadas) */}
          <div className="absolute left-3 right-20 bottom-[108px] lg:bottom-4 lg:left-4 lg:right-24 lg:max-w-md z-10">
            <LineaTiempo
              fuenteActiva={fuenteTimeline}
              etiquetaFuente={
                fuenteTimeline === 'radar'
                  ? 'Radar de lluvia RainViewer'
                  : 'Satélite NASA (nubes)'
              }
              tiemposUtc={tiemposTimeline}
              indiceActual={fuenteTimeline === 'radar' ? indiceRadar : indiceIr}
              reproduciendo={reproduciendo}
              onCambiarIndice={(idx) => {
                setReproduciendo(false);
                if (fuenteTimeline === 'radar') setIndiceRadar(idx);
                else setIndiceIr(idx);
              }}
              onToggleReproducir={() => setReproduciendo((v) => !v)}
            />
          </div>

          {/* Botón táctil de reporte ciudadano (64px; degradación segura si no hay Supabase) */}
          {!reporteAbierto && (
            <button
              type="button"
              onClick={() => {
                setEligiendoPuntoEta(false);
                setReporteAbierto(true);
              }}
              disabled={snapshotHook.sinConexion}
              aria-label="Reportar lluvia o calle anegada"
              className={`absolute right-3 bottom-[108px] lg:bottom-8 lg:right-5 z-20 flex h-16 w-16 flex-col items-center justify-center rounded-2xl shadow-2xl transition disabled:opacity-45 ${
                reportesHabilitados
                  ? 'bg-acento text-fondo hover:brightness-110'
                  : 'border border-borde bg-superficie/95 text-texto2 hover:text-texto'
              }`}
            >
              <Plus className="h-6 w-6 stroke-[2.5]" aria-hidden="true" />
              <span className="text-[10px] font-bold leading-none mt-0.5">Reportar</span>
            </button>
          )}
        </main>
      </div>

      {/* Hoja inferior móvil / tablet (< 1024px) */}
      <section
        aria-label="Resumen táctico y cuencas en móvil"
        className={`lg:hidden fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl border-t border-borde bg-superficie shadow-2xl transition-all duration-200 safe-pb ${
          hojaMovilExpandida ? 'h-[78vh]' : 'h-[96px]'
        }`}
      >
        <button
          type="button"
          onClick={() => setHojaMovilExpandida((v) => !v)}
          aria-expanded={hojaMovilExpandida}
          aria-label={hojaMovilExpandida ? 'Contraer resumen móvil' : 'Expandir resumen móvil'}
          className="flex shrink-0 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded bg-fondo px-1.5 py-0.5 font-mono text-[11px] font-bold text-acento border border-borde tabular-nums">
                24 h:{' '}
                {puntoDistritoActivo?.metricas.a24_mm !== null &&
                puntoDistritoActivo?.metricas.a24_mm !== undefined
                  ? `${puntoDistritoActivo.metricas.a24_mm.toFixed(1)} mm`
                  : '—'}
              </span>
              <span className="font-mono text-xs text-texto2 tabular-nums">
                3 d:{' '}
                {puntoDistritoActivo?.metricas.a72_mm !== null &&
                puntoDistritoActivo?.metricas.a72_mm !== undefined
                  ? `${puntoDistritoActivo.metricas.a72_mm.toFixed(1)} mm`
                  : '—'}
              </span>
              <span className="text-[11px] text-texto2 truncate">
                · {distritoActivo.nombre}
              </span>
            </div>
            <p className="mt-1 truncate text-xs text-texto">
              Toca para ver lluvia del modelo, satélite NASA y 15 zonas de referencia
            </p>
          </div>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-borde bg-fondo text-texto2">
            {hojaMovilExpandida ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </span>
        </button>

        {hojaMovilExpandida && (
          <div className="flex flex-1 flex-col min-h-0 border-t border-borde">
            <div className="flex border-b border-borde p-1.5 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPestana('cuencas')}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold ${
                  pestana === 'cuencas' ? 'bg-acento text-fondo' : 'text-texto2'
                }`}
              >
                Zonas (15)
              </button>
              <button
                type="button"
                onClick={() => setPestana('rutas')}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold ${
                  pestana === 'rutas' ? 'bg-acento text-fondo' : 'text-texto2'
                }`}
              >
                Rutas (3)
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <div className="sm:hidden px-3 pt-2.5">
                <LeyendaMapa
                  capas={capas}
                  radar={radarHook.datos}
                  satelite={sateliteHook.datos}
                />
              </div>
              {pestana === 'cuencas' ? (
                <PanelCuencas
                  snapshot={snapshotHook.datos}
                  cargando={snapshotHook.cargando}
                  error={snapshotHook.error}
                  reportes={reportesLista}
                  distritoActivo={distritoActivo}
                  cuencaSeleccionadaId={cuencaSeleccionadaId}
                  eligiendoPuntoEta={eligiendoPuntoEta}
                  onSeleccionarCuenca={(id) => {
                    setCuencaSeleccionadaId(id);
                    setHojaMovilExpandida(false);
                  }}
                  onCambiarDistrito={cambiarDistrito}
                  onReintentar={() => void snapshotHook.reintentar()}
                  ubicacionUsuario={geoHook.ubicacion}
                  cargandoGeo={geoHook.cargando}
                  errorGeo={geoHook.error}
                  onSolicitarGeo={geoHook.solicitar}
                  onElegirUbicacionManual={geoHook.fijarUbicacionManual}
                  onToggleElegirEnMapa={() => {
                    setReporteAbierto(false);
                    setHojaMovilExpandida(false);
                    setEligiendoPuntoEta((v) => !v);
                  }}
                />
              ) : (
                <ModoRuta
                  rutas={RUTAS_GEO.features}
                  rutaActivaId={rutaActivaId}
                  velocidadKmh={velocidadRuta}
                  evaluacion={evaluacionRutaActiva}
                  onCambiarRuta={setRutaActivaId}
                  onCambiarVelocidad={setVelocidadRuta}
                />
              )}
            </div>
          </div>
        )}
      </section>

      <PanelCapas
        abierto={capasAbierto}
        capas={capas}
        radar={radarHook.datos}
        satelite={sateliteHook.datos}
        onCambiarCapa={cambiarCapa}
        onCerrar={() => setCapasAbierto(false)}
      />

      <HojaReporte
        abierto={reporteAbierto}
        coordenada={coordReporte}
        modoAlmacen={reportesHook.datos?.modo ?? 'no_configurado'}
        reportesHabilitados={reportesHabilitados}
        motivoNoDisponible={reportesHook.datos?.motivo_no_disponible}
        notaHabilitada={reportesHook.datos?.nota_habilitada ?? false}
        turnstileRequerido={reportesHook.datos?.turnstile_requerido ?? true}
        sinConexion={snapshotHook.sinConexion}
        onCerrar={() => setReporteAbierto(false)}
        onUsarGps={geoHook.solicitar}
        onEnviar={reportesHook.crearReporte}
      />
    </div>
  );
}

export default App;
