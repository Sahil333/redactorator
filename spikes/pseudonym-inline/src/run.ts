// Runs approach B on every input with the trial build: the reading page, the spike's own fixtures
// and the leak entries. Writes each output PDF to out/, the content stream before and after to
// out/streams/, the Node checks to out/checks.json, and out/manifest.json, which judge.py reads
// to run pdfminer, PDFium and pypdf and the outside checker's "absent" check.
import * as mupdf from "mupdf";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { judgePage, contentOf, type PageVerdict } from "./check";
import { fixtures } from "./fixtures";
import { blankImagesUnder, findValues, flatText, patchAtEnd, save, valueIn, writeStandIns, type Placed, type Value } from "./inline";
import { leakInputs } from "./leaks";

const here = fileURLToPath(new URL("../..", import.meta.url));
const repo = `${here}../..`;
const CONTEXT = 12;
const compact = (text: string) => text.replace(/\s/g, "");

interface Token {
  token: string;
  before: string;
  after: string;
}

interface Output {
  name: string;
  how: string;
  input: string;
  output: string;
  page: number;
  tokens: Token[];
  values: string[];
  verdict?: PageVerdict;
  error?: string;
}

/** Each stand-in with the text the page draws around its value on its line, up to the next value. */
function tokensOf(flat: string, values: readonly Value[]): Token[] {
  const sorted = values.toSorted((a, b) => a.start - b.start);
  return values.map((value) => {
    const at = sorted.indexOf(value);
    const lineStart = flat.lastIndexOf("\n", value.start - 1) + 1;
    const previousEnd = Math.max(lineStart, ...sorted.slice(0, at).map(({ end }) => end));
    const lineEnd = flat.indexOf("\n", value.end);
    const nextStart = Math.min(lineEnd < 0 ? flat.length : lineEnd, ...sorted.slice(at + 1).map(({ start }) => start));
    return { token: value.standIn, before: compact(flat.slice(previousEnd, value.start)).slice(-CONTEXT), after: compact(flat.slice(value.end, Math.max(value.end, nextStart))).slice(0, CONTEXT) };
  });
}

function run(name: string, how: string, input: string, bytes: Uint8Array, page: number, choose: (page: mupdf.Page) => Value[], image = false): Output[] {
  const original = new mupdf.PDFDocument(bytes);
  let values: Value[];
  try {
    values = choose(original.loadPage(page));
  } catch (error) {
    return [{ name, how, input, output: "", page, tokens: [], values: [], error: String(error) }];
  }
  const tokens = tokensOf(flatText(original.loadPage(page)), values);
  const document = new mupdf.PDFDocument(bytes);
  const outputs: Output[] = [];
  const write = (suffix: string, placed: Placed[], document: mupdf.PDFDocument, note = how): void => {
    const file = `out/${name}${suffix}.pdf`;
    const saved = save(document);
    writeFileSync(`${here}${file}`, saved);
    const output = new mupdf.PDFDocument(saved);
    writeFileSync(`${here}out/streams/${name}${suffix}.after.txt`, contentOf(output, page));
    outputs.push({ name: `${name}${suffix}`, how: note, input, output: `spikes/pseudonym-inline/${file}`, page, tokens, values: values.map(({ text }) => text), verdict: judgePage(original, output, page, placed) });
  };
  try {
    writeFileSync(`${here}out/streams/${name}.before.txt`, contentOf(original, page));
    const placed = writeStandIns(document, page, values);
    if (image) {
      blankImagesUnder(document, page, placed.flatMap(({ lineBoxes }) => lineBoxes));
      write("", placed, document, `${how}; image pixels under each line box blanked, no patch`);
      const patched = new mupdf.PDFDocument(save(document));
      patchAtEnd(patched, page, placed.flatMap(({ lineBoxes }) => lineBoxes));
      write("-end-patch", placed, patched, `${how}; then the design's white patch at the end of the content`);
    } else {
      write("", placed, document);
    }
  } catch (error) {
    outputs.push({ name, how, input, output: "", page, tokens, values: values.map(({ text }) => text), error: String(error) });
  }
  return outputs;
}

mkdirSync(`${here}out/streams`, { recursive: true });
mkdirSync(`${here}fixtures`, { recursive: true });
const outputs: Output[] = [];

// 1. The reading page.
const reading = JSON.parse(readFileSync(`${repo}/fixtures/reading-page.json`, "utf8")) as { lines: { text: string }[] };
const readingValues = reading.lines.flatMap(({ text }) => [...text.matchAll(/\[([^|\]]+)\|([^\]]+)\]/g)].map(([, value = "", standIn = ""]) => ({ value, standIn })));
outputs.push(...run("reading-inline", "The reading page: 11 pt Helvetica, one text object per line", "fixtures/reading-plain.pdf", readFileSync(`${repo}/fixtures/reading-plain.pdf`), 0, (page) => findValues(page, readingValues)));

// 2. The spike's own fixtures.
for (const fixture of fixtures()) {
  writeFileSync(`${here}fixtures/${fixture.name}.pdf`, fixture.bytes);
  outputs.push(...run(fixture.name, fixture.how, `spikes/pseudonym-inline/fixtures/${fixture.name}.pdf`, fixture.bytes, 0, (page) => findValues(page, fixture.values), fixture.image));
}

// 3. The leak entries, prepared as the app prepares them.
for (const leak of leakInputs(repo)) {
  writeFileSync(`${here}fixtures/leak-${leak.id}.prepared.pdf`, leak.prepared);
  outputs.push(...run(`leak-${leak.id}`, `Leak entry ${leak.id} (${leak.fixture}), prepared`, leak.fixture, leak.prepared, leak.page, (page) => [valueIn(page, leak.select, leak.standIn)]));
}

writeFileSync(`${here}out/manifest.json`, JSON.stringify(outputs, null, 1));
for (const { name, verdict, error } of outputs) {
  if (error) {
    console.log(`${name}: FAILED ${error}`);
    continue;
  }
  const v = verdict!;
  const standIns = v.standIns.map((s) => `${s.standIn}${s.found && s.atStart && s.sameSize && s.inRoom && s.visible ? "" : `(${[!s.found && "not found", s.found && !s.atStart && "not at start", s.found && !s.sameSize && "size", s.found && !s.inRoom && "past room", s.found && !s.visible && "invisible"].filter(Boolean).join(",")})`}`);
  console.log(`${name}: missing ${v.missing}, moved ${v.moved}, value left ${v.valueLeft.join(",") || "none"}, pixels changed ${v.pixelsChanged}; ${standIns.join(" ")}`);
}
