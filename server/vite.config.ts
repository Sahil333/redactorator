// Builds the server and the `account` command for Node, the way tools/vite.config.ts builds
// the tools: index.mjs, cli.mjs and a part they share. Every library is built into them except
// better-sqlite3, whose native module (prebuilt for each system inside its package) loads from
// node_modules; the host installs it alone (deploy/README.md, "The pack").
import { defineConfig } from "vite";

export default defineConfig({
  ssr: {
    noExternal: true,
    external: ["better-sqlite3"],
  },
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
