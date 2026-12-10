import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

const alias = { '@core': resolve(__dirname, 'src/core') };

export default defineConfig({
  main: { resolve: { alias } },
  preload: {},
  renderer: {
    resolve: { alias },
    plugins: [react()],
  },
});
