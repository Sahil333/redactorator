# engine/ocr/paddle

## Overview

The steps around PaddleOCR PP-OCRv5's two models (docs/designs/ocr-and-images.md,
section 13, slice S5), ported to TypeScript from the phase 7 spike's browser
worker (`tools/ocr-spike/browser/page/ocr-worker.mjs` on branch
`claude/awesome-jang-b7c44a`, commit `b80d1ba`), which ported the spike's
Python, PaddleOCR 3's defaults. They take a picture in and give its words out,
each with its text, its four corners in the picture's pixels from the word's
start, clockwise, the number of its line, its score, and the edges between its
letters from their time steps (T47): P3's `EngineWord`.
The models are handed in as functions, so the steps run on recorded outputs in
`pnpm test` and on ONNX Runtime in the app and in `pnpm parity`. Nothing here
imports the runtime; `../ocrEngine.ts` does.

```text
picture ─▶ detector.ts ─▶ boxes.ts ─▶ crops.ts ─▶ recognizer.ts ─▶ words.ts
```

## The steps

`tools/ocr/reference.py` does each step with OpenCV 5.1 and NumPy, as the port
does it, and records what it made of made-up pictures in
`parity.fixture.json`. `parity.test.ts` gives each step of the port the
reference's own input to it and compares.

| Step | File | Must match | Within |
| --- | --- | --- | --- |
| 1. The picture in blue, green, red, resized to sides of multiples of 32 (Python's rounding) | `crops.ts`, `detector.ts` | `cv2.resize`, `INTER_LINEAR` | one level a channel (below) |
| 2. The detector's tensor: over 255 in 32 bits, less ImageNet's mean, over its deviation | `detector.ts` | NumPy | exactly: the same SHA-256 |
| 3. The boxes: the map over 0.3, 8-connected pieces, the smallest rectangle, mean of 0.6 or more, grown by area × 1.5 / perimeter, PaddleOCR's order | `boxes.ts` | `cv2.connectedComponentsWithStats`, `cv2.minAreaRect`, `cv2.boxPoints` | 0.001 pixel |
| 4. Each box cut out and straightened; turned when 1.5 times higher than wide | `crops.ts` | `cv2.getPerspectiveTransform`, `cv2.warpPerspective`, `INTER_LINEAR`, replicated border; `np.rot90` | one level a channel (below); the map back within 1e-9 |
| 5. The batches: six crops, narrowest first, each 48 high, at least 320 wide | `recognizer.ts` | `cv2.resize`; NumPy | the same crops and widths; one level; the tensor exactly |
| 6. Decoding: each step's most likely class, blanks and repeats dropped; the score the mean probability | `recognizer.ts` | the reference's CTC decoding | the same text; 1e-9 |
| 7. The words: split at spaces, placed by their characters' time steps, taken back through the warp | `words.ts` | the reference | 1e-9 pixel |
| The whole reading from the models' recorded outputs | `words.ts` | the reference's words | the same words; corners within 1 pixel |

OpenCV 5.1 computes its bilinear resize and warp of eight-bit pictures in
floating point, with vector instructions for most of each row. The port's warp
follows its vector code (fused multiply-adds in 32 bits) and differs from it only
in a row's last pixels, where OpenCV's scalar code rounds otherwise; the port's
resize follows OpenCV 4's fixed-point one, which OpenCV 5.1 no longer gives
exactly. Each stays within one level. In the fixture, 3.2% of the resized
values (0.7% of the detector's input) differ by one, and none of the crops'
values; on random pictures, 4 crop values in 118,000, all in a row's tail.
Halving a picture's sides, which OpenCV hands to its area resize, is exact.

### Where the port departs from the spike's worker

- **Colour.** The spike read grey pictures; the port reads the picture's own
  colours, in OpenCV's blue-green-red order, as PaddleOCR does.
- **Every piece of the map becomes a box.** PaddleOCR, and the spike's Python,
  keep the first 1,000; a dense page could then leave its last lines unread.
- **Rounding.** The detector's size rounds half to even, as Python's `round`,
  where the spike rounded half up; the warp and resize follow OpenCV.
- **Words in a turned crop.** The spike drew every word upright along the box's
  top edge. In a crop turned to read a line that runs down the picture, the
  port places each word down the box, its letters' tops to the right.
- **A word's place along its line** is a fraction of the straightened box's own
  width, where the spike took the fraction of the top edge's length.

## Interface

- `detector.ts`: `Tensor`, `Model`, `TextMap`; `detectorSize`, `detectorTensor`,
  `detect(model, picture)`.
- `boxes.ts`: `boxes(map, width, height)`, the lines' corners in the picture.
- `crops.ts`: `Raster`, `Point`, `Corners`, `Projective`, `Crop`; `rasterOf`,
  `roundHalfEven`, `resize`, `crop`, `project`.
- `recognizer.ts`: `Batch`, `Steps`, `Span`, `Line`; `batches`,
  `recognizerTensor`, `decode`, `recognize(model, crops, chars)`. A `Span` of
  two letters or more carries its letter edges, each halfway between two
  letters' steps and half a step on, a fraction of the word's length (T47).
  The Python reference does not compute them; `recognizer.test.ts` holds the
  rule.
- `words.ts`: `Paddle`; `charsOf(dictionary)`, `wordsOf(crops, lines)`,
  `readPicture(paddle, pixels)`.

## Invariants

- No step reads storage or the network, or keeps anything between pictures.
- A model that answers a tensor of another shape is a thrown error; the worker
  turns it into the page's `engine-error`.

## Verification

- `pnpm test` runs `parity.test.ts`'s first tier: each step on the fixture's
  recorded inputs and outputs, the resize cases, and the self-test's rule.
- `pnpm parity` also runs its second tier: the two models on ONNX Runtime Web
  under Node against the outputs Python ONNX Runtime recorded (the detector's map
  within 0.001; it differed by at most 3.4e-5), the whole reading against the
  reference's words, and the self-test on the real models.
- After a change to a step, change `tools/ocr/reference.py` the same way and
  make the fixture again: `uv run --project tools/ocr python tools/ocr/reference.py`.
