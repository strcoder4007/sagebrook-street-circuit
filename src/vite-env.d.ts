/// <reference types="vite/client" />

import type { GameDebugApi } from './core/Game';

declare global {
  interface Window {
    /** Read-only state plus test teleport helpers, attached by main.ts. */
    __game?: GameDebugApi;
  }
}

export {};
