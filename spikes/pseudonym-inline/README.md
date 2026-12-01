# Spike: stand-ins inside the content stream

The report is `docs/designs/pseudonym-inline-spike.md`. This folder holds its code, its trial
MuPDF patch, the fixtures it built and its outputs. None of it is merged.

| Path | What it is |
| --- | --- |
| `patch/0006-…patch` | The trial patch, on top of `vendor/mupdf/patches/0001`–`0005` |
| `build-mupdf.sh` | Builds MuPDF.js with the six patches into `mupdf/dist/` (not committed: 10 MB) |
| `src/inline.ts` | The writer's side of approach B: Redact annotations with the four `Replace…` keys |
| `src/fixtures.ts` | The spike's own synthetic fixtures, written to `fixtures/` |
| `src/leaks.ts` | The leak entries it runs, prepared with the engine's `prepareDocument` |
| `src/check.ts` | The Node checks: `missingGlyphs`, `movedGlyphs`, pixels, the stand-in read back |
| `src/run.ts` | Runs every input; writes `out/*.pdf`, `out/streams/`, `out/manifest.json` |
| `src/redact.ts` | Today's Redact writer, unchanged, on the leak entries, for "Redact is untouched" |
| `src/stretch.mjs` | Side test: the reading page's stand-ins stretched to fill their room, for pdfminer |
| `src/once.mjs` | Counts each stand-in in MuPDF's text of every output |
| `judge.py` | pdfminer, PDFium and pypdf on every output, and the outside checker's `absent` |

## Running it

From the repo root. The build needs Docker and takes about half an hour.

```
spikes/pseudonym-inline/build-mupdf.sh
node_modules/.bin/vite build -c spikes/pseudonym-inline/vite.config.ts
MUPDF=stock node_modules/.bin/vite build -c spikes/pseudonym-inline/vite.config.ts
node spikes/pseudonym-inline/.build/trial/run.mjs
node spikes/pseudonym-inline/src/stretch.mjs
uv run --project tests/oracle python spikes/pseudonym-inline/judge.py
node spikes/pseudonym-inline/src/once.mjs
node spikes/pseudonym-inline/.build/trial/redact.mjs trial
node spikes/pseudonym-inline/.build/stock/redact.mjs stock
cmp spikes/pseudonym-inline/out/redact-trial.json spikes/pseudonym-inline/out/redact-stock.json
```

`vite.config.ts` binds `mupdf` to the trial build by default and to `vendor/mupdf/package/dist`
with `MUPDF=stock`. Neither build is copied into `node_modules`.
