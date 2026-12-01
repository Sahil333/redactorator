"""Reads each output of the spike (out/manifest.json, written by src/run.ts) with pdfminer, PDFium
and pypdf and judges each stand-in as tests/oracle/read_fixtures.py does: "in place" when the
reader puts it between the characters the page draws around its value on its line, up to the next
value, spaces aside; "moved" when it is read whole elsewhere; "joined" when a letter or digit
touches it; "split" or "missing" otherwise. The judging functions are copied from read_fixtures.py,
with the page made a parameter. Then it runs the outside checker's "absent" check on each output
with the values it replaced.

Run from the repo root: uv run --project tests/oracle python spikes/pseudonym-inline/judge.py
"""

import json
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

import pypdfium2
from pdfminer.high_level import extract_text
from pypdf import PdfReader

REPO = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent


def compact(text: str) -> str:
    return re.sub(r"\s", "", text)


def pdfium(path: Path, page: int) -> str:
    document = pypdfium2.PdfDocument(path)
    try:
        return document[page].get_textpage().get_text_range()
    finally:
        document.close()


READERS = {
    "pdfminer": lambda path, page: extract_text(path, page_numbers=[page]),
    "PDFium": pdfium,
    "pypdf": lambda path, page: PdfReader(path).pages[page].extract_text(),
}


def judged(text: str, token: str, before: str, after: str) -> str:
    words = r"\s+".join(map(re.escape, token.split()))
    if re.search(rf"(?<![A-Za-z0-9]){words}(?![A-Za-z0-9])", text):
        return "in place" if compact(before + token + after) in compact(text) else "moved"
    if re.search(words, text):
        return "joined"
    return "split" if compact(token) in compact(text) else "missing"


def around(text: str, token: str) -> str:
    flat = " ".join(text.split())
    at = compact(flat).find(compact(token))
    if at < 0:
        return ""
    starts = [i for i, c in enumerate(flat) if not c.isspace()]
    start, end = starts[at], starts[at + len(compact(token)) - 1] + 1
    return f"...{flat[max(0, start - 30):start]}[{flat[start:end]}]{flat[end:end + 30]}..."


def absent(output: dict) -> str:
    spec = {"input": str(REPO / output["input"]), "output": str(REPO / output["output"]),
            "checks": [{"check": "absent", "values": [" ".join(v.split()) for v in output["values"]]}]}
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as file:
        json.dump(spec, file)
    run = subprocess.run([sys.executable, "-m", "oracle", file.name], cwd=REPO / "tests/oracle", capture_output=True, text=True)
    return "pass" if run.returncode == 0 else "FAIL: " + " ".join(run.stdout.split())[:200]


def main() -> None:
    outputs = json.loads((HERE / "out/manifest.json").read_text())
    rows, details, results = [], [], {}
    for output in outputs:
        if not output["output"]:
            rows.append(f"| `{output['name']}` | {output['how']} | writer failed | | | |")
            continue
        path = REPO / output["output"]
        cells, per_reader = [], {}
        for reader, read in READERS.items():
            try:
                text = read(path, output["page"])
            except Exception as error:  # a reader that cannot read the file is itself a result
                cells.append(f"failed: {type(error).__name__}")
                continue
            verdicts = [(t["token"], judged(text, t["token"], t["before"], t["after"])) for t in output["tokens"]]
            counts = Counter(verdict for _, verdict in verdicts)
            per_reader[reader] = dict(counts)
            cells.append(", ".join(f"{count} {verdict}" for verdict, count in counts.items()))
            details += [f"{output['name']}, {reader}: {token} {verdict} {around(text, token)}"
                        for token, verdict in verdicts if verdict != "in place"]
        check = absent(output)
        results[output["name"]] = {"readers": per_reader, "absent": check}
        rows.append(f"| `{output['name']}` | {output['how']} | {' | '.join(cells)} | {check} |")
    print(f"| Output | Text | {' | '.join(READERS)} | absent |")
    print(f"| --- | --- |{' --- |' * len(READERS)} --- |")
    print("\n".join(rows))
    print("\nEvery stand-in not read in place:\n")
    print("\n".join(f"- {line}" for line in details) or "- none")
    (HERE / "out/readers.json").write_text(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()
