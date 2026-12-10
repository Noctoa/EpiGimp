import { contextBridge } from 'electron';

// API exposée au renderer. S'étoffera avec l'I/O fichiers (issue #8).
const api = {
  platform: process.platform,
};

export type EpiGimpApi = typeof api;

contextBridge.exposeInMainWorld('epigimp', api);
