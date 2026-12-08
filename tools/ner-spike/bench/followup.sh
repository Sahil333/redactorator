#!/bin/bash
# Follow-up measurement for the shipped file (int8emb, label set trained42org, windows up to 2,048
# tokens). Run from the repo root under caffeinate:
#
#   caffeinate -dimsu bash tools/ner-spike/bench/followup.sh
#
# Before each step it waits until no accuracy or export job is alive, and logs what it saw to
# followup-2048/quiet.log. Inputs: runs/bench-inputs-followup/b{512,1024,2048} (export/prepare_bench.py).
set -u
D=~/redactorator-data/phase-6
IN=$D/runs/bench-inputs-followup
OUT=$D/runs/bench/followup-2048
mkdir -p "$OUT"
RUN="node tools/ner-spike/bench/run.mjs"
COMMON="--precisions int8emb --label-sets trained42org --no-throttle --footprint-interval 300 --out $OUT"

quiet() {
  local first=1
  while ps aux | grep -E "harness\.|export\.compare" | grep -v grep >/dev/null; do
    [ $first = 1 ] && { echo "$(date '+%F %T') $1: waiting for: $(ps aux | grep -E 'harness\.|export\.compare' | grep -v grep | awk '{print $11,$12,$13,$14}' | head -3 | tr '\n' ';')" >> "$OUT/quiet.log"; first=0; }
    sleep 15
  done
  echo "$(date '+%F %T') $1: quiet (no harness. or export.compare process)" >> "$OUT/quiet.log"
}

quiet b512;        $RUN --all $COMMON --inputs $IN/b512  --backends webgpu,wasm-N,wasm-1 --repeats 5 --run-name b512        # with the 300 MB stand-in on all three
quiet b1024;       $RUN --all $COMMON --inputs $IN/b1024 --backends webgpu,wasm-N,wasm-1 --repeats 4 --no-hog --run-name b1024
quiet b2048;       $RUN --all $COMMON --inputs $IN/b2048 --backends webgpu,wasm-N        --repeats 3 --no-hog --run-name b2048
quiet b2048-wasm1; $RUN --all $COMMON --inputs $IN/b2048 --backends wasm-1               --repeats 2 --no-hog --run-name b2048-wasm1
quiet b2048-noprepack; $RUN --all $COMMON --inputs $IN/b2048 --backends wasm-N --repeats 3 --no-hog --run-name b2048-noprepack \
  --session-options '{"extra":{"session":{"disable_prepacking":"1"}}}'
quiet cycle;       $RUN --cycle --configs int8emb:wasm-N,int8emb:webgpu --label-set trained42org --inputs $IN/b512 \
  --footprint-interval 300 --out $D/runs/bench --run-name followup-cycle
node tools/ner-spike/bench/followup-summary.mjs "$OUT"
