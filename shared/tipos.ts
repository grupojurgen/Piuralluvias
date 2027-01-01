import type { CATEGORIAS_REPORTE, ESTADOS_SARE } from './constantes.js';

export type FuenteDato =
  | 'open-meteo'
  | 'rainviewer'
  | 'gibs-ir'
  | 'gibs-imerg'
  | 'ciudadano';

export type TipoDato =
  | 'modelo'
  | 'observacion_radar'
  | 'observacion_satelite'
  | 'reporte';

export type EstadoDato =
  | 'OK'
  | 'ANTIGUO'
  | 'ERROR'
  | 'SIN_COBERTURA'
  | 'SIN_DATOS';

export interface ContratoDato<T> {
  fuente: FuenteDato;
  tipo: TipoDato;
  hora_dato_utc: string | null;
  hora_consulta_utc: string;
  estado: EstadoDato;
  valor: T | null;
  mensaje?: string;
}

export type EstadoSare = (typeof ESTADOS_SARE)[number];
export type CategoriaReporte = (typeof CATEGORIAS_REPORTE)[number];

export type NivelIRA = 'bajo' | 'moderado' | 'alto' | 'critico' | 'sin_datos';

export interface MetricasLluvia {
  intensidad_mmh: number | null;
  a1_mm: number | null;
  a6_mm: number | null;
  a24_mm: number | null;
  a72_mm: number | null;
  weather_code: number | null;
  viento_10m_kmh: number | null;
  viento_10m_dir: number | null;
  rafagas_10m_kmh: number | null;
  viento_700hpa_kmh: number | null;
  viento_700hpa_dir: number | null;
  celda_lat: number | null;
  celda_lon: number | null;
  intervalo_seg: number | null;
  primera_hora_pronostico_min: number | null;
  pronostico_horario: Array<{
    hora_utc: string;
    precip_mm: number | null;
  }>;
}

export interface PuntoGrillaConfig {
  id: string;
  nombre: string;
  distrito: string;
  lat: number;
  lon: number;
  osm_tipo: string | null;
  osm_id: number | null;
  revisado_por: string;
  revisado_en: string;
}

export interface PuntoGrillaEstado {
  id: string;
  nombre: string;
  lat: number;
  lon: number;
  metricas: MetricasLluvia;
  comparte_celda_con: string[];
}

export interface CeldaAuxiliar {
  id: string;
  lat: number;
  lon: number;
  intensidad_mmh: number | null;
  viento_700hpa_kmh: number | null;
  viento_700hpa_dir: number | null;
}

export interface ResultadoIRA {
  ira: number | null;
  nivel: NivelIRA;
  icono: '✓' | '!' | '▲' | '■' | '?';
  etiqueta: string;
  significado: string;
  base: number | null;
  factor_drenaje: number | null;
  piso: number | null;
  version: string;
}

export interface ResultadoETA {
  estado:
    | 'lloviendo_ahora'
    | 'impacto_estimado'
    | 'estacionaria'
    | 'sin_llegada'
    | 'sin_datos';
  minutos_estimados: number | null;
  rango_texto: string | null;
  confianza: 'media' | 'baja' | null;
  mensaje: string;
  celda_origen_id: string | null;
}

export interface PropiedadesCuenca {
  id: string;
  nombre: string;
  distrito: string;
  codigo_municipal: string | null;
  referencia: string;
  sare_estado: EstadoSare;
  sare_fuente: string | null;
  sare_fecha: string | null;
  sare_nota_prensa: string | null;
  geometria_origen: 'osm_poligono' | 'osm_punto' | 'levantamiento_manual' | 'pendiente';
  osm_tipo: string | null;
  osm_id: number | null;
  revisado_por: string | null;
  revisado_en: string | null;
  punto_grilla_id: string;
}

export interface CuencaFeature {
  type: 'Feature';
  properties: PropiedadesCuenca;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] }
    | null;
}

export interface CuencasGeoJSON {
  type: 'FeatureCollection';
  features: CuencaFeature[];
}

export interface CuencaEvaluada {
  id: string;
  nombre: string;
  distrito: string;
  referencia: string;
  sare_estado: EstadoSare;
  sare_fuente: string | null;
  sare_nota_prensa: string | null;
  geometria_origen: PropiedadesCuenca['geometria_origen'];
  tiene_geometria: boolean;
  centroide: { lat: number; lon: number } | null;
  punto_grilla_id: string;
  metricas: MetricasLluvia | null;
  ira: ResultadoIRA;
  eta: ResultadoETA;
  texto_claro: string;
}

export interface SnapshotPayload {
  contrato: ContratoDato<{
    ira_version: string;
    puntos_principales: PuntoGrillaEstado[];
    celdas_auxiliares: CeldaAuxiliar[];
    cuencas: CuencaEvaluada[];
    resumen_piura: {
      peor_nivel: NivelIRA;
      peor_ira: number | null;
      peor_cuenca_nombre: string | null;
      texto_claro: string;
      precipitacion_activa: boolean;
      max_intensidad_mmh: number | null;
      eta_centro: ResultadoETA;
    };
  }>;
}

export interface PuntoPeruPayload {
  contrato: ContratoDato<{
    lat: number;
    lon: number;
    lat_grilla: number;
    lon_grilla: number;
    dentro_piura: boolean;
    metricas: MetricasLluvia;
  }>;
}

export interface NodoMallaViento {
  lat: number;
  lon: number;
  /** Componente zonal hacia el Este (km/h): +Este, -Oeste */
  u_kmh: number | null;
  /** Componente meridional hacia el Norte (km/h): +Norte, -Sur */
  v_kmh: number | null;
  velocidad_kmh: number | null;
  desde_grados: number | null;
  hacia_grados: number | null;
}

export interface MallaVientoPeru {
  lat_min: number;
  lat_max: number;
  lon_min: number;
  lon_max: number;
  filas: number;
  columnas: number;
  /** Arreglo plano de `filas * columnas` nodos ordenados por fila (sur->norte) y columna (oeste->este). */
  nodos: NodoMallaViento[];
}

export interface MallaVientoPayload {
  contrato: ContratoDato<MallaVientoPeru>;
}

export type EstadoCoberturaRadar = 'CUBIERTO' | 'PARCIAL' | 'SIN_COBERTURA' | 'DESCONOCIDA';

export interface CuadroRadar {
  time: number;
  hora_generacion_utc: string;
  path: string;
}

export interface RadarPayload {
  contrato: ContratoDato<{
    host: string;
    generated: number;
    cuadros_pasados: CuadroRadar[];
    cobertura: EstadoCoberturaRadar;
    cobertura_detalle: string;
    url_plantilla_tesela: string;
    url_cobertura_tesela: string;
    maxzoom: number;
  }>;
}

export interface CapaSateliteInfo {
  id: string;
  nombre: string;
  descripcion: string;
  estado: EstadoDato;
  hora_dato_utc: string | null;
  retraso_horas: number | null;
  tiempos_disponibles: string[];
  url_plantilla_wmts: string | null;
  maxzoom: number;
  es_respaldo_noaa?: boolean;
}

export interface SatelitePayload {
  contrato: ContratoDato<{
    ir: CapaSateliteInfo;
    imerg: CapaSateliteInfo;
  }>;
}

export interface ReporteCiudadano {
  id: string;
  categoria: CategoriaReporte;
  lat: number;
  lon: number;
  cuenca_id: string | null;
  nota: string | null;
  confirmaciones: number;
  creado_en: string;
  expira_en: string;
}

export interface ReportesListaPayload {
  reportes: ReporteCiudadano[];
  hora_consulta_utc: string;
  modo: 'supabase' | 'local_memoria' | 'no_configurado';
  reportes_habilitados: boolean;
  motivo_no_disponible?: string | null;
  nota_habilitada: boolean;
  turnstile_requerido: boolean;
}

export interface RutaFeature {
  type: 'Feature';
  properties: {
    id: string;
    nombre: string;
    origen: string;
    destino: string;
    distancia_km: number;
    fuente: string;
    revisado_en: string;
  };
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
}

export interface RutasGeoJSON {
  type: 'FeatureCollection';
  features: RutaFeature[];
}

export type EstadoTramoRuta = 'sin_senal' | 'posible_lluvia' | 'lluvia_probable' | 'sin_datos';

export interface MuestraRuta {
  km: number;
  lat: number;
  lon: number;
  hora_paso_utc: string;
  estado: EstadoTramoRuta;
  precip_esperada_mm: number | null;
  reportes_cercanos: number;
}

export interface EvaluacionRuta {
  id: string;
  nombre: string;
  distancia_km: number;
  velocidad_kmh: number;
  duracion_min: number;
  peor_estado: EstadoTramoRuta;
  reportes_en_ruta: ReporteCiudadano[];
  muestras: MuestraRuta[];
}
