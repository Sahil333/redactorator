# Smaller files and runtime memory: GLiNER2-PII ONNX, 2026-12-08

This machine only (Apple M3 Pro, 18 GB, Chrome 158, onnxruntime-web 1.31.1). Other agents shared the machine.
Footprint = macOS `footprint` summed over Chrome's process tree (bench/README.md). "Load peak" = max during fetch + create;
"running" = median during the timed runs. Footprint columns come from run `mem-fine` (labels `small`, 5 windows,
footprint every 300 ms, one fresh Chrome per row) unless marked. A repeat of the same configuration moved the load
peak by up to about 300 MB (int8emb WebAssembly: 2,378 / 2,585 / 2,678 MB in three runs); the running level moved
by under 100 MB.

"Right" = the browser's outputs match Python ONNX Runtime on the same file (bench check: -inf cells agree, same cells
above 0.3/0.5/0.7 in all 40 windows, same count argmax), both label sets. Browser against fp32 is that plus the
same-file Python against fp32 Python (column "vs fp32, 40 windows").

| file | MB on disk | WebGPU load peak | WebGPU running | WASM-4 load peak | WASM-4 running | right on WebGPU | right on WASM | vs fp32, 40 windows: max logit / cells flipped at 0.5 (42 labels) | ms/window WebGPU small / 42 | ms/window WASM-4 small / 42 | 888 windows: max prob change vs PyTorch | spans added / lost at 0.5 | person R / P at 0.5 | address R / P at 0.5 | largest change, any kind, any threshold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| fp32 | 1,224.5 | 6,931 | 6,492 | 4,553 | 3,353 | yes | yes | 0 | 105 / 163 | 417 / 628 | 0.0001 | 0 / 0 | 0.934 / 0.796 (PyTorch; fp32 spans identical) | 0.851 / 0.669 | 0 |
| fp16 (existing) | 613.1 | 3,436 | 3,513 | 2,551 | 1,965 | **no** (logits off up to 49) | small yes; 42 labels 1 cell in 40 windows | 0.81 / 2 | 75 / 123 | 523 / 738 | 0.0158 | 8 / 14 | 0.934 / 0.796 | 0.851 / 0.671 | -0.005 |
| int8 dynamic (existing) | 379.7 | 1,567* | 2,464* | 1,629* | 1,249* | **no** | **no** | (not computed) | 467 / 707 | 412 / 615 | 0.999 | 640 / 5,862 | 0.634 / 0.722 | 0.710 / 0.899 | +0.817 |
| **int8emb** (embedding table int8 per row, rest fp32) | 649.3 | 2,525 | 2,713 | 2,585 | 2,012 | yes | yes | 12.5 / 4 | 104 / 167 | 412 / 618 | 0.148 | 59 / 53 | 0.934 / 0.797 | 0.851 / 0.667 | +0.019 (bank-account recall at 0.2) |
| int8emb + `disable_prepacking` | 649.3 | - | - | 2,403 | 1,752 | - | yes | same | - | 220† (5 windows) | same | same | same | same | same |
| int8emb, ORT format, optimisation off, `disable_prepacking` | 685.7 | - | - | 2,248 | 1,795 | - | yes | same file family | - | 238† | not run | | | | |
| **fp16emb** (embedding table fp16, rest fp32) | 840.4 | 3,939 | 4,455 | 3,093 | 2,398 | yes | yes | 0.13 / 0 | 104 / 164 | 410 / 617 | 0.0012 | 0 / 0 | 0.934 / 0.796 | 0.851 / 0.669 | +0.001 |
| fp16emb + `disable_prepacking` | 840.4 | - | - | 3,090 | 2,288 | - | yes | same | - | 241† | same | same | same | same | same |
| fp32 + `disable_prepacking` | 1,224.5 | - | - | 4,546 | 3,350 | - | yes | 0 | - | 233† | | | | | |
| fp16w (A: all weights fp16 stored, fp32 compute) | 612.9 | 5,348‡ | 6,748‡ | 3,484‡ | 2,910‡ | yes | yes | 0.23 / 0 | 105 / 166 | 413 / 617 | 0.0043 | 2 / 2 | not run | | |
| int8w (C: MatMul/Gemm/Gather weights int8 per channel, fp32 compute) | 324.4 | 1,550‡ | 2,649‡ | (229, sampling missed it)‡ | 1,807‡ | **no** | **no** | 14.8 / 15 (Python) | 157 / 217 | 593 / 799 | 0.451 | 170 / 245 | not run | | |

\* from run `awake-2026-12-08` (40 windows, footprint every 1 s). ‡ from run `smaller-files` (40 windows, footprint every 1 s; the
load peak can be missed at that interval). † measured while Python runs were going; not a timing.
Times per window: median of per-window medians, 40 windows, 2 repeats (`smaller-files`) or 5 (`awake-2026-12-08` for fp32,
fp16, int8). The accuracy runs are the harness on all 888 windows, labels `trained42`, against `runs/gliner2-pii-trained42` (PyTorch).

## Plainly

- **Lowest peak with right outputs on WebAssembly:** int8emb with `disable_prepacking`: load peak about 2.4 GB, running
  about 1.75 GB (fp32: 4.55 / 3.35 GB; the existing fp16: 2.55 / 1.97 GB). Speed equal to fp32 (WebAssembly 4 threads,
  412 / 618 ms against 417 / 628). Cost: probabilities move by up to 0.15 against PyTorch; at 0.5 on 888 windows,
  59 spans added and 53 lost out of 8,634; person and address recall and precision unchanged to 0.003; the largest change
  in any kind at any threshold is 0.019.
- **Lowest peak with right outputs on WebGPU:** int8emb: load peak about 2.5 GB, running about 2.7 GB (fp32: 6.9 / 6.5 GB;
  the wrong fp16: 3.4 / 3.5 GB). Same speed as fp32 on WebGPU. Same accuracy cost as above.
- **If no accuracy loss is accepted:** fp16emb: right everywhere, 0 spans changed at 0.5 on 888 windows, largest score change
  0.0012; WebAssembly 3.1 / 2.3-2.4 GB, WebGPU 3.9 / 4.5 GB; speed equal to fp32.
