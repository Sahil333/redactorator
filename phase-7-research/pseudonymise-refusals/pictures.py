"""One picture per refused value: the scan around the value with OCR's word boxes, the padded
region, the stand-in's leaning box and the letters the rule named; beside it the written file
before the check refused it. Reads out/full/*.jsonl and out/full/render/*.png (pages drawn at 3x)."""
import json, sys, glob, os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.expanduser("~/redactorator-scratch/pseudonymise-refusals")
SRC = os.path.join(ROOT, "out", sys.argv[1] if len(sys.argv) > 1 else "full")
DEST = os.path.join(ROOT, "pictures")
SCALE = 3  # the renders: pixels a point
ZOOM = 2   # enlarged again for the picture
MARGIN = 22  # points around the value
os.makedirs(DEST, exist_ok=True)
try:
    FONT = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 22)
    SMALL = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 18)
except OSError:
    FONT = SMALL = ImageFont.load_default()

COL = {
    "word": (120, 120, 120),        # OCR word boxes, other words
    "value": (30, 90, 230),         # OCR word boxes of the value
    "padded": (255, 150, 0),        # padded region (T26)
    "standin": (0, 170, 60),        # stand-in's leaning box
    "standin2": (0, 150, 150),      # a second stand-in's leaning box
    "letter": (230, 0, 0),          # a letter the rule named: its box
    "body": (230, 0, 200),          # its ink box ("body") as the rule reads it
    "linebox": (150, 60, 220),      # a line box a stray letter fired in
}


def bounds(points):
    xs = [p[0] for p in points]; ys = [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def quadpts(q):
    return [tuple(p) for p in q]


def boxpts(b):
    x0, y0, x1, y1 = b
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def draw_panel(img, region, r, title, on_scan):
    x0, y0, x1, y1 = region
    crop = img.crop((int(x0 * SCALE), int(y0 * SCALE), int(x1 * SCALE), int(y1 * SCALE)))
    crop = crop.resize((crop.width * ZOOM, crop.height * ZOOM), Image.LANCZOS).convert("RGBA")
    layer = Image.new("RGBA", crop.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    k = SCALE * ZOOM

    def P(pts):
        return [((x - x0) * k, (y - y0) * k) for x, y in pts]

    def poly(pts, col, width=2, fill=None):
        pp = P(pts)
        if fill is not None:
            d.polygon(pp, fill=fill)
        d.line(pp + [pp[0]], fill=col + (255,), width=width)

    marked = set(r["marked"])
    if on_scan:
        for w in r.get("words", []):
            bx = bounds(w["quad"])
            if bx[2] < x0 or bx[0] > x1 or bx[3] < y0 or bx[1] > y1:
                continue
            poly(quadpts(w["quad"]), COL["value"] if w["i"] in marked else COL["word"], 2 if w["i"] in marked else 1)
        for q in r.get("paddedWords", []):
            poly(quadpts(q), COL["padded"], 1)
    for i, st in enumerate(r.get("stretches", [])):
        if st.get("quad"):
            poly(quadpts(st["quad"]), COL["standin"] if i == 0 else COL["standin2"], 3)
            qx, qy = st["quad"][0]
            d.text(((qx - x0) * k + 4, (qy - y0) * k - 24), st["standIn"], fill=(COL["standin"] if i == 0 else COL["standin2"]) + (255,), font=SMALL)
    seen = set()
    for f in r.get("findings", []):
        key = (tuple(f["box"]), f["clause"])
        if key in seen:
            continue
        seen.add(key)
        poly(boxpts(f["body"]), COL["body"], 2, fill=COL["body"] + (60,))
        poly(boxpts(f["box"]), COL["letter"], 1)
        if f.get("lineBox"):
            poly(boxpts(f["lineBox"]), COL["linebox"], 2)
    out = Image.alpha_composite(crop, layer).convert("RGB")
    framed = Image.new("RGB", (out.width, out.height + 34), "white")
    framed.paste(out, (0, 34))
    ImageDraw.Draw(framed).text((4, 6), title, fill=(0, 0, 0), font=FONT)
    return framed


def legend(width):
    items = [("OCR word box", "word"), ("the value's word boxes", "value"), ("padded region", "padded"),
             ("stand-in's leaning box", "standin"), ("second stand-in's box", "standin2"),
             ("named letter: its box", "letter"), ("named letter: its ink box, as the rule reads it", "body"), ("line box (stray letter)", "linebox")]
    img = Image.new("RGB", (width, 34 * ((len(items) + 1) // 2) + 10), "white")
    d = ImageDraw.Draw(img)
    for n, (label, key) in enumerate(items):
        x = 10 + (n % 2) * (width // 2); y = 8 + 34 * (n // 2)
        d.rectangle([x, y + 4, x + 30, y + 22], outline=COL[key], width=3)
        d.text((x + 40, y + 2), label, fill=(0, 0, 0), font=SMALL)
    return img


def main():
    made = 0
    for path in sorted(glob.glob(os.path.join(SRC, "*.jsonl"))):
        for line in open(path):
            r = json.loads(line)
            if r["pseudonymise"] == "written" or not r.get("picture"):
                continue
            pts = []
            for st in r.get("stretches", []):
                if st.get("quad"):
                    pts += quadpts(st["quad"])
                for b in st["lineBoxes"]:
                    pts += boxpts(b)
            for q in r.get("paddedWords", []):
                pts += quadpts(q)
            for f in r.get("findings", []):
                pts += boxpts(f["box"])
            bx0, by0, bx1, by1 = bounds(pts)
            scan = Image.open(os.path.join(SRC, "render", f"{r['set']}__{r['stem']}__in.png"))
            written = Image.open(os.path.join(SRC, "render", f"{r['picture']}__out.png"))
            W, H = scan.width / SCALE, scan.height / SCALE
            region = (max(bx0 - MARGIN, 0), max(by0 - MARGIN, 0), min(bx1 + MARGIN, W), min(by1 + MARGIN, H))
            left = draw_panel(scan, region, r, "The scan, with OCR's boxes", True)
            right = draw_panel(written, region, r, "The written file, before the check refused it", False)
            head = f"{r['set']}  {r['stem']}  value {r['value']} ({r['kind']})  tilt {r['tilt']}°  first rule: {r.get('firstRule')}  Redact: {r['redact']}"
            gap = 16
            width = left.width + right.width + gap
            leg = legend(width)
            canvas = Image.new("RGB", (width, 40 + max(left.height, right.height) + leg.height), "white")
            ImageDraw.Draw(canvas).text((6, 8), head, fill=(0, 0, 0), font=FONT)
            canvas.paste(left, (0, 40))
            canvas.paste(right, (left.width + gap, 40))
            canvas.paste(leg, (0, 40 + max(left.height, right.height)))
            canvas.save(os.path.join(DEST, f"{r['picture']}.png"))
            made += 1
    print(made, "pictures in", DEST)


main()
