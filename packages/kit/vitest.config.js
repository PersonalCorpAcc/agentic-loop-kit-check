import { defineConfig } from "vitest/config";

// The kit's tests run real git and shell; under a full verify beside other suites the 5 s default
// timed out a different handful each run (docs audit, 02/12/2026). A real hang still fails.
export default defineConfig({
  test: {
    testTimeout: 30_000,
  },
});
