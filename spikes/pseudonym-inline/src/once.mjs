// Each stand-in is written once for each value: counts it in MuPDF's text of every output.
import * as mupdf from "../../../vendor/mupdf/package/dist/mupdf.js";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../out/manifest.json", import.meta.url), "utf8"));
for (const { name, output, page, tokens } of manifest) {
  if (!output) continue;
  const document = new mupdf.PDFDocument(readFileSync(new URL(`../../../${output}`, import.meta.url)));
  const text = document.loadPage(page).toStructuredText("preserve-whitespace").asText();
  const wrong = [...new Set(tokens.map(({ token }) => token))].flatMap((token) => {
    const expected = tokens.filter((t) => t.token === token).length;
    const found = text.split(token).length - 1;
    return found === expected ? [] : [`${token} ${found} times, ${expected} expected`];
  });
  console.log(`${name}: ${wrong.length === 0 ? "each once" : wrong.join("; ")}`);
}
