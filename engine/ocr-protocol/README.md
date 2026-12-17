# engine/ocr-protocol

## Overview

The message contract between the engine core and the OCR worker
(`engine/ocr`), and the parsers that turn an untrusted `postMessage` payload
into a typed message or `undefined` (docs/designs/ocr-and-images.md, "Shapes
decided here"). Pure types and parsers, with no state.

Importers: `engine/ocr` (the worker), `engine/core/ocr-client` and
`engine/core/formats/ocr.ts`, which stores a page's words in the shape the
worker answers them.

## Interface

`messages.ts`:

- `OcrRequestNumber` and `isOcrRequestNumber`: a positive integer the core
  gives each request; the answer carries it back.
- `OcrStamp`: `engine`, `detector`, `recognizer` (the SHA-256 of each model)
  and `maxSide`.
- `PageWord`: a word in page points: `text`, `quad`, `line`, `score`, and
  `edges` (T47) when it has two letters or more and the engine gave them: one
  fewer than its letters, increasing, each between 0 and 1, or the word is
  invalid.
- `ReadOutcome`: `"read"` or `{ failed: code }`; `Unplaced`: `{ page, word }`.
- `OcrRequest`: `open` (`request`, `document`, `bytes`, `pictures`), `engine`
  (`request`), `page` (`request`, `document`, `page`), `layer` (`request`,
  `document`, `pages`, each page's words) and `close` (`document`).
- `OcrReply`: `ready`, `opened`, `engineReady` (`stamp`), `engineFailed`
  (`code`), `words` (`words`, `outcome`), `layered` (`bytes`, `texts`,
  `unplaced`) and `layerFailed`, each but `ready` with its `request`.

`parse.ts`:

- `parseOcrRequest(data)`, `parseOcrReply(data)`, `parsePageWord(value)`,
  `parsePageWords(value)` and `parseStamp(value)`.

## Invariants

- **Parsers fail closed.** An unknown `type`, a request number that is not a
  positive integer, or any field that fails its guard parses to `undefined`;
  a list fails whole when one element fails.
- A word's text is not empty; its line is a whole number from 0; its score is
  from 0 to 1; its quad is four finite points.
- `engineFailed` carries one of `ocrEngineErrorCodes`, and a failed outcome
  one of `ocrPageErrorCodes` (`engine/model/errors.ts`).
- **Boundary.** `.fallowrc.json` zone `ocr-protocol` may import only `model`.

## Side Effects

- None. These are types and pure parsers.

## Verification

- Run: `pnpm test` (this includes `tsc -p engine/ocr-protocol` and the
  `fallow architecture --boundaries` check).
