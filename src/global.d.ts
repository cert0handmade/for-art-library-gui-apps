import type { AtelierBridge } from '../electron/preload';

declare global {
  interface Window {
    atelier: AtelierBridge;
  }
}

export {};
