import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Config de testes unitários/componente (Vitest + Testing Library).
// Separada do vite.config para não interferir no build de produção.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    css: false,
  },
});
