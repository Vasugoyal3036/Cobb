import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import electron from 'vite-plugin-electron'
import fs from 'node:fs'
import path from 'node:path'

const BUILD_ID = Date.now().toString(36);

function emitVersionJsonPlugin() {
  return {
    name: 'cobb-emit-version-json',
    writeBundle(options) {
      try {
        const outDir = options?.dir || path.resolve(process.cwd(), 'dist');
        if (outDir.endsWith('dist')) {
          fs.writeFileSync(
            path.join(outDir, 'version.json'),
            JSON.stringify({ buildId: BUILD_ID, builtAt: new Date().toISOString() }),
            'utf8'
          );
        }
      } catch {}
    }
  };
}

export default defineConfig({
  base: './',
  define: {
    __COBB_BUILD_ID__: JSON.stringify(BUILD_ID)
  },
  plugins: [
    react(),
    tailwindcss(),
    emitVersionJsonPlugin(),
    electron([
      {
        entry: 'electron/main.js',
      },
      {
        entry: 'electron/preload.mjs',
        onstart(options) {
          options.reload()
        },
      },
    ]),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-lucide';
            }
            if (id.includes('react') || id.includes('react-dom')) {
              return 'vendor-react';
            }
            if (id.includes('qrcode')) {
              return 'vendor-codes';
            }
            return 'vendor-misc';
          }
        }
      }
    },
    chunkSizeWarningLimit: 800
  },
  server: {
    proxy: {
      '/whatsapp': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/whatsapp/, '')
      }
    }
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setupTests.js']
  }
})