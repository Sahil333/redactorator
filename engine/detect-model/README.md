# engine/detect-model

## Overview

The model worker: a Web Worker that will read a page's text with a named-entity
recognition model and report hits, as the model stage of Auto mode
(docs/designs/model-stage.md, Technical Plan, sections 5 and 6). It runs ONNX
Runtime Web 1.31.1 on WebAssembly. Nothing imports this folder but the tests;
the host starts the worker from `modelWorker.ts` by URL.

So far it only starts the runtime. On `load` it makes a session from a probe
graph built into it, runs it once and checks the answer. That shows, before
any model is read, that the runtime starts in a module worker, under the
preview server's security policy and its two isolation headers, with its
threads. No model can be loaded yet, so it then answers `failed` with
`model-missing` and the thread count.

## Interface

- `modelWorker.ts`: the entry. It imports the runtime through its
  WebAssembly-only entry, `onnxruntime-web/wasm`, and sets the runtime's
  paths, `env.wasm.wasmPaths`, to the loader (`ort-wasm-simd-threaded.mjs`) and
  the `.wasm` that the build emits as the app's own files, named by `?url`
  imports. It leaves the thread count at the runtime's default. It answers one
  message, `load`, with a `ModelReply` (`engine/model-protocol`):
  - `failed` with `runtime-failed` when the probe's session cannot be made or
    run, or its answer is wrong;
  - otherwise `failed` with `model-missing` and `threads`, the runtime's
    thread count, `env.wasm.numThreads`.
- `probe.ts`: `probe`, the probe graph's 68 bytes (one `Mul` node,
  `y = x × x` over four floats), its input and its output's name; and
  `answersProbe(values)`, whether an output is each input value times itself.
  The comment at its top gives the `onnx` Python command that made the bytes.
- `adapters/gliner2/`: the first steps of the GLiNER2 adapter (Technical Plan,
  section 6), ported from the `gliner2` 2.2.0 library. Nothing imports them yet.
  - `words.ts`: `words(text)`, the library's words of a window, each
    lower-cased, with its start and end in UTF-16 units; a text that does not
    end in `.`, `!` or `?` gets the library's added full stop, whose word ends
    at the text's end.
  - `prompt.ts`: `layout(labels, words)`, the parts of the input in the
    library's order: the entity prompt, each label after an `[E]`, then
    `[SEP_TEXT]` and the words.
  - `tokens.ts`: `tokenizer(tokenizerJson, tokenizerConfig)`, which gives a
    function from one part of the input to its tokens (id and piece). The one
    place `@huggingface/tokenizers` 0.2.0 is called; it is given the parsed
    files and fetches nothing. It drops the `Strip` step from
    `tokenizer.json`'s normaliser: the library strips JavaScript's whitespace,
    which holds U+FEFF, where Python strips Unicode's White_Space, and no part
    of the input starts or ends with a White_Space character.

## Invariants

- **The runtime's files come from the app's own address.** `wasmPaths` names
  both files; the runtime looks nowhere else. The `onnxruntime-web-use-extern-wasm`
  condition in `vite.config.ts` makes the entry load the loader from its own
  file instead of carrying a copy of it. The runtime's threads are module
  workers started from that loader file, which `worker-src 'self'` allows.
- **Threads.** The runtime's default is the smaller of four and half the
  machine's cores, rounded up, when the page is cross-origin isolated, and one
  when it is not. The preview server's two headers make the page isolated.
- **Only the entry imports the runtime** or uses worker APIs. `probe.ts` is
  plain data and a pure function.
- A message other than `load`, or one it cannot read, is a fault: the worker
  throws, and the core sees the worker fail.
- **No request leaves the app's address.** The worker fetches only the
  loader and the `.wasm`.
- **Boundary.** `.fallowrc.json` zone `detect-model` may import `model` and
  `model-protocol`. `complexity-crap` is a warning for this folder (P2): the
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
- Posts one reply per `load`.

## Verification

- Run: `pnpm test`. `tests/e2e/model-runtime.spec.ts` starts the built worker,
  sends `load`, and expects `failed` with `model-missing` and the default
  thread count; it counts the thread workers and checks every request is to
  the app's address. Two more tests there: a `.wasm` that is not WebAssembly
  gives `runtime-failed` with no thread count, and a `page` message is refused
  with an error while a `load` after it is still answered. `tests/e2e/bundle.spec.ts` checks that the build holds
  one model worker script and only the WebAssembly-only runtime's files.
- `adapters/gliner2/parity.test.ts`, a unit test (the design's first parity
  tier): for every text of `tools/model/texts.json`, the words, their
  positions and their tokens, and the prompt's tokens, compared exactly with
  `parity.fixture.json`, which `tools/model/reference.py` made from the
  library. It checks the SHA-256 of the model's tokenizer files in
  `fixtures/`, which it reads from disk; nothing imports them, so they are
  never in the app. `fixtures/LICENSE` and `NOTICE` are their licence and
  notice.
