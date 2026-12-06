import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Listen on all interfaces so phones on the same Wi-Fi can open http://<your-LAN-IP>:5173
    host: true,
    port: 5173,
    // The browser only ever talks to Vite's origin; Vite forwards API + sockets to Nest.
    // Same origin => no CORS, and phones never need to know the server's port.
    proxy: {
      '/api': SERVER_URL,
      '/socket.io': { target: SERVER_URL, ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
