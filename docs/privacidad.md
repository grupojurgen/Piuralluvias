# Aviso de Privacidad y Términos de Uso — Piura Lluvias

## 1. Alcance y exención de responsabilidad
**Piura Lluvias** es un monitor referencial complementario basado en modelos numéricos (Open-Meteo), imágenes satelitales (NASA GIBS), radar público (RainViewer, actualmente sin cobertura sobre Piura) y reportes vecinales.

- **No es una alerta oficial** de SENAMHI, COER Piura, INDECI ni la Municipalidad Provincial de Piura.
- **No sustituye** sensores de nivel de agua ni garantiza vías transitables.
- Ante una emergencia real, comunícate con los canales oficiales: **Defensa Civil 115 · Bomberos 116 · Policía 105 · SAMU 106**.

## 2. Privacidad y protección de datos (Ley N.º 29733 — Perú)
La aplicación está diseñada bajo minimización estricta de datos:

- **Sin cuentas, nombres, correos ni fotografías.**
- **Ubicación para ETA**: si decides pulsar «Mi ubicación», la coordenada se procesa **exclusivamente en tu navegador** y nunca se envía al servidor.
- **Reportes ciudadanos**:
  - Las coordenadas se redondean automáticamente a **3 decimales** (precisión aproximada de ~110 metros).
  - La vigencia pública es fija de **2 horas**; posteriormente quedan invisibles por política RLS y se purgan físicamente en un máximo de ~10 minutos.
  - Para prevenir spam y abuso sin crear cuentas, el servidor genera un identificador **seudónimo diario** (`HMAC-SHA256(secreto_servidor, fecha_UTC || IP)`). Tu dirección IP en claro **jamás se almacena en la base de datos ni se escribe en logs**. Este identificador seudónimo no es accesible desde el cliente (`origen_hash` está bloqueado a nivel de privilegios SQL).

## 3. Licencias y atribuciones de terceros
- **Open-Meteo**: datos de modelo numérico bajo licencia CC BY 4.0 (plan gratuito restringido a uso no comercial).
- **RainViewer**: Weather data by RainViewer (plan público restringido a uso personal/educativo).
- **NASA GIBS / GPM IMERG**: imágenes satelitales de dominio público con reconocimiento a NASA GIBS y NASA GPM IMERG.
- **OpenFreeMap / OpenStreetMap**: mapa base y geometrías de referencia bajo licencia ODbL (`© OpenStreetMap contributors`).
