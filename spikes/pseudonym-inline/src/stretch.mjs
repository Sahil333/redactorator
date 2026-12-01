// Side test, not a proposal: is pdfminer's "moved" caused by the gap a narrower stand-in leaves?
// Takes out/reading-inline.pdf and stretches each stand-in (Tz over 100) to fill the room the
// writer gave it, then sets Tz back. Writes out/reading-inline-stretched.pdf and adds it to the
// manifest. Uses the repo's own MuPDF build. Run after run.mjs, before judge.py.
import * as mupdf from "../../../vendor/mupdf/package/dist/mupdf.js";
import { readFileSync, writeFileSync } from "node:fs";

const out = new URL("../out/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", out), "utf8"));
const entry = manifest.find(({ name }) => name === "reading-inline");
const factors = entry.verdict.standIns.map(({ note }) => {
  const [, ends, room] = note.match(/ends ([\d.]+) of room ([\d.]+)/);
  return (Number(room) / Number(ends)) * 100;
});
const document = new mupdf.PDFDocument(readFileSync(new URL("reading-inline.pdf", out)));
const contents = document.findPage(0).get("Contents");
let at = 0;
const stream = contents.readStream().asString().replace(/(\/Rpl1 [\d.]+ Tf) (\([A-Z_0-9]+\)Tj)/g, (_, tf, show) => `${tf} ${factors[at++].toFixed(2)} Tz ${show} 100 Tz`);
if (at !== factors.length) throw new Error(`found ${at} stand-ins, expected ${factors.length}`);
contents.writeStream(stream);
writeFileSync(new URL("reading-inline-stretched.pdf", out), document.saveToBuffer("garbage=4,compress").asUint8Array());
manifest.push({ ...entry, name: "reading-inline-stretched", how: "Side test: the reading page's stand-ins stretched to fill their room", output: "spikes/pseudonym-inline/out/reading-inline-stretched.pdf", verdict: undefined });
writeFileSync(new URL("manifest.json", out), JSON.stringify(manifest, null, 1));
console.log(`stretched ${at} stand-ins by ${factors.map((f) => f.toFixed(0)).join(", ")} %`);
