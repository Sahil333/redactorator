"""Cuts the model's files into pieces for the app to fetch, and prints the spec's `files` field.

    uv run --project tools/model python tools/model/publish.py [--model FILE] [--tokenizer FOLDER] [--out FOLDER]

The model file is by default models/export/model.onnx in the data folder, and the tokenizer files
are read from the authors' folder (datafolder.py). Each file is cut into pieces of at most
PIECE_BYTES, written as `<file's SHA-256>/<piece number>` (numbered from 0) under
models/published/, with the licences beside them. The folder is replaced whole: it is written
beside the old one, as published.new, and swapped in at the end by two renames, the old one
moving to published.old until the new one is in place; so it never mixes two runs, and a run that
stops never loses the old one. On stdout goes the `files` field of engine/model/modelSpec.ts
(ModelFile in the design's P3), to paste as it is: the spec and the published pieces always come
from one run.
"""

import argparse
import hashlib
import shutil
import sys
from pathlib import Path

from datafolder import MODEL, PUBLISHED, WEIGHTS

PIECE_BYTES = 8_000_000
LICENCES = [
    Path(__file__).resolve().parent / "licences" / name
    for name in ("LICENSE", "LICENSE-mdeberta", "NOTICE")
]


def publish_file(name: str, source: Path, out: Path) -> dict:
    """Writes `source`'s pieces into `out/<its SHA-256>/` and returns its ModelFile entry."""
    whole, pieces = hashlib.sha256(), []
    unnamed = out / f".{name}"
    unnamed.mkdir(parents=True)
    with source.open("rb") as file:
        while piece := file.read(PIECE_BYTES):
            whole.update(piece)
            (unnamed / str(len(pieces))).write_bytes(piece)
            pieces.append({"size": len(piece), "sha256": hashlib.sha256(piece).hexdigest()})
    sha256 = whole.hexdigest()
    unnamed.rename(out / sha256)
    return {"name": name, "size": sum(piece["size"] for piece in pieces), "sha256": sha256, "pieces": pieces}


def publish(sources: dict[str, Path], published: Path) -> list[dict]:
    """Replaces `published` with the pieces of every source and the licences; returns the entries."""
    staging, old = published.with_name(published.name + ".new"), published.with_name(published.name + ".old")
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    files = [publish_file(name, source, staging) for name, source in sources.items()]
    for licence in LICENCES:
        shutil.copyfile(licence, staging / licence.name)
    shutil.rmtree(old, ignore_errors=True)
    if published.exists():
        published.rename(old)
    staging.rename(published)
    shutil.rmtree(old, ignore_errors=True)
    return files


def spec_text(files: list[dict]) -> str:
    """The `files` field as TypeScript, one piece a line."""
    lines = ["files: ["]
    for file in files:
        lines += ["  {", f'    name: "{file["name"]}",', f'    size: {file["size"]},',
                  f'    sha256: "{file["sha256"]}",', "    pieces: ["]
        lines += [f'      {{ size: {piece["size"]}, sha256: "{piece["sha256"]}" }},' for piece in file["pieces"]]
        lines += ["    ],", "  },"]
    return "\n".join(lines + ["],"])


def main(argv: list[str]) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model", type=Path, default=MODEL, help="the model file to publish as model.onnx")
    parser.add_argument("--tokenizer", type=Path, default=WEIGHTS,
                        help="the folder that holds tokenizer.json and tokenizer_config.json")
    parser.add_argument("--out", type=Path, default=PUBLISHED, help="the folder to replace with the pieces")
    args = parser.parse_args(argv)
    sources = {"model.onnx": args.model, "tokenizer.json": args.tokenizer / "tokenizer.json",
               "tokenizer_config.json": args.tokenizer / "tokenizer_config.json"}
    missing = [str(path) for path in sources.values() if not path.is_file()]
    if missing:
        sys.exit("not found: " + ", ".join(missing) + ". Run export.py and variants.py, or name the files "
                 "with --model and --tokenizer")
    files = publish(sources, args.out)
    print(f"published {sum(len(file['pieces']) for file in files)} pieces into {args.out}", file=sys.stderr)
    print(spec_text(files))


if __name__ == "__main__":
    main(sys.argv[1:])
