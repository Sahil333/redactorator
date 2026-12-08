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
