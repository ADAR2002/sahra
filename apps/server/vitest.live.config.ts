import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * `pnpm test:live`: tests that call the real Claude API. They cost money, so
 * they never run with `pnpm test` (their files end in .live.ts, not .test.ts).
 */
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    environment: 'node',
    include: ['test/live/**/*.live.ts'],
    testTimeout: 300_000,
  },
});
