import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/codex-dm/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@/components': path.resolve(__dirname, './src/components'),
      '@/lib': path.resolve(__dirname, './src/lib'),
      '@/services': path.resolve(__dirname, './src/services')
    }
  },
  optimizeDeps: {
    esbuildOptions: {
      resolveExtensions: ['.js', '.ts', '.jsx', '.tsx', '.json']
    }
  },
  server: {
    host: '0.0.0.0',
    port: 3003,
    proxy: {
      '/api': {
        target: process.env.VITE_VTT_API_URL || 'http://localhost:5001',
        changeOrigin: true
      },
      // User-uploaded and generated assets are served by the VTT gateway.
      '/users': {
        target: process.env.VITE_VTT_API_URL || 'http://localhost:5001',
        changeOrigin: true
      },
      '/auth': {
        target: process.env.VITE_VTT_API_URL || 'http://localhost:5001',
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    commonjsOptions: {
      include: [/node_modules/],
      transformMixedEsModules: true
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            /\/node_modules\/(react|react-dom|react-router-dom)\//.test(
              normalized,
            )
          ) {
            return 'react-vendor';
          }
          if (normalized.includes('/node_modules/zod/')) {
            return 'zod-vendor';
          }
        }
      }
    }
  }
});
