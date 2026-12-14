import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// Unit tests only: no network, no real database. Supabase and outbound calls are mocked.
export default defineConfig({
  resolve: {
    alias: { '@': resolve(__dirname) }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true
  }
});
