import { defineConfig } from 'vite'

// base './' so the production build also works from any folder (npm run build && npm run preview)
export default defineConfig({
  base: './',
  server: { port: 5173, open: true },
})
