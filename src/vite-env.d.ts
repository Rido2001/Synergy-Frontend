/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Deployed Auth Suitelet URL, for `vite dev` where NetSuite doesn't inject the span into index.html. */
  readonly VITE_AUTH_API_URL?: string;
  /** Deployed Data Suitelet URL, for `vite dev` where NetSuite doesn't inject the span into index.html. */
  readonly VITE_DATA_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
