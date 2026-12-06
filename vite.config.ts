import { defineConfig } from 'vite';
import { diskDirectory } from './scripts/disk-server';
import { languagePages } from './scripts/language-pages';

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  plugins: [diskDirectory(), languagePages()],
});
