"""Reads the reading test's fixtures with each reader and prints where it read each stand-in
(docs/designs/pseudonyms-and-restore.md, slice S0a). The results are recorded in
docs/designs/pseudonyms-and-restore/reading-test.md and decide nothing.

A stand-in is "in place" when the reader puts it between the same characters as the page draws
around it on its line, spaces aside; "moved" when it is read whole somewhere else; "joined" when
a letter or digit touches it; "split" when only a space falls inside it; "missing" otherwise. On
the plain page the values themselves are judged, which shows how each reader orders the page.

The name does not start with test_, so pytest does not collect it.

Run: uv run --project tests/oracle python tests/oracle/read_fixtures.py
"""

import re
import shutil
import subprocess
from pathlib import Path

import pypdfium2
from pdfminer.high_level import extract_text
from pypdf import PdfReader

from make_fixtures import FIXTURES, READING_PAGE, READING_VALUE

CONTEXT = 12


def compact(text: str) -> str:
    return re.sub(r"\s", "", text)


def pdfium(path: Path) -> str:
    document = pypdfium2.PdfDocument(path)
    try:
        return document[0].get_textpage().get_text_range()
    finally:
        document.close()


def pdftotext(path: Path) -> str:
    return subprocess.run(["pdftotext", str(path), "-"], capture_output=True, text=True, check=True).stdout


READERS = {"pdfminer": lambda path: extract_text(path), "PDFium": pdfium,
           "pypdf": lambda path: PdfReader(path).pages[0].extract_text()}
if shutil.which("pdftotext"):
    READERS["pdftotext"] = pdftotext


def expected(plain: bool) -> list[tuple[str, str, str]]:
    """Each token the page draws, a value or its stand-in, with the characters around it on its line."""
    found = []
    for line in READING_PAGE["lines"]:
        drawn = READING_VALUE.sub(r"\1" if plain else r"\2", line["text"])
        at = 0
        for value, stand_in in READING_VALUE.findall(line["text"]):
            token = value if plain else stand_in
            at = drawn.index(token, at)
            found.append((token, compact(drawn[:at])[-CONTEXT:], compact(drawn[at + len(token):])[:CONTEXT]))
            at += len(token)
    return found


def judged(text: str, token: str, before: str, after: str) -> str:
    words = r"\s+".join(map(re.escape, token.split()))
    if re.search(rf"(?<![A-Za-z0-9]){words}(?![A-Za-z0-9])", text):
        return "in place" if compact(before + token + after) in compact(text) else "moved"
    if re.search(words, text):
        return "joined"
    return "split" if compact(token) in compact(text) else "missing"


def around(text: str, token: str) -> str:
    """Where the reader put the token: the characters on either side, on one line."""
    flat = " ".join(text.split())
    at = compact(flat).find(compact(token))
    if at < 0:
        return ""
    starts = [i for i, c in enumerate(flat) if not c.isspace()]
    start, end = starts[at], starts[at + len(compact(token)) - 1] + 1
    return f"...{flat[max(0, start - 30):start]}[{flat[start:end]}]{flat[end:end + 30]}..."


def fixture_order(path: Path) -> tuple[str, int]:
    name, _, width = path.stem.rpartition("-")
    return (name, int(width)) if width.isdigit() else (path.stem, 0)


def main() -> None:
    fixtures = sorted(FIXTURES.glob("reading-*.pdf"), key=fixture_order, reverse=True)
    rows, details = [], []
    for path in fixtures:
        tokens = expected(path.stem == "reading-plain")
        cells = []
        for reader, read in READERS.items():
            try:
                text = read(path)
            except Exception as error:  # a reader that cannot read the file is itself a result
                cells.append(f"failed: {type(error).__name__}")
                continue
            verdicts = [(token, judged(text, token, before, after)) for token, before, after in tokens]
            counts = {verdict: sum(1 for _, v in verdicts if v == verdict) for _, verdict in verdicts}
            cells.append(", ".join(f"{count} {verdict}" for verdict, count in counts.items()))
            details += [f"{path.name}, {reader}: {token} {verdict} {around(text, token)}"
                        for token, verdict in verdicts if verdict != "in place"]
        rows.append(f"| `{path.name}` | {' | '.join(cells)} |")
    print(f"| Fixture | {' | '.join(READERS)} |")
    print(f"| --- |{' --- |' * len(READERS)}")
    print("\n".join(rows))
    if "pdftotext" not in READERS:
        print("\npdftotext is not installed, so it was not run.")
    print("\nEvery token not read in place:\n")
    print("\n".join(f"- {line}" for line in details) or "- none")


if __name__ == "__main__":
    main()
