// M0, part 1: the PDFs the memory runs open in the OCR worker, made with the repository's MuPDF.
//
// Each picture is embedded as it is (its JPEG bytes, DCTDecode), filling a page at 300 dpi, as a
// scanner writes one. Writes, outside the repository:
//   <data>/m0/pdf-<set>/<stem>.pdf   one page, one picture, for every picture of the 40, for the sets
//                                    s1-t2 (the spike's own pictures), p2550 and sq3300
//   <data>/m0/sq3300-100.pdf         100 pages, one picture each, from <data>/m0/sq3300/
//
//   node phase-7-research/m0/memory/pdfs.mjs      (after pictures.py)

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as mupdf from "mupdf";

const DATA = process.env.REDACTORATOR_OCR_DATA ?? join(homedir(), "redactorator-data", "phase-7");
const OUT = join(DATA, "m0");
const stems = JSON.parse(readFileSync(join(OUT, "stems.json"), "utf8"));

function addPicturePage(doc, jpeg) {
  const image = new mupdf.Image(jpeg);
  const w = (image.getWidth() * 72) / 300, h = (image.getHeight() * 72) / 300;
  const resources = doc.addObject({ XObject: { Im0: doc.addImage(image) } });
  doc.insertPage(-1, doc.addPage([0, 0, w, h], 0, resources, `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`));
}

function write(path, jpegs) {
  const doc = new mupdf.PDFDocument();
  for (const jpeg of jpegs) addPicturePage(doc, jpeg);
  writeFileSync(path, doc.saveToBuffer("compress").asUint8Array());
  doc.destroy();
}

const folders = { "s1-t2": join(DATA, "sets", "s1-t2"), p2550: join(OUT, "p2550"), sq3300: join(OUT, "sq3300") };
for (const [set, folder] of Object.entries(folders)) {
  mkdirSync(join(OUT, `pdf-${set}`), { recursive: true });
  for (const stem of stems.slice(0, 40)) write(join(OUT, `pdf-${set}`, `${stem}.pdf`), [readFileSync(join(folder, `${stem}.jpg`))]);
}
write(join(OUT, "sq3300-100.pdf"), stems.map((stem) => readFileSync(join(folders.sq3300, `${stem}.jpg`))));
console.log("done");
