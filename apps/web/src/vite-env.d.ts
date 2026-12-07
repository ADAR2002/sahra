/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public base URL phones should use, e.g. http://192.168.1.20:5173. Used for the QR code. */
  readonly VITE_PUBLIC_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
