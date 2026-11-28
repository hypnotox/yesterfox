import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // No tests exist yet. Remove this line with the first test so an empty run fails.
    passWithNoTests: true,
  },
});
