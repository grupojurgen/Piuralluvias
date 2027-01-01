import { useEffect, useRef, useState } from 'react';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import maplibregl from 'maplibre-gl';
import cuencasRaw from '../../data/cuencas_ciegas_piura.geojson';
import rutasRaw from '../../data/rutas.geojson';
import { CENTRO_PIURA, RADIO_OPERATIVO_KM } from '../../shared/constantes.ts';
import { crearCirculoGeoJSON } from '../../shared/geo.ts';
import { clasificarIntensidadLluvia } from '../../shared/reglas/lluvia.ts';
import type {
  CuencaEvaluada,
  CuencasGeoJSON,
  EvaluacionRuta,
  MallaVientoPeru,
  PuntoGrillaEstado,
  RadarPayload,
  ReporteCiudadano,
  RutasGeoJSON,
  SatelitePayload,
} from '../../shared/tipos.ts';
import { CapaFlujoNubes } from './CapaFlujoNubes.tsx';
import {
  crearPopupCuencaDOM,
  crearPopupPuntoModeloDOM,
  crearPopupReporteDOM,
} from './popupSeguro.ts';

// Worker local CSP-compatible para cumplir `worker-src 'self'` (SPEC §4.6)
maplibregl.setWorkerUrl('/maplibre-gl-csp-worker.js');

const CUENCAS_BASE = cuencasRaw as CuencasGeoJSON;
const RUTAS_BASE = rutasRaw as RutasGeoJSON;

const COLOR_CUENCA_REFERENCIA = '#F59E0B';

const CAPAS_PROPIAS = new Set([
  'radio-operativo-linea',
  'cuencas-poligonos-fill',
  'cuencas-poligonos-outline',
  'cuencas-clusters',
  'cuencas-clusters-conteo',
  'cuencas-puntos-circulo',
  'cuencas-puntos-etiqueta',
  'modelo-puntos-circulo',
  'modelo-puntos-etiqueta',
  'rutas-lineas-trazo',
  'rutas-muestras-puntos',
  'reportes-circulos',
  'edificios-3d',
]);

/**
 * Eleva todas las fronteras administrativas y etiquetas (`symbol`) al tope del mapa base
 * (preservando su orden relativo), refuerza su contraste (#F8FAFC + halo oscuro 2px)
 * y devuelve el ID de la primera de ellas para insertar NASA GIBS y RainViewer DEBAJO.
 */
function prepararFronterasYEtiquetasSobreNubes(map: maplibregl.Map): string | undefined {
  const capasEstilo = map.getStyle()?.layers ?? [];
  const fronterasIds: string[] = [];
  const etiquetasIds: string[] = [];

  for (const capa of capasEstilo) {
    if (CAPAS_PROPIAS.has(capa.id)) continue;
    if (capa.id.startsWith('gibs-') || capa.id.startsWith('rainviewer-')) continue;

    const sourceLayer = (capa as { 'source-layer'?: string })['source-layer'] ?? '';

    if (capa.type === 'symbol') {
      etiquetasIds.push(capa.id);
      try {
        const tieneTexto = Boolean(map.getLayoutProperty(capa.id, 'text-field'));
        if (tieneTexto) {
          map.setPaintProperty(capa.id, 'text-color', '#F8FAFC');
          map.setPaintProperty(capa.id, 'text-halo-color', 'rgba(0, 0, 0, 0.9)');
          map.setPaintProperty(capa.id, 'text-halo-width', 2);
          map.setPaintProperty(capa.id, 'text-halo-blur', 0.3);
        }
      } catch {
        // Ignorar capas de solo íconos sin propiedades de texto
      }
      continue;
    }

    const esFrontera =
      capa.type === 'line' &&
      (sourceLayer === 'boundary' || /boundary|border|admin/i.test(capa.id));
    if (esFrontera) {
      fronterasIds.push(capa.id);
      try {
        const esPais = /country|2/i.test(capa.id);
        map.setPaintProperty(capa.id, 'line-color', esPais ? '#F1F5F9' : '#CBD5E1');
        map.setPaintProperty(capa.id, 'line-opacity', esPais ? 0.88 : 0.68);
      } catch {
        // Mantener estilo original si alguna propiedad usa expresión incompatible
      }
    }
  }

  // Mover fronteras primero y etiquetas después al tope del estilo base (por encima de tierra/agua/vías)
  const ordenSuperior = [...fronterasIds, ...etiquetasIds];
  for (const id of ordenSuperior) {
    try {
      map.moveLayer(id);
    } catch {
      // Ignorar si alguna capa no admite reordenamiento
    }
  }

  return ordenSuperior[0];
}

function encontrarCapaAnclaBase(map: maplibregl.Map): string | undefined {
  const capasEstilo = map.getStyle()?.layers ?? [];
  for (const capa of capasEstilo) {
    if (CAPAS_PROPIAS.has(capa.id)) continue;
    if (capa.id.startsWith('gibs-') || capa.id.startsWith('rainviewer-')) continue;

    const sourceLayer = (capa as { 'source-layer'?: string })['source-layer'] ?? '';
    const esFrontera =
      capa.type === 'line' &&
      (sourceLayer === 'boundary' || /boundary|border|admin/i.test(capa.id));
    if (esFrontera || capa.type === 'symbol') {
      return capa.id;
    }
  }
  return map.getLayer('radio-operativo-linea') ? 'radio-operativo-linea' : undefined;
}

export interface CapasVisibles {
  flujoNubes: boolean;
  radar: boolean;
  sateliteIr: boolean;
  sateliteImerg: boolean;
  modelo: boolean;
  cuencas: boolean;
  rutas: boolean;
  reportes: boolean;
  modo3d: boolean;
}

export type ModoSeleccionMapa = 'reporte' | 'ubicacion_eta' | null;

export interface VueloMapaObjetivo {
  clave: string;
  lat: number;
  lon: number;
  zoom?: number;
}

interface MapaBaseProps {
  capas: CapasVisibles;
  opacidadNubes: number;
  cuencas: CuencaEvaluada[];
  puntosModelo: PuntoGrillaEstado[];
  puntoExternoPeru: PuntoGrillaEstado | null;
  mallaViento: MallaVientoPeru | null;
  horaDatoModeloUtc: string | null;
  radar: RadarPayload | null;
  satelite: SatelitePayload | null;
  reportes: ReporteCiudadano[];
  reportesHabilitados: boolean;
  evaluacionRutaActiva: EvaluacionRuta | null;
  indiceCuadroRadar: number;
  indiceCuadroIr: number;
  cuencaSeleccionadaId: string | null;
  vueloObjetivo: VueloMapaObjetivo | null;
  modoSeleccionMapa: ModoSeleccionMapa;
  ubicacionSeleccionada: { lat: number; lon: number } | null;
  ubicacionEtaManual: { lat: number; lon: number } | null;
  onSeleccionarCuenca: (id: string) => void;
  onElegirCoordenadaMapa: (lat: number, lon: number) => void;
  onCambioCentroMapa: (lat: number, lon: number, bearing: number) => void;
  onConfirmarReporte: (id: string) => Promise<{ ok: boolean; mensaje?: string }>;
  onErrorTesela: (mensaje: string | null) => void;
}

export function MapaBase({
  capas,
  opacidadNubes,
  cuencas,
  puntosModelo,
  puntoExternoPeru,
  mallaViento,
  horaDatoModeloUtc,
  radar,
  satelite,
  reportes,
  reportesHabilitados,
  evaluacionRutaActiva,
  indiceCuadroRadar,
  indiceCuadroIr,
  cuencaSeleccionadaId,
  vueloObjetivo,
  modoSeleccionMapa,
  ubicacionSeleccionada,
  ubicacionEtaManual,
  onSeleccionarCuenca,
  onElegirCoordenadaMapa,
  onCambioCentroMapa,
  onConfirmarReporte,
  onErrorTesela,
}: MapaBaseProps) {
  const contenedorRef = useRef<HTMLDivElement | null>(null);
  const mapaRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const marcadorSeleccionRef = useRef<maplibregl.Marker | null>(null);
  const marcadorEtaRef = useRef<maplibregl.Marker | null>(null);
  const anclaRasterBaseRef = useRef<string | undefined>(undefined);
  const gibsClaveCacheRef = useRef<string>('');
  const gibsCapasIdsRef = useRef<string[]>([]);

  const [mapaListo, setMapaListo] = useState(false);
  const [errorWebgl, setErrorWebgl] = useState<string | null>(null);

  const todosLosPuntosModelo = puntoExternoPeru
    ? [...puntosModelo.filter((p) => p.id !== puntoExternoPeru.id), puntoExternoPeru]
    : puntosModelo;

  const cuencasRef = useRef(cuencas);
  const puntosRef = useRef(todosLosPuntosModelo);
  const reportesRef = useRef(reportes);
  const reportesHabRef = useRef(reportesHabilitados);
  const horaDatoRef = useRef(horaDatoModeloUtc);
  const modoSelRef = useRef(modoSeleccionMapa);
  const onSelCuencaRef = useRef(onSeleccionarCuenca);
  const onElegirCoordRef = useRef(onElegirCoordenadaMapa);
  const onCambioCentroRef = useRef(onCambioCentroMapa);
  const onConfirmarRef = useRef(onConfirmarReporte);

  cuencasRef.current = cuencas;
  puntosRef.current = todosLosPuntosModelo;
  reportesRef.current = reportes;
  reportesHabRef.current = reportesHabilitados;
  horaDatoRef.current = horaDatoModeloUtc;
  modoSelRef.current = modoSeleccionMapa;
  onSelCuencaRef.current = onSeleccionarCuenca;
  onElegirCoordRef.current = onElegirCoordenadaMapa;
  onCambioCentroRef.current = onCambioCentroMapa;
  onConfirmarRef.current = onConfirmarReporte;

  useEffect(() => {
    const el = contenedorRef.current;
    if (!el || mapaRef.current) return;

    const styleUrl =
      import.meta.env.VITE_MAP_STYLE_URL?.trim() || 'https://tiles.openfreemap.org/styles/dark';

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: styleUrl,
        center: [CENTRO_PIURA.lon, CENTRO_PIURA.lat],
        zoom: 11.8,
        minZoom: 4.5,
        maxZoom: 17,
        pitch: 0,
        bearing: 0,
        attributionControl: false,
      });
    } catch {
      setErrorWebgl(
        'Tu dispositivo no pudo iniciar el mapa interactivo WebGL. La lista de zonas inundables, tiempos de llegada y rutas sigue funcionando.'
      );
      return;
    }

    mapaRef.current = map;

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-right');
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution:
          'OpenFreeMap · © OpenStreetMap · Open-Meteo (CC BY 4.0) · NASA · Weather data by RainViewer',
      }),
      'bottom-right'
    );

    map.on('error', (ev) => {
      const sourceId = (ev as { sourceId?: string }).sourceId;
      if (sourceId === 'rainviewer-radar' || sourceId === 'gibs-ir' || sourceId === 'gibs-imerg') {
        onErrorTesela('Algunas imágenes del mapa tardaron en cargar. No asumas ausencia de lluvia.');
      }
    });

    map.on('load', () => {
      // 0. Elevar fronteras y etiquetas sobre cualquier capa base y fijar el ancla Z-order debajo de ellas
      anclaRasterBaseRef.current = prepararFronterasYEtiquetasSobreNubes(map);

      // 1. Círculo operativo de 100 km centrado en Piura
      const circulo = crearCirculoGeoJSON(CENTRO_PIURA.lat, CENTRO_PIURA.lon, RADIO_OPERATIVO_KM);
      map.addSource('radio-operativo', {
        type: 'geojson',
        data: circulo,
      });
      map.addLayer({
        id: 'radio-operativo-linea',
        type: 'line',
        source: 'radio-operativo',
        paint: {
          'line-color': '#38BDF8',
          'line-width': 1.5,
          'line-dasharray': [4, 4],
          'line-opacity': 0.5,
        },
      });

      // 2. Polígonos de zonas inundables (visibles al acercar desde zoom 12.2 para evitar ruido)
      map.addSource('cuencas-poligonos', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'cuencas-poligonos-fill',
        type: 'fill',
        source: 'cuencas-poligonos',
        minzoom: 12,
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': 0.22,
        },
      });
      map.addLayer({
        id: 'cuencas-poligonos-outline',
        type: 'line',
        source: 'cuencas-poligonos',
        minzoom: 12,
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 2,
          'line-dasharray': [3, 2],
        },
      });

      // 3. Puntos de cuencas CON CLUSTERING nativo anti-amontonamiento en Piura centro
      map.addSource('cuencas-puntos', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        cluster: true,
        clusterMaxZoom: 12,
        clusterRadius: 42,
      });

      // Círculos de agrupación de zonas inundables de referencia histórica
      map.addLayer({
        id: 'cuencas-clusters',
        type: 'circle',
        source: 'cuencas-puntos',
        filter: ['has', 'point_count'],
        paint: {
          'circle-radius': ['step', ['get', 'point_count'], 16, 5, 19, 10, 22],
          'circle-color': COLOR_CUENCA_REFERENCIA,
          'circle-stroke-color': '#0B1220',
          'circle-stroke-width': 3,
        },
      });

      map.addLayer({
        id: 'cuencas-clusters-conteo',
        type: 'symbol',
        source: 'cuencas-puntos',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['to-string', ['get', 'point_count']],
          'text-size': 12.5,
          'text-allow-overlap': true,
        },
        paint: {
          'text-color': '#111827',
          'text-halo-color': 'rgba(255,255,255,0.45)',
          'text-halo-width': 0.6,
        },
      });

      // Pines individuales (no agrupados)
      map.addLayer({
        id: 'cuencas-puntos-circulo',
        type: 'circle',
        source: 'cuencas-puntos',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': ['case', ['==', ['get', 'seleccionada'], true], 12, 8.5],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#0B1220',
          'circle-stroke-width': 2.5,
        },
      });

      // Etiquetas individuales escalonadas (minzoom 12.6 + anti-colisión)
      map.addLayer({
        id: 'cuencas-puntos-etiqueta',
        type: 'symbol',
        source: 'cuencas-puntos',
        filter: ['!', ['has', 'point_count']],
        minzoom: 12.6,
        layout: {
          'text-field': ['get', 'nombre'],
          'text-size': 11.5,
          'text-offset': [0, 1.35],
          'text-anchor': 'top',
          'text-allow-overlap': false,
          'text-padding': 6,
        },
        paint: {
          'text-color': '#F8FAFC',
          'text-halo-color': 'rgba(0, 0, 0, 0.9)',
          'text-halo-width': 2,
        },
      });

      // 4. Puntos de pronóstico por ciudad (visibles a escala regional; ceden paso al acercar a calles)
      map.addSource('modelo-puntos', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'modelo-puntos-circulo',
        type: 'circle',
        source: 'modelo-puntos',
        maxzoom: 12.5,
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#38BDF8',
          'circle-opacity': 0.9,
          'circle-stroke-color': '#0B1220',
          'circle-stroke-width': 2,
        },
      });
      map.addLayer({
        id: 'modelo-puntos-etiqueta',
        type: 'symbol',
        source: 'modelo-puntos',
        maxzoom: 12.3,
        layout: {
          'text-field': ['get', 'etiqueta'],
          'text-size': 11.5,
          'text-offset': [0, -1.25],
          'text-anchor': 'bottom',
          'text-allow-overlap': false,
          'text-padding': 8,
        },
        paint: {
          'text-color': '#F8FAFC',
          'text-halo-color': 'rgba(0, 0, 0, 0.9)',
          'text-halo-width': 2,
        },
      });

      // 5. Rutas interurbanas
      map.addSource('rutas-lineas', {
        type: 'geojson',
        data: RUTAS_BASE,
      });
      map.addLayer({
        id: 'rutas-lineas-trazo',
        type: 'line',
        source: 'rutas-lineas',
        paint: {
          'line-color': '#38BDF8',
          'line-width': 3,
          'line-opacity': 0.65,
        },
        layout: { visibility: 'none' },
      });

      map.addSource('rutas-muestras', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'rutas-muestras-puntos',
        type: 'circle',
        source: 'rutas-muestras',
        paint: {
          'circle-radius': 5.5,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#0B1220',
          'circle-stroke-width': 1.5,
        },
        layout: { visibility: 'none' },
      });

      // 6. Reportes ciudadanos
      map.addSource('reportes-ciudadanos', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'reportes-circulos',
        type: 'circle',
        source: 'reportes-ciudadanos',
        paint: {
          'circle-radius': 9,
          'circle-color': ['case', ['>=', ['get', 'confirmaciones'], 2], '#F43F5E', '#0B1220'],
          'circle-stroke-color': ['case', ['>=', ['get', 'confirmaciones'], 2], '#E6EDF7', '#FB923C'],
          'circle-stroke-width': 2.5,
        },
      });

      // Clic en cluster: acercar suavemente para separar las zonas
      map.on('click', 'cuencas-clusters', (e) => {
        if (modoSelRef.current) return;
        const feature = e.features?.[0];
        const clusterId = feature?.properties?.cluster_id as number | undefined;
        const src = map.getSource('cuencas-puntos') as maplibregl.GeoJSONSource | undefined;
        if (clusterId === undefined || !src || feature?.geometry.type !== 'Point') return;
        const coords = feature.geometry.coordinates as [number, number];
        void src.getClusterExpansionZoom(clusterId).then((zoom) => {
          map.easeTo({ center: coords, zoom: Math.min(zoom + 0.5, 15), duration: 550 });
        });
      });

      const abrirPopupCuenca = (cuencaId: string, lngLat: maplibregl.LngLatLike) => {
        const cuenca = cuencasRef.current.find((c) => c.id === cuencaId);
        if (!cuenca) return;
        onSelCuencaRef.current(cuenca.id);
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ closeOnClick: true, maxWidth: '290px' })
          .setLngLat(lngLat)
          .setDOMContent(crearPopupCuencaDOM(cuenca, horaDatoRef.current))
          .addTo(map);
      };

      for (const layerId of [
        'cuencas-clusters',
        'cuencas-puntos-circulo',
        'cuencas-poligonos-fill',
        'modelo-puntos-circulo',
        'reportes-circulos',
      ]) {
        map.on('mouseenter', layerId, () => {
          if (!modoSelRef.current) map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = modoSelRef.current ? 'crosshair' : '';
        });
      }

      for (const layerId of ['cuencas-puntos-circulo', 'cuencas-poligonos-fill']) {
        map.on('click', layerId, (e) => {
          if (modoSelRef.current) return;
          const id = e.features?.[0]?.properties?.id as string | undefined;
          if (id) abrirPopupCuenca(id, e.lngLat);
        });
      }

      map.on('click', 'modelo-puntos-circulo', (e) => {
        if (modoSelRef.current) return;
        const id = e.features?.[0]?.properties?.id as string | undefined;
        const punto = puntosRef.current.find((p) => p.id === id);
        if (!punto) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ closeOnClick: true, maxWidth: '280px' })
          .setLngLat(e.lngLat)
          .setDOMContent(crearPopupPuntoModeloDOM(punto, horaDatoRef.current))
          .addTo(map);
      });

      map.on('click', 'reportes-circulos', (e) => {
        if (modoSelRef.current) return;
        const id = e.features?.[0]?.properties?.id as string | undefined;
        const rep = reportesRef.current.find((r) => r.id === id);
        if (!rep) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ closeOnClick: true, maxWidth: '280px' })
          .setLngLat(e.lngLat)
          .setDOMContent(
            crearPopupReporteDOM(rep, reportesHabRef.current, (repId) => onConfirmarRef.current(repId))
          )
          .addTo(map);
      });

      map.on('click', (e) => {
        if (modoSelRef.current) {
          onElegirCoordRef.current(e.lngLat.lat, e.lngLat.lng);
        }
      });

      const emitirCentro = () => {
        const c = map.getCenter();
        onCambioCentroRef.current(c.lat, c.lng, Math.round(map.getBearing()));
      };

      map.on('moveend', emitirCentro);
      map.on('rotateend', emitirCentro);

      emitirCentro();
      setMapaListo(true);
    });

    return () => {
      popupRef.current?.remove();
      marcadorSeleccionRef.current?.remove();
      marcadorEtaRef.current?.remove();
      map.remove();
      mapaRef.current = null;
      setMapaListo(false);
    };
  }, [onErrorTesela]);

  // Cursor y marcadores de selección (reporte o ubicación manual para llegada de lluvia)
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;
    map.getCanvas().style.cursor = modoSeleccionMapa ? 'crosshair' : '';

    if (modoSeleccionMapa === 'reporte' && ubicacionSeleccionada) {
      if (!marcadorSeleccionRef.current) {
        marcadorSeleccionRef.current = new maplibregl.Marker({ color: '#38BDF8' })
          .setLngLat([ubicacionSeleccionada.lon, ubicacionSeleccionada.lat])
          .addTo(map);
      } else {
        marcadorSeleccionRef.current.setLngLat([
          ubicacionSeleccionada.lon,
          ubicacionSeleccionada.lat,
        ]);
      }
    } else if (marcadorSeleccionRef.current) {
      marcadorSeleccionRef.current.remove();
      marcadorSeleccionRef.current = null;
    }

    if (ubicacionEtaManual) {
      if (!marcadorEtaRef.current) {
        marcadorEtaRef.current = new maplibregl.Marker({ color: '#34D399' })
          .setLngLat([ubicacionEtaManual.lon, ubicacionEtaManual.lat])
          .addTo(map);
      } else {
        marcadorEtaRef.current.setLngLat([ubicacionEtaManual.lon, ubicacionEtaManual.lat]);
      }
    } else if (marcadorEtaRef.current) {
      marcadorEtaRef.current.remove();
      marcadorEtaRef.current = null;
    }
  }, [mapaListo, modoSeleccionMapa, ubicacionSeleccionada, ubicacionEtaManual]);

  // Actualizar modo 3D
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    if (capas.modo3d) {
      if (!map.getSource('terrarium-dem')) {
        map.addSource('terrarium-dem', {
          type: 'raster-dem',
          tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 12,
        });
      }
      map.setTerrain({ source: 'terrarium-dem', exaggeration: 1.4 });
      if (map.getSource('openmaptiles') && !map.getLayer('edificios-3d')) {
        try {
          map.addLayer({
            id: 'edificios-3d',
            source: 'openmaptiles',
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 14,
            paint: {
              'fill-extrusion-color': '#1E293B',
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.72,
            },
          });
        } catch {
          // Algunos estilos no tienen source-layer building
        }
      }
      map.easeTo({ pitch: 52, bearing: -14, duration: 600 });
    } else {
      map.setTerrain(null);
      if (map.getLayer('edificios-3d')) {
        map.removeLayer('edificios-3d');
      }
      map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    }
  }, [capas.modo3d, mapaListo]);

  // Actualizar capa Radar RainViewer + máscara de cobertura
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    const removerCapa = (id: string) => {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    };

    removerCapa('rainviewer-radar');
    removerCapa('rainviewer-cobertura');

    const val = radar?.contrato.valor;
    if (!capas.radar || !val || val.cuadros_pasados.length === 0) return;

    const idx = Math.min(Math.max(indiceCuadroRadar, 0), val.cuadros_pasados.length - 1);
    const cuadro = val.cuadros_pasados[idx];
    if (!cuadro) return;

    const tileUrl = val.url_plantilla_tesela.replace('{path}', cuadro.path);
    const beforeLayer =
      anclaRasterBaseRef.current && map.getLayer(anclaRasterBaseRef.current)
        ? anclaRasterBaseRef.current
        : encontrarCapaAnclaBase(map);

    map.addSource('rainviewer-radar', {
      type: 'raster',
      tiles: [tileUrl],
      tileSize: 256,
      maxzoom: val.maxzoom,
    });
    map.addLayer(
      {
        id: 'rainviewer-radar',
        type: 'raster',
        source: 'rainviewer-radar',
        paint: { 'raster-opacity': 0.72 },
      },
      beforeLayer
    );

    if (val.cobertura === 'SIN_COBERTURA' || val.cobertura === 'PARCIAL') {
      map.addSource('rainviewer-cobertura', {
        type: 'raster',
        tiles: [val.url_cobertura_tesela],
        tileSize: 256,
        maxzoom: 7,
      });
      map.addLayer(
        {
          id: 'rainviewer-cobertura',
          type: 'raster',
          source: 'rainviewer-cobertura',
          paint: { 'raster-opacity': 0.22 },
        },
        beforeLayer
      );
    }
  }, [capas.radar, radar, indiceCuadroRadar, mapaListo]);

  // Actualizar capa Satélite NASA Infrarrojo reutilizando caché de tiles sin parpadeo
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    const limpiarCapasGibs = () => {
      for (const id of gibsCapasIdsRef.current) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
      gibsCapasIdsRef.current = [];
      gibsClaveCacheRef.current = '';
    };

    const ir = satelite?.contrato.valor?.ir;
    if (!capas.sateliteIr || !ir || ir.estado !== 'OK' || !ir.url_plantilla_wmts) {
      limpiarCapasGibs();
      return;
    }

    const tiempos = ir.tiempos_disponibles.length > 0
      ? ir.tiempos_disponibles
      : ir.hora_dato_utc
        ? [ir.hora_dato_utc]
        : [];
    if (tiempos.length === 0) {
      limpiarCapasGibs();
      return;
    }

    const claveCatalogo = `${ir.url_plantilla_wmts}|${tiempos.join(',')}`;
    if (gibsClaveCacheRef.current !== claveCatalogo) {
      limpiarCapasGibs();
      gibsClaveCacheRef.current = claveCatalogo;
    }

    const idxActivo = Math.min(Math.max(indiceCuadroIr, 0), tiempos.length - 1);
    const tiempoActivo = tiempos[idxActivo];
    if (!tiempoActivo) return;

    const opacidadSegura = Math.min(Math.max(opacidadNubes, 0.15), 1);
    const layerActivoId = `gibs-ir-frame-${idxActivo}`;
    if (!map.getSource(layerActivoId)) {
      const url = ir.url_plantilla_wmts.replace('{time}', tiempoActivo);
      const beforeLayer =
        anclaRasterBaseRef.current && map.getLayer(anclaRasterBaseRef.current)
          ? anclaRasterBaseRef.current
          : encontrarCapaAnclaBase(map);
      map.addSource(layerActivoId, {
        type: 'raster',
        tiles: [url],
        tileSize: 256,
        maxzoom: ir.maxzoom,
      });
      map.addLayer(
        {
          id: layerActivoId,
          type: 'raster',
          source: layerActivoId,
          paint: {
            'raster-opacity': opacidadSegura,
            'raster-fade-duration': 0,
          },
        },
        beforeLayer
      );
      gibsCapasIdsRef.current.push(layerActivoId);
    }

    for (const id of gibsCapasIdsRef.current) {
      if (map.getLayer(id)) {
        map.setPaintProperty(id, 'raster-opacity', id === layerActivoId ? opacidadSegura : 0);
      }
    }
  }, [capas.sateliteIr, opacidadNubes, satelite, indiceCuadroIr, mapaListo]);

  // Actualizar capa Lluvia Satelital NASA IMERG
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    if (map.getLayer('gibs-imerg')) map.removeLayer('gibs-imerg');
    if (map.getSource('gibs-imerg')) map.removeSource('gibs-imerg');

    const imerg = satelite?.contrato.valor?.imerg;
    if (
      !capas.sateliteImerg ||
      !imerg ||
      imerg.estado !== 'OK' ||
      !imerg.url_plantilla_wmts ||
      !imerg.hora_dato_utc
    ) {
      return;
    }

    const url = imerg.url_plantilla_wmts.replace('{time}', imerg.hora_dato_utc);
    const beforeLayer =
      anclaRasterBaseRef.current && map.getLayer(anclaRasterBaseRef.current)
        ? anclaRasterBaseRef.current
        : encontrarCapaAnclaBase(map);
    const opacidadImerg = Math.min(Math.max(opacidadNubes, 0.15), 1);

    map.addSource('gibs-imerg', {
      type: 'raster',
      tiles: [url],
      tileSize: 256,
      maxzoom: imerg.maxzoom,
    });
    map.addLayer(
      {
        id: 'gibs-imerg',
        type: 'raster',
        source: 'gibs-imerg',
        paint: { 'raster-opacity': opacidadImerg },
      },
      beforeLayer
    );
  }, [capas.sateliteImerg, opacidadNubes, satelite, mapaListo]);

  // Actualizar Cuencas en el mapa
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    const evalPorId = new Map(cuencas.map((c) => [c.id, c]));
    const poligonos: Feature[] = [];
    const puntos: Feature[] = [];

    for (const f of CUENCAS_BASE.features) {
      if (!f.geometry) continue;
      const ev = evalPorId.get(f.properties.id);
      const color = COLOR_CUENCA_REFERENCIA;
      const seleccionada = f.properties.id === cuencaSeleccionadaId;

      if (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon') {
        poligonos.push({
          type: 'Feature',
          properties: {
            id: f.properties.id,
            nombre: f.properties.nombre,
            color,
            seleccionada,
          },
          geometry: f.geometry as Polygon | MultiPolygon,
        });
      }

      if (ev?.centroide) {
        puntos.push({
          type: 'Feature',
          properties: {
            id: f.properties.id,
            nombre: f.properties.nombre,
            icono: ev.ira.icono,
            ira_num: ev.ira.ira ?? -1,
            color,
            seleccionada,
          },
          geometry: {
            type: 'Point',
            coordinates: [ev.centroide.lon, ev.centroide.lat],
          },
        });
      }
    }

    const srcPol = map.getSource('cuencas-poligonos') as maplibregl.GeoJSONSource | undefined;
    srcPol?.setData({ type: 'FeatureCollection', features: poligonos });

    const srcPts = map.getSource('cuencas-puntos') as maplibregl.GeoJSONSource | undefined;
    srcPts?.setData({ type: 'FeatureCollection', features: puntos });

    const vis = capas.cuencas ? 'visible' : 'none';
    for (const id of [
      'cuencas-poligonos-fill',
      'cuencas-poligonos-outline',
      'cuencas-clusters',
      'cuencas-clusters-conteo',
      'cuencas-puntos-circulo',
      'cuencas-puntos-etiqueta',
    ]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
    }
  }, [cuencas, capas.cuencas, cuencaSeleccionadaId, mapaListo]);

  // Vuelo suave al cambiar de ciudad/distrito en todo el Perú o pulsar "Mi ubicación (GPS)"
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo || !vueloObjetivo) return;
    map.flyTo({
      center: [vueloObjetivo.lon, vueloObjetivo.lat],
      zoom: vueloObjetivo.zoom ?? 11.4,
      duration: 850,
    });
  }, [vueloObjetivo?.clave, vueloObjetivo, mapaListo]);

  // Centrar mapa cuando el usuario selecciona una cuenca desde la lista
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo || !cuencaSeleccionadaId) return;
    const c = cuencas.find((item) => item.id === cuencaSeleccionadaId);
    if (c?.centroide) {
      map.flyTo({
        center: [c.centroide.lon, c.centroide.lat],
        zoom: Math.max(map.getZoom(), 13.8),
        duration: 650,
      });
    }
  }, [cuencaSeleccionadaId, cuencas, mapaListo]);

  // Centrar suavemente cuando el usuario fija una ubicación manual de distrito/calle para ETA
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo || !ubicacionEtaManual) return;
    map.easeTo({
      center: [ubicacionEtaManual.lon, ubicacionEtaManual.lat],
      duration: 500,
    });
  }, [ubicacionEtaManual, mapaListo]);

  // Actualizar puntos de pronóstico Open-Meteo (Piura + punto activo del Perú)
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    const listaPuntos = puntoExternoPeru
      ? [...puntosModelo.filter((p) => p.id !== puntoExternoPeru.id), puntoExternoPeru]
      : puntosModelo;

    const features: Feature[] = listaPuntos.map((p) => {
      const cat = clasificarIntensidadLluvia(p.metricas.intensidad_mmh);
      return {
        type: 'Feature',
        properties: {
          id: p.id,
          etiqueta:
            p.metricas.intensidad_mmh !== null
              ? `${p.nombre}: ${p.metricas.intensidad_mmh.toFixed(1)} mm/h (${cat.etiqueta})`
              : `${p.nombre}: —`,
        },
        geometry: {
          type: 'Point',
          coordinates: [p.lon, p.lat],
        },
      };
    });

    const src = map.getSource('modelo-puntos') as maplibregl.GeoJSONSource | undefined;
    src?.setData({ type: 'FeatureCollection', features });

    const vis = capas.modelo ? 'visible' : 'none';
    for (const id of ['modelo-puntos-circulo', 'modelo-puntos-etiqueta']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
    }
  }, [puntosModelo, puntoExternoPeru, capas.modelo, mapaListo]);

  // Actualizar rutas y muestras 5 km
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    const vis = capas.rutas ? 'visible' : 'none';
    for (const id of ['rutas-lineas-trazo', 'rutas-muestras-puntos']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
    }

    const colorEstado = (e: string) =>
      e === 'lluvia_probable'
        ? '#F43F5E'
        : e === 'posible_lluvia'
          ? '#FACC15'
          : e === 'sin_senal'
            ? '#34D399'
            : '#94A3B8';

    const features: Feature[] = (evaluacionRutaActiva?.muestras ?? []).map((m) => ({
      type: 'Feature',
      properties: {
        km: m.km,
        color: colorEstado(m.estado),
      },
      geometry: {
        type: 'Point',
        coordinates: [m.lon, m.lat],
      },
    }));

    const src = map.getSource('rutas-muestras') as maplibregl.GeoJSONSource | undefined;
    src?.setData({ type: 'FeatureCollection', features });
  }, [capas.rutas, evaluacionRutaActiva, mapaListo]);

  // Actualizar reportes ciudadanos
  useEffect(() => {
    const map = mapaRef.current;
    if (!map || !mapaListo) return;

    const features: Feature[] = reportes.map((r) => ({
      type: 'Feature',
      properties: {
        id: r.id,
        categoria: r.categoria,
        confirmaciones: r.confirmaciones,
      },
      geometry: {
        type: 'Point',
        coordinates: [r.lon, r.lat],
      },
    }));

    const src = map.getSource('reportes-ciudadanos') as maplibregl.GeoJSONSource | undefined;
    src?.setData({ type: 'FeatureCollection', features });

    if (map.getLayer('reportes-circulos')) {
      map.setLayoutProperty('reportes-circulos', 'visibility', capas.reportes ? 'visible' : 'none');
    }
  }, [reportes, capas.reportes, mapaListo]);

  if (errorWebgl) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-fondo p-6 text-center">
        <div className="max-w-md rounded-xl border border-borde bg-superficie p-5 space-y-2">
          <p className="text-sm font-semibold text-alto">Mapa interactivo no disponible</p>
          <p className="text-xs text-texto2">{errorWebgl}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <div
        ref={contenedorRef}
        className="h-full w-full"
        aria-label="Mapa satelital y meteorológico de lluvias del Perú y zonas inundables de Piura"
      />
      <CapaFlujoNubes
        visible={capas.flujoNubes}
        mapa={mapaRef.current}
        mapaListo={mapaListo}
        malla={mallaViento}
      />
      {modoSeleccionMapa && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-20 rounded-full border border-acento bg-superficie/95 px-4 py-1.5 text-xs font-medium text-acento shadow-lg text-center max-w-[90vw]">
          {modoSeleccionMapa === 'ubicacion_eta'
            ? 'Toca cualquier punto del Perú en el mapa para consultar lluvia y viento reales'
            : 'Toca un punto del mapa dentro de Piura para ubicar el reporte'}
        </div>
      )}
    </div>
  );
}
