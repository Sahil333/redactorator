"""For question 1 of docs/designs/pseudonyms-and-restore/mupdf-facts.md: reads each PDF that
tools/font-facts/write.ts wrote with pdfminer and with PDFium, and prints what each read and
whether it is exactly the text written. Its name does not match pytest's patterns, so the tests
do not run it.

Run: uv run --project tests/oracle python tests/oracle/font_facts.py <the folder write.ts printed>
"""

import json
import sys
from pathlib import Path

import pypdfium2 as pdfium
from pdfminer.high_level import extract_text


def by_pdfminer(path: Path) -> str:
    return extract_text(str(path)).strip()


def by_pdfium(path: Path) -> str:
    document = pdfium.PdfDocument(str(path))
    try:
        return document[0].get_textpage().get_text_range().strip()
    finally:
        document.close()


def main(folder: Path) -> None:
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    print("| Font name | MuPDF loads | Script | Method | Bytes | pdfminer | PDFium |")
    print("| --- | --- | --- | --- | --- | --- | --- |")
    for entry in manifest:
        path = folder / entry["file"]
        cells = []
        for read in (by_pdfminer(path), by_pdfium(path)):
            cells.append("exact" if read == entry["text"] else f"differs: {read!r}")
        print(f"| {entry['font']} | {entry['loads']} | {entry['script']} | {entry['method']} | {entry['bytes']} | {cells[0]} | {cells[1]} |")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
