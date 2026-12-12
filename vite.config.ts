import { defineConfig } from 'vite';
import { diskWatch } from './scripts/disk-watch';
import { languagePages } from './scripts/language-pages';
import { llmsFiles } from './scripts/llms';
import { serviceWorkerBuild } from './scripts/service-worker';

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  plugins: [languagePages(), diskWatch(), llmsFiles(), serviceWorkerBuild()],
});
