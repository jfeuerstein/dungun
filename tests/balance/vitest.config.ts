import { defineConfig } from 'vitest/config';

// `npm run balance`: the bot balance sweep (minutes, so not part of `npm test`).
export default defineConfig({
  test: { environment: 'node', include: ['tests/balance/**/*.test.ts'], testTimeout: 1_800_000, silent: false },
});
