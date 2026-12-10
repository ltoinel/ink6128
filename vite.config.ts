import { defineConfig } from 'vite';
import { diskWatch } from './scripts/disk-watch';
import { languagePages } from './scripts/language-pages';

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  plugins: [languagePages(), diskWatch()],
});
