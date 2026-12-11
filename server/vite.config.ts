// Builds the server into one file for Node, the way tools/vite.config.ts builds the tools. Its
// libraries stay outside the bundle and load from node_modules.
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: true,
    outDir: "server/.build",
    emptyOutDir: true,
    target: "node24",
    rolldownOptions: {
      input: { index: "server/index.ts" },
      output: { entryFileNames: "[name].mjs" },
    },
  },
});
