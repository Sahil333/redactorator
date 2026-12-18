// Builds the server and the `account` command into one file each for Node, the way
// tools/vite.config.ts builds the tools. Every library is built into those files except
// better-sqlite3, whose native module is compiled for the machine it runs on and loads from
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
