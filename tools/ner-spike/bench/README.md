# Bench: GLiNER2-PII's ONNX files in Chrome (plan step B3)

A page of its own, outside the app, that runs our ONNX files with ONNX Runtime Web in Chrome,
driven by Playwright. It measures cold load, time per window, Chrome's memory read from outside
Chrome, and compares the browser's raw outputs with Python ONNX Runtime's for the same inputs.
No pre- or post-processing is written in JavaScript: the page feeds the tensors that
`export/prepare_bench.py` wrote and hands the raw outputs back.

Every number it writes is for **this machine only** (Apple M3 Pro, 18 GB, Chrome 158).

## The runtime

`onnxruntime-web` **1.31.1**, installed into this folder only (`package.json` and
`pnpm-lock.yaml` here; the repo's root files are untouched), integrity
`sha512-5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==`.
Its dependency `protobufjs` runs a postinstall script (`node scripts/postinstall`) on install.

```
cd tools/ner-spike/bench && pnpm install --ignore-workspace
```

Bundles the page uses, served from `node_modules/onnxruntime-web/dist/`:

- WebAssembly runs: `ort.wasm.min.mjs` with `ort-wasm-simd-threaded.{mjs,wasm}`.
- WebGPU runs: `ort.webgpu.min.mjs` (the package's `onnxruntime-web/webgpu` export) with
  `ort-wasm-simd-threaded.asyncify.{mjs,wasm}`. Nodes WebGPU does not take (ONNX Runtime says shape
  ops among them) run on its WebAssembly CPU provider; the console warning says so.

Session options: `executionProviders: [<backend>]`, `graphOptimizationLevel: "all"`;
`env.wasm.numThreads` 1 or N (default 4, which is ONNX Runtime Web's own default here:
min(4, ceil(11 logical CPUs / 2))). WebGPU runs also set N. The model is fetched into an
`ArrayBuffer` and passed as bytes; no external data (the files have none).

## Files

| File | What |
| --- | --- |
| `server.mjs` | Node `http` on 127.0.0.1:4321. Serves `page/`, the runtime's `dist/`, and read-only the ONNX folder (`/models/`) and the bench inputs (`/inputs/`). Range requests, streamed bodies, COOP `same-origin` and COEP `require-corp` (so WebAssembly threads work). Nothing else, no outbound request. |
| `page/bench.mjs` | The page: `load`, `run`, `hog`, `probe`, `pageMemory`, `release`, `environment`. |
| `page/hog-worker.js` | The stand-in second consumer: a worker that allocates and touches N MB. |
| `page/probe-worker.js` | A fixed busy loop on a worker, for the throttle check. |
| `run.mjs` | The Playwright driver. |
| `memory.mjs` | Samples the Chrome process tree's memory from outside Chrome. |
| `compare.mjs`, `inputs.mjs` | Output check; reading `prepare_bench.py`'s files. |
| `tables.mjs` | Writes `tables.md`. |
| `project.mjs` | The 100-page projection. |
| `cycles.mjs`, `page/cycle.{html,mjs}`, `page/model-worker.mjs` | Cycle mode (`run.mjs --cycle`): storage, and loading and unloading in a dedicated worker. |

## Running

Prerequisites: the ONNX files and `manifest.json` in `~/redactorator-data/phase-6/models/onnx/`,
and the prepared inputs (from `tools/ner-spike`):

```
uv run python -m export.prepare_bench <windows.jsonl>... -n 40     # see export/README.md
```

Then, from the repo root, on a quiet machine (nothing else heavy running; port 4321 free):

```
node tools/ner-spike/bench/run.mjs --all                  # the measurement
node tools/ner-spike/bench/run.mjs --quick                # a working test: int8 only, 3 windows, 2 repeats
node tools/ner-spike/bench/project.mjs ~/redactorator-data/phase-6/runs/bench/<run>/results.json \
     ~/redactorator-data/phase-6/runs/windows/*.jsonl > ~/redactorator-data/phase-6/runs/bench/<run>/projection.md
```

Options: `--run-name`, `--precisions fp32,fp16,int8`, `--backends webgpu,wasm-1,wasm-N`,
`--label-sets small,trained42`, `--windows N` (0 = all prepared), `--repeats N`, `--threads N`,
`--hog-mb 300`, `--no-hog`, `--no-throttle`, `--interval 200`, `--footprint-interval 1000`,
`--headed`, `--models DIR`, `--inputs DIR`, `--out DIR`.

Output: `~/redactorator-data/phase-6/runs/bench/<run-name>/` with `results.json` (everything,
per window), `tables.md`, and `run.json` (exact command, versions, launch options, date).

`--all` runs, each in a fresh Chrome:

1. **The matrix**: every precision x backend (WebGPU; WebAssembly 1 thread; WebAssembly N threads)
   x label set, every prepared window, 5 timed repeats each.
2. **A second heavy consumer**: every precision x backend again on the first label set, with a
   300 MB worker holding touched memory before the model loads, then load and 4 windows. It is a
   stand-in for the app's PDF worker holding a large document, and the output says so.
3. **Throttled x4**: the smallest file whose output check passed on WebAssembly N threads
   (if none passed, the smallest that loaded, and the output says so plainly).

## Chrome under Playwright

`chromium.launchServer({ channel: "chrome", headless: true, args: ["--host-resolver-rules=MAP *
~NOTFOUND, EXCLUDE 127.0.0.1", "--js-flags=--expose-gc"] })`, then `chromium.connect`. The browser
server gives the root pid for the memory sampler. The context aborts every request whose URL does
not start with `http://127.0.0.1:4321/` and counts them; the host-resolver rule stops Chrome itself
resolving any other host.

WebGPU works headless with no extra flag on this machine: `navigator.gpu.requestAdapter()` gives
vendor `apple`, architecture `metal-3`, with `shader-f16`; `--enable-unsafe-webgpu` and a headed
window gave the same adapter (checked while building). `--expose-gc` lets the page collect the
fetched model bytes after the session is created (the app could not; the load peak still holds
both copies) and lets `measureUserAgentSpecificMemory` answer sooner (about 15 s here).

## What each number means

- **fetch ms**: `fetch` of the model from the local server into an `ArrayBuffer` (disk and
  loopback, not a network download). **create ms**: `InferenceSession.create` from those bytes.
- **first run ms**: the session's very first `run`. Each window also has its own first run
  (`firstMs`), reported apart from the statistics.
- **Per window**: after its first run, `repeats` timed runs; `medianMs`, `p90Ms`, `minMs`..`maxMs`,
  with the window's `tokens` (sequence length the encoder sees, label prompt included). The time is
  `session.run` including copying outputs back to JavaScript (WebGPU too).
- **Output check**: against `outputs.<precision>.bin` (Python ONNX Runtime 1.32, CPU provider, same
  file). Over cells finite in both: largest and mean absolute difference of span logits and of
  sigmoid probabilities; `-inf` cells must agree; the set of cells above 0.3, 0.5 and 0.7 must be
  the same in every window; the count head's argmax must agree. "Passed" means all of those.
- **Memory, from outside Chrome** (`memory.mjs`): the tree is the pid Playwright started and all its
  descendants (browser, GPU, renderer, network/storage utility processes).
  - `ps -A -o pid=,ppid=,rss=,command=` every 200 ms, RSS summed over the tree. It over-counts
    shared pages (counted once per process) and under-counts memory macOS has compressed or
    swapped (not resident). With other programs pressing on memory the second effect shows: RSS can
    fall while the footprint stays.
  - macOS `footprint --noCategories -f bytes -p <each pid>` every 1000 ms: its "Summary Footprint",
    which de-duplicates memory mapped by several of the processes and counts dirty plus compressed
    memory (what macOS charges to the processes). It leaves out clean file-backed pages, so it can
    under-count what is resident. On Apple silicon the GPU's buffers are charged to the GPU
    process's footprint.
  - Per phase: **baseline** (median, 2 s before load), **load peak** (max during fetch and
    create), **run peak** and **run steady** (max and median during the timed runs). Also the RSS
    peak per process type, and the sum of each process's own lifetime peak footprint (an upper
    bound: the peaks need not coincide).
  - The page's own figures (`performance.memory` JS heap and `measureUserAgentSpecificMemory`)
    are recorded for comparison only.
- **Throttle**: `Emulation.setCPUThrottlingRate({ rate: 4 })` on the page's DevTools session. A
  fixed busy loop runs on the main thread and on a fresh worker before and after, which shows
  whether the throttle reaches worker threads (WebAssembly's threads are workers). The driver
  then also tries to send the same command to every worker target through the browser's DevTools
  session and records what each answered. A rough stand-in for a weaker laptop, not proof.
- **Projection** (`project.mjs`): per precision x backend x label set, a least-squares line
  ms = a + b x tokens through the measured windows; each window of the harness's windows files is
  priced at its text tokens plus the label set's prompt tokens (`index.json`'s `prompt_tokens`), and
  the total is scaled to 100 pages by the windows files' own windows-per-page figure, which is
  printed. A projection from measured numbers, not a measurement; windows longer than the measured
  ones are priced by extending the line and are counted.

## Cycle mode: where the bytes come from, and unloading

```
caffeinate -dimsu node tools/ner-spike/bench/run.mjs --cycle [--run-name NAME]
```

Not part of `--all`; about ten minutes. For testing: `--only fp16:wasm-N` and `--cycles 1`.
A dedicated module Worker (`page/model-worker.mjs`) owns ONNX Runtime Web and the session; the page
(`page/cycle.mjs`) only stores the file, starts the worker, sends it commands and terminates it.
A WebAssembly memory cannot shrink, so terminating the worker is the only way to hand it back.

Chrome runs as `chromium.launchPersistentContext` on a fresh temporary profile (deleted
afterwards), not an incognito-like context, so storage quota is a normal profile's. Same launch
flags and the same refusal of every other origin as the other modes. The root pid for the memory
sampler is the process holding that profile with no `--type=` switch.

Per configuration (fp32 WebAssembly 4 threads, fp32 WebGPU, fp16 WebAssembly 4 threads; then fp32
WebAssembly 1 thread only if under 420 s have passed; label set `small`, 3 windows x 2 passes):

1. **Store once**: fetch from the local server and stream to OPFS (`createWritable` + `pipeTo`)
   and to Cache Storage (`cache.put`). Times, the quota and usage, and any refusal with its message.
2. **Three cycles**: fresh worker; read the file from OPFS with a sync access handle into one
   `Uint8Array`; create the session (our copy is dropped and collected right after); run; then
   `session.release()` and a 4 s wait; then `worker.terminate()` and a 12 s wait.
3. **Reuse**: release the session but keep the worker; read and create a second session in it.
4. **Cache Storage read**: one read from `caches.match` in a fresh worker, for its time.

Memory per stage, from the same sampler as above (`footprint` every 500 ms here): baseline (median
of 3 s before the worker starts), load peak (max while reading and creating), run (median), after
release (median of the wait), after terminate (last sample of the wait, and the seconds until the
figure first fell halfway from the after-release level to the baseline). Outputs are not compared
in this mode; int8, fp16 on WebGPU and `trained42` are left out, and `tables.md` says so.

`InferenceSession.create` takes a URL, an `ArrayBuffer` or a `Uint8Array`, plus `externalData`.
In 1.31.1 every one of these is read into one whole JavaScript buffer and then copied into the
WebAssembly memory (`loadFile` and `createSession` in `dist/ort.wasm.mjs`), so no variant avoids
two copies during load; `tables.md` gives the details.

## Follow-up: the shipped file at windows up to 2,048 tokens

```
caffeinate -dimsu bash tools/ner-spike/bench/followup.sh      # from the repo root
```

`followup.sh` measures `int8emb` with label set `trained42org` (42 trained labels plus
`organization` and `company`; prompt 188 tokens). Before each step it waits until no
`harness.` or `export.compare` process is alive and writes what it saw to `quiet.log`. Steps,
all with the footprint sampled every 300 ms, into `~/redactorator-data/phase-6/runs/bench/followup-2048/<step>/`:

| Step | Inputs | Backends | Windows x repeats |
| --- | --- | --- | --- |
| `b512` (also the 300 MB stand-in, all three backends) | `bench-inputs-followup/b512` | WebGPU, WASM 4, WASM 1 | 12 x 5 |
| `b1024` | `b1024` | WebGPU, WASM 4, WASM 1 | 10 x 4 |
| `b2048` | `b2048` | WebGPU, WASM 4 | 8 x 3 |
| `b2048-wasm1` | `b2048` | WASM 1 | 8 x 2 |
| `b2048-noprepack` | `b2048` | WASM 4 with `session.disable_prepacking` | 8 x 3 |
| cycle (`../followup-cycle/`) | `b512` | WASM 4, WebGPU | 3 windows x 2 passes per cycle |

Then `followup-summary.mjs` writes the folder's own `tables.md`, `results.json` and `run.json`:
times and memory per size and backend, every window, the stand-in, the projection per size and a
side-by-side table of projected seconds per 100 pages, and failures.

Inputs (from `tools/ner-spike`; `prepare_bench.py` needed no change):

```
IDS=$(uv run python -c "from synth.build import doc_ids, FIRST_SET; print(' '.join(doc_ids(FIRST_SET)))")
for B in 512 1024 2048; do
  uv run python -m harness.windows --adapter gliner2_pii --option labels=trained42org --budget $B \
    --name gliner2-pii-trained42org-b$B --docs $IDS        # zsh: ${=IDS}
done
uv run python -m export.prepare_bench ~/redactorator-data/phase-6/runs/windows/gliner2-pii-trained42org-b512.jsonl  -n 12 --label-sets trained42org --files int8emb --out ~/redactorator-data/phase-6/runs/bench-inputs-followup/b512
uv run python -m export.prepare_bench ~/redactorator-data/phase-6/runs/windows/gliner2-pii-trained42org-b1024.jsonl -n 10 --label-sets trained42org --files int8emb --out ~/redactorator-data/phase-6/runs/bench-inputs-followup/b1024
uv run python -m export.prepare_bench ~/redactorator-data/phase-6/runs/windows/gliner2-pii-trained42org-b2048.jsonl -n 8  --label-sets trained42org --files int8emb --out ~/redactorator-data/phase-6/runs/bench-inputs-followup/b2048
```

Additions this needed: `--cycle` takes `--configs <precision>:<backend>,...`, `--label-set`,
`--inputs` and `--footprint-interval`. `project.mjs` takes several results files joined by commas,
pooled, and gives a quadratic fit (ms = a + b t + c t^2) beside the straight line, since attention
grows faster than linearly with length.

## WebGPU memory RCA

Write-up and tables: `~/redactorator-data/phase-6/runs/bench/webgpu-memory-rca/` (`rca.md`,
`tables.md`, `results.json`, `run.json`). Code here:

| File | What |
| --- | --- |
| `rca_shapes.py` | Every intermediate tensor's shape, type and bytes for real inputs (symbolic shape inference), totals and an eager-liveness peak. `uv run python bench/rca_shapes.py <model.onnx> <bench-inputs dir>... --out shapes.json` |
| `rca_graph.py` | The flat-Gather rewrite of DeBERTa's expanded int64 gather index: writes `gliner2-pii.int8embgather.onnx` and its manifest entry, and checks it against int8emb in Python. |
| `page/gpu-instrument.mjs`, `page/rca.html` | GPU buffer counters inside the page (createBuffer/destroy/writeBuffer/mapAsync, WebAssembly memory). `run.mjs --page rca.html` records them as `gpu` per configuration. |
| `rca.mjs` | The experiments (window orders, cache modes, release between windows, patched runtime, caps), footprint per process every 200 ms. Waits until no `followup_runs.sh`, `harness.` or `export.compare` process is alive. |
| `rca-checks.sh` | Output check, time and memory of each mitigation through `run.mjs`. |
| `rca-tables.mjs` | `tables.md` and `results.json` from the above. |

`run.mjs` also gained `--reference P` (compare with Python's outputs of precision P, for an exact
rewrite of P), `--ort-patched DIR` (serve and load a patched runtime copy; RCA only, never the
normal bench) and `--page`. The patched copy lives in the scratch folder, not in the repo.
