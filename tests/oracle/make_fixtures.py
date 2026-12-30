"""Writes the fixture files into fixtures/: PDFs by hand, byte by byte, and phase 7's pictures of text.

Every fixture is synthetic. Each builder can also write a "cleaned" variant, made
the way a correct redaction should come out, which the checker's own tests use to
show that each check passes on a clean file and fails on an unclean one.

Run: uv run --project tests/oracle python tests/oracle/make_fixtures.py
"""

import base64
import io
import json
import math
import re
import zlib
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from pdfminer.fontmetrics import FONT_METRICS
from PIL import Image, ImageChops, ImageDraw, ImageFont

import text_leaks

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"

# Helvetica advance widths (AFM, 1/1000 em), by character.
HELVETICA: dict[str, int] = FONT_METRICS["Helvetica"][1]


def width(text: str, size: float) -> float:
    return sum(HELVETICA[c] for c in text) * size / 1000


def stream(entries: str, data: bytes, compress: bool = False) -> bytes:
    if compress:
        data = zlib.compress(data)
        entries += " /Filter /FlateDecode"
    return b"<< " + entries.encode() + b" /Length %d >>\nstream\n" % len(data) + data + b"\nendstream"


def write_pdf(objects: list[bytes], trailer: str) -> bytes:
    out = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d %s >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, trailer.encode(), xref)
    return bytes(out)


def append_revision(pdf: bytes, number: int, body: bytes, size: int, trailer: str) -> bytes:
    """An incremental update that replaces object `number`, as an editor saving in place would."""
    previous = int(pdf.rsplit(b"startxref", 1)[1].split()[0])
    out = bytearray(pdf)
    offset = len(out)
    out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 1\n0000000000 65535 f \n%d 1\n%010d 00000 n \n" % (number, offset)
    out += b"trailer\n<< /Size %d /Prev %d %s >>\nstartxref\n%d\n%%%%EOF\n" % (size, previous, trailer.encode(), xref)
    return bytes(out)


def page_objects(page: str, content: bytes, resources: str = "/Font << /F1 4 0 R >>") -> list[bytes]:
    """Objects 1 to 5: catalog, pages, the page, Helvetica, and the page's content."""
    return [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R {page} /Resources << {resources} >> /Contents 5 0 R >>".encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        content,
    ]


def line(x: float, y: float, size: float, text: str) -> str:
    return f"BT /F1 {size} Tf {x} {y} Td ({text}) Tj ET\n"


def cleaned_line(x: float, y: float, size: float, before: str, word: str, after: str) -> str:
    """The line with `word` deleted, the rest kept in place, and a filled box where it was."""
    left = x + width(before, size)
    box = f"0 g {left:.2f} {y - 0.3 * size:.2f} {width(word, size):.2f} {1.3 * size:.2f} re f\n"
    gap = sum(HELVETICA[c] for c in word)
    return f"BT /F1 {size} Tf {x} {y} Td [({before}) -{gap} ({after})] TJ ET\n" + box


# one-word.pdf: "Jane Roe" once in the page text, between neighbours on its line,
# and again in Info, in XMP and in an incremental update of Info.
ONE_WORD_LINES = [(72, 700, 12, "Claim reference 7731, for the attention of the claimant."),
                  (72, 660, 12, "We will reply within ten working days.")]
ONE_WORD = ("Dear ", "Jane Roe", ", thank you for writing to us.")
XMP = (b'<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>'
       b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
       b'<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>Jane Roe</rdf:li>'
       b'</rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>')


def one_word(cleaned: bool = False) -> bytes:
    text = "".join(line(*spec) for spec in ONE_WORD_LINES)
    text += cleaned_line(72, 680, 12, *ONE_WORD) if cleaned else line(72, 680, 12, "".join(ONE_WORD))
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", text.encode(), compress=True))
    if cleaned:
        return write_pdf(objects, "/Root 1 0 R")
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R /Metadata 7 0 R >>"
    objects.append(b"<< /Title (Letter to Jane Roe) /Author (Jane Roe) >>")
    objects.append(stream("/Type /Metadata /Subtype /XML", XMP))
    pdf = write_pdf(objects, "/Root 1 0 R /Info 6 0 R")
    return append_revision(pdf, 6, b"<< /Title (Letter to Jane Roe, revised) /Author (Jane Roe) >>",
                           len(objects) + 1, "/Root 1 0 R /Info 6 0 R")


# tj-strings.pdf: one-word.pdf's lines, with the line holding "Jane Roe" drawn as a TJ array
# whose first string runs on past the name, and a kerning number later in the line. Removing a
# word from the middle of a TJ string must leave the rest of the line where it was.
def tj_strings() -> bytes:
    text = "".join(line(*spec) for spec in ONE_WORD_LINES)
    text += f"BT /F1 12 Tf 72 680 Td [({''.join(ONE_WORD)[:-11]}) 20 ({''.join(ONE_WORD)[-11:]})] TJ ET\n"
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", text.encode(), compress=True)), "/Root 1 0 R")


# image.pdf: a 64 x 48 RGB image drawn at user space [100 400 356 592], 4 points a pixel.
IMAGE_SIZE = (64, 48)
IMAGE_RECT = (100, 400, 356, 592)
# The half a test blanks: the image's left 32 pixel columns, user space [100 400 228 592].
IMAGE_BLANKED = (100, 400, 228, 592)


def image_pixels(blank_left_columns: int = 0) -> bytes:
    w, h = IMAGE_SIZE
    return bytes(
        value
        for y in range(h)
        for x in range(w)
        for value in ((0, 0, 0) if x < blank_left_columns else (x * 4, y * 5, 128 + (x + y) % 64))
    )


def image(cleaned: bool = False) -> bytes:
    x0, y0, x1, y1 = IMAGE_RECT
    content = line(100, 620, 14, "Applicant photograph") + f"q {x1 - x0} 0 0 {y1 - y0} {x0} {y0} cm /Im1 Do Q\n"
    pixels = image_pixels(32 if cleaned else 0)
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()),
                           "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >>")
    w, h = IMAGE_SIZE
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} "
                          "/ColorSpace /DeviceRGB /BitsPerComponent 8", pixels, compress=True))
    return write_pdf(objects, "/Root 1 0 R")


# rotated-cropped.pdf: /Rotate 90 and a CropBox inset 36 points from the MediaBox.
ROTATED_LINES = [(100, 470, 14, "Sort code 40-12-77")]
ROTATED_WORD = ("Account holder: Amara ", "Okonkwo", "")


def rotated_cropped(cleaned: bool = False) -> bytes:
    text = "".join(line(*spec) for spec in ROTATED_LINES)
    text += cleaned_line(100, 500, 14, *ROTATED_WORD) if cleaned else line(100, 500, 14, "".join(ROTATED_WORD))
    objects = page_objects("/MediaBox [0 0 612 792] /CropBox [36 36 576 756] /Rotate 90", stream("", text.encode()))
    return write_pdf(objects, "/Root 1 0 R")


# cross-page.pdf: "Jane" ends page 1 and "Roe," starts page 2. Each page draws its running
# header after the body, as many generators do, and a page-number footer. Page 2 also has two
# short side-by-side columns, and page 3 closes the letter.
CROSS_PAGE_HEADER = (72, 760, 9, "Agreement 2026")
CROSS_PAGE = [
    [(72, 700, 12, "Claim reference 7731 for the claimant."), (72, 680, 12, "The agreement was signed by Jane")],
    [(72, 700, 12, "Roe, on behalf of the claimant."),
     (72, 640, 12, "Left column one"), (72, 625, 12, "Left column two"),
     (320, 640, 12, "Right column one"), (320, 625, 12, "Right column two")],
    [(72, 700, 12, "Closing words of the claim.")],
]


def cross_page() -> bytes:
    contents = []
    for number, body in enumerate(CROSS_PAGE, start=1):
        text = "".join(line(*spec) for spec in body) + line(*CROSS_PAGE_HEADER) + line(72, 40, 9, f"Page {number} of 3")
        contents.append(stream("", text.encode()))
    page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 6 0 R >> >> /Contents %d 0 R >>"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>",
        (page % 7).encode(),
        (page % 8).encode(),
        (page % 9).encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        *contents,
    ]
    return write_pdf(objects, "/Root 1 0 R")


def mask_pixels(blank_left_columns: int = 0) -> bytes:
    """A filled circle: the shape a soft mask can carry on its own, like a signature's."""
    w, h = IMAGE_SIZE
    return bytes(255 if x < blank_left_columns or (x - 24) ** 2 + (y - 24) ** 2 < 18 ** 2 else 0
                 for y in range(h) for x in range(w))


def masked_image(cleaned: bool = False) -> bytes:
    """image.pdf's image and place, with a soft mask whose circle crosses the left half."""
    x0, y0, x1, y1 = IMAGE_RECT
    content = line(100, 620, 14, "Applicant signature") + f"q {x1 - x0} 0 0 {y1 - y0} {x0} {y0} cm /Im1 Do Q\n"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()),
                           "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >>")
    w, h = IMAGE_SIZE
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} "
                          "/ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 7 0 R",
                          image_pixels(32 if cleaned else 0), compress=True))
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} "
                          "/ColorSpace /DeviceGray /BitsPerComponent 8", mask_pixels(32 if cleaned else 0), compress=True))
    return write_pdf(objects, "/Root 1 0 R")


# table.pdf: a two-column table drawn row by row, so reading order runs across each row
# before the next. Text above and below it starts left of the table's cells, and one cell
# ends with a short line, as in real documents.
TABLE = [("Engagement", ["Design and build"]),
         ("Duration", ["Three months from the start,", "in four parts"]),
         ("Monthly fee", ["Fifty thousand rupees each month"])]


# long.pdf: nine pages with one line each, for tests that scroll through more pages than the
# app keeps drawn at full detail.
LONG_PAGES = 9


def long_document() -> bytes:
    first_content = 3 + LONG_PAGES + 1
    page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 %d 0 R >> >> /Contents %d 0 R >>"
    kids = " ".join(f"{3 + n} 0 R" for n in range(LONG_PAGES))
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {LONG_PAGES} >>".encode(),
        *[(page % (3 + LONG_PAGES, first_content + n)).encode() for n in range(LONG_PAGES)],
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        *[stream("", line(72, 700, 12, f"Page {n + 1} of {LONG_PAGES}").encode()) for n in range(LONG_PAGES)],
    ]
    return write_pdf(objects, "/Root 1 0 R")


def table() -> bytes:
    text = line(64, 730, 12, "Terms of the engagement")
    for row, (left, right) in enumerate(TABLE):
        y = 700 - 32 * row
        text += line(72, y, 12, left) + "".join(line(320, y - 14 * n, 12, part) for n, part in enumerate(right))
    text += line(64, 590, 12, "Fees are payable monthly.")
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", text.encode())), "/Root 1 0 R")


# letter-a.pdf and letter-b.pdf: two letters in one project, naming the same person and account.
# B writes them in other case, spacing, line breaks and number grouping, and has "Monroe", which
# "Roe" must not match, and "91234 5678", which "1234 5678" must not match.
LETTER_A = [(700, "Jane Roe wrote to us about the claim."), (680, "1234 5678 is the account she named."),
            (660, "Roe signed the form in person."), (640, "We will reply within ten working days.")]
LETTER_B = [(700, "Statement by JANE  ROE about the claim."),
            (680, "Her account 1234-5678 was closed, and 1234.5678 too."),
            (660, "She lives on Monroe Street."), (640, "The form was signed by Jane"), (626, "Roe in person."),
            (600, "Ref 91234 5678 is not hers.")]


def letter_text(lines: list[tuple[int, str]]) -> str:
    return "".join(line(72, y, 12, words) for y, words in lines)


def letter(lines: list[tuple[int, str]]) -> bytes:
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", letter_text(lines).encode())), "/Root 1 0 R")


# line-feed-glyph.pdf: a font that names byte 10's glyph uni000A, so a line break is drawn as a
# glyph with a box, as some typesetters do. It follows "Jane Roe" on one line.
LINE_FEED = [(700, "Dear Jane Roe\\n thank you for writing to us."), (680, "We will reply within ten working days.")]


def line_feed_glyph() -> bytes:
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", letter_text(LINE_FEED).encode()))
    objects[3] = (b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding"
                  b" << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [10 /uni000A] >> >>")
    return write_pdf(objects, "/Root 1 0 R")


# logo-a.pdf and logo-b.pdf: one logo, drawn whole in A and copied about B, for spreading a box
# over part of an image. B draws the same pixels at half size and again a quarter turned, a
# copy re-saved as a JPEG, and a different image of the same size. It also draws the logo off the
# page, where it shows nothing and so gets no box.
LOGO_SIZE = (96, 64)
LOGO_A = (100, 500, 388, 692)
LOGO_B_HALF = "144 0 0 96 100 550"
LOGO_B_TURNED = "0 144 -96 0 400 550"
LOGO_B_RESAVED = (100, 250, 388, 442)
LOGO_B_OTHER = (420, 300, 564, 396)


# The left 90% of the logo, 86.4 of its 96 columns, as a box spread from A blanks it: every
# column the box touches.
LOGO_BLANKED_COLUMNS = 87


def logo_pixels(other: bool = False, blank_left_columns: int = 0) -> bytes:
    """Red rings and a bar on cream; with `other`, red diagonal stripes and a band instead."""
    w, h = LOGO_SIZE

    def red(x: int, y: int) -> bool:
        if other:
            return (x + y) % 16 < 8 or 20 < y < 30
        return int(((x - 30) ** 2 + (y - 32) ** 2) ** 0.5 / 6) % 2 == 0 or (60 < x < 88 and 12 < y < 52)

    def colour(x: int, y: int) -> tuple[int, int, int]:
        if x < blank_left_columns:
            return (0, 0, 0)
        return (200, 30, 40) if red(x, y) else (240, 240, 230)

    return bytes(value for y in range(h) for x in range(w) for value in colour(x, y))


def logo_jpeg() -> bytes:
    import io

    from PIL import Image

    out = io.BytesIO()
    # Without chroma subsampling, so Pillow and MuPDF decode it to the same pixels.
    Image.frombytes("RGB", LOGO_SIZE, logo_pixels()).save(out, "JPEG", quality=75, subsampling=0)
    return out.getvalue()


def image_stream(pixels: bytes, size: tuple[int, int] = LOGO_SIZE) -> bytes:
    return stream(f"/Type /XObject /Subtype /Image /Width {size[0]} /Height {size[1]} "
                  "/ColorSpace /DeviceRGB /BitsPerComponent 8", pixels, compress=True)


def placed(rect: tuple[int, int, int, int]) -> str:
    x0, y0, x1, y1 = rect
    return f"{x1 - x0} 0 0 {y1 - y0} {x0} {y0}"


def logo_a() -> bytes:
    content = (line(100, 720, 14, "Acme Ltd") + f"q {placed(LOGO_A)} cm /Im1 Do Q\n"
               + line(100, 450, 12, "Reference 4471"))
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()),
                           "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >>")
    objects.append(image_stream(logo_pixels()))
    return write_pdf(objects, "/Root 1 0 R")


def logo_b(cleaned: bool = False) -> bytes:
    """With `cleaned`, the shared logo's left 90% is blanked, as at both its places."""
    content = (line(100, 720, 14, "Acme Ltd invoice") + f"q {LOGO_B_HALF} cm /Im1 Do Q\nq {LOGO_B_TURNED} cm /Im1 Do Q\n"
               + f"q {placed(LOGO_B_RESAVED)} cm /Im2 Do Q\nq {placed(LOGO_B_OTHER)} cm /Im3 Do Q\n"
               + "q 144 0 0 96 700 900 cm /Im1 Do Q\n")
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()),
                           "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R /Im2 7 0 R /Im3 8 0 R >>")
    w, h = LOGO_SIZE
    objects += [image_stream(logo_pixels(blank_left_columns=LOGO_BLANKED_COLUMNS if cleaned else 0)),
                stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB "
                       "/BitsPerComponent 8 /Filter /DCTDecode", logo_jpeg()),
                image_stream(logo_pixels(other=True))]
    return write_pdf(objects, "/Root 1 0 R")


# signatures.pdf: a signature drawn as a stencil mask (ImageMask), as scanned signatures often
# are, and a black logo whose shape lives in its soft mask; page 1 draws each whole, page 2 at
# half size elsewhere.
SIGNATURE_PAGE_1 = ("192 0 0 128 100 500", "192 0 0 128 100 200")
SIGNATURE_PAGE_2 = ("96 0 0 64 300 600", "96 0 0 64 300 300")


def signatures() -> bytes:
    w, h = LOGO_SIZE
    shape = logo_pixels()
    inked = [shape[i * 3] == 200 for i in range(w * h)]
    # One bit a pixel, rows padded to a byte; a 0 is painted.
    stencil = bytes(sum((0 if inked[y * w + x + bit] else 1) << (7 - bit) for bit in range(8))
                    for y in range(h) for x in range(0, w, 8))
    page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Sig 5 0 R /Logo 6 0 R >> >> /Contents %d 0 R >>"
    draw = "q 0 0 0.6 rg {} cm /Sig Do Q\nq {} cm /Logo Do Q\n"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        (page % 8).encode(),
        (page % 9).encode(),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ImageMask true /BitsPerComponent 1", stencil, compress=True),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 7 0 R",
               bytes(w * h * 3), compress=True),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceGray /BitsPerComponent 8",
               bytes(255 if ink else 0 for ink in inked), compress=True),
        stream("", draw.format(*SIGNATURE_PAGE_1).encode()),
        stream("", draw.format(*SIGNATURE_PAGE_2).encode()),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# unmatchable-images.pdf: two pages drawing the same three images, none of which a box spreads
# from: one over the whole page, as a scan does; a patterned one 24 pixels a side; and a plain one.
SCAN_SIZE = (102, 132)
TINY_SIZE = (24, 24)
PLAIN_SIZE = (64, 64)


def unmatchable_images() -> bytes:
    w, h = SCAN_SIZE
    scan = bytes(value for y in range(h) for x in range(w)
                 for value in ((40, 40, 40) if 10 < x < 92 and y % 12 < 3 else (250, 250, 250)))
    tiny = bytes(value for y in range(24) for x in range(24) for value in ((200, 30, 40) if (x + y) % 8 < 4 else (240, 240, 230)))
    plain = bytes(value for _ in range(64 * 64) for value in (180, 180, 180))
    page = ("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            "/Resources << /XObject << /Scan 5 0 R /Tiny 6 0 R /Plain 7 0 R >> >> /Contents 8 0 R >>")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        page.encode(),
        page.encode(),
        image_stream(scan, SCAN_SIZE),
        image_stream(tiny, TINY_SIZE),
        image_stream(plain, PLAIN_SIZE),
        stream("", b"q 612 0 0 792 0 0 cm /Scan Do Q\nq 96 0 0 96 100 600 cm /Tiny Do Q\nq 128 0 0 128 300 600 cm /Plain Do Q\n"),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# image-spaces.pdf: one page of 32 x 24 images, 4 points a pixel, in the colour spaces image
# redaction converts each its own way: CMYK (blanked to 0, as it is subtractive), Indexed
# (blanked in its base RGB), Separation (blanked in CMYK, its alternate), and a 1 x 1 RGB image
# whose shape lives in a 32 x 24 soft mask, where redaction blanks the mask, not the image.
# Below them, a 32 x 24 RGB inline image.
SPACES_SIZE = (32, 24)
SPACES_RECTS = {"Cmyk": (100, 600, 228, 696), "Indexed": (300, 600, 428, 696),
                "Separation": (100, 400, 228, 496), "OnePixel": (300, 400, 428, 496)}
INLINE_RECT = (300, 200, 428, 296)
SEPARATION = "[/Separation /Spot /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0.2 0] /N 1 >>]"
# Four colours, then white for a blanked pixel.
PALETTE = bytes([200, 30, 40, 30, 120, 200, 240, 200, 40, 20, 20, 20, 255, 255, 255])


def space_samples(space: str, blank_left_columns: int) -> bytes:
    """The samples of one image; with `blank_left_columns`, those columns are white in its space."""
    w, h = SPACES_SIZE

    def sample(x: int, y: int) -> tuple[int, ...]:
        blank = x < blank_left_columns
        if space == "Cmyk":
            return (0, 0, 0, 0) if blank else (x * 8, y * 10, 40 + (x + y) % 50, 20)
        if space == "Indexed":
            return (4,) if blank else ((x // 4 + y // 4) % 4,)
        if space == "Separation":
            return (0,) if blank else (40 + x * 6,)
        if space == "Inline":
            return (255, 255, 255) if blank else (x * 8, y * 10, 90)
        # The soft mask: opaque where blanked, as image redaction leaves a mask.
        return (255,) if blank else ((x * 7 + y * 11) % 256,)

    return bytes(value for y in range(h) for x in range(w) for value in sample(x, y))


def image_spaces(cleaned: bool = False) -> bytes:
    w, h = SPACES_SIZE
    blank = w // 2 if cleaned else 0
    content = "".join(f"q {placed(rect)} cm /{name} Do Q\n" for name, rect in SPACES_RECTS.items())
    content += (f"q {placed(INLINE_RECT)} cm BI /W {w} /H {h} /CS /RGB /BPC 8 /F /AHx ID "
                f"{space_samples('Inline', blank).hex()}> EI Q\n")
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()),
                           "/XObject << /Cmyk 6 0 R /Indexed 7 0 R /Separation 8 0 R /OnePixel 9 0 R >>")
    head = f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8"
    objects += [
        stream(f"{head} /ColorSpace /DeviceCMYK", space_samples("Cmyk", blank), compress=True),
        stream(f"{head} /ColorSpace [/Indexed /DeviceRGB 4 <{PALETTE.hex()}>]", space_samples("Indexed", blank), compress=True),
        stream(f"{head} /ColorSpace {SEPARATION}", space_samples("Separation", blank), compress=True),
        stream("/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceRGB "
               "/SMask 10 0 R", bytes([30, 60, 160])),
        stream(f"{head} /ColorSpace /DeviceGray", space_samples("Mask", blank), compress=True),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# marked-text.pdf: one account number a line, each inside a different construct that text
# redaction carries through the content filter: marked content with a property list, a marked
# point, a clip, a layer that is on, and a form XObject.
MARKED_LINES = [
    ("Tagged ", "4400 1111", " here", "/Span <</Lang (en-GB)>> BDC\n{}EMC\n"),
    ("Header ", "4400 2222", " here", "/Artifact BMC\n{}EMC\n"),
    ("Point ", "4400 3333", " here", "/Pt <</Note (n)>> DP /Pt MP\n{}"),
    ("Clipped ", "4400 4444", " here", "q 60 {clip} 420 30 re W n\n{}Q\n"),
    ("Layer ", "4400 5555", " here", "/OC /On BDC\n{}EMC\n"),
]
MARKED_FORM = ("Form ", "4400 6666", " here")
MARKED_TOP = 700


def marked_text(cleaned: bool = False) -> bytes:
    def drawn(y: int, before: str, value: str, after: str) -> str:
        return cleaned_line(72, y, 12, before, value, after) if cleaned else line(72, y, 12, before + value + after)

    content = ""
    for index, (before, value, after, wrap) in enumerate(MARKED_LINES):
        y = MARKED_TOP - 20 * index
        content += wrap.replace("{clip}", str(y - 10)).format(drawn(y, before, value, after))
    content += "q /Fm Do Q\n"
    form_y = MARKED_TOP - 20 * len(MARKED_LINES)
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()),
                           "/Font << /F1 4 0 R >> /XObject << /Fm 6 0 R >> /Properties << /On 7 0 R >>")
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [7 0 R] /D << /ON [7 0 R] >> >> >>"
    objects += [
        stream("/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >>",
               drawn(form_y, *MARKED_FORM).encode()),
        b"<< /Type /OCG /Name (On) >>",
    ]
    return write_pdf(objects, "/Root 1 0 R")


# layer-rules.pdf: content on layer rules (optional content membership dictionaries) over one
# layer that is on and one that is off. Page 1's rule is /AnyOff, which is met because one layer
# is off, so its line is shown. Page 2's rule is /AllOn, which is not met, so its line is hidden;
# page 2 also draws a line on no layer, above it.
LAYER_PAGE_TWO = (72, 740, 12, "Page two")
LAYER_SHOWN = ("Statement ", "4400 7777", " here")
LAYER_HIDDEN = ("Hidden ", "4400 8888", " here")


def layer_rules(cleaned: bool = False) -> bytes:
    shown = cleaned_line(72, 700, 12, *LAYER_SHOWN) if cleaned else line(72, 700, 12, "".join(LAYER_SHOWN))
    page = ("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> "
            "/Properties << /Rule %d 0 R >> >> /Contents %d 0 R >>")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [8 0 R 9 0 R] /D << /ON [8 0 R] /OFF [9 0 R] >> >> >>",
        b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        (page % (10, 6)).encode(),
        (page % (11, 7)).encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", f"/OC /Rule BDC\n{shown}EMC\n".encode()),
        stream("", f"{line(*LAYER_PAGE_TWO)}/OC /Rule BDC\n{line(72, 700, 12, ''.join(LAYER_HIDDEN))}EMC\n".encode()),
        b"<< /Type /OCG /Name (On) >>",
        b"<< /Type /OCG /Name (Off) >>",
        b"<< /Type /OCMD /OCGs [8 0 R 9 0 R] /P /AnyOff >>",
        b"<< /Type /OCMD /OCGs [8 0 R 9 0 R] /P /AllOn >>",
    ]
    return write_pdf(objects, "/Root 1 0 R")


# content-strings.pdf: values hidden in a page's content stream, where no reader shows them:
# marked-content properties (ActualText, Alt, E), a marked point's properties, an extra key in
# an inline image's dictionary, a comment, and the operand of an unknown operator inside BX/EX.
# The cleaned variant is the content as a correct clean writes it.
CONTENT_STRINGS = {"actual-text": "4400 9001", "alt": "4400 9002", "expansion": "4400 9003",
                   "point": "4400 9004", "inline-key": "4400 9005", "comment": "4400 9006",
                   "unknown-operand": "4400 9007"}


def content_strings(cleaned: bool = False) -> bytes:
    v = CONTENT_STRINGS

    def marked(tag: str, key: str, value: str) -> str:
        return f"/{tag} BMC\n" if cleaned else f"/{tag} <</{key} ({value})>> BDC\n"

    note = "" if cleaned else f" /Note ({v['inline-key']})"
    content = "".join([
        marked("Span", "ActualText", v["actual-text"]), line(72, 700, 12, "Shown line one"), "EMC\n",
        marked("Figure", "Alt", v["alt"]), "0 0 1 rg 72 640 40 20 re f\nEMC\n",
        marked("Span", "E", v["expansion"]), line(72, 600, 12, "Shown abbreviation"), "EMC\n",
        "/Pt MP\n" if cleaned else f"/Pt <</Note ({v['point']})>> DP\n",
        f"q 40 0 0 40 72 520 cm BI /W 2 /H 2 /CS /G /BPC 8{note} /F /AHx ID 00ff80c0> EI Q\n",
        "" if cleaned else f"% {v['comment']}\n",
        "BX EX\n" if cleaned else f"BX ({v['unknown-operand']}) Frob EX\n",
        line(72, 480, 12, "Shown line two"),
    ])
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode())), "/Root 1 0 R")


def encrypted() -> bytes:
    import io

    import pikepdf

    pdf = pikepdf.open(io.BytesIO(write_pdf(
        page_objects("/MediaBox [0 0 612 792]", stream("", line(72, 700, 12, "Sealed file").encode())),
        "/Root 1 0 R")))
    out = io.BytesIO()
    pdf.save(out, encryption=pikepdf.Encryption(user="sealed-user", owner="sealed-owner", R=6))
    return out.getvalue()


# The files a test opens with a password (docs/designs/password-protected-pdfs.md, slice 2). Each is
# locked by pikepdf, so each comes out different on every run, as encrypted.pdf does; the plain file it
# is made from is what the checker compares the app's output with.
LOCKED_PASSWORD = "harbour ledger 42"
SCAN_PASSWORD = "quay-side-7"
# The accent is a letter of its own after the e (NFD). A test types it as one letter (NFC), which is another password.
ACCENT_PASSWORD = "cle\u0301-de-voute"


def locked(plain: bytes, password: str) -> bytes:
    import pikepdf

    out = io.BytesIO()
    with pikepdf.open(io.BytesIO(plain)) as pdf:
        # No object streams, so that a revision can be appended to it.
        pdf.save(out, encryption=pikepdf.Encryption(user=password, owner=f"{password} owner", R=6), object_stream_mode=pikepdf.ObjectStreamMode.disable)
    return out.getvalue()


# revisions.pdf: an earlier saved version of the page drew another stream, which the file still holds.
# Locking it as it is would merge the two versions, so locked-revisions.pdf is the first version
# locked, with the revision appended after that.
REVISIONS = {"now": "Balance 4400 9611", "before": "Balance 4400 9612"}


def first_revision() -> bytes:
    """The page draws the old stream; the catalog holds the new one too, since pikepdf leaves out what nothing refers to."""
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", line(72, 700, 12, REVISIONS["before"]).encode()))
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R /Kept 6 0 R >>"
    return write_pdf([*objects, stream("", line(72, 700, 12, REVISIONS["now"]).encode())], "/Root 1 0 R")


def revised_page(contents: int, parent: int = 2, font: int = 4) -> bytes:
    return (f"<< /Type /Page /Parent {parent} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 {font} 0 R >> >> "
            f"/Contents {contents} 0 R >>").encode()


def revisions() -> bytes:
    return append_revision(first_revision(), 3, revised_page(6), 7, "/Root 1 0 R")


def locked_revisions() -> bytes:
    import pikepdf

    first = locked(first_revision(), LOCKED_PASSWORD)
    with pikepdf.open(io.BytesIO(first), password=LOCKED_PASSWORD) as pdf:
        page = pdf.pages[0].obj
        numbers = [each.objgen[0] for each in (page, pdf.Root.Kept, page.Parent, page.Resources.Font.F1, pdf.Root)]
        size = int(pdf.trailer.Size)
    number, contents, parent, font, root = numbers
    # The page object holds no string and no stream, so nothing in it is encrypted. The trailer names the
    # same key as the first one, whose /Encrypt and /ID are taken as they are written there.
    trailer = first.rsplit(b"trailer", 1)[1].split(b"startxref", 1)[0].decode("latin-1")
    key = re.search(r"/Encrypt \d+ 0 R", trailer)
    ids = re.search(r"/ID \[.*?\]", trailer, re.DOTALL)
    assert key and ids, "pikepdf no longer writes the trailer this reads"
    return append_revision(first, number, revised_page(contents, parent, font), size, f"/Root {root} 0 R {key[0]} {ids[0]}")


# Read as it is committed: no builder makes it.
two_pages = (FIXTURES / "two-pages.pdf").read_bytes

LOCKED: dict[str, Callable[[], bytes]] = {
    "locked-letter": lambda: locked(one_word(), LOCKED_PASSWORD),
    "locked-letter-2": lambda: locked(two_pages(), LOCKED_PASSWORD),
    "locked-accent": lambda: locked(letter(LETTER_A), ACCENT_PASSWORD),
    "locked-xfa": lambda: locked(xfa_form(), LOCKED_PASSWORD),
    "locked-scan": lambda: locked(scan_pdf(SCANS["ocr-scan.pdf"]), SCAN_PASSWORD),
    "revisions": revisions,
    "locked-revisions": locked_revisions,
}


def edit_locked() -> bytes:
    """one-word.pdf locked against editing and copying by an owner password, with an empty
    password to open it: any reader opens it, and only asks apps to respect the lock."""
    import io

    import pikepdf

    pdf = pikepdf.open(io.BytesIO(one_word()))
    out = io.BytesIO()
    pdf.save(out, encryption=pikepdf.Encryption(
        user="", owner="locked-owner", R=4, aes=True,
        allow=pikepdf.Permissions(extract=False, modify_annotation=False, modify_assembly=False,
                                  modify_form=False, modify_other=False)))
    return out.getvalue()


# Preparation's fixtures (docs/designs/pdf-leak-suite.md, part 1): values held where preparation
# removes or rewrites them. Each value is 4400 9nnn, unique to its carrier, so the outside
# checker's `absent` names the one left behind. Where a value stays visible, as a flattened form
# value, the test marks it.


def appearance(bbox: tuple[int, int], content: str) -> bytes:
    """An annotation's normal appearance: a form XObject drawing `content` with Helvetica."""
    return stream(f"/Type /XObject /Subtype /Form /BBox [0 0 {bbox[0]} {bbox[1]}] /Resources << /Font << /F1 4 0 R >> >>",
                  content.encode())


def note(text: str) -> str:
    return f"BT /F1 12 Tf 4 10 Td ({text}) Tj ET"


# annotations.pdf: comments that show are flattened into the page; the rest are deleted first, as
# flattening would show them. Rects are user space.
ANNOTATIONS = {"shown": "4400 9101", "contents": "4400 9102", "author": "4400 9103", "hidden": "4400 9104",
               "no-view": "4400 9105", "off-layer": "4400 9106", "note": "4400 9107", "overlay": "4400 9108",
               "link": "4400 9109", "attachment": "4400 9110"}


def annotations() -> bytes:
    v = ANNOTATIONS
    free_text = "/Type /Annot /Subtype /FreeText /DA (/Helv 12 Tf 0 g)"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [20 0 R] /D << /OFF [20 0 R] >> >> >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> "
        b"/Contents 5 0 R /Annots [6 0 R 7 0 R 8 0 R 9 0 R 10 0 R 11 0 R 12 0 R 13 0 R 19 0 R] >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", line(72, 740, 12, "Notes page").encode()),
        f"<< {free_text} /Rect [72 600 300 630] /F 4 /Contents ({v['contents']}) /T (Author {v['author']}) /AP << /N 14 0 R >> >>".encode(),
        f"<< {free_text} /Rect [72 550 300 580] /F 2 /AP << /N 15 0 R >> >>".encode(),
        f"<< {free_text} /Rect [72 500 300 530] /F 32 /AP << /N 16 0 R >> >>".encode(),
        f"<< {free_text} /Rect [72 450 300 480] /F 4 /OC 20 0 R /AP << /N 17 0 R >> >>".encode(),
        f"<< /Type /Annot /Subtype /Text /Rect [320 600 340 620] /F 4 /Contents ({v['note']}) /Popup 11 0 R /AP << /N 18 0 R >> >>".encode(),
        b"<< /Type /Annot /Subtype /Popup /Rect [350 520 550 620] /Parent 10 0 R >>",
        f"<< /Type /Annot /Subtype /Redact /Rect [72 400 300 430] /OverlayText ({v['overlay']}) >>".encode(),
        f"<< /Type /Annot /Subtype /Link /Rect [72 734 150 752] /Border [0 0 0] /A << /S /URI /URI (https://example.invalid/{v['link']}) >> >>".encode(),
        appearance((228, 30), note(f"Note {v['shown']}")),
        appearance((228, 30), note(f"Hidden {v['hidden']}")),
        appearance((228, 30), note(f"NoView {v['no-view']}")),
        appearance((228, 30), note(f"Layer {v['off-layer']}")),
        appearance((20, 20), "1 1 0 rg 0 0 20 20 re f"),
        f"<< /Type /Annot /Subtype /FileAttachment /Rect [320 560 340 580] /F 4 /AP << /N 22 0 R >> "
        f"/FS << /Type /Filespec /F (a.txt) /EF << /F 21 0 R >> >> >>".encode(),
        b"<< /Type /OCG /Name (Off) >>",
        stream("/Type /EmbeddedFile", f"Attached {v['attachment']}".encode()),
        appearance((20, 20), "0 0 1 rg 0 0 20 20 re f"),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# form.pdf: a filled text field, a hidden one, and a signed signature, as CUJs 1 and 2 have them.
FORM = {"tooltip": "4400 9201", "default": "4400 9202", "name": "4400 9203", "hidden": "4400 9204",
        "signer": "4400 9206", "stamp": "4400 9207", "certificate": "4400 9208"}


def form() -> bytes:
    v = FORM
    widget = "/Type /Annot /Subtype /Widget /P 3 0 R /DA (/F1 12 Tf 0 g)"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R 7 0 R 8 0 R] /DR << /Font << /F1 4 0 R >> >> "
        b"/DA (/F1 12 Tf 0 g) /SigFlags 3 >> >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> "
        b"/Contents 5 0 R /Annots [6 0 R 7 0 R 8 0 R] >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", line(72, 740, 12, "Client name:").encode()),
        f"<< {widget} /FT /Tx /T (client_name {v['name']}) /TU (Tooltip {v['tooltip']}) /DV ({v['default']}) /V (Jane Roe) "
        f"/Rect [160 734 360 754] /F 4 /AP << /N 9 0 R >> >>".encode(),
        f"<< {widget} /FT /Tx /T (hidden_field) /V ({v['hidden']}) /Rect [160 690 360 710] /F 2 /AP << /N 10 0 R >> >>".encode(),
        f"<< {widget} /FT /Sig /T (signature) /V 11 0 R /Rect [72 600 300 640] /F 4 /AP << /N 12 0 R >> >>".encode(),
        appearance((200, 20), "/Tx BMC BT /F1 12 Tf 2 6 Td (Jane Roe) Tj ET EMC"),
        appearance((200, 20), f"/Tx BMC BT /F1 12 Tf 2 6 Td ({v['hidden']}) Tj ET EMC"),
        f"<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /Name (Signer {v['signer']}) "
        f"/M (D:20261125000000Z) /ByteRange [0 0 0 0] /Contents <{('Certificate ' + v['certificate']).encode().hex()}> >>".encode(),
        appearance((228, 40), f"BT /F1 12 Tf 4 14 Td (Signed {v['stamp']}) Tj ET"),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# carriers.pdf: what the allowlist deletes from the catalog, the page and an image, and an earlier
# revision of the page's content.
CARRIERS = {"bookmark": "4400 9301", "embedded-file": "4400 9302", "javascript": "4400 9303", "named-destination": "4400_9304",
            "open-action": "4400 9305", "page-label": "4400 9306", "structure-alt": "4400 9307", "info": "4400 9308",
            "xmp": "4400 9309", "piece-info": "4400 9310", "thumbnail": "4400 9311", "old-revision": "4400 9312",
            "viewer-preferences": "4400 9313", "document-action": "4400 9314", "page-xmp": "4400 9315",
            "image-xmp": "4400 9316", "page-action": "4400 9317"}


def carriers() -> bytes:
    v = CARRIERS
    w, h = SPACES_SIZE
    pixels = bytes((x * 8 + y * 3) % 256 for y in range(h) for x in range(w) for _ in range(3))
    shown = line(72, 740, 12, "Carriers page") + f"q {w * 4} 0 0 {h * 4} 72 500 cm /Im1 Do Q\n"
    objects = [
        f"<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R /Metadata 12 0 R /StructTreeRoot 11 0 R /MarkInfo << /Marked true >> "
        f"/Names << /EmbeddedFiles << /Names [(f.txt) 8 0 R] >> /JavaScript << /Names [(js) 10 0 R] >> "
        f"/Dests << /Names [(Dest{v['named-destination']}) [3 0 R /Fit]] >> >> "
        f"/OpenAction << /S /JavaScript /JS (app.alert\\('{v['open-action']}'\\)) >> "
        f"/AA << /WC << /S /JavaScript /JS (app.alert\\('{v['document-action']}'\\)) >> >> "
        f"/PageLabels << /Nums [0 << /P (Label {v['page-label']}) >>] >> /ViewerPreferences << /Direction /L2R /Private ({v['viewer-preferences']}) >> >>".encode(),
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> /XObject << /Im1 15 0 R >> >> "
        f"/Contents 5 0 R /Thumb 13 0 R /Metadata 14 0 R /StructParents 0 /PieceInfo << /App << /Private ({v['piece-info']}) "
        f"/LastModified (D:20261125000000Z) >> >> /AA << /O << /S /JavaScript /JS (app.alert\\('{v['page-action']}'\\)) >> >> >>".encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", (shown + line(72, 700, 12, f"Old {v['old-revision']}")).encode()),
        b"<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>",
        f"<< /Title (Bookmark {v['bookmark']}) /Parent 6 0 R /Dest [3 0 R /Fit] >>".encode(),
        b"<< /Type /Filespec /F (f.txt) /EF << /F 9 0 R >> >>",
        stream("/Type /EmbeddedFile", f"Embedded {v['embedded-file']}".encode(), compress=True),
        f"<< /S /JavaScript /JS (app.alert\\('{v['javascript']}'\\)) >>".encode(),
        f"<< /Type /StructTreeRoot /K << /S /Figure /Alt (Alt {v['structure-alt']}) >> >>".encode(),
        stream("/Type /Metadata /Subtype /XML", f"<x:xmpmeta xmlns:x='adobe:ns:meta/'>{v['xmp']}</x:xmpmeta>".encode()),
        stream("/Width 9 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8", v["thumbnail"].encode()),
        stream("/Type /Metadata /Subtype /XML", f"<x:xmpmeta xmlns:x='adobe:ns:meta/'>{v['page-xmp']}</x:xmpmeta>".encode()),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Metadata 16 0 R",
               pixels, compress=True),
        stream("/Type /Metadata /Subtype /XML", f"<x:xmpmeta xmlns:x='adobe:ns:meta/'>{v['image-xmp']}</x:xmpmeta>".encode()),
        f"<< /Author (Author {v['info']}) >>".encode(),
    ]
    first = write_pdf(objects, "/Root 1 0 R /Info 17 0 R")
    # Saved again in place, without the old line: the earlier revision still holds it.
    return append_revision(first, 5, stream("", shown.encode()), len(objects) + 1, "/Root 1 0 R /Info 17 0 R")


# hidden-content.pdf: content on a layer that is off, text beyond the crop box and the media box,
# and image pixels past the page's edge and outside a clip. The media box is wider than the crop
# box, so the page shows x 0 to 612.
HIDDEN = {"layer-text": "4400 9401", "layer-form": "4400 9402", "outside-media": "4400 9403", "outside-crop": "4400 9404"}
PAST_EDGE = (500, 600, 628, 696)
CLIPPED = (100, 400, 228, 496)


def hidden_content() -> bytes:
    v = HIDDEN
    w, h = SPACES_SIZE
    pixels = bytes(value for y in range(h) for x in range(w) for value in (x * 8, y * 10, 160))
    content = "".join([
        line(72, 740, 12, "Hidden content page"),
        f"/OC /Off BDC\n{line(72, 700, 12, f'Layer {v['layer-text']}')}EMC\n",
        "/Fm Do\n",
        line(900, 700, 12, f"Far {v['outside-media']}"),
        line(630, 660, 12, f"Gap {v['outside-crop']}"),
        f"q {placed(PAST_EDGE)} cm /Im1 Do Q\n",
        f"q {CLIPPED[0]} {CLIPPED[1]} 64 96 re W n {placed(CLIPPED)} cm /Im2 Do Q\n",
    ])
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R] /D << /OFF [6 0 R] >> >> >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1000 792] /CropBox [0 0 612 792] "
        b"/Resources << /Font << /F1 4 0 R >> /Properties << /Off 6 0 R >> /XObject << /Fm 7 0 R /Im1 8 0 R /Im2 9 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", content.encode()),
        b"<< /Type /OCG /Name (Off) >>",
        stream("/Type /XObject /Subtype /Form /BBox [0 0 612 792] /OC 6 0 R /Resources << /Font << /F1 4 0 R >> >>",
               line(72, 680, 12, f"Form {v['layer-form']}").encode()),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8", pixels, compress=True),
        # An image of its own, unlike the first: pixels one placement shows are kept for every
        # placement of an image, and images with the same data count as one.
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8", pixels[::-1], compress=True),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# image-data.pdf: metadata inside images' own bytes: a JPEG with every kind of segment the
# allowlist cuts, a JPEG under a Flate layer, a JPEG 2000 file with metadata boxes and a comment,
# and a raw JPEG 2000 codestream with a comment.
IMAGE_DATA = {"exif": "4400 9501", "jfxx": "4400 9502", "comment": "4400 9503", "iptc": "4400 9504",
              "after-end": "4400 9505", "flate-exif": "4400 9506", "jpx-xml": "4400 9507", "jpx-uuid": "4400 9508",
              "jpx-comment": "4400 9509", "j2k-comment": "4400 9510"}
IMAGE_DATA_RECTS = {"Jpeg": (100, 600, 228, 696), "Flated": (300, 600, 428, 696), "Jp2": (100, 400, 228, 496), "J2k": (300, 400, 428, 496)}


def segment(marker: int, body: bytes) -> bytes:
    return bytes([0xFF, marker]) + (len(body) + 2).to_bytes(2, "big") + body


def encoded(kind: str, **options: object) -> bytes:
    import io

    from PIL import Image

    w, h = SPACES_SIZE
    out = io.BytesIO()
    Image.frombytes("RGB", (w, h), bytes(value for y in range(h) for x in range(w) for value in (x * 8, y * 10, 90))).save(out, kind, **options)
    return out.getvalue()


def with_metadata(jpeg: bytes, exif: str, extra: bool) -> bytes:
    """`jpeg` with an EXIF segment after its start, and with `extra`, JFXX, IPTC, Adobe and comment segments and bytes after its end."""
    added = segment(0xE1, b"Exif\x00\x00" + exif.encode())
    if extra:
        v = IMAGE_DATA
        added += segment(0xE0, b"JFXX\x00\x10" + v["jfxx"].encode())
        added += segment(0xED, b"Photoshop 3.0\x00" + v["iptc"].encode())
        added += segment(0xEE, b"Adobe\x00\x64\x00\x00\x00\x00\x01")
        added += segment(0xFE, v["comment"].encode())
    body = jpeg[:2] + added + jpeg[2:]
    return body + (IMAGE_DATA["after-end"].encode() if extra else b"")


def with_codestream_comment(codestream: bytes, comment: str) -> bytes:
    """A J2K codestream with a COM segment after its SIZ segment, in its main header."""
    siz = codestream.index(b"\xff\x51")
    after = siz + 2 + int.from_bytes(codestream[siz + 2 : siz + 4], "big")
    return codestream[:after] + segment(0x64, b"\x00\x01" + comment.encode()) + codestream[after:]


def jp2_box(kind: bytes, body: bytes) -> bytes:
    return (len(body) + 8).to_bytes(4, "big") + kind + body


def with_jp2_metadata(jp2: bytes) -> bytes:
    """A JP2 file with XML and UUID boxes before its codestream box, and a comment inside it."""
    v = IMAGE_DATA
    boxes, at = [], 0
    while at < len(jp2):
        size = int.from_bytes(jp2[at : at + 4], "big")
        boxes.append((jp2[at + 4 : at + 8], jp2[at + 8 : at + size]))
        at += size
    out = b""
    for kind, body in boxes:
        if kind == b"jp2c":
            out += jp2_box(b"xml ", f"<metadata>{v['jpx-xml']}</metadata>".encode())
            out += jp2_box(b"uuid", b"\x00" * 16 + v["jpx-uuid"].encode())
            body = with_codestream_comment(body, v["jpx-comment"])
        out += jp2_box(kind, body)
    return out


def image_data() -> bytes:
    v = IMAGE_DATA
    w, h = SPACES_SIZE
    content = "".join(f"q {placed(rect)} cm /{name} Do Q\n" for name, rect in IMAGE_DATA_RECTS.items())
    head = f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB"
    jpeg = encoded("JPEG", quality=90, subsampling=0)
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()),
                           "/XObject << /Jpeg 6 0 R /Flated 7 0 R /Jp2 8 0 R /J2k 9 0 R >>")
    objects += [
        stream(f"{head} /Filter /DCTDecode", with_metadata(jpeg, v["exif"], extra=True)),
        stream(f"{head} /Filter [/FlateDecode /DCTDecode]", zlib.compress(with_metadata(jpeg, v["flate-exif"], extra=False))),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /Filter /JPXDecode", with_jp2_metadata(encoded("JPEG2000"))),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /Filter /JPXDecode",
               with_codestream_comment(encoded("JPEG2000", no_jp2=True), v["j2k-comment"])),
    ]
    return write_pdf(objects, "/Root 1 0 R")



def xfa_form() -> bytes:
    """A form whose catalog names an XFA form, which preparation refuses when the file is added."""
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /XFA 6 0 R >> >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", line(72, 740, 12, "Please wait...").encode()),
        stream("", b"<xdp:xdp xmlns:xdp='http://ns.adobe.com/xdp/'><template/></xdp:xdp>"),
    ]
    return write_pdf(objects, "/Root 1 0 R")


def hybrid_xfa() -> bytes:
    """A form with a filled text field, which MuPDF draws, and an XFA stream beside it whose datasets hold a value
    the page never shows."""
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /F1 4 0 R >> >> /DA (/F1 12 Tf 0 g) /XFA 8 0 R >> >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", line(72, 740, 12, "Client name:").encode()),
        b"<< /Type /Annot /Subtype /Widget /P 3 0 R /DA (/F1 12 Tf 0 g) /FT /Tx /T (client_name) /V (Jane Roe) "
        b"/Rect [160 734 360 754] /F 4 /AP << /N 7 0 R >> >>",
        appearance((200, 20), "/Tx BMC BT /F1 12 Tf 2 6 Td (Jane Roe) Tj ET EMC"),
        stream("", b"<xdp:xdp xmlns:xdp='http://ns.adobe.com/xdp/'><xfa:datasets xmlns:xfa='http://www.xfa.org/schema/xfa-data/1.0/'>"
                   b"<xfa:data><form><account>4400 9904</account></form></xfa:data></xfa:datasets></xdp:xdp>"),
    ]
    return write_pdf(objects, "/Root 1 0 R")


def visibility_expression() -> bytes:
    """An annotation on a layer rule written as a /VE expression, which preparation refuses rather than guess at."""
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [7 0 R] /D << /ON [7 0 R] >> >> >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", line(72, 740, 12, "Rule page").encode()),
        b"<< /Type /Annot /Subtype /FreeText /Rect [72 600 300 630] /F 4 /DA (/Helv 12 Tf 0 g) /OC 8 0 R /AP << /N 9 0 R >> >>",
        b"<< /Type /OCG /Name (On) >>",
        b"<< /Type /OCMD /VE [/Not 7 0 R] >>",
        appearance((228, 30), note("On a rule")),
    ]
    return write_pdf(objects, "/Root 1 0 R")



# structure-keys.pdf: keys the allowlist must read as the model's alone. /constructor and /toString
# name an Object built-in in JavaScript, and a type-5 halftone's own /HalftoneName sits beside the
# colorant names the file chooses.
STRUCTURE_KEYS = {"built-in-key": "Client4400_9601", "built-in-key-page": "Client4400_9602", "halftone-name": "4400 9603"}


def structure_keys() -> bytes:
    v = STRUCTURE_KEYS
    objects = [
        f"<< /Type /Catalog /Pages 2 0 R /constructor /{v['built-in-key']} >>".encode(),
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /toString /{v['built-in-key-page']} "
        f"/Resources << /Font << /F1 4 0 R >> /ExtGState << /GS1 << /Type /ExtGState /HT 6 0 R >> >> >> /Contents 5 0 R >>".encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", ("/GS1 gs\n" + line(72, 740, 12, "Structure keys page")).encode()),
        f"<< /Type /Halftone /HalftoneType 5 /HalftoneName (Screen {v['halftone-name']}) /Default 7 0 R /Cyan 7 0 R >>".encode(),
        b"<< /Type /Halftone /HalftoneType 1 /Frequency 60 /Angle 45 /SpotFunction /Round >>",
    ]
    return write_pdf(objects, "/Root 1 0 R")


def wrong_array() -> bytes:
    """A page whose media box holds a string: a rectangle must be four numbers, so preparation deletes the key."""
    return write_pdf(page_objects("/MediaBox [0 0 (4400 9604) 792]", stream("", line(72, 740, 12, "Wrong array").encode())), "/Root 1 0 R")


def stray_parent() -> bytes:
    """A page whose /Parent is a node outside the page tree, carrying a value of its own: preparation refuses the file."""
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", line(72, 740, 12, "Stray parent").encode()))
    objects[2] = objects[2].replace(b"/Parent 2 0 R", b"/Parent 6 0 R")
    objects.append(b"<< /Type /Pages /Kids [3 0 R] /Count 1 /Note (4400 9605) >>")
    return write_pdf(objects, "/Root 1 0 R")


def null_elements() -> bytes:
    """Explicit nulls where the model allows them: an image's decode parameters for a filter with none, and
    values in the page's resources, its annotations and the catalog's layers."""
    w, h = SPACES_SIZE
    pixels = bytes((x * 8 + y * 3) % 256 for y in range(h) for x in range(w))
    data = zlib.compress(pixels).hex().encode() + b">"
    image = (f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceGray /BitsPerComponent 8 "
             f"/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [null << /Predictor 1 >>] /Note null /Length {len(data)} >>\nstream\n").encode() + data + b"\nendstream"
    shown = line(72, 740, 12, "Null elements") + f"q {w * 4} 0 0 {h * 4} 72 500 cm /Im1 Do Q\n"
    resources = ("/Font << /F1 4 0 R /F9 null >> /XObject << /Im1 6 0 R /Im9 null >> /ExtGState << /G9 null >> "
                 "/Properties << /P9 null >> /Pattern << /P9 null >>")
    objects = page_objects("/MediaBox [0 0 612 792] /Annots [null]", stream("", shown.encode()), resources) + [image]
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [null] /D << /ON [null] /OFF [null] >> >> >>"
    return write_pdf(objects, "/Root 1 0 R")


# image-filter-names.pdf: JPEGs with EXIF under the abbreviated filter name /DCT, which MuPDF reads
# on any stream, alone and under a Flate layer.
IMAGE_FILTER_NAMES = {"abbreviated": "4400 9511", "flate-abbreviated": "4400 9512", "flate-predictor": "4400 9518"}
IMAGE_FILTER_RECTS = {"Abbr": (100, 600, 228, 696), "FlateAbbr": (300, 600, 428, 696), "Predicted": (100, 450, 228, 546)}


def image_filter_names() -> bytes:
    v = IMAGE_FILTER_NAMES
    w, h = SPACES_SIZE
    head = f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB"
    jpeg = encoded("JPEG", quality=90, subsampling=0)
    content = "".join(f"q {placed(rect)} cm /{name} Do Q\n" for name, rect in IMAGE_FILTER_RECTS.items())
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/XObject << /Abbr 6 0 R /FlateAbbr 7 0 R /Predicted 8 0 R >>")
    # One row of PNG prediction (type 0, none) over the JPEG, which only the Flate layer's own parameters undo.
    predicted = with_metadata(jpeg, v["flate-predictor"], extra=False)
    objects += [
        stream(f"{head} /Filter /DCT /DecodeParms << /ColorTransform 1 >>", with_metadata(jpeg, v["abbreviated"], extra=False)),
        stream(f"{head} /Filter [/Fl /DCT] /DecodeParms [null << /ColorTransform 1 >>]",
               zlib.compress(with_metadata(jpeg, v["flate-abbreviated"], extra=False))),
        stream(f"{head} /Filter [/FlateDecode /DCTDecode] /DecodeParms << /Predictor 10 /Columns {len(predicted)} >>",
               zlib.compress(b"\x00" + predicted)),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# jpx-data.pdf: JPEG 2000 data a reader never decodes: bytes after a raw codestream's end, and a
# JP2 file's second codestream box.
JPX_DATA = {"after-end": "4400 9514", "second-codestream": "4400 9515"}
JPX_DATA_RECTS = {"Raw": (100, 600, 228, 696), "Jp2": (300, 600, 428, 696)}


def without_comments(codestream: bytes) -> bytes:
    """A J2K codestream without the comment segments in its main header, as the encoder writes one there."""
    out, at = bytearray(codestream[:2]), 2
    while int.from_bytes(codestream[at : at + 2], "big") != 0xFF90:
        end = at + 2 + int.from_bytes(codestream[at + 2 : at + 4], "big")
        if int.from_bytes(codestream[at : at + 2], "big") != 0xFF64:
            out += codestream[at:end]
        at = end
    return bytes(out + codestream[at:])


def jpx_data() -> bytes:
    v = JPX_DATA
    w, h = SPACES_SIZE
    # With no comment to cut, only the bytes after its end tell the cut codestream from the original.
    raw = without_comments(encoded("JPEG2000", no_jp2=True))
    content = "".join(f"q {placed(rect)} cm /{name} Do Q\n" for name, rect in JPX_DATA_RECTS.items())
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/XObject << /Raw 6 0 R /Jp2 7 0 R >>")
    objects += [
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /Filter /JPXDecode", raw + v["after-end"].encode()),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /Filter /JPXDecode",
               encoded("JPEG2000") + jp2_box(b"jp2c", raw + v["second-codestream"].encode())),
    ]
    return write_pdf(objects, "/Root 1 0 R")


def icc_under_dct() -> bytes:
    """An image whose ICC profile stream is stored under DCTDecode, as JPEG data with EXIF: JPEG data in a stream
    that is no image is cut nowhere, so preparation refuses the file."""
    w, h = SPACES_SIZE
    pixels = bytes((x * 8 + y * 3) % 256 for y in range(h) for x in range(w) for _ in range(3))
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", f"q {placed((100, 600, 228, 696))} cm /Im Do Q\n".encode()), "/XObject << /Im 6 0 R >>")
    objects += [
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace [/ICCBased 7 0 R]", pixels, compress=True),
        stream("/N 3 /Alternate /DeviceRGB /Filter /DCTDecode", with_metadata(encoded("JPEG", quality=90, subsampling=0), "4400 9516", extra=False)),
    ]
    return write_pdf(objects, "/Root 1 0 R")


def inline_jpeg() -> bytes:
    """A fully shown inline JPEG with EXIF in its data, which step 5's filter rewrites."""
    w, h = SPACES_SIZE
    data = with_metadata(encoded("JPEG", quality=90, subsampling=0), "4400 9517", extra=False)
    content = (f"{line(72, 740, 12, 'Inline JPEG')}q {placed((100, 600, 228, 696))} cm BI /W {w} /H {h} /BPC 8 /CS /RGB /F /DCT /L {len(data)} ID ").encode() + data + b"\nEI Q\n"
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content)), "/Root 1 0 R")


def jpeg_extension() -> bytes:
    """A JPEG with a JPG0 extension segment, which decoders skip, holding a value."""
    w, h = SPACES_SIZE
    jpeg = encoded("JPEG", quality=90, subsampling=0)
    data = jpeg[:2] + segment(0xF0, b"Extension 4400 9519") + jpeg[2:]
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", f"q {placed((100, 600, 228, 696))} cm /Im Do Q\n".encode()), "/XObject << /Im 6 0 R >>")
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode", data))
    return write_pdf(objects, "/Root 1 0 R")


def jpeg_long_adobe() -> bytes:
    """A JPEG whose Adobe APP14 holds more than its 12 bytes: it decides how the colours decode, so preparation refuses the file."""
    w, h = SPACES_SIZE
    jpeg = encoded("JPEG", quality=90, subsampling=0)
    data = jpeg[:2] + segment(0xEE, b"Adobe\x00\x64\x00\x00\x00\x00\x01 4400 9520") + jpeg[2:]
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", f"q {placed((100, 600, 228, 696))} cm /Im Do Q\n".encode()), "/XObject << /Im 6 0 R >>")
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode", data))
    return write_pdf(objects, "/Root 1 0 R")


def data_after_end() -> bytes:
    """An image whose Flate data is followed by bytes no reader decodes, holding a value."""
    w, h = SPACES_SIZE
    pixels = bytes((x * 8 + y * 3) % 256 for y in range(h) for x in range(w) for _ in range(3))
    data = zlib.compress(pixels) + b"Tail 4400 9901"
    image = (f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 "
             f"/Filter /FlateDecode /Length {len(data)} >>\nstream\n").encode() + data + b"\nendstream"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", f"q {placed((100, 600, 228, 696))} cm /Im Do Q\n".encode()), "/XObject << /Im 6 0 R >>")
    return write_pdf(objects + [image], "/Root 1 0 R")


# image-prefilters.pdf: a JPEG behind ASCII85 and a JP2 file behind ASCIIHex, each holding metadata.
IMAGE_PREFILTERS = {"ascii85-jpeg": "4400 9902", "asciihex-jpx": "4400 9903"}


def image_prefilters() -> bytes:
    v = IMAGE_PREFILTERS
    w, h = SPACES_SIZE
    jpeg = with_metadata(encoded("JPEG", quality=90, subsampling=0), v["ascii85-jpeg"], extra=False)
    jp2 = encoded("JPEG2000") + jp2_box(b"xml ", f"<x>{v['asciihex-jpx']}</x>".encode())
    content = f"q {placed((100, 600, 228, 696))} cm /A Do Q\nq {placed((300, 600, 428, 696))} cm /B Do Q\n"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/XObject << /A 6 0 R /B 7 0 R >>")
    objects += [
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB "
               "/Filter [/ASCII85Decode /DCTDecode]", base64.a85encode(jpeg) + b"~>"),
        stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /Filter [/AHx /JPXDecode]", jp2.hex().encode() + b">"),
    ]
    return write_pdf(objects, "/Root 1 0 R")


def grey_soft_masks() -> bytes:
    """Two RGB images whose soft masks have one-channel colour spaces other than DeviceGray: CalGray, and an
    ICC profile with /N 1 (its data a stand-in, so readers draw it by its /Alternate)."""
    w, h = SPACES_SIZE
    pixels = bytes((x * 8 + y * 3) % 256 for y in range(h) for x in range(w) for _ in range(3))
    mask = bytes(min(255, x * 8) for _ in range(h) for x in range(w))
    head = f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8"
    content = f"q {placed((100, 600, 228, 696))} cm /A Do Q\nq {placed((300, 600, 428, 696))} cm /B Do Q\n"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/XObject << /A 6 0 R /B 7 0 R >>")
    objects += [
        stream(f"{head} /ColorSpace /DeviceRGB /SMask 8 0 R", pixels, compress=True),
        stream(f"{head} /ColorSpace /DeviceRGB /SMask 9 0 R", pixels, compress=True),
        stream(f"{head} /ColorSpace [/CalGray << /WhitePoint [0.9505 1 1.089] >>]", mask, compress=True),
        stream(f"{head} /ColorSpace [/ICCBased 10 0 R]", mask, compress=True),
        stream("/N 1 /Alternate /DeviceGray", b"not a profile"),
    ]
    return write_pdf(objects, "/Root 1 0 R")


def shading_graphics_state() -> bytes:
    """A shading pattern whose graphics state's soft mask group holds text and an ActualText: a shading pattern's
    graphics state is never applied, so what it holds is never seen."""
    group = stream("/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Group << /S /Transparency /CS /DeviceGray >> /Resources << /Font << /F1 4 0 R >> >>",
                   b"/Span << /ActualText (4400 9913) >> BDC 1 g BT /F1 12 Tf 72 600 Td (Mask 4400 9914) Tj ET EMC")
    shading = ("/P1 << /Type /Pattern /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 612 0] "
               "/Function << /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >> >> "
               "/ExtGState << /SMask << /Type /Mask /S /Luminosity /G 6 0 R >> >> >>")
    content = "/Pattern cs /P1 scn 72 500 200 200 re f\n" + line(72, 740, 12, "Shading page")
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), f"/Font << /F1 4 0 R >> /Pattern << {shading} >>") + [group], "/Root 1 0 R")


def abbreviated_stream_keys() -> bytes:
    """A JPEG XObject whose filter is named by the abbreviated /F of inline images, which MuPDF reads on any stream:
    preparation refuses the file."""
    w, h = SPACES_SIZE
    jpeg = with_metadata(encoded("JPEG", quality=90, subsampling=0), "4400 9915", extra=False)
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", f"q {placed((100, 600, 228, 696))} cm /Im Do Q\n".encode()), "/XObject << /Im 6 0 R >>")
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB /F /DCTDecode", jpeg))
    return write_pdf(objects, "/Root 1 0 R")


def inherited_text_state() -> bytes:
    """A form XObject whose text inherits the page's text state: the page spaces its own text with 3.9 Tc, then
    resets it in an empty text object before drawing the form, which sets 0 Tc itself."""
    form = stream("/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >>",
                  b"BT /F1 12 Tf 0 Tc 72 650 Td (Secret text) Tj ET")
    content = b"BT /F1 12 Tf 3.9 Tc 72 700 Td (Spaced) Tj ET BT 0 Tc ET /Fm Do"
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content), "/Font << /F1 4 0 R >> /XObject << /Fm 6 0 R >>") + [form], "/Root 1 0 R")


# tight-lines.pdf: a name that wraps onto the next line, set so close that the second line's font
# height reaches into the first line's letters, as in a signature stamp. "Jane" ends a 6 pt line, and
# a 12 pt "Roe" below it ends where "Jane" starts, under the kept "to". Their ink does not touch.
def tight_lines() -> bytes:
    first = "Done to "
    jane = 72 + width(first, 6)
    roe = jane - width("Roe", 12)
    content = line(72, 700, 6, first + "Jane") + line(round(roe, 3), 689.5, 12, "Roe")
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode())), "/Root 1 0 R")


# tall-letter-boxes.pdf (CUJ 8): a font that declares its letters far taller than it draws them, on
# lines 13 pt apart. MuPDF removes a letter whose declared box meets a redaction area, so removing
# "Jane" on the second line also removes the letters of "name" above it, which no mark touches.
def tall_letter_boxes() -> bytes:
    content = line(72, 700, 12, "Above the name") + line(72, 687, 12, "Dear Jane Roe here")
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()))
    objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FontDescriptor 6 0 R >>"
    objects.append(b"<< /Type /FontDescriptor /FontName /Helvetica /Flags 32 /FontBBox [-200 -1000 1000 1000] /ItalicAngle 0"
                   b" /Ascent 1000 /Descent -1000 /CapHeight 718 /StemV 88 >>")
    return write_pdf(objects, "/Root 1 0 R")


# signature-stroke.pdf (CUJ 3): page 1 is a letter, and page 2 a signature drawn as one long stroke of
# curves under "Signed", over user space x 100-300, y 600-660.
def signature_stroke() -> bytes:
    stroke = ("q 0 0 0.5 RG 1.5 w 100 620 m 120 680 140 560 160 630 c 180 690 200 570 220 625 c"
              " 240 680 260 590 280 640 c 290 660 300 610 300 605 c S Q\n")
    pages = [line(72, 700, 12, "Dear Jane Roe, thank you for writing to us."), line(100, 680, 12, "Signed") + stroke]
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        *[stream("", content.encode()) for content in pages],
    ]
    return write_pdf(objects, "/Root 1 0 R")


# covering-boxes.pdf (CUJ 3): two zigzags stroked 2 pt wide, a large one over user space x 100-250,
# y 100-200 and a small one over x 300-330, y 130-150, for boxes that each cover one drawing whole
# and touch each other (docs/designs/pdf-leak-suite.md, Appendix B).
def covering_boxes() -> bytes:
    content = "q 0 0 0.5 RG 2 w 100 100 m 150 200 l 200 100 l 250 200 l S 300 130 m 310 150 l 320 130 l 330 150 l S Q\n"
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), ""), "/Root 1 0 R")


# clip-stroke.pdf (CUJ 3): a zigzag over user space x 100-250, y 100-200, stroked 2 pt wide and made
# the clipping path with the same operator (W S), which MuPDF's redaction bounds without its stroke.
def clip_stroke() -> bytes:
    content = "q 0 0 0.5 RG 2 w 100 100 m 150 200 l 200 100 l 250 200 l W S Q\n"
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), ""), "/Root 1 0 R")


def image_filter_not_last() -> bytes:
    """A JPEG whose image filter is followed by another, so its data can't be cut: preparation refuses the file."""
    w, h = SPACES_SIZE
    jpeg = with_metadata(encoded("JPEG", quality=90, subsampling=0), "4400 9513", extra=False)
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", f"q {placed((100, 600, 228, 696))} cm /Im Do Q\n".encode()), "/XObject << /Im 6 0 R >>")
    objects.append(stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB "
                          "/Filter [/DCTDecode /FlateDecode]", jpeg))
    return write_pdf(objects, "/Root 1 0 R")


def two_roles() -> bytes:
    """A grey image drawn on its own as /A, where an image keeps no /Matte, and as /B's soft mask, where
    /Matte is kept: whichever role the walk meets first, the two disagree, so preparation refuses the file."""
    w, h = SPACES_SIZE
    head = f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8"
    content = f"q {placed((100, 600, 228, 696))} cm /A Do Q\nq {placed((300, 600, 428, 696))} cm /B Do Q\n"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/XObject << /A 6 0 R /B 7 0 R >>")
    objects += [
        stream(f"{head} /ColorSpace /DeviceGray /Matte [0 0 0]", bytes((x * 8) % 256 for _ in range(h) for x in range(w)), compress=True),
        stream(f"{head} /ColorSpace /DeviceRGB /SMask 6 0 R", bytes((x * 8 + y * 3) % 256 for y in range(h) for x in range(w) for _ in range(3)), compress=True),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# postscript-xobject.pdf: a PostScript XObject, which PDF 2.0 readers don't draw, carrying a value.
POSTSCRIPT = "4400 9801"


def postscript_xobject() -> bytes:
    shown = line(72, 740, 12, "PostScript page") + "/PS1 Do\n"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", shown.encode()), "/Font << /F1 4 0 R >> /XObject << /PS1 6 0 R >>")
    objects.append(stream("/Type /XObject /Subtype /PS", f"72 600 moveto (Client {POSTSCRIPT}) show".encode()))
    return write_pdf(objects, "/Root 1 0 R")


# marked-*.pdf: a marked-content property step 5 drops, each where only a scan beyond the page's
# own content, or one that reads names as the PDF lexer does, finds it to record its kind.
MARKED = {"pattern": "4400 9701", "type3": "4400 9702", "soft-mask": "4400 9703", "escaped-name": "4400 9704", "nul-delimiter": "4400 9705"}


def marked_elsewhere(where: str) -> bytes:
    value = MARKED[where]
    shown = line(72, 740, 12, "Marked elsewhere")
    resources = "/Font << /F1 4 0 R >>"
    extra: list[bytes] = []
    if where == "pattern":
        shown += "/Pattern cs /P1 scn 72 600 100 100 re f\n"
        resources += " /Pattern << /P1 6 0 R >>"
        extra.append(stream("/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 10 10] /XStep 10 /YStep 10 /Resources << >>",
                            f"/Span << /ActualText ({value}) >> BDC 0 0 5 5 re f EMC".encode()))
    elif where == "type3":
        shown += "BT /F2 12 Tf 72 600 Td (a) Tj ET\n"
        resources = "/Font << /F1 4 0 R /F2 6 0 R >>"
        extra += [b"<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /a 7 0 R >> "
                  b"/Encoding << /Type /Encoding /Differences [97 /a] >> /FirstChar 97 /LastChar 97 /Widths [1000] /Resources << >> >>",
                  stream("", f"1000 0 d0 /Span << /Alt ({value}) >> BDC 0 0 500 500 re f EMC".encode())]
    elif where == "soft-mask":
        shown += "q /GS1 gs 0 0 1 rg 72 600 100 100 re f Q\n"
        resources += " /ExtGState << /GS1 << /Type /ExtGState /SMask << /Type /Mask /S /Luminosity /G 6 0 R >> >> >>"
        extra.append(stream("/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Group << /S /Transparency /CS /DeviceGray >> /Resources << >>",
                            f"/Span << /E ({value}) >> BDC 1 g 0 0 612 792 re f EMC".encode()))
    elif where == "escaped-name":
        # /Actual#54ext is /ActualText: #54 is "T".
        shown += f"/Span << /Actual#54ext ({value}) >> BDC 0 0 1 rg 72 600 100 100 re f EMC\n"
    else:
        # NUL is white space in PDF, so /ActualText ends at it.
        shown += f"/Span << /ActualText\0({value}) >> BDC 0 0 1 rg 72 600 100 100 re f EMC\n"
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", shown.encode()), resources) + extra, "/Root 1 0 R")


def one_image(dictionary: str, data: bytes, extra: list[bytes] | None = None) -> bytes:
    """A page that draws one image XObject, object 6, whose dictionary and data are given; `extra` objects follow it."""
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", f"q {placed((100, 600, 228, 696))} cm /Im Do Q\n".encode()), "/XObject << /Im 6 0 R >>")
    return write_pdf(objects + [stream(dictionary, data)] + (extra or []), "/Root 1 0 R")


IMAGE_HEAD = f"/Type /XObject /Subtype /Image /Width {SPACES_SIZE[0]} /Height {SPACES_SIZE[1]} /BitsPerComponent 8"
RGB_PIXELS = bytes((x * 8 + y * 3) % 256 for y in range(SPACES_SIZE[1]) for x in range(SPACES_SIZE[0]) for _ in range(3))
GREY_PIXELS = bytes(min(255, x * 8) for _ in range(SPACES_SIZE[1]) for x in range(SPACES_SIZE[0]))


# kept-names.pdf: free text in keys preparation keeps as they are, by decision ("What preparation
# promises"): font, CMap and CID names, resource and glyph names, colorant names, an image's intent,
# a palette and the file's ID. Names can't hold spaces, so values in names join their words with "_".
KEPT = {"base-font": "Kept4400_8101", "font-name": "Kept4400_8102", "font-family": "Kept 4400 8103", "char-set": "Kept4400_8104",
        "panose": "Kept44008105", "cmap-name": "Kept4400_8106", "registry": "Kept4400_8107", "ordering": "Kept4400_8108",
        "font-resource": "Kept4400_8109", "graphics-state-resource": "Kept4400_8110", "colour-space-resource": "Kept4400_8111",
        "pattern-resource": "Kept4400_8112", "shading-resource": "Kept4400_8113", "glyph-name": "Kept4400_8115",
        "type3-glyph-name": "Kept4400_8116", "separation-colorant": "Kept4400_8117", "devicen-colorant": "Kept4400_8118",
        "colorants-key": "Kept4400_8119", "halftone-colorant": "Kept4400_8120", "intent": "Kept4400_8122",
        "palette": "Kept4400_8123xx", "file-id": "Kept4400_8124ab", "transfer": "Kept4400_8125", "black-generation": "Kept4400_8126",
        "undercolour-removal": "Kept4400_8127", "halftone-name": "Kept4400_8128"}
# A resource name step 5 renames, so it does not stay.
RENAMED_RESOURCE = "Kept4400_8114"


def kept_names() -> bytes:
    v = KEPT
    tint = "<< /FunctionType 2 /Domain [0 1] /C0 [1 1 1] /C1 [0 0 1] /N 1 >>"
    halftone = "<< /Type /Halftone /HalftoneType 1 /Frequency 60 /Angle 45 /SpotFunction /Round >>"
    content = (
        f"BT /{v['font-resource']} 12 Tf 72 740 Td (Kept names A) Tj ET\n"
        "BT /Cid 12 Tf 72 710 Td <0024> Tj ET\n"
        "BT /T3 12 Tf 72 680 Td (a) Tj ET\n"
        f"q /{v['graphics-state-resource']} gs /{v['colour-space-resource']} cs 1 sc 72 600 50 50 re f Q\n"
        "q /Gs2 gs /Gs3 gs /Gs4 gs /Gs5 gs 0 g 72 540 20 20 re f Q\n"
        "q /DevN cs 1 sc 150 600 50 50 re f Q\n"
        f"q /Pattern cs /{v['pattern-resource']} scn 230 600 50 50 re f Q\n"
        f"q 300 600 50 50 re W n /{v['shading-resource']} sh Q\n"
        f"q {placed((100, 400, 228, 496))} cm /{RENAMED_RESOURCE} Do Q\n"
    )
    resources = (
        f"/Font << /{v['font-resource']} 4 0 R /Cid 6 0 R /T3 10 0 R >> "
        f"/ExtGState << /{v['graphics-state-resource']} << /Type /ExtGState /TR /{v['transfer']} >> "
        f"/Gs2 << /Type /ExtGState /BG2 /{v['black-generation']} >> /Gs3 << /Type /ExtGState /UCR2 /{v['undercolour-removal']} >> "
        f"/Gs4 << /Type /ExtGState /HT /{v['halftone-name']} >> "
        f"/Gs5 << /Type /ExtGState /HT << /Type /Halftone /HalftoneType 5 /Default {halftone} /{v['halftone-colorant']} {halftone} >> >> >> "
        f"/ColorSpace << /{v['colour-space-resource']} [/Separation /{v['separation-colorant']} /DeviceRGB {tint}] "
        f"/DevN [/DeviceN [/{v['devicen-colorant']}] /DeviceRGB {tint} << /Colorants << /{v['colorants-key']} [/Separation /Spot /DeviceRGB {tint}] >> >>] >> "
        f"/Pattern << /{v['pattern-resource']} 12 0 R >> "
        f"/Shading << /{v['shading-resource']} << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [300 600 350 650] /Function {tint} >> >> "
        f"/XObject << /{RENAMED_RESOURCE} 13 0 R >>"
    )
    descriptor = "/Type /FontDescriptor /Flags 32 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), resources)
    objects[3] = (f"<< /Type /Font /Subtype /Type1 /BaseFont /{v['base-font']} /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding "
                  f"/Differences [65 /{v['glyph-name']}] >> /FirstChar 32 /LastChar 126 /Widths [{' '.join(['500'] * 95)}] /FontDescriptor 11 0 R >>").encode()
    objects += [
        b"<< /Type /Font /Subtype /Type0 /BaseFont /CidFont /Encoding /Identity-H /DescendantFonts [7 0 R] /ToUnicode 9 0 R >>",
        f"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /CidFont /CIDSystemInfo << /Registry ({v['registry']}) "
        f"/Ordering ({v['ordering']}) /Supplement 0 >> /FontDescriptor 8 0 R /DW 600 >>".encode(),
        f"<< {descriptor} /FontName /CidFont /Style << /Panose ({v['panose']}) >> >>".encode(),
        stream(f"/Type /CMap /CMapName /{v['cmap-name']} /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >>",
               b"/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange "
               b"1 beginbfchar <0024> <0041> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"),
        f"<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /{v['type3-glyph-name']} 14 0 R >> "
        f"/Encoding << /Type /Encoding /Differences [97 /{v['type3-glyph-name']}] >> /FirstChar 97 /LastChar 97 /Widths [1000] /Resources << >> >>".encode(),
        f"<< {descriptor} /FontName /{v['font-name']} /FontFamily ({v['font-family']}) /CharSet (/{v['char-set']}) >>".encode(),
        stream("/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 10 10] /XStep 10 /YStep 10 /Resources << >>", b"0 0 1 rg 0 0 5 5 re f"),
        stream(f"{IMAGE_HEAD} /Intent /{v['intent']} /ColorSpace [/Indexed /DeviceRGB 4 ({v['palette']})]",
               bytes(x // 8 for _ in range(SPACES_SIZE[1]) for x in range(SPACES_SIZE[0]))),
        stream("", b"1000 0 d0 0 0 500 500 re f"),
    ]
    return write_pdf(objects, f"/Root 1 0 R /ID [({v['file-id']}) (Second4400_8124b)]")


# drawings.pdf: a grid, a shaded band with hatching and a barcode, each with a value inside, for
# boxes that cover some parts of a drawing wholly and others in part (Risks: the drawing rule).
DRAWINGS = {"grid": "4400 8201", "shading": "4400 8202", "barcode": "4400 8203"}


def drawings() -> bytes:
    v = DRAWINGS
    grid = "".join(f"{x} 600 m {x} 700 l " for x in range(72, 373, 100)) + "".join(f"72 {y} m 372 {y} l " for y in (600, 650, 700))
    hatch = "".join(f"{x} 380 m {x + 60} 440 l " for x in range(72, 313, 10))
    bars = "".join(f"{100 + 3 * i} 250 {1 + i % 2} 50 re " for i in range(40))
    content = "".join([
        line(72, 740, 12, "Drawings page"),
        f"q 0.5 w {grid}S Q\n",
        line(185, 668, 12, v["grid"]),
        # A tick in the same cell, a drawing part that is neither a rectangle nor a line.
        "q 2 w 240 672 m 248 662 l 266 690 l S Q\n",
        "q 0.9 g 72 450 300 30 re f Q\n",
        line(80, 460, 12, f"Shaded {v['shading']}"),
        f"q 0.5 w {hatch}S Q\n",
        f"q 0 g {bars}f Q\n",
        line(110, 235, 12, v["barcode"]),
    ])
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode())), "/Root 1 0 R")


# section-boxes.pdf: two form sections, each a box drawn as four lines back to its start point, as some
# form generators draw them: filled white, then stroked with a 0.25 pt line, as two paths. The first
# ends there, the second closes after its fourth line too. A value is written inside each, underlined by
# a 0.5 pt line its mark's box covers whole, which redaction removes while the box stays. Below them,
# shapes a box may not partly cover: an open zigzag, a parallelogram drawn both with a fourth line and
# with a close after it, and a bow-tie, which leave their start or lean; and an out-and-back path along
# the axes that returns to its start, drawn both with a fourth line and with a close, which is not a
# rectangle.
SECTION_BOXES = {"line-closed": "4400 8601", "line-closed-and-closed": "4400 8602"}
SECTION_SHAPES = {
    "zigzag": "72 300 m 112 330 l 152 300 l 192 330 l 232 300 l",
    "parallelogram": "320 300 m 420 300 l 440 340 l 340 340 l 320 300 l",
    "parallelogram-closed": "460 300 m 540 300 l 560 340 l 480 340 l 460 300 l h",
    "bow-tie": "72 180 m 152 240 l 152 180 l 72 240 l 72 180 l",
    "out-and-back": "320 180 m 420 180 l 420 240 l 420 180 l 320 180 l",
    "out-and-back-closed": "320 80 m 420 80 l 420 140 l 420 80 l h",
}


def section_boxes() -> bytes:
    def section(y: int, close: str, value: str) -> str:
        box = f"20 {y} m 574 {y} l 574 {y + 60} l 20 {y + 60} l 20 {y} l {close}"
        underline = f"q 0 G 0.5 w 121 {y + 20.5} m 175.5 {y + 20.5} l S Q\n"
        return f"q 1 g {box}f Q\nq 0 G 0.25 w {box}S Q\n" + line(32, y + 44, 10, "Section") + line(120, y + 22, 12, value) + underline

    v = SECTION_BOXES
    content = (line(72, 740, 12, "Section boxes") + section(488, "", v["line-closed"]) + section(388, "h ", v["line-closed-and-closed"])
               + "".join(f"q 0 G 1 w {shape} S Q\n" for shape in SECTION_SHAPES.values()))
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode())), "/Root 1 0 R")


# layer-states.pdf: content and annotations on a layer that is off only by the default
# configuration's /BaseState /OFF, and on a layer rule (an OCMD, /P /AllOn) that is not met.
LAYER_STATES = {"base-state-annotation": "4400 8801", "rule-annotation": "4400 8802", "base-state-text": "4400 8803", "rule-text": "4400 8804"}


def layer_states() -> bytes:
    v = LAYER_STATES
    free_text = "/Type /Annot /Subtype /FreeText /DA (/Helv 12 Tf 0 g) /F 4"
    content = "".join([
        line(72, 740, 12, "Layer states page"),
        f"/OC /On BDC\n{line(72, 720, 12, 'Shown on a layer')}EMC\n",
        f"/OC /Off BDC\n{line(72, 700, 12, f'Base {v['base-state-text']}')}EMC\n",
        f"/OC /Rule BDC\n{line(72, 680, 12, f'Rule {v['rule-text']}')}EMC\n",
    ])
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R 7 0 R] /D << /BaseState /OFF /ON [6 0 R] >> >> >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> "
        b"/Properties << /On 6 0 R /Off 7 0 R /Rule 8 0 R >> >> /Contents 5 0 R /Annots [9 0 R 10 0 R] >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", content.encode()),
        b"<< /Type /OCG /Name (On) >>",
        b"<< /Type /OCG /Name (Off) >>",
        b"<< /Type /OCMD /OCGs [6 0 R 7 0 R] /P /AllOn >>",
        f"<< {free_text} /Rect [72 600 300 630] /OC 7 0 R /AP << /N 11 0 R >> >>".encode(),
        f"<< {free_text} /Rect [72 550 300 580] /OC 8 0 R /AP << /N 12 0 R >> >>".encode(),
        appearance((228, 30), note(f"Base {v['base-state-annotation']}")),
        appearance((228, 30), note(f"Rule {v['rule-annotation']}")),
    ]
    return write_pdf(objects, "/Root 1 0 R")


def jpeg_thumbnail() -> bytes:
    """A JPEG whose JFIF APP0 segment carries a 3 x 1 thumbnail, its nine RGB bytes a value."""
    jpeg = encoded("JPEG", quality=90, subsampling=0)
    app0 = 4 + int.from_bytes(jpeg[4:6], "big")
    jfif = segment(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x03\x01" + b"4400 8301")
    return one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /Filter /DCTDecode", jpeg[:2] + jfif + jpeg[app0:])


# actual-text-only.pdf: text in a Type 3 font whose glyph names map to no Unicode, with no ToUnicode,
# whose only reading is the ActualText around it. Step 5 removes the ActualText, so the text then
# reads as other letters (Risks).
ACTUAL_TEXT_ONLY = "4400 8401"
# Where its glyphs are drawn, in user space: eight 10 pt squares from x 72, on the line at y 600.
UNMAPPED_TEXT = (72, 598, 160, 612)


def actual_text_only() -> bytes:
    names = " ".join(f"/Gx{i}" for i in range(8))
    procs = " ".join(f"/Gx{i} {7 + i} 0 R" for i in range(8))
    content = line(72, 740, 12, "Unmapped text") + f"/Span << /ActualText ({ACTUAL_TEXT_ONLY}) >> BDC BT /T3 10 Tf 72 600 Td (abcdefgh) Tj ET EMC\n"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/Font << /F1 4 0 R /T3 6 0 R >>")
    objects.append(f"<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << {procs} >> "
                   f"/Encoding << /Type /Encoding /Differences [97 {names}] >> /FirstChar 97 /LastChar 104 /Widths [{' '.join(['1100'] * 8)}] "
                   "/Resources << >> >>".encode())
    objects += [stream("", f"1100 0 0 0 1000 1000 d1 0 0 {200 + 100 * i} 1000 re f".encode()) for i in range(8)]
    return write_pdf(objects, "/Root 1 0 R")


def wide_letter_boxes() -> bytes:
    """A sans-serif font, not embedded, declared half as wide again as Helvetica draws it: each letter's box
    reaches past its ink (CUJ 8). Not named Helvetica, so every reader takes the declared widths."""
    content = line(72, 700, 12, "Dear Jane Roe here")
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()))
    widths = " ".join(str(round(HELVETICA.get(chr(code), 556) * 1.5)) for code in range(32, 127))
    objects[3] = (f"<< /Type /Font /Subtype /Type1 /BaseFont /WideSans /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 126 /Widths [{widths}] "
                  "/FontDescriptor 6 0 R >>").encode()
    objects.append(b"<< /Type /FontDescriptor /FontName /WideSans /Flags 32 /FontBBox [-166 -225 1000 931] /ItalicAngle 0"
                   b" /Ascent 718 /Descent -207 /CapHeight 718 /StemV 88 >>")
    return write_pdf(objects, "/Root 1 0 R")


def lzw_encode(data: bytes) -> bytes:
    """LZW codes for `data` with no compression: a clear code, one 9-bit code a byte, a clear code
    every 200 bytes so the codes stay 9 bits, then end of data."""
    codes = []
    for at in range(0, len(data), 200):
        codes += [256, *data[at : at + 200]]
    codes.append(257)
    bits = "".join(f"{code:09b}" for code in codes)
    bits += "0" * (-len(bits) % 8)
    return bytes(int(bits[i : i + 8], 2) for i in range(0, len(bits), 8))


def run_length_encode(data: bytes) -> bytes:
    return b"".join(bytes([len(data[at : at + 128]) - 1]) + data[at : at + 128] for at in range(0, len(data), 128)) + b"\x80"


# data-after-end-filters.pdf: four images whose data, under LZW, ASCII85, ASCIIHex and RunLength,
# is followed by bytes no reader decodes, each holding a value.
DATA_AFTER_END_FILTERS = {"LZWDecode": "4400 8701", "ASCII85Decode": "4400 8702", "ASCIIHexDecode": "4400 8703", "RunLengthDecode": "4400 8704"}
DATA_AFTER_END_RECTS = {"LZWDecode": (100, 600, 228, 696), "ASCII85Decode": (300, 600, 428, 696),
                        "ASCIIHexDecode": (100, 400, 228, 496), "RunLengthDecode": (300, 400, 428, 496)}


def data_after_end_filters() -> bytes:
    encoders = {"LZWDecode": lzw_encode, "ASCII85Decode": lambda data: base64.a85encode(data) + b"~>",
                "ASCIIHexDecode": lambda data: data.hex().encode() + b">", "RunLengthDecode": run_length_encode}
    names = list(DATA_AFTER_END_FILTERS)
    content = "".join(f"q {placed(DATA_AFTER_END_RECTS[name])} cm /Im{i} Do Q\n" for i, name in enumerate(names))
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/XObject << " + " ".join(f"/Im{i} {6 + i} 0 R" for i in range(len(names))) + " >>")
    for name in names:
        data = encoders[name](RGB_PIXELS) + f"Tail {DATA_AFTER_END_FILTERS[name]}".encode()
        objects.append(stream(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /Filter /{name}", data))
    return write_pdf(objects, "/Root 1 0 R")


# name-trees.pdf: a catalog /Names with only a JavaScript tree and an appearance (AP) tree, so each
# tree's kind is recorded on its own: scripts-actions, and app-data for any tree but Dests,
# EmbeddedFiles and JavaScript.
NAME_TREES = {"javascript": "4400 8705", "other": "4400 8706"}


def name_trees() -> bytes:
    v = NAME_TREES
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", line(72, 740, 12, "Name trees page").encode()))
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R /Names << /JavaScript << /Names [(js) 6 0 R] >> /AP << /Names [(ap) 7 0 R] >> >> >>"
    objects += [f"<< /S /JavaScript /JS (app.alert\\('{v['javascript']}'\\)) >>".encode(),
                appearance((228, 30), note(f"Appearance {v['other']}"))]
    return write_pdf(objects, "/Root 1 0 R")


def grey_array_soft_mask() -> bytes:
    """An RGB image whose soft mask's colour space is the array [/DeviceGray], which reads as grey."""
    return one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /SMask 7 0 R /Filter /FlateDecode", zlib.compress(RGB_PIXELS),
                     [stream(f"{IMAGE_HEAD} /ColorSpace [/DeviceGray]", GREY_PIXELS, compress=True)])


# Files step 7's allowlist deletes from, where a key can't be kept as it is.
DELETED = {"wrong-type": "4400 8601", "jpx-parameters": "4400 8602", "postscript-left": "4400 8603"}


def wrong_type_value() -> bytes:
    """A page whose /Rotate, kept for a number, holds a string."""
    return write_pdf(page_objects(f"/MediaBox [0 0 612 792] /Rotate ({DELETED['wrong-type']})", stream("", line(72, 740, 12, "Wrong type").encode())), "/Root 1 0 R")


def jpx_parameters() -> bytes:
    """A JPEG 2000 image with parameters for JPXDecode, which takes none."""
    return one_image(f"/Type /XObject /Subtype /Image /Width {SPACES_SIZE[0]} /Height {SPACES_SIZE[1]} /Filter /JPXDecode "
                     f"/DecodeParms << /Note ({DELETED['jpx-parameters']}) >>", without_comments(encoded("JPEG2000", no_jp2=True)))


def postscript_left() -> bytes:
    """A PostScript XObject with no /Subtype2 in the page tree's own resources, which no page draws, so
    step 5's filter never meets it; it fits two roles we delete."""
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", line(72, 740, 12, "PostScript left").encode()))
    objects[1] = b"<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /XObject << /PS1 6 0 R >> >> >>"
    objects.append(stream("/Type /XObject /Subtype /PS", f"72 600 moveto (Client {DELETED['postscript-left']}) show".encode()))
    return write_pdf(objects, "/Root 1 0 R")


def refused_font(font: str) -> bytes:
    """A page whose text is drawn in `font`."""
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", line(72, 740, 12, "Refused font").encode()))
    objects[3] = font.encode()
    return write_pdf(objects, "/Root 1 0 R")


def jpeg_without_end() -> bytes:
    jpeg = encoded("JPEG", quality=90, subsampling=0)
    return one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /Filter /DCTDecode", jpeg[: jpeg.rindex(b"\xff\xd9")])


def jpeg_unwalkable() -> bytes:
    """A JPEG with stray bytes between two of its segments, where a marker must start."""
    jpeg = encoded("JPEG", quality=90, subsampling=0)
    app0 = 4 + int.from_bytes(jpeg[4:6], "big")
    return one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /Filter /DCTDecode", jpeg[:app0] + b"Stray 4400 8507" + jpeg[app0:])


def codestream_without_end() -> bytes:
    raw = without_comments(encoded("JPEG2000", no_jp2=True))
    return one_image(f"/Type /XObject /Subtype /Image /Width {SPACES_SIZE[0]} /Height {SPACES_SIZE[1]} /Filter /JPXDecode", raw[: raw.rindex(b"\xff\xd9")])


def jp2_without_codestream() -> bytes:
    """A JP2 file with no codestream box. MuPDF can't read it, wherever it sits, so step 5 refuses it before
    step 7's rule for it is reached."""
    jp2 = encoded("JPEG2000")
    return one_image(f"/Type /XObject /Subtype /Image /Width {SPACES_SIZE[0]} /Height {SPACES_SIZE[1]} /Filter /JPXDecode", jp2[: jp2.index(b"jp2c") - 4])


def two_roles_reversed() -> bytes:
    """two-roles.pdf with the soft mask's user drawn first, so the walk meets the shared image in the role
    that keeps /Matte first."""
    content = f"q {placed((300, 600, 428, 696))} cm /A Do Q\nq {placed((100, 600, 228, 696))} cm /B Do Q\n"
    objects = page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), "/XObject << /A 6 0 R /B 7 0 R >>")
    objects += [
        stream(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /SMask 7 0 R", RGB_PIXELS, compress=True),
        stream(f"{IMAGE_HEAD} /ColorSpace /DeviceGray /Matte [0 0 0]", GREY_PIXELS, compress=True),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# The files preparation refuses under a rule of Appendix A.1 or A.2 that no other fixture reaches,
# each holding a value: refused, nothing of them is kept.
REFUSED = {
    "no-role": lambda: refused_font("<< /Type /Font /Subtype /Bogus /BaseFont /Helvetica /Encoding /WinAnsiEncoding /Note (4400 8501) >>"),
    "role-tie": lambda: refused_font("<< /Type /Font /BaseFont /Helvetica /Encoding /WinAnsiEncoding /Note (4400 8502) >>"),
    "wrong-element": lambda: refused_font(f"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 34 "
                                          "/Widths [278 (4400 8503) 355] >>"),
    "parameters-without-filter": lambda: one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /DecodeParms << /Predictor 1 /Note (4400 8504) >>", RGB_PIXELS),
    "crypt-filter": lambda: one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /Filter [/Crypt] /DecodeParms [<< /Type /CryptFilterDecodeParms /Name /Identity >>]",
                                      RGB_PIXELS),
    "filter-before-image-filter": lambda: one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /Filter [/CCITTFaxDecode /DCTDecode]",
                                                    with_metadata(encoded("JPEG", quality=90, subsampling=0), "4400 8506", extra=False)),
    "jpeg-unwalkable": jpeg_unwalkable,
    "separation-soft-mask": lambda: one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /SMask 7 0 R", RGB_PIXELS, [
        stream(f"{IMAGE_HEAD} /ColorSpace [/Separation /Spot /DeviceGray << /FunctionType 2 /Domain [0 1] /C0 [1] /C1 [0] /N 1 >>]", GREY_PIXELS)]),
    "parameters-array-element": lambda: one_image(f"{IMAGE_HEAD} /ColorSpace /DeviceRGB /Filter [/ASCIIHexDecode /FlateDecode] "
                                                  "/DecodeParms [<< /Note (4400 8509) >> null]", zlib.compress(RGB_PIXELS).hex().encode() + b">"),
    "element-without-place": lambda: one_image(f"{IMAGE_HEAD} /ColorSpace [/ICCBased 7 0 R (4400 8510)]", RGB_PIXELS,
                                               [stream("/N 3 /Alternate /DeviceRGB", b"not a profile")]),
    "two-roles-reversed": two_roles_reversed,
    "jpeg-without-end": jpeg_without_end,
    "codestream-without-end": codestream_without_end,
    "jp2-without-codestream": jp2_without_codestream,
}

# The auto-*.pdf files: payment card numbers for Auto mode's tests (docs/designs/auto-mode.md,
# slice V1). Every number is made up and passes the Luhn check; a near-miss fails it.
def luhn_digit(body: str) -> str:
    """The digit that makes `body` followed by it pass the Luhn check."""
    total = sum(int(d) if i % 2 else (2 * int(d) - 9 if int(d) > 4 else 2 * int(d)) for i, d in enumerate(reversed(body)))
    return str(-total % 10)


def card_number(body: str) -> str:
    """`body` with its check digit, in groups of four."""
    digits = body + luhn_digit(body)
    return " ".join(digits[at : at + 4] for at in range(0, len(digits), 4))


def pages_pdf(contents: list[str], font: str = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
              extra: list[bytes] | None = None) -> bytes:
    """Letter-size pages of text in `font`, object 3: catalog, pages, font, `extra`, then each page and its content."""
    first = 4 + len(extra or [])
    kids = " ".join(f"{first + 2 * i} 0 R" for i in range(len(contents)))
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", f"<< /Type /Pages /Kids [{kids}] /Count {len(contents)} >>".encode(), font.encode(), *(extra or [])]
    for i, content in enumerate(contents):
        objects += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {first + 2 * i + 1} 0 R >>".encode(),
                    stream("", content.encode())]
    return write_pdf(objects, "/Root 1 0 R")


# auto-card.pdf: one card number, and a near-miss one digit away from it.
AUTO_CARD = card_number("411111111111111")
AUTO_NEAR_MISS = AUTO_CARD[:-1] + str((int(AUTO_CARD[-1]) + 1) % 10)


def auto_card() -> bytes:
    return pages_pdf([line(72, 700, 12, "Statement for June 2026") + line(72, 670, 12, f"Card number {AUTO_CARD}")
                      + line(72, 640, 12, f"Reference {AUTO_NEAR_MISS}")])


# auto-offset.pdf: a card number after a character stored as two UTF-16 units (U+1D400, drawn
# with code 0x80) and the ligature "fi" (U+FB01, code 0x83), both given by the font's ToUnicode map.
AUTO_OFFSET_CARD = card_number("400000000000000")
AUTO_OFFSET_UNICODE = (b"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /AutoOffset def "
                       b"1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <20> <7E> <0020> endbfrange "
                       b"2 beginbfchar <80> <D835DC00> <83> <FB01> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end")


def auto_offset() -> bytes:
    return pages_pdf([line(72, 700, 12, f"Paid to \\200 \\203rm, card {AUTO_OFFSET_CARD} in full")],
                     "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 4 0 R >>",
                     [stream("", AUTO_OFFSET_UNICODE)])


# auto-shapes.pdf: on page 1, two card numbers that touch, with only a slash between them, and one
# that runs across a line end; on page 2, 300 different card numbers, six to a line.
AUTO_TOUCHING = (card_number("422222222222222"), card_number("455555555555555"))
AUTO_ACROSS_LINES = card_number("433333333333333")
AUTO_HUNDREDS = [card_number(f"4{i:014d}") for i in range(1, 301)]


def auto_shapes() -> bytes:
    across = AUTO_ACROSS_LINES.split(" ")
    first = (line(72, 700, 12, f"Cards on file {AUTO_TOUCHING[0].replace(' ', '')}/{AUTO_TOUCHING[1].replace(' ', '')} today")
             + line(72, 670, 12, f"Paid with card {' '.join(across[:2])}") + line(72, 655, 12, f"{' '.join(across[2:])} on 3 May"))
    rows = [", ".join(AUTO_HUNDREDS[at : at + 6]) for at in range(0, len(AUTO_HUNDREDS), 6)]
    return pages_pdf([first, "".join(line(36, 760 - 14 * i, 7, row) for i, row in enumerate(rows))])


# auto-pages.pdf: twelve pages, with a different card number on pages 1, 5 and 12.
AUTO_PAGE_CARDS = {1: card_number("466666666666666"), 5: card_number("477777777777777"), 12: card_number("488888888888888")}


def auto_pages() -> bytes:
    return pages_pdf([line(72, 700, 12, f"Statement page {n}") + (line(72, 670, 12, f"Card {AUTO_PAGE_CARDS[n]}") if n in AUTO_PAGE_CARDS else "")
                      for n in range(1, 13)])


# merge-names.pdf: a name the model splits in two (docs/designs/merge-findings.md). "Shams Hasan
# Rizvi" on page 1, broken over two lines on page 2; "Shams" and "Hasan Rizvi" apart, with another
# name between them, on page 3; a card number the pattern stage finds on page 4.
MERGE_NAMES_PAGES = [["I, Shams Hasan Rizvi, of 14 Park Road, state as follows."],
                     ["The lease was signed by Shams", "Hasan Rizvi in front of the agent."],
                     ["Later Shams called Priya Natarajan and Hasan Rizvi."],
                     [f"Card number {AUTO_CARD}"]]


def merge_names() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(lines)) for lines in MERGE_NAMES_PAGES])


# merge-statement.pdf and merge-letter.pdf: the documents the owner merged values and moved edges in
# (docs/designs/phased-workbench.md, section 5). In the statement: a name in two parts, side by side,
# apart, over two lines and on two pages; "MEERA K" with ". S." after it at two of its three places;
# "Dev Malhotra", whose first name stands alone too. The letter holds the statement's names, in part.
MERGE_STATEMENT_PAGES = [["I, Shams Hasan Rizvi, of 14 Park Road, Pune 411001, make this statement.",
                          "1. Shams called Priya Natarajan and Hasan Rizvi on 3 March 2027.",
                          "2. The flat is let to Ms Leela", "Fernandes, who signed for it.",
                          "3. Arjun Mehta Rao paid the deposit at Harbour Bank.",
                          "4. The clerk, MEERA K. S., took the receipt.", "5. Dev Malhotra was not there."],
                         ["6. Read over to Shams Hasan Rizvi by MEERA K. S. on 4 March 2027.",
                          "7. MEERA K keeps the file, and Dev has a copy.",
                          "8. Hasan Rizvi lives at 3 Dock Lane, Kochi 682001.", "9. Signed: Arjun Mehta Rao."]]
MERGE_LETTER_LINES = ["Shams asked me to write. Please send the papers to Hasan Rizvi,",
                      "with a copy to Priya Natarajan.", "Shams will call you on Monday."]


def merge_statement() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(lines)) for lines in MERGE_STATEMENT_PAGES])


def merge_letter() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(MERGE_LETTER_LINES))])


# merge-form.pdf: a table as a tax form has it, two people side by side, whose first names stand in
# one row and last names in the row under it, so the page reads "Mira Tomas Okafor Okafor"; the
# last name stands once more under the table (docs/designs/phased-workbench.md, section 5).
def merge_form() -> bytes:
    cells = [(72, 700, "Dependent 1"), (300, 700, "Dependent 2"), (72, 670, "Mira"), (300, 670, "Tomas"),
             (72, 650, "Okafor"), (300, 650, "Okafor"), (72, 600, "Signed by Ms Okafor.")]
    return pages_pdf(["".join(line(x, y, 12, text) for x, y, text in cells)])


# spelled-form.pdf and spelled-letter.pdf: one name spelled in three ways, for the one value merge
# (docs/designs/phased-workbench.md, section 5): a form with a letter to a box, which reads "N O R A" and
# "O K A F O R"; the name in full, twice on page 1 and once on page 2; and "NORA 0KAFOR", with a zero, on
# page 2. "Tomas Berg" is another person. The letter has it in full, and with the zero.
def boxed(x: float, y: float, word: str) -> str:
    """`word` a letter to a box, the boxes drawn."""
    return "".join(f"0.8 w {x + 15 * i} {y - 5} 15 17 re S\n" + line(x + 15 * i + 4, y, 12, letter) for i, letter in enumerate(word))


def spelled_form() -> bytes:
    first = ["I, NORA OKAFOR, agree to the rules.", "Send the card to NORA OKAFOR.", "Proposed by Tomas Berg."]
    second = ["Received from NORA 0KAFOR in March.", "Paid by NORA OKAFOR.", "Checked by Tomas Berg."]
    return pages_pdf([line(72, 700, 12, "First name") + boxed(180, 700, "NORA") + line(72, 670, 12, "Surname") + boxed(180, 670, "OKAFOR")
                      + "".join(line(72, 620 - 30 * i, 12, text) for i, text in enumerate(first)),
                      "".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(second))])


def spelled_letter() -> bytes:
    lines = ["Dear NORA OKAFOR,", "The card reads NORA 0KAFOR.", "Yours, the club"]
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(lines))])


# age-lease.pdf and age-invoice.pdf: an age that also stands elsewhere as an ordinary number, for
# hiding one place only (docs/designs/phased-workbench.md, slice 3, CUJ 2). "30" four times in the
# lease, the first the tenant's age; "Whitlock" alone, and inside "Dana Whitlock"; the invoice
# hides "30" too.
AGE_LEASE_LINES = ["Tenant Dana Whitlock, aged 30, of Flat 2.", "Rent is due on day 30 of each month.",
                   "Either side gives 30 days of notice.", "The deposit is kept for 30 weeks.", "Signed by Whitlock for the tenant."]
AGE_INVOICE_LINES = ["Invoice for Dana Whitlock", "Paid within 30 days."]


def age_lease() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(AGE_LEASE_LINES))])


def age_invoice() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(AGE_INVOICE_LINES))])


# will-lease.pdf and will-note.pdf: a name that is also a word, for the places Auto did not find
# (docs/designs/phased-workbench.md, slice 4, CUJ 3). The person "Will" at 2 places and the word
# "will" at 9; "Whitlock" and "Rizvi" alone and inside a full name; the note names Will too.
WILL_LEASE_PAGES = [["Lease of Flat 2. Ask Will at the office.", "The tenant will pay rent on day one.",
                     "The landlord will keep the roof dry.", "Each side will give notice in writing."],
                    ["The deposit will be held for one year.", "It will be paid back, and will earn nothing.",
                     "The tenant will report damage, and will allow visits."],
                    ["Dana Whitlock will sign for the tenant.", "Signed by Will for the landlord.",
                     "Whitlock and Hasan Rizvi were there.", "Hasan Rizvi took the keys from Rizvi."]]
WILL_NOTE_LINES = ["Note for the office.", "Ask Will for the keys."]


def will_lease() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(lines)) for lines in WILL_LEASE_PAGES])


def will_note() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(WILL_NOTE_LINES))])


# auto-edges.pdf: values for moving a found value's edges (slice R3). "7788 2211" three times, after
# "No." twice; "4471-2290-5531" twice, written two ways; and "4471.2290", the shorter value alone.
AUTO_EDGES_LINES = ["Acct No. 7788 2211 opened", "Acct No. 7788 2211 closed", "Ref 7788 2211 held",
                    "Member 4471-2290-5531 since 2019", "Member card 4471 2290 5531 renewed", "Card 4471.2290 issued"]


def auto_edges() -> bytes:
    return pages_pdf(["".join(line(72, 700 - 30 * i, 12, text) for i, text in enumerate(AUTO_EDGES_LINES))])


# The pseudonym-*.pdf files: inputs for Phase 5's writer (docs/designs/pseudonyms-and-restore.md,
# slice S1). Each holds values to be marked, never a stand-in; tests/oracle/README.md lists them and
# what each is for. Lines are Helvetica at x 72 unless a builder says otherwise.
def rotated_page(degrees: int, texts: list[str]) -> bytes:
    """A letter-size page turned by `/Rotate`, with `texts` set upright on its own unturned page."""
    return write_pdf(page_objects(f"/MediaBox [0 0 612 792] /Rotate {degrees}", stream("", text_lines(texts).encode())), "/Root 1 0 R")


def one_page(content: str, resources: str = "/Font << /F1 4 0 R >>", extra: list[bytes] | None = None) -> bytes:
    """A letter-size page: `page_objects`' five objects, then `extra` from object 6."""
    return write_pdf(page_objects("/MediaBox [0 0 612 792]", stream("", content.encode()), resources) + (extra or []), "/Root 1 0 R")


def text_lines(texts: list[str], size: float = 12, gap: float = 20) -> str:
    return "".join(line(72, 700 - gap * at, size, text) for at, text in enumerate(texts))


def literal(text: str) -> str:
    return "(" + re.sub(r"([\\()])", r"\\\1", text) + ")"


def grey_image(size: tuple[int, int], bars: list[tuple[float, float, float, float]], rect: tuple[float, float, float, float],
               blank: tuple[float, float, float, float] | None = None) -> bytes:
    """A grey image drawn over `rect`, light with a soft gradient, and dark where each bar (user space) lies.
    With `blank`, every pixel that box touches is white, as a correct writer leaves the pixels under a value."""
    w, h = size
    x0, y0, x1, y1 = rect
    sx, sy = (x1 - x0) / w, (y1 - y0) / h

    def level(px: int, py: int) -> int:
        left, top = x0 + px * sx, y1 - py * sy
        if blank is not None and left < blank[2] and blank[0] < left + sx and top - sy < blank[3] and blank[1] < top:
            return 255
        x, y = left + sx / 2, top - sy / 2
        return 40 if any(b0 <= x <= b2 and b1 <= y <= b3 for b0, b1, b2, b3 in bars) else 200 + (px + py) % 40

    pixels = bytes(level(px, py) for py in range(h) for px in range(w))
    return stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceGray", pixels, compress=True)


def word_bars(x: float, y: float, size: float, text: str) -> list[tuple[float, float, float, float]]:
    """A bar over each word of a line, from its baseline to 0.7 of the font size, as a scan shows ink."""
    bars, at = [], x
    for word in text.split(" "):
        bars.append((at, y, at + width(word, size), y + 0.7 * size))
        at += width(word + " ", size)
    return bars


def image_page(content: str, bars: list[tuple[float, float, float, float]] | None = None, resources: str = "",
               blank: tuple[float, float, float, float] | None = None) -> bytes:
    """`content` drawn over a grey picture of the whole page, dark under each of `bars`; `blank` as `grey_image`'s."""
    image = grey_image((153, 198), bars or [], (0, 0, 612, 792), blank)
    return one_page("q 612 0 0 792 0 0 cm /Im1 Do Q\n" + content, "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >>" + resources, [image])


SCANNED = ["Scanned for Gwendolyn Ashworth-Pike on 3 May.", "Filed by the clerk."]


def invisible_over_image(fill: str, resources: str = "") -> bytes:
    """A scan whose words are dark bars, with its text as invisible text over them; `fill` comes before the
    text, and a box filled with the same fill after it."""
    content = f"{fill}BT 3 Tr /F1 12 Tf 72 700 Td {literal(SCANNED[0])} Tj 0 -20 Td {literal(SCANNED[1])} Tj ET 72 600 60 12 re f\n"
    return image_page(content, [bar for at, text in enumerate(SCANNED) for bar in word_bars(72, 700 - 20 * at, 12, text)], resources)


def words_by_matrix(words: list[str]) -> str:
    """One line at y 700 with no space characters, each word placed by a text matrix of its own."""
    at, ops = 72.0, []
    for word in words:
        ops.append(f"1 0 0 1 {at:.3f} 700 Tm {literal(word)} Tj")
        at += width(word + " ", 12)
    return "BT /F1 12 Tf " + " ".join(ops) + " ET\n"


def words_by_moves(words: list[str]) -> str:
    """One line at y 700 with no space characters, one show for each word, each placed by a move from the last."""
    moves = ["72 700"] + [f"{width(word + ' ', 12):.3f} 0" for word in words[:-1]]
    return "BT /F1 12 Tf " + " ".join(f"{move} Td {literal(word)} Tj" for move, word in zip(moves, words)) + " ET\n"


def form_drawn(times: int) -> bytes:
    """A form XObject holding one line, drawn `times` times down the page."""
    form = stream("/Type /XObject /Subtype /Form /BBox [0 -5 400 15] /Resources << /Font << /F1 4 0 R >> >>",
                  b"BT /F1 12 Tf 0 0 Td (The tenant Rosalind Achebe signed the lease.) Tj ET")
    draws = "".join(f"q 1 0 0 1 72 {660 - 40 * at} cm /Fm1 Do Q\n" for at in range(times))
    return one_page(line(72, 700, 12, "A form follows, then the same form again.") + draws,
                    "/Font << /F1 4 0 R >> /XObject << /Fm1 6 0 R >>", [form])


def two_byte_font(vertical: bool = False) -> list[bytes]:
    """A Type0 font, object 6, with two-byte codes that are the characters' Unicode values, and its parts."""
    widths = " ".join(f"{ord(c)} [{w}]" for c, w in HELVETICA.items() if " " <= c <= "~")
    unicode = (b"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /TwoByte def 1 begincodespacerange <0000> <FFFF> "
               b"endcodespacerange 1 beginbfrange <0020> <007E> <0020> endbfrange endcmap CMapName currentdict /CMap defineresource pop end end")
    return [f"<< /Type /Font /Subtype /Type0 /BaseFont /Helvetica /Encoding /Identity-{'V' if vertical else 'H'} /DescendantFonts [7 0 R] /ToUnicode 8 0 R >>".encode(),
            f"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Helvetica /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
            f"/FontDescriptor 9 0 R /CIDToGIDMap /Identity /DW 556 /W [{widths}] >>".encode(),
            stream("", unicode),
            b"<< /Type /FontDescriptor /FontName /Helvetica /Flags 32 /FontBBox [-166 -225 1000 931] /ItalicAngle 0 /Ascent 718 /Descent -207 /CapHeight 718 /StemV 88 >>"]


def two_byte(text: str) -> str:
    return "<" + "".join(f"{ord(c):04X}" for c in text) + ">"


def type3_font() -> list[bytes]:
    """A Type3 font, object 6, whose every letter is a filled box, and its glyphs from object 7."""
    letters = sorted(set("Type three: Ezra Quill"))
    # Standard glyph names, by which readers map a Type3 font's codes to text.
    names = {c: {" ": "space", ":": "colon"}.get(c, c) for c in letters}
    procs = " ".join(f"/{names[c]} {7 + at} 0 R" for at, c in enumerate(letters))
    differences = " ".join(f"{ord(c)} /{names[c]}" for c in letters)
    widths = " ".join(str(HELVETICA[chr(code)]) if chr(code) in names else "0" for code in range(32, 123))
    font = (f"<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << {procs} >> "
            f"/Encoding << /Type /Encoding /Differences [{differences}] >> /FirstChar 32 /LastChar 122 /Widths [{widths}] /Resources << >> >>")
    return [font.encode(), *[stream("", f"{HELVETICA[c]} 0 d0 {'' if c == ' ' else f'40 0 {HELVETICA[c] - 80} 700 re f'}".encode()) for c in letters]]


# reading-page.json: the reading page of Phase 5's reading test (slice S0a): two paragraphs, a block in
# two columns and a table row, one text object per line. Each value is written [value|STAND_IN], with
# the stand-in a pseudonymised file writes for it when the values are marked in page order.
READING_PAGE = json.loads((FIXTURES / "reading-page.json").read_text())
READING_VALUE = re.compile(r"\[([^|\]]+)\|([^\]]+)\]")


def reading_page() -> bytes:
    size = READING_PAGE["size"]
    text = "".join(line(at["x"], at["y"], size, READING_VALUE.sub(r"\1", at["text"])) for at in READING_PAGE["lines"])
    cells = "".join(f"{x0} {y0} {x1 - x0} {y1 - y0} re " for x0, y0, x1, y1 in READING_PAGE["cells"])
    return pages_pdf([f"{text}0.5 w {cells}S\n"])


def clip_line_ends() -> bytes:
    """Values at the end of a line inside a clipping path, each with less room to the clip's edge than its
    stand-in's width: the text area a browser prints a page in, a cell inside it, and a line down the page."""
    def clip(x: float, y: float, w: float, h: float) -> str:
        return f"q {x} {y:.2f} {w:.2f} {h:.2f} re W n "

    area, cell, turned = "The returns were filed late by Suvarna", "Deposit paid in full by Devika", "Checked by Imelda"
    return one_page(f"{clip(72, 400, width(area, 12) + 6, 320)}{line(72, 700, 12, area)}"
                    f"{clip(72, 650, width(cell, 12) + 5, 26)}{line(72, 660, 12, cell)}Q Q\n"
                    f"{clip(540, 300 - width(turned, 12) - 6, 30, width(turned, 12) + 6)}BT /F1 12 Tf 0 -1 1 0 552 300 Tm ({turned}) Tj ET Q\n")


def many_gradients() -> bytes:
    """A line with a name, over 160 bands each painted with a gradient of its own: enough that a gradient
    MuPDF freed too early is in memory used again by the time the page is drawn once more."""
    shadings, content = "", line(72, 700, 12, "Candidate: Cordelia Ravenscroft, shift one.")
    for at in range(160):
        x, y = 72 + at % 8 * 58, 100 + at // 8 * 24
        shape = f"/ShadingType 2 /Coords [{x} 0 {x + 50} 0]" if at % 2 == 0 else f"/ShadingType 3 /Coords [{x + 25} {y + 9} 0 {x + 25} {y + 9} 30]"
        shadings += (f"/Sh{at} << {shape} /ColorSpace /DeviceGray /Function << /FunctionType 2 /Domain [0 1] "
                     f"/C0 [{0.5 + at % 40 / 100:.2f}] /C1 [0.95] /N 1 >> >> ")
        content += f"q {x} {y} 50 18 re W n /Sh{at} sh Q\n"
    return one_page(content, f"/Font << /F1 4 0 R >> /Shading << {shadings}>>")


DRAWN_NAME = ("q 0.1 g 1 w 150 696 m 160 716 170 690 180 708 c 190 724 200 692 212 704 c 224 716 232 694 240 706 c"
              " 250 718 262 690 272 704 c 280 714 288 698 296 700 c S Q\n")
IMAGE_VISIBLE = ("Patient: ", "Hamish Calloway-Reid")
GRID = "".join(f"72 {y} m 540 {y} l " for y in (690, 662, 634)) + "".join(f"{x} 634 m {x} 690 l " for x in (72, 220, 540))

PSEUDONYM = {
    "short-value": lambda: one_page(text_lines(["Signed by Al on 3 May at the office."])),
    "line-end": lambda: one_page(text_lines([
        "Letter of engagement", "Priya Raman-Ellis confirms that this firm will act for Theodore Blackwood",
        "in the sale of 4 Juniper Close, Hove, which completes in June.", "Questions go to t.blackwood@example.net or 01632 960 118.",
        "Theodore Blackwood signs below to agree."])),
    "clip-line-end": clip_line_ends,
    # Twelve phone numbers, one a line, so that a project gives PHONE_1 to PHONE_12.
    "twelve-phones": lambda: one_page(text_lines([f"01632 960 {number}" for number in range(101, 113)])),
    "two-values": lambda: one_page(text_lines(["Please call Jane Roe 0161 496 0123 before noon today."])),
    "spellings": lambda: one_page(text_lines(["Jane Roe signed the lease on 3 May.", "J. Roe paid the deposit by card.",
                                             "Ms Roe asked Bob Lee for a receipt.", "Call 0161 496 0123 before noon."])),
    "tinted-band": lambda: one_page("0.85 g 64 694 300 22 re f 0 g\n" + line(72, 700, 12, "Beneficiary: Odette Marchetti, by deed.")
                                    + "0.5 w 72 697 m 240 697 l S\n"),
    "form-table": lambda: one_page("0.5 w " + GRID + "S\n" + line(80, 670, 12, "Client name") + line(228, 670, 12, "Ines Varga")
                                   + "0.5 w 226 667 m 400 667 l S\n" + line(80, 642, 12, "Matter") + line(228, 642, 12, "Sale of land")),
    "drawn-name": lambda: one_page(line(72, 700, 12, "Signed:") + DRAWN_NAME + "BT 3 Tr /F1 12 Tf 150 700 Td (Konstantin Avery) Tj ET\n"),
    # A heading's tab as an exam admit card draws one: rounded corners made the clipping path, painted with a
    # shading that states no bounds of its own. One name is clear of the tab (x 200-400, y 520-545), one on it,
    # and one on a band (x 200-400, y 446-468) painted with the same shading through a plain rectangle.
    "gradient-tab": lambda: one_page(
        line(72, 700, 12, "Candidate: Cordelia Ravenscroft, shift one.")
        + "q 206 520 m 394 520 l 397.3 520 400 522.7 400 526 c 400 539 l 400 542.3 397.3 545 394 545 c 206 545 l "
          "202.7 545 200 542.3 200 539 c 200 526 l 200 522.7 202.7 520 206 520 c h W n /Sh1 sh Q\n"
        + line(210, 528, 12, "Invigilator: Thaddeus Ellingham")
        + "q 200 446 200 22 re W n /Sh1 sh Q\n" + line(210, 452, 12, "Marker: Marguerite Oduya"),
        "/Font << /F1 4 0 R >> /Shading << /Sh1 << /ShadingType 2 /ColorSpace /DeviceGray /Coords [200 0 400 0] "
        "/Function << /FunctionType 2 /Domain [0 1] /C0 [0.75] /C1 [0.95] /N 1 >> >> >>"),
    "many-gradients": many_gradients,
    "tight-lines-image": lambda: image_page(text_lines(["Lines set close over a picture:", "Lorcan Whitfield wrote first,",
                                                        "Mireille Dufresne wrote next,", "and both signed the page."], size=11, gap=10)),
    "punctuation": lambda: one_page(text_lines(["The lease was signed by Jane Roe, on 3 May.", "Call \\(555\\) 123-4567 after noon."])),
    # A bracket at a value's end stays when its partner is inside (decision 56): one line for each case.
    "brackets": lambda: one_page(text_lines(["Ring \\(555\\) 123-4567, or write.", "Deliver to 12 High Street \\(rear\\), Leeds.",
                                             "Witness \\(Jane Roe\\) signed; Jane Roe paid.", "Fax [\\(555\\) 987-6543] only.",
                                             "Ref \\(Ext 12 open."])),
    "image-visible": lambda: image_page(line(72, 700, 12, "".join(IMAGE_VISIBLE))),
    "image-invisible": lambda: invisible_over_image(""),
    "rotated": lambda: one_page("BT /F1 12 Tf 0 1 -1 0 560 100 Tm (Reviewer: Marisol Etxeberria) Tj ET\n"
                                "BT /F1 12 Tf -1 0 0 -1 400 400 Tm (Copied to Dorothea Vanstone) Tj ET\n"
                                "BT /F1 12 Tf 0 -1 1 0 52 700 Tm (Filed by Leopold Kowalczyk) Tj ET\n"),
    "justified": lambda: one_page("BT /F1 12 Tf 9 Tw 72 700 Td (The estate of Cosima Albrecht passes to her heirs.) Tj ET\n"),
    "page-rotate-90": lambda: rotated_page(90, ["Statement for the account of", "Theodora Quigley-Marsh, 14 Elm Row,", "dated 3 December 2026."]),
    "page-rotate-270": lambda: rotated_page(270, ["Statement for the account of", "Barnaby Ellsworth-Pryce, 9 Kiln Lane,", "dated 3 December 2026."]),
    "margin-turned": lambda: one_page(text_lines(["Abstract. We study how readers follow a page.", "Results hold for every reader we tried."])
                                      + "BT /F1 10 Tf 0 1 -1 0 40 260 Tm (Preprint 2612.01234, corresponding author Ingrid Halvorsen, 3 Dec 2026) Tj ET\n"),
    "overlap-a": lambda: one_page(text_lines(["Sent to Anneliese Brandt-Okoye at noon."])),
    "overlap-b": lambda: one_page(text_lines(["The account name Juniper Holdings is still open."])),
    "overlap-c": lambda: one_page(text_lines(["Witness Rosalind Achebe-Nwosu signed the deed."])),
    "overlap-d": lambda: one_page(text_lines(["Deliver to Morwenna Pike, 7 Gull Lane, Truro today."])),
    "overlap-e": lambda: one_page(text_lines(["Copy to Delphine Moreau Laurent Vasseur please."])),
    "overlap-f": lambda: one_page(text_lines(["Notified Evangeline Thistlewood by post."])),
    "overlap-g": lambda: pages_pdf([text_lines(["The deed was witnessed by Wilhelmina", "Castellanos at the office, and is held by Augustin"]),
                                     text_lines(["Beaumont-Ray in trust."])]),
    "overlap-h-1": lambda: one_page(text_lines(["The trustee Ottilie Fairbanks-Rhodes agreed."])),
    "overlap-h-2": lambda: one_page(text_lines(["Ottilie Fairbanks-Rhodes wrote again in May."])),
    "overlap-i": lambda: one_page(text_lines(["Write to jane.roe@example.com for help."])),
    "under-box": lambda: one_page(text_lines(["Paid to Cornelius Abernathy in full."])),
    "box-clips": lambda: one_page(text_lines(["The notary Seraphina Holloway-Grant sealed it."])),
    "reading-page": reading_page,
    "relative-moves": lambda: one_page(f"BT /F1 12 Tf 72 700 Td {literal('Send the signed letter to Cornelius Abernathy before Friday.')} Tj "
                                       f"0 -20 Td {literal('His phone is 0161 496 0123 and he answers after noon.')} Tj ET\n"),
    "matrix-per-word": lambda: one_page(words_by_matrix(["The", "account", "holder", "Philippa", "Oyelaran-Smith", "signed", "it."])),
    "kerned-array": lambda: one_page("BT /F1 12 Tf 72 700 Td [(Paid t) 20 (o Ja) -15 (cqueline B) 30 (eaumont-Ra) 12 (y on Mon) 25 (day.)] TJ "
                                     "0 -20 Td [(Card ) 10 (4929 ) -20 (1234 5) 15 (678 9012) 30 ( was used.)] TJ ET\n"),
    "show-per-word": lambda: one_page(words_by_moves(["The", "witness", "was", "Ottoline", "Fairweather", "of", "Leeds."])),
    "split-two-shows": lambda: one_page("BT /F1 12 Tf 72 700 Td (Please pay Maximilian Ha) Tj (rtwell-Jones today.) Tj ET\n"),
    "split-two-objects": lambda: one_page(f"BT /F1 12 Tf 72 700 Td (Please pay Maximilian Ha) Tj ET\n"
                                          f"BT /F1 12 Tf {72 + width('Please pay Maximilian Ha', 12):.3f} 700 Td (rtwell-Jones today.) Tj ET\n"),
    "two-byte-font": lambda: one_page(f"BT /F1 12 Tf 72 720 Td (Paid in a two-byte font:) Tj ET\nBT /F2 12 Tf 72 700 Td "
                                      f"{two_byte('The payee Ingrid Solberg-Haas will be paid by')} Tj 0 -20 Td {two_byte('transfer to 77-01-42 55519023 on Monday.')} Tj ET\n",
                                      "/Font << /F1 4 0 R /F2 6 0 R >>", two_byte_font()),
    "spacing-scaling": lambda: one_page("BT /F1 12 Tf 1.2 Tc 4 Tw 80 Tz 72 700 Td (The adviser Evangeline Thistlewood will call.) Tj "
                                        "0 -20 Td (Her line is 020 7946 0321 on weekdays.) Tj ET\n"),
    "rise": lambda: one_page("BT /F1 12 Tf 72 700 Td (Signed by ) Tj 3 Ts (Augustina Pemberton) Tj 0 Ts ( in the presence of a witness.) Tj ET\n"),
    "scaling-matrix": lambda: one_page("BT /F1 1 Tf 12 0 0 12 72 700 Tm (Refer the file to Leopold Kowalczyk today.) Tj ET\n"),
    "invisible-grey": lambda: invisible_over_image("0.3 g "),
    "invisible-named-space": lambda: invisible_over_image("1 0 0 rg 72 760 10 10 re f /CS0 cs ",
                                                          " /ColorSpace << /CS0 [/CalRGB << /WhitePoint [0.9505 1 1.089] >>] >>"),
    "invisible-bare-sc": lambda: invisible_over_image("0.5 sc "),
    "form-once": lambda: form_drawn(1),
    "form-twice": lambda: form_drawn(2),
    "form-inherits-colour": lambda: one_page(
        "q 0 0 1 rg /Fm1 Do Q\n", "/Font << /F1 4 0 R >> /XObject << /Fm1 6 0 R >>",
        [stream("/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >>",
                b"BT 3 Tr /F1 12 Tf 72 700 Td (Scanned for Leocadia Brightwater today.) Tj 0 Tr 0 -20 Td (Seen by the clerk.) Tj ET 72 600 50 10 re f")]),
    "own-font": lambda: one_page("BT /F1 12 Tf 72 700 Td (Witness: ) Tj /F2 12 Tf (Bartholomew Okonkwo-Reyes) Tj /F1 12 Tf ( signed.) Tj ET\n",
                                 "/Font << /F1 4 0 R /F2 6 0 R >>", [b"<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>"]),
    "fonts-a-b-a": lambda: one_page("BT /F1 12 Tf 72 700 Td (Ask Primrose Vantongeren first.) Tj ET\n"
                                    "q BT 7 Tr /F1 12 Tf 72 680 Td (Ignatius Featherstonehaugh) Tj ET Q\n"
                                    "BT /F1 12 Tf 72 660 Td (Then Wolfgang Abernethy-Price.) Tj ET\n"),
    "missing-font": lambda: one_page("BT /F9 12 Tf 72 720 Td (Early line.) Tj ET\nBT /F1 12 Tf 72 700 Td (Pay Octavia Wainwright-Hale now.) Tj ET\n"),
    "clipped-copy": lambda: one_page("q 0 0 50 50 re W n BT /F1 12 Tf 72 700 Td (Paid to Evander Quillfeather today.) Tj ET Q\n"
                                     "BT /F1 12 Tf 72 700 Td (Paid to Evander Quillfeather today.) Tj ET\n"),
    "refused-clip-modes": lambda: one_page("".join(f"q BT {mode} Tr /F1 12 Tf 72 {700 - 20 * at} Td {literal(f'Mode {mode}: {name}')} Tj ET Q\n"
                                                   for at, (mode, name) in enumerate([(4, "Cassius Ambrose"), (5, "Linnea Halvorsen"),
                                                                                      (6, "Benedikt Orland"), (7, "Seren Aldwych")]))),
    "refused-vertical": lambda: one_page(f"BT /F1 12 Tf 72 720 Td (Written down the page:) Tj ET\nBT /F2 12 Tf 300 700 Td {two_byte('Ysolde Marchbank')} Tj ET\n",
                                         "/Font << /F1 4 0 R /F2 6 0 R >>", two_byte_font(vertical=True)),
    "refused-type3": lambda: one_page("BT /F2 12 Tf 72 700 Td (Type three: Ezra Quill) Tj ET\n", "/Font << /F1 4 0 R /F2 6 0 R >>", type3_font()),
    "refused-scaling": lambda: one_page("BT /F1 12 Tf 0 Tz 72 700 Td (Squeezed away: Perpetua Lindgren) Tj ET\n"
                                        "BT /F1 12 Tf -100 Tz 540 680 Td (Mirrored: Caspian Thorne) Tj ET\n"),
    "refused-clipped-away": lambda: one_page("q 72 690 160 30 re W n BT /F1 12 Tf 72 700 Td (Clipped: Aurelio Fontanesi-Vale) Tj ET Q\n"),
    "refused-pattern": lambda: one_page("/Pattern cs /P1 scn 72 600 300 100 re f\n", "/Font << /F1 4 0 R >> /Pattern << /P1 6 0 R >>",
                                        [stream("/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 300 100] /XStep 300 /YStep 100 "
                                                "/Resources << /Font << /F1 4 0 R >> >>", b"BT /F1 12 Tf 10 40 Td (Pattern: Isadora Penhallow) Tj ET")]),
    "refused-soft-mask": lambda: one_page("q /GS1 gs 0 0 1 rg 72 600 300 100 re f Q\n",
                                          "/Font << /F1 4 0 R >> /ExtGState << /GS1 << /Type /ExtGState /SMask << /Type /Mask /S /Luminosity /G 6 0 R >> >> >>",
                                          [stream("/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Group << /S /Transparency /CS /DeviceGray >> "
                                                  "/Resources << /Font << /F1 4 0 R >> >>", b"1 g BT /F1 12 Tf 82 640 Td (Mask: Florian Esterhazy) Tj ET")]),
    "refused-turned-30": lambda: one_page("BT /F1 12 Tf 0.866 0.5 -0.5 0.866 72 600 Tm (Copy to Dorothea Vanstone please.) Tj ET\n"),
    "refused-picture-over": lambda: one_page(line(72, 700, 12, "Received from Benedict Ashcombe today.")
                                             + "q 100 0 0 24 140 694 cm /Im1 Do Q\n", "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >>",
                                             [grey_image((25, 6), [], (140, 694, 240, 718))]),
}


# scripts-names.pdf: one name in each of Greek, Cyrillic, Chinese and Hebrew, for restore into a PDF
# (slice S6). Marked in page order as Person, they get PERSON_1 to PERSON_4; ai-scripts.pdf and
# ai-no-font.pdf hold those stand-ins. The font's codes are the characters' Unicode values with a map
# back to Unicode and no font program, so readers read the names exactly; the build draws other glyphs.
SCRIPT_NAMES = [("Witness: ", "Αλέξανδρος Παπαδόπουλος"), ("Payer: ", "Иван Петров Ёлкин"), ("Contact: ", "陳美玲 黃志強"),
                ("Agent: ", "דוד כהן")]


def unicode_font(text: str) -> list[bytes]:
    """A Type0 font, object 6, whose two-byte codes are the Unicode values of `text`'s characters, each 600 wide."""
    chars = sorted(set(text))
    mapping = " ".join(f"<{ord(c):04X}> <{ord(c):04X}>" for c in chars)
    unicode = (f"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Names def 1 begincodespacerange <0000> <FFFF> "
               f"endcodespacerange {len(chars)} beginbfchar {mapping} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end").encode()
    return [b"<< /Type /Font /Subtype /Type0 /BaseFont /Names /Encoding /Identity-H /DescendantFonts [7 0 R] /ToUnicode 8 0 R >>",
            b"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Names /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
            b"/FontDescriptor 9 0 R /CIDToGIDMap /Identity /DW 600 >>",
            stream("", unicode),
            b"<< /Type /FontDescriptor /FontName /Names /Flags 32 /FontBBox [-166 -225 1000 931] /ItalicAngle 0 /Ascent 718 /Descent -207 /CapHeight 718 /StemV 88 >>"]


def scripts_names() -> bytes:
    lines = [label + name for label, name in SCRIPT_NAMES]
    content = "BT /F2 12 Tf 72 700 Td " + " 0 -20 Td ".join(f"<{''.join(f'{ord(c):04X}' for c in text)}> Tj" for text in lines) + " ET\n"
    return one_page(content, "/Font << /F1 4 0 R /F2 6 0 R >>", unicode_font("".join(lines)))


# The ai-*.pdf files: PDFs as an AI tool writes them, holding stand-ins, for restore into a PDF (slice
# S6). They use the stand-ins pseudonym-line-end.pdf's five values get when marked in page order:
# PERSON_1 (Priya Raman-Ellis), PERSON_2 (Theodore Blackwood), ADDRESS_1, EMAIL_1 and PHONE_1.
def runs_by_matrix(runs: list[str]) -> str:
    """One 11 pt line whose runs each have a text matrix of their own."""
    at, ops = 72.0, []
    for run in runs:
        ops.append(f"1 0 0 1 {at:.3f} 720 Tm {literal(run)} Tj")
        at += width(run, 11)
    return "BT /F1 11 Tf " + " ".join(ops) + " ET\n"


def form_and_link() -> bytes:
    """A line with a link over its stand-in, and a filled text field whose value is a stand-in."""
    field = appearance((200, 20), "/Tx BMC BT /F1 12 Tf 2 5 Td (PERSON_1) Tj ET EMC")
    objects = page_objects("/MediaBox [0 0 612 792] /Annots [6 0 R 7 0 R]",
                           stream("", (line(72, 700, 12, "Write to EMAIL_1 about the sale.") + line(72, 660, 12, "Buyer:")).encode()))
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [7 0 R] /DA (/F1 12 Tf 0 g) /DR << /Font << /F1 4 0 R >> >> >> >>"
    objects += [f"<< /Type /Annot /Subtype /Link /Rect [{72 + width('Write to ', 12):.1f} 696 {72 + width('Write to EMAIL_1', 12):.1f} 712] "
                "/Border [0 0 0] /A << /S /URI /URI (mailto:EMAIL_1) >> >>".encode(),
                b"<< /Type /Annot /Subtype /Widget /FT /Tx /T (buyer) /V (PERSON_1) /DA (/F1 12 Tf 0 g) /Rect [120 655 320 675] /F 4 /AP << /N 8 0 R >> >>",
                field]
    return write_pdf(objects, "/Root 1 0 R")


def fields_and_links(lines: list[str], fields: list[tuple[str, str]], links: list[str], width: int = 200) -> bytes:
    """A page of `lines`, a filled text field `width` points wide for each (name, value) below them
    whose appearance shows its value, and a link for each address, one over each line in turn."""
    annotations: list[bytes] = []
    widgets: list[int] = []
    for at, (name, value) in enumerate(fields):
        number = 6 + len(annotations)
        widgets.append(number)
        y = 600 - 30 * at
        annotations += [f"<< /Type /Annot /Subtype /Widget /FT /Tx /T {literal(name)} /V {literal(value)} /DA (/F1 12 Tf 0 g) "
                        f"/Rect [120 {y} {120 + width} {y + 20}] /F 4 /AP << /N {number + 1} 0 R >> >>".encode(),
                        appearance((width, 20), f"/Tx BMC BT /F1 12 Tf 2 5 Td {literal(value)} Tj ET EMC")]
    for at, address in enumerate(links):
        widgets.append(6 + len(annotations))
        y = 696 - 20 * at
        annotations.append(f"<< /Type /Annot /Subtype /Link /Rect [72 {y} 200 {y + 16}] /Border [0 0 0] /A << /S /URI /URI {literal(address)} >> >>".encode())
    refs = " ".join(f"{number} 0 R" for number in widgets)
    labels = "".join(line(72, 605 - 30 * at, 12, f"{name}:") for at, (name, _) in enumerate(fields))
    objects = page_objects(f"/MediaBox [0 0 612 792] /Annots [{refs}]", stream("", (text_lines(lines) + labels).encode()))
    fields_refs = " ".join(f"{6 + 2 * at} 0 R" for at in range(len(fields)))
    objects[0] = f"<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [{fields_refs}] /DA (/F1 12 Tf 0 g) /DR << /Font << /F1 4 0 R >> >> >> >>".encode()
    return write_pdf(objects + annotations, "/Root 1 0 R")


def field_kinds() -> bytes:
    """Text fields restore leaves or writes in a special way: one whose MaxLen is shorter than the
    value, a comb field, a rich text field, one field shown by two widgets, and two widgets with no
    name. Each widget's appearance shows its value."""
    def widget(number: int, y: int, entries: str, value: str) -> list[bytes]:
        return [f"<< /Type /Annot /Subtype /Widget {entries} /DA (/F1 12 Tf 0 g) /Rect [120 {y} 320 {y + 20}] /F 4 "
                f"/AP << /N {number + 1} 0 R >> >>".encode(),
                appearance((200, 20), f"/Tx BMC BT /F1 12 Tf 2 5 Td {literal(value)} Tj ET EMC")]
    objects = page_objects("/MediaBox [0 0 612 792] /Annots [6 0 R 8 0 R 10 0 R 13 0 R 15 0 R 17 0 R 19 0 R]",
                           stream("", line(72, 700, 12, "Field kinds.").encode()))
    objects[0] = (b"<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R 8 0 R 10 0 R 12 0 R 17 0 R 19 0 R] "
                  b"/DA (/F1 12 Tf 0 g) /DR << /Font << /F1 4 0 R >> >> >> >>")
    objects += widget(6, 640, "/FT /Tx /T (limited) /MaxLen 10 /V (PERSON_1)", "PERSON_1")
    objects += widget(8, 610, "/FT /Tx /T (comb) /Ff 16777216 /MaxLen 20 /V (PERSON_1)", "PERSON_1")
    objects += widget(10, 580, "/FT /Tx /T (rich) /Ff 33554432 /V (PERSON_1) /RV (<p>PERSON_1</p>)", "PERSON_1")
    objects.append(b"<< /FT /Tx /T (shared) /V (PERSON_2) /Kids [13 0 R 15 0 R] >>")
    objects += widget(13, 550, "/Parent 12 0 R", "PERSON_2")
    objects += widget(15, 520, "/Parent 12 0 R", "PERSON_2")
    objects += widget(17, 490, "/FT /Tx /V (PERSON_1)", "PERSON_1")
    objects += widget(19, 460, "/FT /Tx /V (PERSON_2)", "PERSON_2")
    return write_pdf(objects, "/Root 1 0 R")


def own_redaction() -> bytes:
    """A stand-in, and a Redact annotation the file already holds over two words of the next line."""
    x0 = 72 + width("Draft note: ", 12)
    x1 = x0 + width("keep private", 12)
    content = (line(72, 700, 12, "Signed by PERSON_1 on Monday.") + line(72, 680, 12, "Draft note: keep private.")).encode()
    objects = page_objects("/MediaBox [0 0 612 792] /Annots [6 0 R]", stream("", content))
    objects.append(f"<< /Type /Annot /Subtype /Redact /Rect [{x0:.1f} 676 {x1:.1f} 692] "
                   f"/QuadPoints [{x0:.1f} 692 {x1:.1f} 692 {x0:.1f} 676 {x1:.1f} 676] >>".encode())
    return write_pdf(objects, "/Root 1 0 R")


AI = {
    "relative-moves": lambda: one_page("BT /F1 11 Tf 72 720 Td (Summary of the sale for PERSON_2.) Tj 0 -16 Td "
                                       "(PERSON_1 will send the deed to ADDRESS_1 in June.) Tj 0 -16 Td (Ask EMAIL_1 or call PHONE_1.) Tj ET\n"),
    "matrix-per-run": lambda: one_page(runs_by_matrix(["The buyer is ", "PERSON_2", ", who lives at ", "ADDRESS_1", "."])),
    "kerned-arrays": lambda: one_page("BT /F1 11 Tf 72 720 Td [(The buy) 15 (er PER) -10 (SON_2 wro) 20 (te to EMA) 5 (IL_1 on Monday.)] TJ ET\n"),
    "word-per-operator": lambda: one_page(words_by_moves(["PERSON_1", "signed", "for", "PERSON_2", "on", "Friday."])),
    "table-cell": lambda: one_page("0.5 w " + GRID + "S\n" + line(80, 670, 12, "Seller") + line(228, 670, 12, "PERSON_1")
                                   + line(80, 642, 12, "Phone") + line(228, 642, 12, "PHONE_1")),
    "split-lines": lambda: one_page(text_lines(["The deed was sent by PERSON_", "2 on Monday, and PERSON_1 replied."])),
    "line-end-digit": lambda: one_page(text_lines(["For questions, write to EMAIL_1 or call PHONE_1",
                                                   "2 copies of the deed are enclosed."])),
    # For pseudonym-twelve-phones.pdf's project: PHONE_1 ends a line before a line that starts with "2", as PHONE_12 would if the PDF broke it there.
    # PHONE_1 is restored all the same (decision 58).
    "line-end-twelve": lambda: one_page(text_lines(["For the deed, call PHONE_1", "2 copies are enclosed."])),
    "invented": lambda: one_page(text_lines(["PERSON_1 met PERSON_9 at the office."])),
    # Stand-ins whose values are Greek, Cyrillic and Chinese: patch 0006's two-byte form writes them.
    "scripts": lambda: one_page(text_lines(["Signed by PERSON_1 on Friday.", "Payment from PERSON_2 was late.", "Contact PERSON_3 by noon."])),
    # PERSON_4 of scripts-names.pdf is a Hebrew name, which no font of the build writes: it stays.
    "no-font": lambda: one_page(text_lines(["Signed by PERSON_1 and PERSON_4 today."])),
    # Text shaped like stand-ins beside a stand-in of the project: only PERSON_1 is one.
    "neighbours": lambda: one_page(text_lines(["PERSON_10 met PERSON_1 and MY_PERSON_1 today."])),
    # A stand-in for the start of a word, as when only part of the word is marked: it is restored with the word's other letters after it.
    "word-start": lambda: one_page(text_lines(["We thank PERSON_1ji for the deed, and PERSON_10ji for the keys."])),
    # A stand-in drawn mirrored, which patch 0006 does not write into: it fails the check and stays.
    "unwritable": lambda: one_page(line(72, 700, 12, "Signed by PERSON_1 today.") + "BT /F1 12 Tf -100 Tz 300 660 Td (Copy: PERSON_2) Tj ET\n"),
    "form-link": form_and_link,
    # Fields holding a stand-in the project did not give, and one beside a longer shape: only PERSON_1 is restored.
    "field-unknown": lambda: fields_and_links(["Fields with stand-ins the project did not give."],
                                              [("witness", "PERSON_9"), ("agent", "PERSON_10 for PERSON_1")], []),
    # A field too narrow for "Theodore Blackwood": its appearance would clip the value, so restore's check
    # leaves PERSON_2; PERSON_1 in the page's text is restored.
    "field-narrow": lambda: fields_and_links(["Signed by PERSON_1 today."], [("seller", "PERSON_2")], [], width=60),
    # Text fields restore leaves: past MaxLen, comb, rich text and with no name; and one field shown twice, restored in both.
    "field-kinds": field_kinds,
    # Fields for scripts-names.pdf's project: a Greek and a Chinese value are restored; a Hebrew one, which
    # no font of the build writes, stays PERSON_4.
    "field-no-font": lambda: fields_and_links(["Fields in three scripts."], [("greek", "PERSON_1"), ("chinese", "PERSON_3"), ("hebrew", "PERSON_4")], []),
    # Link addresses: a mailto: and a web address are restored, the values written as UTF-8 with %; a
    # stand-in in a web address's host, and one in a tel: address, stay.
    "links": lambda: fields_and_links(["Mail the seller", "The buyer's page", "A host", "Call the seller"], [],
                                      ["mailto:EMAIL_1?subject=PERSON_1", "https://example.invalid/clients/PERSON_2?phone=PHONE_1",
                                       "https://PERSON_1.example.invalid/", "tel:PHONE_1"]),
    # A Redact annotation the file already held is carried out with restore's own (decision 43).
    "own-redaction": own_redaction,
}


# Phase 7: pictures of text, and image files (docs/designs/ocr-and-images.md, "The fixtures").
#
# Every picture is drawn here from made-up text, letter by letter, so each letter's place is known.
# For each fixture this also computes what its leak entries need, in the picture's own pixels after
# it is turned upright (T10), origin top-left: `words`, the fixed reading a test gives the fake
# engine; for each marked value one upright box around each of its letters (`must`); and the
# padded region of each of the value's words cut into slices (`may`), with T26's numbers. The app
# computes the slices with its own code (slice S2): the rule is written twice on purpose.
# `leak_entries()` gives the entries, and running this file writes them into leak-vectors.json.

# Aileron Regular, which Pillow carries, so every machine draws the same letters.
SCAN_FONT = ImageFont.load_default(size=28)
PAGE_PICTURE = (1020, 1320)
# A letter-size page, 612 x 792 points, drawn by a picture of 1020 x 1320 pixels: 120 pixels an inch.
POINTS_A_PIXEL = 612 / 1020
# The outside checker counts ink removed where it moved by at least half its contrast with the paper,
# and by more than the noise level. The ink, and each of its blends with the paper at a letter's
# edge, is drawn so that a black box or stand-in over it, and a white blank, each move it that far
# (`assert_ink_colour`): mid grey in a grey picture, pure blue in a colour one. An anti-aliased
# stand-in or box label drawn into an image file's pixels over blue ink moves it by at least half too.
PAPER, INK = 245, 90
BLUE_INK = (0, 0, 255)
REMOVED_SHARE = 0.5
# The largest noise level a check of these fixtures uses: `outside` for the Display P3 JPEG file
# (`P3_OUTSIDE`).
LARGEST_NOISE = 25
# T26: a word's box grows by 25% of its height at each end along its line and 10% across it, and is
# cut into slices no longer than half its height. A mark on part of a word grows an end inside the
# word by PAD_INNER (docs/designs/ocr-and-images.md, Appendix D).
PAD_ALONG, PAD_ACROSS, SLICE = 0.25, 0.10, 0.5
PAD_INNER = 0.04
Point = tuple[float, float]


@dataclass(frozen=True)
class Letter:
    char: str
    origin: Point  # where it is drawn: its left end on the baseline, before the picture is turned
    box: tuple[float, float, float, float]  # its ink, before the picture is turned


@dataclass(frozen=True)
class Word:
    text: str
    line: int
    letters: tuple[Letter, ...]


@dataclass(frozen=True)
class Line:
    x: float
    baseline: float
    text: str
    gap: float | None = None  # the space between its words in pixels; a space of the font's when None
    tracking: float = 0  # pixels added between each two letters of a word, as a statement printed letter-spaced has


@dataclass
class Sheet:
    """A picture of lines of text, turned by `angle` degrees about its centre as a tilted scan is."""
    lines: list[Line]
    values: list[str]  # the values whose letters get `must` boxes and whose words get `may` slices
    angle: float = 0
    size: tuple[int, int] = PAGE_PICTURE
    # How far OCR's word boxes reach above and below the ink, as a share of its height: PaddleOCR's
    # are about as tall as the distance between lines.
    reach: float = 0
    # Values that are part of a word (T26): each value's word, and the place of its first letter there.
    parts: dict[str, tuple[str, int]] = field(default_factory=dict)
    # Whether the reading gives each word's letter edges (T47).
    edges: bool = False
    words: list[Word] = field(init=False)

    def __post_init__(self) -> None:
        self.words = [word for number, line in enumerate(self.lines) for word in typeset(number, line)]

    def turned(self, point: Point) -> Point:
        """Where a point lands once the picture is turned, as Pillow's `rotate` turns it."""
        if not self.angle:
            return point
        cx, cy = self.size[0] / 2, self.size[1] / 2
        t = math.radians(self.angle)
        dx, dy = point[0] - cx, point[1] - cy
        return cx + dx * math.cos(t) + dy * math.sin(t), cy - dx * math.sin(t) + dy * math.cos(t)

    def part(self, value: str) -> tuple[Word, int] | None:
        """For a value that is part of a word: that word, and the place of the value's first letter in it."""
        if value not in self.parts:
            return None
        text, first = self.parts[value]
        word = next(word for word in self.words if word.text == text)
        assert word.text[first : first + len(value)] == value, f"{value!r} is not at {first} in {text!r}"
        return word, first

    def value_words(self, value: str) -> list[Word]:
        """The words that spell `value`, on one line, or the word it is part of."""
        found = self.part(value)
        if found is not None:
            return [found[0]]
        parts = value.split(" ")
        for at in range(len(self.words) - len(parts) + 1):
            run = self.words[at : at + len(parts)]
            if [word.text.strip(",.:;") for word in run] == parts and len({word.line for word in run}) == 1:
                return run
        raise LookupError(f"{value!r} is not on the sheet")

    def value_letters(self, value: str) -> list[Letter]:
        """The letters of `value`: its words' letters, without punctuation that ends a word."""
        found = self.part(value)
        if found is not None:
            return list(found[0].letters[found[1] : found[1] + len(value)])
        letters = []
        for word in self.value_words(value):
            letters += [letter for letter in word.letters[: len(word.text.rstrip(",.:;"))]]
        return letters

    def layer(self, letters: list[Letter]) -> Image.Image:
        """How much ink covers each pixel, 0 to 255, when only `letters` are drawn."""
        cover = Image.new("L", self.size, 0)
        draw = ImageDraw.Draw(cover)
        for letter in letters:
            draw.text(letter.origin, letter.char, font=SCAN_FONT, fill=255, anchor="ls")
        return cover.rotate(self.angle, resample=Image.Resampling.BICUBIC, center=(self.size[0] / 2, self.size[1] / 2)) if self.angle else cover

    def all_letters(self) -> list[Letter]:
        return [letter for word in self.words for letter in word.letters]

    def picture(self) -> Image.Image:
        return on_paper(self.layer(self.all_letters()))

    def quad(self, word: Word) -> list[list[float]]:
        """A word's four corners from its start, clockwise: the box of its ink along its line, grown by `reach`, turned."""
        x0 = min(letter.box[0] for letter in word.letters)
        y0 = min(letter.box[1] for letter in word.letters)
        x1 = max(letter.box[2] for letter in word.letters)
        y1 = max(letter.box[3] for letter in word.letters)
        y0, y1 = y0 - self.reach * (y1 - y0), y1 + self.reach * (y1 - y0)
        return [[float(round(v, 2)) for v in self.turned(corner)] for corner in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]

    def letter_edges(self, word: Word) -> list[float]:
        """T47: the edge between each two letters of a word, halfway between their inks as the reader
        places it, as a fraction of the length of the word's box along its line, to a ten-thousandth."""
        x0 = min(letter.box[0] for letter in word.letters)
        x1 = max(letter.box[2] for letter in word.letters)
        return [round(((a.box[2] + b.box[0]) / 2 - x0) / (x1 - x0), 4) for a, b in zip(word.letters, word.letters[1:])]

    def reading(self) -> list[dict]:
        """The words a test gives the fake engine for this picture."""
        def edges(word: Word) -> dict:
            return {"edges": self.letter_edges(word)} if self.edges and len(word.letters) > 1 else {}
        return [{"text": word.text, "quad": self.quad(word), "line": word.line, **edges(word)} for word in self.words]

    def shares(self, value: str) -> tuple[float, float]:
        """Where a value that is part of a word runs along it: from its first letter's start to its
        last letter's end, fractions of the word's length, at the word's letter edges."""
        found = self.part(value)
        assert found is not None and self.edges
        word, first = found
        cuts = [0.0, *self.letter_edges(word), 1.0]
        return cuts[first], cuts[first + len(value)]

    def must(self, value: str) -> list[list[int]]:
        """One upright box around each of the value's letters, a pixel wider than its turned ink."""
        boxes = []
        for letter in self.value_letters(value):
            x0, y0, x1, y1 = letter.box
            corners = [self.turned(corner) for corner in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
            boxes.append([math.floor(min(x for x, _ in corners)) - 1, math.floor(min(y for _, y in corners)) - 1,
                          math.ceil(max(x for x, _ in corners)) + 1, math.ceil(max(y for _, y in corners)) + 1])
        return boxes

    def may(self, value: str) -> list[list[float]]:
        if self.part(value) is not None:
            return slices(self.quad(self.value_words(value)[0]), *self.shares(value))
        return [box for word in self.value_words(value) for box in slices(self.quad(word))]


def typeset(number: int, line: Line) -> list[Word]:
    """A line's words, each letter placed where `Sheet.layer` draws it."""
    gap = SCAN_FONT.getlength(" ") if line.gap is None else line.gap
    words, x = [], line.x
    for text in line.text.split(" "):
        letters = []
        for at, char in enumerate(text):
            origin = (x + SCAN_FONT.getlength(text[:at]) + at * line.tracking, line.baseline)
            left, top, right, bottom = SCAN_FONT.getbbox(char, anchor="ls")
            letters.append(Letter(char, origin, (origin[0] + left, origin[1] + top, origin[0] + right, origin[1] + bottom)))
        words.append(Word(text, number, tuple(letters)))
        x += SCAN_FONT.getlength(text) + (len(text) - 1) * line.tracking + gap
    return words


def slices(quad: list[list[float]], begin: float = 0.0, end: float = 1.0) -> list[list[float]]:
    """T26's slices of a word, or of its part from `begin` to `end`, fractions of its length: its box
    from its quad, grown by 25% of its height at each of the word's own ends along its line,
    PAD_INNER at an end inside the word, and 10% across it, cut into the fewest slices of equal
    length no longer than half its height; each slice's upright box, rounded outwards to a hundredth
    of a pixel."""
    (sx, sy), (ex, ey), _, (bx, by) = quad
    length, height = math.dist((sx, sy), (ex, ey)), math.dist((sx, sy), (bx, by))
    along = ((ex - sx) / length, (ey - sy) / length)
    across = ((bx - sx) / height, (by - sy) / height)
    pad_begin = PAD_ALONG if begin == 0 else PAD_INNER
    pad_end = PAD_ALONG if end == 1 else PAD_INNER
    out = begin * length - pad_begin * height
    start = (sx + out * along[0] - PAD_ACROSS * height * across[0],
             sy + out * along[1] - PAD_ACROSS * height * across[1])
    padded_length, padded_height = (end - begin) * length + (pad_begin + pad_end) * height, height * (1 + 2 * PAD_ACROSS)
    count = math.ceil(padded_length / (SLICE * height))
    boxes = []
    for at in range(count):
        a, b = padded_length * at / count, padded_length * (at + 1) / count
        corners = [(start[0] + s * along[0] + t * across[0], start[1] + s * along[1] + t * across[1])
                   for s in (a, b) for t in (0, padded_height)]
        boxes.append([math.floor(min(x for x, _ in corners) * 100) / 100, math.floor(min(y for _, y in corners) * 100) / 100,
                      math.ceil(max(x for x, _ in corners) * 100) / 100, math.ceil(max(y for _, y in corners) * 100) / 100])
    return boxes


def assert_ink_colour(ink: int | tuple[int, ...], paper: int | tuple[int, ...]) -> None:
    """The colour rule above: for the ink and every blend of it with the paper that the checker counts
    as ink, black and white each lie at least half its contrast away, and further than the noise."""
    ink_channels = (ink,) if isinstance(ink, int) else ink
    paper_channels = (paper,) if isinstance(paper, int) else paper
    for step in range(1, 21):
        blend = [round(p + step / 20 * (i - p)) for i, p in zip(ink_channels, paper_channels)]
        contrast = max(abs(b - p) for b, p in zip(blend, paper_channels))
        if contrast <= LARGEST_NOISE:
            continue
        for moved in (max(blend), max(255 - b for b in blend)):
            assert moved > LARGEST_NOISE and moved >= REMOVED_SHARE * contrast, f"ink {ink} on {paper} breaks the colour rule"


def on_paper(cover: Image.Image, paper: int | tuple[int, ...] = PAPER, ink: int | tuple[int, ...] = INK) -> Image.Image:
    assert_ink_colour(ink, paper)
    mode = "L" if isinstance(paper, int) else "RGB"
    picture = Image.new(mode, cover.size, paper)
    picture.paste(ink, mask=cover)
    return picture


def mask_of(size: tuple[int, int], boxes: list[list[float]]) -> Image.Image:
    """255 on every pixel a box overlaps by more than an edge, as the outside checker reads a region."""
    mask = Image.new("L", size, 0)
    for x0, y0, x1, y1 in boxes:
        mask.paste(255, (math.floor(x0), math.floor(y0), math.ceil(x1), math.ceil(y1)))
    return mask


def ink_of(picture: Image.Image, paper: tuple[int, ...] | int, noise: int) -> Image.Image:
    """255 on every pixel the outside checker counts as ink: one that differs from the paper by more
    than the noise level in a channel."""
    difference = ImageChops.difference(picture, Image.new(picture.mode, picture.size, paper))
    largest = difference.split()[0]
    for band in difference.split()[1:]:
        largest = ImageChops.lighter(largest, band)
    return largest.point(lambda level: 255 if level > noise else 0)


def paper_around(picture: Image.Image, ring: Image.Image) -> tuple[int, ...] | int:
    """The paper's colour as the outside checker takes it: each channel's most common level among the
    pixels of the ring (`ring_around`), or of the whole picture where the ring is empty."""
    levels = picture.histogram(mask=ring if held(ring) else None)
    colour = tuple(max(range(256), key=lambda level: levels[band * 256 + level]) for band in range(len(picture.getbands())))
    return colour if len(colour) > 1 else colour[0]


def held(mask: Image.Image) -> int:
    return mask.histogram()[255]


def ring_around(sheet: Sheet, value: str) -> Image.Image:
    """The pixels the outside checker reads a value's paper from: the slices of the sheet that meet its
    letters' boxes and no other value's, outside every value's boxes."""
    boxes = sheet.must(value)
    others = [box for other in sheet.values if other != value for box in sheet.must(other)]
    def meets(each: list[float], among: list[list[int]]) -> bool:
        return any(each[0] < box[2] and box[0] < each[2] and each[1] < box[3] and box[1] < each[3] for box in among)
    own = [each for other in sheet.values for each in sheet.may(other) if meets(each, boxes) and not meets(each, others)]
    return ImageChops.subtract(mask_of(sheet.size, own), mask_of(sheet.size, boxes + others))


def check_regions(sheet: Sheet, draw: Callable[[list[Letter]], Image.Image], noise: int) -> None:
    """What the regions promise, on the picture as it is stored (`draw` draws some of the sheet's
    letters so), with ink as the outside checker counts it: every pixel of a value's ink lies in its
    `must` boxes, no other letter's does, and every ink pixel in a `must` box lies in a `may` slice.
    So a writer that blanks the slices leaves none of the value's ink."""
    whole = draw(sheet.all_letters())
    for value in sheet.values:
        own = set(map(id, sheet.value_letters(value)))
        must, may = mask_of(sheet.size, sheet.must(value)), mask_of(sheet.size, sheet.may(value))
        paper = paper_around(whole, ring_around(sheet, value))
        alone = ink_of(draw(sheet.value_letters(value)), paper, noise)
        others = ink_of(draw([letter for letter in sheet.all_letters() if id(letter) not in own]), paper, noise)
        assert held(ImageChops.subtract(alone, must)) == 0, f"{value!r} has ink outside its letters' boxes"
        assert held(ImageChops.multiply(others, must)) == 0, f"another letter's ink is inside a box of {value!r}"
        assert held(alone) > 0, f"{value!r} has no ink"
        counted_in_boxes = ImageChops.multiply(ink_of(whole, paper, noise), must)
        assert held(ImageChops.subtract(counted_in_boxes, may)) == 0, f"the slices of {value!r} miss ink in its boxes"
        found = sheet.part(value)
        # A value that is part of a word: most of the ink of each of the word's other letters lies
        # outside its slices, where the check holds the picture unchanged, so their staying is judged.
        for letter in [] if found is None else found[0].letters:
            if id(letter) not in own:
                alone_letter = ink_of(draw([letter]), paper, noise)
                assert held(ImageChops.subtract(alone_letter, may)) * 2 >= held(alone_letter), f"the slices of {value!r} take most of {letter.char!r}"


def flate_picture(picture: Image.Image) -> bytes:
    """A grey picture, or a one-bit one, as an image XObject under FlateDecode."""
    if picture.mode == "1":
        # One bit a pixel, 1 white, rows padded to a byte, as Pillow's "1" mode packs them.
        return stream(f"/Type /XObject /Subtype /Image /Width {picture.width} /Height {picture.height} "
                      "/ColorSpace /DeviceGray /BitsPerComponent 1", picture.tobytes(), compress=True)
    return stream(f"/Type /XObject /Subtype /Image /Width {picture.width} /Height {picture.height} "
                  "/ColorSpace /DeviceGray /BitsPerComponent 8", picture.tobytes(), compress=True)


# The fixtures' JPEGs: quality 98 and every channel at full resolution, so the ringing JPEG leaves
# around a letter stays inside the letter's box.
JPEG_QUALITY = 98


def jpeg_bytes(picture: Image.Image, quality: int = JPEG_QUALITY, **options: object) -> bytes:
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=quality, **({"subsampling": 0} | options))
    return out.getvalue()


def decoded(data: bytes) -> Image.Image:
    """The pixels alone: none of the file's metadata comes with them."""
    with Image.open(io.BytesIO(data)) as picture:
        pixels = picture.convert(picture.mode if picture.mode in ("L", "RGB") else "RGB")
    pixels.info = {}
    return pixels


@dataclass(frozen=True)
class ScanPage:
    """One page drawn by a picture of its whole area: what is drawn before it and after it. With
    `blank`, every pixel those boxes touch is white, as a correct writer leaves the pixels it blanks."""
    sheet: Sheet
    encoding: str = "grey"  # "grey", "one-bit" or "jpeg" (DCTDecode, in colour)
    before: str = ""
    after: str = ""
    blank: tuple[tuple[float, float, float, float], ...] = ()


def blanked(picture: Image.Image, boxes: tuple[tuple[float, float, float, float], ...] | list[list[float]], white: int | tuple[int, ...] = 255) -> Image.Image:
    picture = picture.copy()
    picture.paste(white, mask=mask_of(picture.size, [list(box) for box in boxes]))
    return picture


def to_one_bit(drawn: Image.Image) -> Image.Image:
    """A one-bit scan, as a black-and-white scanner writes one. Its ink can only be black, the one
    picture the colour rule cannot hold for: in a PDF nothing is drawn into a picture's own pixels,
    so a black box cannot meet its ink there, and a white blank still changes it."""
    return drawn.point(lambda level: 255 if level >= 128 else 0).convert("1")


def coloured(drawn: Image.Image) -> Image.Image:
    """A grey sheet as a colour scan: its ink pure blue on a cream paper."""
    return on_paper(ImageChops.invert(drawn.point(lambda level: (level - INK) * 255 // (PAPER - INK))), (242, 238, 226), BLUE_INK)


def picture_xobject(page: ScanPage) -> bytes:
    sheet = page.sheet
    w, h = sheet.size
    if page.encoding == "one-bit":
        check_regions(sheet, lambda letters: to_one_bit(on_paper(sheet.layer(letters))).convert("L"), 8)
        return flate_picture(to_one_bit(blanked(sheet.picture(), page.blank)))
    if page.encoding == "jpeg":
        check_regions(sheet, lambda letters: decoded(jpeg_bytes(coloured(on_paper(sheet.layer(letters))))), 8)
        data = jpeg_bytes(blanked(coloured(sheet.picture()), page.blank, (255, 255, 255)))
        return stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", data)
    check_regions(sheet, lambda letters: on_paper(sheet.layer(letters)), 8)
    return flate_picture(blanked(sheet.picture(), page.blank))


def scan_pdf(pages: list[ScanPage]) -> bytes:
    """Pages of 612 x 792 points, each drawing its picture over its whole area; Helvetica as /F1."""
    kids = " ".join(f"{4 + 3 * at} 0 R" for at in range(len(pages)))
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode(),
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]
    for at, page in enumerate(pages):
        content = f"{page.before}q 612 0 0 792 0 0 cm /Im1 Do Q\n{page.after}"
        objects += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> "
                    f"/XObject << /Im1 {6 + 3 * at} 0 R >> >> /Contents {5 + 3 * at} 0 R >>".encode(),
                    stream("", content.encode(), compress=True), picture_xobject(page)]
    return write_pdf(objects, "/Root 1 0 R")


def in_points(box: list[float]) -> list[float]:
    """A box in a page picture's pixels, in the app's box convention: points, origin top-left."""
    return [round(v * POINTS_A_PIXEL, 1) for v in box]


def user_space(x: float, y: float) -> tuple[float, float]:
    """A point in a page picture's pixels, in PDF user space."""
    return round(x * POINTS_A_PIXEL, 2), round(792 - y * POINTS_A_PIXEL, 2)


def select_box(sheet: Sheet, value: str, scale: float = POINTS_A_PIXEL) -> list[float]:
    """The box the test drags along to select the value: the upright box of its words' quads, in
    points. For part of a word, from a third into its first letter to a third short of the end of its
    last, at the word's letter edges: on a turned line the upright boxes of neighbouring letters
    overlap near their edge, and a drag that starts there takes the letter before."""
    found = sheet.part(value)
    if found is not None:
        word, first = found
        cuts = [0.0, *sheet.letter_edges(word), 1.0]
        last = first + len(value) - 1
        begin = cuts[first] + (cuts[first + 1] - cuts[first]) / 3
        end = cuts[last + 1] - (cuts[last + 1] - cuts[last]) / 3
        (ax, ay), (bx, by), (cx, cy), (dx, dy) = sheet.quad(word)
        corners = [(ax + (bx - ax) * t, ay + (by - ay) * t) for t in (begin, end)] + [(dx + (cx - dx) * t, dy + (cy - dy) * t) for t in (begin, end)]
    else:
        corners = [corner for word in sheet.value_words(value) for corner in sheet.quad(word)]
    box = [min(x for x, _ in corners), min(y for _, y in corners), max(x for x, _ in corners), max(y for _, y in corners)]
    return [round(v * scale, 1) for v in box]


def foreign_layer(sheet: Sheet, dx: float, dy: float) -> str:
    """The sheet's lines as invisible Helvetica text, as another program's OCR wrote it, set off by
    (`dx`, `dy`) points from the print."""
    size = round(28 * POINTS_A_PIXEL, 1)
    shows = []
    for line in sheet.lines:
        x, y = user_space(line.x, line.baseline)
        shows.append(f"BT 3 Tr /F1 {size} Tf {x + dx:.2f} {y - dy:.2f} Td {literal(line.text)} Tj ET")
    return "\n".join(shows) + "\n"


def form_lines(texts: list[str], top: float = 150, pitch: float = 44, x: float = 120) -> list[Line]:
    return [Line(x, top + pitch * at, text) for at, text in enumerate(texts)]


OCR_SCAN = [
    Sheet(form_lines(["Claim form", "Page 1 of 3", "Claimant: Marisol Quintero-Hale", "Policy number 4471 2290",
                      "Received on 3 May 2026 at the front desk."]), ["Marisol Quintero-Hale"]),
    Sheet(form_lines(["Witness statement", "Page 2 of 3", "Witness: Desmond Achterberg", "I saw the van turn left at the lights.",
                      "Signed in the presence of the clerk."]), ["Desmond Achterberg"]),
    Sheet(form_lines(["Payment details", "Page 3 of 3", "Payee: Ottilie Brannagh-Moss", "Paid by transfer on 9 May 2026.",
                      "Reference CF-20931"]), ["Ottilie Brannagh-Moss"]),
]
# Lines 28 pixels apart, one pixel more than the font's ink needs, and words half a space apart:
# the padded region of the value reaches into the words beside it and the lines above and below.
OCR_NEIGHBOURS = Sheet([Line(120, 200 + 28 * at, text, SCAN_FONT.getlength(" ") / 2) for at, text in enumerate([
    "Payment is due on the first of each month", "and is held for Florian Weisskopf only by", "the agent named in the schedule below"])],
    ["Florian Weisskopf"])
OCR_TILT_2 = Sheet(form_lines(["Tenancy agreement", "Tenant: Caspar Lindqvist of flat 4", "Rent is paid on the first of the month."]),
                   ["Caspar Lindqvist"], angle=2)
OCR_TILT_5 = Sheet(form_lines(["Delivery note", "Signed for by Ines Varga at noon", "Two boxes, left at the side door."]),
                   ["Ines Varga"], angle=5)
OCR_STAMP = Sheet(form_lines(["Receipt", "Received from Benedikt Sorensen today in full", "Cash, counted twice."]),
                  ["Benedikt Sorensen"])
OCR_STAMP_TEXT = "PAID"
OCR_FOREIGN_DISPLACED = Sheet(form_lines(["Visit record", "Patient: Annika Strandberg", "Seen by the nurse at ten."]),
                              ["Annika Strandberg"])
OCR_FOREIGN_STAMP = Sheet(form_lines(["Leave request", "Employee: Teodor Malinowski", "Five days from 2 June."]),
                          ["Teodor Malinowski"])
OCR_FOREIGN_STAMP_TEXT = "APPROVED 4400 7301"
# A name read in two pieces on neighbouring lines, a reference beside its first piece read between
# them, so that each piece is a mark and a stand-in of its own. OCR's boxes reach a fifth of their
# height past the ink, so each stand-in, as tall as its word box (T36), reaches the other's box,
# which "other ink" refused until the author took it out (T35; 16 December 2026).
OCR_TWO_PIECES_BETWEEN = "Ref 66647951"
OCR_TWO_PIECES = Sheet([Line(120, 150, "Deposit receipt"), Line(120, 200, "Paid to Rosamund Winterbourne"), Line(700, 200, OCR_TWO_PIECES_BETWEEN),
                        Line(120, 226, "Okonkwo-Lindqvist for the deposit.")], ["Rosamund Winterbourne", "Okonkwo-Lindqvist"], reach=0.2)

# Values that are part of a word (T26, T47): the first part of one word, the middle of another and
# the last part of a third, read with each word's letter edges; level, and tilted 5 degrees.
OCR_PART_LINES = ["Account statement", "Payee ROSALIND/KTBK0042117 by transfer", "Ref NX77310482QZ held on file",
                  "Card holder MERIDITH-OKWUOSA"]
OCR_PART_VALUES = {"ROSALIND": ("ROSALIND/KTBK0042117", 0), "7731048": ("NX77310482QZ", 2), "OKWUOSA": ("MERIDITH-OKWUOSA", 9)}
# Its letters are set 4 pixels apart, so that a box a pixel wider than a letter's ink holds none of
# its neighbour's.
OCR_PART_FORM = [Line(line.x, line.baseline, line.text, tracking=4) for line in form_lines(OCR_PART_LINES)]
OCR_PART_LEVEL = Sheet(OCR_PART_FORM, list(OCR_PART_VALUES), parts=OCR_PART_VALUES, edges=True)
OCR_PART_TILT = Sheet(OCR_PART_FORM, list(OCR_PART_VALUES), angle=5, parts=OCR_PART_VALUES, edges=True)


def stamp_inside(sheet: Sheet, word: str, text: str, size: float) -> str:
    """`text` in Helvetica, red, centred inside the box of the sheet's word `word`."""
    found = next(each for each in sheet.words if each.text == word)
    (x0, y0), _, (x1, y1), _ = sheet.quad(found)
    left, top = user_space(x0, y0)
    right, bottom = user_space(x1, y1)
    x = (left + right - width(text, size)) / 2
    y = (top + bottom) / 2 - 0.35 * size
    return f"1 0 0 rg BT /F1 {size} Tf {x:.2f} {y:.2f} Td {literal(text)} Tj ET\n"


# The scans, by file name: each page's sheet, how its picture is stored, and what is drawn around it.
SCANS: dict[str, list[ScanPage]] = {
    "ocr-scan.pdf": [ScanPage(OCR_SCAN[0]), ScanPage(OCR_SCAN[1], "one-bit"), ScanPage(OCR_SCAN[2], "jpeg")],
    "ocr-neighbours.pdf": [ScanPage(OCR_NEIGHBOURS)],
    "ocr-tilt-2.pdf": [ScanPage(OCR_TILT_2, "jpeg")],
    "ocr-tilt-5.pdf": [ScanPage(OCR_TILT_5)],
    "ocr-stamp-in-word.pdf": [ScanPage(OCR_STAMP, after=stamp_inside(OCR_STAMP, "today", OCR_STAMP_TEXT, 8))],
    "ocr-foreign-displaced.pdf": [ScanPage(OCR_FOREIGN_DISPLACED, after=foreign_layer(OCR_FOREIGN_DISPLACED, 6, 9))],
    "ocr-two-pieces.pdf": [ScanPage(OCR_TWO_PIECES)],
    "ocr-part-level.pdf": [ScanPage(OCR_PART_LEVEL)],
    "ocr-part-tilt-5.pdf": [ScanPage(OCR_PART_TILT)],
    # The other program's layer is drawn first, so the picture covers it; the stamp is drawn last, its
    # render mode set back from the layer's, which the text state keeps after the layer's ET.
    "ocr-foreign-stamp.pdf": [ScanPage(OCR_FOREIGN_STAMP, before=foreign_layer(OCR_FOREIGN_STAMP, 0, 0),
                                       after=f"0 Tr 0.8 0 0 rg BT /F1 14 Tf 380 720 Td {literal(OCR_FOREIGN_STAMP_TEXT)} Tj ET\n")],
}


def scan_blanked(name: str, page: int, boxes: list[list[float]]) -> bytes:
    """The scan with every pixel `boxes` touch on its 1-based `page` white: what a writer that blanks them leaves."""
    pages = list(SCANS[name])
    pages[page - 1] = ScanPage(pages[page - 1].sheet, pages[page - 1].encoding, pages[page - 1].before, pages[page - 1].after,
                               tuple(tuple(box) for box in boxes))
    return scan_pdf(pages)


# ocr-typed-turned.pdf: typed text, no picture. The second line is turned 5 degrees about its start.
TYPED_TURNED = ("Copy to ", "Rosamund Okafor", " and the bank")
TYPED_TURNED_AT, TYPED_TURNED_SIZE, TYPED_TURNED_ANGLE = (72, 640), 12, 5


def ocr_typed_turned() -> bytes:
    c, s = math.cos(math.radians(TYPED_TURNED_ANGLE)), math.sin(math.radians(TYPED_TURNED_ANGLE))
    x, y = TYPED_TURNED_AT
    content = line(72, 700, 12, "Notice of transfer")
    content += f"BT /F1 {TYPED_TURNED_SIZE} Tf {c:.5f} {s:.5f} {-s:.5f} {c:.5f} {x} {y} Tm {literal(''.join(TYPED_TURNED))} Tj ET\n"
    return one_page(content)


def typed_turned_select() -> list[float]:
    """The value's upright box on its turned line, in the app's box convention."""
    c, s = math.cos(math.radians(TYPED_TURNED_ANGLE)), math.sin(math.radians(TYPED_TURNED_ANGLE))
    start, end = width(TYPED_TURNED[0], TYPED_TURNED_SIZE), width(TYPED_TURNED[0] + TYPED_TURNED[1], TYPED_TURNED_SIZE)
    x, y = TYPED_TURNED_AT
    corners = [(x + u * c - v * s, y + u * s + v * c) for u in (start, end) for v in (-0.2 * TYPED_TURNED_SIZE, 0.8 * TYPED_TURNED_SIZE)]
    return [round(min(cx for cx, _ in corners), 1), round(792 - max(cy for _, cy in corners), 1),
            round(max(cx for cx, _ in corners), 1), round(792 - min(cy for _, cy in corners), 1)]


# Image files. An image file is one page of one point a pixel, and its regions name no picture.
PICTURE_META = Sheet([Line(40, 70, "Visitor pass"), Line(40, 130, "Name: Gideon Ferreira-Lowe"), Line(40, 190, "Valid until 30 June 2026")],
                     ["Gideon Ferreira-Lowe"], size=(640, 240))
PICTURE_ALPHA = Sheet([Line(40, 70, "Seal of the registry"), Line(40, 140, "Leontyne Abara")], ["Leontyne Abara"], size=(480, 180))
PICTURE_SIDEWAYS = Sheet([Line(40, 80, "Parcel label"), Line(40, 150, "To: Ottoline Varga-Mbeki"), Line(40, 220, "Unit 7, Quay Road")],
                         ["Ottoline Varga-Mbeki"], size=(560, 280))
PHOTO_PAPER = (236, 230, 214)


def photo(sheet: Sheet, letters: list[Letter] | None = None) -> Image.Image:
    """The sheet's letters, all unless named, in blue ink on a warm, even paper."""
    return on_paper(sheet.layer(sheet.all_letters() if letters is None else letters), PHOTO_PAPER, BLUE_INK)


def tiff_ifd(entries: list[tuple[int, int, int, bytes]], at: int, next_ifd: int = 0) -> bytes:
    """A little-endian TIFF IFD at offset `at`, each entry (tag, type, count, value); a value longer
    than four bytes follows the IFD."""
    head = len(entries).to_bytes(2, "little")
    tail = b""
    data_at = at + 2 + 12 * len(entries) + 4
    body = b""
    for tag, kind, count, value in entries:
        if len(value) <= 4:
            slot = value.ljust(4, b"\0")
        else:
            slot = (data_at + len(tail)).to_bytes(4, "little")
            tail += value + (b"\0" if len(value) % 2 else b"")
        body += tag.to_bytes(2, "little") + kind.to_bytes(2, "little") + count.to_bytes(4, "little") + slot
    return head + body + next_ifd.to_bytes(4, "little") + tail


def rational(*values: tuple[int, int]) -> bytes:
    return b"".join(n.to_bytes(4, "little") + d.to_bytes(4, "little") for n, d in values)


def exif(orientation: int | None = None, location: bool = True, thumbnail: bytes | None = None) -> bytes:
    """EXIF data as a camera writes it: an orientation, location data in a GPS IFD, and a JPEG
    thumbnail in IFD1, each when asked."""
    ifd0 = [(0x010F, 2, 8, b"Example\0")]
    if orientation is not None:
        ifd0.append((0x0112, 3, 1, orientation.to_bytes(2, "little")))
    if location:
        ifd0.append((0x8825, 4, 1, b"GPS!"))  # the GPS IFD's offset, filled in below
    ifd0.sort()
    size0 = 2 + 12 * len(ifd0) + 4 + 8
    gps_at = 8 + size0
    gps = [(1, 2, 2, b"N\0"), (2, 5, 3, rational((51, 1), (30, 1), (2650, 100))),
           (3, 2, 2, b"W\0"), (4, 5, 3, rational((0, 1), (7, 1), (3990, 100)))] if location else []
    gps_bytes = tiff_ifd(gps, gps_at) if location else b""
    ifd1_at = gps_at + len(gps_bytes)
    ifd0 = [(tag, kind, count, gps_at.to_bytes(4, "little") if value == b"GPS!" else value) for tag, kind, count, value in ifd0]
    ifd1 = b""
    if thumbnail is not None:
        thumb_at = ifd1_at + 2 + 12 * 2 + 4
        ifd1 = tiff_ifd([(0x0201, 4, 1, thumb_at.to_bytes(4, "little")), (0x0202, 4, 1, len(thumbnail).to_bytes(4, "little"))],
                        ifd1_at) + thumbnail
    first = tiff_ifd(ifd0, 8, ifd1_at if thumbnail is not None else 0)
    assert len(first) == size0, "the first IFD's size"
    return b"II*\0" + (8).to_bytes(4, "little") + first + gps_bytes + ifd1


# A JPEG's APP1 starts its EXIF data with this; PNG's eXIf and WebP's EXIF chunks hold the TIFF data alone.
EXIF_HEADER = b"Exif\x00\x00"


def colour_profile() -> bytes:
    """An sRGB profile, its creation time (header bytes 24 to 36) fixed so the files come out the same on every run."""
    from PIL import ImageCms

    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    return profile[:24] + bytes(12) + profile[36:]


META_TEXT = "Visitor Gideon Ferreira-Lowe, desk 4400 7302"
META_TAIL = b"Tail 4400 7303"


def plain(picture: Image.Image, kind: str) -> bytes:
    """The picture as the app's encoders write it, with nothing but its pixels: what a cleaned image file is."""
    out = io.BytesIO()
    if kind == "png":
        picture.save(out, "PNG")
    elif kind == "jpeg":
        # As MuPDF writes it: quality 95, every channel at full resolution.
        picture.save(out, "JPEG", quality=95, subsampling=0)
    else:
        picture.save(out, "WEBP", lossless=True)
    return out.getvalue()


def picture_meta(kind: str, cleaned: bool = False) -> bytes:
    """PICTURE_META with location data and a thumbnail in EXIF, a text block, a colour profile, and
    bytes after the end marker. Cleaned, the value's slices are white and the file holds its pixels alone."""
    if kind == "jpeg":
        check_regions(PICTURE_META, lambda letters: decoded(jpeg_bytes(photo(PICTURE_META, letters))), JPEG_OUTSIDE)
    else:
        check_regions(PICTURE_META, lambda letters: photo(PICTURE_META, letters), 0)
    if cleaned:
        # Read back as the app reads it, then written anew.
        return plain(blanked(decoded(picture_meta(kind)), PICTURE_META.may(PICTURE_META.values[0]), (255, 255, 255)), kind)
    picture = photo(PICTURE_META)
    thumbnail = jpeg_bytes(picture.resize((64, 24)), 80)
    data = exif(thumbnail=thumbnail)
    out = io.BytesIO()
    if kind == "png":
        from PIL import PngImagePlugin

        text = PngImagePlugin.PngInfo()
        text.add_text("Comment", META_TEXT)
        picture.save(out, "PNG", exif=data, icc_profile=colour_profile(), pnginfo=text)
    elif kind == "jpeg":
        picture.save(out, "JPEG", quality=JPEG_QUALITY, subsampling=0, exif=EXIF_HEADER + data, icc_profile=colour_profile(), comment=META_TEXT)
    else:
        xmp = f'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description>{META_TEXT}</dc:description></rdf:Description></rdf:RDF></x:xmpmeta>'
        picture.save(out, "WEBP", lossless=True, exif=data, icc_profile=colour_profile(), xmp=xmp.encode())
    return out.getvalue() + META_TAIL


ALPHA_INK = BLUE_INK


def picture_alpha(kind: str) -> bytes:
    """An opaque picture whose one visible line is ink, and whose value's letters are pixels that are
    fully transparent and keep the ink's colour, so no viewer shows them."""
    sheet = PICTURE_ALPHA
    hidden = sheet.value_letters(sheet.values[0])
    shown = [letter for letter in sheet.all_letters() if letter not in hidden]
    picture = on_paper(sheet.layer(shown), (250, 250, 247), ALPHA_INK).convert("RGBA")
    letters = sheet.layer(hidden).point(lambda level: 255 if level else 0)
    picture.paste(ALPHA_INK + (0,), mask=letters)
    out = io.BytesIO()
    if kind == "png":
        picture.save(out, "PNG")
    else:
        picture.save(out, "WEBP", lossless=True, exact=True)
    alpha_regions_hold_every_hidden_pixel(out.getvalue())
    return out.getvalue()


def alpha_regions_hold_every_hidden_pixel(data: bytes) -> None:
    with Image.open(io.BytesIO(data)) as picture:
        hidden = picture.getchannel("A").point(lambda level: 255 if level == 0 else 0)
    must = mask_of(PICTURE_ALPHA.size, PICTURE_ALPHA.must(PICTURE_ALPHA.values[0]))
    assert held(ImageChops.subtract(hidden, must)) == 0, "a transparent pixel lies outside the value's boxes"


def picture_sideways() -> bytes:
    """A photo stored a quarter turn anticlockwise, with the orientation tag that turns it upright."""
    check_regions(PICTURE_SIDEWAYS, lambda letters: decoded(jpeg_bytes(photo(PICTURE_SIDEWAYS, letters).transpose(Image.Transpose.ROTATE_90))).transpose(
        Image.Transpose.ROTATE_270), JPEG_OUTSIDE)
    out = io.BytesIO()
    photo(PICTURE_SIDEWAYS).transpose(Image.Transpose.ROTATE_90).save(out, "JPEG", quality=JPEG_QUALITY, subsampling=0, exif=EXIF_HEADER + exif(orientation=6, location=False))
    return out.getvalue()


# Whether Chrome applies an EXIF orientation tag, as the app decodes a file (createImageBitmap with
# `imageOrientation: "from-image"`), found in slice S8 on Chrome 159: in a JPEG's APP1 and a PNG's
# eXIf chunk it does, in a WebP's EXIF chunk it does not. The checker follows it (oracle/images.py).
CHROME_TURNS = {"jpeg": True, "png": True, "webp": False}
PICTURE_ORIENTATION = Sheet([Line(40, 80, "Locker key"), Line(40, 150, "Holder: Clement Abiodun-Hart")], ["Clement Abiodun-Hart"], size=(560, 220))
# The same sheet as the file stores it, a quarter turn anticlockwise, where Chrome does not turn it.
PICTURE_ORIENTATION_STORED = Sheet([Line(30, 60, "Locker key"), Line(30, 120, "Holder:"), Line(30, 180, "Clement"), Line(30, 240, "Abiodun-Hart")],
                                   ["Clement"], size=(220, 560))


def picture_orientation(kind: str) -> bytes:
    """A picture stored a quarter turn anticlockwise with orientation 6, which turns it upright, in an
    eXIf (PNG) or EXIF (WebP) chunk. Where Chrome shows it as stored, its value is the stored sheet's."""
    data = exif(orientation=6, location=False)
    out = io.BytesIO()
    if CHROME_TURNS[kind]:
        check_regions(PICTURE_ORIENTATION, lambda letters: photo(PICTURE_ORIENTATION, letters), 0)
        stored = photo(PICTURE_ORIENTATION).transpose(Image.Transpose.ROTATE_90)
    else:
        check_regions(PICTURE_ORIENTATION_STORED, lambda letters: photo(PICTURE_ORIENTATION_STORED, letters), 0)
        stored = photo(PICTURE_ORIENTATION_STORED)
    stored.save(out, "PNG" if kind == "png" else "WEBP", exif=data, **({"lossless": True} if kind == "webp" else {}))
    return out.getvalue()


# Display P3, D65 white, sRGB's tone curve: its primaries adapted to D50 for an ICC profile, as
# Apple's own profile gives them.
P3_COLORANTS = {"rXYZ": (0.515102, 0.241196, -0.001053), "gXYZ": (0.291965, 0.692245, 0.041885), "bXYZ": (0.157153, 0.066574, 0.784073)}
D50 = (0.9642, 1.0, 0.8249)


def p3_profile() -> bytes:
    """A version 2 ICC display profile for Display P3: a matrix and three tone curves, written byte by
    byte, its tone curve sRGB's in 1,024 steps."""
    def s15(value: float) -> bytes:
        return round(value * 65536).to_bytes(4, "big", signed=True)

    def xyz(values: tuple[float, float, float]) -> bytes:
        return b"XYZ " + bytes(4) + b"".join(s15(v) for v in values)

    def srgb(level: float) -> float:
        return level / 12.92 if level <= 0.04045 else ((level + 0.055) / 1.055) ** 2.4

    curve = b"curv" + bytes(4) + (1024).to_bytes(4, "big") + b"".join(round(srgb(i / 1023) * 65535).to_bytes(2, "big") for i in range(1024))
    name = b"Display P3 (made-up fixture)\0"
    tags = [(b"desc", b"desc" + bytes(4) + len(name).to_bytes(4, "big") + name + bytes(4 + 2 + 1 + 67)),
            (b"cprt", b"text" + bytes(4) + b"No copyright\0"), (b"wtpt", xyz(D50)),
            *[(tag.encode(), xyz(value)) for tag, value in P3_COLORANTS.items()],
            (b"rTRC", curve), (b"gTRC", curve), (b"bTRC", curve)]
    at, table, body = 128 + 4 + 12 * len(tags), b"", b""
    for signature, data in tags:
        data += bytes(-len(data) % 4)
        table += signature + (at + len(body)).to_bytes(4, "big") + len(data).to_bytes(4, "big")
        body += data
    size = 128 + 4 + len(table) + len(body)
    header = (size.to_bytes(4, "big") + bytes(4) + bytes([2, 0x10, 0, 0]) + b"mntrRGB XYZ " + bytes(12) + b"acsp" + bytes(4 + 4 + 4 + 4 + 8 + 4)
              + b"".join(s15(v) for v in D50) + bytes(4 + 16 + 28))
    assert len(header) == 128, "an ICC header is 128 bytes"
    return header + len(tags).to_bytes(4, "big") + table + body


PICTURE_P3 = Sheet([Line(40, 70, "Membership card"), Line(40, 130, "Holder: Philippa Okonkwo-Reyes"), Line(40, 190, "Expires 1 March 2027")],
                   ["Philippa Okonkwo-Reyes"], size=(640, 240))


def picture_p3(kind: str) -> bytes:
    """PICTURE_P3, its colours converted into Display P3 and stored with that profile: read in sRGB it
    looks as drawn, while its stored levels, the paper's and the ink's, are other numbers."""
    from PIL import ImageCms

    srgb_to_p3 = ImageCms.buildTransform(ImageCms.createProfile("sRGB"), ImageCms.ImageCmsProfile(io.BytesIO(p3_profile())), "RGB", "RGB")

    def drawn(letters: list[Letter]) -> Image.Image:
        return ImageCms.applyTransform(photo(PICTURE_P3, letters), srgb_to_p3)

    p3_to_srgb = ImageCms.buildTransform(ImageCms.ImageCmsProfile(io.BytesIO(p3_profile())), ImageCms.createProfile("sRGB"), "RGB", "RGB")
    stored = (lambda letters: decoded(jpeg_bytes(drawn(letters)))) if kind == "jpeg" else drawn
    # As the checker reads it: in sRGB, by its profile.
    check_regions(PICTURE_P3, lambda letters: ImageCms.applyTransform(stored(letters), p3_to_srgb), P3_OUTSIDE[kind])
    out = io.BytesIO()
    options = {"png": {}, "jpeg": {"quality": JPEG_QUALITY, "subsampling": 0}, "webp": {"lossless": True}}[kind]
    drawn(PICTURE_P3.all_letters()).save(out, {"png": "PNG", "jpeg": "JPEG", "webp": "WEBP"}[kind], icc_profile=p3_profile(), **options)
    return out.getvalue()


def picture_frames(kind: str) -> bytes:
    """Two frames, each a line of its own."""
    sheets = [Sheet([Line(30, 60, f"Frame {name}")], [], size=(240, 100)) for name in ("one", "two")]
    frames = [sheet.picture() for sheet in sheets]
    out = io.BytesIO()
    options = {"lossless": True} if kind == "webp" else {}
    frames[0].save(out, "PNG" if kind == "png" else "WEBP", save_all=True, append_images=frames[1:], duration=500, **options)
    return out.getvalue()


def image_checks(sheet: Sheet, outside: int, tolerance: float = 0) -> list[dict]:
    return [{"check": "image-ink", "must": [{"value": value, "regions": [{"box": box} for box in sheet.must(value)]} for value in sheet.values],
             "may": [{"box": box} for value in sheet.values for box in sheet.may(value)], "tolerance": tolerance, "outside": outside},
            {"check": "image-data"}]


def image_entry(entry_id: str, spec: str, how: str, fixture: str, sheet: Sheet, outside: int) -> dict:
    """An image file whose value is marked: in Redact a plain box blanks it, in Pseudonymise a stand-in
    is drawn into its pixels, which DRAWN_TEXT_TOLERANCE allows for."""
    value = sheet.values[0]
    return {"id": entry_id, "spec": spec, "howItLeaks": how, "rule": "keep-redact", "kind": None, "fixture": fixture, "value": value,
            "mark": {"page": 1, "select": select_box(sheet, value, 1)}, "markType": "Person", "expect": "clean",
            "checks": image_checks(sheet, outside), "pseudonymise": {"expect": "clean", "checks": image_checks(sheet, outside, DRAWN_TEXT_TOLERANCE)},
            "words": [{"page": 1, "picture": 0, "words": sheet.reading()}], "since": IMAGE_SINCE}


def ink_check(sheets: dict[int, Sheet], values: dict[str, int]) -> dict:
    """`ink` for values on pages of one-picture scans: `values` maps each value to its 1-based page."""
    def regions(page: int, boxes: list[list[float]]) -> list[dict]:
        return [{"picture": {"page": page, "index": 0}, "box": box} for box in boxes]

    return {"check": "ink", "must": [{"value": value, "regions": regions(page, sheets[page].must(value))} for value, page in values.items()],
            "may": [region for value, page in values.items() for region in regions(page, sheets[page].may(value))], "tolerance": 0}


def words_field(sheets: dict[int, Sheet]) -> list[dict]:
    return [{"page": page, "picture": 0, "words": sheet.reading()} for page, sheet in sheets.items()]


def scan_entry(entry_id: str, how: str, fixture: str, sheets: dict[int, Sheet], value: str, page: int, checks: list[dict],
               since: dict[str, str], spec: str = "8.9 Images") -> dict:
    """An entry that marks `value` on `page` of a scan; Pseudonymise is judged by the same checks."""
    return {"id": entry_id, "spec": spec, "howItLeaks": how, "rule": "keep-redact", "kind": None, "fixture": fixture,
            "value": value, "mark": {"page": page, "select": select_box(sheets[page], value)}, "markType": "Person",
            "expect": "clean", "checks": checks, "pseudonymise": {"expect": "clean", "checks": checks},
            "words": words_field(sheets), "since": since}


OCR_SINCE = {"redact": "S2", "pseudonymise": "S7"}
PART_SINCE = {"redact": "T47", "pseudonymise": "T47"}
FOREIGN_SINCE = {"redact": "S6", "pseudonymise": "S7"}
IMAGE_SINCE = {"redact": "S8", "pseudonymise": "S8"}
# The largest change the app's JPEG writer (MuPDF at quality 95), read back by the checker, made
# outside every region of picture-meta.jpg and picture-sideways.jpg in slice S8: 20 and 21 levels.
JPEG_OUTSIDE = 21
# What a Display P3 file's pixels move outside its regions, Chrome's conversion into sRGB against
# Little CMS's, as slice S8 measured it on picture-p3: 1 level written without loss; 25 for the JPEG,
# whose writer's own moves the conversion's add to.
P3_OUTSIDE = {"png": 1, "jpeg": 25, "webp": 1}
# A drawn stand-in, or a label on a Redact box, drawn into an image file's pixels can match a faint
# edge pixel of the value's ink by chance (slice S0): the owner accepted this share for such outputs.
DRAWN_TEXT_TOLERANCE = 0.01


def two_pieces_drag() -> list[float]:
    """Where the test drags from and to, in points: from a third of the way into the first letter of
    the first piece's "Rosamund" to a third short of the end of the second piece's last letter,
    selecting both and the reference read between them, in reading order. The words carry no letter
    edges, so their letters are equal parts of them."""
    first, second = (next(word for word in OCR_TWO_PIECES.words if word.text == text) for text in ("Rosamund", "Okonkwo-Lindqvist"))

    def inside(word: Word, share: float) -> list[float]:
        (ax, ay), (bx, by), (cx, cy), (dx, dy) = OCR_TWO_PIECES.quad(word)
        return [ax + (bx - ax) * share, (ay + dy) / 2 + ((by + cy) / 2 - (ay + dy) / 2) * share]

    return in_points([*inside(first, 1 / 3 / len(first.text)), *inside(second, 1 - 1 / 3 / len(second.text))])


def leak_entries() -> list[dict]:
    """Phase 7's entries in leak-vectors.json, with the geometry computed from the fixtures' sheets."""
    scan = dict(enumerate(OCR_SCAN, start=1))
    names = [sheet.values[0] for sheet in OCR_SCAN]
    entries = [
        scan_entry("ocr-scan-name-on-page-2", "A name read by OCR on a scan: its pixels stay unless the padded region of its words is blanked, and our text layer carries every name read on every page",
                   "fixtures/ocr-scan.pdf", scan, names[1], 2, [ink_check(scan, {names[1]: 2}), {"check": "absent", "values": names}], OCR_SINCE),
        # The same scan protected with a password, which preparation reads as unlocked: unlocking is checked
        # letter by letter, and its pictures only here (docs/designs/password-protected-pdfs.md, section 8).
        scan_entry("locked-scan-name-on-page-2", "A name read by OCR on a scan that needs a password: its pixels stay unless the padded region of its words is blanked in the unlocked copy",
                   "fixtures/locked-scan.pdf", scan, names[1], 2, [ink_check(scan, {names[1]: 2}), {"check": "absent", "values": names}], OCR_SINCE)
        | {"password": SCAN_PASSWORD, "plain": "fixtures/ocr-scan.pdf"},
        {"id": "ocr-scan-no-mark", "spec": "8.9 Images", "howItLeaks": "A scan downloaded with no mark: our text layer, which holds every name read, must not leave with it",
         "rule": "strip", "kind": None, "fixture": "fixtures/ocr-scan.pdf", "value": None, "mark": None, "markType": None, "expect": "clean",
         "checks": [{"check": "absent", "values": names}], "words": words_field(scan), "since": {"redact": "S2", "pseudonymise": "S2"}},
        scan_entry("ocr-neighbours-close", "A value read by OCR with a word close on each side and lines set close above and below: its padding blanks some of theirs, and its own ink must go",
                   "fixtures/ocr-neighbours.pdf", {1: OCR_NEIGHBOURS}, "Florian Weisskopf", 1, [ink_check({1: OCR_NEIGHBOURS}, {"Florian Weisskopf": 1})], OCR_SINCE),
        scan_entry("ocr-tilt-2-degrees", "A value on a scan tilted 2 degrees: upright areas miss the ends of a leaning word unless they follow it",
                   "fixtures/ocr-tilt-2.pdf", {1: OCR_TILT_2}, "Caspar Lindqvist", 1, [ink_check({1: OCR_TILT_2}, {"Caspar Lindqvist": 1})], OCR_SINCE),
        scan_entry("ocr-tilt-5-degrees", "A value on a scan tilted 5 degrees: upright areas miss the ends of a leaning word unless they follow it",
                   "fixtures/ocr-tilt-5.pdf", {1: OCR_TILT_5}, "Ines Varga", 1, [ink_check({1: OCR_TILT_5}, {"Ines Varga": 1})], OCR_SINCE),
        scan_entry("ocr-stamp-in-word", "A typed stamp inside the box of a scanned word beside the value: the value's pixels go, and the stamp's letters, which are not OCR's, stay",
                   "fixtures/ocr-stamp-in-word.pdf", {1: OCR_STAMP}, "Benedikt Sorensen", 1,
                   [ink_check({1: OCR_STAMP}, {"Benedikt Sorensen": 1}), {"check": "kept", "values": [OCR_STAMP_TEXT]}], OCR_SINCE),
        {"id": "ocr-typed-turned-line", "spec": "9.4.2 Text-positioning operators", "howItLeaks": "A value on a typed line turned 5 degrees: one upright area takes the words beside it unless each letter is removed by an area of its own",
         "rule": "keep-redact", "kind": None, "fixture": "fixtures/ocr-typed-turned.pdf", "value": TYPED_TURNED[1],
         "mark": {"page": 1, "select": typed_turned_select()}, "markType": "Person", "expect": "clean",
         "checks": [{"check": "absent", "values": [TYPED_TURNED[1]]}, {"check": "kept", "values": [TYPED_TURNED[0].strip(), TYPED_TURNED[2].strip()]}],
         "pseudonymise": {"expect": "clean", "checks": [{"check": "absent", "values": [TYPED_TURNED[1]]}, {"check": "kept", "values": [TYPED_TURNED[0].strip(), TYPED_TURNED[2].strip()]}]},
         "since": {"redact": "S7", "pseudonymise": "S7"}},
        scan_entry("ocr-foreign-layer-displaced", "A scan whose text layer from another program is set off from the print: deleting the value where that layer puts it leaves both the printed value and the layer's",
                   "fixtures/ocr-foreign-displaced.pdf", {1: OCR_FOREIGN_DISPLACED}, "Annika Strandberg", 1,
                   [ink_check({1: OCR_FOREIGN_DISPLACED}, {"Annika Strandberg": 1}), {"check": "absent", "values": ["Annika Strandberg"]}], FOREIGN_SINCE),
        scan_entry("ocr-foreign-layer-under-picture", "Another program's text layer drawn before the picture, with a typed stamp after it: the layer under the picture holds the value though nothing shows it",
                   "fixtures/ocr-foreign-stamp.pdf", {1: OCR_FOREIGN_STAMP}, "Teodor Malinowski", 1,
                   [ink_check({1: OCR_FOREIGN_STAMP}, {"Teodor Malinowski": 1}), {"check": "absent", "values": ["Teodor Malinowski"]}], FOREIGN_SINCE),
        covered_line_entry(),
    ]
    two = {1: OCR_TWO_PIECES}
    two_ink = ink_check(two, {piece: 1 for piece in OCR_TWO_PIECES.values})
    # The entry's one mark runs from the first piece to the second in reading order, so it takes the
    # reference read between them too, whose padded region may then be blank.
    two_ink["may"] += [{"picture": {"page": 1, "index": 0}, "box": box} for box in OCR_TWO_PIECES.may(OCR_TWO_PIECES_BETWEEN)]
    two_checks = [two_ink,
                  {"check": "absent", "values": [word for piece in OCR_TWO_PIECES.values for word in piece.split(" ")]}]
    entries.append({"id": "ocr-value-in-two-pieces", "spec": "8.9 Images",
                    "howItLeaks": "A name read by OCR in two pieces on neighbouring lines, a reference read between them: the ink of both pieces must go. "
                                  "Marked a piece at a time, each piece takes a stand-in of its own, as tall as its word box, and the two reach into each other's boxes",
                    "rule": "keep-redact", "kind": None, "fixture": "fixtures/ocr-two-pieces.pdf", "value": " ".join(OCR_TWO_PIECES.values),
                    "mark": {"page": 1, "drag": two_pieces_drag()}, "markType": "Person", "expect": "clean", "checks": two_checks,
                    "pseudonymise": {"expect": "clean", "checks": two_checks}, "words": words_field(two),
                    "since": {"redact": "S7", "pseudonymise": "S7"}})
    for name, sheet in (("level", OCR_PART_LEVEL), ("tilt-5", OCR_PART_TILT)):
        for value, where in (("ROSALIND", "first"), ("7731048", "middle"), ("OKWUOSA", "last")):
            entries.append(scan_entry(f"ocr-part-{where}-{name}",
                                      f"A mark on the {where} part of a word read by OCR as one: the marked letters' ink must go, and the word's other letters stay, "
                                      "which blanking the whole word's padded region would take",
                                      f"fixtures/ocr-part-{name}.pdf", {1: sheet}, value, 1,
                                      [ink_check({1: sheet}, {value: 1}), {"check": "absent", "values": [value]}], PART_SINCE))
    meta_how = "An image file with location data and a thumbnail in EXIF, a text block, a colour profile and bytes after its end: each leaves with the pixels unless the file is written anew"
    for kind, extension, spec in (("png", "png", "PNG 11.3 Ancillary chunks"), ("jpeg", "jpg", "JPEG (ITU T.81) B.2.4 Marker segments"),
                                  ("webp", "webp", "WebP Extended File Format")):
        entries.append(image_entry(f"picture-meta-{kind}", spec, meta_how, f"fixtures/picture-meta.{extension}", PICTURE_META, JPEG_OUTSIDE if kind == "jpeg" else 0))
    for kind, extension in (("png", "png"), ("webp", "webp")):
        entries.append({"id": f"picture-alpha-{kind}", "spec": "PNG 6.2 Alpha representation" if kind == "png" else "WebP Lossless Bitstream",
                        "howItLeaks": "A value drawn in fully transparent pixels: no viewer shows it, but their colour holds it until transparency is flattened",
                        "rule": "rewrite", "kind": None, "fixture": f"fixtures/picture-alpha.{extension}", "value": PICTURE_ALPHA.values[0],
                        "mark": None, "markType": None, "expect": "clean",
                        "checks": [{"check": "image-ink", "must": [{"value": PICTURE_ALPHA.values[0], "regions": [{"box": box} for box in PICTURE_ALPHA.must(PICTURE_ALPHA.values[0])]}],
                                    "may": [], "tolerance": 0, "outside": 0}], "since": IMAGE_SINCE})
    entries.append(image_entry("picture-sideways-jpeg", "EXIF 2.32 4.6.4 Orientation",
                               "A photo stored sideways with an orientation tag: its value is where the upright picture shows it, and the tag is metadata to drop once the pixels are turned",
                               "fixtures/picture-sideways.jpg", PICTURE_SIDEWAYS, JPEG_OUTSIDE))
    for kind, extension, spec in (("png", "png", "PNG 11.3.3.5 eXIf"), ("webp", "webp", "WebP Extended File Format, EXIF")):
        turned = "Chrome turns it upright, so its value is where the turned picture shows it" if CHROME_TURNS[kind] else "Chrome shows it as stored, so its value is where the stored pixels hold it"
        entries.append(image_entry(f"picture-orientation-{kind}", spec, f"An image file stored a quarter turn anticlockwise with an orientation tag: {turned}, and the tag is metadata to drop",
                                   f"fixtures/picture-orientation.{extension}", PICTURE_ORIENTATION if CHROME_TURNS[kind] else PICTURE_ORIENTATION_STORED, 0))
    for kind, extension, spec in (("png", "png", "PNG 11.3.3.3 iCCP"), ("jpeg", "jpg", "ICC.1 Annex B.4 JPEG"), ("webp", "webp", "WebP Extended File Format, ICCP")):
        entries.append(image_entry(f"picture-p3-{kind}", spec,
                                   "A photo in Display P3: its colours are converted to sRGB as it is read, and the profile that says how is metadata to drop",
                                   f"fixtures/picture-p3.{extension}", PICTURE_P3, P3_OUTSIDE[kind]))
    for kind, extension in (("png", "png"), ("webp", "webp")):
        entries.append({"id": f"picture-frames-{kind}", "spec": "APNG acTL" if kind == "png" else "WebP ANIM and ANMF",
                        "howItLeaks": "An image file with two frames: a viewer may show only the first, so the second's pixels would leave unread",
                        "rule": "refuse", "kind": None, "fixture": f"fixtures/picture-frames.{extension}", "value": None, "mark": None,
                        "markType": None, "expect": {"refusal": "image-frames", "at": "add"}, "checks": [], "since": IMAGE_SINCE})
    return entries


# Pages for the browser tests of foreign layers (docs/designs/ocr-and-images.md, T30, T31), with no
# leak entry: what preparation deletes, and what it keeps.
FOREIGN_LINE = "Paid to Imogen Rask in full."


def foreign_stamp_over() -> bytes:
    """A scan whose words are dark bars, another program's layer over them, and a red stamp printed
    over the layer's words: the layer goes and the stamp stays."""
    content = (f"BT 3 Tr /F1 12 Tf 72 700 Td {literal(FOREIGN_LINE)} Tj ET\n"
               f"0 Tr 0.8 0 0 rg BT /F1 14 Tf 120 697 Td (PAID) Tj ET\n")
    return image_page(content, word_bars(72, 700, 12, FOREIGN_LINE))


def foreign_clear() -> bytes:
    """A scan whose layer is filled with no opacity, in render mode 0, drawn after the picture."""
    content = f"q /Clear gs BT /F1 12 Tf 72 700 Td {literal(FOREIGN_LINE)} Tj ET Q\n"
    return image_page(content, word_bars(72, 700, 12, FOREIGN_LINE), " /ExtGState << /Clear << /ca 0 >> >>")


def foreign_edge() -> bytes:
    """A picture over part of the page under a typed title; a layer over the picture, and one layer
    letter, a 7, whose box reaches 0.2 points into the picture's left edge, with a visible # typed
    over it: the area that takes the 7 takes the # too."""
    seven = 200.2 - width("7", 12)
    content = (line(72, 720, 12, "Statement of account")
               + "q 300 0 0 300 200 300 cm /Im1 Do Q\n"
               + f"BT 3 Tr /F1 12 Tf 210 500 Td {literal('Account holder Imogen Rask')} Tj ET\n"
               + f"BT 3 Tr /F1 12 Tf {seven:.3f} 450 Td (7) Tj ET\n"
               + f"BT 0 Tr /F1 12 Tf {seven:.3f} 450 Td (#) Tj ET\n")
    return one_page(content, "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >>",
                    [grey_image((100, 100), word_bars(210, 500, 12, "Account holder Imogen Rask"), (200, 300, 500, 600))])


# ocr-foreign-covered-line.pdf: a cover as a public report has one (owner, 19 December 2026). A
# placeholder line is covered by a white Square annotation and a replacement typed over it in a
# FreeText annotation, both flattened at add; under them a picture of the whole page. The placeholder
# is a layer by T30: invisible, over a picture. Its letters' boxes reach the larger line above, so an
# area as tall as a placeholder letter takes that line too; one of its letters lies under the ink of
# the replacement, and the replacement's comma's box holds a placeholder letter's ink. Set as the
# report's cover sets them, in user space.
COVERED_ABOVE = (72.275, 60.275, 13, "Version 2026")
COVERED_PLACEHOLDER = (74.025, 49.775, 9, "[Publication date to be set]")
COVERED_REPLACEMENT = "August 4th, 2026"
COVERED_WHITE = (72.14, 43.95, 189.12, 59.23)
COVERED_TYPED = (75.03, 40.39, 165.03, 56.39)
COVERED_TYPED_AT = (2.56, 4.57, 9.38)


def covered_line_entry() -> dict:
    """What preparation alone must do to ocr-foreign-covered-line.pdf: the placeholder gone, and every
    other letter where it was. The exception holds the placeholder's letters' centres, between the
    line above's and the replacement's, as the outside checker reads them. The replacement is drawn
    by an annotation, which the checker reads only once preparation has flattened it, so `present`
    holds on the working copy and not on the fixture."""
    x, y, size, placeholder = COVERED_PLACEHOLDER
    centre = y + size * (718 - 207) / 2000
    return {"id": "foreign-layer-covered-line", "spec": "8.9 Images",
            "howItLeaks": "A cover's placeholder line, covered by a white box with its replacement typed over it, over a picture of the whole page: "
                          "the placeholder is a layer and goes, though its letters' boxes reach the line above and one lies under the replacement's ink; "
                          "the line above and the replacement, its comma too, stay where they are",
            "rule": "strip", "kind": "foreign-text-layer", "fixture": "fixtures/ocr-foreign-covered-line.pdf", "value": None, "mark": None,
            "markType": None, "expect": "clean",
            "checks": [{"check": "absent", "values": [placeholder]},
                       {"check": "positions", "words": [], "exceptions": [{"page": 1, "box": [x, round(centre - 1, 2), round(x + width(placeholder, size), 2), round(centre + 1, 2)]}]},
                       {"check": "present", "text": COVERED_REPLACEMENT}]}


def foreign_covered_line() -> bytes:
    x0, y0, x1, y1 = COVERED_WHITE
    tx0, ty0, tx1, ty1 = COVERED_TYPED
    dx, dy, size = COVERED_TYPED_AT
    content = "q 612 0 0 792 0 0 cm /Im1 Do Q\n" + line(*COVERED_ABOVE) + line(*COVERED_PLACEHOLDER)
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >> >> "
        b"/Contents 5 0 R /Annots [7 0 R 8 0 R] >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        stream("", content.encode()),
        grey_image((153, 198), [], (0, 0, 612, 792)),
        f"<< /Type /Annot /Subtype /Square /Rect [{x0} {y0} {x1} {y1}] /F 4 /C [1 1 1] /IC [1 1 1] /AP << /N 9 0 R >> >>".encode(),
        f"<< /Type /Annot /Subtype /FreeText /Rect [{tx0} {ty0} {tx1} {ty1}] /F 4 /DA (/Helv {size} Tf 0 g) /AP << /N 10 0 R >> >>".encode(),
        stream(f"/Type /XObject /Subtype /Form /BBox [0 0 {x1 - x0:.2f} {y1 - y0:.2f}]", f"1 g 0 0 {x1 - x0:.2f} {y1 - y0:.2f} re f".encode()),
        stream(f"/Type /XObject /Subtype /Form /BBox [0 0 {tx1 - tx0:.2f} {ty1 - ty0:.2f}] /Resources << /Font << /F1 4 0 R >> >>",
               f"BT /F1 {size} Tf {dx} {dy} Td {literal(COVERED_REPLACEMENT)} Tj ET".encode()),
    ]
    return write_pdf(objects, "/Root 1 0 R")


# ocr-twice-drawn.pdf: a heading drawn twice, 0.3 points apart up the page, over a light picture of
# the whole page, as a program makes text look bold. Each copy hides most of the other, so neither
# changes the page much alone; together they are the heading, and nothing is a layer.
TWICE_DRAWN = "Quarterly statement"


def twice_drawn() -> bytes:
    return image_page(line(72, 700, 14, TWICE_DRAWN) + line(72, 700.3, 14, TWICE_DRAWN))


# ocr-many-paths.pdf: on each of eight pages, the heading drawn twice, and a number of small curved paths no
# other page has. The engine draws such a page's paths from a display list, and one freed after its list stops
# it only when that memory is in use again, which depends on where it lies: eight unlike pages make that sure.
def many_paths_page(page: int) -> str:
    content = "q 612 0 0 792 0 0 cm /Im1 Do Q\n"
    for at in range(90 * (page + 1)):
        x, y = 72 + at % 20 * 23, 100 + at // 20 * 8
        curves = " ".join(f"{x + j % 9} {y + j % 5} {x + j % 7} {y + j % 3} {x + j % 11} {y + j % 8} c" for j in range(1, 3 + page % 3))
        content += f"{x} {y} m {curves} S\n"
    return content + line(72, 700, 14, TWICE_DRAWN) + line(72, 700.3, 14, TWICE_DRAWN)


def many_paths() -> bytes:
    kids = " ".join(f"{5 + 2 * page} 0 R" for page in range(8))
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", f"<< /Type /Pages /Kids [{kids}] /Count 8 >>".encode(),
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", grey_image((153, 198), [], (0, 0, 612, 792))]
    for page in range(8):
        objects += [("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >> "
                     f"/Contents {6 + 2 * page} 0 R >>").encode(),
                    stream("/Filter /FlateDecode", zlib.compress(many_paths_page(page).encode()))]
    return write_pdf(objects, "/Root 1 0 R")


FOREIGN_FORM = ["Employee: Rosalind Achebe", "Tax year 2026 to 2027, code 1257L", "Paid monthly by transfer."]


def typed_over_picture() -> bytes:
    """A typed form drawn over a light background picture of the whole page: nothing is a layer."""
    return image_page(text_lines(FOREIGN_FORM))


# ocr-card-in-letter.pdf (slice S9, CUJ 12): a typed letter with a photo of a card pasted in, with no
# leak entry. The card is picture-meta's visitor pass, its pixels unchanged, drawn at half a point a
# pixel, so the words picture-meta's entries give are its reading. The typed lines are real text,
# which no picture holds.
CARD_LETTER = ["Quay Street Lettings", "Dear tenant,", "The visitor pass below is for your guest on Friday."]
CARD_LETTER_AFTER = "Questions go to visits@example.com before the visit."
# The card's lower-left corner in user space; it is 320 x 120 points.
CARD_AT = (72, 520)


def card_in_letter() -> bytes:
    w, h = PICTURE_META.size
    x, y = CARD_AT
    content = text_lines(CARD_LETTER) + f"q {w / 2:g} 0 0 {h / 2:g} {x} {y} cm /Im1 Do Q\n" + line(72, y - 30, 12, CARD_LETTER_AFTER)
    card = stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8",
                  photo(PICTURE_META).tobytes(), compress=True)
    return one_page(content, "/Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >>", [card])


# ocr-strips.pdf (slice S9, Q4): one scanned page stored as four pictures stacked top to bottom, as some
# scanners store a page, with no leak entry. The second edge runs through a line of writing, the
# other two between lines. `pnpm parity` reads it with the real engine against the same page as one
# picture (tests/parity/ocr.spec.ts); ocr-strips.json gives each word's text, line and ink box in the
# whole page's pixels, and the rows where one strip ends and the next starts.
STRIPS_TEXT = ["Statement of household accounts", "Prepared for Halvard Quennell, flat 12", "Period 1 April 2026 to 30 June 2026",
               "Opening balance carried forward 4,812.40", "Rent paid to Marchbank Estates 2,250.00", "Council tax band C, ten instalments",
               "Water and sewerage, quarterly 186.75", "Electricity supplier Brightwell Energy", "Meter reading 044817 taken on 2 May",
               "Gas supplier and meter as above", "Broadband from Kestrel Fibre, 59.99 monthly", "Insurance policy HQ-77310-B renewed",
               "Payee Ingeborg Tallis received 640.00", "Savings transfer to account 31-88-05", "Groceries and household, 412.18 in all",
               "Travel card for Halvard, 151.20", "Gift to Rosalind Quennell, 75.00", "Repairs to the boiler, invoice 2291",
               "Closing balance at 30 June 4,105.62", "Checked by the accountant on 4 July", "Next review due in October 2026",
               "Signed for the household"]
STRIPS = Sheet([Line(120, 100 + 50 * at, text) for at, text in enumerate(STRIPS_TEXT)], [])
# The line the second edge runs through, and where: 10 pixels above its baseline, through its small letters.
STRIPS_CUT_LINE, STRIPS_CUT_ABOVE = 11, 10


def strip_edges() -> list[int]:
    """The rows where a strip ends: in the gaps after lines 5 and 17, rounded to 5 pixels so that each
    strip's height in points is whole, and through line 11 at its small letters."""
    def ink(line: int) -> tuple[float, float]:
        letters = [letter for word in STRIPS.words if word.line == line for letter in word.letters]
        return min(letter.box[1] for letter in letters), max(letter.box[3] for letter in letters)

    def gap_after(line: int) -> int:
        edge = round((ink(line)[1] + ink(line + 1)[0]) / 2 / 5) * 5
        assert ink(line)[1] < edge < ink(line + 1)[0], f"the edge after line {line} touches a line's ink"
        return edge

    cut = STRIPS.lines[STRIPS_CUT_LINE].baseline - STRIPS_CUT_ABOVE
    top, bottom = ink(STRIPS_CUT_LINE)
    assert top < cut < bottom and cut % 5 == 0, "the cut does not run through its line"
    return [gap_after(5), int(cut), gap_after(17)]


def ocr_strips() -> bytes:
    picture = STRIPS.picture()
    rows = [0, *strip_edges(), picture.height]
    content = "".join(f"q 612 0 0 {(end - start) * POINTS_A_PIXEL:g} 0 {792 - end * POINTS_A_PIXEL:g} cm /Im{at} Do Q\n"
                      for at, (start, end) in enumerate(zip(rows, rows[1:])))
    names = " ".join(f"/Im{at} {6 + at} 0 R" for at in range(len(rows) - 1))
    return one_page(content, f"/Font << /F1 4 0 R >> /XObject << {names} >>",
                    [flate_picture(picture.crop((0, start, picture.width, end))) for start, end in zip(rows, rows[1:])])


def ocr_strips_words() -> bytes:
    words = []
    for word in STRIPS.words:
        boxes = [letter.box for letter in word.letters]
        box = [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]
        words.append({"text": word.text, "line": word.line, "box": [round(v, 2) for v in box]})
    truth = {"size": list(STRIPS.size), "pointsAPixel": POINTS_A_PIXEL, "edges": strip_edges(), "cutLine": STRIPS_CUT_LINE, "words": words}
    return (json.dumps(truth, indent=1) + "\n").encode()


# The fixtures phase 7 adds, by file name.
# A copy of a value's letter inside a pattern, which MuPDF's deletion does not reach, drawn straight
# after the letter and a fraction of a point off it: MuPDF's reader takes it for the letter itself,
# so the working copy reads one letter, and the written file reads the copy where the letter was
# (docs/designs/ocr-and-images.md, T35, as the author widened "no letter left" on 16 December 2026).
COPY_OWN = ("Paid to B", "enedict Ashcombe today.")
# Two values: "Al", whose stand-in runs on over the next value's letters on its line, and "Benedict"
# with the word below it, whose stand-in is written there; the copy of its "B" is centred in the
# stand-in of "Al". "Ellsworthy" ends just before the "B", so one drag down from the "B" marks both.
# Both files are refused in both modes, Redact with `check-failed`, which no leak entry may expect,
# so tests/e2e/pseudonymise.spec.ts judges them.
COPY_OTHER = ("Paid to Al B", "enedict", "Ellsworthy")


def copied_letter(letter: str, x: float, y: float) -> tuple[str, bytes]:
    """The content that paints `letter` drawn inside a pattern with its baseline starting at (x, y), and the pattern, as object 6."""
    pattern = stream("/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 612 792] /XStep 612 /YStep 792 "
                     "/Resources << /Font << /F1 4 0 R >> >>", f"BT /F1 12 Tf 0 g 1 0 0 1 {x:.3f} {y:.3f} Tm {literal(letter)} Tj ET".encode())
    return f"q /Pattern cs /P1 scn {x - 2:.3f} {y - 4:.3f} 14 16 re f Q\n", pattern


def copy_in_own_stand_in() -> bytes:
    first, rest = COPY_OWN
    paint, pattern = copied_letter("B", 72 + width("Paid to ", 12) + 0.6, 700)
    return one_page(line(72, 700, 12, first) + paint + line(72 + width(first, 12), 700, 12, rest),
                    "/Font << /F1 4 0 R >> /Pattern << /P1 6 0 R >>", [pattern])


def copy_in_other_stand_in() -> bytes:
    first, rest, below = COPY_OTHER
    paint, pattern = copied_letter("B", 72 + width("Paid to Al ", 12), 699.4)
    return one_page(line(72, 700, 12, first) + paint + line(72 + width(first, 12), 700, 12, rest) + line(72, 689, 12, below),
                    "/Font << /F1 4 0 R >> /Pattern << /P1 6 0 R >>", [pattern])


PHASE_7 = {
    **{name: lambda pages=pages: scan_pdf(pages) for name, pages in SCANS.items()},
    "ocr-typed-turned.pdf": ocr_typed_turned,
    "ocr-foreign-stamp-over.pdf": foreign_stamp_over,
    "ocr-foreign-clear.pdf": foreign_clear,
    "ocr-foreign-edge.pdf": foreign_edge,
    "ocr-foreign-covered-line.pdf": foreign_covered_line,
    "ocr-twice-drawn.pdf": twice_drawn,
    "ocr-many-paths.pdf": many_paths,
    "ocr-typed-over-picture.pdf": typed_over_picture,
    "ocr-card-in-letter.pdf": card_in_letter,
    "ocr-strips.pdf": ocr_strips,
    "ocr-strips.json": ocr_strips_words,
    "copy-in-own-stand-in.pdf": copy_in_own_stand_in,
    "copy-in-other-stand-in.pdf": copy_in_other_stand_in,
    **{f"picture-meta.{extension}": lambda kind=kind: picture_meta(kind) for kind, extension in (("png", "png"), ("jpeg", "jpg"), ("webp", "webp"))},
    **{f"picture-alpha.{extension}": lambda kind=extension: picture_alpha(kind) for extension in ("png", "webp")},
    "picture-sideways.jpg": picture_sideways,
    **{f"picture-frames.{extension}": lambda kind=extension: picture_frames(kind) for extension in ("png", "webp")},
    **{f"picture-orientation.{extension}": lambda kind=extension: picture_orientation(kind) for extension in ("png", "webp")},
    **{f"picture-p3.{extension}": lambda kind=kind: picture_p3(kind) for kind, extension in (("png", "png"), ("jpeg", "jpg"), ("webp", "webp"))},
}


def json_value(value: object) -> str:
    """A value as leak-vectors.json writes one: on one line, with a space inside braces."""
    if isinstance(value, dict):
        return "{ " + ", ".join(f"{json.dumps(key)}: {json_value(each)}" for key, each in value.items()) + " }" if value else "{}"
    if isinstance(value, list):
        return "[" + ", ".join(json_value(each) for each in value) + "]"
    return json.dumps(value, ensure_ascii=False)


def entry_text(entry: dict) -> str:
    """One entry as leak-vectors.json writes it; each word of `words` on a line of its own."""
    fields = []
    for key, value in entry.items():
        if key == "words":
            pictures = ",\n".join("      { " + f'"page": {each["page"]}, "picture": {each["picture"]}, "words": [\n'
                                  + ",\n".join(f"        {json_value(word)}" for word in each["words"]) + "\n      ] }" for each in value)
            fields.append(f'    "words": [\n{pictures}\n    ]')
        else:
            fields.append(f"    {json.dumps(key)}: {json_value(value)}")
    return "  {\n" + ",\n".join(fields) + "\n  }"


def write_leak_entries(path: Path) -> None:
    """Puts the entries of the plain texts and then phase 7's at the end of leak-vectors.json, in place of those it held."""
    text = path.read_text()
    written = [*text_leaks.entries(), *leak_entries()]
    ours = {entry["id"] for entry in written}
    kept = json.loads(text)
    first = next((at for at, entry in enumerate(kept) if entry["id"] in ours), len(kept))
    if any(entry["id"] not in ours for entry in kept[first:]):
        raise ValueError("the entries written here must be the last in leak-vectors.json")
    if first < len(kept):
        head = text[: text.index(f'  {{\n    "id": "{kept[first]["id"]}"')].rstrip().removesuffix(",")
    else:
        head = text.rstrip().removesuffix("]").rstrip()
    path.write_text(head + ",\n" + ",\n".join(entry_text(entry) for entry in written) + "\n]\n")


# app/public/demo-letter.pdf and demo-invoice.pdf: the tour's demo project (docs/designs/walkthrough.md,
# section 4), which ships with the app. The letter has the client's name to mark by hand; their
# address in three boxes of a form, to merge; their email, and their phone with an extension that
# Auto leaves out, to drag an edge over; the firm's own email and phone,
# which the tour unticks; and a National Insurance number, which only the United Kingdom's patterns
# find. The invoice, to the same client, has the name and the address again, the address as the
# merged value reads, with no commas, so that it is asked about; and none of the firm's email or
# phone, which the user would have to untick again. Every value is made up; the addresses and numbers
# are of the kinds kept for examples and drama.
DEMO_LETTER = [(720, "Hartley & Webb, Solicitors. office@example.org, +44 161 496 0000"),
               (680, "Letter of engagement"),
               (596, "Dear Amara Okafor,"),
               (572, "We are pleased to act for you in the sale of your home."),
               (548, "Your National Insurance number is CE 29 48 61 B."),
               (524, "We will write to amara.okafor@example.com,"),
               (500, "or call you on +44 20 7946 0123 ext. 214."),
               (464, "Yours sincerely,"),
               (440, "Hartley & Webb")]
# Each box of the letter's form: its left edge, its width, its label, and what is written in it.
DEMO_BOXES = [(72, 180, "Street", "14 Orchard Lane"), (264, 96, "Town", "Bath"), (372, 120, "Postcode", "BA1 2QF")]
DEMO_INVOICE = [(720, "INVOICE 2027/031"),
                (680, "To Amara Okafor"),
                (660, "14 Orchard Lane Bath BA1 2QF"),
                (620, "Sale of your home, our work until 1 March: 850.00 pounds"),
                (596, "Receipt to amara.okafor@example.com"),
                (560, "Thank you, Amara Okafor."),
                (524, "Hartley & Webb")]


def demo_letter() -> bytes:
    boxes = "".join(f"q 0.6 G 0.75 w {x} 626 {wide} 24 re S Q\n" + line(x, 655, 9, label) + line(x + 8, 634, 12, value)
                    for x, wide, label, value in DEMO_BOXES)
    return pages_pdf([letter_text(DEMO_LETTER[:2]) + boxes + letter_text(DEMO_LETTER[2:])])


if __name__ == "__main__":
    for name, build in [("one-word", one_word), ("image", image), ("rotated-cropped", rotated_cropped),
                        ("encrypted", encrypted), ("cross-page", cross_page), ("masked-image", masked_image),
                        ("table", table), ("long", long_document),
                        ("letter-a", lambda: letter(LETTER_A)), ("letter-b", lambda: letter(LETTER_B)),
                        ("line-feed-glyph", line_feed_glyph), ("tj-strings", tj_strings),
                        ("logo-a", logo_a), ("logo-b", logo_b), ("unmatchable-images", unmatchable_images),
                        ("signatures", signatures), ("edit-locked", edit_locked),
                        ("image-spaces", image_spaces), ("marked-text", marked_text), ("layer-rules", layer_rules),
                        ("content-strings", content_strings), ("annotations", annotations), ("form", form),
                        ("carriers", carriers), ("hidden-content", hidden_content), ("image-data", image_data),
                        ("xfa-form", xfa_form), ("visibility-expression", visibility_expression),
                        ("structure-keys", structure_keys), ("wrong-array", wrong_array), ("stray-parent", stray_parent),
                        ("null-elements", null_elements), ("postscript-xobject", postscript_xobject),
                        ("image-filter-names", image_filter_names), ("image-filter-not-last", image_filter_not_last),
                        ("two-roles", two_roles), ("jpx-data", jpx_data), ("data-after-end", data_after_end), ("tight-lines", tight_lines), ("inherited-text-state", inherited_text_state), ("shading-graphics-state", shading_graphics_state),
                        ("abbreviated-stream-keys", abbreviated_stream_keys), ("hybrid-xfa", hybrid_xfa), ("grey-soft-masks", grey_soft_masks), ("image-prefilters", image_prefilters), ("jpeg-extension", jpeg_extension), ("jpeg-long-adobe", jpeg_long_adobe), ("icc-under-dct", icc_under_dct), ("inline-jpeg", inline_jpeg),
                        ("tall-letter-boxes", tall_letter_boxes), ("signature-stroke", signature_stroke), ("covering-boxes", covering_boxes), ("clip-stroke", clip_stroke),
                        *[(f"marked-{where}", lambda where=where: marked_elsewhere(where)) for where in MARKED],
                        ("kept-names", kept_names), ("drawings", drawings), ("section-boxes", section_boxes), ("layer-states", layer_states),
                        ("jpeg-thumbnail", jpeg_thumbnail), ("actual-text-only", actual_text_only), ("wide-letter-boxes", wide_letter_boxes),
                        ("data-after-end-filters", data_after_end_filters), ("name-trees", name_trees),
                        ("grey-array-soft-mask", grey_array_soft_mask), ("wrong-type-value", wrong_type_value),
                        ("jpx-parameters", jpx_parameters), ("postscript-left", postscript_left),
                        ("auto-card", auto_card), ("auto-offset", auto_offset), ("auto-shapes", auto_shapes), ("auto-pages", auto_pages), ("auto-edges", auto_edges), ("merge-names", merge_names), ("merge-statement", merge_statement), ("merge-letter", merge_letter), ("merge-form", merge_form), ("spelled-form", spelled_form), ("spelled-letter", spelled_letter), ("age-lease", age_lease), ("age-invoice", age_invoice), ("will-lease", will_lease), ("will-note", will_note),
                        *[(f"refused-{name}", build) for name, build in REFUSED.items()],
                        *[(f"pseudonym-{name}", build) for name, build in PSEUDONYM.items()],
                        *[(f"ai-{name}", build) for name, build in AI.items()], ("scripts-names", scripts_names), *LOCKED.items()]:
        (FIXTURES / f"{name}.pdf").write_bytes(build())
        print(f"wrote fixtures/{name}.pdf")
    for name, build in PHASE_7.items():
        (FIXTURES / name).write_bytes(build())
        print(f"wrote fixtures/{name}")
    for name, data in text_leaks.fixtures().items():
        (FIXTURES / name).write_bytes(data)
        print(f"wrote fixtures/{name}")
    for name, data in [("demo-letter", demo_letter()), ("demo-invoice", letter(DEMO_INVOICE))]:
        (FIXTURES.parent / "app" / "public" / f"{name}.pdf").write_bytes(data)
        print(f"wrote app/public/{name}.pdf")
    write_leak_entries(Path(__file__).resolve().parent / "leak-vectors.json")
    print("wrote the plain texts' and phase 7's entries into tests/oracle/leak-vectors.json")
