import type { ClapApi } from './index';

declare global {
  interface Window {
    clap: ClapApi;
  }
}

export {};
