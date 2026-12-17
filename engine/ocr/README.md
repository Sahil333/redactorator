# engine/ocr

## Overview

The OCR worker (docs/designs/ocr-and-images.md, T37): a Web Worker that runs
MuPDF itself, decodes the pictures a document's pages draw, has the OCR engine
read them, and writes our layer, the invisible text of what was read, into the
working copy. Nothing imports this folder but the tests; the host starts the
worker from `ocrWorker.ts` by URL. It reads no storage: the core sends it a
working copy and gets words and a new working copy back.

```text
open:   working copy, pictures ─▶ MuPDF document held open
engine: import ./ocrEngine ─▶ load (and its self-test) ─▶ stamp
page:   pictures listed for the page ─▶ decoded, turned, scaled ─▶ engine ─▶ words in page points
layer:  stored words ─▶ one text object per word ─▶ read back ─▶ saved working copy, page texts
```

The engine is PaddleOCR PP-OCRv5's mobile detector and Latin recognizer on ONNX
Runtime Web, on WebAssembly (G3, section 13), with the steps around the two
models ported to TypeScript in `paddle/`. It is the one seam browser tests
replace (T45). `ocrEngine.ts` is built as a file of its own,
`assets/ocrEngine-<hash>.js`, because the worker imports it only with a dynamic
`import()` when the engine is first asked for; a test serves a fake in its place
as the worker asks for it (`tests/e2e/fakes.ts:fakeOcrEngine`).
`tests/e2e/ocr-engine.spec.ts` is the one browser test in which it reads; `reading.spec.ts`'s CUJ 18 serves its models as missing.

```text
load: models fetched from the build ─▶ SHA-256 checked ─▶ sessions ─▶ self-test ─▶ stamp
read: picture ─▶ detector ─▶ boxes ─▶ crops ─▶ recognizer ─▶ words in the picture's pixels
```

## Interface

- `ocrWorker.ts`: the entry. It passes each message to the handler, posts the
  answer with the buffers it hands over, and says `ready` once it listens.
- `handler.ts`: `ocrHandler(loadEngine)`, the worker's answers, taken one at a
  time in the order they came: `open` holds one document; `engine` loads the
  engine once (an engine whose stamp does not parse, or any failure that is not
  an engine code, is `engine-load`); `page` reads each listed picture of the
  page, each picture once for the document by its key (T11), and answers its
  words in page points with the outcome `read`, or no words with
  `picture-unreadable`, `picture-too-large` or `engine-error`; `layer` runs the
  layer step; `close` drops the document. A message it cannot read, or one
  about a document it does not hold, rejects.
- `ocrEngine.ts`: P3's `EnginePixels`, `EngineWord`, `OcrEngine` and `load()`.
  No file imports it but by type, which the build erases. `load` sets the
  runtime's threads to T42's (the machine's cores less two, at least one and at
  most four), fetches the two models, which the build emits as its own files,
  checks each against `assets/manifest.json`, makes their sessions and runs the
  self-test. It rejects with `engine-missing` when a model cannot be fetched,
  `engine-load` when one is not the manifest's file or the runtime cannot make
  its session, and `self-test` when the self-test fails. Its stamp names the
  engine, both models' SHA-256 and `MAX_SIDE`.
- `selfTest.ts`: `passesSelfTest(read)`, whether the engine reads the made-up
  picture of `assets/self-test.json` as `tools/ocr/reference.py` read it: the
  same words, in order, on the same lines, each corner within 2 pixels.
- `limits.ts`: T42's `MAX_SIDE`, in a module of its own because the worker and
  the engine's own file both import it.
- `paddle/`: [the port](./paddle/README.md) of PaddleOCR's steps around the two
  models.
- `assets/`: the two models (`PP-OCRv5_mobile_det.onnx`,
  `latin_PP-OCRv5_mobile_rec.onnx`), the recognizer's characters
  (`latin_dict.txt`), `manifest.json` (each file's size and SHA-256, the licence,
  Apache-2.0, and the archives they came from), `LICENSE` and `NOTICE`, and
  `self-test.json`, written by `tools/ocr/reference.py`.
- `pictures.ts` (T9, T10, T11, T42): `turnOf(place)`, the quarter turn and
  mirror at which a page draws a picture; `decodePictures(page, listed,
  wanted)`, the listed pictures' pixels, turned upright, scaled so no side is
  over `MAX_SIDE` (3,300), and not decoded over `MAX_PIXELS` (40 million);
  `readToPage(picture, turn)`, the matrix from the pixels read back to page
  space; `wordsOnPage(words, toPage, lines)`; `pictureCache()`, the words read
  of each picture, by its key and turn.
- `font.ts` (T22): `layerCodes()`, `addLayerFont(document, codes)`,
  `hexCodes`, `ADVANCE`, `SPACE_CODE`: M0's font, a Type 0 font with the
  Identity-H encoding, an embedded empty TrueType, the width 500 for every
  code, a `CIDToGIDMap` stream sending every code to glyph 0, and a ToUnicode
  map. A character beyond the Basic Multilingual Plane gets a code in the
  surrogate block, in order of first use.
- `layer.ts` (T21, T23, T24): `layerStep(bytes, pages)`, the working copy with
  our layer, every page's text with each placed word's range and quad, and the
  words left out; or undefined when the step fails.

## Invariants

- **The layer (T21).** One text object per word, in render mode 3, at the
  word's own box, leaning with it, its length fitted with `Tz`, in reading
  order by line; a word with letter `edges` (T47) sets `Tz` before each letter,
  so each letter's advance runs from its edge to the next, and one without them
  is written exactly as before; each word but the last on its line ends with a space code of
  no width in its own text object. A page's layer is a content stream of its
  own after the page's others, which are kept whole between `q` and `Q`.
- **Read back (T24).** Each word must read back at one offset, letter after
  letter, each with its character and within half a point of its share of the
  word's quad: between its edges, or its equal part when the word has none. The
  word's range in the page's text carries its edges. A word that does not is left out and written again without it,
  until every word written reads back; the words left out are answered as
  `unplaced`. MuPDF.js's `StructuredText.walk` cuts characters beyond the
  Basic Multilingual Plane, so a word that holds one is always left out (M0,
  section 3.2; the owner left the bug alone).
- **The step fails** when a letter the working copy had is gone, a picture is
  drawn elsewhere, or any stream the working copy held, a picture's or a
  page's content, is stored otherwise after the layer is written.
- **Memory.** The working copy is open once at a time in the layer step: once
  to write and read back, once, saved, to check. Pictures are told from their
  objects by their dictionaries, never by MuPDF.js's `loadImage`, which keeps
  every image it loads until the worker ends.
- **Boundary.** `.fallowrc.json` zone `ocr` may import `model`, `ocr-protocol`
  and `pdf`.

## Side Effects

- Runs MuPDF and ONNX Runtime in the worker; posts messages to the core. Its
  requests are the dynamic import of `ocrEngine.ts` and, when the engine loads,
  its two models and the runtime's loader and WebAssembly: all files of the
  app's own origin, which the service worker keeps. No request carries a
  document.

## Verification

- Run: `pnpm test`. The unit tests `pictures.test.ts`, `layer.test.ts`,
  `handler.test.ts` and `paddle/parity.test.ts` cover this folder, and the
  audit counts their coverage (docs/designs/ocr-and-images.md, T46): no browser
  test sees a worker that has ended. `tests/e2e/reading.spec.ts` runs the worker
  in the browser with a fake engine; `tests/e2e/ocr-engine.spec.ts` with the
  real one. `pnpm parity` runs the models under Node (`paddle/parity.test.ts`'s
  second tier) and in the built app (`tests/parity/ocr.spec.ts`).
