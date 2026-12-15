"""The OCR engine's Python reference (docs/designs/ocr-and-images.md, section 13 and slice S5):
PaddleOCR PP-OCRv5's mobile detector and Latin recognizer on Python ONNX Runtime, with the steps
around the two models written with OpenCV and NumPy, step for step as the app's TypeScript port
(engine/ocr/paddle/) does them. It reads made-up pictures it draws itself, never a document.

    uv run --project tools/ocr python tools/ocr/reference.py

It writes two files of the app:
  engine/ocr/paddle/parity.fixture.json   for each picture: the picture, and each step's numbers,
                                          the models' outputs included; and a few resizes of a
                                          corner of a picture. parity.test.ts holds the port to them
  engine/ocr/assets/self-test.json        the picture the engine reads when it loads, and the
                                          words it must find there (engine/ocr/selfTest.ts)

The steps, from the spike's browser worker (tools/ocr-spike/browser/page/ocr-worker.mjs at commit
b80d1ba), which ported tools/ocr-spike/engines.py, PaddleOCR 3's defaults:

1. Detector input: the picture, in OpenCV's blue-green-red order, resized with OpenCV's bilinear
   resize so each side is a multiple of 32 (Python's rounding, half to even); each channel
   normalised by ImageNet's mean and deviation.
2. Boxes: the probability map over 0.3; each 8-connected piece of it, all of them (PaddleOCR keeps
   the first 1,000, which would leave a dense page's last lines unread); the
   smallest rectangle around it; kept when its shorter side is 3 or more and its mean probability
   0.6 or more; grown by area × 1.5 / perimeter on every side, kept when its shorter side is then 5
   or more; scaled to the picture and held inside it; its corners from the top left, clockwise;
   then PaddleOCR's order, top to bottom and left to right within 10 pixels.
3. Crops: each box straightened by a perspective warp, OpenCV's bilinear one with a replicated
   border, to its longer top or bottom edge by its longer side edge; a crop 1.5 times higher than
   wide is turned a quarter left.
4. Recognizer input: the crops by width over height, six to a batch; each resized to 48 pixels
   high, its width in proportion, at most the batch's, and normalised to -1 to 1; the batch as wide
   as 48 times its widest crop's ratio, at least 320, padded with zeros.
5. Decoding: each time step's most likely character; repeats and blanks dropped; the line's score
   the mean probability of the characters kept.
6. Words: the line's text split at spaces; each word's left and right edges from the time steps of
   its first and last character, half a step out on the left and a step and a half on the right;
   the word the crop's full height; its four corners from the word's start, clockwise, taken back
   into the picture through the warp. The line's number is its place among the boxes that read
   some text.

Where this departs from the spike's worker, a comment says so.
"""

import base64
import hashlib
import json
import sys
import zlib
from importlib.metadata import version
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw, ImageFont

REPO = Path(__file__).resolve().parents[2]
ASSETS = REPO / "engine" / "ocr" / "assets"
FIXTURE = REPO / "engine" / "ocr" / "paddle" / "parity.fixture.json"
SELF_TEST = ASSETS / "self-test.json"
DETECTOR = ASSETS / "PP-OCRv5_mobile_det.onnx"
RECOGNIZER = ASSETS / "latin_PP-OCRv5_mobile_rec.onnx"
DICTIONARY = ASSETS / "latin_dict.txt"

SIDE_LIMIT = 4000
DET_MEAN = (0.485, 0.456, 0.406)
DET_STD = (0.229, 0.224, 0.225)
THRESHOLD = 0.3
BOX_THRESHOLD = 0.6
UNCLIP = 1.5
LINE_TOLERANCE = 10
REC_HEIGHT = 48
REC_MIN_RATIO = 320 / 48
BATCH = 6
TURN_RATIO = 1.5

ort.set_default_logger_severity(3)


# ---------------------------------------------------------------------------------------------
# The steps


def detector_size(height: int, width: int) -> tuple[int, int]:
    """The detector's input size: each side a multiple of 32, at least 32, by Python's rounding."""
    ratio = min(1.0, SIDE_LIMIT / max(height, width))
    return max(32, int(round(height * ratio / 32)) * 32), max(32, int(round(width * ratio / 32)) * 32)


def resize(image: np.ndarray, width: int, height: int) -> np.ndarray:
    return cv2.resize(image, (width, height), interpolation=cv2.INTER_LINEAR)


def detector_tensor(resized: np.ndarray) -> np.ndarray:
    """Step 1's tensor, 1 × 3 × height × width, from the resized blue-green-red picture."""
    x = (resized.astype(np.float32) / 255 - list(DET_MEAN)) / list(DET_STD)
    return x.transpose(2, 0, 1)[None].astype(np.float32)


def order_quad(points: np.ndarray) -> np.ndarray:
    """Four points from the top left, clockwise: the two leftmost by x, each pair by y. The sort is
    stable, as JavaScript's is; the spike's engines.py used NumPy's default sort, which is not."""
    points = points[np.argsort(points[:, 0], kind="stable")]
    left, right = points[:2], points[2:]
    tl, bl = left[np.argsort(left[:, 1], kind="stable")]
    tr, br = right[np.argsort(right[:, 1], kind="stable")]
    return np.array([tl, tr, br, bl], np.float64)


def boxes(prob: np.ndarray, width: int, height: int) -> list[np.ndarray]:
    """Step 2: the boxes in the picture's pixels, from the detector's map of `prob` (rh × rw).
    Pieces are 8-connected pieces of the map over the threshold, as the spike's worker found them,
    where engines.py took OpenCV's contours: a contour also outlines a hole, and its mean counts the
    hole's pixels."""
    rh, rw = prob.shape
    bitmap = (prob > THRESHOLD).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(bitmap, connectivity=8)
    first = []
    for label in range(1, count):
        x, y, w, h, _ = stats[label]
        rows = labels[y:y + h, x:x + w] == label
        ys, xs = np.nonzero(rows)
        first.append((int((ys[0] + y) * rw + xs[0] + x), label))
    quads = []
    # The pieces in the order of their first pixel, row by row, as the port finds them.
    for _, label in sorted(first):
        x, y, w, h, _ = stats[label]
        mask = labels[y:y + h, x:x + w] == label
        ys, xs = np.nonzero(mask)
        points = np.stack([xs + x, ys + y], axis=1).astype(np.int32)
        (cx, cy), (bw, bh), angle = cv2.minAreaRect(points)
        if min(bw, bh) < 3:
            continue
        if prob[y:y + h, x:x + w][mask].astype(np.float64).mean() < BOX_THRESHOLD:
            continue
        distance = bw * bh * UNCLIP / max(2 * (bw + bh), 1e-6)
        if min(bw, bh) + 2 * distance < 5:
            continue
        grown = cv2.boxPoints(((cx, cy), (bw + 2 * distance, bh + 2 * distance), angle)).astype(np.float64)
        grown[:, 0] = np.clip(grown[:, 0] * width / rw, 0, width)
        grown[:, 1] = np.clip(grown[:, 1] * height / rh, 0, height)
        quads.append(order_quad(grown))
    quads.sort(key=lambda q: (q[0][1], q[0][0]))
    for i in range(len(quads) - 1):
        for j in range(i, -1, -1):
            if abs(quads[j + 1][0][1] - quads[j][0][1]) < LINE_TOLERANCE and quads[j + 1][0][0] < quads[j][0][0]:
                quads[j], quads[j + 1] = quads[j + 1], quads[j]
            else:
                break
    return quads


def crop(image: np.ndarray, quad: np.ndarray) -> tuple[np.ndarray, np.ndarray, int, int, bool]:
    """Step 3: the crop, the map from the straightened box back to the picture, the straightened
    box's width and height, and whether the crop was turned. Bilinear, as the spike's worker warped,
    where engines.py warped bicubic."""
    w = max(1, int(max(np.linalg.norm(quad[0] - quad[1]), np.linalg.norm(quad[2] - quad[3]))))
    h = max(1, int(max(np.linalg.norm(quad[0] - quad[3]), np.linalg.norm(quad[1] - quad[2]))))
    target = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    forward = cv2.getPerspectiveTransform(quad.astype(np.float32), target)
    straight = cv2.warpPerspective(image, forward, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    turned = h / w >= TURN_RATIO
    return (np.ascontiguousarray(np.rot90(straight)) if turned else straight), np.linalg.inv(forward), w, h, turned


def rec_width(crop_image: np.ndarray, width: int) -> int:
    return min(width, int(np.ceil(REC_HEIGHT * crop_image.shape[1] / crop_image.shape[0])))


def rec_tensor(resized: list[np.ndarray], width: int) -> np.ndarray:
    """Step 4's tensor, n × 3 × 48 × width, from the batch's resized crops."""
    tensor = np.zeros((len(resized), 3, REC_HEIGHT, width), np.float32)
    for k, image in enumerate(resized):
        x = image.astype(np.float32) / 255
        tensor[k, :, :, :image.shape[1]] = ((x - 0.5) / 0.5).transpose(2, 0, 1)
    return tensor


def batches(crops: list[np.ndarray]) -> list[dict]:
    """Step 4: the crops in batches, each with its crops' places, its width, and its crops resized."""
    order = np.argsort([c.shape[1] / c.shape[0] for c in crops], kind="stable")
    out = []
    for start in range(0, len(crops), BATCH):
        indices = [int(i) for i in order[start:start + BATCH]]
        ratio = max(max(crops[i].shape[1] / crops[i].shape[0] for i in indices), REC_MIN_RATIO)
        width = int(np.ceil(REC_HEIGHT * ratio))
        resized = [resize(crops[i], rec_width(crops[i], width), REC_HEIGHT) for i in indices]
        out.append({"crops": indices, "width": width, "resized": resized})
    return out


def maxima(output: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Each time step's most likely class and its probability, n × steps; the first on a tie."""
    return output.argmax(2).astype(np.uint16), output.max(2).astype(np.float32)


def decode(best: np.ndarray, probability: np.ndarray, chars: list[str], width: int, used: int) -> dict:
    """Step 5 and the spans of step 6 for one crop: its text, its score and its words, each a
    fraction of the crop's width."""
    text, scores, columns, prev = [], [], [], 0
    for t, c in enumerate(best.tolist()):
        if c != 0 and c != prev:
            text.append(chars[c])
            scores.append(float(probability[t]))
            columns.append(t)
        prev = c
    step = width / len(best)
    spans, start, last, word = [], None, 0, ""
    for ch, col in zip(text + [" "], columns + [None]):
        if ch == " ":
            if start is not None:
                spans.append([word, max(0.0, (start - 0.5) * step / used), min(1.0, (last + 1.5) * step / used)])
            start, word = None, ""
        else:
            start = col if start is None else start
            last = col
            word += ch
    return {"text": "".join(text).strip(), "score": sum(scores) / len(scores) if scores else 0.0, "spans": spans}


def map_points(matrix: np.ndarray, points: list[list[float]]) -> list[list[float]]:
    p = np.hstack([np.array(points, np.float64), np.ones((len(points), 1))]) @ matrix.T
    return (p[:, :2] / p[:, 2:]).tolist()


def word_quad(a: float, b: float, w: int, h: int, turned: bool) -> list[list[float]]:
    """A word's corners in the straightened box, from its start, clockwise. The spike's worker took
    the fraction of the box's top edge and drew every word upright: the straightened box is `w` by
    `h`, and in a turned crop the text runs down the box, its tops to the right."""
    if turned:
        return [[w, a * h], [w, b * h], [0, b * h], [0, a * h]]
    return [[a * w, 0], [b * w, 0], [b * w, h], [a * w, h]]


def words(cropped: list[dict], lines: list[dict]) -> list[dict]:
    """Step 6: the words, in the picture's pixels."""
    out, line = [], 0
    for piece, read in zip(cropped, lines):
        if not read["text"]:
            continue
        for text, a, b in read["spans"]:
            quad = map_points(piece["back"], word_quad(a, b, piece["w"], piece["h"], piece["turned"]))
            out.append({"text": text, "quad": quad, "line": line, "score": read["score"]})
        line += 1
    return out


class Engine:
    def __init__(self, threads: int = 4):
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        self.det = ort.InferenceSession(str(DETECTOR), options, providers=["CPUExecutionProvider"])
        self.rec = ort.InferenceSession(str(RECOGNIZER), options, providers=["CPUExecutionProvider"])
        self.chars = ["<blank>"] + DICTIONARY.read_text(encoding="utf-8").split("\n")[:-1] + [" "]

    def read(self, rgb: np.ndarray) -> dict:
        """Every step of one picture, given in red-green-blue."""
        image = np.ascontiguousarray(rgb[:, :, ::-1])
        height, width = image.shape[:2]
        rh, rw = detector_size(height, width)
        resized = resize(image, rw, rh)
        tensor = detector_tensor(resized)
        prob = self.det.run(None, {"x": tensor})[0][0, 0]
        quads = boxes(prob, width, height)
        cropped = []
        for quad in quads:
            image_crop, back, w, h, turned = crop(image, quad)
            cropped.append({"image": image_crop, "back": back, "w": w, "h": h, "turned": turned})
        lines = [None] * len(cropped)
        planned = batches([c["image"] for c in cropped])
        for batch in planned:
            batch["tensor"] = rec_tensor(batch["resized"], batch["width"])
            batch["best"], batch["maxima"] = maxima(self.rec.run(None, {"x": batch["tensor"]})[0])
            for k, i in enumerate(batch["crops"]):
                lines[i] = decode(batch["best"][k], batch["maxima"][k], self.chars, batch["width"], batch["resized"][k].shape[1])
        return {"resized": resized, "tensor": tensor, "prob": prob, "quads": quads, "crops": cropped,
                "batches": planned, "lines": lines, "words": words(cropped, lines)}


# ---------------------------------------------------------------------------------------------
# The made-up pictures


def font(size: int) -> ImageFont.FreeTypeFont:
    # Pillow's own font, as tests/oracle/make_fixtures.py draws its scans: the same on every machine.
    return ImageFont.load_default(size=size)


def drawn(size: tuple[int, int], lines: list[tuple[int, int, str]], text_size: int, paper, ink) -> Image.Image:
    picture = Image.new("RGB", size, paper)
    draw = ImageDraw.Draw(picture)
    for x, y, text in lines:
        draw.text((x, y), text, font=font(text_size), fill=ink)
    return picture


def pictures() -> list[tuple[str, Image.Image]]:
    """The parity fixture's pictures: made-up text, small, each for a step's edge."""
    grey, dark = (236, 236, 236), (38, 38, 38)
    form = drawn((517, 203), [(24, 22, "Claim form 2026-117"), (24, 80, "Name: Ada Quill-Brennan"), (24, 138, "Paid 412.50 on 3 May.")], 30, grey, dark)
    # Blue on cream, turned 3 degrees: the colour reaches the models in OpenCV's order.
    tilted = drawn((480, 168), [(30, 30, "Account 4471 2290 0035"), (30, 98, "Sort code 20-44-19")], 30, (250, 243, 224), (20, 40, 170))
    tilted = tilted.rotate(3, resample=Image.Resampling.BICUBIC, fillcolor=(250, 243, 224))
    # One line that runs down the picture, its tops to the right: a crop that is turned.
    vertical = drawn((300, 72), [(16, 16, "Ref KX-2041")], 32, grey, dark).transpose(Image.Transpose.ROTATE_270)
    small = drawn((360, 40), [(8, 10, "Tel. 0161 496 0718, ext. 22")], 18, (255, 255, 255), (0, 0, 0))
    return [("form", form), ("tilted", tilted), ("vertical", vertical), ("small", small)]


def self_test_picture() -> Image.Image:
    return drawn((420, 64), [(16, 14, "Redactorator self-test 42")], 30, (240, 240, 240), (30, 30, 30))


# ---------------------------------------------------------------------------------------------
# Writing the files


def packed(array: np.ndarray) -> str:
    """An array's bytes, little-endian, deflated (zlib) and in base64."""
    return base64.b64encode(zlib.compress(np.ascontiguousarray(array).tobytes(), 9)).decode("ascii")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def rounded(value: float) -> float:
    return float(np.float64(value))


def picture_record(name: str, rgb: np.ndarray, read: dict) -> dict:
    height, width = rgb.shape[:2]
    return {
        "name": name,
        "width": width,
        "height": height,
        "rgb": packed(rgb),
        "detector": {
            "width": int(read["resized"].shape[1]),
            "height": int(read["resized"].shape[0]),
            "resized": packed(read["resized"]),
            "tensor": sha256(read["tensor"].tobytes()),
            "prob": packed(read["prob"].astype("<f4")),
        },
        "quads": [q.tolist() for q in read["quads"]],
        "crops": [
            {"width": int(c["image"].shape[1]), "height": int(c["image"].shape[0]), "turned": c["turned"],
             "box": [c["w"], c["h"]], "pixels": packed(c["image"]), "back": c["back"].reshape(-1).tolist()}
            for c in read["crops"]
        ],
        "batches": [
            {"crops": b["crops"], "width": b["width"], "used": [int(r.shape[1]) for r in b["resized"]],
             "resized": [packed(r) for r in b["resized"]], "tensor": sha256(b["tensor"].tobytes()),
             "steps": int(b["best"].shape[1]), "best": packed(b["best"].astype("<u2")), "maxima": packed(b["maxima"].astype("<f4"))}
            for b in read["batches"]
        ],
        "lines": read["lines"],
        "words": read["words"],
    }


def resize_cases() -> list[dict]:
    """OpenCV's resize on a corner of the first picture, to sizes the pictures may not reach: half
    each side, which OpenCV hands to its area resize; smaller; and larger."""
    corner = np.ascontiguousarray(np.asarray(pictures()[0][1], np.uint8)[:96, :128, ::-1])
    return [{"width": w, "height": h, "from": packed(corner), "fromWidth": 128, "fromHeight": 96, "to": packed(resize(corner, w, h))}
            for w, h in ((64, 48), (101, 37), (300, 150))]


def main() -> None:
    engine = Engine()
    records = []
    for name, picture in pictures():
        rgb = np.asarray(picture, np.uint8)
        records.append(picture_record(name, rgb, engine.read(rgb)))
    fixture = {
        "format": "redactorator-ocr-parity",
        "version": 1,
        "packages": {name: version(name) for name in ("numpy", "onnxruntime", "opencv-python-headless", "pillow")},
        "python": ".".join(map(str, sys.version_info[:3])),
        "models": {path.name: sha256(path.read_bytes()) for path in (DETECTOR, RECOGNIZER, DICTIONARY)},
        "pictures": records,
        "resizes": resize_cases(),
    }
    FIXTURE.write_text(json.dumps(fixture, indent=1) + "\n", encoding="utf-8")

    grey = np.asarray(self_test_picture().convert("L"), np.uint8)
    read = engine.read(np.repeat(grey[:, :, None], 3, axis=2))
    expected = [{"text": w["text"], "quad": [[round(x, 2), round(y, 2)] for x, y in w["quad"]], "line": w["line"]} for w in read["words"]]
    SELF_TEST.write_text(json.dumps({"width": grey.shape[1], "height": grey.shape[0], "grey": packed(grey), "words": expected}, indent=1) + "\n", encoding="utf-8")
    for record in records:
        print(record["name"], [w["text"] for w in record["words"]])
    print("self-test", [w["text"] for w in expected])


if __name__ == "__main__":
    main()
