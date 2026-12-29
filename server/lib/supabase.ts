import { z } from 'zod';
import { VIGENCIA_REPORTE_MS } from '../../shared/constantes.js';
import { reporteRespuestaSchema } from '../../shared/esquemas.js';
import { redondearCoord3 } from '../../shared/geo.js';
import type { CategoriaReporte, ReporteCiudadano } from '../../shared/tipos.js';
import { decodificarJson, fetchSeguro } from './fetch-seguro.js';

/** Topes anti-saturación del mapa, idénticos en memoria y en SQL (006_endurecimiento.sql). */
export const CUOTAS_REPORTE = {
  porOrigen: { max: 3, ventanaSeg: 600 },
  porCelda: { max: 6, ventanaSeg: 3600 },
  global: { max: 600, ventanaSeg: 600 },
  confirmacionesPorOrigen: { max: 10, ventanaSeg: 600 },
} as const;

export interface CrearReporteArgs {
  categoria: CategoriaReporte;
  lat: number;
  lon: number;
  cuencaId: string | null;
  nota: string | null;
  origenHash: string;
}

export class ErrorRepositorioReportes extends Error {
  readonly codigo: 'RATE_LIMIT' | 'NO_CONFIRMABLE' | 'UPSTREAM_ERROR';
  readonly status: number;

  constructor(codigo: 'RATE_LIMIT' | 'NO_CONFIRMABLE' | 'UPSTREAM_ERROR', mensaje: string, status: number) {
    super(mensaje);
    this.codigo = codigo;
    this.status = status;
  }
}

const MSG_LIMITE_ORIGEN = 'Alcanzaste el límite de 3 reportes cada 10 minutos. Intenta más tarde.';
const MSG_LIMITE_ZONA = 'Esta esquina ya tiene varios reportes recientes. Confirma uno existente en lugar de crear otro.';
const MSG_LIMITE_GLOBAL = 'Hay demasiados reportes en este momento. Intenta en unos minutos.';
const MSG_LIMITE_CONFIRMA = 'Alcanzaste el límite de confirmaciones por ahora. Intenta más tarde.';
const MSG_NO_CONFIRMABLE = 'Este reporte ya no está vigente, ya lo confirmaste o fue creado desde tu misma conexión.';

// ----------------------------------------------------------------------------
// Almacén en memoria: SOLO desarrollo local (evaluarConfigEscritura lo impide en producción).
// ----------------------------------------------------------------------------
interface ReporteInterno extends ReporteCiudadano {
  origen_hash: string;
  confirmadores: Set<string>;
}

const memoriaReportes = new Map<string, ReporteInterno>();
const memoriaCuotas = new Map<string, { ventana: number; contador: number }>();

function consumirCuotaMemoria(clave: string, max: number, segVentana: number): boolean {
  const ventanaActual = Math.floor(Date.now() / 1000 / segVentana) * segVentana;
  const reg = memoriaCuotas.get(clave);
  if (!reg || reg.ventana !== ventanaActual) {
    memoriaCuotas.set(clave, { ventana: ventanaActual, contador: 1 });
    return true;
  }
  reg.contador += 1;
  return reg.contador <= max;
}

function purgarMemoriaExpirados(): void {
  const ahora = Date.now();
  for (const [id, rep] of memoriaReportes.entries()) {
    if (Date.parse(rep.expira_en) <= ahora) memoriaReportes.delete(id);
  }
}

function aPublico(r: ReporteInterno): ReporteCiudadano {
  const { origen_hash: _oh, confirmadores: _c, ...publico } = r;
  return publico;
}

export function listarReportesMemoria(): ReporteCiudadano[] {
  purgarMemoriaExpirados();
  return Array.from(memoriaReportes.values())
    .sort((a, b) => Date.parse(b.creado_en) - Date.parse(a.creado_en))
    .map(aPublico);
}

export function crearReporteMemoria(args: CrearReporteArgs): ReporteCiudadano {
  purgarMemoriaExpirados();
  const lat = redondearCoord3(args.lat);
  const lon = redondearCoord3(args.lon);
  const { porOrigen, porCelda, global } = CUOTAS_REPORTE;

  if (!consumirCuotaMemoria(`reporte:${args.origenHash}`, porOrigen.max, porOrigen.ventanaSeg)) {
    throw new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_ORIGEN, 429);
  }
  if (!consumirCuotaMemoria(`celda:${lat.toFixed(3)},${lon.toFixed(3)}`, porCelda.max, porCelda.ventanaSeg)) {
    throw new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_ZONA, 429);
  }
  if (!consumirCuotaMemoria('global', global.max, global.ventanaSeg)) {
    throw new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_GLOBAL, 429);
  }

  const ahora = Date.now();
  const interno: ReporteInterno = {
    id: crypto.randomUUID(),
    categoria: args.categoria,
    lat,
    lon,
    cuenca_id: args.cuencaId,
    nota: args.nota,
    confirmaciones: 0,
    // Las marcas de tiempo las fija SIEMPRE el servidor; el cliente no puede enviarlas.
    creado_en: new Date(ahora).toISOString(),
    expira_en: new Date(ahora + VIGENCIA_REPORTE_MS).toISOString(),
    origen_hash: args.origenHash,
    confirmadores: new Set(),
  };

  memoriaReportes.set(interno.id, interno);
  return aPublico(interno);
}

export function confirmarReporteMemoria(id: string, origenHash: string): number {
  purgarMemoriaExpirados();
  const { confirmacionesPorOrigen } = CUOTAS_REPORTE;
  if (!consumirCuotaMemoria(`confirma:${origenHash}`, confirmacionesPorOrigen.max, confirmacionesPorOrigen.ventanaSeg)) {
    throw new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_CONFIRMA, 429);
  }

  const rep = memoriaReportes.get(id);
  if (!rep || Date.parse(rep.expira_en) <= Date.now() || rep.origen_hash === origenHash) {
    throw new ErrorRepositorioReportes('NO_CONFIRMABLE', MSG_NO_CONFIRMABLE, 409);
  }

  rep.confirmadores.add(origenHash);
  rep.confirmaciones = rep.confirmadores.size;
  return rep.confirmaciones;
}

// ----------------------------------------------------------------------------
// Supabase REST + RPC. Lectura con anon (RLS); escritura solo vía RPC con service_role.
// ----------------------------------------------------------------------------

/**
 * Las claves nuevas de Supabase (`sb_publishable_…`, `sb_secret_…`) no son JWT y deben
 * enviarse solo en `apikey`. Las claves heredadas (JWT) van también como Bearer.
 */
export function encabezadosSupabase(clave: string): Record<string, string> {
  if (clave.startsWith('sb_')) {
    return { apikey: clave };
  }
  return { apikey: clave, Authorization: `Bearer ${clave}` };
}

function hostSupabase(urlStr: string): string {
  return new URL(urlStr).hostname;
}

export async function listarReportesSupabase(cfg: { url: string; anonKey: string }): Promise<ReporteCiudadano[]> {
  const base = cfg.url.replace(/\/+$/, '');
  const endpoint =
    `${base}/rest/v1/reportes_ciudadanos` +
    '?select=id,categoria,lat,lon,cuenca_id,nota,confirmaciones,creado_en,expira_en' +
    '&order=creado_en.desc&limit=200';

  const res = await fetchSeguro(
    endpoint,
    { method: 'GET', headers: { ...encabezadosSupabase(cfg.anonKey), Accept: 'application/json' } },
    { supabaseHostPermitido: hostSupabase(cfg.url), timeoutMs: 5000 }
  );

  if (res.status !== 200) {
    throw new ErrorRepositorioReportes('UPSTREAM_ERROR', 'No se pudieron consultar los reportes vigentes.', 502);
  }

  const listaSchema = z.array(reporteRespuestaSchema.extend({ lat: z.coerce.number(), lon: z.coerce.number() }));
  return listaSchema.parse(decodificarJson<unknown>(res.bytes));
}

async function llamarRpc(
  cfg: { url: string; serviceRoleKey: string },
  funcion: 'crear_reporte' | 'confirmar_reporte',
  cuerpo: Record<string, unknown>
): Promise<{ status: number; texto: string; bytes: Uint8Array }> {
  const base = cfg.url.replace(/\/+$/, '');
  const res = await fetchSeguro(
    `${base}/rest/v1/rpc/${funcion}`,
    {
      method: 'POST',
      headers: {
        ...encabezadosSupabase(cfg.serviceRoleKey),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(cuerpo),
    },
    { supabaseHostPermitido: hostSupabase(cfg.url), timeoutMs: 5000 }
  );
  return { status: res.status, texto: new TextDecoder().decode(res.bytes), bytes: res.bytes };
}

function errorDeLimite(texto: string): ErrorRepositorioReportes | null {
  if (texto.includes('RATE_LIMIT_CELDA')) return new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_ZONA, 429);
  if (texto.includes('RATE_LIMIT_GLOBAL')) return new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_GLOBAL, 429);
  if (texto.includes('RATE_LIMIT')) return new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_ORIGEN, 429);
  return null;
}

export async function crearReporteSupabase(
  cfg: { url: string; serviceRoleKey: string },
  args: CrearReporteArgs
): Promise<string> {
  const res = await llamarRpc(cfg, 'crear_reporte', {
    p_categoria: args.categoria,
    p_lat: redondearCoord3(args.lat),
    p_lon: redondearCoord3(args.lon),
    p_cuenca: args.cuencaId,
    p_nota: args.nota,
    p_origen: args.origenHash,
  });

  if (res.status >= 400) {
    throw errorDeLimite(res.texto) ??
      new ErrorRepositorioReportes('UPSTREAM_ERROR', 'No se pudo registrar el reporte ciudadano.', 502);
  }
  return z.string().uuid().parse(decodificarJson(res.bytes));
}

export async function confirmarReporteSupabase(
  cfg: { url: string; serviceRoleKey: string },
  id: string,
  origenHash: string
): Promise<number> {
  const res = await llamarRpc(cfg, 'confirmar_reporte', { p_id: id, p_origen: origenHash });

  if (res.status >= 400) {
    if (res.texto.includes('RATE_LIMIT')) {
      throw new ErrorRepositorioReportes('RATE_LIMIT', MSG_LIMITE_CONFIRMA, 429);
    }
    if (res.texto.includes('NO_CONFIRMABLE')) {
      throw new ErrorRepositorioReportes('NO_CONFIRMABLE', MSG_NO_CONFIRMABLE, 409);
    }
    throw new ErrorRepositorioReportes('UPSTREAM_ERROR', 'No se pudo confirmar el reporte.', 502);
  }
  return z.number().int().min(0).parse(decodificarJson(res.bytes));
}
