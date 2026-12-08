// The app's own pattern-stage findings (Auto mode) for each document's stored page text.
//
//   node tools/ner-spike/patterns/run.mjs [--data <folder>] [--packs universal,us,in,finance] [doc_id...]
//
// With no doc_id it does every text/<doc_id>.text.json in the data folder (default
// ~/redactorator-data/phase-6). For each it writes patterns/<doc_id>.patterns.json:
//   { doc_id, sha256, packs, pack_versions, findings: [{ page, start, end, type, rule }] }
// It runs the engine's own code, imported from source: the compiled packs in
// engine/detect/packs/generated (parsed by `parsePack` and `parseCompiledList`), the pattern
// recognizer with the JavaScript regex engine and the registry of validators, page by page as
// the detection worker does, then the resolver (engine/model/resolver.ts) over the document's
// hits with no marks, no rejected values and no changes: the findings review the app opens.
// Each finding is written once per place, typed as the resolver's default candidate; `rule` is
// the first rule that found that identifier on that span. The page characters are those the
// app sends the worker: a character with no box (a line or block end) is "\n".
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The engine's imports name no extension ("./shared"), as Vite allows. Try ".ts" when Node
// cannot find the bare path. This changes nothing in the engine.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".") || /\.[cm]?[jt]sx?$|\.json$/.test(specifier)) throw error;
      return next(`${specifier}.ts`, context);
    }
  },
});

const root = fileURLToPath(new URL("../../../", import.meta.url));
const engine = (path) => import(join(root, "engine", path));
const { parsePack, parseCompiledList } = await engine("detect/recognizer.ts");
const { patternRecognizer } = await engine("detect/patternRecognizer.ts");
const { jsRegexEngine } = await engine("detect/regexEngine.ts");
const { validators } = await engine("detect/validators/index.ts");
const { resolve } = await engine("model/resolver.ts");

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  if (at === -1) return fallback;
  const [value] = args.splice(at, 2).slice(1);
  return value;
};
const data = option("--data", join(homedir(), "redactorator-data/phase-6"));
const packIds = option("--packs", "universal,us,in,finance").split(",");

// loadPacks.ts reads the same files through generated/index.ts, whose JSON imports Node will
// not take without import attributes; this reads them directly and parses them the same way.
const generated = join(root, "engine/detect/packs/generated");
const packs = packIds.map((id) => {
  const pack = parsePack(JSON.parse(readFileSync(join(generated, `${id}.json`), "utf8")));
  if (pack === undefined) throw new Error(`pack ${id} does not parse`);
  return pack;
});
const listNames = new Set(packs.flatMap(({ rules }) => rules.flatMap(({ list }) => (list ? [list.name] : []))));
const lists = [...listNames].map((name) => {
  const list = parseCompiledList(JSON.parse(readFileSync(join(generated, "lists", `${name}.json`), "utf8")));
  if (list === undefined) throw new Error(`list ${name} does not parse`);
  return list;
});
const recognizer = patternRecognizer(jsRegexEngine, validators);
recognizer.load(packs, lists);
const versions = Object.fromEntries(packs.map(({ id, version }) => [id, version]));

const textDir = join(data, "text");
const ids = args.length > 0 ? args : readdirSync(textDir).filter((f) => f.endsWith(".text.json")).map((f) => f.slice(0, -".text.json".length)).sort();
const outDir = join(data, "patterns");
mkdirSync(outDir, { recursive: true });

let total = 0;
let errors = 0;
for (const id of ids) {
  const path = join(textDir, `${id}.text.json`);
  if (!existsSync(path)) {
    console.error(`${id}: no text file`);
    process.exitCode = 1;
    continue;
  }
  const text = JSON.parse(readFileSync(path, "utf8"));
  const hits = [];
  const pages = new Map();
  text.pages.forEach((page, index) => {
    const raw = page.chars ?? [...page.text];
    if (raw.length !== page.boxes.length) throw new Error(`${id} page ${index}: characters and boxes differ in number`);
    const chars = raw.map((c, i) => (page.boxes[i] === null ? "\n" : c));
    const result = recognizer.detect(index, chars);
    errors += result.errors;
    hits.push(...result.hits);
    if (result.hits.length > 0) pages.set(index, chars);
  });
  const findings = resolve({ hits, marks: [], rejected: [], changes: new Map(), pages }).flatMap(({ places, type }) =>
    places.map(({ page, start, end }) => ({
      page,
      start,
      end,
      type,
      rule: hits.find((hit) => hit.page === page && hit.start === start && hit.end === end && hit.identifier === type)?.rule ?? null,
    })),
  );
  findings.sort((a, b) => a.page - b.page || a.start - b.start || a.end - b.end);
  writeFileSync(join(outDir, `${id}.patterns.json`), JSON.stringify({ doc_id: id, sha256: text.sha256, packs: packIds, pack_versions: versions, findings }));
  total += findings.length;
}
console.log(`${ids.length} documents, ${total} findings, ${errors} values met an error in a check; packs ${packIds.map((id) => `${id}@${versions[id]}`).join(" ")}`);
