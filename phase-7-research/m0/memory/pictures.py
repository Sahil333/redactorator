"""M0, part 1: the pictures the memory runs read.

From the spike's program-made pages at 2 degrees (<data>/sets/s1-t2/, phase 6's synthetic filled
forms drawn and turned by the spike's synth.py, 2,634 by 3,629 pixels), makes:

  <data>/m0/p2550/<stem>.jpg    the page scaled to fit 2,550 by 3,300 pixels and centred on white
  <data>/m0/sq3300/<stem>.jpg   that picture centred on a white square of 3,300 pixels (T42's limit)

for the 40 pages the spike's tier 2 read (the order of <data>/tier2/c2-wasm-s1-t2.json), then 60
more pages of the same set, so a 100-page PDF can be made. Greyscale JPEG at quality 90, as the
set's own files are greyscale JPEGs. Nothing is written inside the repository.

    python3 phase-7-research/m0/memory/pictures.py
"""

import json
import os
from pathlib import Path

from PIL import Image

DATA = Path(os.environ.get("REDACTORATOR_OCR_DATA", Path.home() / "redactorator-data" / "phase-7"))
SET = DATA / "sets" / "s1-t2"
OUT = DATA / "m0"


def stems() -> list[str]:
    first = [p["stem"] for p in json.loads((DATA / "tier2" / "c2-wasm-s1-t2.json").read_text())["pages"]]
    rest = sorted(p.stem for p in SET.glob("*.jpg") if p.stem not in first)
    return first + rest[: 100 - len(first)]


def fit(picture: Image.Image, width: int, height: int) -> Image.Image:
    scale = min(width / picture.width, height / picture.height)
    scaled = picture.resize((round(picture.width * scale), round(picture.height * scale)), Image.Resampling.LANCZOS)
    canvas = Image.new("L", (width, height), 255)
    canvas.paste(scaled, ((width - scaled.width) // 2, (height - scaled.height) // 2))
    return canvas


def main() -> None:
    names = stems()
    (OUT / "p2550").mkdir(parents=True, exist_ok=True)
    (OUT / "sq3300").mkdir(parents=True, exist_ok=True)
    for stem in names:
        page = fit(Image.open(SET / f"{stem}.jpg").convert("L"), 2550, 3300)
        page.save(OUT / "p2550" / f"{stem}.jpg", quality=90)
        square = Image.new("L", (3300, 3300), 255)
        square.paste(page, ((3300 - 2550) // 2, 0))
        square.save(OUT / "sq3300" / f"{stem}.jpg", quality=90)
    (OUT / "stems.json").write_text(json.dumps(names))
    print(len(names), "pages")


if __name__ == "__main__":
    main()
