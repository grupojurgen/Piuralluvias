# SPEC.md — Monitor de lluvias y aniegos para Piura

Versión 1.0 · 26 dic 2026 · Centro: **-5.1945, -80.6328** · Radio operativo: **100 km** · Sin código de aplicación (solo especificación, SQL y configuración).

**Marcas de verificación:** **[V]** contrastado con una fuente pública el 26 dic 2026 (ver Fuentes al final). **[P]** pendiente de verificar antes o durante la Fase 1. **[D]** decisión de diseño propuesta, ajustable.

---

## 0. Hallazgos que condicionan el diseño (leer primero)

| # | Hallazgo | Consecuencia |
|---|---|---|
| H1 | **Contexto operativo:** Piura tuvo inundaciones el 26 nov, 4 dic, 10 dic y 25 dic de 2026 [V]. | La app se usará en emergencia. Ante la duda, mostrar "sin datos", nunca "todo bien". |
| H2 | **RainViewer recortó su API** (1 ene 2026): sin nowcast, sin satélite, solo paleta Universal Blue, zoom máx. 7, 100 peticiones/IP/min, uso personal/educativo [V]. | No sirve para pronosticar. No usar en producto comercial sin acuerdo. |
| H3 | Cobertura de radar de RainViewer sobre Piura: **no verificada** [P]. Es probable que no exista. | La app debe detectar y declarar "sin cobertura". Sin eco no significa sin lluvia. |
| H4 | **Sí hay radares locales:** UDEP (banda X, Estación Ramón Mugica; alcance publicado de 70 a 100 km según la página) e IGP (SOPHy) [V]. No se encontró API pública [P]. | Gestionar convenio con UDEP/IGP es la mejora de mayor valor. Hasta entonces, la app **no** ve la lluvia mejor que un radar: aporta traducción local, cuencas y reportes. |
| H5 | **Open-Meteo es un modelo numérico, no una medición.** En Sudamérica los datos de 15 min se interpolan de datos horarios [V]. | Rotular siempre "estimado por modelo". La lluvia convectiva local puede quedar muy subestimada. |
| H6 | El "catálogo de 15" **no se pudo confirmar como oficial**. Las cifras difieren: 34 en el distrito de Piura, 40 en Piura + 52 en 26 de Octubre + 42 en Castilla, o 730 en total, según la fuente [V]. | Llamarlo "15 cuencas prioritarias", no "catálogo oficial", hasta tener el documento municipal. |
| H7 | **La marca de SARE del pedido no coincide con la prensa.** Se citan 5 SARE operativos: Ignacio Merino, Nuevo Amanecer, La Molina II, El Chilcal y Cinco Esquinas; la municipalidad contaba 7 [V]. El pedido marca SARE en El Golf, Los Rosales, 4 de Octubre, La Rinconada, Asilo y 31 de Enero, y no en El Chilcal, Ignacio Merino ni Cinco Esquinas. | Todo SARE arranca como `por_verificar`. Confirmar con la Municipalidad antes de publicar. |
| H8 | Los SARE se saturan: el decano del CIP Piura sitúa el límite en unos 5–7 mm; en un caso 8 mm anegaron una cuenca hasta la cintura [V]. | Tener SARE **no** puede bajar mucho el riesgo. |
| H9 | **CARTO ahora exige API key** [V]. | Mapa base por defecto: OpenFreeMap (sin key). CARTO opcional. |

### 0.1 Alcance honesto
- **Es:** un monitor referencial que combina modelo, imagen satelital, radar si existe y reportes vecinales.
- **No es:** alerta oficial, sensor de nivel de agua ni navegador que garantice vías transitables.
- **Licencias:** RainViewer (personal/educativo) y Open-Meteo gratuito (no comercial) impiden monetizar sin planes pagados o acuerdos [V].

---

## 1. Arquitectura de datos reales (cero simulación)

### 1.1 Flujo general

```
Cron (Worker) ──► Open-Meteo ──► normaliza + índice + textos ──► KV "snapshot"
Cron (Worker) ──► RainViewer weather-maps.json ──► KV "radar"
Cron (Worker) ──► GIBS DescribeDomains ──► KV "satelite"
Navegador ──► /api/snapshot · /api/radar · /api/satelite · /api/reportes
Navegador ──► teselas directas: RainViewer, GIBS, mapa base
```

**[D]** El cron consulta las fuentes, no cada visitante: el consumo de cuota no crece con el tráfico. Las teselas van directas al navegador para que el límite de RainViewer se aplique por usuario y no a la IP del servidor.

### 1.2 Contrato común de toda capa o dato

| Campo | Significado |
|---|---|
| `fuente` | `open-meteo` \| `rainviewer` \| `gibs-ir` \| `gibs-imerg` \| `ciudadano` |
| `tipo` | `modelo` \| `observacion_radar` \| `observacion_satelite` \| `reporte` |
| `hora_dato_utc` | Hora de validez del dato |
| `hora_consulta_utc` | Hora en que el servidor lo obtuvo |
| `estado` | `OK` \| `ANTIGUO` \| `ERROR` \| `SIN_COBERTURA` \| `SIN_DATOS` |
| `valor` | Número o `null`. **Nunca 0 como sustituto de `null`** |

La UI muestra ambas horas: `14:30 UTC · 09:30 LT (UTC-5)`. Conversión con zona `America/Lima`.

### 1.3 Radar: RainViewer Public API

| Ítem | Especificación |
|---|---|
| Metadatos | `GET https://api.rainviewer.com/public/weather-maps.json` [V] |
| Campos | `version`, `generated`, `host`, `radar.past[] {time, path}` [V] |
| Tesela | `{host}{path}/256/{z}/{x}/{y}/2/1_1.png` (paleta 2 = Universal Blue; `smooth_snow`) [V] |
| Cobertura | `{host}/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png` — transparente = cubierto, negro = sin cobertura [V, confirmar leyendo una tesela real] |
| Historia | 2 h, cuadros cada 10 min, sin pronóstico [V] |
| Zoom | `maxzoom: 7` en la fuente de MapLibre (sobre-escala al acercar) |
| Límite | 100 peticiones/IP/min [V] |
| Refresco | Metadatos cada 5 min (cron). Cliente relee cada 5 min |
| Caché | KV 5 min; teselas según cabeceras del proveedor |
| Atribución | "Weather data by RainViewer" con enlace a rainviewer.com, visible [V] |

Reglas:
1. **Prueba de cobertura:** muestrear la máscara en el centro y en los 9 puntos. Estados: `CUBIERTO`, `PARCIAL`, `SIN_COBERTURA`. Verificar CORS de las teselas [P]; si falla, hacerlo en el Worker.
2. Con `SIN_COBERTURA`, mostrar un cartel fijo: *"RainViewer no tiene radar sobre esta zona. La ausencia de color NO significa que no llueva."* Sombrear el área sin cobertura.
3. El `time` del cuadro es la **hora de generación**, no la de observación [V]. Rotularlo así.
4. Precargar como máximo los teselados visibles de los 13 cuadros; si el cálculo supera 80 peticiones/min, cargar bajo demanda. Una tesela fallida es error visible, no "sin lluvia".
5. Validar que `host` pertenezca a la lista permitida antes de usarlo.
6. **Fallback:** si falla el JSON, reintentar con espera 2/4/8 s; luego estado `ERROR`, último cuadro con su hora (máx. 30 min) y activar satélite.

### 1.4 Satélite: NASA GIBS (GOES-East) e IMERG

| Capa | ID | Cadencia / latencia | Qué muestra |
|---|---|---|---|
| Infrarrojo | `GOES-East_ABI_Band13_Clean_Infrared` | 10 min, 2 km [V] | Temperatura del tope de nube. **No es lluvia** |
| Precipitación | `IMERG_Precipitation_Rate_30min` | 30 min; llega con 4–6 h de retraso [V] | Estimación satelital, ~0.1° |

GOES-East hoy es **GOES-19** (GOES-16 dejó de ser el operativo en 2025).

- Plantilla WMTS: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/{Layer}/default/{Time}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png` (orden **z/y/x**). Zoom máx. 6. IMERG confirmado en Level6 [V]; confirmar para Band13 con GetCapabilities [P].
- Horas disponibles: documento DescribeDomains de GIBS [V que existe; formato exacto de URL P]. **No adivinar marcas de tiempo.**
- Refresco: IR cada 10 min; IMERG cada 30 min. Sin clave.
- Atribución: reconocimiento de NASA GIBS y "NASA GPM IMERG".
- **Rol:** IR es el respaldo visual continuo cuando no hay radar. IMERG se muestra solo con la etiqueta *"estimado de hace N h"* y **nunca** alimenta el índice ni la ETA.
- **Fallback:** subdominios `gibs-a/b/c` [V]; luego ImageServer de NOAA/NESDIS `satellitemaps.nesdis.noaa.gov/arcgis/rest/services/ABI13_Last_24hr/ImageServer` [V que existe; integración P]; luego `ERROR`.

### 1.5 Modelo numérico: Open-Meteo

**Grilla principal** (`data/puntos_grilla.json`): Piura centro, Castilla, Veintiséis de Octubre, Catacaos, Sullana, Paita, Tambogrande, Chulucanas, Sechura. Solo el centro tiene coordenada dada; las demás se **geocodifican** (§2.2), no se escriben a mano.

**Grilla auxiliar para ETA [D]:** malla regular de 0.25° recortada al radio de 100 km (≈40 puntos, generada por fórmula).

`GET https://api.open-meteo.com/v1/forecast`

| Parámetro | Valor |
|---|---|
| `latitude`, `longitude` | Listas separadas por comas [V] |
| `current` | `precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m` |
| `hourly` | `precipitation,wind_speed_700hPa,wind_direction_700hPa` |
| `past_hours` | `72` |
| `forecast_hours` | `7` |
| `timezone` | `GMT` |
| `timeformat` | `unixtime` |
| `wind_speed_unit` | `kmh` |

Derivaciones:
- **Intensidad (mm/h)** = `current.precipitation × 3600 / current.interval` [P: confirmar `interval` con una respuesta real].
- **A1, A6, A24, A72** = suma de las últimas 1, 6, 24 y 72 horas **completas** ya transcurridas. Nunca mezclar horas futuras. Si falta una hora, el acumulado es `null`.
- El viento a 10 m se muestra al usuario; el de **700 hPa** se usa para mover celdas (el de superficie no representa el avance de las nubes).
- Guardar la coordenada de celda que devuelve la API. Puntos cercanos pueden compartir celda: indicarlo en la UI.

Cuota gratuita: < 10 000/día, 5 000/hora, 600/min, no comercial, CC BY 4.0 [V].

| Consulta | Frecuencia | Puntos | Unidades/día (suponiendo 1 por punto) |
|---|---|---|---|
| Principal | 10 min | 9 | 1 296 |
| Auxiliar | 30 min | 40 | 1 920 |
| **Total** | | | **3 216** |

El peso real de una petición con muchas variables u horas puede ser mayor [P]. Alarma al 60 % de la cuota.

- **Caché:** KV sin borrado; cada dato lleva su edad. `/api/snapshot`: `max-age=60, s-maxage=120`.
- **Fallback:** reintentos 2/4/8 s; respetar `429`. Se sirve el último snapshot válido: > 20 min = `ANTIGUO` (ámbar); > 60 min = `SIN_DATOS` (índice gris). **No hay segunda fuente numérica en v1**; se enlaza a SENAMHI.
- **Riesgo:** los Workers comparten IPs de salida y podrían recibir `429` por consumo ajeno. Mitigación: plan pagado con API key (secreto de servidor).

### 1.6 Regla estricta de veracidad

| Situación | La UI muestra |
|---|---|
| Fuente responde 0 | "0.0 mm/h según modelo · 09:30 LT" |
| Fuente falla | "Sin conexión con la fuente. Último dato: 09:10 LT" |
| Sin dato | "—" y "Sin datos" (gris) |
| Radar sin cobertura | "Sin cobertura de radar" |
| Modelo dice 0, vecinos reportan lluvia | Ambos, con aviso "Los reportes no coinciden con el modelo" |

Prohibido en producción: datos de ejemplo, interpolar huecos, animaciones de lluvia decorativas. Los *fixtures* viven solo en `tests/` y el build falla si `src/` o `server/` los importan.

---

## 2. Motor de inteligencia local

### 2.1 Cuencas prioritarias (`data/cuencas_ciegas_piura.geojson`)

| ID | Nombre | Referencia de búsqueda | Distrito | SARE según pedido | Lo que dice la prensa [V] |
|---|---|---|---|---|---|
| CC01 | El Chilcal | Urb. El Chilcal / Av. Gullman | Piura | No | SARE operativo |
| CC02 | Ignacio Merino | Urb. Ignacio Merino / Dos Grifos / Av. Cáceres | Piura | No | SARE operativo |
| CC03 | Plaza Tres Culturas | Centro, Calle Lima | Piura | No | sin confirmar |
| CC04 | El Golf | Urb. El Golf | Piura | Sí | sin confirmar |
| CC05 | Los Rosales | Urb. Los Rosales | Piura | Sí | sin confirmar |
| CC06 | 4 de Octubre | A.H. 4 de Octubre | Piura | Sí | sin confirmar |
| CC07 | La Rinconada | Sector La Rinconada | Piura | Sí | sin confirmar |
| CC08 | Asilo de Ancianos | Zona Asilo de Ancianos | Piura | Sí | sin confirmar |
| CC09 | Los Algarrobos | A.H. Los Algarrobos IV Etapa | Piura | No | sin confirmar |
| CC10 | Sánchez Cerro / Jr. Tacna | Mercados y eje céntrico | Piura | No | sin confirmar |
| CC11 | La Primavera (CB-19) | A.H. La Primavera | Castilla | No | sin confirmar |
| CC12 | El Indio / Chiclayito | Sector sur | Castilla | No | sin confirmar |
| CC13 | Av. Irazola | Eje Av. Irazola | Castilla | No | sin confirmar |
| CC14 | 31 de Enero | A.H. y Dren 31 de Enero | 26 de Octubre | Sí | sin confirmar |
| CC15 | Cinco Esquinas | Las Dalias / Los Polvorines | 26 de Octubre | No | SARE operativo |

El distrito y la agrupación de cada fila vienen del pedido; validar límites con cartografía oficial [P].

**Propiedades por feature:** `id`, `nombre`, `distrito`, `codigo_municipal`, `sare_estado` (`operativo_verificado` \| `no_operativo` \| `sin_sare_verificado` \| `por_verificar`), `sare_fuente`, `sare_fecha`, `geometria_origen` (`osm_poligono` \| `osm_punto` \| `levantamiento_manual`), `osm_tipo`, `osm_id`, `revisado_por`, `revisado_en`, `punto_grilla_id`.

### 2.2 Instrucciones de geocodificación para Antigravity

1. Geocodificar con OpenStreetMap/Nominatim en un **script de preparación** (`scripts/geocodificar`), una sola vez; el resultado se revisa y se **commitea**. El build de CI solo valida el archivo, no llama a la red.
2. **Obligatorio respetar la [política de uso de Nominatim](https://operations.osmfoundation.org/policies/nominatim/):** máximo 1 petición/s sumando toda la aplicación, `User-Agent` propio con contacto, caché de resultados, atribución a OpenStreetMap, sin geocodificación masiva ni autocompletado.
3. Consulta: `https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&countrycodes=pe&bounded=1&viewbox=…&q=…`
4. **Nunca inventar ni "aproximar" coordenadas.** Sin resultado inequívoco: `geometry: null`, marcar pendiente; la cuenca aparece en la lista pero no en el mapa.
5. Un polígono de urbanización **no es** el polígono hidrológico de una cuenca. Pintarlo como "zona de referencia" hasta tener el levantamiento municipal.
6. Validar: 15 features, IDs únicos, dentro del bounding box y a ≤ 100 km del centro, polígonos cerrados, sin autointersecciones.
7. Licencia ODbL: atribuir "© OpenStreetMap contributors".

### 2.3 Índice de Riesgo de Aniego (IRA, 0–100)

Entradas del punto de grilla asociado: `I` (mm/h), `A1`, `A6`, `A24`, `A72` (mm). `n(x, u) = min(x/u, 1)`.

```
Base = 100 × [ 0.35·n(A1,10) + 0.25·n(A6,25) + 0.15·n(A24,50) + 0.25·n(I,15) ]

Fd (factor de drenaje):
  sin_sare_verificado o no_operativo ............ 1.15
  por_verificar ................................. 1.00
  operativo_verificado y A1 < 5 mm .............. 0.90
  operativo_verificado y A1 ≥ 5 mm .............. 1.00

Piso (agua que puede seguir empozada):
  A24 ≥ 30 mm → 50      si no, A72 ≥ 20 mm → 25      si no → 0

IRA = redondear( max( Piso, min(100, Base × Fd) ) )
```

| IRA | Nivel | Icono | Significado práctico |
|---|---|---|---|
| 0–24 | Bajo | ✓ | Sin señal relevante de aniego |
| 25–49 | Moderado | ! | Posibles charcos; conducir con precaución |
| 50–74 | Alto | ▲ | Probable aniego; evitar la zona si se puede |
| 75–100 | Crítico | ■ | Aniego muy probable; no cruzar agua empozada |
| — | Sin datos | ? | Falta `I`, `A1`, `A6`, `A24` o `A72`, o el dato tiene > 60 min |

Casos de prueba (deben cumplirse exactamente):

| Caso | I | A1 | A6 | A24 | A72 | SARE | IRA | Nivel |
|---|---|---|---|---|---|---|---|---|
| Seco | 0 | 0 | 0 | 0 | 0 | por_verificar | 0 | Bajo |
| Llovizna | 1 | 1 | 1 | 1 | 1 | por_verificar | 6 | Bajo |
| Lluvia moderada | 4 | 4 | 4 | 4 | 4 | por_verificar | 26 | Moderado |
| 8 mm en 1 h | 8 | 8 | 8 | 8 | 8 | sin SARE | 59 | Alto |
| Igual con SARE | 8 | 8 | 8 | 8 | 8 | operativo | 52 | Alto |
| Extrema | 30 | 40 | 60 | 65 | 65 | operativo | 100 | Crítico |
| Seco tras diluvio | 0 | 0 | 0 | 45 | 60 | por_verificar | 50 | Alto |

**Calibración [D]:** pesos y umbrales son una primera propuesta, anclada en H8, **no validada**. Antes de publicar, comparar con los eventos del 26 nov, 4 dic, 10 dic y 25 dic usando el pronóstico histórico de Open-Meteo y la estación de SENAMHI (que reportó 65.6 mm en una jornada de diciembre [V]). Si el modelo subestima mucho, bajar umbrales y documentarlo. Versionar como `ira_version`.

**Limitación a mostrar:** las cuencas de la ciudad comparten una o pocas celdas del modelo; la diferencia entre ellas viene casi solo del drenaje y de los reportes.

**Aviso permanente en panel y tarjetas:** *"Monitor referencial complementario basado en modelos. No es una alerta oficial de SENAMHI ni del COER. Ante emergencia: Defensa Civil 115 · Bomberos 116 · Policía 105 · SAMU 106."*

Los reportes ciudadanos **no** modifican el IRA; se muestran como insignia aparte ("2 vecinos reportan calle anegada").

### 2.4 Estimador de ETA y Modo Ruta

**Celdas activas:** puntos de la grilla auxiliar o principal con ≥ 0.5 mm/h. Si hay cobertura de radar, pueden añadirse ecos sobre umbral (v2).

Algoritmo, para un destino P:
1. Vector de cada celda desde el viento a 700 hPa. La dirección meteorológica indica **de dónde** viene: `u = −s·sin(θ)` (este), `v = −s·cos(θ)` (norte), en km/h.
2. Proyectar a plano local en km centrado en P. `d = P − C`.
3. `avance = d · v̂`; `desvío = |d × v̂|`.
4. Impacta si `avance > 0` y `desvío ≤ 10 + 0.2·avance` km.
5. `t = avance / s × 60` min. Tomar la celda con menor `t`.
6. Mostrar rango `[0.7t, 1.3t]` redondeado a 10 min.

Reglas de salida:
- Lluvia ≥ 0.5 mm/h ya en P → "Lloviendo ahora (según modelo)".
- `s < 5 km/h` → "Lluvia casi estacionaria: sin ETA".
- `t > 180 min` o sin impacto → "Sin llegada estimada en 3 h". No decir "no lloverá".
- Segunda opinión: primera hora pronosticada en P con ≥ 0.5 mm. Si difiere ≤ 60 min → confianza **media**; si no → **baja**. Nunca "alta" sin radar.
- La lluvia puede formarse encima sin desplazarse; la ETA no lo anticipa. Decirlo en la ayuda.

Geolocalización: opcional, solo al pulsar, calculada en el navegador, nunca enviada al servidor para la ETA.

**Modo Ruta** (Piura–Paita, Piura–Sullana, Piura–Chulucanas):
- Geometrías en `data/rutas.geojson`, extraídas de OSM en preparación y revisadas; no dibujadas a mano.
- Muestrear cada 5 km; hora de paso según velocidad elegida (por defecto 60 km/h).
- Para cada muestra, usar el pronóstico de la hora de paso y la ETA de celdas.
- Salida: tramos `sin señal` / `posible lluvia` / `lluvia probable` / `sin datos` + reportes activos a ≤ 1 km.
- Nunca afirmar "ruta segura". Recordar que las quebradas y vías pueden cortarse sin lluvia local.

### 2.5 Traductor a lenguaje claro (sin LLM)

Se evalúa en orden; la primera regla que aplica gana. Máximo 2 frases.

| Prioridad | Condición | Texto |
|---|---|---|
| 1 | Sin datos | "No hay datos recientes. No asumas que no llueve; mira la calle y los canales oficiales." |
| 2 | Crítico y I ≥ 7.5 | "Lluvia fuerte y aniego muy probable en {zona}. No cruces agua empozada." |
| 3 | Crítico o Alto, I < 0.5 | "Ha llovido mucho en {zona} y puede quedar agua empozada. Evita pasar si no es necesario." |
| 4 | Crítico (resto) | "Aniego muy probable en {zona}. No cruces agua empozada y busca otra ruta." |
| 5 | Alto (resto) | "Probable aniego en {zona}. Conductores: busquen otra ruta." |
| 6 | Moderado e I ≥ 0.5 | "Está lloviendo y pueden formarse charcos. Reduce la velocidad." |
| 7 | Moderado e I < 0.5 | "Puede quedar agua empozada en {zona}. Circula con precaución." |
| 8 | ETA ≤ 60 min | "Podría llover en {zona} en {rango}. Ten listo tu plan." |
| 9 | I ≥ 0.5 | "Lluvia ligera según el modelo. Calzada posiblemente resbalosa." |
| 10 | Resto | "El modelo no registra lluvia relevante ahora en {zona}." |

`I ≥ 7.5` se toma como lluvia fuerte [D]. Anexar siempre la hora del dato. Las plantillas son constantes versionadas con pruebas unitarias.

---

## 3. Reportes ciudadanos en vivo

### 3.1 Comportamiento
- Categorías cerradas: `lluvia_fuerte`, `calle_anegada`, `transito_lento`, `via_bloqueada`.
- Vigencia fija de 2 h (las confirmaciones no la extienden).
- Coordenadas redondeadas a **3 decimales** (≈110 m).
- Nota opcional ≤ 80 caracteres. **[D]** Desactivada en el lanzamiento (`FEATURE_NOTA=false`) hasta tener moderación.
- Sin fotos, sin cuentas, sin nombres.
- Cuenca vinculada en servidor: la más cercana si está a ≤ 500 m; si no, `null`.

### 3.2 Esquema SQL (Supabase / PostgreSQL)

```sql
-- 001_esquema.sql
create type public.categoria_reporte as enum
  ('lluvia_fuerte','calle_anegada','transito_lento','via_bloqueada');

create table public.cuencas (
  id text primary key check (id ~ '^CC[0-9]{2}$'),
  nombre text not null check (char_length(nombre) <= 80)
);

create table public.reportes_ciudadanos (
  id uuid primary key default gen_random_uuid(),
  categoria public.categoria_reporte not null,
  lat numeric(6,3) not null check (lat between -6.2 and -4.0),
  lon numeric(6,3) not null check (lon between -81.5 and -79.2),
  cuenca_id text references public.cuencas(id),
  nota varchar(80) check (
    nota is null or (
      nota ~ '^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 .,;:()¿?¡!/-]{1,80}$'
      and nota !~* '(http|www\.|\.com|\.pe)'
      and nota !~ '[0-9]{7,}'
    )
  ),
  confirmaciones integer not null default 0 check (confirmaciones >= 0),
  estado text not null default 'visible' check (estado in ('visible','oculto')),
  origen_hash text not null check (origen_hash ~ '^[0-9a-f]{64}$'),
  creado_en timestamptz not null default now(),
  expira_en timestamptz not null default (now() + interval '2 hours')
);

create index reportes_vigentes_idx on public.reportes_ciudadanos (expira_en);

create table public.confirmaciones_reporte (
  reporte_id uuid not null references public.reportes_ciudadanos(id) on delete cascade,
  origen_hash text not null check (origen_hash ~ '^[0-9a-f]{64}$'),
  creado_en timestamptz not null default now(),
  primary key (reporte_id, origen_hash)
);

create table public.cuotas (
  clave text not null,
  ventana timestamptz not null,
  contador integer not null default 1,
  primary key (clave, ventana)
);

-- 002_funciones.sql
create function public.consumir_cuota(p_clave text, p_max int, p_seg int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_ventana timestamptz; v_n int;
begin
  v_ventana := to_timestamp(floor(extract(epoch from now()) / p_seg) * p_seg);
  insert into public.cuotas as c (clave, ventana) values (p_clave, v_ventana)
  on conflict (clave, ventana) do update set contador = c.contador + 1
  returning c.contador into v_n;
  return v_n <= p_max;
end $$;

create function public.crear_reporte(
  p_categoria public.categoria_reporte, p_lat numeric, p_lon numeric,
  p_cuenca text, p_nota text, p_origen text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.consumir_cuota('reporte:' || p_origen, 3, 600) then
    raise exception 'RATE_LIMIT';
  end if;
  insert into public.reportes_ciudadanos
    (categoria, lat, lon, cuenca_id, nota, origen_hash)
  values (p_categoria, round(p_lat,3), round(p_lon,3), p_cuenca, p_nota, p_origen)
  returning id into v_id;
  return v_id;
end $$;

create function public.confirmar_reporte(p_id uuid, p_origen text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_total int;
begin
  if not public.consumir_cuota('confirma:' || p_origen, 10, 600) then
    raise exception 'RATE_LIMIT';
  end if;
  perform 1 from public.reportes_ciudadanos
   where id = p_id and estado = 'visible' and expira_en > now()
     and origen_hash <> p_origen
   for update;
  if not found then raise exception 'NO_CONFIRMABLE'; end if;

  insert into public.confirmaciones_reporte (reporte_id, origen_hash)
  values (p_id, p_origen) on conflict do nothing;

  update public.reportes_ciudadanos
     set confirmaciones = (select count(*) from public.confirmaciones_reporte
                            where reporte_id = p_id)
   where id = p_id
  returning confirmaciones into v_total;
  return v_total;
end $$;

-- 004_limpieza.sql  (requiere la extensión pg_cron habilitada en Supabase)
create extension if not exists pg_cron;
select cron.schedule('purga_reportes', '*/10 * * * *',
  $$delete from public.reportes_ciudadanos where expira_en < now()$$);
select cron.schedule('purga_cuotas', '15 * * * *',
  $$delete from public.cuotas where ventana < now() - interval '1 day'$$);
```

La invisibilidad a las 2 h la garantiza la política RLS; el borrado físico ocurre como máximo unos 10 min después.

### 3.3 Confirmación comunitaria
- 1 confirmación por origen y reporte; no se puede confirmar el propio.
- 0 = "sin confirmar" (marcador hueco); ≥ 2 = "confirmado por vecinos" (marcador sólido). Esto **no** equivale a verificación oficial.
- `origen_hash = HMAC-SHA256(IP_HASH_SECRET, fecha_UTC || IP)`. La IP en claro no se guarda ni se registra. Es un dato seudónimo, no anónimo: incluir aviso de privacidad (Ley 29733).
- Limitación: redes móviles comparten IP y el hash cambia cada día. Ajustar cuotas según uso real.

---

## 4. Seguridad por diseño

### 4.1 Activos y actores
**Activos:** integridad de lo que se muestra (lo más crítico), disponibilidad durante tormentas, secretos, ubicación de quien reporta, cuotas de proveedores.
**Actores:** bromista o saboteador con reportes falsos, bot de spam, abusador de cuotas, atacante de cadena de suministro, curioso que quiere rastrear reportantes.

```
Internet ─► CDN/WAF ─► Worker (frontera de confianza) ─► Supabase
Navegador (no confiable) ─► teselas de terceros (no confiables)
Fuentes externas (no confiables: validar toda respuesta)
```

### 4.2 OWASP Top 10 (edición 2025)

| Riesgo | En esta app | Control |
|---|---|---|
| A01 Control de acceso | Escritura directa a la BD | RLS + sin grants de escritura + funciones solo `service_role` |
| A02 Mala configuración | CORS abierto, sin cabeceras | §4.6, sin CORS, sin endpoints de depuración |
| A03 Cadena de suministro | Paquete falso o comprometido | Lockfile, `npm ci`, auditoría, revisar cada dependencia nueva |
| A04 Fallos criptográficos | Hash de IP reversible | HMAC con secreto, TLS, HSTS |
| A05 Inyección | XSS en nota o popups, SQL | Sin `innerHTML`/`setHTML`; parámetros tipados |
| A06 Diseño inseguro | Falsos reportes masivos | Caducidad, cuotas, ocultamiento, no alimentan el IRA |
| A07 Autenticación | Uso de `service_role` | Solo en servidor; 2FA en Cloudflare, Supabase, GitHub |
| A08 Integridad | Scripts de CDN, datos alterados | Recursos propios; validar respuestas con Zod |
| A09 Registro y alertas | Abuso sin detectar | Logs sin PII, alertas de 4xx/5xx, `429` y cuota |
| A10 Condiciones excepcionales | Error convertido en "0 mm" | Estados explícitos; fallar cerrado |

### 4.3 Los 14 vectores de *vibe coding*
No existe una lista estándar de "14 vectores"; esta es la lista de trabajo que adopta el proyecto.

| # | Vector | Control verificable |
|---|---|---|
| 1 | Secretos en el frontend | Escaneo del bundle y del historial (gitleaks) en CI |
| 2 | RLS desactivado | Prueba que falla si alguna tabla `public` no tiene RLS |
| 3 | `service_role` expuesto | Nunca con prefijo `VITE_`; búsqueda en `dist/` |
| 4 | Validación solo en cliente | Zod en servidor + `check` en BD |
| 5 | Sin límite de peticiones | Cuota atómica en BD + regla WAF |
| 6 | XSS | Lint que prohíbe `dangerouslySetInnerHTML`, `innerHTML`, `setHTML` |
| 7 | Proxy abierto / SSRF | §4.5 |
| 8 | CORS permisivo | Sin `Access-Control-Allow-Origin: *` en `/api` |
| 9 | Dependencias alucinadas | Verificar nombre, autor y descargas antes de instalar |
| 10 | Errores verbosos / PII en logs | Respuesta `{codigo}` genérica; sin IP ni cuerpos |
| 11 | Datos simulados en producción | Regla de §1.6 en CI |
| 12 | Cabeceras ausentes | Prueba e2e que compara cabeceras exactas |
| 13 | Asignación masiva / IDOR | `z.strictObject`; el cliente no envía `id`, `expira_en`, `confirmaciones` ni `estado` |
| 14 | Consumo sin tope (costos) | Cron independiente del tráfico, alertas de gasto |

### 4.4 RLS y privilegios

```sql
-- 003_rls.sql
alter table public.cuencas                enable row level security;
alter table public.reportes_ciudadanos    enable row level security;
alter table public.confirmaciones_reporte enable row level security;
alter table public.cuotas                 enable row level security;

revoke all on public.cuencas, public.reportes_ciudadanos,
  public.confirmaciones_reporte, public.cuotas from anon, authenticated;

grant select on public.cuencas to anon;
create policy cuencas_lectura on public.cuencas
  for select to anon using (true);

grant select (id, categoria, lat, lon, cuenca_id, nota,
              confirmaciones, creado_en, expira_en, estado)
  on public.reportes_ciudadanos to anon;
create policy reportes_lectura_vigentes on public.reportes_ciudadanos
  for select to anon
  using (estado = 'visible' and expira_en > now());

-- Sin políticas de INSERT/UPDATE/DELETE: quedan denegadas.
revoke execute on function
  public.consumir_cuota(text,int,int),
  public.crear_reporte(public.categoria_reporte,numeric,numeric,text,text,text),
  public.confirmar_reporte(uuid,text)
  from public, anon, authenticated;
grant execute on function
  public.crear_reporte(public.categoria_reporte,numeric,numeric,text,text,text),
  public.confirmar_reporte(uuid,text)
  to service_role;
```

`origen_hash` queda fuera del `grant`: el cliente debe pedir columnas explícitas (`select *` falla). Lectura en servidor con la clave `anon` (respeta RLS); escritura solo con las dos funciones.

### 4.5 API, validación, Turnstile y SSRF

| Ruta | Método | Caché | Protección |
|---|---|---|---|
| `/api/snapshot` | GET | 60 s / 120 s | — |
| `/api/radar` | GET | 120 s | — |
| `/api/satelite` | GET | 300 s | — |
| `/api/reportes` | GET | 30 s | lectura `anon` |
| `/api/reportes` | POST | no | Turnstile + cuota |
| `/api/reportes/:id/confirmar` | POST | no | Turnstile + cuota |
| `/api/salud` | GET | 30 s | sin detalles internos |

**Esquema Zod del POST** (objeto estricto):

| Campo | Regla |
|---|---|
| `categoria` | enum de 4 valores |
| `lat` | número finito, [-6.2, -4.0], sin coerción |
| `lon` | número finito, [-81.5, -79.2], sin coerción |
| `nota` | opcional; `trim`, NFC, 1–80, mismo regex que la BD |
| `turnstileToken` | string 1–2048 |

Además: `:id` debe ser UUID; `Content-Type: application/json`; cuerpo ≤ 2 KB; `Origin` propio. El bounding box es mayor que el radio; el servidor aplica **además** haversine ≤ 100 km.

**Turnstile:** `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` con `secret`, `response`, `remoteip`. Verificar `success`, `hostname` y `action`. Token de un solo uso y corta vida. Si la verificación no responde, **rechazar**.

**Orden:** método/origen/tamaño → Zod → Turnstile → hash → función SQL (cuota + inserción).

**SSRF:**
- No existe `/api/proxy?url=`. Ninguna URL saliente se forma con texto del usuario.
- Un único envoltorio de `fetch` con lista exacta: `api.open-meteo.com`, `api.rainviewer.com`, `tilecache.rainviewer.com`, `gibs.earthdata.nasa.gov`, `gibs-a/b/c.earthdata.nasa.gov`, `satellitemaps.nesdis.noaa.gov`, `challenges.cloudflare.com`, y el host exacto del proyecto Supabase.
- Solo HTTPS, `redirect: "manual"`, timeout 5 s, tamaño máximo 2 MB, sin comodines.

### 4.6 Cabeceras HTTP

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob: https://tilecache.rainviewer.com https://gibs.earthdata.nasa.gov https://tiles.openfreemap.org https://s3.amazonaws.com; connect-src 'self' https://tilecache.rainviewer.com https://gibs.earthdata.nasa.gov https://tiles.openfreemap.org https://s3.amazonaws.com; font-src 'self'; worker-src 'self'; frame-src https://challenges.cloudflare.com; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
Strict-Transport-Security: max-age=63072000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=()
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
```

- Usar la **compilación CSP** de MapLibre GL con su worker servido desde el propio dominio. Si se usa la compilación estándar: `worker-src blob:` y `child-src blob:`.
- Si se usan los subdominios `gibs-a/b/c` o NOAA desde el navegador, añadirlos explícitamente.
- Si se activa CARTO, añadir a `img-src` y `connect-src`: `https://basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com https://*.basemaps.cartocdn.com`.
- Desplegar primero como `Report-Only` y corregir antes de aplicar. `preload` de HSTS solo cuando el dominio sea definitivo.

---

## 5. Stack y estructura

### 5.1 Stack
- **Frontend:** React, Vite, TypeScript `strict` (+ `noUncheckedIndexedAccess`), Tailwind CSS, MapLibre GL JS.
- **Backend [D]:** Cloudflare Workers (estáticos + API + Cron Triggers + KV). Se prefiere a Vercel porque su plan Hobby es para uso no comercial y Turnstile es nativo. Verificar límites de CPU y de escrituras KV del plan [P].
- **Datos:** Supabase (PostgreSQL, pg_cron).
- **Pruebas:** Vitest, Playwright.
- **Mapa base:** OpenFreeMap [V que es gratuito, sin garantías]. Relieve: teselas Terrarium en S3 [P].
- **3D:** opcional y apagado por defecto en móvil. Piura es muy plana y un DEM global no delimita depresiones urbanas; no usarlo para inferir cuencas. Cobertura de alturas de edificios en OSM: verificar [P].
- **Capas:** mapa base, radar, IR, IMERG, puntos del modelo, viento, cuencas, rutas, reportes, relieve/edificios.

### 5.2 Árbol de archivos

```
piura-lluvias/
├─ SPEC.md
├─ package.json · package-lock.json · tsconfig.json · vite.config.ts
├─ tailwind.config.ts · wrangler.toml · .gitignore
├─ .env.example · .dev.vars.example
├─ index.html
├─ public/            _headers · favicon.svg · manifest.webmanifest
├─ data/              cuencas_ciegas_piura.geojson · puntos_grilla.json · rutas.geojson
├─ scripts/           geocodificar.ts · extraer-rutas.ts · validar-geojson.ts · revisar-bundle.ts
├─ shared/            esquemas.ts · constantes.ts · tipos.ts · geo.ts
│  └─ reglas/         ira.ts · eta.ts · textos.ts
├─ server/
│  ├─ index.ts · cron.ts
│  ├─ rutas/          snapshot.ts · radar.ts · satelite.ts · reportes.ts · confirmar.ts · salud.ts
│  └─ lib/            fetch-seguro.ts · turnstile.ts · origen.ts · supabase.ts · cabeceras.ts · log.ts
├─ src/
│  ├─ main.tsx · App.tsx
│  ├─ mapa/           MapaBase.tsx · capas/{Radar,Satelite,Modelo,Cuencas,Rutas,Reportes,Relieve}.ts
│  ├─ componentes/    BarraSuperior · EstadoFuentes · PanelCuencas · ModoRuta · LineaTiempo
│  │                  BotonReporte · HojaReporte · AvisoNoOficial · Atribuciones
│  ├─ hooks/          useSnapshot.ts · useRadar.ts · useReportes.ts · useGeolocalizacion.ts
│  └─ estilos/        tokens.css · index.css
├─ supabase/migrations/  001_esquema.sql · 002_funciones.sql · 003_rls.sql · 004_limpieza.sql · 005_cuencas.sql
├─ tests/             unit/ · integracion/ · e2e/ · fixtures/
└─ .github/workflows/ ci.yml
```

### 5.3 Variables de entorno

| Variable | Ámbito | Nota |
|---|---|---|
| `VITE_TURNSTILE_SITE_KEY` | Pública | Diseñada para exponerse |
| `VITE_MAP_STYLE_URL` | Pública | Estilo del mapa base |
| `VITE_CARTO_KEY` | Pública, opcional | Visible en las URLs; restringir en el proveedor si se puede |
| `VITE_APP_VERSION` | Pública | Versión/commit |
| `TURNSTILE_SECRET_KEY` | **Secreta** | |
| `SUPABASE_URL` | Servidor | |
| `SUPABASE_ANON_KEY` | Servidor | Lectura bajo RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secreta, crítica** | Solo para las 2 funciones de escritura |
| `IP_HASH_SECRET` | **Secreta** | ≥ 32 bytes aleatorios |
| `OPEN_METEO_API_KEY` | **Secreta**, opcional | Plan pagado |
| `APP_ORIGIN`, `FEATURE_NOTA`, `FEATURE_REPORTES` | Servidor | Interruptores |

Secretos con `wrangler secret`; nunca en el repositorio.

---

## 6. Sistema de diseño (modo oscuro táctico)

### 6.1 Layout

**Móvil (≤ 767 px):**
```
┌ Piura Lluvias · 09:30 LT · ● fuentes ┐
│                                       │
│            MAPA (pantalla)        [≡] │
│                                 [ + ] │ ← Reportar
│ ▶ ──●────────────  09:20 LT           │
├ Hoja inferior: peor nivel + 1 frase ──┤
└ deslizar: 15 cuencas · rutas ─────────┘
```
**Escritorio (≥ 1024 px):** barra superior con título, hora UTC y LT, chips de fuentes; panel lateral de 360 px colapsable (cuencas ordenadas por IRA, pestaña de rutas); línea de tiempo abajo; botón de reporte abajo a la derecha. 768–1023 px: panel superpuesto.

- **Línea de tiempo:** Play/Pausa sobre cuadros pasados de radar (si hay cobertura) o IR. Separar visualmente "observado" de "pronóstico (modelo)"; no animar pronóstico como si fuera radar.
- **Uso bajo lluvia:** objetivos táctiles ≥ 48 px (reportar 64 px), flujo de reporte en 3 toques, respetar `safe-area`, funciona con una mano.
- **Sin WebGL o mapa caído:** la lista de cuencas sigue funcionando.

### 6.2 Color

| Token | Hex | Uso |
|---|---|---|
| `fondo` | `#0B1220` | Aplicación |
| `superficie` | `#121B2B` | Paneles |
| `borde` | `#26344A` | Divisores decorativos |
| `texto` | `#E6EDF7` | Principal |
| `texto-2` | `#9FB0C8` | Secundario |
| `acento` | `#38BDF8` | Acciones y foco |
| `bajo` | `#34D399` | ✓ Bajo |
| `moderado` | `#FACC15` | ! Moderado |
| `alto` | `#FB923C` | ▲ Alto |
| `critico` | `#F43F5E` | ■ Crítico |
| `sin-datos` | `#94A3B8` | ? Sin datos |

Nunca solo color: siempre icono + palabra. En botones rellenos, texto `#0B1220`. La paleta del radar (Universal Blue) tiene su propia leyenda y no usa estos tokens.

### 6.3 Tipografía
Inter (interfaz) y JetBrains Mono (cifras, horas), **alojadas en el propio dominio**. Escala: 12 (metadatos, mínimo) · 14 · 16 (cuerpo) · 20 · 28 (cifra principal). Números tabulares.

### 6.4 Estados

| Estado | Presentación |
|---|---|
| Cargando | Esqueletos; sin cifras provisionales |
| Error de fuente | Chip rojo + hora del último dato + "Reintentar" |
| Dato antiguo | Chip ámbar "hace N min" |
| Sin lluvia | "El modelo no registra lluvia · 09:30 LT" (tono neutro, sin celebrar) |
| Sin cobertura radar | Cartel fijo de §1.3 |
| Sin datos | Gris, nunca verde |
| Sin conexión | Último snapshot marcado como antiguo; reportar deshabilitado |
| Envío de reporte | Enviando / publicado / límite alcanzado / falló (conservar selección) |

Accesibilidad: WCAG 2.1 AA, navegación por teclado, `aria-live` para cambios de nivel, `prefers-reduced-motion`.

---

## 7. Plan de implementación

Por H1, publicar la Fase 1 en cuanto pase sus criterios, con el aviso no oficial y enlaces a fuentes oficiales.

### Fase 1 — Mapa y datos reales
**Alcance:** mapa, capas radar/IR/IMERG, cron, KV, snapshot, estados, atribuciones, cabeceras básicas. Resolver los [P] de fuentes y solicitar convenio a UDEP/IGP.

Aceptación:
- [ ] Informe `docs/fuentes.md` con la cobertura RainViewer en los 9 puntos y una respuesta real de cada API.
- [ ] El 100 % de cifras y capas muestra fuente y hora UTC + LT.
- [ ] Bloquear cada fuente por separado produce su estado de error en ≤ 2 ciclos, sin ningún valor 0 sustituto.
- [ ] Datos de > 20 y > 60 min cambian a `ANTIGUO` y `SIN_DATOS` (pruebas con reloj simulado).
- [ ] Con 100 usuarios simulados, las llamadas a Open-Meteo no aumentan.
- [ ] LCP ≤ 2.5 s y JS inicial (sin MapLibre) ≤ 200 KB gzip en móvil de gama media con 4G.

### Fase 2 — Cuencas, IRA, ETA y rutas
Aceptación:
- [ ] GeoJSON con 15 features validados; 0 coordenadas sin `osm_id` o revisor; los no resueltos quedan `null`.
- [ ] Estado SARE de cada cuenca con fuente y fecha, o `por_verificar`.
- [ ] Los 7 casos del IRA y todas las reglas de texto pasan en pruebas unitarias.
- [ ] ETA: pruebas con viento desde N, E, S, O, viento < 5 km/h y celda alejándose.
- [ ] Informe de calibración contra ≥ 4 eventos, con aciertos, fallos y ajustes.
- [ ] 3 rutas revisadas sobre el mapa.
- [ ] Aviso no oficial visible sin hacer scroll en móvil (360 × 640).

### Fase 3 — Reportes seguros
Aceptación:
- [ ] Con clave `anon`: `insert`, `update`, `delete`, `select *`, leer `origen_hash` y ejecutar las funciones **fallan**.
- [ ] 4.º reporte en 10 min del mismo origen → `429`.
- [ ] Token Turnstile ausente, inválido o reutilizado → `403`.
- [ ] Coordenadas fuera de rango, campos extra, HTML o URL en nota → `400`.
- [ ] Reporte invisible a las 2 h 0 min y borrado antes de 2 h 15 min.
- [ ] Doble confirmación no suma; autoconfirmación rechazada.
- [ ] `FEATURE_REPORTES=false` apaga la escritura sin desplegar código.

### Fase 4 — Endurecimiento y despliegue
Aceptación:
- [ ] CSP aplicada sin violaciones en el recorrido e2e; cabeceras iguales a §4.6.
- [ ] 0 secretos en repositorio y `dist/`; 0 vulnerabilidades altas o críticas sin justificar.
- [ ] 500 lecturas concurrentes: p95 < 500 ms y errores < 1 %.
- [ ] Alertas probadas: fuente caída > 30 min, cuota > 60 %, pico de `429`.
- [ ] Lighthouse accesibilidad ≥ 95 y revisión manual con teclado.
- [ ] Runbook: rotar secretos, ocultar reportes, apagar funciones, restaurar.
- [ ] Aviso de privacidad y términos publicados.

### Pendientes del responsable del proyecto
1. ¿Habrá ingresos o publicidad? Cambia las licencias de RainViewer y Open-Meteo.
2. Pedir a la Municipalidad el catálogo de cuencas y el estado de los SARE.
3. Pedir a UDEP e IGP acceso a datos de radar.
4. Quién moderará reportes durante una emergencia.

---

## Fuentes consultadas (26 dic 2026)

- RainViewer: [transición de la API](https://www.rainviewer.com/api/transition-faq.html) · [Weather Maps API](https://www.rainviewer.com/api/weather-maps-api.md) · [API y atribución](https://rainviewer.com/api.html)
- Open-Meteo: [términos](https://open-meteo.com/en/terms) · [documentación](https://open-meteo.com/en/docs) · [portada](https://open-meteo.com/)
- NASA GIBS: [endpoints](https://wiki.earthdata.nasa.gov/x/RQrgB) · [capas geoestacionarias](https://wiki.earthdata.nasa.gov/x/LgJX) · [ejemplo de uso de IMERG](https://github.com/MapCairn/mapcairn/pull/22) (tercero)
- [Política de Nominatim](https://operations.osmfoundation.org/policies/nominatim/) · [CARTO Basemaps](https://www.carto.com/basemaps/apikey/) · [OpenFreeMap](https://openfreemap.org/tos/)
- Radares: [UDEP](https://www.udep.edu.pe/hoy/2026/11/donde-esta-lloviendo-ahora-asi-funciona-el-radar-de-lluvias-de-la-udep/) · [IGP](https://elperuano.pe/noticia/301788-piura-igp-fortalece-monitoreo-de-lluvias-con-radar-meteorologico)
- SARE y cuencas: [El Peruano](https://elperuano.pe/noticia/310368--ministro-de-vivienda-cinco-sistemas-pluviales-operan-en-piura-tras-intensa-lluvia) · [El Tiempo, SARE](https://eltiempo.pe/anclado/piura-los-sare-que-no-salvan-de-la-inundacion/) · [El Tiempo, 34 cuencas](https://eltiempo.pe/local/intervienen-21-de-las-34-cuencas-ciegas-en-piura/) · [Municipalidad de Piura](https://www.gob.pe/institucion/munipiura/noticias/1427763-piura-prepara-acciones-urgentes-ante-el-nino-2026-2027-y-espera-decreto-de-urgencia) · [La República](https://larepublica.pe/sociedad/2026/12/03/inundacion-en-piura-deja-947-damnificados-y-539-viviendas-inhabitables-por-lluvias-intensas-152889)
- Lluvias: [Perú Informa, 65.6 mm](https://www.peruinforma.com/lluvias-torrenciales-de-casi-cinco-horas-inundan-viviendas-calles-y-comercios-en-piura/) · [Canal N, 25 dic](https://canaln.pe/actualidad/inundaciones-santa-margarita-exigen-bombeo-permanente-piura-n497074)
