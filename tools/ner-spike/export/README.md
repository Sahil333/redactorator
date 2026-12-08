# export: GLiNER2-PII as one ONNX graph

B2 and B4 of the spike plan. Our own export of the authors' weights (revision
`1cb41660…`), written from the installed `gliner2` 2.2.0 source; no third-party
export was used or fetched. Run everything from `tools/ner-spike`.

| File | What |
| --- | --- |
| `gliner_onnx.py` | The graph (`SpanGraph`), the feed built from the library's own collation (`graph_feed`), and `OnnxExtractor`, the library's extraction API with ONNX Runtime doing the tensor work |
| `export.py` | Writes the fp32, fp16 and 8-bit files and `manifest.json` |
| `compare.py` | Parity: PyTorch (CPU, fp32) against each file |
| `prepare_bench.py` | Graph inputs and Python ONNX Runtime outputs for the browser bench |
| `memory.py` | Python-side resident memory per precision |
| `sample_windows.py` | 16 made-up windows, used until the harness writes the real ones |
| `ts-work-list.md` | B4: the TypeScript the product would need; part 2: what a port must match, its parity test, what not to port |
| `variants.py` | Smaller and mixed-precision files (see "Smaller files and memory") |
| `bench_summary.py`, `accuracy_diff.py` | Tables from bench runs and harness runs |
| `reference_dump.py` | Stage-by-stage reference for a port: words and offsets, subword ids, index tensors, logits, final spans, for any texts |
| `PACKAGES.md` | Packages added (none) |

The harness adapter is `harness/adapters/gliner2_pii_onnx.py`.

## Commands

```
uv run python -m export.export                      # fp32, fp16, int8 + manifest (about 1 min)
uv run python -m export.sample_windows              # sample windows, until the real ones exist
W=~/redactorator-data/phase-6/runs/windows/*.jsonl  # the harness's windows, once written
uv run python -m export.compare $W --labels small
uv run python -m export.compare $W --labels trained42
uv run python -m export.compare $W --labels small --max-width 12
uv run python -m export.prepare_bench $W -n 40      # both label sets, all three files
uv run python -m export.memory $W -n 20
uv run python -m harness.run --adapter gliner2_pii_onnx --option file=fp16 --option labels=trained42 --windows <name>
```

`compare.py` writes `runs/export-parity/parity-<labels>-w<width>.json`; `--limit N`
takes the first N windows. On the real window set, the PyTorch side is the slow
part (one encoder run per window and label set).

## The graph

One graph, `ai.onnx` opset 17, no operator outside the default domain (the
int8 file adds `MatMulInteger`, `DynamicQuantizeLinear`, `DequantizeLinear`,
all default domain). Exported with the TorchScript exporter
(`torch.onnx.export(dynamo=False)`; the dynamo exporter needs `onnxscript`,
which is not installed and was not needed).

Inputs, all int64; every axis named below is dynamic:

| Name | Shape | Value |
| --- | --- | --- |
| `input_ids` | [batch, tokens] | subword ids, padded with 0 |
| `attention_mask` | [batch, tokens] | 1 on real subwords |
| `word_index` | [batch, words] | position of each text word's first subword, padded with 0 |
| `word_count` | [batch] | words per row |
| `label_index` | [batch, labels] | position of each `[E]` marker; **the labels are input, and their count is dynamic** |
| `prompt_index` | [batch] | position of the `[P]` marker |
| `span_widths` | [widths] | `0..max_width-1`; 8 as trained, 12 to try longer spans; no file change |

Outputs, float32 in every file (the fp16 file keeps its inputs and outputs in fp32 types):
`span_logits` [batch, labels, words, widths], raw logits, `-inf` where
`start + width >= word_count`; `count_logits` [batch, 20]. If the argmax of
`count_logits` is 0 the library returns no entity at all for that row; the
decoder must keep that gate. The probability is `sigmoid(span_logits)`,
compared with the threshold by `>=`.

Changes needed to export: none to the library. `SpanGraph` calls the library's
own modules (encoder, `count_pred`, `count_embed`, `SpanMarkerV0`'s layers)
with three rewrites that give the same numbers: (1) only the count-embedding's
first GRU step is run, because the library keeps only instance 0 for entities
and that step does not depend on the predicted count; (2) span ends are
gathered with `span_widths` instead of `pad` + `unfold`, so the width is an
input; (3) the batch dimension replaces the library's per-row Python loop.
The checks are in the parity numbers below.

## Files

In `~/redactorator-data/phase-6/models/onnx/`, with `manifest.json` (bytes,
SHA-256, opsets, every operator, how made). None uses external data; all are
single files under 2 GB.

| Precision | File | Bytes | SHA-256 |
| --- | --- | --- | --- |
| fp32 | `gliner2-pii.fp32.onnx` | 1,224,528,606 | `26fe49a5…a994a3` |
| fp16 | `gliner2-pii.fp16.onnx` | 613,072,419 | `5e36b291…01dd8e` |
| 8-bit | `gliner2-pii.int8.onnx` | 379,676,260 | `8814a112…aa67` |

fp16: `onnxruntime.transformers.float16.convert_float_to_float16(keep_io_types=True)`.
8-bit: `onnxruntime.quantization.quantize_dynamic(weight_type=QInt8)`, per tensor.
Per channel was tried (`export.py --only int8pc`; the 1-D `/MatMul_4`, queries
times the final bias, has to be left out or ONNX Runtime rejects its zero
point) and was no closer, so it was dropped. Two diagnostics, not kept:
leaving the head in fp32, or leaving the embedding table unquantised, did not
help either; the loss is in the quantised encoder matrix products.

## Parity on the 16 sample windows (made-up text)

PyTorch CPU fp32 against ONNX Runtime CPU. Span probabilities over every valid
span of every label; decoded spans compared as (start, end, label).
`windows differing` is out of 16.

| Labels, width | File | max abs diff | mean abs diff | 0.3: differ / added / lost | 0.5 | 0.7 |
| --- | --- | --- | --- | --- | --- | --- |
| small, 8 | fp32 | 1.5e-5 | 9.4e-9 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| small, 8 | fp16 | 2.6e-3 | 2.5e-6 | 0 / 0 / 0 | 1 / 1 / 0 | 0 / 0 / 0 |
| small, 8 | int8 | 0.901 | 1.5e-3 | 12 / 39 / 14 | 10 / 23 / 20 | 10 / 11 / 14 |
| trained42, 8 | fp32 | 1.2e-5 | 3.6e-9 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| trained42, 8 | fp16 | 4.7e-3 | 9.6e-7 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| trained42, 8 | int8 | 0.962 | 6.5e-4 | 12 / 50 / 73 | 12 / 28 / 84 | 13 / 7 / 82 |
| small, 12 | fp32 | 3.8e-5 | 8.0e-9 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| small, 12 | fp16 | 2.6e-3 | 1.9e-6 | 0 / 0 / 0 | 1 / 1 / 0 | 0 / 0 / 0 |

The count head agreed on every window for every file. **fp16 is the smallest
file that stays close**: largest probability change 0.0047, and one span in
one window flipped, at 0.5 only (a span whose PyTorch score sat just under
0.5). **int8 is not close**: it changes the decoded spans in most windows.
These numbers are from 16 made-up windows; rerun on the real windows.

## Memory, Python side

This machine only; other agents were running. Fresh process each, 16 sample
windows (all there are), labels `small`, batch 1, psutil RSS polled every 5 ms;
`ru_maxrss` is the kernel's peak, which includes loading.

| Run | RSS after load | Peak RSS running | ru_maxrss |
| --- | --- | --- | --- |
| PyTorch | 1,383 MB | 1,455 MB | 2,554 MB |
| ONNX fp32 | 2,112 MB | 2,123 MB | 2,418 MB |
| ONNX fp16 | 2,053 MB | 2,055 MB | 2,055 MB |
| ONNX int8 | 1,555 MB | 1,572 MB | 1,572 MB |

The fp16 file is half the fp32 file on disk but not in memory under the CPU
provider; why was not examined.

## Bench inputs

`prepare_bench.py` writes, under `~/redactorator-data/phase-6/runs/bench-inputs/`,
one folder per label set (`small/`, `trained42/`), the same windows in each:

- `inputs.bin`: every window's graph inputs, raw, little-endian, back to back.
- `outputs.<precision>.bin`: Python ONNX Runtime's outputs (CPU provider) for
  the same inputs, per file (`fp32`, `fp16`, `int8`).
- `index.json`: top level `labels`, `max_width`, `input_order`, `output_order`,
  `files` (precision to ONNX file name in `models/onnx/`), `prompt_tokens`, and
  `windows`, a list of:

```
{"id": 0, "doc": "...", "page": 0, "window": 14,
 "tokens": 42, "prompt_tokens": 39, "text_tokens": 3, "words": 2, "labels": 9,
 "inputs":  {"input_ids": {"dtype": "int64", "shape": [1, 42], "offset": 0, "bytes": 336}, ...},
 "outputs": {"fp32": {"span_logits": {"dtype": "float32", "shape": [1, 9, 2, 8], "offset": 0, "bytes": 576},
                      "count_logits": {...}}, "fp16": {...}, "int8": {...}}}
```

`offset` and `bytes` are into `inputs.bin` for inputs and into
`outputs.<precision>.bin` for that precision's outputs. dtypes are `int64`
(read as `BigInt64Array`, give ONNX Runtime Web `int64` tensors) and
`float32`. Every row has batch 1. `tokens` is the sequence length the encoder
sees, prompt included; `span_widths` is `0..7`. To compare, take
`span_logits` where the reference is finite (the `-inf` cells must be `-inf`
in both), apply sigmoid, and compare probabilities; compare the argmax of
`count_logits`.

Prompt cost (tokens before the first text token, `[SEP_TEXT]` included; no
`[CLS]` or `[SEP]` is added): **small 39, trained42 184**. Windows are picked
by `pick`: sorted by text token count, evenly spaced from shortest to longest.
On the sample windows the totals run 42 to 254 tokens (small) and 187 to 399
(trained42); the real windows will be longer.

## Smaller files and memory in the tab (2026-12-08)

The aim: lower Chrome's memory while keeping the browser's outputs right on WebGPU
and WebAssembly. Full table and plain statement:
`~/redactorator-data/phase-6/runs/smaller-files/summary.md`. This machine only.

```
uv run python -m export.variants --only fp16emb,int8emb   # also fp16w, int8w, fp16mix, fp16mixln, fp16head
uv run python -m export.prepare_bench $W -n 40 --files fp32,fp16,fp16w,int8w,fp16emb,int8emb --out ~/redactorator-data/phase-6/runs/bench-inputs-smaller
node tools/ner-spike/bench/run.mjs --all --precisions fp16emb,int8emb --backends webgpu,wasm-N --windows 40 --repeats 2 \
     --no-hog --no-throttle --inputs ~/redactorator-data/phase-6/runs/bench-inputs-smaller \
     [--session-options '{"extra":{"session":{"disable_prepacking":"1"}}}']
uv run python -m export.bench_summary ~/redactorator-data/phase-6/runs/bench/<run>...   # footprint, check, time
uv run python -m export.accuracy_diff gliner2-pii-trained42 gliner2-pii-onnx-int8emb-trained42
```

**Result.** The word-embedding table is 192 M of the 307 M parameters. Storing
only that table narrow, and widening just the rows a window gathers, cuts memory
without any operator computing in reduced precision:

- `int8emb` (table int8, one scale per row; 649 MB): right on WebGPU and on
  WebAssembly. WebAssembly 4 threads: load peak about 2.6 GB and about 2.0 GB
  running; with `session.disable_prepacking` about 2.4 GB and 1.75 GB. fp32 is
  4.55 GB and 3.35 GB. WebGPU: about 2.5 GB and 2.7 GB; fp32 is 6.9 GB and 6.5 GB.
  Speed is the same as fp32. Cost on 888 windows: largest probability change 0.15;
  at 0.5, 59 spans added and 53 lost out of 8,634. Person and address recall and
  precision are unchanged to 0.003. The largest change in any kind at any
  threshold is 0.019.
- `fp16emb` (table fp16; 840 MB): right everywhere and no span changed at 0.5
  (largest probability change 0.0012). WebAssembly about 3.1 GB and 2.3-2.4 GB;
  WebGPU about 3.9 GB and 4.5 GB.

**Why the fp16 file is wrong on WebGPU: narrowed down, not fully determined.**
Three variants of the float16 conversion were run on WebGPU (42 labels, 10
windows), and each was still about 12 to 13 logits off the same file in Python,
like plain fp16:
- DeBERTa's relative-position bucket chain (the shape-only subgraph) kept in fp32;
- that chain plus every LayerNormalization kept in fp32;
- that chain plus everything outside the encoder (gathers, count head, span scorer) kept in fp32.

So the error comes from the encoder's own float16 arithmetic, outside
LayerNorm. The likeliest place is the matrix products and attention, but that is
untested.

The CPU provider is not a fair comparison. The fp16 file takes about 2 GB of
resident memory in Python's ORT on CPU, the same as fp32, which suggests it
widens the weights to fp32 there; this was not confirmed. One fp32 encoder
activation reaches 179 (layer 1, input to the output LayerNorm), and its row
sum of squares, about 78,000, is above float16's largest value (65,504). That
would matter only if LayerNorm accumulated in float16, and keeping LayerNorm in
fp32 did not help. The three localisation files were deleted; `manifest.json`
records them under `tried_and_dropped`.

**Narrow storage with fp32 compute (candidates A and C).**
- `fp16w` (every weight stored fp16, with a Cast after each): ONNX Runtime
  widens them at load. WebGPU memory equals fp32 (about 6.7 GB running).
  WebAssembly drops only to 2.9 GB running. Right everywhere, 4 spans changed at
  0.5 on 888 windows.
- `int8w` (MatMul/Gemm/Gather weights int8 per channel, with DequantizeLinear):
  wrong against Python on both backends. The browser's outputs are the same on
  both backends; Python's differ from them. In Python it is 5.9 logits off fp32
  even with graph optimisation off, so int8 weight rounding is too lossy for this
  encoder. Its accuracy was not run.

**Memory options, checked in the installed sources and then measured.**
- `session.disable_prepacking` (passed through `sessionOptions.extra`) lowered
  the running level by about 260 MB for int8emb and 110 MB for fp16emb, and not
  at all for fp32.
- `enableCpuMemArena: false` changed nothing beyond the noise.
- ORT format (`onnxruntime.tools.convert_onnx_models_to_ort`, Fixed, arm) with
  optimisation off in the browser gave no clear gain: 2.25 GB load and 1.8 GB
  running against 2.4 GB and 1.75 GB.
- `onnxruntime-web` always sets `session.use_ort_model_bytes_directly=1`
  (`lib/wasm/session-options.ts`, `appendDefaultOptions`). It always frees its
  copy of the model bytes after creating the session (`lib/wasm/wasm-core-impl.ts`,
  `createSession`, `finally { wasm._free(modelDataOffset) }`). So
  `use_ort_model_bytes_for_initializers` would leave the weights pointing into
  freed memory. It was not tried.
- For WebGPU, I found no option that avoids a weight copy in the WebAssembly
  heap. Not determined.

Bench change: `bench/run.mjs` takes `--session-options '<json>'`, and
`bench/page/bench.mjs` `load()` merges those options into
`InferenceSession.create`'s options. Nothing else in `bench/` or `harness/` was
touched.
