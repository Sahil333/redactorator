# Follow-up: int8emb, label set trained42org, windows of 512, 1,024 and 2,048 tokens

Sub-runs in this folder (each with its own results.json, tables.md and run.json): b512, b1024, b2048, b2048-wasm1, b2048-noprepack. Footprint sampled every 300 ms. Windows per size are spread from the shortest to the longest the size allows (export/prepare_bench.py `pick`).

Was the machine quiet (no `harness.` or `export.compare` process when each step started)?

```
2026-12-08 11:55:10 b512: waiting for: ~/redactorator/.claude/worktrees/phase-6-ner-spike-80c085/tools/ner-spike/.venv/bin/python3 -m harness.adapters.gliner2_pii_check --windows;uv run python -m;caffeinate -ims uv run;
2026-12-08 11:55:41 b512: quiet (no harness. or export.compare process)
2026-12-08 12:04:50 b1024: quiet (no harness. or export.compare process)
2026-12-08 12:12:10 b2048: quiet (no harness. or export.compare process)
2026-12-08 12:15:49 b2048-wasm1: quiet (no harness. or export.compare process)
2026-12-08 12:18:46 b2048-noprepack: quiet (no harness. or export.compare process)
2026-12-08 12:20:44 cycle: quiet (no harness. or export.compare process)
```

## Time per window and memory

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Times: per window, the median and 90th percentile of the timed repeats after its first run; below, the median of the windows' medians, the worst window's 90th percentile, and the longest window's median. Memory: macOS footprint of Chrome's whole process tree (de-duplicated), MB.

| tokens | backend | windows (tokens) | repeats | loaded | median of medians ms | worst p90 ms | longest window median ms | footprint baseline | load peak | run peak | run steady | output check |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 512 | WebGPU | 12 (239-512) | 5 | yes | 180 | 189 | 184 | 328 | 2604 | 3599 | 3372 | passed (span max abs 1.6e-3) |
| 512 | WASM 4 thr | 12 (239-512) | 5 | yes | 694 | 763 | 722 | 328 | 2632 | 2081 | 1985 | passed (span max abs 1.4e-3) |
| 512 | WASM 1 thr | 12 (239-512) | 5 | yes | 2472 | 2612 | 2545 | 326 | 2408 | 2106 | 2027 | passed (span max abs 1.4e-3) |
| 1024 | WebGPU | 10 (239-1024) | 4 | yes | 744 | 933 | 865 | 328 | 2826 | 8374 | 6374 | passed (span max abs 6.4e-3) |
| 1024 | WASM 4 thr | 10 (239-1024) | 4 | yes | 1483 | 2037 | 1718 | 330 | 2580 | 2037 | 1954 | passed (span max abs 1.4e-3) |
| 1024 | WASM 1 thr | 10 (239-1024) | 4 | yes | 4989 | 5977 | 5727 | 329 | 2409 | 2105 | 2068 | passed (span max abs 1.4e-3) |
| 2048 | WebGPU | 8 (303-2048) | 3 | yes | 832 | 4670 | 4560 | 327 | 2859 | 18727 | 11445 | passed (span max abs 2.7e-3) |
| 2048 | WASM 4 thr | 8 (303-2048) | 3 | yes | 1511 | 4456 | 4451 | 328 | 2419 | 2376 | 1970 | passed (span max abs 2.1e-3) |
| 2048 | WASM 1 thr | 8 (303-2048) | 2 | yes | 5368 | 14494 | 14464 | 329 | 2410 | 2474 | 2041 | passed (span max abs 2.1e-3) |
| 2048 | WASM 4 thr (disable_prepacking) | 8 (303-2048) | 3 | yes | 1559 | 4575 | 4563 | 330 | 2411 | 2171 | 1763 | passed (span max abs 1.8e-3) |

## Per window

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

| tokens budget | backend | window tokens | first run ms | median ms | p90 ms |
| --- | --- | --- | --- | --- | --- |
| 512 | WebGPU | 239 | 456 | 71.3 | 71.9 |
| 512 | WebGPU | 345 | 119 | 115 | 116 |
| 512 | WebGPU | 386 | 132 | 130 | 130 |
| 512 | WebGPU | 455 | 167 | 163 | 165 |
| 512 | WebGPU | 479 | 178 | 173 | 176 |
| 512 | WebGPU | 492 | 179 | 177 | 178 |
| 512 | WebGPU | 500 | 181 | 180 | 181 |
| 512 | WebGPU | 505 | 197 | 184 | 185 |
| 512 | WebGPU | 508 | 182 | 183 | 184 |
| 512 | WebGPU | 510 | 187 | 186 | 189 |
| 512 | WebGPU | 511 | 187 | 186 | 187 |
| 512 | WebGPU | 512 | 183 | 184 | 185 |
| 512 | WASM 4 thr | 239 | 376 | 306 | 314 |
| 512 | WASM 4 thr | 345 | 465 | 452 | 457 |
| 512 | WASM 4 thr | 386 | 512 | 523 | 527 |
| 512 | WASM 4 thr | 455 | 611 | 618 | 635 |
| 512 | WASM 4 thr | 479 | 648 | 662 | 693 |
| 512 | WASM 4 thr | 492 | 680 | 680 | 685 |
| 512 | WASM 4 thr | 500 | 688 | 694 | 763 |
| 512 | WASM 4 thr | 505 | 682 | 707 | 733 |
| 512 | WASM 4 thr | 508 | 702 | 708 | 729 |
| 512 | WASM 4 thr | 510 | 730 | 729 | 749 |
| 512 | WASM 4 thr | 511 | 728 | 724 | 742 |
| 512 | WASM 4 thr | 512 | 719 | 722 | 738 |
| 512 | WASM 1 thr | 239 | 1108 | 1064 | 1066 |
| 512 | WASM 1 thr | 345 | 1607 | 1626 | 1639 |
| 512 | WASM 1 thr | 386 | 1816 | 1824 | 1846 |
| 512 | WASM 1 thr | 455 | 2185 | 2186 | 2188 |
| 512 | WASM 1 thr | 479 | 2336 | 2339 | 2348 |
| 512 | WASM 1 thr | 492 | 2378 | 2417 | 2442 |
| 512 | WASM 1 thr | 500 | 2458 | 2472 | 2493 |
| 512 | WASM 1 thr | 505 | 2448 | 2482 | 2568 |
| 512 | WASM 1 thr | 508 | 2465 | 2477 | 2492 |
| 512 | WASM 1 thr | 510 | 2501 | 2505 | 2511 |
| 512 | WASM 1 thr | 511 | 2510 | 2505 | 2530 |
| 512 | WASM 1 thr | 512 | 2504 | 2545 | 2612 |
| 1024 | WebGPU | 239 | 144 | 71.8 | 74.3 |
| 1024 | WebGPU | 446 | 170 | 160 | 162 |
| 1024 | WebGPU | 581 | 243 | 235 | 237 |
| 1024 | WebGPU | 707 | 474 | 488 | 494 |
| 1024 | WebGPU | 827 | 673 | 593 | 597 |
| 1024 | WebGPU | 924 | 909 | 744 | 753 |
| 1024 | WebGPU | 985 | 861 | 873 | 888 |
| 1024 | WebGPU | 1014 | 976 | 877 | 905 |
| 1024 | WebGPU | 1021 | 936 | 869 | 933 |
| 1024 | WebGPU | 1024 | 861 | 865 | 866 |
| 1024 | WASM 4 thr | 239 | 382 | 306 | 336 |
| 1024 | WASM 4 thr | 446 | 625 | 620 | 641 |
| 1024 | WASM 4 thr | 581 | 864 | 852 | 865 |
| 1024 | WASM 4 thr | 707 | 1125 | 1079 | 1178 |
| 1024 | WASM 4 thr | 827 | 1382 | 1438 | 1491 |
| 1024 | WASM 4 thr | 924 | 1489 | 1483 | 1760 |
| 1024 | WASM 4 thr | 985 | 1546 | 1542 | 1555 |
| 1024 | WASM 4 thr | 1014 | 1641 | 1623 | 2037 |
| 1024 | WASM 4 thr | 1021 | 1647 | 1653 | 1783 |
| 1024 | WASM 4 thr | 1024 | 1733 | 1718 | 1778 |
| 1024 | WASM 1 thr | 239 | 1113 | 1065 | 1066 |
| 1024 | WASM 1 thr | 446 | 2166 | 2195 | 2254 |
| 1024 | WASM 1 thr | 581 | 2992 | 2919 | 3009 |
| 1024 | WASM 1 thr | 707 | 3828 | 3678 | 3752 |
| 1024 | WASM 1 thr | 827 | 4447 | 4441 | 4448 |
| 1024 | WASM 1 thr | 924 | 5021 | 4989 | 5018 |
| 1024 | WASM 1 thr | 985 | 5398 | 5389 | 5397 |
| 1024 | WASM 1 thr | 1014 | 5641 | 5675 | 5932 |
| 1024 | WASM 1 thr | 1021 | 5671 | 5767 | 5977 |
| 1024 | WASM 1 thr | 1024 | 5718 | 5727 | 5902 |
| 2048 | WebGPU | 303 | 169 | 96.1 | 97.2 |
| 2048 | WebGPU | 616 | 361 | 341 | 346 |
| 2048 | WebGPU | 721 | 473 | 456 | 460 |
| 2048 | WebGPU | 850 | 703 | 662 | 666 |
| 2048 | WebGPU | 965 | 839 | 832 | 843 |
| 2048 | WebGPU | 1197 | 1775 | 1355 | 1366 |
| 2048 | WebGPU | 1642 | 2632 | 2179 | 2192 |
| 2048 | WebGPU | 2048 | 6093 | 4560 | 4670 |
| 2048 | WASM 4 thr | 303 | 570 | 382 | 386 |
| 2048 | WASM 4 thr | 616 | 906 | 888 | 928 |
| 2048 | WASM 4 thr | 721 | 1065 | 1053 | 1056 |
| 2048 | WASM 4 thr | 850 | 1300 | 1287 | 1292 |
| 2048 | WASM 4 thr | 965 | 1580 | 1511 | 1512 |
| 2048 | WASM 4 thr | 1197 | 1999 | 1999 | 2032 |
| 2048 | WASM 4 thr | 1642 | 3039 | 3058 | 3088 |
| 2048 | WASM 4 thr | 2048 | 4623 | 4451 | 4456 |
| 2048 | WASM 1 thr | 303 | 1430 | 1382 | 1392 |
| 2048 | WASM 1 thr | 616 | 3118 | 3135 | 3156 |
| 2048 | WASM 1 thr | 721 | 3765 | 3762 | 3784 |
| 2048 | WASM 1 thr | 850 | 4591 | 4590 | 4598 |
| 2048 | WASM 1 thr | 965 | 5371 | 5368 | 5370 |
| 2048 | WASM 1 thr | 1197 | 7048 | 7050 | 7055 |
| 2048 | WASM 1 thr | 1642 | 10602 | 10557 | 10567 |
| 2048 | WASM 1 thr | 2048 | 14466 | 14464 | 14494 |
| 2048 | WASM 4 thr (disable_prepacking) | 303 | 446 | 389 | 402 |
| 2048 | WASM 4 thr (disable_prepacking) | 616 | 899 | 897 | 905 |
| 2048 | WASM 4 thr (disable_prepacking) | 721 | 1103 | 1080 | 1084 |
| 2048 | WASM 4 thr (disable_prepacking) | 850 | 1334 | 1327 | 1331 |
| 2048 | WASM 4 thr (disable_prepacking) | 965 | 1546 | 1559 | 1563 |
| 2048 | WASM 4 thr (disable_prepacking) | 1197 | 2313 | 2105 | 2134 |
| 2048 | WASM 4 thr (disable_prepacking) | 1642 | 3214 | 3180 | 3198 |
| 2048 | WASM 4 thr (disable_prepacking) | 2048 | 4496 | 4563 | 4575 |

## Beside a 300 MB stand-in worker (512-token inputs)

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

A Web Worker allocates and touches 300 MB before the model loads: a stand-in for the app's PDF worker holding a large document, not the app.

| backend | stand-in ok | loaded | run ok | median ms | footprint load peak | footprint run peak | crashed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WebGPU | yes | yes | yes | 129 | 2993 | 3649 | no |
| WASM 4 thr | yes | yes | yes | 492 | 2905 | 2336 | no |
| WASM 1 thr | yes | yes | yes | 1818 | 2884 | 2413 | no |

## Projection for 100 pages of the first set at each size (projected from measured numbers, not measured)

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

### 512 tokens

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Windows files: ~/redactorator-data/phase-6/runs/windows/gliner2-pii-trained42org-b512.jsonl: 806 windows over 207 pages, so **3.89 windows per page** (the figure used), mean 274 text tokens per window. Bench results: ~/redactorator-data/phase-6/runs/bench/followup-2048/b512/results.json (b512).

| precision | backend | label set | prompt tokens | fit ms = a + b x tokens | r2 | projected s / 100 pages (line) | quadratic fit r2 | projected s / 100 pages (quadratic) | fitted token range | windows outside fitted range |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| int8emb | webgpu | trained42org | 188 | -30.3 + 0.422 x t | 0.998 | 64.1 | 0.998 | 64.1 | 239-512 | 0 of 806 |
| int8emb | wasm-N (4 thr) | trained42org | 188 | -70.3 + 1.537 x t | 0.996 | 249.4 | 0.998 | 249.0 | 239-512 | 0 of 806 |
| int8emb | wasm-1 (1 thr) | trained42org | 188 | -226.5 + 5.358 x t | 0.999 | 876.3 | 0.999 | 875.8 | 239-512 | 0 of 806 |

Windows outside the fitted token range are priced by extending the fit. The attention cost grows faster than linearly with length, so the straight line under-prices long windows; the quadratic fit is given beside it.

### 1024 tokens

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Windows files: ~/redactorator-data/phase-6/runs/windows/gliner2-pii-trained42org-b1024.jsonl: 328 windows over 207 pages, so **1.58 windows per page** (the figure used), mean 604 text tokens per window. Bench results: ~/redactorator-data/phase-6/runs/bench/followup-2048/b1024/results.json (b1024).

| precision | backend | label set | prompt tokens | fit ms = a + b x tokens | r2 | projected s / 100 pages (line) | quadratic fit r2 | projected s / 100 pages (quadratic) | fitted token range | windows outside fitted range |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| int8emb | webgpu | trained42org | 188 | -309.1 + 1.142 x t | 0.964 | 94.2 | 0.988 | 92.8 | 239-1024 | 0 of 328 |
| int8emb | wasm-N (4 thr) | trained42org | 188 | -141.3 + 1.767 x t | 0.989 | 199.3 | 0.989 | 199.2 | 239-1024 | 0 of 328 |
| int8emb | wasm-1 (1 thr) | trained42org | 188 | -480.7 + 6.006 x t | 0.998 | 677.1 | 0.999 | 675.1 | 239-1024 | 0 of 328 |

Windows outside the fitted token range are priced by extending the fit. The attention cost grows faster than linearly with length, so the straight line under-prices long windows; the quadratic fit is given beside it.

### 2048 tokens

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

Windows files: ~/redactorator-data/phase-6/runs/windows/gliner2-pii-trained42org-b2048.jsonl: 231 windows over 207 pages, so **1.12 windows per page** (the figure used), mean 839 text tokens per window. Bench results: ~/redactorator-data/phase-6/runs/bench/followup-2048/b2048/results.json,~/redactorator-data/phase-6/runs/bench/followup-2048/b2048-wasm1/results.json (b2048-wasm1).

| precision | backend | label set | prompt tokens | fit ms = a + b x tokens | r2 | projected s / 100 pages (line) | quadratic fit r2 | projected s / 100 pages (quadratic) | fitted token range | windows outside fitted range |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| int8emb | webgpu | trained42org | 188 | -1236.8 + 2.442 x t | 0.896 | 141.9 | 0.982 | 131.7 | 303-2048 | 0 of 231 |
| int8emb | wasm-N (4 thr) | trained42org | 188 | -583.6 + 2.313 x t | 0.980 | 200.0 | 0.999 | 195.6 | 303-2048 | 0 of 231 |
| int8emb | wasm-1 (1 thr) | trained42org | 188 | -1559.2 + 7.526 x t | 0.991 | 688.5 | 1.000 | 678.7 | 303-2048 | 0 of 231 |

Windows outside the fitted token range are priced by extending the fit. The attention cost grows faster than linearly with length, so the straight line under-prices long windows; the quadratic fit is given beside it.

### The three sizes side by side: projected seconds for 100 pages (quadratic fit; line in brackets)

| backend | 512 | 1,024 | 2,048 |
| --- | --- | --- | --- |
| webgpu | 64 (64), 3.89 windows/page | 93 (94), 1.58 windows/page | 132 (142), 1.12 windows/page |
| wasm-N | 249 (249), 3.89 windows/page | 199 (199), 1.58 windows/page | 196 (200), 1.12 windows/page |
| wasm-1 | 876 (876), 3.89 windows/page | 675 (677), 1.58 windows/page | 679 (689), 1.12 windows/page |

## Failures

_this machine only: Apple M3 Pro, 18 GB, Chrome 158.0.8127.108_

None.
