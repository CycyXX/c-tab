import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { alphaTab } from '@coderline/alphatab-vite';

/**
 * Replaces alphaTab's synthesizer worker entry with one that first installs C-Tab's track
 * effects (reverb and delay per track, src/renderer/src/engine/fx/worker.ts).
 */
function synthFx(): Plugin {
  const fxModule = resolve('src/renderer/src/engine/fx/worker.ts').replace(/\\/g, '/');
  const workerEntry = /[\\/]@coderline[\\/]alphatab[\\/]dist[\\/]alphaTab\.worker\.mjs$/;
  return {
    name: 'ctab-synth-fx',
    enforce: 'pre',
    load(id) {
      if (!workerEntry.test(id.split('?')[0])) return null;
      return [
        `import * as alphaTab from './alphaTab.core.mjs';`,
        `import { installSynthFx } from ${JSON.stringify(fxModule)};`,
        `installSynthFx(alphaTab);`,
        `alphaTab.Environment.initializeWorker();`,
      ].join('\n');
    },
  };
}

export default defineConfig({
  main: {
    build: {
      externalizeDeps: true,
      rollupOptions: { input: { index: resolve('src/main/index.ts') } },
    },
  },
  preload: {
    build: {
      externalizeDeps: true,
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    base: './',
    plugins: [synthFx(), react(), alphaTab()],
    build: {
      rollupOptions: { input: { index: resolve('src/renderer/index.html') } },
    },
  },
});
