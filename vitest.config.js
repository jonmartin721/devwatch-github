import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/support/setup.js'],
    coverage: {
      reporter: ['text', 'lcov'],
      include: ['background.js', 'options/**/*.js', 'popup/**/*.js', 'shared/**/*.js'],
      thresholds: { branches: 90, functions: 95, lines: 95, statements: 95 },
    },
  },
});
