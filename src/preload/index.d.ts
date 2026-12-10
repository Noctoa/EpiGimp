import type { EpiGimpApi } from './index';

declare global {
  interface Window {
    epigimp: EpiGimpApi;
  }
}
