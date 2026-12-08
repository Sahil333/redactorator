# WebGPU memory blow-up with int8emb at long windows: root cause

This machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108, ONNX Runtime Web 1.31.1. Every
number below is in `tables.md` and `results.json` beside this file and came from a run on 8 December
2026, with no `followup_runs.sh`, `harness.` or `export.compare` process alive (checked before every
2,048-token experiment; see `checks.quiet.log` and `quiet` in `experiments.json`). The 512-token
instrumentation tests (`../webgpu-memory-rca-test/`) ran beside accuracy jobs, as allowed.

## What was observed

In the follow-up bench (`followup-2048/b2048`, WebGPU, 8 windows of 303 to 2,048 tokens, 4 runs
each), the Chrome process tree peaked at 18.7 GB and held 11.4 GB while running. WebAssembly stayed
at 2.0 to 2.4 GB. Here the same kind of run peaked at 16.86 GiB and held 10.70 GiB after its runs
(`m0`), and 17.29 GiB at peak in `checks/default`. That is close enough to study the same thing.

## First correction: the bench does not use the JSEP code

The page loads `ort.webgpu.min.mjs` (the package's `onnxruntime-web/webgpu` export). That bundle
runs the **native WebGPU execution provider**, which is C++ compiled into
`ort-wasm-simd-threaded.asyncify.wasm`. It is not the JSEP backend.
`grep -c bucketFreelist dist/ort.webgpu.mjs` gives 0, against 4 in `ort.mjs` and `ort.all.mjs`.
So `lib/wasm/jsep/webgpu/gpu-data-manager.ts` (`bucketFreelist`, `buffersPending`,
`refreshPendingBuffers`) is **not on our path**, and the hypothesis built on its bucket list does not
apply as written.

The native provider has its own buffer cache. The installed typings (`inference-session.d.ts`,
`WebGpuExecutionProviderOption`) give `storageBufferCacheMode` as `disabled`, `lazyRelease`,
`simple` or `bucket` (default `bucket`). `ort.webgpu.mjs` passes only those four cache keys, plus
`preferredLayout`, `forceCpuNodeNames`, `validationMode`, `enableMatmulFp32Accumulation` and
`enableGraphCapture`, to the provider (lines 2110-2160). It also sets `enableMemPattern = false`
for WebGPU (line 2040). The wasm holds more provider options that JS does not pass:
`enableInt64`, `maxNumPendingDispatches` and `sessionBufferPoolGenerations` among them
(`strings ort-wasm-simd-threaded.asyncify.wasm`).

## Hypotheses, with the evidence

**H1. The runtime holds every intermediate until the end of a run (pile-up in one run).**
**Rejected.**
- Shape accounting (`rca_shapes.py`) gives 39.80 GiB of intermediates for one 2,048-token run,
  with views counted apart. It gives 3.68 GiB at 512 tokens.
- Counted from inside the page (`page/gpu-instrument.mjs` wraps `createBuffer` and `destroy`),
  live GPU buffers peaked at **2.53 GiB** for one 2,048-token run (`e1`), weights included. During
  that run the runtime created 47.2 GiB of buffers, among them 192 of 160 to 400 MiB, and destroyed
  them as it went. No buffer was left to garbage collection (`collectedUndestroyed` 0).

**H2. A pool left behind by earlier, smaller windows.** **Minor.**
- One full window alone (`e1`) peaked at 13.44 GiB; ascending 512 → 1,024 → 2,048 (`e3`) at 13.57;
  descending (`e4`) at 10.61. Five full windows in a row (`e2`) peaked at 12.83, no higher than one.
- The default `bucket` cache keeps about 2.1 GiB of intermediates after the runs (live GPU 2.59 GiB
  minus 0.46 GiB of weights, `m0`).
- `simple` mode makes this much worse: 9.11 GiB live after the runs, 18.47 GiB tree peak (`m3`).

**H3. A fallback operator in every layer copies large tensors between CPU and GPU.** **Confirmed;
this is the main cause.**
- The verbose log (`e6`) shows 986 nodes on WebGPU and 933 on the CPU provider.
- The CPU side includes `Expand_2` and `Expand_3` of every layer: the
  `[12, n, n]` **int64** index for DeBERTa's c2p and p2c `GatherElements`.
- The log adds `MemcpyFromHost after /encoder/encoder/layer.N/attention/self/Expand_2_output_0`, and
  the same for `Expand_3`, for all 12 layers. That is 24 uploads per run.
- WebGPU does not take these int64 nodes by default. With the provider's `enableInt64` passed
  (patched copy, `t512p`), they move to the GPU (1,893 nodes on WebGPU, 329 on the CPU).
- At 2,048 tokens each index is 384 MiB, so one run uploads **9.3 GiB** (`e1`: 76 uploads,
  9,293 MiB). At 512 tokens it is 583 MiB, which matches 24 × 24 MiB.
- Each upload goes through a `mappedAtCreation` staging buffer
  (`ort-wasm-simd-threaded.asyncify.mjs`: `createBuffer({mappedAtCreation:!0, …usage:6})`, then
  `copyBufferToBuffer`, `submit`, `destroy`). The CPU side also builds each expanded index in the
  WebAssembly memory, which grew from 1.54 to 1.93 GiB.

**H4. Memory the browser keeps after the runtime destroys buffers.** **Confirmed; it is where H3's
bytes and the big intermediates end up.**
- At the `m0` peak, the GPU process held 14.36 GiB and the renderer 7.82 GiB. The de-duplicated
  tree total was only 16.86 GiB, so **5.39 GiB is mapped in both processes**: shared memory,
  which here can only be the upload staging.
- After the runs that shared part was still **5.72 GiB**, although the page had destroyed every
  staging buffer.
- The GPU process also held 4.70 GiB more than the live buffers at the peak. That is memory of
  destroyed buffers (mostly the 160 to 400 MiB intermediates), freed after the GPU finished the
  work that used them.
- Everything comes back when the page closes: `e2` fell to 0.16 GiB.
- `lazyRelease` empties the runtime's pool (live GPU after the runs is the 0.46 GiB of weights
  only), yet the tree stays at 9.92 GiB (`m2`). So most of the steady level is not the runtime's
  pool.

## The cause

The exported graph builds DeBERTa's relative-position index for the c2p and p2c gathers as an
**int64 `[heads, n, n]` tensor, twice per layer** (`Expand_2` and `Expand_3` before each
`GatherElements`). ONNX Runtime's WebGPU provider does not run int64 nodes by default. So these
24 tensors are computed on the CPU and uploaded to the GPU on every run: 384 MiB each, **9.3 GiB
per 2,048-token run**, growing with n² (0.6 GiB at 512 tokens, 2.3 GiB at 1,024).

Chrome keeps the shared memory of those upload staging buffers mapped in both the renderer and the
GPU process (5.4 GiB at the peak, 5.7 GiB afterwards). Its GPU process also holds destroyed
intermediates until the GPU has finished with them (4.7 GiB at the peak). The runtime's own bucket
pool adds about 2.1 GiB, and the weights 0.46 GiB. WebAssembly has none of this: everything stays
in one memory of about 2 GB.

### Accounting, `m0` (the reproduction of the 18.7 GB peak and 11.4 GB steady level)

| Part | At the peak, GiB | After the runs, GiB | How it was measured |
| --- | --- | --- | --- |
| Weights on the GPU | 0.46 | 0.46 | page: live GPU bytes after session creation |
| Runtime's live intermediates and bucket pool | 3.81 | 2.13 | page: live GPU peak (4.27) or after (2.59), minus weights |
| GPU process beyond live buffers (destroyed buffers not yet freed) | 4.70 | 0.22 | GPU process − shared − live |
| Shared renderer ↔ GPU process (upload staging) | 5.39 | 5.72 | GPU process + renderer + others − de-duplicated tree |
| Renderer private: WebAssembly memory (1.93) and the rest | 2.43 | 2.10 | renderer − shared |
| Browser, network and storage processes | 0.07 | 0.07 | footprint per process |
| **Total (tree footprint)** | **16.86** | **10.70** | |

Pile-up inside one run, by the runtime: none beyond its 3.8 GiB live peak, against 39.8 GiB if
nothing were freed. Buffers too large to pool (160 to 400 MiB) are destroyed by the runtime; their
memory sits in the GPU-process row until the GPU finishes with it.

**Not explained:** why Chrome keeps the staging shared memory after `destroy()` until the device
goes away (whether Dawn's mapped-memory cache, Metal or the shared-memory transfer is responsible
could not be told from outside), and about 0.2 GiB of rounding between sampling instants. The
mechanism names in the H4 rows are inferred from the process split and the page counters, not read
from Chrome's code.

## Mitigations, tested

All at up to 2,048 tokens with int8emb's labels. Tree footprint in GiB.

| Mitigation | How | Peak | Steady / after | 2,048-token window | Outputs vs Python |
| --- | --- | --- | --- | --- | --- |
| None (default `bucket`) | — | 17.29 | 8.13 / 11.54 | 4,791 ms | pass (2.7e-3) |
| `storageBufferCacheMode: "lazyRelease"` | public option | 15.20 | 9.92 after | 3,987–5,148 ms | not run (memory alone did not justify it) |
| `storageBufferCacheMode: "simple"` | public option | 18.47 | 16.94 after | 3,265–4,332 ms | not run |
| `storageBufferCacheMode: "disabled"` | public option | **fails**: `[Buffer] used in submit while destroyed` on the first run (`m1`, `g1`) | | | |
| `session.release()` and create again before each window over 1,024 tokens | public API | 13.99 | 8.62 after | 4,320–4,750 ms, plus about 2 s per create | not run |
| `maxNumPendingDispatches: 1` | **patched runtime copy** | 14.99 | 13.77 after | 3,638–4,411 ms | not run |
| **Graph change: flat Gather (`int8embgather`)** | `bench/rca_graph.py`, new file and manifest entry | **9.77** | 5.24 / 4.63 | **2,652 ms** | pass (2.7e-3; exact against int8emb in Python, max diff 0.0 on 30 windows) |
| `enableInt64` passed to the provider | **patched runtime copy** (one added line in `ort.webgpu.mjs`) | 6.27 | 4.76 / 4.77 | 3,254 ms | pass |
| **Flat Gather + `enableInt64`** | graph change + patched copy | **5.89** | 4.37 / 4.50 | 2,873 ms | pass |
| Window cap, default file | windows of at most ~616 tokens stay under 4 GiB | 3.63 at 616; 4.86 at 850; 4.75 at 1,197 | | 345 ms at 616 | |
| Window cap, flat Gather + `enableInt64` | | 3.80 at 1,197 | | 1,001 ms at 1,197 | |
| Long windows on WebAssembly 4 threads | existing backend | 2.4 (int8emb, followup) / 2.14 (flat Gather) | ~2.0 | 4,451 ms (int8emb) / **5,985 ms (flat Gather)** | pass |

What each costs:
- The **flat Gather** is a graph rewrite, 24 nodes, exact. It changes nothing in TypeScript.
  It halves the WebGPU peak and almost halves the time on WebGPU. It is about a third **slower** on
  WebAssembly at 2,048 tokens (5,985 against 4,451 ms per window), so the product would ship two
  files or choose by backend.
- **`enableInt64`** needs a public option that 1.31.1 does not pass from JavaScript. Without one,
  shipping it would mean a patched runtime, which this round did not do. It is slower on short
  windows (376 ms at 303 tokens, against 187).
- A **window cap** works with no change but means about 3.9 windows per page instead of 1.1.
- Releasing the session between windows lowers the peak only to 13.99 GiB, because the peak is
  inside one run, and it adds about 2 s per create.

## What is not determined

- Chrome's internal reason for keeping the staging shared memory after `destroy()` (5.7 GiB in
  `m0`).
- Whether a future ONNX Runtime Web exposes `enableInt64` publicly.
- Why `disabled` mode fails. It looks like a runtime bug: a buffer destroyed before its submit.
- The liveness peak in `rca_shapes.py` is a lower bound: it does not follow views, and it walks the
  exported graph, not the runtime's optimised one.
- Nothing here was measured on a machine other than this one.
