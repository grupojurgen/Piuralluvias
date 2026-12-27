# Verificación de fuentes reales (SPEC.md Fase 1)

Fecha de verificación UTC: `2026-12-27T03:30:27.664Z`

## 1. RainViewer Public API
- Estado HTTP metadatos: `200`
- `version`: `2.0`, `host`: `https://tilecache.rainviewer.com`, cuadros pasados: `13`
- Tesela cobertura z=7 (35/65): HTTP `200`, tamaño `914` bytes, CORS `*`
- Resultado verificación píxeles de cobertura (centro + 9 puntos grilla): `SIN_COBERTURA` (`0/10` puntos cubiertos en Piura) — la aplicación activa cartel fijo y respaldo satelital GOES-East IR.

## 2. Open-Meteo Forecast API
- Estado HTTP: `200`
- Celda devuelta para Piura centro: `-5.1669593, -80.63583`
- `current.interval`: `900` s, `current.precipitation`: `0.5` mm
- Horas en `hourly.time`: `79`

## 3. NASA GIBS WMTS
- GOES-East Band13 DescribeDomains (Level6): HTTP `200`
```xml
<Domains xmlns:ows='http://www.opengis.net/ows/1.1'><SpaceDomain><BoundingBox minx='-20037508.342789' maxy='20037508.342789' crs='urn:ogc:def:crs:EPSG::3857' miny='-20037508.342789' maxx='20037508.342789'/></SpaceDomain><DimensionDomain><ows:Identifier>time</ows:Identifier><Domain>2019-08-06T00:00:00Z/2019-08-06T11:10:00Z/PT10M,2019-09-01T10:00:00Z/2019-09-01T23:50:00Z/PT10M,2019-09-02T10:00:00Z/2019-09-02T23:50:00Z/PT10M,2019-09-03T10:00:00Z/2019-09-03T20:40:00Z/PT10M,2019-09-03T21:00:00Z/2019-09-03T23:50:00Z/PT10M,2019-09-04T10:00:00Z/2019-09-04T23:50:00Z/PT10M,2019-09-05T10:00:00Z/2019-09-0
```
- IMERG 30min DescribeDomains (Level6): HTTP `200`
```xml
<Domains xmlns:ows='http://www.opengis.net/ows/1.1'><SpaceDomain><BoundingBox miny='-20037508.342789' crs='urn:ogc:def:crs:EPSG::3857' minx='-20037508.342789' maxy='20037508.342789' maxx='20037508.342789'/></SpaceDomain><DimensionDomain><ows:Identifier>time</ows:Identifier><Domain>1998-01-01T00:00:00Z/2025-08-31T23:30:00Z/PT30M,2025-09-02T09:30:00Z/2025-09-02T09:30:00Z/PT30M,2025-09-02T11:00:00Z/2025-09-02T11:30:00Z/PT30M,2025-09-03T04:00:00Z/2025-09-03T04:00:00Z/PT30M,2025-09-03T05:00:00Z/2025-09-03T05:30:00Z/PT30M,2025-09-04T06:30:00Z/2025-09-04T07:00:00Z/PT30M,2025-09-04T12:30:00Z/2025-09-0
```

## 4. OpenFreeMap Estilo Base
- URL: `https://tiles.openfreemap.org/styles/dark` → HTTP `200`
- `glyphs`: `https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf`
- `sprite`: `https://tiles.openfreemap.org/sprites/ofm_f384/ofm`
- `sources`: `{"ne2_shaded":{"maxzoom":6,"tileSize":256,"tiles":["https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png"],"type":"raster"},"openmaptiles":{"type":"vector","url":"https://tiles.openfreemap.org/planet"}}`
