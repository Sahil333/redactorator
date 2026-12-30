"""The checks of a plain text file (docs/designs/text-documents.md, section 8): what the app wrote
from a pasted email or a `.txt` file, judged against what an entry says by hand it must be."""

import re
import unicodedata

# Characters that show nothing and that Unicode counts as letters, not as format characters: the
# Hangul and Khmer fillers.
FILLERS = {0x115F, 0x1160, 0x17B4, 0x17B5, 0x2065, 0x3164, 0xFFA0}


def is_text(data: bytes) -> bool:
    """Whether a file is plain text as the app takes and writes it: UTF-8, with no NUL."""
    try:
        return "\0" not in data.decode("utf-8")
    except UnicodeDecodeError:
        return False


def shown(data: bytes, at: int) -> str:
    """The bytes around `at`, to name in a reason."""
    return repr(data[max(0, at - 12) : at + 12].decode("utf-8", "backslashreplace"))


def expected(source: bytes, ranges: list[dict]) -> bytes:
    """The file the source is once each of `ranges`, `{ "at": [from, to], "put": text }` in the
    source's bytes, in order and apart, holds its `put`."""
    written, at = b"", 0
    for each in ranges:
        start, end = each["at"]
        if not at <= start < end <= len(source):
            raise ValueError(f"the range {each['at']} is not in the file, in order and apart")
        written += source[at:start] + each["put"].encode()
        at = end
    return written + source[at:]


def exact(source: bytes, output: bytes, ranges: list[dict]) -> list[str]:
    """The output is the source with each range replaced, byte for byte: nothing hidden stayed, and
    nothing else changed."""
    try:
        wanted = expected(source, ranges)
    except ValueError as error:
        return [str(error)]
    if output == wanted:
        return []
    at = next((at for at, (got, want) in enumerate(zip(output, wanted)) if got != want), min(len(output), len(wanted)))
    return [f"the output is not the expected file from byte {at} on: it has {shown(output, at)}, and {shown(wanted, at)} is expected"]


def folded(text: str) -> str:
    """The letters, digits and signs of a text, as a reader would still know a value by them: without
    case, accents, invisible characters, white space and the `>` marks of a quoted reply."""
    letters = "".join(c for c in unicodedata.normalize("NFKD", text)
                      if unicodedata.category(c)[0] != "M" and unicodedata.category(c) != "Cf" and ord(c) not in FILLERS)
    return re.sub(r"[\s>]+", "", letters.casefold())


def absent(output: bytes, values: list[str]) -> list[str]:
    """No value is in the output, after `folded` on both."""
    text = folded(output.decode("utf-8"))
    empty = [f"{value!r} has nothing to look for" for value in values if folded(value) == ""]
    return empty + [f"{value!r} is in the output" for value in values if folded(value) != "" and folded(value) in text]
