import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Build-jelölő: minden deploy egyedi azonosítót kap, így az élő HTML
// <meta name="piac-build"> értékéből azonnal látszik, hogy a legújabb
// bundle fut-e, vagy egy régi deployment maradt kint (2026-12-18-i
// verzióeltérés diagnosztikája). Vercelen a commit SHA is belekerül.
const buildId = `${new Date().toISOString()}${process.env.VERCEL_GIT_COMMIT_SHA ? `@${process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 12)}` : ''}`;

function piacBuildMarker(): Plugin {
  return {
    name: 'piac-build-marker',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta name="piac-build" content="${buildId}" />`,
      );
    },
    // A CSS elejére build-jelölő kerül: boot.js a meta piac-build
    // értékével veti össze, így a régi/hiányzó CSS (nyers felület,
    // óriási logó) bizonyíthatóan felismerhető és cserélhető.
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'asset' && file.fileName.endsWith('.css')) {
          const css = typeof file.source === 'string'
            ? file.source
            : new TextDecoder().decode(file.source);
          file.source = `:root{--piac-build:"${buildId}"}` + css;
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), piacBuildMarker()],
  define: {
    __PIAC_BUILD_ID__: JSON.stringify(buildId),
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  esbuild: {
    // A console.error szándékosan marad (pl. hiányzó Supabase env jelzése).
    drop: ['debugger'],
  },
  build: {
    // Modern böngészőcél: kevesebb transzformált/polyfill-jellegű kód.
    target: 'es2020',
    sourcemap: false,
    // A modulepreload-polyfill modern böngészőkben felesleges súly.
    modulePreload: { polyfill: false },
    reportCompressedSize: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // Csak a nagy, ritkán változó függőségek kapnak saját chunkot
        // (hosszú cache). A lucide-react szándékosan nincs itt: egy közös
        // "icons" chunk minden oldallal betöltődne, így viszont az ikonok
        // az őket használó route-chunkokkal együtt, megosztva töltődnek.
        manualChunks: {
          // A scheduler a react-dom függősége: ugyanabba a hosszú
          // cache-elésű vendor chunkba kerül, nem külön kis fájlba.
          'react-vendor': ['react', 'react-dom', 'scheduler'],
          supabase: ['@supabase/supabase-js'],
          motion: ['framer-motion'],
        },
      },
    },
  },
});
