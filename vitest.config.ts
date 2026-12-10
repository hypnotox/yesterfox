import { configDefaults, defineConfig } from "vitest/config";

// Git worktrees of efforts live under .awf/worktrees/ and hold their own copies
// of the tests, which must not run as part of this checkout's.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, ".awf/**"] },
});
