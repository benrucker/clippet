import type { ClippetApi } from '@shared/types';

declare global {
  interface Window {
    clippet: ClippetApi;
  }
}

export {};
