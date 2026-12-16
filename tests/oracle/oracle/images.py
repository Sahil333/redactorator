"""Reads an image file, PNG, JPEG or WebP: its pixels as a viewer shows them, its pieces (PNG
chunks, JPEG segments or WebP chunks) in order, and the bytes after its end marker.

The pieces and the end are walked with code of its own; the pixels are Pillow's. A file of more than
one frame is refused by the app when it is added, so the checker reads no frame count.
"""

import io
from typing import Literal, NamedTuple

from PIL import Image, ImageCms, ImageOps

Format = Literal["png", "jpeg", "webp"]
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


class Pieces(NamedTuple):
    # Each piece's name and body: a PNG chunk's type, a JPEG segment's marker as `APP0`, `DQT`,
    # `SOF2` and so on, or a WebP chunk's FourCC.
    pieces: list[tuple[str, bytes]]
    # The bytes after the end marker: PNG's IEND chunk, JPEG's end-of-image, or the end of WebP's RIFF.
    after_end: int


def kind(data: bytes) -> Format | None:
    """The file's format, by its first bytes."""
    if data.startswith(PNG_SIGNATURE):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def png_pieces(data: bytes) -> Pieces:
    pieces, at = [], len(PNG_SIGNATURE)
    while at + 12 <= len(data):
        length = int.from_bytes(data[at : at + 4], "big")
        name = data[at + 4 : at + 8].decode("latin-1")
        pieces.append((name, data[at + 8 : at + 8 + length]))
        at += 12 + length
        if name == "IEND":
            return Pieces(pieces, len(data) - at)
    raise ValueError("its chunks can't be walked to an IEND chunk")


JPEG_NAMES = {0xC4: "DHT", 0xC8: "JPG", 0xCC: "DAC", 0xD8: "SOI", 0xD9: "EOI", 0xDA: "SOS", 0xDB: "DQT", 0xDC: "DNL",
              0xDD: "DRI", 0xDE: "DHP", 0xDF: "EXP", 0xFE: "COM"}


def jpeg_name(marker: int) -> str:
    if 0xE0 <= marker <= 0xEF:
        return f"APP{marker - 0xE0}"
    if 0xC0 <= marker <= 0xCF and marker not in JPEG_NAMES:
        return f"SOF{marker - 0xC0}"
    if 0xF0 <= marker <= 0xFD:
        return f"JPG{marker - 0xF0}"
    return JPEG_NAMES.get(marker, f"0x{marker:02X}")


def jpeg_pieces(data: bytes) -> Pieces:
    """Every segment from the first after SOI to EOI. A scan's entropy-coded data and its restart
    markers belong to its SOS segment, and are not pieces of their own."""
    pieces, at = [], 2
    while at + 2 <= len(data):
        if data[at] != 0xFF:
            raise ValueError("its markers can't be walked")
        marker = data[at + 1]
        if marker == 0xFF:
            at += 1
            continue
        if marker == 0xD9:
            pieces.append(("EOI", b""))
            return Pieces(pieces, len(data) - at - 2)
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:
            pieces.append((jpeg_name(marker), b""))
            at += 2
            continue
        length = int.from_bytes(data[at + 2 : at + 4], "big")
        pieces.append((jpeg_name(marker), data[at + 4 : at + 2 + length]))
        at += 2 + length
        if marker == 0xDA:
            while at + 1 < len(data) and not (data[at] == 0xFF and data[at + 1] not in (0x00, *range(0xD0, 0xD8))):
                at += 1
    raise ValueError("it has no end-of-image marker")


def webp_pieces(data: bytes) -> Pieces:
    end = 8 + int.from_bytes(data[4:8], "little")
    if end > len(data):
        raise ValueError("its RIFF size runs past the file's end")
    pieces, at = [], 12
    while at + 8 <= end:
        size = int.from_bytes(data[at + 4 : at + 8], "little")
        pieces.append((data[at : at + 4].decode("latin-1"), data[at + 8 : at + 8 + size]))
        # A chunk of odd size is padded with one byte.
        at += 8 + size + (size & 1)
    if at != end:
        raise ValueError("its chunks don't end where its RIFF does")
    return Pieces(pieces, len(data) - end)


def pieces(data: bytes) -> Pieces:
    """The file's pieces and the bytes after its end; ValueError when they can't be walked."""
    walk = {"png": png_pieces, "jpeg": jpeg_pieces, "webp": webp_pieces}.get(kind(data) or "")
    if walk is None:
        raise ValueError("it is not a PNG, JPEG or WebP file")
    return walk(data)


# The formats Chrome turns upright by an EXIF orientation tag as the app decodes them, found in slice
# S8 (docs/designs/ocr-and-images.md, "Also in S8"): a JPEG's APP1 and a PNG's eXIf chunk, not a
# WebP's EXIF chunk. The checker follows Chrome, so its regions are where the app reads the value.
TURNED_BY_TAG = {"jpeg", "png"}


def in_srgb(picture: Image.Image, profile: bytes | None) -> Image.Image:
    """RGB pixels converted from the colour space their profile names into sRGB, as Chrome decodes
    them for the app (T38); without a profile, or with one that is not RGB's, they are sRGB already."""
    if profile is None or profile[16:20] != b"RGB ":
        return picture
    return ImageCms.profileToProfile(picture, ImageCms.ImageCmsProfile(io.BytesIO(profile)), ImageCms.createProfile("sRGB"), outputMode="RGB")


def pixels(data: bytes) -> Image.Image:
    """The first frame's pixels as RGB in sRGB, by the file's colour profile, and turned upright by its
    orientation tag where Chrome turns it (`TURNED_BY_TAG`). Where the file has transparency, each
    pixel's colour is taken without it."""
    with Image.open(io.BytesIO(data)) as picture:
        profile = picture.info.get("icc_profile")
        upright = ImageOps.exif_transpose(picture) if kind(data) in TURNED_BY_TAG else picture.copy()
        if upright.mode in ("I", "I;16", "I;16B", "I;16L"):
            # Sixteen bits a sample become eight, as the app reads them.
            upright = upright.point(lambda level: level / 257).convert("L")
        return in_srgb(upright.convert("RGB"), profile)
