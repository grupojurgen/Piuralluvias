import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  HelpCircle,
  Info,
  MapPin,
  Navigation,
  Wind,
} from 'lucide-react';
import { ETIQUETAS_SARE } from '../../shared/constantes.ts';
import { filtroCuencasSchema } from '../../shared/esquemas.ts';
import { calcularEdadMinutos, distanciaKm, formatearHoraDual } from '../../shared/geo.ts';
import { calcularETA } from '../../shared/reglas/eta.ts';
import { describirMovimientoNubes } from '../../shared/reglas/viento.ts';
import type {
  CuencaEvaluada,
  MetricasLluvia,
  NivelIRA,
  PuntoGrillaEstado,
  PuntoPeruPayload,
  ReporteCiudadano,
  SnapshotPayload,
} from '../../shared/tipos.ts';
import type { UbicacionUsuario } from '../hooks/useGeolocalizacion.ts';
import { DISTRITOS_DISPONIBLES, type DistritoOpcion } from '../lib/distritos.ts';
import { EtiquetaIntensidad } from './EtiquetaIntensidad.tsx';

interface PanelCuencasProps {
  snapshot: SnapshotPayload | null;
  puntoPeru: PuntoPeruPayload | null;
  cargando: boolean;
  cargandoPuntoPeru: boolean;
  error: string | null;
  reportes: ReporteCiudadano[];
  distritoActivo: DistritoOpcion;
  enModoPeru: boolean;
  etiquetaUbicacionActiva: string;
  cuencaSeleccionadaId: string | null;
  eligiendoPuntoEta: boolean;
  onSeleccionarCuenca: (id: string) => void;
  onCambiarDistrito: (id: string) => void;
  onVolverAPiura: () => void;
  onReintentar: () => void;
  ubicacionUsuario: UbicacionUsuario | null;
  cargandoGeo: boolean;
  errorGeo: string | null;
  onSolicitarGeo: () => void;
  onElegirUbicacionManual: (lat: number, lon: number, etiqueta: string) => void;
  onToggleElegirEnMapa: () => void;
}

const ESTILO_NIVEL: Record<NivelIRA, { pill: string; borde: string; texto: string }> = {
  bajo: {
    pill: 'bg-bajo text-fondo',
    borde: 'border-bajo/40',
    texto: 'text-bajo',
  },
  moderado: {
    pill: 'bg-moderado text-fondo',
    borde: 'border-moderado/40',
    texto: 'text-moderado',
  },
  alto: {
    pill: 'bg-alto text-fondo',
    borde: 'border-alto/40',
    texto: 'text-alto',
  },
  critico: {
    pill: 'bg-critico text-fondo',
    borde: 'border-critico/50',
    texto: 'text-critico',
  },
  sin_datos: {
    pill: 'bg-sin-datos text-fondo',
    borde: 'border-sin-datos/40',
    texto: 'text-sin-datos',
  },
};

function clasificarAcumulado(
  a24: number | null,
  a72: number | null,
  caducado: boolean
): { nivel: NivelIRA; icono: string; etiqueta: string; descripcion: string } {
  if (caducado || (a24 === null && a72 === null)) {
    return {
      nivel: 'sin_datos',
      icono: '?',
      etiqueta: 'Sin datos',
      descripcion: 'Consultando datos recientes del modelo meteorológico...',
    };
  }
  const v24 = a24 ?? 0;
  const v72 = a72 ?? 0;
  if (v24 >= 50 || v72 >= 100) {
    return {
      nivel: 'critico',
      icono: '■',
      etiqueta: 'Acumulado extremo',
      descripcion:
        'Mucha agua acumulada en las últimas horas/días según el modelo. Evita cruzar calles empozadas.',
    };
  }
  if (v24 >= 25 || v72 >= 50) {
    return {
      nivel: 'alto',
      icono: '▲',
      etiqueta: 'Acumulado alto',
      descripcion:
        'Lluvia acumulada considerable según el modelo. Atento a posibles aniegos en zonas bajas.',
    };
  }
  if (v24 >= 10 || v72 >= 20) {
    return {
      nivel: 'moderado',
      icono: '!',
      etiqueta: 'Acumulado moderado',
      descripcion: 'Se registró lluvia moderada en la zona; posibles charcos en calles sin drenaje.',
    };
  }
  return {
    nivel: 'bajo',
    icono: '✓',
    etiqueta: 'Acumulado bajo',
    descripcion: 'Sin acumulado fuerte registrado por el modelo en las últimas 24–72 h.',
  };
}

export function PanelCuencas({
  snapshot,
  puntoPeru,
  cargando,
  cargandoPuntoPeru,
  error,
  reportes,
  distritoActivo,
  enModoPeru,
  etiquetaUbicacionActiva,
  cuencaSeleccionadaId,
  eligiendoPuntoEta,
  onSeleccionarCuenca,
  onCambiarDistrito,
  onVolverAPiura,
  onReintentar,
  ubicacionUsuario,
  cargandoGeo,
  errorGeo,
  onSolicitarGeo,
  onElegirUbicacionManual,
  onToggleElegirEnMapa,
}: PanelCuencasProps) {
  const [distritoFiltroOverride, setDistritoFiltroOverride] = useState<
    'todos' | 'Piura' | 'Castilla' | '26 de Octubre' | null
  >(null);
  const [expandidaId, setExpandidaId] = useState<string | null>(null);
  const [selectorManualAbierto, setSelectorManualAbierto] = useState(false);

  useEffect(() => {
    setDistritoFiltroOverride(null);
  }, [distritoActivo.id]);

  const distrito = distritoFiltroOverride ?? distritoActivo.distritoCuencas;

  const contrato = snapshot?.contrato;
  const valor = contrato?.valor;
  const edadMin = calcularEdadMinutos(contrato?.hora_consulta_utc ?? null);

  const reportesPorCuenca = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const r of reportes) {
      if (r.cuenca_id) {
        mapa.set(r.cuenca_id, (mapa.get(r.cuenca_id) ?? 0) + 1);
      }
    }
    return mapa;
  }, [reportes]);

  const hayDiscrepanciaReportes = useMemo(() => {
    if (!valor || enModoPeru) return false;
    const modeloSeco = !valor.resumen_piura.precipitacion_activa;
    const reportesLluvia = reportes.some(
      (r) => r.categoria === 'lluvia_fuerte' || r.categoria === 'calle_anegada'
    );
    return modeloSeco && reportesLluvia;
  }, [valor, reportes, enModoPeru]);

  const hayConfirmacionSuelo = useMemo(
    () =>
      !enModoPeru &&
      reportes.some(
        (r) =>
          r.confirmaciones >= 2 &&
          (r.categoria === 'lluvia_fuerte' || r.categoria === 'calle_anegada')
      ),
    [reportes, enModoPeru]
  );

  // ETA dentro de la región Piura usando la grilla regional + auxiliar
  const etaPiura = useMemo(() => {
    if (enModoPeru || !valor || valor.puntos_principales.length === 0) {
      return null;
    }
    const latDest = ubicacionUsuario?.dentro_piura ? ubicacionUsuario.lat : distritoActivo.lat;
    const lonDest = ubicacionUsuario?.dentro_piura ? ubicacionUsuario.lon : distritoActivo.lon;

    let cercano: PuntoGrillaEstado = valor.puntos_principales[0]!;
    let mejorDist = Number.POSITIVE_INFINITY;
    for (const p of valor.puntos_principales) {
      const d = distanciaKm(latDest, lonDest, p.lat, p.lon);
      if (d < mejorDist) {
        mejorDist = d;
        cercano = p;
      }
    }
    const todasLasCeldas = [
      ...valor.celdas_auxiliares,
      ...valor.puntos_principales.map((p) => ({
        id: `MAIN-${p.id}`,
        lat: p.lat,
        lon: p.lon,
        intensidad_mmh: p.metricas.intensidad_mmh,
        viento_700hpa_kmh: p.metricas.viento_700hpa_kmh,
        viento_700hpa_dir: p.metricas.viento_700hpa_dir,
      })),
    ];
    return calcularETA({
      destinoLat: latDest,
      destinoLon: lonDest,
      intensidadActualDestino: cercano.metricas.intensidad_mmh,
      primeraHoraPronosticoMin: cercano.metricas.primera_hora_pronostico_min,
      celdas: todasLasCeldas,
      datosCaducados: contrato?.estado === 'SIN_DATOS',
      confirmadoEnSuelo: hayConfirmacionSuelo,
    });
  }, [enModoPeru, ubicacionUsuario, distritoActivo, valor, contrato?.estado, hayConfirmacionSuelo]);

  const mostrarFallbackManual = selectorManualAbierto || Boolean(errorGeo);

  const cuencasFiltradas = useMemo(() => {
    const lista = valor?.cuencas ?? [];
    const filtro = filtroCuencasSchema.safeParse({ distrito, soloConRiesgo: false });
    const distValido = filtro.success ? filtro.data.distrito : 'todos';
    if (distValido === 'todos') return lista;
    return lista.filter((c) => c.distrito === distValido);
  }, [valor?.cuencas, distrito]);

  // Métricas activas: prioriza consulta puntual en vivo (/api/punto para GPS o ciudades fuera de Piura),
  // o usa instantáneamente el punto de la grilla de Piura.
  const resumenUbicacion = useMemo(() => {
    const metricasPuntoPeru: MetricasLluvia | null = puntoPeru?.contrato.valor?.metricas ?? null;
    const caducadoPuntoPeru = puntoPeru?.contrato.estado === 'SIN_DATOS';

    if (metricasPuntoPeru) {
      const estadoAcumulado = clasificarAcumulado(
        metricasPuntoPeru.a24_mm,
        metricasPuntoPeru.a72_mm,
        caducadoPuntoPeru
      );
      const movNubes = describirMovimientoNubes(
        metricasPuntoPeru.viento_700hpa_kmh,
        metricasPuntoPeru.viento_700hpa_dir
      );
      return {
        metricas: caducadoPuntoPeru ? null : metricasPuntoPeru,
        estadoAcumulado,
        movNubes,
        horaConsultaUtc: puntoPeru?.contrato.hora_consulta_utc ?? contrato?.hora_consulta_utc ?? null,
      };
    }

    if (!valor) return null;
    const caducado = contrato?.estado === 'SIN_DATOS';
    const punto =
      valor.puntos_principales.find((p) => p.id === distritoActivo.id) ?? valor.puntos_principales[0];
    if (!punto) return null;

    const estadoAcumulado = clasificarAcumulado(
      punto.metricas.a24_mm,
      punto.metricas.a72_mm,
      caducado
    );
    const movNubes = describirMovimientoNubes(
      punto.metricas.viento_700hpa_kmh,
      punto.metricas.viento_700hpa_dir
    );

    return {
      metricas: caducado ? null : punto.metricas,
      estadoAcumulado,
      movNubes,
      horaConsultaUtc: contrato?.hora_consulta_utc ?? null,
    };
  }, [puntoPeru, valor, distritoActivo.id, contrato?.estado, contrato?.hora_consulta_utc]);

  if (cargando && !snapshot && !puntoPeru) {
    return (
      <div className="space-y-3 p-3" aria-busy="true">
        <div className="h-24 animate-pulse rounded-xl bg-fondo border border-borde" />
        <div className="h-14 animate-pulse rounded-xl bg-fondo border border-borde" />
        <div className="h-14 animate-pulse rounded-xl bg-fondo border border-borde" />
        <p className="text-center text-xs text-texto2">Consultando datos meteorológicos en vivo...</p>
      </div>
    );
  }

  const estiloPeor = ESTILO_NIVEL[resumenUbicacion?.estadoAcumulado.nivel ?? 'sin_datos'];
  const iconoPeor = resumenUbicacion?.estadoAcumulado.icono ?? '?';
  const metActivas = resumenUbicacion?.metricas ?? null;

  return (
    <div className="space-y-3 p-3">
      {/* Aviso discreto cuando se consulta otra ciudad del Perú fuera del radio de Piura */}
      {enModoPeru && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-acento/40 bg-acento/10 px-3 py-2 text-xs">
          <p className="text-texto leading-snug">
            <strong className="text-acento">Modo Perú activo</strong> · Monitoreo de cuencas ciegas disponible solo en Piura.
          </p>
          <button
            type="button"
            onClick={onVolverAPiura}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-acento px-2.5 py-1 text-[11px] font-bold text-fondo hover:brightness-110 transition"
          >
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
            Volver a Piura
          </button>
        </div>
      )}

      {/* Tarjeta meteorológica principal (Piura o cualquier punto del Perú) */}
      <section
        aria-live="polite"
        className={`rounded-xl border bg-fondo p-3.5 space-y-2.5 ${estiloPeor.borde}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-texto2 font-medium truncate">
              Lluvia en {etiquetaUbicacionActiva}
            </p>
            <div className="mt-1">
              <EtiquetaIntensidad
                mmh={cargandoPuntoPeru && !metActivas ? null : metActivas?.intensidad_mmh}
                tamano="grande"
                mostrarAyuda
              />
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-texto2 tabular-nums">
              Acumulado 24 h:{' '}
              <strong className="text-texto">
                {metActivas?.a24_mm !== null && metActivas?.a24_mm !== undefined
                  ? `${metActivas.a24_mm.toFixed(1)} mm`
                  : '—'}
              </strong>{' '}
              · 3 días:{' '}
              <strong className="text-texto">
                {metActivas?.a72_mm !== null && metActivas?.a72_mm !== undefined
                  ? `${metActivas.a72_mm.toFixed(1)} mm`
                  : '—'}
              </strong>
            </p>
          </div>

          <span
            title="Basado en lluvia acumulada de 24 h y 3 días del modelo Open-Meteo"
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold cursor-help ${estiloPeor.pill}`}
          >
            <span>{iconoPeor}</span>
            <span>{resumenUbicacion?.estadoAcumulado.etiqueta ?? 'Sin datos'}</span>
          </span>
        </div>

        {/* Dirección de nubes a 700 hPa en lenguaje ciudadano */}
        {resumenUbicacion?.movNubes.disponible && (
          <div className="flex items-center gap-2 rounded-lg border border-borde bg-superficie/70 px-2.5 py-1.5 text-xs">
            <Wind className="h-3.5 w-3.5 text-acento shrink-0" aria-hidden="true" />
            <span className="text-texto font-medium">{resumenUbicacion.movNubes.texto}</span>
          </div>
        )}

        <p className="text-xs leading-snug text-texto">
          {resumenUbicacion?.estadoAcumulado.descripcion ??
            'No hay datos recientes. Mira la calle y los canales oficiales.'}
        </p>
        <p className="text-[11px] leading-snug text-texto2">
          Nota honesta: el modelo global (~11 km) puede subestimar un chaparrón local fuerte. Revisa el satélite NASA animado en el mapa.
        </p>

        {/* Estado de error o antigüedad */}
        {(error || contrato?.estado === 'ANTIGUO' || contrato?.estado === 'SIN_DATOS') && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-moderado/40 bg-moderado/10 px-2.5 py-1.5 text-xs text-moderado">
            <span>
              {error
                ? `Sin conexión reciente. ${contrato?.hora_dato_utc ? `Último dato: ${formatearHoraDual(contrato.hora_dato_utc)}` : ''}`
                : contrato?.estado === 'SIN_DATOS'
                  ? 'Datos de hace más de 1 hora: nivel marcado como Sin datos.'
                  : `Dato de hace ${edadMin ?? '>20'} min.`}
            </span>
            <button
              type="button"
              onClick={onReintentar}
              className="shrink-0 rounded bg-moderado px-2 py-0.5 text-[11px] font-semibold text-fondo"
            >
              Actualizar
            </button>
          </div>
        )}

        {hayDiscrepanciaReportes && (
          <div className="rounded-lg border border-alto/50 bg-alto/15 px-2.5 py-2 text-xs text-alto">
            <strong>Atención vecinos:</strong> El pronóstico marca sin lluvia, pero hay reportes ciudadanos recientes de lluvia fuerte o calle anegada en Piura.
          </div>
        )}

        {/* Ubicación GPS / ciudad del Perú + llegada de lluvia */}
        <div className="rounded-lg border border-borde bg-superficie/70 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <span
              title="Consulta cualquier punto del Perú con GPS o tocando el mapa"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-texto cursor-help"
            >
              <Compass className="h-3.5 w-3.5 text-acento shrink-0" aria-hidden="true" />
              <span>{enModoPeru ? 'Tu ubicación en Perú' : 'Llegada de lluvia (nubes)'}</span>
              <HelpCircle className="h-3 w-3 text-texto2 shrink-0" aria-hidden="true" />
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onSolicitarGeo}
                disabled={cargandoGeo}
                className="inline-flex items-center gap-1 rounded border border-borde bg-fondo px-2 py-0.5 text-[11px] text-acento hover:border-acento transition"
              >
                <Navigation className="h-3 w-3" aria-hidden="true" />
                {cargandoGeo ? 'Ubicando...' : 'Usar GPS'}
              </button>
              <button
                type="button"
                onClick={() => setSelectorManualAbierto((v) => !v)}
                aria-expanded={mostrarFallbackManual}
                className="inline-flex items-center gap-1 rounded border border-borde bg-fondo px-2 py-0.5 text-[11px] text-texto2 hover:text-texto hover:border-acento/60 transition"
              >
                <MapPin className="h-3 w-3" aria-hidden="true" />
                Ciudad
              </button>
            </div>
          </div>

          {!enModoPeru && (
            <p className="text-xs text-texto2">
              {etiquetaUbicacionActiva}:{' '}
              <span className="text-texto">{etaPiura?.mensaje ?? 'Sin datos.'}</span>
            </p>
          )}

          {enModoPeru && metActivas && (
            <p className="text-xs text-texto2">
              Próxima lluvia pronosticada:{' '}
              <span className="text-texto">
                {metActivas.primera_hora_pronostico_min !== null
                  ? metActivas.primera_hora_pronostico_min === 0
                    ? 'Lluvia pronosticada en esta hora'
                    : `Posible lluvia en ~${metActivas.primera_hora_pronostico_min} min según modelo`
                  : 'Sin lluvia ≥ 0.5 mm/h pronosticada en las próximas horas'}
              </span>
            </p>
          )}

          {errorGeo && <p className="text-[11px] text-moderado leading-snug">{errorGeo}</p>}

          {mostrarFallbackManual && (
            <div className="space-y-1.5 border-t border-borde/70 pt-2">
              <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                {DISTRITOS_DISPONIBLES.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      onCambiarDistrito(d.id);
                      onElegirUbicacionManual(d.lat, d.lon, d.nombre);
                      setSelectorManualAbierto(false);
                    }}
                    className="rounded-md border border-borde bg-fondo px-2 py-1 text-[11px] text-texto hover:border-acento hover:text-acento transition"
                  >
                    {d.nombre}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onToggleElegirEnMapa}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  eligiendoPuntoEta
                    ? 'border-acento bg-acento text-fondo font-semibold'
                    : 'border-acento/50 bg-fondo text-acento hover:bg-acento/10'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                {eligiendoPuntoEta
                  ? 'Tocando el mapa... (pulsa para cancelar)'
                  : 'Tocar cualquier punto del Perú en el mapa'}
              </button>
            </div>
          )}
        </div>

        <p className="font-mono text-[10px] text-texto2 tabular-nums">
          Consulta: {formatearHoraDual(resumenUbicacion?.horaConsultaUtc ?? null)} · Fuente: Open-Meteo
        </p>
      </section>

      {/* Módulo especial de 15 zonas inundables (exclusivo de Piura) */}
      {!enModoPeru && (
        <>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-texto">
                15 Zonas Inundables de Piura
              </h2>
              <p className="text-[11px] text-texto2">
                Puntos críticos conocidos · Sin sensores de nivel de agua en calle
              </p>
            </div>
            <select
              aria-label="Filtrar zonas de Piura por distrito"
              value={distrito}
              onChange={(e) =>
                setDistritoFiltroOverride(
                  e.target.value as 'todos' | 'Piura' | 'Castilla' | '26 de Octubre'
                )
              }
              className="rounded-lg border border-borde bg-fondo px-2 py-1.5 text-xs text-texto focus:border-acento focus:outline-none"
            >
              <option value="todos">Todos (15)</option>
              <option value="Piura">Piura</option>
              <option value="Castilla">Castilla</option>
              <option value="26 de Octubre">26 de Octubre</option>
            </select>
          </div>

          <ul className="space-y-2" aria-label="Listado de zonas inundables de referencia de Piura">
            {cuencasFiltradas.map((c: CuencaEvaluada) => {
              const seleccionada = c.id === cuencaSeleccionadaId;
              const expandida = c.id === expandidaId;
              const numRep = reportesPorCuenca.get(c.id) ?? 0;

              return (
                <li
                  key={c.id}
                  className={`rounded-xl border transition ${
                    seleccionada
                      ? 'border-acento bg-fondo'
                      : 'border-borde bg-fondo/70 hover:border-borde/90'
                  }`}
                >
                  <div className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSeleccionarCuenca(c.id)}
                        className="flex-1 text-left focus:outline-none"
                      >
                        <span className="block text-sm font-semibold text-texto">{c.nombre}</span>
                        <p className="text-xs text-texto2 mt-0.5">
                          {c.distrito} · {c.referencia}
                        </p>
                      </button>

                      <span
                        title="Zona históricamente inundable en Piura. No tiene sensor de nivel de agua en vivo."
                        className="inline-flex shrink-0 items-center rounded-md border border-moderado/40 bg-moderado/15 px-2 py-0.5 text-[11px] font-semibold text-moderado"
                      >
                        Zona inundable
                      </span>
                    </div>

                    {(c.sare_estado !== 'por_verificar' || !c.tiene_geometria || numRep > 0) && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {c.sare_estado !== 'por_verificar' && (
                          <span className="rounded border border-borde bg-superficie px-1.5 py-0.5 text-texto2">
                            {ETIQUETAS_SARE[c.sare_estado]}
                          </span>
                        )}
                        {!c.tiene_geometria && (
                          <span className="inline-flex items-center gap-1 rounded border border-borde bg-superficie px-1.5 py-0.5 text-texto2">
                            <MapPin className="h-3 w-3 text-acento" aria-hidden="true" />
                            Solo en lista (ubicación exacta en revisión)
                          </span>
                        )}
                        {numRep > 0 && (
                          <span className="rounded border border-critico/40 bg-critico/15 px-1.5 py-0.5 font-medium text-critico">
                            {numRep} {numRep === 1 ? 'reporte vecinal activo' : 'reportes vecinales activos'}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-borde/60 pt-2 text-[11px] text-texto2">
                      <span className="font-mono tabular-nums">
                        24 h:{' '}
                        {c.metricas?.a24_mm !== null && c.metricas?.a24_mm !== undefined
                          ? `${c.metricas.a24_mm.toFixed(1)} mm`
                          : '—'}{' '}
                        · 3 días:{' '}
                        {c.metricas?.a72_mm !== null && c.metricas?.a72_mm !== undefined
                          ? `${c.metricas.a72_mm.toFixed(1)} mm`
                          : '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandidaId(expandida ? null : c.id)}
                        aria-expanded={expandida}
                        className="inline-flex shrink-0 items-center gap-1 text-acento hover:underline"
                      >
                        <Info className="h-3 w-3" aria-hidden="true" />
                        <span>{expandida ? 'Ocultar detalle' : 'Ver detalle'}</span>
                        {expandida ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      </button>
                    </div>

                    {expandida && (
                      <div className="mt-2 rounded-lg border border-borde bg-superficie p-2.5 text-[11px] space-y-1.5">
                        <p className="text-texto2">
                          Referencia de cuenca ciega histórica. No existen sensores públicos de nivel de agua en esta calle; el modelo global estima la lluvia del distrito:
                        </p>
                        <div className="pt-1">
                          <EtiquetaIntensidad mmh={c.metricas?.intensidad_mmh} mostrarAyuda />
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 font-mono text-texto tabular-nums">
                          <span>Última hora: {c.metricas?.a1_mm ?? '—'} mm</span>
                          <span>Últimas 6 h: {c.metricas?.a6_mm ?? '—'} mm</span>
                          <span>Últimas 24 h: {c.metricas?.a24_mm ?? '—'} mm</span>
                          <span>Últimos 3 días: {c.metricas?.a72_mm ?? '—'} mm</span>
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
