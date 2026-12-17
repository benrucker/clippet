import type { ClapApi } from '@shared/types';

declare global {
  interface Window {
    clap: ClapApi;
  }
}

export {};
