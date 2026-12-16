import { defineConfig } from "vitest/config";

// Unit tests sit next to the code they test, apart from the dev server's own test; browser tests
// in tests/e2e belong to Playwright. With `--coverage`, which `pnpm test` passes and `pnpm parity`
// does not, the counts of the server and of the OCR worker go to coverage/unit/; the browser
// tests' teardown merges them into the file fallow's audit reads. No browser test runs server
// code, and the OCR worker has ended by the time a browser test collects its counts
// (docs/designs/ocr-and-images.md, T46).
export default defineConfig({
  test: {
    include: ["{app,engine,server,tools}/**/*.test.{ts,tsx}", "tests/devServer.test.ts", "tests/parity/refusals.test.ts", "tests/parity/refusal-causes.test.ts"],
    passWithNoTests: true,
    coverage: { provider: "istanbul", include: ["server/**/*.ts", "engine/ocr/**/*.ts"], reporter: ["json"], reportsDirectory: "coverage/unit" },
  },
});
