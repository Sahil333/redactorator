# engine/detect-model

## Overview

The model worker: a Web Worker that reads a page's text with a named-entity
recognition model and reports hits, as the model stage of Auto mode
(docs/designs/model-stage.md, Technical Plan, sections 5 and 6). It runs ONNX
Runtime Web 1.31.1 on WebAssembly. Nothing imports this folder but the tests;
the host starts the worker from `modelWorker.ts` by URL.

On `load` it makes a session from a probe graph built into it, runs it once
and checks the answer. That shows, before any model is read, that the runtime
starts in a module worker, under the server's security policy and its
two isolation headers, with its threads. It then reads the model's stored
files, makes the model's session and its tokenizer, and runs the self-test.
Then it reads each `page` it is sent and answers with its hits.

## The pipeline

```text
load:  probe ─▶ stored files ─▶ session and tokenizer ─▶ self-test ─▶ ready
page:  characters ─▶ text view ─▶ adapter ─▶ guards ─▶ rules ─▶ hits
```

1. **The text view.** The page's characters become one string through
   `textView` of `engine/model`, which maps each position of the string back
   to a character.
2. **The adapter** (`adapter.ts`): the page's string in; spans out, each with
   its label, its score at or above the floor of 0.5, and its start and end in
   that string. It knows nothing of the page's characters, kinds or
   thresholds.
3. **The guards** (`guards.ts`) move each span to the page's characters and
   drop, and count, a span that splits a word of the page or holds no letter
   or digit.
4. **The rules** (`rules.ts`), in this order: the kinds switched on; each kind
   cut at its threshold; a span inside a longer one of its kind dropped;
   neighbouring parts of the joined kind joined; a label shown only when
   joined dropped when no join took it in; strong at the spec's score.
5. **The hits** (`hits.ts`): each shown span as an ordinary `Hit`, its text
   read from the page.

### The GLiNER2 adapter, step by step

Ported from `gliner2` 2.2.0, the entity path only (Technical Plan, section 6).
What each step must match in the library, and the test that holds it to it:

| Step | File | Must match | Held by |
| --- | --- | --- | --- |
| 1. Cut the page into windows | `windows.ts` | Nothing in the library, which reads one input: the windows are ours | `pipeline.test.ts` |
| 2. End a window with a full stop | `words.ts` | `_normalize_text`: a text not ending in `.`, `!` or `?` gets one | `parity.test.ts` (words) |
| 3. Split into words | `words.ts` | `WhitespaceTokenSplitter`, Python's `\w` and `\s`, positions in UTF-16 units | `parity.test.ts` (words and positions) |
| 4. Build the prompt | `prompt.ts` | `_transform_schema` and `_format_input_with_mapping`: the labels after `[E]`, `[SEP_TEXT]`, the words | `parity.test.ts` (the prompt's tokens) |
| 5. Tokenize each word | `tokens.ts` | The tokenizer of `tokenizer.json`, each part on its own, without the `Strip` step | `parity.test.ts` (tokens) |
| 6. Build the tensors, run the graph | `tensors.ts`, `gliner2.ts` | `_pad_batch`, read off by `graph_feed` of `tools/model/library.py` | `parity.test.ts` (tensors); `pnpm parity` |
| 7. The count gate | `decode.ts` | `argmax` of the count: 0 gives nothing | `pnpm parity` |
| 8. Probabilities and the floor | `decode.ts` | The sigmoid in 32 bits, at or above 0.5 | `pnpm parity` |
| 9. Words back to positions | `decode.ts` | `_find_spans`, in UTF-16 units where the library counts code points | `parity.test.ts` (positions); `pnpm parity` |
| 10. Overlaps per label | `decode.ts` | `finalize_spans`: the highest score first | `pnpm parity` |

### Adding an adapter

A model of another kind needs an adapter of its own. Put it in a folder of its
own under `adapters/`, add its name to `ModelSpec["adapter"]` in
`engine/model/modelSpec.ts`, and add it to `adapters` in `adapter.ts`: a
function from the spec and the model's other files to a function that takes
the `Graph` and gives an `Adapter`. It cuts its windows itself, since only it
knows what a piece of text costs (T15), and returns spans at or above the
floor. Hold it to its library with tests of its own, as `parity.test.ts` and
`parity.model.test.ts` hold GLiNER2's.

## Interface

- `modelWorker.ts`: the entry. It imports the runtime through its
  WebAssembly-only entry, `onnxruntime-web/wasm`, and sets the runtime's
  paths, `env.wasm.wasmPaths`, to the loader (`ort-wasm-simd-threaded.mjs`) and
  the `.wasm` that the build emits as the app's own files, named by `?url`
  imports. It leaves the thread count at the runtime's default. It loads the
  model, steps 1 to 3 of Technical Plan section 5, "Loading", and hands the
  handler the adapter over the session:
  - `runtime-failed` when the probe's session cannot be made or run, or its
    answer is wrong;
  - then, with `threads`, the runtime's thread count (`env.wasm.numThreads`),
    on every answer: for each file of the spec, in its order, from the site's
    private storage (`privateStore` of `engine/browser-store`), `model-missing`
    when its marker or a piece is not stored, `model-damaged` when a piece is
    not the size the spec gives. A store that fails to open or read counts as
    one that holds nothing: `model-missing`;
  - `runtime-failed` when the tokenizer cannot be made from its two files, or
    the session from the model file.
- `handler.ts`: `modelHandler(spec, load)`, the worker's answer to each
  request, and what it tells before it (`onPart`), given `load`, which loads the model (`Loaded`: the adapter and the
  thread count, or a code). On `load`: the loader's code as `failed`; else the
  self-test, `self-test-failed` when it fails; else `ready` with the spec's id
  and the thread count. On `page`: `hits`, with `dropped`, the spans the
  guards dropped, after a `part` before each window of a page of several, with all
  that is found in the windows read; or `failed` with `inference-failed` and the thread count
  when the adapter throws on a window of the page. A `page` for a run whose
  model is not loaded throws at once.
- `adapter.ts`: `Adapter`, the adapter's one function, which tells `onPart` how far
  a page of several windows is (`ReadSoFar`); `Graph`, the graph run
  once, its inputs and outputs by name; `Files`, the model's files by name;
  and `adapterFor(spec, files)`, the adapter the spec names. It reads the
  tokenizer files first, which throws when they cannot be read, and then takes
  the graph.
- `guards.ts`: `guarded(view, chars, spans)`, the spans at indexes of the
  page's characters, and how many were dropped.
- `rules.ts`: `shown(spec, kinds, chars, spans)`, the spans offered
  (`Shown`: label, kind, start, end, strong), in order of place.
- `hits.ts`: `hitsOf(spec, page, chars, shown)`, the hits.
- `selfTest.ts`: `passesSelfTest(adapter, selfTest)`.
- `probe.ts`: `probe`, the probe graph's 68 bytes (one `Mul` node,
  `y = x × x` over four floats), its input and its output's name; and
  `answersProbe(values)`, whether an output is each input value times itself.
  The comment at its top gives the `onnx` Python command that made the bytes.
- `adapters/gliner2/`: the GLiNER2 adapter.
  - `gliner2.ts`: `readPage(model, text, windowTokens)`, the spans of a page's
    string: each window read in turn, its spans moved to the page's string;
    and `readWindow(model, text)`, the spans the library gives for `text` read
    as one window. `model` (`Gliner2`) is the labels asked, the tokenizer, and
    a function that runs the graph once.
  - `windows.ts`: `windows(text, model, limit)`, the windows of a page's
    string (`Window`: start and end), in order. A window holds whole lines
    while the next line fits within `limit` tokens, counted as steps 3 to 5
    count them with the label list and the added full stop. A line longer
    than a window is cut at the last space that fits; a stretch with no space,
    between the last two words that fit; and a word longer than a window
    inside it, at the last whole character that fits. A page with no word has
    no window.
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
    of the input starts or ends with a White_Space character. The adapter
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
  when it is not. The server's two isolation headers make the page isolated.
- **Only the entry imports the runtime,** opens stored files or uses worker
  APIs. Everything else is plain functions, with no browser interface and no
  request.
- **The model is never held twice by this code.** The worker reads each
  stored piece straight into one buffer allocated at the file's size (T24).
  Nothing keeps a file's buffer once the session is made: the runtime copies
  the model into its own memory while it makes the session and keeps no
  reference to the buffer, and the adapter keeps only the tokenizer it made.
  While the session is being made, the buffer and the runtime's copy are both
  held: the runtime's interface takes the model only as a buffer of its own.
- **A hit's text is read from the page** with `rangeText`, at the hit's
  characters; never from the model.
- **Nothing of a page leaves the worker but a hit.** An answer that cannot be
  made, or a message the worker cannot read, ends in an error with a message
  of the worker's own, which the core sees as the worker failing
  (`detector-failed`).
- **What fails, fails the stage.** A failed self-test is `self-test-failed`;
  a window whose answer cannot be used, or a graph that throws, is
  `inference-failed` at that page, and the pages before keep their hits. A
  span the guards drop is counted in `dropped` and never becomes a hit.
- **The self-test** expects each of the spec's spans, with its label, at its
  exact place; spans it does not expect are ignored. A spec that expects none
  fails it.
- **Python's `\w`.** `words.ts` matches the library's pattern with `\p{L}`,
  `\p{N}` and `\p{M}`, which give Python 3.12's word characters on every
  character Unicode 15.0 assigns. Characters assigned since then are word
  characters to JavaScript and not to Python 3.12; the owner accepted that gap
  on 9 December, and it grows as browsers move to newer Unicode versions
  (design, Risks and Mitigations). Python's `\s` and its
  case-insensitive `[a-z]` are spelled out, since JavaScript's differ.
- **Boundary.** `.fallowrc.json` zone `detect-model` may import `model`,
  `model-protocol`, `storage` and `browser-store`. `complexity-crap` is a
  warning for this folder (P2): the browser tests never reach its pipeline.
- `tsconfig.json` checks every file but the entry and the tests without worker
  types; `tsconfig.worker.json` checks `modelWorker.ts` with the `WebWorker`
  lib and `vite/client`, for its `?url` imports.

## Side Effects

- Fetches the runtime's loader and `.wasm` from the app's own address, and
  starts the runtime's thread workers from the loader.
- Reads the model's stored pieces and markers from the site's private
  storage. It writes nothing.
- Posts one reply per `load` and per `page`.

## Verification

- Run: `pnpm test`. `tests/e2e/model-runtime.spec.ts` starts the built worker,
  sends `load`, and expects `failed` with `model-missing` and the default
  thread count; it counts the thread workers and checks every request is to
  the app's address. More tests there: a stored marker with no pieces gives
  `model-missing`, a stored piece of the wrong size `model-damaged`, and every
  piece stored at its size but filled with zeros `runtime-failed`, which shows
  the worker read each file whole and then tried to make the tokenizer; a
  `.wasm` that is not WebAssembly gives `runtime-failed` with no thread count,
  and a `page` sent before any model is loaded is refused with an error while
  a `load` after it is still answered. No browser test loads the real model:
  `pnpm test` never reads the data folder. `tests/e2e/bundle.spec.ts` checks
  that the build holds one model worker script and only the WebAssembly-only
  runtime's files.
- `pipeline.test.ts`, a unit test: the handler as the worker answers, with the
  real adapter and tokenizer and a stand-in for the graph that finds given
  phrases by their tokens. Windows: lines packed to the limit, a line longer
  than a window cut at a space, a line with no space cut between words, a
  word longer than a window cut inside it, a page with no word, a span in a
  later window. The guards, each rule, the hits, the self-test passing and
  failing, a load that fails, and a window whose answer is the wrong size,
  holds a value that is not a number, is not 32-bit floats, or throws.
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
  but the one longer than a window, which the adapter would cut. A span
  matches when its label, start and end are equal and its score is within
  0.01; a reference span within 0.02 of the floor is left out on both sides.
  It fails, naming the pieces missing, when the data folder lacks them. Under
  Node the runtime runs on one thread: its web build starts threads only from
  a loader it can reach at its own origin, and under Node a file's origin is
  "null". It takes about 35 seconds and 2.7 GB. Run it when the spec, the
  runtime's version or a file here changes (P2).
