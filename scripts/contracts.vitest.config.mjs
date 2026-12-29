import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['scripts/check-contracts.spec.mjs'], environment: 'node' },
});
