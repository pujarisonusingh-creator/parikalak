import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Writes the Chrome extension manifest (version taken from package.json) and drops web-hosting-only files (offline worker, host cache rules).
function chromeExtension() {
  return {
    name: 'parikalak-chrome-extension',
    apply: 'build',
    closeBundle() {
      const out = resolve('dist-extension');
      const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
      manifest.version = pkg.version;
      writeFileSync(resolve(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      for (const f of ['sw.js', '_headers']) {
        rmSync(resolve(out, f), { force: true });
      }
    },
  };
}

export default defineConfig(({ mode }) =>
  mode === 'extension'
    ? {
        // Chrome extension: separate script files, because extension pages forbid inline scripts.
        base: './',
        plugins: [react(), tailwindcss(), chromeExtension()],
        build: {
          outDir: 'dist-extension',
          emptyOutDir: true,
          // One bundle is right for an extension (it loads from disk); the recorded key sounds make it large.
          chunkSizeWarningLimit: 1200,
          rollupOptions: { input: { index: resolve('index.html'), popup: resolve('popup.html') } },
        },
      }
    : {
        // Web app: one self-contained index.html plus the PWA files from public/. Relative paths work under any sub-path.
        base: './',
        plugins: [react(), tailwindcss(), viteSingleFile()],
      },
);
