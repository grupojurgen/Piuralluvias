/// <reference types="vite/client" />

declare module '*.geojson' {
  const value: unknown;
  export default value;
}

interface ImportMetaEnv {
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_MAP_STYLE_URL?: string;
  readonly VITE_CARTO_KEY?: string;
  readonly VITE_APP_VERSION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
