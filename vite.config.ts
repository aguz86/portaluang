import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
      ],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        'lucide-react',
        'recharts',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      // hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 600,
      reportCompressedSize: false,
      rollupOptions: {
        output: {
          // Markdown sengaja tidak dipisah manual: chunk manualnya ikut
          // ter-preload di halaman awal. Ia mengikuti import dinamis
          // SafeMarkdown. Paket motion tidak dipakai kode mana pun, jadi
          // tidak ada chunk motion manual (dulu menghasilkan chunk kosong).
          // Vendor lain dikonsolidasikan agar tidak pecah
          // menjadi puluhan chunk ikon kecil.
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'charts-vendor': ['recharts'],
            'icons-vendor': ['lucide-react', 'react-icons'],
            'pdf-vendor': ['html2pdf.js'],
          },
        },
      },
    },
  };
});
