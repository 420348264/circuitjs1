import { defineConfig } from 'vite'

// Single-file build of mobile.html only: everything in one JS chunk so the
// result can be inlined into one HTML file for offline preview.
export default defineConfig({
  base: './',
  build: {
    assetsDir: 'circuitjs',
    copyPublicDir: false,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    rolldownOptions: {
      input: {
        mobile: 'mobile.html',
      },
      output: {
        codeSplitting: false,
        minify: {
          mangle: {
            keepNames: { class: true, function: true }
          }
        }
      }
    }
  }
})
