import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` makes a normal static site in dist/.
// `npm run build:single` makes one self-contained HTML file (fonts and code inlined), handy for sharing a test build.
export default defineConfig(({ mode }) => ({
  // Relative asset paths for the single-file build; absolute for the site, where invite links are /ABCD.
  base: mode === 'single' || mode === 'demo' ? './' : '/',
  plugins: [react(), ...(mode === 'single' || mode === 'demo' ? [viteSingleFile()] : [])],
  build: { outDir: mode === 'single' ? 'dist-single' : mode === 'demo' ? 'dist-demo' : 'dist' },
  // Online games talk to the room server; locally that's `npm run dev -w @landgrab/server` on port 8787.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
}));
