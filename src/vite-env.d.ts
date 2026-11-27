/// <reference types="vite/client" />

declare module '*.json' {
  const value: unknown;
  export default value;
}

/** 由 vite define 注入的应用版本号（= package.json 的 version） */
declare const __APP_VERSION__: string;
