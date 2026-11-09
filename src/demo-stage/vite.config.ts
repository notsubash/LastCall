import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Builds the demo into src/web/static, committed so the server ships no build step and no runtime dependency:
// demo.js (React and the scene), demo.css (the scene's own styles) and kit/stageshow.css (the Stageshow kit's styles,
// kept apart so the kit's rules and the scene's stay distinguishable). `npm run build:demo`.

/** The kit's stylesheets, in import order, written as one file beside the bundle instead of inside it. */
function kitCssApart(): Plugin {
  const files: string[] = [];
  return {
    name: 'kit-css-apart',
    enforce: 'pre',
    load(id) {
      if (!/[\/]kit[\/].*\.css$/.test(id)) return null;
      if (!files.includes(id)) files.push(id);
      return '';
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'kit/stageshow.css', source: files.map((f) => readFileSync(f, 'utf8')).join('\n') });
    },
  };
}

export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [kitCssApart(), react()],
  define: { 'process.env.NODE_ENV': JSON.stringify(mode === 'development' ? 'development' : 'production') },
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../web/static', import.meta.url)),
    // static/ also holds files the build doesn't make (brand/): never empty it. The build overwrites its own outputs.
    emptyOutDir: false,
    cssCodeSplit: false,
    minify: mode !== 'development',
    rollupOptions: {
      input: fileURLToPath(new URL('./main.tsx', import.meta.url)),
      output: { format: 'iife', entryFileNames: 'demo.js', assetFileNames: 'demo[extname]' },
    },
  },
}));
