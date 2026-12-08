# Load and unload cycles: followup-cycle

Command: `node ~/redactorator/.claude/worktrees/phase-6-ner-spike-80c085/tools/ner-spike/bench/run.mjs --cycle --configs int8emb:wasm-N,int8emb:webgpu --label-set trained42org --inputs ~/redactorator-data/phase-6/runs/bench-inputs-followup/b512 --footprint-interval 300 --out ~/redactorator-data/phase-6/runs/bench --run-name followup-cycle` on 2026-12-08T06:54:18.616Z. ONNX Runtime Web 1.31.1, in a dedicated module Worker that owns the runtime and the session. Label set trained42org, 3 windows x 2 passes per cycle. Launch: `chromium.launchPersistentContext(<fresh temp profile>, {"channel":"chrome","headless":true,"args":["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--js-flags=--expose-gc"]})`; every origin but http://127.0.0.1:4321 is refused.

Left out: every configuration not named in --configs; the output check (outputs are not compared in this mode).

## How the bytes reach the session (read from the installed package, not measured)

`InferenceSession.create` in onnxruntime-web 1.31.1 accepts a URL string, an `ArrayBuffer` (optionally with offset and length) or a `Uint8Array` (onnxruntime-common `inference-session.d.ts`), and `externalData` for weights kept in separate files (`onnx-model.d.ts`). In `dist/ort.wasm.mjs`, every path ends in one whole JavaScript copy: a URL is fetched by `loadFile` into one `ArrayBuffer` (streamed into a pre-sized buffer above 1 GiB, still whole), a `Blob` goes through `arrayBuffer()`, and external data files are loaded the same way and mounted. `createSession` then copies the bytes into the WebAssembly memory with `_malloc` + `HEAPU8.set`, unless the `Uint8Array` already lies in that memory, which the public API gives no way to arrange. So no cheap variant avoids two copies during load, and none was measured: this mode reads the file into one `Uint8Array` (OPFS sync access handle), passes it to `create`, and drops it straight after.

## Storing the file once

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

One fetch from the local server per store, streamed to disk (OPFS: `createWritable` + `pipeTo`; Cache Storage: `cache.put`, then `cache.match`). Quota from `navigator.storage.estimate()` in this fresh profile.

| file | MB | OPFS write ms | Cache write ms | Cache read ms (fresh worker) | quota MB | usage after MB | refusals |
| --- | --- | --- | --- | --- | --- | --- | --- |
| gliner2-pii.int8emb.onnx | 619 | 776 | 701 | 225 | 10240 | 1238 | none |
| gliner2-pii.int8emb.onnx | 619 | 801 | 940 | 232 | 10240 | 1238 | none |

## Times per cycle

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Each cycle: a fresh worker reads the file from OPFS (sync access handle) into one Uint8Array, creates the session from it, then runs the windows. First: the session's first run; steady: median of the other runs.

| file | backend | cycle | read ms | create ms | first run ms | steady run ms | result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 1 | 59.0 | 1085 | 380 | 472 | ok |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 2 | 57.4 | 993 | 379 | 467 | ok |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 3 | 57.3 | 990 | 378 | 466 | ok |
| gliner2-pii.int8emb.onnx | WASM 4 thr | reuse: 2nd session, same worker | 57.1 | 761 | 348 | 521 | ok |
| gliner2-pii.int8emb.onnx | WebGPU | 1 | 60.7 | 1489 | 175 | 131 | ok |
| gliner2-pii.int8emb.onnx | WebGPU | 2 | 60.4 | 1414 | 134 | 134 | ok |
| gliner2-pii.int8emb.onnx | WebGPU | 3 | 60.5 | 1390 | 148 | 124 | ok |
| gliner2-pii.int8emb.onnx | WebGPU | reuse: 2nd session, same worker | 62.5 | 901 | 123 | 132 | ok |

## Memory per stage: macOS footprint (de-duplicated, dirty + compressed), MB

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Chrome's whole process tree from outside Chrome (`ps` every 200 ms, `footprint` every 300 ms). Baseline: median of 3 s before the worker starts. Load peak: max while reading and creating. Run: median while running. After release: median of the 4 s wait. After terminate: the last sample of a 12 s wait, and when the figure first fell halfway from the after-release level to the baseline.

| file | backend | cycle | baseline | load peak | run | after release | after terminate (last sample, 12 s on) | s until halfway down |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 1 | 275 | 2507 | 2061 | 2059 | 291 | 2.1 |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 2 | 291 | 2719 | 2069 | 1968 | 192 | 1.8 |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 3 | 192 | 2406 | 2025 | 2023 | 181 | 1.8 |
| gliner2-pii.int8emb.onnx | WebGPU | 1 | 306 | 2650 | 3164 | 2097 | 355 | 2.1 |
| gliner2-pii.int8emb.onnx | WebGPU | 2 | 355 | 2679 | 3135 | 1942 | 225 | 1.8 |
| gliner2-pii.int8emb.onnx | WebGPU | 3 | 225 | 2796 | 3192 | 1996 | 214 | 2.1 |

| file | backend | reuse: baseline | after 1st create | after release | 2nd load peak | after 2nd create | after 2nd release | after terminate (last sample) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 179 | 2014 | 2014 | 2634 | 2015 | 2016 | 179 |
| gliner2-pii.int8emb.onnx | WebGPU | 214 | 2391 | 1921 | 2589 | 2439 | 1976 | 553 |

## Memory per stage: summed RSS, MB

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Chrome's whole process tree from outside Chrome (`ps` every 200 ms, `footprint` every 300 ms). Baseline: median of 3 s before the worker starts. Load peak: max while reading and creating. Run: median while running. After release: median of the 4 s wait. After terminate: the last sample of a 12 s wait, and when the figure first fell halfway from the after-release level to the baseline.

| file | backend | cycle | baseline | load peak | run | after release | after terminate (last sample, 12 s on) | s until halfway down |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 1 | 770 | 3220 | 2708 | 2706 | 957 | 2.0 |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 2 | 957 | 3260 | 2726 | 2631 | 871 | 2.0 |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 3 | 871 | 3116 | 2689 | 2687 | 874 | 2.2 |
| gliner2-pii.int8emb.onnx | WebGPU | 1 | 802 | 3218 | 3207 | 3172 | 1344 | 2.0 |
| gliner2-pii.int8emb.onnx | WebGPU | 2 | 1344 | 3544 | 3237 | 3050 | 1229 | 2.0 |
| gliner2-pii.int8emb.onnx | WebGPU | 3 | 1229 | 3515 | 3163 | 3161 | 1235 | 2.2 |

| file | backend | reuse: baseline | after 1st create | after release | 2nd load peak | after 2nd create | after 2nd release | after terminate (last sample) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gliner2-pii.int8emb.onnx | WASM 4 thr | 874 | 2699 | 2699 | 3318 | 2699 | 2702 | 883 |
| gliner2-pii.int8emb.onnx | WebGPU | 1235 | 3064 | 3064 | 3685 | 3148 | 3154 | 1238 |

## Failures

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

None.

Requests to other origins refused: 0.

## What the numbers show

_Written by hand after the run; see the report._
