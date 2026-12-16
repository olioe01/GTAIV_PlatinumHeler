import { defineConfig } from 'vite'

// base './' so the production build also works from any folder (npm run build && npm run preview)
// GTAIV_NO_OPEN=1: the Windows desktop launcher opens the browser itself
export default defineConfig({
  base: './',
  server: { port: 5173, strictPort: true, open: !process.env.GTAIV_NO_OPEN },
})
