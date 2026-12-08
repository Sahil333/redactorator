# WebGPU memory RCA: tables

int8emb (and the int8embgather variant), label set trained42org, WebGPU, ONNX Runtime Web 1.31.1 (`ort.webgpu.min.mjs`: the native WebGPU execution provider, not JSEP). Each experiment in a fresh Chrome. See rca.md for the reading.

## 1. Tensor accounting (exported graph, Python shape inference; rca_shapes.py)

Bytes of every node output for the longest window of each size, 44 labels. 'All' is what a runtime that frees nothing until the end of a run would hold (outputs of Reshape/Squeeze/Unsqueeze/Identity counted apart, as they can alias their input). 'Eager peak' is the largest set alive at once in the stored node order (a lower bound: views are not followed).

| file | tokens | words | all intermediates GiB | views GiB | eager peak GiB | tensors > 160 MiB | their GiB | int64 GiB | per layer GiB | weights GiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| int8emb | 512 | 217 | 3.68 | 0.59 | 0.08 | 0 | 0.00 | 0.60 | 0.29-0.30 | 0.60 |
| int8emb | 1024 | 529 | 11.43 | 1.63 | 0.27 | 0 | 0.00 | 2.39 | 0.91-0.96 | 0.60 |
| int8emb | 2048 | 1097 | 39.80 | 5.44 | 1.02 | 156 | 33.75 | 9.54 | 3.22-3.41 | 0.60 |
| int8embgather | 512 | 217 | 3.16 | 1.25 | 0.05 | 0 | 0.00 | 0.18 | 0.25-0.26 | 0.60 |
| int8embgather | 1024 | 529 | 9.37 | 3.70 | 0.20 | 0 | 0.00 | 0.70 | 0.74-0.79 | 0.60 |
| int8embgather | 2048 | 1097 | 31.55 | 12.57 | 0.79 | 132 | 24.75 | 2.79 | 2.53-2.72 | 0.60 |

Largest tensors at 2,048 tokens (int8emb):

| MiB | type | shape | op | node |
| --- | --- | --- | --- | --- |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.0/attention/self/Expand_2 |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.0/attention/self/Expand_3 |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.1/attention/self/Expand_2 |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.1/attention/self/Expand_3 |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.2/attention/self/Expand_2 |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.2/attention/self/Expand_3 |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.3/attention/self/Expand_2 |
| 384 | INT64 | [12,2048,2048] | Expand | /encoder/encoder/layer.3/attention/self/Expand_3 |

## 2-4. Experiments

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Outside: macOS footprint of Chrome's process tree sampled every 200 ms (GPU process and renderer apart). Page: GPU buffers counted by wrapping createBuffer/destroy (page/gpu-instrument.mjs). Weights: live GPU bytes after the session was created. Uploads: buffers made with mappedAtCreation during the runs (the runtime's CPU-to-GPU copies); downloads: mapAsync(READ). GiB unless marked.

| exp | what | runs (tokens:ms) | tree peak | GPU proc peak | renderer peak | tree after runs | tree at end | GPU live peak | GPU live after runs | weights on GPU | wasm memory | uploads during runs | downloads MiB | GPU bytes created in runs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| e1 | one 2,048-token window, run once | 2048:6650 | 13.44 | 10.77 | 6.01 | 10.09 | 7.54 | 2.53 | 1.40 | 0.46 | 1.85 | 76 (9293 MiB) | 37 | 47178 MiB |
| e2 | the 2,048-token window five times; then release; then close the page | 2048:4732 2048:4419 2048:4297 2048:6413 2048:5012 | 12.83 | 10.34 | 4.81 | 8.50 | 0.16 | 3.09 | 1.40 | 0.46 | 1.85 | 380 (46464 MiB) | 187 | 232019 MiB |
| e3 | ascending: 512, 1,024, 2,048 | 512:273 1024:1035 2048:6165 | 13.57 | 11.16 | 5.82 | 7.70 | 7.80 | 3.16 | 1.85 | 0.46 | 1.85 | 228 (12202 MiB) | 50 | 52578 MiB |
| e4 | descending: 2,048, 1,024, 512 | 2048:4588 1024:893 512:199 | 10.61 | 7.79 | 4.48 | 6.81 | 6.45 | 2.53 | 1.85 | 0.46 | 1.85 | 228 (12202 MiB) | 50 | 52578 MiB |
| e5 | 2,048 once, then 512 five times | 2048:4574 512:206 512:189 512:188 512:185 512:187 | 11.30 | 8.73 | 5.59 | 7.55 | 7.26 | 2.53 | 1.54 | 0.46 | 1.85 | 456 (12208 MiB) | 50 | 50242 MiB |
| m0 | mitigation baseline: default (storageBufferCacheMode bucket) | 303:187 616:371 721:477 850:662 965:859 1197:1389 1642:2399 2048:6047 2048:6270 2048:4866 | 16.86 | 14.36 | 7.82 | 10.70 | 10.61 | 4.27 | 2.59 | 0.46 | 1.93 | 760 (42905 MiB) | 175 | 176735 MiB |
| m1 | storageBufferCacheMode disabled | 303:ERR | 2.83 | 0.83 | 2.39 | - | 2.39 | 0.49 | 0.46 | 0.46 | 1.54 | 76 (205 MiB) | 1 | 1643 MiB |
| m2 | storageBufferCacheMode lazyRelease | 303:170 616:412 721:509 850:674 965:850 1197:1385 1642:2350 2048:5148 2048:4275 2048:3987 | 15.20 | 12.91 | 8.67 | 9.92 | 9.26 | 2.20 | 0.46 | 0.46 | 1.93 | 760 (42905 MiB) | 175 | 238166 MiB |
| m3 | storageBufferCacheMode simple | 303:165 616:361 721:473 850:614 965:845 1197:1478 1642:3155 2048:4332 2048:3474 2048:3265 | 18.47 | 16.09 | 7.55 | 16.94 | 16.87 | 9.48 | 9.11 | 0.46 | 1.85 | 760 (42905 MiB) | 175 | 51938 MiB |
| g0 | graph change: int8embgather (flat Gather instead of expanded int64 index), default cache mode | 303:162 616:296 721:363 850:508 965:662 1197:1018 1642:1631 2048:2508 2048:2461 2048:2612 | 9.65 | 7.90 | 2.39 | 4.69 | 4.59 | 4.12 | 2.43 | 0.46 | 1.54 | 760 (3917 MiB) | 175 | 104015 MiB |
| g1 | int8embgather with storageBufferCacheMode disabled | 303:ERR | 2.94 | 0.85 | 2.39 | - | 2.41 | 0.48 | 0.46 | 0.46 | 1.54 | 76 (20 MiB) | 1 | 1273 MiB |
| p1 | PATCHED runtime copy (experiment only): enableInt64 passed to the WebGPU EP | 303:376 616:465 721:455 850:595 965:693 1197:1047 1642:1807 2048:3307 2048:3227 2048:3388 | 6.05 | 4.29 | 2.39 | 5.48 | 4.66 | 3.65 | 2.52 | 0.46 | 1.54 | 2440 (923 MiB) | 747 | 123739 MiB |
| m4 | session released and created again before each window over 1,024 tokens | 303:192 616:388 721:475 850:653 965:853 1197:1394 1642:2705 2048:4750 2048:4748 2048:4320 | 13.99 | 11.18 | 8.29 | 8.62 | 8.56 | 2.77 | 1.40 | 0.46 | 1.98 | 1768 (44783 MiB) | 175 | 184357 MiB |
| p2 | int8embgather + PATCHED runtime with enableInt64 (experiment only) | 303:620 616:396 721:432 850:591 965:687 1197:1033 1642:1569 2048:2855 2048:2864 2048:2886 | 5.95 | 4.18 | 2.39 | 4.63 | 4.57 | 3.49 | 2.36 | 0.46 | 1.54 | 2680 (923 MiB) | 747 | 90007 MiB |
| p3 | PATCHED runtime: maxNumPendingDispatches 1 (submit after every dispatch), int8emb | 303:201 616:375 721:481 850:642 965:833 1197:1282 1642:2206 2048:4411 2048:3638 2048:3862 | 14.99 | 12.38 | 9.64 | 13.77 | 12.18 | 3.12 | 1.80 | 0.46 | 1.85 | 760 (42905 MiB) | 175 | 161987 MiB |
| k616 | cap test, default: the 616-token window twice | 616:451 616:345 | 3.63 | 1.66 | 2.38 | 3.63 | 2.88 | 0.90 | 0.87 | 0.46 | 1.54 | 152 (1686 MiB) | 7 | 2112 MiB |
| k850 | cap test, default: the 850-token window twice | 850:744 850:653 | 4.86 | 2.87 | 2.37 | 4.19 | 2.96 | 1.16 | 0.88 | 0.46 | 1.54 | 152 (3208 MiB) | 14 | 10906 MiB |
| k1197 | cap test, default: the 1,197-token window twice | 1197:1471 1197:1328 | 4.75 | 2.83 | 2.40 | 4.40 | 3.83 | 2.05 | 1.68 | 0.46 | 1.54 | 152 (6356 MiB) | 26 | 16887 MiB |
| k1197gp | cap test, int8embgather + patched enableInt64: the 1,197-token window twice | 1197:1165 1197:1001 | 3.80 | 1.84 | 2.38 | 3.57 | 3.51 | 1.56 | 1.54 | 0.46 | 1.54 | 536 (138 MiB) | 111 | 1394 MiB |

Peak live GPU bytes per run (MiB), from the marks before and after each run:

| exp | tokens:peak MiB |
| --- | --- |
| e1 | 2048:2588 |
| e2 |  |
| e3 | 512:757 1024:1427 2048:3235 |
| e4 | 2048:2588 1024:1933 512:1891 |
| e5 | 2048:2588 512:1574 512:1598 512:1598 512:1598 512:1598 |
| m0 | 303:621 616:967 721:1145 850:1638 965:1792 1197:2832 1642:3013 2048:4376 2048:4376 2048:4376 |
| m1 |  |
| m2 | 303:519 616:643 721:703 850:790 965:880 1197:1093 1642:1626 2048:2256 2048:2256 2048:2256 |
| m3 | 303:622 616:1006 721:1517 850:2198 965:3044 1197:4270 1642:6301 2048:9329 2048:9712 2048:9712 |
| g0 | 303:621 616:910 721:1046 850:1453 965:1664 1197:2672 1642:2744 2048:4216 2048:4216 2048:4216 |
| g1 |  |
| p1 | 303:602 616:859 721:1075 850:1418 965:1539 1197:2462 1642:2713 2048:3738 2048:3738 2048:3738 |
| m4 | 303:621 616:967 721:1145 850:1638 965:1792 1197:2832 1642:2036 2048:2588 2048:2588 2048:2588 |
| p2 | 303:602 616:817 721:977 850:1234 965:1411 1197:2302 1642:2323 2048:3578 2048:3578 2048:3578 |
| p3 | 303:549 616:756 721:862 850:1148 965:1293 1197:1899 1642:2310 2048:3192 2048:3192 2048:3192 |
| k616 | 616:889 616:923 |
| k850 | 850:1106 850:1193 |
| k1197 | 1197:1982 1197:2102 |
| k1197gp | 1197:1576 1197:1593 |

## Mitigations with the output check (rca-checks.sh)

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

run.mjs on the 8 prepared windows (303 to 2,048 tokens), first run plus 3 timed repeats each, outputs compared with Python ONNX Runtime's int8emb outputs (int8embgather is an exact rewrite of int8emb: Python max difference 0.0 on 30 windows). Footprint of the tree, GiB.

| run | backend | output check | span max abs diff | median of medians ms | 2,048-token window median ms | worst p90 ms | load peak | run peak | run steady | after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | webgpu | passed | 2.72e-3 | 858 | 4791 | 5107 | 2.73 | 17.29 | 8.13 | 11.54 |
| gather | webgpu | passed | 2.72e-3 | 614 | 2652 | 2813 | 2.49 | 9.77 | 5.24 | 4.63 |
| patched-int64 | webgpu | passed | 2.72e-3 | 691 | 3254 | 3263 | 2.48 | 6.27 | 4.76 | 4.77 |
| gather-patched-int64 | webgpu | passed | 2.72e-3 | 656 | 2873 | 2878 | 2.48 | 5.89 | 4.37 | 4.50 |
| gather-wasm4 | wasm-N | passed | 2.14e-3 | 2108 | 5985 | 5985 | 2.36 | 2.14 | 1.93 | 2.08 |
