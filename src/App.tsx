import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LocateFixed,
  MapPin,
  Plus,
  Route as RouteIcon,
  X,
} from 'lucide-react';
import rutasRaw from '../data/rutas.geojson';
import { CARTEL_SIN_COBERTURA_RADAR, CENTRO_PIURA } from '../shared/constantes.ts';
import { evaluarRuta } from '../shared/reglas/eta.ts';
import { clasificarIntensidadLluvia } from '../shared/reglas/lluvia.ts';
import {
  describirMovimientoNubes,
  interpolarMallaBilineal,
  vectorUVAMovimientoNubes,
} from '../shared/reglas/viento.ts';
import type { PuntoGrillaEstado, RutasGeoJSON } from '../shared/tipos.ts';
import { AvisoNoOficial } from './componentes/AvisoNoOficial.tsx';
import { BarraSuperior } from './componentes/BarraSuperior.tsx';
import { HojaReporte } from './componentes/HojaReporte.tsx';
import { LeyendaMapa } from './componentes/LeyendaMapa.tsx';
import { LineaTiempo } from './componentes/LineaTiempo.tsx';
import { ModoRuta } from './componentes/ModoRuta.tsx';
import { PanelCapas } from './componentes/PanelCapas.tsx';
import { PanelCuencas } from './componentes/PanelCuencas.tsx';
import { useGeolocalizacion, type UbicacionUsuario } from './hooks/useGeolocalizacion.ts';
import { useMallaViento } from './hooks/useMallaViento.ts';
import { usePuntoPeru } from './hooks/usePuntoPeru.ts';
import { useRadar } from './hooks/useRadar.ts';
import { useReportes } from './hooks/useReportes.ts';
import { useSatelite } from './hooks/useSatelite.ts';
import { useSnapshot } from './hooks/useSnapshot.ts';
import {
  ciudadMasCercana,
  construirUrlDistrito,
  DISTRITOS_DISPONIBLES,
  DISTRITO_DEFECTO,
  leerDistritoDesdeUrl,
  obtenerDistritoPorId,
} from './lib/distritos.ts';
import {
  MapaBase,
  type CapasVisibles,
  type ModoSeleccionMapa,
  type VueloMapaObjetivo,
} from './mapa/MapaBase.tsx';

const RUTAS_GEO = rutasRaw as RutasGeoJSON;

export function App() {
  const snapshotHook = useSnapshot();
  const radarHook = useRadar();
  const sateliteHook = useSatelite();
  const reportesHook = useReportes();
  const mallaVientoHook = useMallaViento();
  const geoHook = useGeolocalizacion();

  const [distritoActivoId, setDistritoActivoId] = useState<string>(
    () => leerDistritoDesdeUrl(window.location.search).id
  );
  const [centroMapa, setCentroMapa] = useState<{ lat: number; lon: number; bearing: number }>(() => {
    const inicial = leerDistritoDesdeUrl(window.location.search);
    return { lat: inicial.lat, lon: inicial.lon, bearing: 0 };
  });
  const [focoPersonalizado, setFocoPersonalizado] = useState<UbicacionUsuario | null>(null);
  const [vueloObjetivo, setVueloObjetivo] = useState<VueloMapaObjetivo | null>(() => {
    const inicial = leerDistritoDesdeUrl(window.location.search);
    return {
      clave: `distrito:${inicial.id}`,
      lat: inicial.lat,
      lon: inicial.lon,
      zoom: inicial.id === 'piura_centro' ? 11.8 : inicial.esPiura ? 11.4 : 11.2,
    };
  });

  const [pestana, setPestana] = useState<'cuencas' | 'rutas'>('cuencas');
  const [panelEscritorioAbierto, setPanelEscritorioAbierto] = useState(true);
  const [hojaMovilExpandida, setHojaMovilExpandida] = useState(false);
  const [capasAbierto, setCapasAbierto] = useState(false);
  const [cuencaSeleccionadaId, setCuencaSeleccionadaId] = useState<string | null>(null);
  const [errorTesela, setErrorTesela] = useState<string | null>(null);
  const [eligiendoPuntoEta, setEligiendoPuntoEta] = useState(false);

  // Modo Ruta (Piura)
  const [rutaActivaId, setRutaActivaId] = useState<string>(
    RUTAS_GEO.features[0]?.properties.id ?? 'piura-paita'
  );
  const [velocidadRuta, setVelocidadRuta] = useState<number>(60);

  // Capas visibles (flujo animado de nubes encendido por defecto; 3D apagado por defecto en móvil)
  const [capas, setCapas] = useState<CapasVisibles>({
    flujoNubes: true,
    radar: true,
    sateliteIr: true,
    sateliteImerg: false,
    modelo: true,
    cuencas: true,
    rutas: false,
    reportes: true,
    modo3d: false,
  });

  // Opacidad equilibrada de nubes NASA GIBS (~0.75 por defecto para ver relieve/carreteras debajo)
  const [opacidadNubes, setOpacidadNubes] = useState<number>(0.75);

  // Línea de tiempo satelital con Auto-Play fluido al cargar y velocidad 1x / 2x
  const [reproduciendo, setReproduciendo] = useState(true);
  const [velocidadTimeline, setVelocidadTimeline] = useState<1 | 2>(1);
  const [indiceRadar, setIndiceRadar] = useState(0);
  const [indiceIr, setIndiceIr] = useState(0);

  // Flujo de reporte ciudadano (exclusivo del bounding box de Piura)
  const [reporteAbierto, setReporteAbierto] = useState(false);
  const [coordReporte, setCoordReporte] = useState<{ lat: number; lon: number }>({
    lat: CENTRO_PIURA.lat,
    lon: CENTRO_PIURA.lon,
  });

  const distritoActivo = useMemo(
    () => obtenerDistritoPorId(distritoActivoId),
    [distritoActivoId]
  );

  // ¿Estamos fuera del módulo especial de Piura (100 km)?
  const enModoPeru = focoPersonalizado ? !focoPersonalizado.dentro_piura : !distritoActivo.esPiura;

  // Coordenadas para consulta puntual en Open-Meteo (/api/punto) cuando hay GPS/toque o ciudad fuera de Piura
  const coordsConsultaPeru = useMemo(() => {
    if (focoPersonalizado?.dentro_peru) {
      return { lat: focoPersonalizado.lat, lon: focoPersonalizado.lon };
    }
    if (!distritoActivo.esPiura) {
      return { lat: distritoActivo.lat, lon: distritoActivo.lon };
    }
    return null;
  }, [focoPersonalizado, distritoActivo]);

  const puntoPeruHook = usePuntoPeru(coordsConsultaPeru);

  // Sincronizar URL compartible (?distrito=...) y título de pestaña
  useEffect(() => {
    const nuevaUrl = construirUrlDistrito(distritoActivo);
    window.history.replaceState(null, '', nuevaUrl);
    document.title =
      distritoActivo.id === 'piura_centro'
        ? 'Piura Lluvias — Monitor de Lluvias en Vivo'
        : `${distritoActivo.nombre} — Piura Lluvias`;
  }, [distritoActivo]);

  const cambiarDistrito = useCallback((id: string) => {
    const nuevo = obtenerDistritoPorId(id);
    setDistritoActivoId(nuevo.id);
    setFocoPersonalizado(null);
    setCuencaSeleccionadaId(null);
    geoHook.cerrarAvisoError();
    if (!nuevo.esPiura) {
      setPestana('cuencas');
    }
    setVueloObjetivo({
      clave: `distrito:${nuevo.id}:${Date.now()}`,
      lat: nuevo.lat,
      lon: nuevo.lon,
      zoom: nuevo.id === 'piura_centro' ? 11.8 : nuevo.esPiura ? 11.4 : 11.2,
    });
  }, [geoHook]);

  const volverAPiura = useCallback(() => {
    cambiarDistrito(DISTRITO_DEFECTO.id);
  }, [cambiarDistrito]);

  /**
   * Handler directo de clic para GPS compatible con Safari iOS:
   * invoca `geoHook.solicitar` sincrónicamente en el mismo ciclo del evento.
   */
  const manejarSolicitarGps = useCallback(() => {
    geoHook.solicitar((ubic) => {
      setFocoPersonalizado(ubic);
      setCuencaSeleccionadaId(null);
      const cercana = ciudadMasCercana(ubic.lat, ubic.lon);
      if (cercana.distanciaKm <= 35) {
        setDistritoActivoId(cercana.opcion.id);
      }
      if (!ubic.dentro_piura) {
        setPestana('cuencas');
      } else {
        setCoordReporte({ lat: ubic.lat, lon: ubic.lon });
      }
      setVueloObjetivo({
        clave: `gps:${ubic.lat.toFixed(4)}:${ubic.lon.toFixed(4)}:${Date.now()}`,
        lat: ubic.lat,
        lon: ubic.lon,
        zoom: 12.2,
      });
    });
  }, [geoHook]);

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

  const fuenteTimeline: 'radar' | 'satelite_ir' =
    !sinCoberturaRadar && capas.radar && cuadrosRadar.length > 0 ? 'radar' : 'satelite_ir';

  const tiemposTimeline = useMemo(
    () =>
      fuenteTimeline === 'radar'
        ? cuadrosRadar.map((c) => c.hora_generacion_utc)
        : tiemposIr,
    [fuenteTimeline, cuadrosRadar, tiemposIr]
  );

  const indiceActualTimeline = fuenteTimeline === 'radar' ? indiceRadar : indiceIr;

  // Bucle fluido estilo radar UDEP con pausa de 1.5 s en el cuadro más reciente (12/12)
  useEffect(() => {
    const total = tiemposTimeline.length;
    if (!reproduciendo || total <= 1) return;

    const esUltimoCuadro = indiceActualTimeline >= total - 1;
    const esperaMs = esUltimoCuadro ? 1500 : velocidadTimeline === 2 ? 360 : 680;

    const timer = window.setTimeout(() => {
      if (fuenteTimeline === 'radar') {
        setIndiceRadar((prev) => (prev + 1) % cuadrosRadar.length);
      } else {
        setIndiceIr((prev) => (prev + 1) % tiemposIr.length);
      }
    }, esperaMs);

    return () => window.clearTimeout(timer);
  }, [
    reproduciendo,
    velocidadTimeline,
    indiceActualTimeline,
    fuenteTimeline,
    cuadrosRadar.length,
    tiemposIr.length,
    tiemposTimeline.length,
  ]);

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
    void mallaVientoHook.reintentar();
    puntoPeruHook.reintentar();
  }, [snapshotHook, radarHook, sateliteHook, reportesHook, mallaVientoHook, puntoPeruHook]);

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
        const etiqueta = `Punto en mapa (${lat.toFixed(3)}, ${lon.toFixed(3)})`;
        geoHook.fijarUbicacionManual(lat, lon, etiqueta);
        setFocoPersonalizado({
          lat,
          lon,
          precision_m: null,
          dentro_piura: false, // se recalcula abajo vía geoHook, o exacto:
          dentro_peru: true,
          dentro_area: true,
          origen: 'manual',
          etiqueta,
        });
        setEligiendoPuntoEta(false);
        setVueloObjetivo({
          clave: `manual:${lat.toFixed(4)}:${lon.toFixed(4)}:${Date.now()}`,
          lat,
          lon,
          zoom: 11.8,
        });
        return;
      }
      if (reporteAbierto) {
        setCoordReporte({ lat, lon });
      }
    },
    [eligiendoPuntoEta, geoHook, reporteAbierto]
  );

  // Sincronizar focoPersonalizado cuando geoHook.ubicacion se actualiza manualmente
  useEffect(() => {
    if (geoHook.ubicacion && geoHook.ubicacion.origen === 'manual' && geoHook.ubicacion.dentro_peru) {
      setFocoPersonalizado(geoHook.ubicacion);
    }
  }, [geoHook.ubicacion]);

  const puntoPiuraSeleccionado = useMemo(() => {
    const lista = snapshotHook.datos?.contrato.valor?.puntos_principales ?? [];
    return lista.find((p) => p.id === distritoActivo.id) ?? lista[0] ?? null;
  }, [snapshotHook.datos?.contrato.valor?.puntos_principales, distritoActivo.id]);

  // Métricas activas de la vista actual (Piura o cualquier ciudad/GPS del Perú)
  const metricasActivas = useMemo(() => {
    if (puntoPeruHook.datos?.contrato.valor?.metricas) {
      return puntoPeruHook.datos.contrato.valor.metricas;
    }
    return puntoPiuraSeleccionado?.metricas ?? null;
  }, [puntoPeruHook.datos, puntoPiuraSeleccionado]);

  const etiquetaUbicacionActiva = focoPersonalizado?.dentro_peru
    ? focoPersonalizado.etiqueta
    : distritoActivo.nombre;

  const puntoExternoMapa = useMemo<PuntoGrillaEstado | null>(() => {
    const val = puntoPeruHook.datos?.contrato.valor;
    if (!val) return null;
    return {
      id: focoPersonalizado ? 'ubicacion_usuario_peru' : distritoActivo.id,
      nombre: etiquetaUbicacionActiva,
      lat: val.lat,
      lon: val.lon,
      metricas: val.metricas,
      comparte_celda_con: [],
    };
  }, [puntoPeruHook.datos, focoPersonalizado, distritoActivo.id, etiquetaUbicacionActiva]);

  const mallaViento = mallaVientoHook.datos?.contrato.valor ?? null;
  const errorMallaViento = mallaVientoHook.datos?.contrato.estado === 'ERROR' || Boolean(mallaVientoHook.error);

  const manejarCambioCentroMapa = useCallback((lat: number, lon: number, bearing: number) => {
    setCentroMapa({ lat, lon, bearing });
  }, []);

  // Indicador dinámico en tiempo real al arrastrar el mapa (0 llamadas de red):
  // interpola bilinealmente (u, v) en el centro actual del mapa sobre la malla 2D de 48 nodos.
  const movimientoNubes = useMemo(() => {
    if (mallaViento) {
      const uvCentro = interpolarMallaBilineal(mallaViento, centroMapa.lat, centroMapa.lon);
      if (uvCentro) {
        return vectorUVAMovimientoNubes(uvCentro.u, uvCentro.v);
      }
      return {
        disponible: false,
        estacionario: false,
        velocidad_kmh: null,
        desde_grados: null,
        hacia_grados: null,
        cardinal: null,
        abrev: null,
        texto: 'Fuera de la malla de viento del Perú',
      };
    }
    return describirMovimientoNubes(
      metricasActivas?.viento_700hpa_kmh,
      metricasActivas?.viento_700hpa_dir
    );
  }, [
    mallaViento,
    centroMapa.lat,
    centroMapa.lon,
    metricasActivas?.viento_700hpa_kmh,
    metricasActivas?.viento_700hpa_dir,
  ]);

  const catLluviaMovil = clasificarIntensidadLluvia(metricasActivas?.intensidad_mmh);
  const reportesLista = reportesHook.datos?.reportes ?? [];

  return (
    <div className="flex h-full w-full flex-col bg-fondo text-texto overflow-hidden">
      <BarraSuperior
        snapshot={snapshotHook.datos}
        radar={radarHook.datos}
        satelite={sateliteHook.datos}
        cargando={
          snapshotHook.cargando ||
          radarHook.cargando ||
          sateliteHook.cargando ||
          puntoPeruHook.cargando
        }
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
          aria-label="Panel meteorológico y zonas inundables"
          className={`hidden lg:flex flex-col border-r border-borde bg-superficie transition-all duration-200 ${
            panelEscritorioAbierto ? 'w-[365px] shrink-0' : 'w-0 overflow-hidden border-r-0'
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
              {enModoPeru ? 'Clima Perú' : 'Zonas (15)'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (enModoPeru) volverAPiura();
                setPestana('rutas');
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                pestana === 'rutas'
                  ? 'bg-acento text-fondo'
                  : 'text-texto2 hover:bg-fondo hover:text-texto'
              }`}
            >
              <RouteIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Rutas Piura (3)
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {pestana === 'cuencas' ? (
              <PanelCuencas
                snapshot={snapshotHook.datos}
                puntoPeru={puntoPeruHook.datos}
                cargando={snapshotHook.cargando}
                cargandoPuntoPeru={puntoPeruHook.cargando}
                error={snapshotHook.error}
                reportes={reportesLista}
                distritoActivo={distritoActivo}
                enModoPeru={enModoPeru}
                etiquetaUbicacionActiva={etiquetaUbicacionActiva}
                cuencaSeleccionadaId={cuencaSeleccionadaId}
                eligiendoPuntoEta={eligiendoPuntoEta}
                onSeleccionarCuenca={setCuencaSeleccionadaId}
                onCambiarDistrito={cambiarDistrito}
                onVolverAPiura={volverAPiura}
                onReintentar={reintentarTodo}
                ubicacionUsuario={geoHook.ubicacion}
                cargandoGeo={geoHook.cargando}
                errorGeo={geoHook.error}
                onSolicitarGeo={manejarSolicitarGps}
                onElegirUbicacionManual={(lat, lon, etiq) => {
                  geoHook.fijarUbicacionManual(lat, lon, etiq);
                  setVueloObjetivo({
                    clave: `sel:${lat}:${lon}:${Date.now()}`,
                    lat,
                    lon,
                    zoom: 11.6,
                  });
                }}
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
          style={{ left: panelEscritorioAbierto ? '365px' : '0px' }}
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
            opacidadNubes={opacidadNubes}
            cuencas={snapshotHook.datos?.contrato.valor?.cuencas ?? []}
            puntosModelo={snapshotHook.datos?.contrato.valor?.puntos_principales ?? []}
            puntoExternoPeru={puntoExternoMapa}
            mallaViento={mallaViento}
            horaDatoModeloUtc={
              puntoPeruHook.datos?.contrato.hora_dato_utc ??
              snapshotHook.datos?.contrato.hora_dato_utc ??
              null
            }
            radar={radarHook.datos}
            satelite={sateliteHook.datos}
            reportes={reportesLista}
            reportesHabilitados={reportesHabilitados}
            evaluacionRutaActiva={evaluacionRutaActiva}
            indiceCuadroRadar={indiceRadar}
            indiceCuadroIr={indiceIr}
            cuencaSeleccionadaId={cuencaSeleccionadaId}
            vueloObjetivo={vueloObjetivo}
            modoSeleccionMapa={modoSeleccionMapa}
            ubicacionSeleccionada={coordReporte}
            ubicacionEtaManual={
              focoPersonalizado?.dentro_peru
                ? { lat: focoPersonalizado.lat, lon: focoPersonalizado.lon }
                : null
            }
            onSeleccionarCuenca={setCuencaSeleccionadaId}
            onElegirCoordenadaMapa={manejarClicCoordenadaMapa}
            onCambioCentroMapa={manejarCambioCentroMapa}
            onConfirmarReporte={(id) => reportesHook.confirmarReporte(id)}
            onErrorTesela={setErrorTesela}
          />

          {/* Columna superior izquierda sin colisiones (respeta controles de zoom a la derecha) */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 right-12 lg:left-10 lg:max-w-lg z-10 flex flex-col items-start gap-1.5">
            {/* 1. Indicador dinámico de dirección y movimiento de nubes (interpolado en el centro del mapa) */}
            {movimientoNubes.disponible && (
              <div
                role="status"
                title="Dirección interpolada en el centro actual del mapa (malla 2D real de 48 puntos a 700 hPa)"
                className="pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-full border border-acento/45 bg-superficie/95 px-3 py-1 text-[11px] sm:text-xs font-medium text-texto shadow-lg backdrop-blur"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-acento/20 text-acento transition-transform duration-300"
                  style={{
                    transform: movimientoNubes.estacionario
                      ? 'none'
                      : `rotate(${(movimientoNubes.hacia_grados ?? 0) - centroMapa.bearing}deg)`,
                  }}
                >
                  <ArrowUp className="h-3.5 w-3.5 stroke-[2.5]" />
                </span>
                <span className="truncate">{movimientoNubes.texto}</span>
              </div>
            )}

            {capas.flujoNubes && errorMallaViento && !mallaViento && (
              <div
                role="status"
                className="pointer-events-auto rounded-full border border-moderado/50 bg-superficie/95 px-3 py-1 text-[11px] text-moderado shadow-lg backdrop-blur"
              >
                Malla de viento en altura no disponible temporalmente (sin simular corrientes)
              </div>
            )}

            {/* 2. Aviso discreto de Modo Perú cuando se visualiza otra ciudad fuera de Piura */}
            {enModoPeru && (
              <div
                role="status"
                className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-acento/45 bg-superficie/95 px-3 py-1.5 text-[11px] text-texto shadow-lg backdrop-blur"
              >
                <span>
                  <strong className="text-acento">Modo Perú activo</strong> · Monitoreo de cuencas ciegas disponible solo en Piura
                </span>
                <button
                  type="button"
                  onClick={volverAPiura}
                  className="inline-flex items-center gap-1 rounded-md bg-acento px-2 py-0.5 text-[11px] font-bold text-fondo hover:brightness-110 transition"
                >
                  <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                  Volver a Piura
                </button>
              </div>
            )}

            {/* 3. Cartel compacto cuando RainViewer no tiene cobertura sobre Piura */}
            {!enModoPeru && sinCoberturaRadar && (
              <div
                role="status"
                className="pointer-events-auto flex items-start gap-2 rounded-xl border border-alto/50 bg-superficie/95 px-2.5 py-1.5 text-[11px] text-alto shadow-lg backdrop-blur"
              >
                <AlertOctagon className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-snug">
                  <span className="font-semibold">{CARTEL_SIN_COBERTURA_RADAR}</span>{' '}
                  <span className="hidden sm:inline text-texto2">
                    Respaldo activo: Satélite NASA + Open-Meteo.
                  </span>
                </p>
              </div>
            )}

            {errorTesela && (
              <div
                role="alert"
                className="pointer-events-auto rounded-xl border border-critico/50 bg-critico/15 px-3 py-1.5 text-xs text-critico backdrop-blur"
              >
                {errorTesela}
              </div>
            )}

            {/* 4. Tarjeta de ayuda rápida cuando falla GPS en iPhone Safari / móvil */}
            {geoHook.error && (
              <div
                role="alert"
                className="pointer-events-auto w-full max-w-sm rounded-xl border border-moderado/60 bg-superficie/95 p-2.5 text-xs shadow-xl backdrop-blur space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] leading-snug text-moderado font-medium">
                    {geoHook.error}
                  </p>
                  <button
                    type="button"
                    onClick={geoHook.cerrarAvisoError}
                    aria-label="Cerrar aviso de ubicación"
                    className="rounded p-0.5 text-texto2 hover:text-texto"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-acento shrink-0" aria-hidden="true" />
                  <select
                    aria-label="Seleccionar ciudad o distrito manualmente"
                    value={distritoActivo.id}
                    onChange={(e) => cambiarDistrito(e.target.value)}
                    className="flex-1 rounded-lg border border-borde bg-fondo px-2 py-1 text-xs text-texto focus:border-acento focus:outline-none"
                  >
                    {DISTRITOS_DISPONIBLES.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nombre} ({d.region})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Leyenda visual obligatoria de las capas activas */}
          <div className="hidden sm:block absolute left-3 bottom-24 lg:left-4 lg:bottom-24 z-10">
            <LeyendaMapa
              capas={capas}
              radar={radarHook.datos}
              satelite={sateliteHook.datos}
            />
          </div>

          {/* Línea de tiempo flotante (respeta margen derecho para no pisar GPS ni + Reportar en 390px) */}
          <div className="absolute left-2.5 right-[74px] bottom-[102px] lg:bottom-4 lg:left-4 lg:right-24 lg:max-w-md z-10">
            <LineaTiempo
              fuenteActiva={fuenteTimeline}
              etiquetaFuente={
                fuenteTimeline === 'radar'
                  ? 'Radar RainViewer'
                  : 'Satélite NASA (nubes)'
              }
              tiemposUtc={tiemposTimeline}
              indiceActual={indiceActualTimeline}
              reproduciendo={reproduciendo}
              velocidad={velocidadTimeline}
              onCambiarIndice={(idx) => {
                setReproduciendo(false);
                if (fuenteTimeline === 'radar') setIndiceRadar(idx);
                else setIndiceIr(idx);
              }}
              onToggleReproducir={() => setReproduciendo((v) => !v)}
              onToggleVelocidad={() => setVelocidadTimeline((v) => (v === 1 ? 2 : 1))}
            />
          </div>

          {/* Columna flotante inferior derecha: Botón circular GPS (iOS Safari ready) + Botón Reportar */}
          <div className="absolute right-2.5 bottom-[102px] lg:bottom-10 lg:right-5 z-20 flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={manejarSolicitarGps}
              disabled={geoHook.cargando}
              title="Mi ubicación (GPS)"
              aria-label="Ir a mi ubicación actual con GPS"
              className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-xl transition active:scale-95 ${
                focoPersonalizado?.origen === 'gps'
                  ? 'border-acento bg-acento text-fondo'
                  : 'border-acento/50 bg-superficie/95 text-acento hover:bg-fondo'
              } disabled:opacity-60`}
            >
              <LocateFixed
                className={`h-5 w-5 ${geoHook.cargando ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>

            {!reporteAbierto && !enModoPeru && (
              <button
                type="button"
                onClick={() => {
                  setEligiendoPuntoEta(false);
                  setReporteAbierto(true);
                }}
                disabled={snapshotHook.sinConexion}
                aria-label="Reportar lluvia o calle anegada en Piura"
                className={`flex h-14 w-14 sm:h-16 sm:w-16 flex-col items-center justify-center rounded-2xl shadow-2xl transition disabled:opacity-45 ${
                  reportesHabilitados
                    ? 'bg-acento text-fondo hover:brightness-110'
                    : 'border border-borde bg-superficie/95 text-texto2 hover:text-texto'
                }`}
              >
                <Plus className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5]" aria-hidden="true" />
                <span className="text-[10px] font-bold leading-none mt-0.5">Reportar</span>
              </button>
            )}
          </div>
        </main>
      </div>

      {/* Hoja inferior móvil / tablet (< 1024px) */}
      <section
        aria-label="Resumen meteorológico y zonas en móvil"
        className={`lg:hidden fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl border-t border-borde bg-superficie shadow-2xl transition-all duration-200 safe-pb ${
          hojaMovilExpandida ? 'h-[78vh]' : 'h-[92px]'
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
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="rounded bg-fondo px-1.5 py-0.5 font-mono text-[11px] font-bold text-acento border border-borde tabular-nums">
                {metricasActivas?.intensidad_mmh !== null &&
                metricasActivas?.intensidad_mmh !== undefined
                  ? `${metricasActivas.intensidad_mmh.toFixed(1)} mm/h`
                  : '— mm/h'}
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${catLluviaMovil.clasePill}`}
              >
                {catLluviaMovil.etiqueta}
              </span>
              <span className="font-mono text-[11px] text-texto2 tabular-nums">
                · 24h:{' '}
                {metricasActivas?.a24_mm !== null && metricasActivas?.a24_mm !== undefined
                  ? `${metricasActivas.a24_mm.toFixed(1)} mm`
                  : '—'}
              </span>
              <span className="text-[11px] text-texto2 truncate">
                · {etiquetaUbicacionActiva}
              </span>
            </div>
            <p className="mt-1 truncate text-xs text-texto">
              {movimientoNubes.disponible
                ? movimientoNubes.texto
                : 'Toca para ver detalles de lluvia, satélite NASA y zonas'}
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
                {enModoPeru ? 'Clima Perú' : 'Zonas (15)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (enModoPeru) volverAPiura();
                  setPestana('rutas');
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold ${
                  pestana === 'rutas' ? 'bg-acento text-fondo' : 'text-texto2'
                }`}
              >
                Rutas Piura (3)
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
                  puntoPeru={puntoPeruHook.datos}
                  cargando={snapshotHook.cargando}
                  cargandoPuntoPeru={puntoPeruHook.cargando}
                  error={snapshotHook.error}
                  reportes={reportesLista}
                  distritoActivo={distritoActivo}
                  enModoPeru={enModoPeru}
                  etiquetaUbicacionActiva={etiquetaUbicacionActiva}
                  cuencaSeleccionadaId={cuencaSeleccionadaId}
                  eligiendoPuntoEta={eligiendoPuntoEta}
                  onSeleccionarCuenca={(id) => {
                    setCuencaSeleccionadaId(id);
                    setHojaMovilExpandida(false);
                  }}
                  onCambiarDistrito={cambiarDistrito}
                  onVolverAPiura={volverAPiura}
                  onReintentar={reintentarTodo}
                  ubicacionUsuario={geoHook.ubicacion}
                  cargandoGeo={geoHook.cargando}
                  errorGeo={geoHook.error}
                  onSolicitarGeo={manejarSolicitarGps}
                  onElegirUbicacionManual={(lat, lon, etiq) => {
                    geoHook.fijarUbicacionManual(lat, lon, etiq);
                    setHojaMovilExpandida(false);
                    setVueloObjetivo({
                      clave: `selm:${lat}:${lon}:${Date.now()}`,
                      lat,
                      lon,
                      zoom: 11.6,
                    });
                  }}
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
        opacidadNubes={opacidadNubes}
        radar={radarHook.datos}
        satelite={sateliteHook.datos}
        onCambiarCapa={cambiarCapa}
        onCambiarOpacidadNubes={setOpacidadNubes}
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
        onUsarGps={manejarSolicitarGps}
        onEnviar={reportesHook.crearReporte}
      />
    </div>
  );
}

export default App;
