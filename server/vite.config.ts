// Builds the server and the `account` command into one file each for Node, the way
// tools/vite.config.ts builds the tools. Their libraries, better-sqlite3's native module among
// them, stay outside the bundle and load from node_modules.
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: true,
    outDir: "server/.build",
    emptyOutDir: true,
    target: "node24",
    rolldownOptions: {
      input: { index: "server/index.ts", cli: "server/cli.ts" },
      output: { entryFileNames: "[name].mjs" },
    },
  },
});
