// Builds the spike's scripts into one file each for Node, as tools/vite.config.ts does: they
// import engine sources, whose imports carry no file extensions. MUPDF=trial (the default) binds
// "mupdf" to this spike's trial build in ./mupdf/dist; MUPDF=stock binds it to the repo's build in
// vendor/mupdf/package/dist. Either way MuPDF is loaded from its own folder, not bundled.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const stock = process.env.MUPDF === "stock";
const here = fileURLToPath(new URL(".", import.meta.url));
const mupdf = stock ? `${here}../../vendor/mupdf/package/dist/mupdf.js` : `${here}mupdf/dist/mupdf.js`;

export default defineConfig({
  root: here,
  build: {
    ssr: true,
    outDir: stock ? ".build/stock" : ".build/trial",
    emptyOutDir: true,
    target: "node24",
    rolldownOptions: {
      input: { run: `${here}src/run.ts`, redact: `${here}src/redact.ts` },
      output: { entryFileNames: "[name].mjs", paths: { mupdf } },
      external: ["mupdf"],
    },
  },
});
