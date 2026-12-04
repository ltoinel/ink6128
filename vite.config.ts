import { defineConfig } from 'vite';
import { diskDirectory } from './scripts/disk-server';

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  plugins: [diskDirectory()],
});
