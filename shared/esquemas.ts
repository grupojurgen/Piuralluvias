import { z } from 'zod';
import {
  BOUNDING_BOX_PERU,
  BOUNDING_BOX_PIURA,
  CATEGORIAS_REPORTE,
  ESTADOS_SARE,
  NOTA_REGEX,
  NOTA_TELEFONO_PROHIBIDO,
  NOTA_URL_PROHIBIDA,
} from './constantes.js';
import { dentroDeRadioOperativo } from './geo.js';

export const notaSeguraSchema = z
  .string()
  .transform((s) => s.normalize('NFC').trim())
  .refine((s) => s.length >= 1 && s.length <= 80, {
    message: 'La nota debe tener entre 1 y 80 caracteres.',
  })
  .refine((s) => NOTA_REGEX.test(s), {
    message: 'La nota contiene caracteres no permitidos.',
  })
  .refine((s) => !NOTA_URL_PROHIBIDA.test(s), {
    message: 'No se permiten enlaces ni URLs en la nota.',
  })
  .refine((s) => !NOTA_TELEFONO_PROHIBIDO.test(s), {
    message: 'No se permiten números largos ni teléfonos en la nota.',
  });

export const crearReporteSchema = z
  .strictObject({
    categoria: z.enum(CATEGORIAS_REPORTE),
    lat: z
      .number({ error: 'La latitud debe ser un número.' })
      .finite()
      .min(BOUNDING_BOX_PIURA.latMin, 'Latitud fuera del área de Piura.')
      .max(BOUNDING_BOX_PIURA.latMax, 'Latitud fuera del área de Piura.'),
    lon: z
      .number({ error: 'La longitud debe ser un número.' })
      .finite()
      .min(BOUNDING_BOX_PIURA.lonMin, 'Longitud fuera del área de Piura.')
      .max(BOUNDING_BOX_PIURA.lonMax, 'Longitud fuera del área de Piura.'),
    nota: notaSeguraSchema.optional(),
    turnstileToken: z.string().min(1).max(2048).optional(),
  })
  .refine((data) => dentroDeRadioOperativo(data.lat, data.lon), {
    message: 'Las coordenadas están fuera del radio operativo de 100 km desde Piura.',
    path: ['lat'],
  });

export const confirmarReporteBodySchema = z.strictObject({
  turnstileToken: z.string().min(1).max(2048).optional(),
});

export const uuidParamSchema = z.string().uuid('Identificador de reporte inválido.');

export const filtroCuencasSchema = z.strictObject({
  distrito: z.enum(['todos', 'Piura', 'Castilla', '26 de Octubre']).default('todos'),
  soloConRiesgo: z.boolean().default(false),
});

export const consultaPuntoPeruSchema = z.strictObject({
  lat: z
    .number({ error: 'La latitud debe ser un número válido.' })
    .finite()
    .min(BOUNDING_BOX_PERU.latMin, 'La latitud está fuera del territorio del Perú.')
    .max(BOUNDING_BOX_PERU.latMax, 'La latitud está fuera del territorio del Perú.'),
  lon: z
    .number({ error: 'La longitud debe ser un número válido.' })
    .finite()
    .min(BOUNDING_BOX_PERU.lonMin, 'La longitud está fuera del territorio del Perú.')
    .max(BOUNDING_BOX_PERU.lonMax, 'La longitud está fuera del territorio del Perú.'),
});

export const openMeteoPuntoSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  current: z
    .object({
      time: z.number(),
      interval: z.number().optional(),
      precipitation: z.number().nullable().optional(),
      weather_code: z.number().nullable().optional(),
      wind_speed_10m: z.number().nullable().optional(),
      wind_direction_10m: z.number().nullable().optional(),
      wind_gusts_10m: z.number().nullable().optional(),
    })
    .optional(),
  hourly: z
    .object({
      time: z.array(z.number()),
      precipitation: z.array(z.number().nullable()),
      wind_speed_700hPa: z.array(z.number().nullable()).optional(),
      wind_direction_700hPa: z.array(z.number().nullable()).optional(),
    })
    .optional(),
});

export const openMeteoRespuestaSchema = z.union([
  openMeteoPuntoSchema,
  z.array(openMeteoPuntoSchema),
]);

export const openMeteoNodoVientoSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  hourly: z.object({
    time: z.array(z.number()),
    wind_speed_700hPa: z.array(z.number().nullable()),
    wind_direction_700hPa: z.array(z.number().nullable()),
  }),
});

export const openMeteoMallaVientoRespuestaSchema = z.array(openMeteoNodoVientoSchema).min(1);

export const rainViewerRespuestaSchema = z.object({
  version: z.string(),
  generated: z.number(),
  host: z.string().url(),
  radar: z.object({
    past: z.array(
      z.object({
        time: z.number(),
        path: z.string().startsWith('/'),
      })
    ),
  }),
});

export const propiedadesCuencaSchema = z.object({
  id: z.string().regex(/^CC\d{2}$/),
  nombre: z.string().min(1).max(80),
  distrito: z.string().min(1).max(40),
  codigo_municipal: z.string().nullable(),
  referencia: z.string().min(1),
  sare_estado: z.enum(ESTADOS_SARE),
  sare_fuente: z.string().nullable(),
  sare_fecha: z.string().nullable(),
  sare_nota_prensa: z.string().nullable(),
  geometria_origen: z.enum([
    'osm_poligono',
    'osm_punto',
    'levantamiento_manual',
    'pendiente',
  ]),
  osm_tipo: z.string().nullable(),
  osm_id: z.number().int().positive().nullable(),
  revisado_por: z.string().nullable(),
  revisado_en: z.string().nullable(),
  punto_grilla_id: z.string().min(1),
});

export const reporteRespuestaSchema = z.object({
  id: z.string().uuid(),
  categoria: z.enum(CATEGORIAS_REPORTE),
  lat: z.number(),
  lon: z.number(),
  cuenca_id: z.string().nullable(),
  nota: z.string().nullable(),
  confirmaciones: z.number().int().min(0),
  creado_en: z.string(),
  expira_en: z.string(),
});
