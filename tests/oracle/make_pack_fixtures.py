"""Writes one PDF and one truth file per pack into fixtures/packs/, from the packs' YAML sources.

Each rule's examples and near-misses are planted one to a block, with the rule's labels (a line
end in a planted line starts a block of its own, so a label can sit behind a blank line; in a pack
whose label search goes past a block end, a spacer block keeps each line out of reach of the
next), and each
number is written in seven ways: plain, and with a space, a hyphen, a dot, an en dash, a minus
sign and a no-break space between its groups. A value that is not a number in groups, such as
an IP address or a date, says `asWritten: true` and is planted once. The truth file lists each planted value with its
identifier and its number of places, and each near-miss. tests/e2e/packs.spec.ts runs Auto mode
on each PDF and matches its rows against the truth (docs/designs/auto-mode.md, Technical Plan,
section 9). Every value is synthetic.

It also writes speed-100.pdf, the 100-page file of goal G4: every pack's planted lines, spread
among statement rows of dates, payees, references and amounts, 60 lines to a page.
speed-100.truth.json lists its planted values. tests/e2e/auto-speed.spec.ts times a run with
every pack loaded on it.

A rule's `stdnum` names a python-stdnum module: each example must pass its `is_valid`, and each
near-miss must fail it.

The files are not committed: `pnpm packs`, which `pnpm build`, `pnpm dev` and the tests run
first, writes them.

Run: uv run --project tests/oracle python tests/oracle/make_pack_fixtures.py
"""

import importlib
import json
import random
import re
import shutil
import sys
from pathlib import Path

import yaml

from make_fixtures import FIXTURES, pages_pdf, stream

SOURCES = Path(__file__).resolve().parents[2] / "engine" / "detect" / "packs" / "src"
OUT = FIXTURES / "packs"

# The seven ways a number is written: what goes between its groups.
SEPARATORS = ["", " ", "-", ".", "–", "−", " "]
# What can sit between the groups of a number (engine/model/match.ts, the joiners).
JOINER = re.compile(r"(?<=\d)[\s\-.‐-―−](?=\d)")

# Helvetica in WinAnsi, with the minus sign at code 0x81, and a ToUnicode map so that every reader
# reads the en dash, the minus sign, the no-break space and the curly apostrophe (U+2019, as
# typeset text writes "Driver’s") as those characters.
CODES = {"–": "\\226", "−": "\\201", " ": "\\240", "’": "\\222"}
FONT = ("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding "
        "/Differences [129 /minus] >> /ToUnicode 4 0 R >>")
TO_UNICODE = (b"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /PackFixture def "
              b"1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <20> <7E> <0020> endbfrange "
              b"4 beginbfchar <81> <2212> <92> <2019> <96> <2013> <A0> <00A0> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end")

FONT_SIZE = 10
TOP = 750
# Lines this far apart are read as separate blocks, so a label never reaches the next block's value.
LINE_GAP = 40
LINES_PER_PAGE = 18

# speed-100.pdf: 100 pages of 60 lines, 12 points apart, as a bank statement is set.
SPEED_PAGES = 100
SPEED_LINES_PER_PAGE = 60
SPEED_LINE_GAP = 12
PAYEES = ["CARD PURCHASE NORTHWIND GROCERS", "DIRECT DEBIT CONTOSO ENERGY", "TRANSFER TO SAVINGS",
          "STANDING ORDER RENT", "CARD PURCHASE FABRIKAM FUEL", "SALARY ADVENTURE WORKS",
          "CASH WITHDRAWAL", "DIRECT DEBIT LITWARE MOBILE", "CARD PURCHASE TAILSPIN AIR",
          "INTEREST PAID", "CHEQUE DEPOSIT", "BANK CHARGES"]


class FixtureError(Exception):
    pass


def ways(value: str, as_written: bool = False) -> list[str]:
    """The value written in each of the seven ways, or as it is when it has no groups or says `asWritten`."""
    if as_written or not JOINER.search(value):
        return [value]
    return [JOINER.sub(separator, value) for separator in SEPARATORS]


def planted(entry: object) -> dict:
    """An example or near-miss as a mapping: its value, the line it is planted on, and whether it is planted only as written."""
    return entry if isinstance(entry, dict) else {"value": entry}


def lines_and_truth(pack: dict) -> tuple[list[str], dict]:
    """The lines of the pack's PDF, one per block, and its truth file."""
    rules = {rule["id"]: rule for rule in pack["rules"]}
    values: list[dict] = []
    near_misses: list[dict] = []
    first_examples: dict[str, dict] = {}
    companion_places: dict[str, int] = {}
    lines: list[str] = []
    for rule in pack["rules"]:
        labels = rule.get("labels") or []
        default = "{label}: {value}" if labels else "{value}"
        companion = (rule.get("companion") or {}).get("rule")
        for kind, entries in (("value", rule["examples"]), ("near-miss", rule["nearMisses"])):
            for entry in map(planted, entries):
                written = ways(str(entry["value"]), bool(entry.get("asWritten")))
                for way in written:
                    label = labels[len(lines) % len(labels)] if labels else ""
                    companion_value = planted(rules[companion]["examples"][0])["value"] if companion else ""
                    line = entry.get("line") or default
                    if "{companion}" in line:
                        companion_places[companion] = companion_places.get(companion, 0) + 1
                    lines.append(line.replace("{label}", label).replace("{companion}", companion_value).replace("{value}", way))
                if kind == "value":
                    values.append({"text": written[0], "identifier": rule["identifier"], "places": len(written)})
                    first_examples.setdefault(rule["id"], values[-1])
                else:
                    near_misses.append({"text": written[0]})
    # The companion written beside a value is the companion rule's first example, one more place of it.
    for rule_id, places in companion_places.items():
        first_examples[rule_id]["places"] += places
    return lines, {"pack": pack["pack"], "values": values, "nearMisses": near_misses}


def kept_apart(pack: dict, lines: list[str]) -> list[str]:
    """The pack's lines with a spacer block between each two, as long as its longest label search
    that goes past a block end (`labelAcrossBlocks`), so no label reaches the next value; the
    lines as they are when no rule's search does."""
    reach = max((rule["distance"] for rule in pack["rules"] if rule.get("labelAcrossBlocks")), default=0)
    return [part for line in lines for part in ("~" * reach, line)][1:] if reach else lines


def check_with_stdnum(pack: dict) -> None:
    """Each example passes the rule's python-stdnum check, and each near-miss fails it."""
    for rule in pack["rules"]:
        if not rule.get("stdnum"):
            continue
        is_valid = importlib.import_module(f"stdnum.{rule['stdnum']}").is_valid
        compact = lambda value: re.sub(r"[\W_]", "", str(value))
        for entry in map(planted, rule["examples"]):
            if not is_valid(compact(entry["value"])):
                raise FixtureError(f"{pack['pack']}, rule {rule['id']}: the example {entry['value']} fails stdnum.{rule['stdnum']}")
        for entry in map(planted, rule["nearMisses"]):
            if is_valid(compact(entry["value"])):
                raise FixtureError(f"{pack['pack']}, rule {rule['id']}: the near-miss {entry['value']} passes stdnum.{rule['stdnum']}")


def pdf_string(text: str) -> str:
    """The text as a PDF string in the fixture's font."""
    out = ""
    for c in text:
        if c in CODES:
            out += CODES[c]
        elif " " <= c <= "~":
            out += "\\" + c if c in "()\\" else c
        else:
            raise FixtureError(f"the character {c!r} cannot be written in the fixture's font")
    return out


def pack_pdf(lines: list[str], per_page: int = LINES_PER_PAGE, gap: int = LINE_GAP) -> bytes:
    """The lines, `per_page` to a page and `gap` points apart. A planted line that holds a line end
    is set as one line per part, its parts on one page, so a label is never on another page than
    its value."""
    pages: list[list[str]] = [[]]
    for line in lines:
        parts = line.split("\n")
        if pages[-1] and len(pages[-1]) + len(parts) > per_page:
            pages.append([])
        pages[-1].extend(parts)
    contents = ["".join(f"BT /F1 {FONT_SIZE} Tf 72 {TOP - gap * i} Td ({pdf_string(line)}) Tj ET\n" for i, line in enumerate(page)) for page in pages]
    return pages_pdf(contents, FONT, [stream("", TO_UNICODE)])


def statement_row(rng: random.Random, day: int) -> str:
    """One row of a statement: a date, a payee and reference, an amount and a balance."""
    date = f"{day % 28 + 1:02d}/{day // 28 % 12 + 1:02d}/2026"
    amount = rng.randint(100, 250000) / 100
    balance = rng.randint(100000, 2000000) / 100
    return f"{date}  {rng.choice(PAYEES)} REF {rng.randint(10000, 99999)}  -{amount:,.2f}  {balance:,.2f}"


def speed_lines(packs: list[tuple[list[str], dict]]) -> tuple[list[str], dict]:
    """speed-100.pdf's lines, every pack's planted lines spread evenly among statement rows, and its truth file.

    Its lines are 12 points apart, one block, so a planted line's parts are joined by a space: the
    file times a run and has no blank line to put a label behind."""
    planted_lines = [line.replace("\n", " ") for lines, _ in packs for line in lines]
    total = SPEED_PAGES * SPEED_LINES_PER_PAGE
    if len(planted_lines) > total:
        raise FixtureError(f"speed-100.pdf holds {total} lines, fewer than the {len(planted_lines)} planted lines")
    rng = random.Random(100)
    lines = []
    placed = 0
    for at in range(total):
        # The next planted line when one is due by this point, so they spread evenly; a statement row otherwise.
        if (at + 1) * len(planted_lines) // total > placed:
            lines.append(planted_lines[placed])
            placed += 1
        else:
            lines.append(statement_row(rng, at))
    values = [value for _, truth in packs for value in truth["values"]]
    return lines, {"pages": SPEED_PAGES, "values": values}


def outputs() -> dict[str, bytes]:
    """Every file the generator writes into fixtures/packs/, by name. A pack with no rules has none."""
    files = {}
    packs = []
    for source in sorted(SOURCES.glob("*.yaml")):
        pack = yaml.safe_load(source.read_text(encoding="utf-8"))
        if not pack["rules"]:
            continue
        check_with_stdnum(pack)
        lines, truth = lines_and_truth(pack)
        packs.append((lines, truth))
        files[f"{pack['pack']}.pdf"] = pack_pdf(kept_apart(pack, lines))
        files[f"{pack['pack']}.truth.json"] = truth_json(truth)
    lines, truth = speed_lines(packs)
    files["speed-100.pdf"] = pack_pdf(lines, SPEED_LINES_PER_PAGE, SPEED_LINE_GAP)
    files["speed-100.truth.json"] = truth_json(truth)
    return files


def truth_json(truth: dict) -> bytes:
    return (json.dumps(truth, indent=2, ensure_ascii=False) + "\n").encode()


def main() -> int:
    try:
        files = outputs()
    except FixtureError as error:
        print(error, file=sys.stderr)
        return 1
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir()
    for name, data in files.items():
        (OUT / name).write_bytes(data)
        print(f"wrote fixtures/packs/{name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
