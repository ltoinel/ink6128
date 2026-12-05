import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Integration tests boot the real firmware, which is slow under coverage.
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'scripts/disk-server.ts'],
      // Browser-only glue (canvas, buttons, Web Audio): exercised in a real browser, not in Node.
      exclude: ['src/main.ts', 'src/audio.ts', 'src/ui/**'],
      reporter: ['text', 'html', 'lcov'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 85 },
    },
  },
});
