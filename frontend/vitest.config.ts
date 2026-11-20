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
    // Telas grandes com muitos eventos de teclado podem passar de 5 s com a CPU ocupada.
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
