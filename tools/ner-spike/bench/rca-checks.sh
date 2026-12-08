#!/bin/bash
# WebGPU memory RCA: output check, time per window and memory for each mitigation at up to 2,048
# tokens (the 8 prepared windows of runs/bench-inputs-followup/b2048, 3 timed repeats), compared with
# Python ONNX Runtime's int8emb outputs. (storageBufferCacheMode 'disabled' is left out: it fails in rca.mjs, m1 and g1.) Run from the repo root after rca.mjs:
#
#   caffeinate -dimsu bash tools/ner-spike/bench/rca-checks.sh
set -u
D=~/redactorator-data/phase-6/runs
OUT=$D/bench/webgpu-memory-rca/checks
RUN="node tools/ner-spike/bench/run.mjs --all --backends webgpu --label-sets trained42org --inputs $D/bench-inputs-followup/b2048 --repeats 3 --no-hog --no-throttle --page rca.html --footprint-interval 200 --out $OUT"
quiet() { while ps aux | grep -E "followup_runs\.sh|harness\.|export\.compare" | grep -v grep >/dev/null; do sleep 15; done; echo "$(date '+%F %T') $1 quiet" >> "$OUT.quiet.log"; }
mkdir -p "$OUT"
quiet default;  $RUN --precisions int8emb --run-name default
quiet gather;   $RUN --precisions int8embgather --reference int8emb --run-name gather
quiet int64;    $RUN --precisions int8emb --run-name patched-int64 --ort-patched /private/tmp/claude-501/s/693643039783/scratchpad/bench/ort-patched \
  --session-options '{"executionProviders":[{"name":"webgpu","enableInt64":true}]}'
quiet gatherint64; $RUN --precisions int8embgather --reference int8emb --run-name gather-patched-int64 --ort-patched /private/tmp/claude-501/s/693643039783/scratchpad/bench/ort-patched \
  --session-options '{"executionProviders":[{"name":"webgpu","enableInt64":true}]}'
quiet wasm;     node tools/ner-spike/bench/run.mjs --all --backends wasm-N --label-sets trained42org --inputs $D/bench-inputs-followup/b2048 --repeats 3 --no-hog --no-throttle \
  --footprint-interval 200 --out $OUT --precisions int8embgather --reference int8emb --run-name gather-wasm4
