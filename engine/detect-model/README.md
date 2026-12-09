# engine/detect-model

## Overview

The model worker: a Web Worker that will read a page's text with a named-entity
recognition model and report hits, as the model stage of Auto mode
(docs/designs/model-stage.md, Technical Plan, sections 5 and 6). It runs ONNX
Runtime Web 1.31.1 on WebAssembly. Nothing imports this folder but the tests;
the host starts the worker from `modelWorker.ts` by URL.

So far it loads the model and reads no page. On `load` it makes a session
from a probe graph built into it, runs it once and checks the answer. That
shows, before any model is read, that the runtime starts in a module worker,
under the preview server's security policy and its two isolation headers,
with its threads. It then reads the model's stored files and makes the
model's session and its tokenizer. There is no self-test to pass until slice
A3, so it then answers `failed` with `self-test-failed` and the thread count.

## Interface

- `modelWorker.ts`: the entry. It imports the runtime through its
  WebAssembly-only entry, `onnxruntime-web/wasm`, and sets the runtime's
  paths, `env.wasm.wasmPaths`, to the loader (`ort-wasm-simd-threaded.mjs`) and
  the `.wasm` that the build emits as the app's own files, named by `?url`
  imports. It leaves the thread count at the runtime's default. It answers one
  message, `load`, with a `ModelReply` (`engine/model-protocol`), steps 1 to 3
  of Technical Plan section 5, "Loading":
  - `failed` with `runtime-failed` when the probe's session cannot be made or
    run, or its answer is wrong;
  - then, with `threads`, the runtime's thread count (`env.wasm.numThreads`),
    on every answer: for each file of the spec, in its order, from the site's
    private storage (`privateStore` of `engine/browser-store`), `model-missing`
    when its marker or a piece is not stored, `model-damaged` when a piece is
    not the size the spec gives. A store that fails to open or read counts as
    one that holds nothing: `model-missing`;
  - `runtime-failed` when the session cannot be made from the model file, or
    the tokenizer from its two files;
  - otherwise `self-test-failed`, until slice A3 brings the self-test.
- `probe.ts`: `probe`, the probe graph's 68 bytes (one `Mul` node,
  `y = x × x` over four floats), its input and its output's name; and
  `answersProbe(values)`, whether an output is each input value times itself.
  The comment at its top gives the `onnx` Python command that made the bytes.
- `adapters/gliner2/`: the GLiNER2 adapter (Technical Plan, section 6),
  ported from the `gliner2` 2.2.0 library, for one window: steps 2 to 10.
  Cutting a page into windows, step 1, is slice A3's. The worker uses
  `tokens.ts`; nothing imports the rest yet.
  - `gliner2.ts`: `readWindow(model, text)`, the spans the library gives for
    `text` read as one window. `model` (`Gliner2`) is the labels asked, the
    tokenizer, and a function that runs the graph once.
  - `words.ts`: `words(text)`, the library's words of a window, each
    lower-cased, with its start and end in UTF-16 units; a text that does not
    end in `.`, `!` or `?` gets the library's added full stop, whose word ends
    at the text's end.
  - `prompt.ts`: `layout(labels, words)`, the parts of the input in the
    library's order: the entity prompt, each label after an `[E]`, then
    `[SEP_TEXT]` and the words; and `slots(labels)`, the parts the library
    reads positions at: the `[P]` marker, each `[E]` marker and the first
    word.
  - `tokens.ts`: `tokenizer(tokenizerJson, tokenizerConfig)`, which gives a
    function from one part of the input to its token ids. The one
    place `@huggingface/tokenizers` 0.2.0 is called; it is given the parsed
    files and fetches nothing. It drops the `Strip` step from
    `tokenizer.json`'s normaliser: the library strips JavaScript's whitespace,
    which holds U+FEFF, where Python strips Unicode's White_Space, and no part
    of the input starts or ends with a White_Space character. The worker
    makes its tokenizer here, never from the library directly, or that step
    comes back.
  - `tensors.ts`: `graphInputs(labels, words, tokenize)`, the graph's seven
    int64 inputs (`GraphInputs`, each its values and its shape) for a batch of
    one; and `maxWidth`, 8, the longest span in words. A part's position is
    where its first token goes.
  - `decode.ts`: `decode(labels, words, outputs)`, the spans (`Span`: label,
    score, start and end in UTF-16 units) the graph's `GraphOutputs` give.
    The count gate: when the first of the count's largest logits is its
    first, nothing. Each span's probability is the sigmoid in 32 bits, kept
    at or above `floor`, 0.5; its start is its first word's, its end its last
    word's; a span made of the added full stop alone is dropped. Per label,
    the highest score first, a tie in the library's scan order, and a span
    that overlaps one kept is dropped. It throws when the answer is not the
    size the window asked or holds a value that is not a number.

## Invariants

- **The runtime's files come from the app's own address.** `wasmPaths` names
  both files; the runtime looks nowhere else. The `onnxruntime-web-use-extern-wasm`
  condition in `vite.config.ts` makes the entry load the loader from its own
  file instead of carrying a copy of it. The runtime's threads are module
  workers started from that loader file, which `worker-src 'self'` allows.
- **Threads.** The runtime's default is the smaller of four and half the
  machine's cores, rounded up, when the page is cross-origin isolated, and one
  when it is not. The preview server's two headers make the page isolated.
- **Only the entry imports the runtime,** opens stored files or uses worker
  APIs. `probe.ts` is plain data and a pure function.
- **The model is never held twice.** The worker reads each stored piece
  straight into one buffer allocated at the file's size (T24).
- A message other than `load`, or one it cannot read, is a fault: the worker
  throws, and the core sees the worker fail.
- **No request leaves the app's address.** The worker fetches only the
  loader and the `.wasm`; the model's files it reads from storage.
- **Boundary.** `.fallowrc.json` zone `detect-model` may import `model`,
  `model-protocol`, `storage` and `browser-store`. `complexity-crap` is a warning for this folder (P2): the
  browser tests never reach the pipeline it will hold.
- `tsconfig.json` checks `probe.ts` without worker types;
  `tsconfig.worker.json` checks `modelWorker.ts` with the `WebWorker` lib and
  `vite/client`, for its `?url` imports.

- **The adapter is plain functions.** It has no browser interface and makes
  no request.
- **Python's `\w`.** `words.ts` matches the library's pattern with `\p{L}`,
  `\p{N}` and `\p{M}`, which give Python 3.12's word characters on every
  character Unicode 15.0 assigns. Characters assigned since then are word
  characters to JavaScript and not to Python 3.12; the owner accepted that gap
  on 9 December, and it grows as browsers move to newer Unicode versions
  (design, Risks and Mitigations). Python's `\s` and its
  case-insensitive `[a-z]` are spelled out, since JavaScript's differ.

## Side Effects

- Fetches the runtime's loader and `.wasm` from the app's own address, and
  starts the runtime's thread workers from the loader.
- Reads the model's stored pieces and markers from the site's private
  storage. It writes nothing.
- Posts one reply per `load`.

## Verification

- Run: `pnpm test`. `tests/e2e/model-runtime.spec.ts` starts the built worker,
  sends `load`, and expects `failed` with `model-missing` and the default
  thread count; it counts the thread workers and checks every request is to
  the app's address. More tests there: a stored marker with no pieces gives
  `model-missing`, a stored piece of the wrong size `model-damaged`, and every
  piece stored at its size but filled with zeros `runtime-failed`, which shows
  the worker read each file whole and then tried to make the tokenizer and
  the session; a `.wasm`
  that is not WebAssembly gives `runtime-failed` with no thread count, and a
  `page` message is refused with an error while a `load` after it is still
  answered. No browser test loads the real model: `pnpm test` never reads the
  data folder. `tests/e2e/bundle.spec.ts` checks that the build holds
  one model worker script and only the WebAssembly-only runtime's files.
- `adapters/gliner2/parity.test.ts`, a unit test (the design's first parity
  tier): for every text of `tools/model/texts.json`, the words, their
  positions and their tokens, and the prompt's tokens, compared exactly with
  `parity.fixture.json`, which `tools/model/reference.py` made from the
  library, and the graph's seven input tensors, compared exactly too. It
  checks that the model's tokenizer files in `fixtures/`, which it reads from
  disk, are the ones the spec names; nothing imports them, so they are never
  in the app. `fixtures/LICENSE` and `NOTICE` are their licence and
  notice.
- `adapters/gliner2/parity.model.test.ts`, the second parity tier, runs only
  with `pnpm parity`, which sets `PARITY`: `readWindow` on ONNX Runtime Web
  under Node, with the model joined from the pieces in the data folder's
  `models/published/` (`REDACTORATOR_DATA`, by default
  `~/redactorator-data/phase-6`), against the library's spans for every text
  but the one longer than a window. A span matches when its label, start and
  end are equal and its score is within 0.01; a reference span within 0.02 of
  the floor is left out on both sides. It fails, naming the pieces missing,
  when the data folder lacks them. Under Node the runtime runs on one thread:
  its web build starts threads only from a loader it can reach at its own
  origin, and under Node a file's origin is "null". It takes about 35 seconds
  and 2.7 GB. Run it when the spec, the runtime's version or a file here
  changes (P2).
