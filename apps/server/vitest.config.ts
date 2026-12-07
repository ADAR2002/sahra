import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite's built-in TS transform strips types but does NOT emit decorator metadata,
  // so Nest DI would receive `undefined` for constructor params. SWC emits it.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // Integration tests boot a real server + Redis; give them a bit more room.
    // Booting Nest in beforeAll can be slow on a cold machine (first run after a reboot).
    testTimeout: 10_000,
    hookTimeout: 30_000,
  },
});
