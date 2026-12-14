"""The checks. Each returns a list of reasons it failed; an empty list is a pass.

Coordinates are PDF user space as pdfminer lays a page out: points, origin
bottom-left, page rotation applied the way pdfminer applies it. Input and output
are always read the same way, so a check never depends on the app's box convention.
"""

import io
import math
import re
import unicodedata
import zlib
from collections.abc import Callable, Iterator
from typing import NamedTuple

from pdfminer.high_level import extract_pages, extract_text
from pdfminer.layout import LTChar, LTComponent, LTCurve, LTFigure, LTImage, LTLayoutContainer, LTLine, LTPage, LTRect
from pdfminer.pdfdevice import PDFTextDevice
from pdfminer.pdffont import PDFUnicodeNotDefined
from pdfminer.pdfdocument import PDFDocument
from pdfminer.pdfinterp import PDFPageInterpreter, PDFResourceManager
from pdfminer.pdfpage import PDFPage
from pdfminer.pdfparser import PDFParser
from pdfminer.pdftypes import PDFStream, resolve1
from pdfminer.psparser import PSLiteral, LIT
from pdfminer.utils import decode_text
import pypdfium2
from pypdf import PdfReader
from PIL import Image, ImageChops, ImageFilter, ImageMath

from . import images, raw
from .structure import FULL_NAMES, structure  # noqa: F401  (structure: a check, run by name from __main__)

Box = tuple[float, float, float, float]
Matrix = tuple[float, float, float, float, float, float]
TOLERANCE = 0.5


def squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


def walk(item: LTComponent) -> Iterator[LTComponent]:
    yield item
    if isinstance(item, LTLayoutContainer) or hasattr(item, "_objs"):
        for child in item:
            yield from walk(child)


def pages(pdf: bytes) -> list[LTPage]:
    return list(extract_pages(io.BytesIO(pdf)))


def chars(page: LTPage) -> list[LTChar]:
    return [item for item in walk(page) if isinstance(item, LTChar)]


def find_word(pdf: bytes, word: str) -> tuple[int, Box]:
    """The page index and bbox of the first run of characters spelling `word`, spaces ignored."""
    target = squash(word)
    for index, page in enumerate(pages(pdf)):
        glyphs = [glyph for glyph in chars(page) if glyph.get_text().strip()]
        text = "".join(glyph.get_text() for glyph in glyphs)
        at = text.find(target)
        if at != -1:
            run = glyphs[at : at + len(target)]
            return index, (min(g.x0 for g in run), min(g.y0 for g in run), max(g.x1 for g in run), max(g.y1 for g in run))
    raise LookupError(f"{word!r} is not in the input")


def overlaps(a: Box, b: Box) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def centre_in(glyph: Box, box: Box) -> bool:
    x, y = (glyph[0] + glyph[2]) / 2, (glyph[1] + glyph[3]) / 2
    return box[0] <= x <= box[2] and box[1] <= y <= box[3]


def contains(outer: Box, inner: Box) -> bool:
    return (outer[0] <= inner[0] + TOLERANCE and outer[1] <= inner[1] + TOLERANCE
            and outer[2] >= inner[2] - TOLERANCE and outer[3] >= inner[3] - TOLERANCE)


def absent(output: bytes, values: list[str]) -> list[str]:
    reasons = []
    layer = squash(extract_text(io.BytesIO(output)))
    scanned = [squash(text) for text in raw.texts(output)]
    for value in values:
        if squash(value) in layer:
            reasons.append(f"{value!r} is in the output's text layer")
        if any(squash(value) in text for text in scanned):
            reasons.append(f"{value!r} is in the output's raw bytes (a stream, string or metadata)")
    return reasons


def kept(output: bytes, values: list[str]) -> list[str]:
    """Each value is still somewhere in the output's bytes: a value kept by decision ("What
    preparation promises") is recorded where it stays, so a change in what is kept is seen."""
    scanned = [squash(text) for text in raw.texts(output)]
    return [f"{value!r} is no longer in the output" for value in values if not any(squash(value) in text for text in scanned)]


def region_boxes(regions: list[dict]) -> list[tuple[int, Box]]:
    """`{"page": n, "box": [x0, y0, x1, y1]}` regions as (0-based page, box) pairs."""
    return [(region["page"] - 1, tuple(region["box"])) for region in regions]


def glyphs_absent(output: bytes, regions: list[dict]) -> list[str]:
    """No glyph is drawn inside a region, judged by where its box's centre lies, so text whose
    letters have no Unicode map is judged too."""
    reasons = []
    for index, page in enumerate(pages(output)):
        for glyph in (each for each in chars(page) if each.get_text().strip()):
            for at, box in region_boxes(regions):
                if at == index and centre_in(glyph.bbox, box):
                    reasons.append(f"a glyph {glyph.get_text()!r} is still drawn at {tuple(round(v, 1) for v in glyph.bbox)} on page {index + 1}")
    return reasons


def part_bounds(part: LTCurve) -> Box:
    """A drawing part's bounds: every point of its path, control points included, grown by half its
    line width when it is stroked."""
    points = [(x, y) for segment in part.original_path or [] for x, y in segment[1:]] or [(part.x0, part.y0), (part.x1, part.y1)]
    grow = part.linewidth / 2 if part.stroke else 0
    return (min(x for x, _ in points) - grow, min(y for _, y in points) - grow,
            max(x for x, _ in points) + grow, max(y for _, y in points) + grow)


def drawings(output: bytes, boxes: list[dict]) -> list[str]:
    """No drawing part lies wholly under a box, and a part a box covers only in part is a single
    rectangle or straight line. A part is one subpath, as each move starts one; a filled rectangle
    the size of a box is the box drawn over what was removed."""
    reasons = []
    for index, page in enumerate(pages(output)):
        for part in (item for item in walk(page) if isinstance(item, LTCurve)):
            bounds = part_bounds(part)
            for at, box in region_boxes(boxes):
                if at != index or not overlaps(box, bounds):
                    continue
                where = f"on page {index + 1} at {tuple(round(v, 1) for v in bounds)}"
                if isinstance(part, LTRect) and part.fill and all(abs(a - b) <= TOLERANCE for a, b in zip(part.bbox, box)):
                    continue
                if contains(box, bounds):
                    reasons.append(f"a drawing part {where} is wholly under a box")
                elif not isinstance(part, (LTRect, LTLine)):
                    reasons.append(f"a drawing part {where} is partly under a box and is not a single rectangle or line")
    return reasons


def present(output: bytes, text: str) -> list[str]:
    return [] if squash(text) in squash(extract_text(io.BytesIO(output))) else [f"{text!r} is not in the output's text layer"]


class _Letters(PDFTextDevice):
    """Collects the letters a content stream draws, each read through its font's map to Unicode."""

    def __init__(self, resources: PDFResourceManager) -> None:
        super().__init__(resources)
        self.letters: list[str] = []

    def render_char(self, matrix, font, fontsize, scaling, rise, cid, ncs, graphicstate) -> float:  # noqa: ANN001
        try:
            self.letters.append(font.to_unichr(cid))
        except PDFUnicodeNotDefined:
            self.letters.append("\ufffd")
        return font.char_width(cid) * fontsize * scaling


def drawn_letters(form: PDFStream) -> str:
    """The text a form XObject, such as an annotation's appearance, draws, as pdfminer reads it."""
    manager = PDFResourceManager()
    device = _Letters(manager)
    PDFPageInterpreter(manager, device).render_contents(resolve1(form.attrs.get("Resources")) or {}, [form])
    return "".join(device.letters)


def field_name(annotation: dict) -> str:
    """A widget's field's full name: the partial names of it and its parents, joined by dots."""
    names, node = [], annotation
    while isinstance(node, dict):
        if "T" in node:
            names.append(decode_text(resolve1(node["T"])))
        node = resolve1(node.get("Parent"))
    return ".".join(reversed(names))


def field(output: bytes, name: str, value: str) -> list[str]:
    """pypdf reads the field's value as `value`, and pdfminer reads the text each of its widgets'
    normal appearance draws as `value`, without white space and after NFKC."""
    reasons = []
    found = (PdfReader(io.BytesIO(output)).get_fields() or {}).get(name)
    if found is None:
        return [f"pypdf finds no field {name!r}"]
    if found.get("/V") != value:
        reasons.append(f"pypdf reads the field {name!r} as {found.get('/V')!r}, not {value!r}")
    document = PDFDocument(PDFParser(io.BytesIO(output)))
    widgets = [annotation for page in PDFPage.create_pages(document) for annotation in map(resolve1, resolve1(page.annots) or [])
               if isinstance(annotation, dict) and annotation.get("Subtype") is LIT("Widget") and field_name(annotation) == name]
    if not widgets:
        reasons.append(f"pdfminer finds no widget of the field {name!r} on a page")
    for widget in widgets:
        normal = resolve1(resolve1(widget.get("AP") or {}).get("N"))
        shown = drawn_letters(normal) if isinstance(normal, PDFStream) else ""
        if flat(shown) != flat(value):
            reasons.append(f"pdfminer reads the field {name!r}'s appearance as {squash(shown)!r}, not {value!r}")
    return reasons


def link(output: bytes, page: int, address: str) -> list[str]:
    """pypdf finds a link annotation on the page whose URI action goes to `address`."""
    addresses = []
    annotations = PdfReader(io.BytesIO(output)).pages[page - 1].get("/Annots")
    for annotation in annotations.get_object() if annotations is not None else []:
        annotation = annotation.get_object()
        action = annotation.get("/A")
        if annotation.get("/Subtype") == "/Link" and action is not None and action.get_object().get("/S") == "/URI":
            addresses.append(str(action.get_object().get("/URI")))
    return [] if address in addresses else [f"no link on page {page} goes to {address!r}; the links go to {addresses}"]


def metadata(output: bytes) -> list[str]:
    reasons = []
    document = PDFDocument(PDFParser(io.BytesIO(output)))
    # An encrypted output hides its streams from the raw-bytes scan in `absent`.
    if document.encryption is not None:
        reasons.append("the output is encrypted")
    if any(info for info in document.info):
        reasons.append("the output has an Info dictionary")
    if "Metadata" in document.catalog:
        reasons.append("the output's catalog has XMP Metadata")
    if any(re.search(r"/Type\s*/Metadata|<x:xmpmeta", text) for text in raw.texts(output)):
        reasons.append("the output holds an XMP metadata stream")
    revisions = output.count(b"startxref")
    if revisions != 1 or output.count(b"%%EOF") != 1:
        reasons.append(f"the output has {revisions} revisions, not 1")
    return reasons


def covered(source: bytes, output: bytes, word: str) -> list[str]:
    index, box = find_word(source, word)
    fills = [item for item in walk(pages(output)[index]) if isinstance(item, LTCurve) and item.fill]
    if any(contains(fill.bbox, box) for fill in fills):
        return []
    return [f"no filled box in the output covers {word!r} at {tuple(round(v, 1) for v in box)}"]


def positions(source: bytes, output: bytes, words: list[str], exceptions: list[dict] | None = None) -> list[str]:
    """Every glyph of the input is in the output at the same place, except those of `words` and
    those centred in an exception."""
    removed = [find_word(source, word) for word in words]
    left_out = region_boxes(exceptions or [])
    reasons = []
    for index, (before, after) in enumerate(zip(pages(source), pages(output), strict=True)):
        kept = [(g.get_text(), g.bbox) for g in chars(after)]
        for glyph in chars(before):
            if not glyph.get_text().strip():
                continue
            if any(page == index and overlaps(glyph.bbox, box) for page, box in removed):
                continue
            if any(page == index and centre_in(glyph.bbox, box) for page, box in left_out):
                continue
            if not any(text == glyph.get_text() and all(abs(a - b) <= TOLERANCE for a, b in zip(bbox, glyph.bbox))
                       for text, bbox in kept):
                reasons.append(f"{glyph.get_text()!r} on page {index + 1} moved or went missing")
    return reasons


def flat(text: str) -> str:
    return squash(unicodedata.normalize("NFKC", text))


def pdfminer_ctm(page: pypdfium2.PdfPage) -> Matrix:
    """The matrix pdfminer lays a page out with (PDFPageInterpreter.process_page), so that PDFium's
    boxes are read in the same space as pdfminer's."""
    x0, y0, x1, y1 = page.get_mediabox()
    return {90: (0, -1, 1, 0, -y0, x1), 180: (-1, 0, 0, -1, x1, y1),
            270: (0, 1, -1, 0, y1, -x0)}.get(page.get_rotation(), (1, 0, 0, 1, -x0, -y0))


def transformed(matrix: Matrix, box: Box) -> Box:
    a, b, c, d, e, f = matrix
    xs = [a * x + c * y + e for x in (box[0], box[2]) for y in (box[1], box[3])]
    ys = [b * x + d * y + f for x in (box[0], box[2]) for y in (box[1], box[3])]
    return min(xs), min(ys), max(xs), max(ys)


def pdfminer_in(pdf: bytes, index: int, box: Box) -> str:
    """The characters pdfminer reads centred in the box, in the order of the content stream."""
    page = next(extract_pages(io.BytesIO(pdf), page_numbers=[index], laparams=None))
    return "".join(glyph.get_text() for glyph in walk(page) if isinstance(glyph, LTChar) and centre_in(glyph.bbox, box))


def pdfium_in(pdf: bytes, index: int, box: Box) -> str:
    """The characters PDFium reads centred in the box, in its own order."""
    page = pypdfium2.PdfDocument(pdf)[index]
    ctm, text = pdfminer_ctm(page), page.get_textpage()
    found = [text.get_text_range(at, 1) for at in range(text.count_chars())]
    return "".join(c for at, c in enumerate(found) if c.strip() and centre_in(transformed(ctm, text.get_charbox(at)), box))


def read_in(pdf: bytes, region: dict, expected: str, compare: Callable[[str], str]) -> list[str]:
    """pdfminer and PDFium each read exactly `expected` from the characters centred in the region,
    white space aside, both sides put through `compare`."""
    (index, box), = region_boxes([region])
    reasons = []
    for reader, read in (("pdfminer", pdfminer_in), ("PDFium", pdfium_in)):
        found = read(pdf, index, box)
        if compare(found) != compare(expected):
            reasons.append(f"{reader} reads {squash(found)!r}, not {expected!r}, in {list(box)} on page {index + 1}")
    return reasons


def stand_in(output: bytes, region: dict, stand_in: str) -> list[str]:
    """The stand-in, and nothing else, is centred in the region where it is drawn."""
    return read_in(output, region, stand_in, squash)


def reads_as(output: bytes, region: dict, text: str) -> list[str]:
    """The region reads as the text, compared without white space and after NFKC."""
    return read_in(output, region, text, flat)


def pdfium_text(pdf: bytes, index: int) -> str:
    return pypdfium2.PdfDocument(pdf)[index].get_textpage().get_text_range()


def pypdf_text(pdf: bytes, index: int) -> str:
    return PdfReader(io.BytesIO(pdf)).pages[index].extract_text()


# Two readers that follow the content stream (docs/designs/pseudonyms-and-restore.md, goal G12).
STREAM_READERS: dict[str, Callable[[bytes, int], str]] = {"PDFium": pdfium_text, "pypdf": pypdf_text}


def snippet(text: str, at: int, end: int) -> str:
    return " ".join(f"{text[max(0, at - 30):at]}[{text[at:end]}]{text[end:end + 30]}".split())


def misplaced(text: str, stand_in: str, places: list[dict]) -> list[str]:
    """What is wrong with where one reader's text of a page puts each place of the stand-in."""
    # A stand-in is read where its letters follow each other unbroken. A code may end another code
    # (ACCOUNT in USACCOUNT) and a number may start another (1 in 10), so neither counts.
    found = list(re.finditer(rf"(?<![A-Z_]){re.escape(stand_in)}(?![0-9])", text))
    if len(found) != len(places):
        where = "; ".join(snippet(text, match.start(), match.end()) for match in found) or "nowhere"
        return [f"reads {stand_in!r} {len(found)} times, not {len(places)}: {where}"]
    problems = []
    for match, place in zip(found, places):
        head, tail = text[: match.start()], text[match.end():]
        before, after = place["before"], place["after"]
        where = snippet(text, match.start(), match.end())
        # Text with nothing but white space stands for the page's start or end.
        if not (flat(head).endswith(flat(before)) and (flat(before) or not flat(head))):
            problems.append(f"reads {stand_in!r} after other text than {before!r}: {where}")
        if not (flat(tail).startswith(flat(after)) and (flat(after) or not flat(tail))):
            problems.append(f"reads {stand_in!r} before other text than {after!r}: {where}")
        if (before[-1:].isspace() and head[-1:].isalnum()) or (after[:1].isspace() and tail[:1].isalnum()):
            problems.append(f"reads {stand_in!r} joined to a word the page sets apart from it: {where}")
    return problems


def order(output: bytes, page: int, stand_in: str, places: list[dict]) -> list[str]:
    """PDFium and pypdf each read every place of the stand-in on the page between the text given as
    before it and the text given as after it, white space aside, and read it nowhere else."""
    return [f"{reader} on page {page} {problem}"
            for reader, read in STREAM_READERS.items() for problem in misplaced(read(output, page - 1), stand_in, places)]


MODES = {1: "L", 3: "RGB", 4: "CMYK"}
# With the short names an inline image may use.
DEVICE_COMPONENTS = {"DeviceGray": 1, "DeviceRGB": 3, "DeviceCMYK": 4, "G": 1, "RGB": 3, "CMYK": 4}
# An inline image's dictionary may use short keys.
INLINE_KEYS = {"W": "Width", "H": "Height", "CS": "ColorSpace", "BPC": "BitsPerComponent", "IM": "ImageMask"}


def components(space: object) -> int:
    """The number of components of a device or ICC-based colour space."""
    space = resolve1(space)
    if isinstance(space, list) and resolve1(space[0]).name == "ICCBased":
        return resolve1(space[1]).attrs["N"]
    return DEVICE_COMPONENTS[space.name]


def colour_image(space: object, bits: int, size: tuple[int, int], data: bytes) -> Image.Image:
    """An image's samples in its colour space, as a Pillow image."""
    space = resolve1(space)
    family = resolve1(space[0]).name if isinstance(space, list) else None
    if bits == 1 and family is None and components(space) == 1:
        # One bit a pixel, rows padded to a byte, as Pillow's "1" mode packs them.
        return Image.frombytes("1", size, data)
    if bits != 8:
        raise LookupError(f"only 8-bit images are read, not {bits}-bit")
    if family == "Indexed":
        base, lookup = resolve1(space[1]), resolve1(space[3])
        table = lookup.get_data() if hasattr(lookup, "get_data") else lookup
        n = components(base)
        return Image.frombytes(MODES[n], size, b"".join(table[i * n:(i + 1) * n] for i in data))
    if family == "Separation":
        alternate, tint = resolve1(space[2]), resolve1(space[3])
        # Only the exponential tint transform (type 2): C0 + t^N (C1 - C0).
        if resolve1(tint["FunctionType"]) != 2:
            raise LookupError("only a type 2 tint transform is read")
        c0, c1, n = resolve1(tint["C0"]), resolve1(tint["C1"]), resolve1(tint["N"])
        values = bytes(round(255 * (a + (t / 255) ** n * (b - a))) for t in data for a, b in zip(c0, c1))
        return Image.frombytes(MODES[components(alternate)], size, values)
    return Image.frombytes(MODES[components(space)], size, data)


def page_images(page: LTPage) -> list[tuple[Matrix, LTImage]]:
    """Every image the page draws, in the order it draws them, each with the matrix that places its unit square."""
    return [(item.matrix, child) for item in walk(page) if isinstance(item, LTFigure) for child in item if isinstance(child, LTImage)]


def placed_images(pdf: bytes) -> list[tuple[Matrix, LTImage]]:
    """Every image drawn in the file, each with the matrix that places its unit square on the page."""
    return [placed for page in pages(pdf) for placed in page_images(page)]


def image_of(pdf: bytes, mask: bool = False, at: Box | None = None) -> tuple[Matrix, Image.Image]:
    """The image drawn over `at`, or the file's one image, and its matrix; with `mask`, its soft mask (SMask)."""
    found = placed_images(pdf)
    if at is not None:
        found = [(matrix, item) for matrix, item in found if all(abs(a - b) <= TOLERANCE for a, b in zip(item.bbox, at))]
    if len(found) != 1:
        raise LookupError(f"expected one image, found {len(found)}")
    matrix, item = found[0]
    stream = resolve1(item.stream.attrs["SMask"]) if mask else item.stream
    attrs = {INLINE_KEYS.get(key, key): value for key, value in stream.attrs.items()}
    size = (resolve1(attrs["Width"]), resolve1(attrs["Height"]))
    filters = stream.get_filters()
    if any(name.name in ("DCTDecode", "DCT") for name, _ in filters):
        picture = Image.open(io.BytesIO(stream.get_rawdata()))
    elif resolve1(attrs.get("ImageMask", False)):
        # A stencil mask has no colour space: one bit a pixel, where to paint.
        picture = Image.frombytes("1", size, stream.get_data())
    else:
        picture = colour_image(attrs["ColorSpace"], resolve1(attrs.get("BitsPerComponent", 8)), size, stream.get_data())
    return matrix, picture.convert("RGB")


def pixel_box(matrix: Matrix, x: int, y: int, size: tuple[int, int]) -> Box:
    """Where pixel (x, y) lands on the page. An image's first row is at the top of its unit square."""
    a, b, c, d, e, f = matrix
    width, height = size
    corners = [(u / width, 1 - v / height) for u in (x, x + 1) for v in (y, y + 1)]
    xs = [a * u + c * v + e for u, v in corners]
    ys = [b * u + d * v + f for u, v in corners]
    return min(xs), min(ys), max(xs), max(ys)


def differs(before: tuple[int, ...], after: tuple[int, ...]) -> bool:
    return max(abs(a - b) for a, b in zip(before, after)) > 8


def pixels(source: bytes, output: bytes, region: Box, mask: bool = False, at: Box | None = None) -> list[str]:
    """Pixels wholly inside `region` are one colour; pixels wholly outside it are unchanged.

    With `mask`, the image's soft mask is judged instead: a shape can live in the mask alone.
    With `at`, the image drawn over that box is judged, where a file draws several."""
    matrix, before = image_of(source, mask, at)
    _, after = image_of(output, mask, at)
    if after.size != before.size:
        after = after.resize(before.size)
    width, height = before.size
    inside, changed = set(), 0
    for y in range(height):
        for x in range(width):
            pixel = pixel_box(matrix, x, y, before.size)
            if contains(region, pixel):
                inside.add(after.getpixel((x, y)))
            elif not overlaps(region, pixel) and differs(before.getpixel((x, y)), after.getpixel((x, y))):
                changed += 1
    reasons = []
    if len(inside) != 1:
        reasons.append(f"the image under the box still has {len(inside)} colours")
    if changed:
        reasons.append(f"{changed} image pixels outside the box changed")
    return reasons


def renders(pdf: bytes) -> list[Image.Image]:
    """Each page as PDFium draws it for printing, annotations and form fields included, at 72 dpi."""
    document = pypdfium2.PdfDocument(pdf)
    # Without its form environment PDFium draws no form field.
    document.init_forms()
    return [page.render(scale=1, draw_annots=True, optimize_mode="print").to_pil().convert("RGB") for page in document]


def rendered(source: bytes, output: bytes, exceptions: list[dict]) -> list[str]:
    """Every page looks as it did, within 8 levels a channel, outside the `exceptions`.

    An exception is `{"page": n, "box": [x0, y0, x1, y1]}`: a 1-based page and a box in points
    from the drawn page's bottom-left corner."""
    before, after = renders(source), renders(output)
    if len(before) != len(after):
        return [f"the output has {len(after)} pages, not {len(before)}"]
    reasons = []
    for number, (old, new) in enumerate(zip(before, after, strict=True), start=1):
        if old.size != new.size:
            reasons.append(f"page {number} is drawn at {new.size}, not {old.size}")
            continue
        changed = ImageChops.difference(old, new).point(lambda level: 255 if level > 8 else 0).convert("L")
        changed = changed.point(lambda level: 255 if level else 0)
        height = old.size[1]
        for exception in exceptions:
            if exception["page"] == number:
                x0, y0, x1, y1 = exception["box"]
                changed.paste(0, (int(x0), int(height - y1), int(x1) + 1, int(height - y0) + 1))
        count = changed.histogram()[255]
        if count:
            reasons.append(f"{count} pixels of page {number} are drawn differently")
    return reasons


def unchanged(source: bytes, output: bytes, at: Box) -> list[str]:
    """The image drawn over `at` looks as it did."""
    _, before = image_of(source, at=at)
    _, after = image_of(output, at=at)
    if after.size != before.size:
        return [f"the image at {at} changed size"]
    width, height = before.size
    changed = sum(differs(before.getpixel((x, y)), after.getpixel((x, y))) for y in range(height) for x in range(width))
    return [f"{changed} pixels of the image at {at} changed"] if changed else []


IMAGE_FILTERS = ("DCTDecode", "JPXDecode")


# The lossless filters that can sit before an image filter, undone with pdfminer's decoders
# (review answer 5). Flate's predictor is not undone: a predicted JPEG is judged unreadable.
UNDO = {"FlateDecode": zlib.decompress, **raw.DECODERS}


def image_streams(pdf: bytes) -> Iterator[tuple[int, str, bytes | None]]:
    """Every JPEG or JPEG 2000 image stream in the file, by object number: its image filter and its
    encoded bytes, with the lossless filters before it undone; None for the bytes when another
    filter follows the image filter, or one before it is not lossless, so they can't be read as an image."""
    document = PDFDocument(PDFParser(io.BytesIO(pdf)))
    seen = set()
    for xref in document.xrefs:
        for number in xref.get_objids():
            if number in seen:
                continue
            seen.add(number)
            try:
                stream = document.getobj(number)
            except Exception:
                continue
            if not isinstance(stream, PDFStream):
                continue
            # MuPDF reads an inline image's abbreviated /F on any stream too.
            filters = resolve1(stream.attrs.get("Filter", stream.attrs.get("F")))
            if not isinstance(filters, (list, PSLiteral)):
                filters = None
            names = [resolve1(f).name for f in (filters if isinstance(filters, list) else [filters] if filters else [])]
            names = [FULL_NAMES.get(name, name) for name in names if isinstance(name, str)]
            found = [name for name in names if name in IMAGE_FILTERS]
            if not found:
                continue
            if names[-1] not in IMAGE_FILTERS:
                yield number, found[0], None
                continue
            data = stream.rawdata
            for name in names[:-1]:
                if name not in UNDO:
                    yield number, names[-1], None
                    break
                data = UNDO[name](data)
            else:
                yield number, names[-1], data


def jpeg_metadata(data: bytes) -> list[str]:
    """What a JPEG holds besides its image: APPn segments other than Adobe's APP14, comments, and bytes after its end."""
    found = []
    at = 2
    while at + 2 <= len(data):
        if data[at] != 0xFF:
            return found + ["its markers can't be walked"]
        marker = data[at + 1]
        if marker == 0xFF:
            at += 1
            continue
        if marker == 0xD9:
            if at + 2 < len(data):
                found.append(f"{len(data) - at - 2} bytes after its end")
            return found
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:
            at += 2
            continue
        length = int.from_bytes(data[at + 2 : at + 4], "big")
        body = data[at + 4 : at + 2 + length]
        # Adobe's APP14 draws the image only as its 12 bytes: "Adobe", a version, two flags, a transform.
        if 0xE0 <= marker <= 0xEF:
            if not (marker == 0xEE and body.startswith(b"Adobe") and length == 14):
                found.append(f"an APP{marker - 0xE0} segment")
        elif marker == 0xFE:
            found.append("a comment segment")
        elif 0xF0 <= marker <= 0xFD:
            found.append(f"a JPG{marker - 0xF0} segment")
        elif not (0xC0 <= marker <= 0xCF and marker != 0xC8 or 0xDA <= marker <= 0xDF):
            found.append(f"an unknown marker 0x{marker:02X}")
        at += 2 + length
        if marker == 0xDA:
            while at < len(data) and not (data[at] == 0xFF and data[at + 1 : at + 2] not in (b"\x00", *(bytes([m]) for m in range(0xD0, 0xD8)))):
                at += 1
    return found + ["no end-of-image marker"]


def codestream_comments(data: bytes) -> list[str]:
    """Comment (COM) marker segments in a J2K codestream's main header and each tile-part's header."""
    found, at = [], 2
    while at + 4 <= len(data):
        marker = int.from_bytes(data[at : at + 2], "big")
        if marker == 0xFFD9:
            break
        if marker == 0xFF90:
            # A tile-part: Psot counts from SOT; its header runs to SOD, then data to its end.
            psot = int.from_bytes(data[at + 6 : at + 10], "big")
            end = len(data) - 2 if psot == 0 else at + psot
            inner = at + 12
            while inner + 4 <= end and int.from_bytes(data[inner : inner + 2], "big") != 0xFF93:
                if int.from_bytes(data[inner : inner + 2], "big") == 0xFF64:
                    found.append("a codestream comment")
                inner += 2 + int.from_bytes(data[inner + 2 : inner + 4], "big")
            at = end
            continue
        if marker == 0xFF64:
            found.append("a codestream comment")
        at += 2 + int.from_bytes(data[at + 2 : at + 4], "big")
    if int.from_bytes(data[at : at + 2], "big") == 0xFFD9 and len(data) > at + 2:
        found.append(f"{len(data) - at - 2} bytes after its end of codestream")
    return found


JP2_KEPT = {b"jP  ", b"ftyp", b"jp2h", b"jp2c"}
JP2H_KEPT = {b"ihdr", b"colr", b"bpcc", b"pclr", b"cmap", b"cdef"}


def boxes(data: bytes) -> Iterator[tuple[bytes, bytes]]:
    at = 0
    while at + 8 <= len(data):
        size, kind = int.from_bytes(data[at : at + 4], "big"), data[at + 4 : at + 8]
        start = at + 8
        if size == 1:
            size, start = int.from_bytes(data[at + 8 : at + 16], "big"), at + 16
        end = len(data) if size == 0 else at + size
        # A box shorter than its own header can't be walked past; what follows is not read.
        if end < start:
            return
        yield kind, data[start:end]
        at = end


def jpx_metadata(data: bytes) -> list[str]:
    """What a JPEG 2000 image holds besides its image: boxes other than those that draw it, and codestream comments."""
    if data.startswith(b"\xff\x4f"):
        return codestream_comments(data)
    found = []
    if sum(1 for kind, _ in boxes(data) if kind == b"jp2c") > 1:
        found.append("a second 'jp2c' box")
    for kind, body in boxes(data):
        if kind not in JP2_KEPT:
            found.append(f"a {kind.decode('latin-1')!r} box")
        elif kind == b"jp2h":
            found += [f"a {inner.decode('latin-1')!r} box in its header" for inner, _ in boxes(body) if inner not in JP2H_KEPT]
        elif kind == b"jp2c":
            found += codestream_comments(body)
    return found


def image_metadata(output: bytes) -> list[str]:
    """No JPEG or JPEG 2000 image in the output holds metadata in its own data."""
    reasons = []
    for number, kind, data in image_streams(output):
        if data is None:
            reasons.append(f"image object {number} has a filter after {kind}, or one before it that is not lossless, so its image data can't be judged")
            continue
        found = jpeg_metadata(data) if kind == "DCTDecode" else jpx_metadata(data)
        reasons += [f"image object {number} holds {each}" for each in found]
    return reasons


# The checks on pictures by their own pixels (docs/designs/ocr-and-images.md, "The outside checker").
# A region is `{ "picture": { "page": n, "index": i }, "box": [x0, y0, x1, y1] }`: a 1-based page, the
# picture's place among those the page draws, and a box in the picture's own pixels after it is
# turned upright as the page draws it, origin top-left. An image file's regions leave `picture` out.
INK_TOLERANCE = 0.05
# The noise level of a PDF's pictures: a change of no more than this many levels a channel is no change.
PICTURE_LEVELS = 8
# Ink is removed only where it moved by at least this share of its contrast with the paper.
SHARE = 0.5
Picture = tuple[int, int]
Turn = Image.Transpose | None


class Samples(NamedTuple):
    """A picture's samples as its stream stores them, before its colour space and /Decode are
    applied: an image of one sample a channel, or None where the checker can't decode its filters;
    its encoded bytes; and whether a lossy filter (DCT, JPX) stores them."""
    image: Image.Image | None
    encoded: bytes
    lossy: bool


class Drawn(NamedTuple):
    """A picture a page draws: its pixels as PDFium decodes them, upright; the turn that made them
    upright; and its stored samples."""
    pixels: Image.Image
    turn: Turn
    stored: Samples | None


def snapped(x: float, y: float) -> str:
    """The way a direction in pdfminer's layout space points on the drawn page."""
    if abs(x) >= abs(y):
        return "right" if x > 0 else "left"
    return "up" if y > 0 else "down"


# How to turn a picture upright, by where its columns and its rows run on the drawn page.
UPRIGHT = {("right", "down"): None, ("left", "down"): Image.Transpose.FLIP_LEFT_RIGHT,
           ("right", "up"): Image.Transpose.FLIP_TOP_BOTTOM, ("left", "up"): Image.Transpose.ROTATE_180,
           ("down", "right"): Image.Transpose.TRANSPOSE, ("up", "left"): Image.Transpose.TRANSVERSE,
           ("down", "left"): Image.Transpose.ROTATE_270, ("up", "right"): Image.Transpose.ROTATE_90}


def turn_of(matrix: Matrix) -> Turn:
    """The turn to the quarter turn the page draws a picture at, un-mirrored (T10). Its first row is at
    the top of its unit square, so its rows run along the square's y axis downwards."""
    a, b, c, d, _, _ = matrix
    return UPRIGHT[(snapped(a, b), snapped(-c, -d))]


def upright(picture: Image.Image, matrix: Matrix) -> Image.Image:
    turn = turn_of(matrix)
    return picture if turn is None else picture.transpose(turn)


def turned(picture: Image.Image, turn: Turn) -> Image.Image:
    return picture if turn is None else picture.transpose(turn)


def undo_lossless(data: bytes, filters: list[str | None], parms: list[object]) -> tuple[bytes, list[str | None]]:
    """The stream's bytes with its leading lossless filters undone, predictors included, and the
    filters left."""
    for index, name in enumerate(filters):
        if name == "FlateDecode":
            data = zlib.decompressobj().decompress(data)
        elif name in raw.DECODERS:
            data = raw.DECODERS[name](data)
        else:
            return data, filters[index:]
        data = raw.predicted(data, parms[index] if index < len(parms) else None)
    return data, []


SAMPLE_MODES = {1: "L", 3: "RGB", 4: "CMYK"}


def samples(encoded: bytes, filters: list[str | None], parms: list[object], size: tuple[int, int], bits: int) -> Samples:
    """A stream's stored samples. Its channels are found from its length, so no colour space need be
    read: an Indexed picture's samples are its palette's indexes."""
    try:
        data, left = undo_lossless(encoded, filters, parms)
    except Exception:
        return Samples(None, encoded, False)
    if left in (["DCTDecode"], ["JPXDecode"]):
        try:
            with Image.open(io.BytesIO(data)) as picture:
                picture.load()
                return Samples(picture if picture.mode in ("L", "RGB", "CMYK") else picture.convert("RGB"), encoded, True)
        except Exception:
            return Samples(None, encoded, True)
    width, height = size
    for channels, mode in SAMPLE_MODES.items():
        if left == [] and bits in (1, 8) and len(data) == math.ceil(width * channels * bits / 8) * height:
            if bits == 1:
                return Samples(Image.frombytes("1", size, data).convert("L"), encoded, False) if channels == 1 else Samples(None, encoded, False)
            return Samples(Image.frombytes(mode, size, data), encoded, False)
    return Samples(None, encoded, False)


def raw_parms(value: object) -> object:
    """pdfminer's resolved parameters as raw.py writes a dictionary: keys and values alternating."""
    value = resolve1(value)
    return [item for key, each in value.items() for item in (key, resolve1(each))] if isinstance(value, dict) else None


def stored(item: LTImage) -> Samples:
    attrs = {INLINE_KEYS.get(key, key): value for key, value in item.stream.attrs.items()}
    pairs = item.stream.get_filters()
    filters = [FULL_NAMES.get(name.name, name.name) if isinstance(name, PSLiteral) else None for name, _ in pairs]
    bits = 1 if resolve1(attrs.get("ImageMask", False)) else int(resolve1(attrs.get("BitsPerComponent", 8)))
    return samples(item.stream.rawdata, filters, [raw_parms(parms) for _, parms in pairs],
                   (int(resolve1(attrs["Width"])), int(resolve1(attrs["Height"]))), bits)


def pdfium_images(pdf: bytes) -> list[list[Image.Image]]:
    """Every image each page draws, in the order it draws them, form XObjects included: its own
    pixels as PDFium decodes them, unturned."""
    return [[image.get_bitmap(render=False).to_pil().convert("RGB") for image in page.get_objects(filter=[pypdfium2.raw.FPDF_PAGEOBJ_IMAGE])]
            for page in pypdfium2.PdfDocument(pdf)]


def pictures(pdf: bytes) -> dict[Picture, Drawn]:
    """Every picture of the file by (1-based page, index). pdfminer finds each, where it is drawn and
    its stream; PDFium, which reads one-bit, JBIG2 and JPEG 2000 pictures, decodes it."""
    found = {}
    for number, (placed, decoded) in enumerate(zip(map(page_images, pages(pdf)), pdfium_images(pdf), strict=True), start=1):
        if len(placed) != len(decoded):
            raise LookupError(f"pdfminer finds {len(placed)} pictures on page {number} and PDFium {len(decoded)}")
        for index, ((matrix, item), picture) in enumerate(zip(placed, decoded)):
            # PDFium gives the place of a picture inside a form XObject in the form's own space, so the
            # two are paired by their order and checked by their size in pixels.
            if tuple(item.srcsize) != picture.size:
                raise LookupError(f"pdfminer and PDFium read picture {index} of page {number} at different sizes")
            found[(number, index)] = Drawn(upright(picture, matrix), turn_of(matrix), stored(item))
    return found


# `true` or `false` as a word: after and before PDF white space (NUL included) or a delimiter.
BOOLEAN = re.compile(rb"(?<![^\0\t\n\f\r /<>\[\]()])(true|false)(?![^\0\t\n\f\r /<>\[\]()%])")


def every_stream(pdf: bytes) -> list[tuple[int, Samples]]:
    """Every stream in the file's bytes that has a width and a height, in any revision, drawn or not,
    reachable or not, by where it starts and with its stored samples."""
    found, previous = [], 0
    for match in raw.STREAM.finditer(pdf):
        # raw.py's tokens read no booleans, which would set the keys after one out of step.
        head = raw.dictionary(BOOLEAN.sub(lambda word: b"1" if word.group(1) == b"true" else b"0", pdf[previous : match.start()]))
        previous = match.end()
        width, height, bits = head.get("Width"), head.get("Height"), head.get("BitsPerComponent")
        if not (isinstance(width, float) and isinstance(height, float)):
            continue
        parms = head.get("DecodeParms")
        parms = parms if isinstance(parms, list) and not (parms and isinstance(parms[0], str)) else [parms]
        bits = 1 if head.get("ImageMask") == 1 else int(bits) if isinstance(bits, float) else 8
        found.append((match.start(), samples(match.group(1), raw.filters_of(head), parms, (int(width), int(height)), bits)))
    return found


def pixel_span(box: list[float]) -> tuple[int, int, int, int]:
    """The pixels a box overlaps by more than an edge, as a Pillow box."""
    x0, y0, x1, y1 = box
    return math.floor(x0), math.floor(y0), math.ceil(x1), math.ceil(y1)


def region_mask(size: tuple[int, int], boxes: list[list[float]]) -> Image.Image:
    """255 on every pixel a box overlaps, 0 elsewhere."""
    mask = Image.new("L", size, 0)
    for box in boxes:
        mask.paste(255, pixel_span(box))
    return mask


def counted(mask: Image.Image) -> int:
    return mask.histogram()[255]


def largest_change(before: Image.Image, after: Image.Image) -> Image.Image:
    """Each pixel's largest change of any channel, 0 to 255."""
    bands = ImageChops.difference(before, after).split()
    largest = bands[0]
    for band in bands[1:]:
        largest = ImageChops.lighter(largest, band)
    return largest


def above(levels: Image.Image, limit: int) -> Image.Image:
    return levels.point(lambda level: 255 if level > limit else 0)


def changed(before: Image.Image, after: Image.Image, levels: int) -> Image.Image:
    """255 on every pixel with a channel changed by more than `levels`, 0 elsewhere."""
    return above(largest_change(before, after), levels)


def paper(picture: Image.Image, ring: Image.Image | None) -> Image.Image:
    """The paper around a value, as a picture of its colour: each channel's most common level among
    the pixels `ring` marks (`ring_of`), so a page's lighting or a shaded row is the paper there;
    over the whole picture where it marks none."""
    levels = picture.histogram(mask=ring if ring is not None and counted(ring) else None)
    colour = tuple(max(range(256), key=lambda level: levels[band * 256 + level]) for band in range(len(picture.getbands())))
    return Image.new(picture.mode, picture.size, colour if len(colour) > 1 else colour[0])


def ink_of(picture: Image.Image, levels: int, ring: Image.Image | None) -> Image.Image:
    """255 on every pixel of ink: one that differs from the paper by more than `levels` in a channel,
    the light edge of a letter included."""
    return changed(picture, paper(picture, ring), levels)


def colour_among(picture: Image.Image, mask: Image.Image) -> tuple[int, ...]:
    """Each channel's most common level among the pixels `mask` marks."""
    levels = picture.histogram(mask=mask)
    return tuple(max(range(256), key=lambda level: levels[band * 256 + level]) for band in range(len(picture.getbands())))


def reached(unchanged: Image.Image, regions: Image.Image) -> Image.Image:
    """255 on every pixel that output left unchanged and joined, through unchanged pixels, to the
    picture outside every region: what a writer left as it was around and beyond the values."""
    bounds = regions.getbbox()
    if bounds is None:
        return unchanged
    x0, y0, x1, y1 = bounds
    crop = (max(0, x0 - 2), max(0, y0 - 2), min(regions.width, x1 + 2), min(regions.height, y1 + 2))
    kept, inside = unchanged.crop(crop), regions.crop(crop)
    joined = ImageChops.subtract(kept, inside)
    for _ in range(kept.width + kept.height):
        grown = ImageChops.multiply(joined.filter(ImageFilter.MaxFilter(3)), kept)
        if ImageChops.difference(grown, joined).getbbox() is None:
            break
        joined = grown
    result = ImageChops.subtract(unchanged, regions)
    result.paste(joined, crop[:2])
    return result


def left_in_pixels(before: Image.Image, after: Image.Image, levels: int, ring: Image.Image | None, boxes: list[list[float]],
                   regions: Image.Image) -> Image.Image:
    """255 where ink is left. Ink is removed where it moved by more than `levels` and by at least SHARE
    of its contrast with the paper; or, in a `must` box whose own paper the output changed, where it
    now matches that changed paper and no unchanged pixels join it to the picture outside every
    region (`regions` marks them all). A blank, a box or a stand-in removes it, also light letters on
    a dark fill blanked white and letters under a box with a label; a veil moves it by a little and
    leaves it, and a blank or box drawn short of the letters leaves those it does not reach."""
    contrast = largest_change(before, paper(before, ring))
    moved = largest_change(before, after)
    needed = contrast.point(lambda level: math.ceil(level * SHARE))
    removed = ImageMath.lambda_eval(lambda x: (x["moved"] > levels) * (x["moved"] >= x["needed"]) * 255, moved=moved, needed=needed).convert("L")
    ink = above(contrast, levels)
    moved_at_all = above(moved, levels)
    cut_off = ImageChops.invert(reached(ImageChops.invert(moved_at_all), regions))
    for box in boxes:
        inside = region_mask(before.size, [box])
        repainted = ImageChops.multiply(ImageChops.subtract(inside, ink), moved_at_all)
        if not counted(repainted):
            continue
        now = colour_among(after, repainted)
        on_paper = ImageChops.invert(changed(after, Image.new(after.mode, after.size, now if len(now) > 1 else now[0]), levels))
        removed = ImageChops.lighter(removed, ImageChops.multiply(ImageChops.multiply(on_paper, cut_off), inside))
    return ImageChops.invert(removed)


def left_in_samples(before: Samples, after: Samples, turn: Turn, levels: int, region: Image.Image, ink: Image.Image, ring: Image.Image | None) -> Image.Image | None:
    """255 on every pixel whose stored samples `after` keeps from `before`, upright: equal, or, where a
    lossy filter stores either, moved by less than the threshold below; None where `after` does not
    hold the value whose
    `must` regions `region` marks and whose ink `ink` marks. Samples the checker can't decode are
    held when their encoded bytes are the same.

    `after` holds the value when it is stored at the same size and with the same channels as
    `before`, keeps more of the value's ink inside its regions than it changes pixels there by half
    the ink's median contrast in the samples or more, so that a JPEG's ringing is no change, and
    keeps a larger share of the ink than it changes of the paper inside the boxes: a
    copy keeps the ink, whole, re-encoded, cropped, repainted around it, or under another palette
    or /Decode; another page of a scan, whose ink falls on some of the same places, changes more
    than it keeps. A lossless copy whose levels were all shifted is another picture."""
    if before.image is None or after.image is None:
        return Image.new("L", region.size, 255) if before.encoded == after.encoded else None
    if before.image.size != after.image.size or before.image.mode != after.image.mode:
        return None
    lossy = before.lossy or after.lossy
    within = levels if lossy else 0
    was, now = turned(before.image, turn), turned(after.image, turn)
    # The ink's contrast in the samples' own terms: for a palette's indexes, a step of one index.
    shift = max(within, median_shift(was, ring, ink) - 1)
    moved = ImageChops.multiply(region, changed(was, now, shift))
    # A lossy copy blurs the ink's edges and its colours (4:2:0 chroma), so there ink kept is ink
    # moved by less than the shift; a lossless one keeps it exactly.
    kept = ImageChops.invert(changed(was, now, shift if lossy else 0))
    box_paper = ImageChops.subtract(region, ink)
    ink_kept, paper_moved = counted(ImageChops.multiply(ink, kept)), counted(ImageChops.multiply(box_paper, moved))
    # The letters keep their shape only where their paper is kept as well: light letters whose dark
    # fill was blanked white keep their own samples, but no longer show.
    if ink_kept <= counted(moved) or (counted(box_paper) and ink_kept * counted(box_paper) <= paper_moved * counted(ink)):
        return None
    return kept


def median_shift(picture: Image.Image, ring: Image.Image | None, ink: Image.Image) -> int:
    """SHARE of the median contrast of the value's ink with the paper: a change smaller than this,
    such as a JPEG's ringing, is no change to the value's letters."""
    counts = largest_change(picture, paper(picture, ring)).histogram(mask=ink)
    half, seen = (sum(counts) + 1) // 2, 0
    for level, count in enumerate(counts):
        seen += count
        if seen >= half:
            return math.ceil(level * SHARE)
    return 0


def ring_of(size: tuple[int, int], boxes: list[list[float]], every_box: list[list[float]], slices: list[list[float]]) -> Image.Image:
    """The pixels the paper around a value is read from: those of its own slices, the ones that meet
    its boxes and no other value's, outside every value's boxes."""
    others = [box for box in every_box if box not in boxes]
    meets = lambda each, among: any(overlaps(tuple(each), tuple(box)) for box in among)
    own = [each for each in slices if meets(each, boxes) and not meets(each, others)]
    return ImageChops.subtract(region_mask(size, own), region_mask(size, every_box))


def by_picture(regions: list[dict], at: Callable[[dict], Picture]) -> dict[Picture, list[list[float]]]:
    grouped: dict[Picture, list[list[float]]] = {}
    for region in regions:
        grouped.setdefault(at(region), []).append(region["box"])
    return grouped


def picture_at(region: dict) -> Picture:
    return region["picture"]["page"], region["picture"]["index"]


def the_file(region: dict) -> Picture:
    return 1, 0


def judged(must: list[dict], may: list[dict], tolerance: float, before: dict[Picture, Drawn], after: dict[Picture, Drawn],
           at: Callable[[dict], Picture], levels: int, streams: list[tuple[int, Samples]] | None = None) -> list[str]:
    """`ink` and `image-ink` once their pictures are read. Every picture is there at its size. For
    each value, the ink left in its `must` regions is at most `tolerance` of its ink there: left in
    the pixels as decoded, or in the drawn picture's stored samples, and in no other stream's samples
    either. Every pixel outside the regions is unchanged within `levels`."""
    reasons = []
    for picture in before.keys() - after.keys():
        reasons.append(f"the output has no picture {picture[1]} on page {picture[0]}")
    for picture in after.keys() - before.keys():
        reasons.append(f"the output has a picture {picture[1]} on page {picture[0]} the input has not")
    for picture in before.keys() & after.keys():
        if before[picture].pixels.size != after[picture].pixels.size:
            reasons.append(f"picture {picture[1]} of page {picture[0]} is {after[picture].pixels.size} pixels, not {before[picture].pixels.size}")
    if reasons:
        return reasons
    unknown = {at(region) for value in must for region in value["regions"]} | {at(region) for region in may}
    if unknown - before.keys():
        return [f"a region names a picture the input has not: {sorted(unknown - before.keys())}"]
    if not 0 <= tolerance <= INK_TOLERANCE:
        return [f"a tolerance of {tolerance} is not between 0 and {INK_TOLERANCE}"]
    every = by_picture([region for value in must for region in value["regions"]] + may, at)
    slices, letters = by_picture(may, at), by_picture([region for value in must for region in value["regions"]], at)
    for value in must:
        name, ink, left, kept_by = value["value"], 0, 0, {}
        for picture, boxes in by_picture(value["regions"], at).items():
            was, now = before[picture], after[picture]
            region = region_mask(was.pixels.size, boxes)
            ring = ring_of(was.pixels.size, boxes, letters[picture], slices.get(picture, []))
            mine = ImageChops.multiply(ink_of(was.pixels, levels, ring), region)
            here = left_in_pixels(was.pixels, now.pixels, levels, ring, boxes, region_mask(was.pixels.size, every[picture]))
            kept = left_in_samples(was.stored, now.stored, was.turn, levels, region, mine, ring) if was.stored and now.stored else None
            if kept is not None:
                here = ImageChops.lighter(here, kept)
            ink, left = ink + counted(mine), left + counted(ImageChops.multiply(mine, here))
            for start, other in streams or []:
                kept = left_in_samples(was.stored, other, was.turn, levels, region, mine, ring) if was.stored else None
                if kept is not None:
                    kept_by[start] = kept_by.get(start, 0) + counted(ImageChops.multiply(mine, kept))
        if ink == 0:
            reasons.append(f"the regions of {name!r} hold no ink in the input")
            continue
        if left > tolerance * ink:
            reasons.append(f"{left} of the {ink} ink pixels of {name!r} are left in its regions, more than {tolerance:.0%}")
        reasons += [f"the stream at byte {start} still stores {count} of the {ink} ink pixels of {name!r}"
                    for start, count in sorted(kept_by.items()) if count > tolerance * ink]
    for picture in sorted(before):
        moved = counted(ImageChops.subtract(changed(before[picture].pixels, after[picture].pixels, levels),
                                            region_mask(before[picture].pixels.size, every.get(picture, []))))
        if moved:
            reasons.append(f"{moved} pixels of picture {picture[1]} on page {picture[0]} changed outside its regions")
    return reasons


def ink(source: bytes, output: bytes, must: list[dict], may: list[dict], tolerance: float = INK_TOLERANCE) -> list[str]:
    """A PDF's pictures: for each value, at most `tolerance` of its ink in its `must` regions is left,
    in the pictures as PDFium decodes them, in their stored samples, or in any stream of the output;
    every picture is unchanged within 8 levels a channel outside the regions. Nothing is asked of a
    `may` region."""
    return judged(must, may, tolerance, pictures(source), pictures(output), picture_at, PICTURE_LEVELS, every_stream(output))


def file_picture(data: bytes) -> dict[Picture, Drawn]:
    return {(1, 0): Drawn(images.pixels(data), None, None)}


def image_ink(source: bytes, output: bytes, must: list[dict], may: list[dict], outside: int, tolerance: float = INK_TOLERANCE) -> list[str]:
    """`ink` for an image file, whose regions name no picture, with `outside` levels a channel in place
    of 8, judged on its pixels."""
    if images.kind(output) is None:
        return ["the output is not a PNG, JPEG or WebP file"]
    return judged(must, may, tolerance, file_picture(source), file_picture(output), the_file, outside)


# The pieces each encoder the app uses writes (docs/designs/ocr-and-images.md, T39): MuPDF's PNG writer
# IHDR, pHYs, IDAT and IEND; MuPDF's JPEG writer a JFIF APP0 with no thumbnail, then DQT, SOF2, DHT and
# SOS; Chrome's lossless WebP VP8X, ICCP and VP8L, the ICCP cut by the app. PLTE is the one other
# piece a PNG needs to be drawn.
IMAGE_PIECES = {"png": {"IHDR", "PLTE", "IDAT", "IEND", "pHYs"}, "webp": {"VP8X", "VP8L"}}
BARE_JFIF = re.compile(rb"JFIF\x00\x01[\x00-\x02][\x00-\x02].{4}\x00\x00", re.DOTALL)


def image_data(output: bytes) -> list[str]:
    """The image file holds only the pieces its format needs and its encoder's own, and nothing after
    its end marker."""
    found = images.kind(output)
    if found is None:
        return ["the output is not a PNG, JPEG or WebP file"]
    try:
        walked = images.pieces(output)
    except ValueError as error:
        return [f"the output's pieces can't be read: {error}"]
    if found == "jpeg":
        # The JPEG writer's own JFIF header, first and alone, is the one APPn segment kept.
        segments = [name for name, _ in walked.pieces]
        reasons = jpeg_metadata(output)
        if segments[0] == "APP0" and segments.count("APP0") == 1 and BARE_JFIF.fullmatch(walked.pieces[0][1]):
            reasons.remove("an APP0 segment")
        # jpeg_metadata keeps Adobe's APP14 inside a PDF, and reports any other; the JPEG writer writes none.
        adobe = [body for name, body in walked.pieces if name == "APP14" and body.startswith(b"Adobe") and len(body) == 12]
        return [f"the output holds {each}" for each in reasons] + ["the output holds an Adobe APP14 segment" for _ in adobe]
    reasons = [f"the output holds a {name!r} chunk" for name, _ in walked.pieces if name not in IMAGE_PIECES[found]]
    if walked.after_end:
        reasons.append(f"the output holds {walked.after_end} bytes after its end")
    return reasons
