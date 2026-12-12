import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Integration tests boot the real firmware, which is slow under coverage.
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Browser-only glue (canvas, buttons, Web Audio, IndexedDB): exercised in a real browser,
      // not in Node. The DOM-free modules of src/ui (file kinds, game list, saved discs,
      // shortcuts, debounce, the IndexedDB store) are counted; a new file of src/ui is counted unless listed here.
      exclude: [
        'src/main.ts',
        'src/audio.ts',
        'src/audio-worklet.ts',
        ...[
          'basic-editor',
          'debugger-panel',
          'dom',
          'drives',
          'games',
          'icons',
          'renderer',
          'snapshots',
          'status-bar',
          'storage',
          'tabs',
          'tape-panel',
          'toolbar',
          'translate-page',
        ].map((name) => `src/ui/${name}.ts`),
      ],
      reporter: ['text', 'html', 'lcov'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 85 },
    },
  },
});
