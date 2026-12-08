# patterns: the app's pattern-stage findings

What Auto mode (the regex-and-validator packs) finds on each document of the
synthetic set, so the spike can say what a model adds beyond the packs.

## Commands

From the worktree root:

```
node tools/ner-spike/patterns/run.mjs                       # every text/*.text.json in the data folder
node tools/ner-spike/patterns/run.mjs in-kyc-sheet-01 ...   # only these documents
```

Options: `--data <folder>` (default `~/redactorator-data/phase-6`), `--packs
<ids>` (default `universal,us,in,finance`). It writes
`patterns/<doc_id>.patterns.json` in the data folder:
`{ doc_id, sha256, packs, pack_versions, findings: [{ page, start, end, type, rule }] }`,
offsets in the text file's characters (`chars` when present, else `text`). It
prints the number of documents and findings, and of values that met an error
in a check.

Checked against the plants, from `tools/ner-spike`:

```
uv run python patterns/score.py [--misses <type>] [doc_id...]
```

It prints, per type, the located plants, those a finding of the same type
overlaps and those it covers exactly, and the findings of that type on no
plant of that type, by what they fall on. `--misses` lists the missed plants
of one type by document and offsets, without text.

## How it runs the app's code

It imports the engine's own source in Node 24 (type stripping): the pattern
recognizer (`engine/detect/patternRecognizer.ts`) with `jsRegexEngine` and the
registry of validators, the pack parsers of `engine/detect/recognizer.ts`, and
the resolver (`engine/model/resolver.ts`). No regex or check is written here.
Two things differ from the worker, neither inside the engine:

- The engine's imports name no extension; a resolve hook in `run.mjs` tries
  `.ts` when Node cannot find the bare path.
- `loadPacks.ts` reads the packs through `generated/index.ts`, whose JSON
  imports Node refuses without import attributes; `run.mjs` reads the same
  compiled files from `engine/detect/packs/generated/` and parses them with
  `parsePack` and `parseCompiledList`, as `loadPacks` does. `pnpm packs` (run
  by `pnpm build`) writes them.

Each page goes to the recognizer as the app sends it (`workerChars`): a
character with no box is `"\n"`. The document's hits then go through the
resolver with no marks, no rejected values and no user changes: the findings
review a fresh run opens. One finding is written per place, typed as the
resolver's default candidate; `rule` is the first rule that found that type on
that span.

## Packs

The app has no default: a project's profile is the countries and industries
the user ticks, and the first run asks for it. A run loads `universal` and one
pack per choice. A US accountant who picks United States and Finance gets
`universal`, `us`, `finance`; an Indian one `universal`, `in`, `finance`.

Loaded by default here: `universal`, `us`, `in`, `finance`, on every
document. `finance` (BIC, LEI, ISIN, CUSIP, crypto wallets) fits brokerage and
bank papers. Left out: `legal` (court case numbers, IP and MAC addresses,
URLs, IMEI), `medical` (provider tax id, member id, claim and prescription
numbers) and the `uk`, `ca`, `au` country packs: none fits a US or Indian
accountant's files. Loading `us` and `in` together, as no single accountant
would, changes the type the resolver picks on a few spans (an Indian bank
account rule's "Account number" label claims US statement account numbers);
`--packs` reproduces either profile.

## Caveats

- It reads the page text of the PDF file (`pagetext/extract.mjs`); the app
  reads the text of a prepared working copy. The two were found identical,
  character for character, for all 106 documents of the first set.
- Findings are the default candidate of each span; a span the user could
  retype to another candidate counts only under its default.
- On the two Form 15G documents the form's print is stored as glyph codes and
  reads as U+FFFD, so no label on them can count; only the filled values read.
