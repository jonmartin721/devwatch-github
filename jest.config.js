export default {
  testEnvironment: 'jsdom',
  testMatch: ['**/tests/**/*.test.js'],
  // Worktrees under .claude have their own copy of the tests
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/.claude/'],
  collectCoverageFrom: [
    'background.js',
    'popup/*.js',
    'popup/controllers/*.js',
    'popup/views/*.js',
    'options/*.js',
    'options/controllers/*.js',
    'options/views/*.js',
    'shared/*.js',
    'shared/api/*.js',
    'shared/ui/*.js',
    '!**/*.test.js',
  ],
  coverageThreshold: {
    global: {
      branches: 78,
      functions: 88,
      lines: 88,
      statements: 88,
    },
  },
  transform: {},
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
};
