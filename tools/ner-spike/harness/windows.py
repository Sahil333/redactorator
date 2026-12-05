"""Cut every page's text into windows of whole lines, once, for every run and every runtime.

    uv run python -m harness.windows --adapter gliner2_pii --option labels=full [--budget 512] [--overlap 64]

Writes, in the data folder:

    runs/windows/<name>.jsonl        one window per line: doc, page, window, start, end, own_start,
                                     own_end, tokens, prompt_tokens, split_line, text (and `units`
                                     when a character is more than one code unit; see below)
    runs/windows/<name>.pages.jsonl  per page: chars, tokens of the whole page, windows, tokens summed
                                     over its windows (overlap counted twice)
    runs/windows/<name>.json         the parameters and the counts

`<name>` is `<adapter name>-b<budget>` (with `-carry<N>` when lines are carried) unless `--name` gives one. Every label set of a model uses
the same windows, so size them with the largest label set (the prompt grows with the labels).

**The cut.** A page's text is its lines in the app's reading order, each ending in "\\n" (a block
ends with one more, empty, line). A window is a run of whole lines whose prompt plus text tokens,
counted by the adapter exactly as the model will see them, is at most the budget. A line too long
for a window alone (rare) is cut at spaces, and the window says `split_line`.

**Overlap.** The next window starts at the earliest line that leaves at most `--overlap` text tokens
shared with the window before, so a name or an address wrapped over the cut is seen whole by one of
the two. Each window owns the characters [own_start, own_end): the shared lines are split between
the two windows at the middle line. A span is kept only from the window that owns its first
character, so a span found in both windows is counted once, from the window that has more text
after it; identical spans therefore never appear twice, and no model output is merged or rescored.

**Carried lines** (`--carry-lines N`, the product's reading with overlap): for every page after
the first, the last N lines of the page before that hold any character but the line end are put
in front of the page's text before it is cut. Each window of such a page says `carry_page`,
`carry_start` (where the carried text starts on that page) and `carry_length`; its offsets below
`carry_length` are the page before's. `harness.run` drops a span lying wholly in the carried
text (that page counts it itself) and maps a span that starts there and ends on the page to both
pages.

**Offsets** are those of `plants/<id>.located.json`: they count `chars` when a page has it, else
`text`. The window's `text` is the characters joined; when one is more than one code unit (a
ligature, say), `units` lists each character's length so a span can be mapped back.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from .load import data_dir, load_adapter, load_docs, parse_options


def page_chars(page: dict) -> list[str]:
    return page.get("chars") or list(page["text"])


def _lines(chars: list[str]) -> list[tuple[int, int]]:
    lines, start = [], 0
    for index, char in enumerate(chars):
        if char == "\n":
            lines.append((start, index + 1))
            start = index + 1
    if start < len(chars):
        lines.append((start, len(chars)))
    return lines


def _split_long(chars: list[str], line: tuple[int, int], fits) -> list[tuple[int, int]]:
    """Cut one line that does not fit at spaces, into pieces that do (a word alone always goes)."""
    pieces, start, end = [], line[0], line[0]
    for index in range(line[0], line[1]):
        if chars[index] == " " or index == line[1] - 1:
            candidate = index + 1
            if end > start and not fits(start, candidate):
                pieces.append((start, end))
                start = end
            end = candidate
    if end > start:
        pieces.append((start, end))
    return pieces


def cut_page(chars: list[str], count, prompt: int, budget: int, overlap: int) -> list[dict]:
    text_of = lambda a, b: "".join(chars[a:b])  # noqa: E731
    fits = lambda a, b: prompt + count(text_of(a, b)) <= budget  # noqa: E731
    lines: list[tuple[int, int, bool]] = []
    for line in _lines(chars):
        if fits(*line):
            lines.append((*line, False))
        else:
            lines += [(*piece, True) for piece in _split_long(chars, line, fits)]
    windows: list[dict] = []
    first = 0
    while first < len(lines):
        last = first + 1  # exclusive; one line always goes
        while last < len(lines) and fits(lines[first][0], lines[last][1]):
            last += 1
        start, end = lines[first][0], lines[last - 1][1]
        windows.append({"first": first, "last": last, "start": start, "end": end, "split_line": any(line[2] for line in lines[first:last])})
        if last == len(lines):
            break
        following = last
        while following - 1 > first and count(text_of(lines[following - 1][0], end)) <= overlap:
            following -= 1
        first = following
    for index, window in enumerate(windows):
        if index == 0:
            window["own_start"] = 0
        if index + 1 < len(windows):
            after = windows[index + 1]
            middle = after["first"] + (window["last"] - after["first"]) // 2
            window["own_end"] = lines[middle][0] if middle < window["last"] else window["end"]
            after["own_start"] = window["own_end"]
        else:
            window["own_end"] = len(chars)
    out = []
    for index, window in enumerate(windows):
        text = text_of(window["start"], window["end"])
        record = {
            "window": index,
            "start": window["start"],
            "end": window["end"],
            "own_start": window["own_start"],
            "own_end": window["own_end"],
            "tokens": count(text),
            "prompt_tokens": prompt,
            "split_line": window["split_line"],
            "text": text,
        }
        units = [len(char) for char in chars[window["start"] : window["end"]]]
        if any(unit != 1 for unit in units):
            record["units"] = units
        out.append(record)
    return out


def to_page_offset(window: dict, offset: int) -> int:
    """A character offset in the window's text -> the page offset (chars) of that character."""
    units = window.get("units")
    if units is None:
        return window["start"] + offset
    position = 0
    for index, unit in enumerate(units):
        if position >= offset:
            return window["start"] + index
        position += unit
    return window["start"] + len(units)


def carried(chars: list[str], lines: int) -> int:
    """Where the last `lines` lines holding more than a line end start on this page."""
    starts = [start for start, end in _lines(chars) if any(char != "\n" for char in chars[start:end])]
    return starts[-lines] if len(starts) >= lines else (starts[0] if starts else len(chars))


def windows_path(name: str) -> Path:
    return data_dir() / "runs" / "windows" / f"{name}.jsonl"


def read_windows(name: str) -> list[dict]:
    path = windows_path(name)
    if not path.exists():
        sys.exit(f"{path} does not exist: make it with python -m harness.windows")
    return [json.loads(line) for line in path.read_text().splitlines()]


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--adapter", default="gliner2_pii")
    parser.add_argument("--option", action="append", default=[], help="key=value for the adapter's load()")
    parser.add_argument("--budget", type=int, default=512, help="prompt plus text tokens per window")
    parser.add_argument("--overlap", type=int, default=64, help="text tokens at most shared by two windows")
    parser.add_argument("--carry-lines", type=int, default=0, help="put the last N lines of the page before in front of each page")
    parser.add_argument("--name")
    parser.add_argument("--docs", nargs="*", help="only these documents")
    args = parser.parse_args(argv)
    began = time.time()
    adapter = load_adapter(args.adapter, parse_options(args.option))
    prompt = adapter.prompt_tokens()
    name = args.name or f"{adapter.name}-b{args.budget}" + (f"-carry{args.carry_lines}" if args.carry_lines else "")
    docs = load_docs(args.docs)
    rows, pages = [], []
    for doc in docs:
        previous: list[str] = []
        for page_index, page in enumerate(doc["text"]["pages"]):
            chars = page_chars(page)
            carry = {}
            if args.carry_lines and page_index > 0 and chars:
                start = carried(previous, args.carry_lines)
                carry = {"carry_page": page_index - 1, "carry_start": start, "carry_length": len(previous) - start}
                chars_cut = previous[start:] + chars
            else:
                chars_cut = chars
            previous = chars
            cut = cut_page(chars_cut, adapter.count_tokens, prompt, args.budget, args.overlap) if chars else []
            for window in cut:
                rows.append({"doc": doc["doc_id"], "page": page_index, **carry, **window})
            pages.append(
                {
                    "doc": doc["doc_id"],
                    "page": page_index,
                    "chars": len(chars),
                    "tokens": adapter.count_tokens("".join(chars)) if chars else 0,
                    "windows": len(cut),
                    "window_tokens": sum(window["tokens"] for window in cut),
                }
            )
    path = windows_path(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows))
    path.with_suffix(".pages.jsonl").write_text("".join(json.dumps(page) + "\n" for page in pages))
    meta = {
        "name": name,
        "command": " ".join(["python -m harness.windows", *argv]),
        "date": time.strftime("%Y-%m-%d %H:%M:%S %z"),
        "adapter": adapter.name,
        "budget": args.budget,
        "overlap": args.overlap,
        "carry_lines": args.carry_lines,
        "prompt_tokens": prompt,
        "text_budget": args.budget - prompt,
        "documents": len(docs),
        "pages": len(pages),
        "windows": len(rows),
        "text_tokens_pages": sum(page["tokens"] for page in pages),
        "text_tokens_windows": sum(row["tokens"] for row in rows),
        "split_lines": sum(row["split_line"] for row in rows),
        "seconds": round(time.time() - began, 1),
    }
    path.with_suffix(".json").write_text(json.dumps(meta, indent=1) + "\n")
    print(json.dumps(meta, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
