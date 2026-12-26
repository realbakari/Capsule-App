import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts", "apps/desktop/**/*.test.ts", "scripts/**/*.test.mjs"],
    // Real Git and real programs run in many of these. On a busy machine the
    // default five seconds cut off tests that were still passing.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    environment: "node",
    globals: false,
    // The mock agent pauses between steps so a demo reads naturally. Nothing under test needs to watch it.
    env: { CAPSULE_MOCK_PACE: "0.05" },
  },
});
