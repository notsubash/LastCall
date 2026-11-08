// `npm run build:demo`: the client bundle (demo.js, demo.css), then the poster both designs show without script
// (demo-poster.html), rendered from the same component. All three land in src/web/static and are committed.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, createServer } from 'vite';

const configFile = fileURLToPath(new URL('./vite.config.ts', import.meta.url));
const mode = process.argv.includes('--dev') ? 'development' : 'production';
await build({ configFile, mode });
const server = await createServer({ configFile, mode, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
try {
  const { posterHtml } = await server.ssrLoadModule('/poster.tsx');
  writeFileSync(new URL('../web/static/demo-poster.html', import.meta.url), posterHtml());
} finally {
  await server.close();
}
