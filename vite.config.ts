import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
