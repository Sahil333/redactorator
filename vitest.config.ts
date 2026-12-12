import { defineConfig } from "vitest/config";

// Unit tests sit next to the code they test, apart from the dev server's own test; browser tests
// in tests/e2e belong to Playwright. With `--coverage`, which `pnpm test` passes and `pnpm parity`
// does not, the server's counts go to coverage/server/; the browser tests' teardown merges them
// into the file fallow's audit reads, since no browser test runs server code in this process.
export default defineConfig({
  test: {
    include: ["{app,engine,server,tools}/**/*.test.{ts,tsx}", "tests/devServer.test.ts"],
    passWithNoTests: true,
    coverage: { provider: "istanbul", include: ["server/**/*.ts"], reporter: ["json"], reportsDirectory: "coverage/server" },
  },
});
