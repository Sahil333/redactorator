# tools/ocr

## Overview

The OCR engine's Python reference (docs/designs/ocr-and-images.md, section 13,
slice S5): PaddleOCR PP-OCRv5's mobile detector and Latin recognizer, the files
the app ships in `engine/ocr/assets/`, on Python ONNX Runtime, with the steps
around them written with OpenCV and NumPy, step for step as the app's port in
`engine/ocr/paddle/` does them. It reads only pictures it draws itself, with
Pillow's own font, never a document.

The `uv` project (`redactorator-ocr`, not a package) pins the versions the
phase 7 spike measured the engine with (`tools/ocr-spike/uv.lock` on branch
`claude/awesome-jang-b7c44a`, commit `b80d1ba`): Python 3.12, NumPy 2.5.5,
ONNX Runtime 1.32.0, OpenCV (headless) 5.1.0.95 and Pillow 13.0.0. pytest 9.2.0
is in its `dev` group.

## Commands

Run from the repository's root.

- **The fixture and the self-test.**
  `uv run --project tools/ocr python tools/ocr/reference.py` writes
  `engine/ocr/paddle/parity.fixture.json` (each made-up picture, each step's
  numbers and the models' outputs; a few resizes) and
  `engine/ocr/assets/self-test.json` (the picture the engine reads when it
  loads, and its words), and prints the words of each. Run it after any change to
  a step, here and in the port alike, or to the models.
- **Tests.** `uv run --project tools/ocr python -m pytest tools/ocr -q`, which
  `pnpm test:tools` runs: the reference's steps on hand-made inputs, and the
  committed files against the pictures it draws now and the files the app ships.

## Where it departs from the spike's Python

`tools/ocr-spike/engines.py` found the boxes with OpenCV's contours and warped
crops bicubic; the spike's browser worker, which the port follows, took
8-connected pieces and warped bilinear. The reference follows the browser
worker, and the port's own departures (`engine/ocr/paddle/README.md`).
