import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Share the repo's .env with the api and worker (real environment variables still win).
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// The port must equal the api's WEB_ORIGIN (CORS and Origin checks). Tests use another one so they never collide with a dev server.
const port = Number(process.env.WEB_PORT ?? 5173);
const target = process.env.API_PROXY_TARGET ?? 'http://localhost:4000';
const proxy = { '/api': { target }, '/admin': { target } };

// Only for running behind a tunnel (ngrok): WEB_ALLOWED_HOSTS=your-name.ngrok-free.dev (comma separated).
// Unset by default, so Vite keeps its own host check.
const allowedHosts = process.env.WEB_ALLOWED_HOSTS?.split(',').map((h) => h.trim());

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port, strictPort: true, proxy, allowedHosts },
  preview: { port, strictPort: true, proxy, allowedHosts },
});
