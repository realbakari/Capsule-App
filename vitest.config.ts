import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts", "apps/desktop/**/*.test.ts", "scripts/**/*.test.mjs"],
    environment: "node",
    globals: false,
    // The mock agent pauses between steps so a demo reads naturally. Nothing under test needs to watch it.
    env: { CAPSULE_MOCK_PACE: "0.05" },
  },
});
