"""Fail when a file that must stay outside the repository is staged.

    python3 -I tools/ner-spike/check_staged.py      # run before every commit on this branch

Blank forms, filled PDFs, truth files, plant lists, page text and model files
live in the data folder (~/redactorator-data/phase-6) and are never committed.
This checks the staged file names and sizes; `.gitignore` in this folder is the
first line of defence and this is the second.
"""

from __future__ import annotations

import subprocess
import sys

FORBIDDEN_ENDINGS = (
    ".pdf", ".onnx", ".onnx.data", ".onnx_data", ".data", ".safetensors", ".bin", ".pt", ".pth", ".ckpt", ".npy", ".npz",
    ".truth.json", ".orgs.json", ".side.json", ".plants.json", ".located.json", ".text.json", ".png", ".jpg", ".jpeg",
)
ALLOWED_OUTSIDE_SPIKE = ("phase-6-research/",)
MAX_BYTES = 400_000


def main() -> int:
    names = subprocess.run(["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], capture_output=True, text=True, check=True).stdout.split("\0")
    problems = []
    for name in filter(None, names):
        if not name.startswith(("tools/ner-spike/", *ALLOWED_OUTSIDE_SPIKE)):
            problems.append(f"{name}: outside tools/ner-spike and phase-6-research")
            continue
        if name.lower().endswith(FORBIDDEN_ENDINGS):
            problems.append(f"{name}: this kind of file stays in the data folder")
            continue
        size = int(subprocess.run(["git", "cat-file", "-s", f":{name}"], capture_output=True, text=True, check=True).stdout)
        if size > MAX_BYTES:
            problems.append(f"{name}: {size} bytes, larger than any source file here should be")
    for problem in problems:
        print(problem)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
