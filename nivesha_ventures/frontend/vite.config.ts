import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __NV_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
})
