import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/support/setup.js'],
    coverage: {
      reporter: ['text', 'lcov'],
      include: ['background.js', 'options/**/*.js', 'popup/**/*.js', 'shared/**/*.js'],
      thresholds: { branches: 78, functions: 88, lines: 88, statements: 88 },
    },
  },
});
