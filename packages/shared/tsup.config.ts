import { defineConfig } from 'tsup';

export default defineConfig((options) => ({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  // In watch mode, don't wipe dist/ on start: the server's watcher would see
  // the files vanish for a moment and crash.
  clean: !options.watch,
}));
