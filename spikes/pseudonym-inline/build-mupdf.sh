#!/bin/bash
# Builds MuPDF.js 1.28.6 with the repo's five patches (vendor/mupdf/patches) and this spike's
# trial patch (patch/0006-…), in the same Emscripten image as vendor/mupdf/build.sh, into
# spikes/pseudonym-inline/mupdf/dist. Never writes into vendor/ or node_modules/.
# Needs git and Docker. Usage: ./build-mupdf.sh [an existing clone with every patch applied]
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
image="emscripten/emsdk@sha256:92c97951b9a6835cb5da9592e9d95226f67e09ecd01a541d817a5b4801f235a4" # 4.0.8, linux/amd64
src=${1:-}
if [ -z "$src" ]; then
	work=$(mktemp -d)
	trap 'rm -rf "$work"' EXIT
	src="$work/mupdf"
	git clone --quiet --depth 1 --branch 1.28.6 --recurse-submodules --shallow-submodules \
		https://github.com/ArtifexSoftware/mupdf.git "$src"
	git -C "$src" -c user.name=build -c user.email=build@invalid am --quiet --keep-cr \
		"$repo"/vendor/mupdf/patches/*.patch "$here"/patch/*.patch
fi
cp "$repo/vendor/mupdf/build/package-lock.json" "$src/platform/wasm/"

docker run --rm --platform linux/amd64 -v "$src":/src -w /src/platform/wasm "$image" \
	bash -c 'npm ci --no-audit --no-fund --silent && EMSDK=/emsdk bash tools/build.sh'

mkdir -p "$here/mupdf/dist"
for file in mupdf.js mupdf.d.ts mupdf-wasm.js mupdf-wasm.d.ts mupdf-wasm.wasm; do
	cp "$src/platform/wasm/dist/$file" "$here/mupdf/dist/$file"
done
