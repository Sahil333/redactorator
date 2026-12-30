"""The meta-test of leak-vectors.json (docs/designs/pdf-leak-suite.md, Detailed item 30).

Each entry's checks run with its uncleaned fixture as both input and output: what an export would be
if the app removed nothing. For a scan whose entry has `words`, the output is the fixture with those
words added as an invisible text layer, which the app's working copy holds once the scan is read
(docs/designs/ocr-and-images.md, "A leak entry's new fields"). Every leak check must then fail, as its negative control, except
`structure`, which may pass where the fixture holds only kept keys, as a guard on what the app writes
(owner, 25 Nov 2026). That each entry passes on the app's output is `tests/e2e/leak-suite.spec.ts`'s job,
and for a plain text's `tests/e2e/text-documents.spec.ts`'s.

An entry whose mark is text of a type other than Redacted, with a letter or digit in its value, also
says what the file written in Pseudonymise must be: `pseudonymise: { expect, checks }`, under the same
rules (docs/designs/pseudonyms-and-restore.md, slice S1). Every other entry is judged by `checks` in
both modes.
"""

import dataclasses
import json
import math
import re
from pathlib import Path

import pytest

import make_fixtures as fx
import text_leaks
from oracle import text
from oracle.__main__ import CHECKS, run

ROOT = Path(__file__).resolve().parents[3]
VECTORS = json.loads((ROOT / "tests/oracle/leak-vectors.json").read_text())
FIELDS = {"id", "spec", "howItLeaks", "rule", "kind", "fixture", "value", "mark", "markType", "expect", "checks"}
# `words` is the fixed reading a test gives the fake OCR engine, and `since` the slice from which each
# mode runs the entry (docs/designs/ocr-and-images.md, "A leak entry's new fields").
# `more` holds further boxes drawn after `mark`, in order (docs/designs/pdf-leak-suite.md, Appendix B).
# `password` opens a protected fixture, and `plain` is the file it was locked from, which the checker,
# which opens no password, reads in its place (docs/designs/password-protected-pdfs.md, slice 2).
# `auto`: nothing is marked in a plain text, and Auto finds its values; `labelled`: what Redact writes in one with labels on
# (docs/designs/text-documents.md, section 8).
OPTIONAL = {"pseudonymise", "words", "since", "more", "password", "plain", "auto", "labelled"}
RULES = {"strip", "flatten", "keep-redact", "rewrite", "refuse", "warn", "keep"}
# The refusals a synthetic file reaches, and when (owner, 25 Nov 2026): since every rule of the check
# on a written file warns (owner, 16 Dec 2026), only those when it is added. apply-failed is reached
# through the fake worker, and mark-lost through edited stored text.
REFUSALS = {"unsupported-form": "add", "prepare-failed": "add", "open-failed": "add",
            # A chosen file that is not a PDF or an image file, an image over the size limit, and one of
            # more than one frame (docs/designs/ocr-and-images.md, T38).
            "unsupported-file": "add", "image-too-large": "add", "image-frames": "add"}
# The findings of the check on a written file that a synthetic file reaches on Preview: the file is
# written and the app warns of it while the rule's switch is "warn" (docs/designs/warn-never-refuse.md).
# text-moved and check-failed are reached through the fake worker.
WARNINGS = {"extra-text-removed", "partly-covered-drawing", "drawing-under-value", "stand-in-missing"}
# A slice of the phase, or T47, letter places on scans (docs/designs/ocr-and-images.md, Appendix D),
# which came after the phase's slices.
SLICE = re.compile(r"S[0-9]|T47")
# The types a mark can take, by the label the app shows: the dataset's general types and identifiers.
SCHEMA_TYPES = json.loads((ROOT / "dataset/ground-truth.schema.json").read_text())["$defs"]
MARK_TYPES = {kind["title"] for types in ("generalType", "identifierType") for kind in SCHEMA_TYPES[types]["oneOf"]}


def is_box(value: object) -> bool:
    return isinstance(value, list) and len(value) == 4 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value)


def malformed(entry: dict) -> list[str]:
    """What is wrong with an entry's fields, as item 28's schema has them."""
    problems = [f"field {field!r} missing" for field in FIELDS - entry.keys()] + [f"field {field!r} unknown" for field in entry.keys() - FIELDS - OPTIONAL]
    if problems:
        return problems
    mark, expect = entry["mark"], entry["expect"]
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", entry["id"]):
        problems.append("id is not kebab-case")
    if not all(isinstance(entry[field], str) and entry[field] for field in ("spec", "howItLeaks")):
        problems.append("spec and howItLeaks must be text")
    if entry["rule"] not in RULES:
        problems.append(f"rule {entry['rule']!r} is not one of {sorted(RULES)}")
    # Whether a kind is one the app records is leak-suite.spec.ts's check, against the app's own list.
    if entry["kind"] is not None and not isinstance(entry["kind"], str):
        problems.append("kind must be text or null")
    if not (isinstance(entry["fixture"], str) and re.fullmatch(r"fixtures/[a-z0-9-]+\.(pdf|png|jpg|webp|txt)", entry["fixture"])):
        problems.append("fixture is not a PDF, PNG, JPEG, WebP or text file under fixtures/")
    elif not (ROOT / entry["fixture"]).is_file():
        problems.append(f"{entry['fixture']} does not exist")
    else:
        problems += kind_problems(entry)
    if entry["value"] is not None and not isinstance(entry["value"], str):
        problems.append("value must be text or null")
    if is_plain_text(entry):
        problems += text_problems(entry)
    elif mark is not None and not (isinstance(mark, dict) and isinstance(mark.get("page"), int) and mark["page"] >= 1
                                 and len(mark) == 2 and any(is_box(mark.get(form)) for form in ("select", "drag", "box"))):
        problems.append("mark must be null or { page, select }, { page, drag } or { page, box }, with a 1-based page and four numbers")
    if (mark is None) != (entry["markType"] is None) or (entry["markType"] is not None and entry["markType"] not in MARK_TYPES):
        problems.append("markType must be a mark type exactly when there is a mark")
    if isinstance(expect, dict) and "warning" in expect:
        problems += warning_problems(expect, entry["checks"])
        if entry["rule"] != "warn":
            problems.append("a warning entry has rule 'warn'")
        if mark is None:
            problems.append("a warning needs a mark")
    elif isinstance(expect, dict):
        problems += refusal_problems(expect, entry["checks"])
        if entry["rule"] != "refuse":
            problems.append("a refusal entry has rule 'refuse'")
    elif expect not in ("clean", "kept"):
        problems.append("expect must be 'clean', 'kept', a refusal or a warning")
    elif entry["rule"] in ("refuse", "warn"):
        problems.append(f"rule {entry['rule']!r} needs a refusal or a warning")
    elif (expect == "kept") != (entry["rule"] == "keep"):
        problems.append("rule 'keep' goes with expect 'kept'")
    problems += checks_problems(entry["checks"])
    if "words" in entry:
        problems += words_problems(entry["words"])
    if "since" in entry:
        problems += since_problems(entry["since"])
    if "more" in entry and not is_plain_text(entry):
        problems += more_problems(entry["more"], mark)
    if ("auto" in entry or "labelled" in entry) and not is_plain_text(entry):
        problems.append("only a plain text's entry has auto or labelled")
    if "password" in entry or "plain" in entry:
        problems += password_problems(entry)
    if "pseudonymise" in entry:
        problems += pseudonymise_problems(entry)
    elif takes_stand_in(entry):
        problems.append("an entry with a typed text mark says what Pseudonymise writes, in 'pseudonymise'")
    return problems


def is_plain_text(entry: dict) -> bool:
    return isinstance(entry["fixture"], str) and entry["fixture"].endswith(".txt")


def place_of(source: str, mark: object) -> tuple[int, int] | None:
    """The UTF-8 bytes of `source` a text entry's mark `{ find, nth }` is over; None when it is not there, or not so written."""
    if not (isinstance(mark, dict) and isinstance(mark.get("find"), str) and mark["find"] and isinstance(mark.get("nth"), int) and mark["nth"] >= 1):
        return None
    at = -1
    for _ in range(mark["nth"]):
        at = source.find(mark["find"], at + 1)
        if at == -1:
            return None
    start = len(source[:at].encode())
    return start, start + len(mark["find"].encode())


def text_problems(entry: dict) -> list[str]:
    """A plain text's entry says where a mark is by the letters it is over, as no point is on it
    (docs/designs/text-documents.md, section 8), and its checks what each hidden range becomes."""
    path = ROOT / entry["fixture"]
    if not path.is_file():
        return []
    source, mark, more = path.read_bytes().decode("utf-8"), entry["mark"], entry.get("more", [])
    problems = []
    if "auto" in entry:
        if entry["auto"] is not True or mark is not None or "more" in entry:
            problems.append("auto must be true, with nothing marked")
    elif not (isinstance(mark, dict) and set(mark) == {"find", "nth"} and place_of(source, mark)):
        problems.append("a text's mark must be { find, nth }, a place that is in the text")
    if not (isinstance(more, list) and all(isinstance(each, dict) and set(each) == {"find", "nth", "markType"} and place_of(source, each)
                                           and each["markType"] in MARK_TYPES for each in more)) or more == [] and "more" in entry:
        problems.append("a text's more must be a list of { find, nth, markType }, each a place that is in the text")
    if entry["expect"] != "clean":
        problems.append("a text entry expects 'clean'")
    if problems:
        return problems
    marks = [place_of(source, each) for each in [mark, *more] if each is not None]
    redacted = exact_ranges(entry["checks"], path)
    if redacted is None:
        return ["a text's checks are one text-exact, with ranges in the text's bytes, in order and apart, and one text-absent"]
    if not all(any(start <= at[0] and at[1] <= end for start, end in redacted) for at in marks):
        problems.append("a mark of the entry is in no range that Redact writes")
    if "labelled" in entry and exact_ranges(entry["labelled"], path) != redacted:
        problems.append("labelled must hide what checks hides")
    if "pseudonymise" in entry and isinstance(entry["pseudonymise"], dict):
        given = exact_ranges(entry["pseudonymise"].get("checks"), path)
        if given is None:
            problems.append("pseudonymise's checks of a text are those of checks, with its own ranges")
        elif not all(any(start <= at[0] and at[1] <= end for start, end in redacted) for at in given):
            problems.append("Pseudonymise hides something that Redact does not")
    return problems


def exact_ranges(listed: object, path: Path) -> list[tuple[int, int]] | None:
    """The ranges of the one `text-exact` among a text's checks, which has one `text-absent` beside it; None when they are not so."""
    if not (isinstance(listed, list) and all(isinstance(each, dict) for each in listed)
            and sorted(str(each.get("check")) for each in listed) == ["text-absent", "text-exact"]):
        return None
    absent, exact = sorted(listed, key=lambda each: each["check"])
    ranges, values = exact.get("ranges"), absent.get("values")
    if not (isinstance(ranges, list) and ranges and all(isinstance(each, dict) and set(each) == {"at", "put"} and isinstance(each["put"], str)
                                                        and isinstance(each["at"], list) and len(each["at"]) == 2 and all(isinstance(n, int) for n in each["at"])
                                                        for each in ranges)):
        return None
    if not (isinstance(values, list) and values and all(isinstance(value, str) and value for value in values)):
        return None
    source = path.read_bytes()
    try:
        text.expected(source, ranges)
        for each in ranges:
            source[each["at"][0] : each["at"][1]].decode("utf-8")
    except ValueError:
        return None
    return [(each["at"][0], each["at"][1]) for each in ranges]


def refusal_problems(expect: dict, checks: object) -> list[str]:
    problems = []
    if set(expect) != {"refusal", "at"} or REFUSALS.get(expect["refusal"]) != expect["at"]:
        problems.append(f"expect {expect!r} is not a refusal a file reaches, at its stage")
    if checks != []:
        problems.append("a refusal has no checks")
    return problems


def warning_problems(expect: dict, checks: object) -> list[str]:
    problems = []
    if set(expect) != {"warning"} or expect["warning"] not in WARNINGS:
        problems.append(f"expect {expect!r} is not a warning a file reaches on Preview")
    if checks != []:
        problems.append("a warning has no checks")
    return problems


def checks_problems(checks: object) -> list[str]:
    if isinstance(checks, list) and all(isinstance(check, dict) and isinstance(check.get("check"), str) for check in checks):
        return []
    return ["checks must be a list of { check, ... }"]


def kind_problems(entry: dict) -> list[str]:
    """A PDF fixture is judged by checks of PDFs, an image file by checks of image files, and a plain text by checks of texts."""
    judges = "pdf" if entry["fixture"].endswith(".pdf") else "text" if is_plain_text(entry) else "image"
    field = entry.get("pseudonymise")
    listed = [*(entry["checks"] if isinstance(entry["checks"], list) else []),
              *(field["checks"] if isinstance(field, dict) and isinstance(field.get("checks"), list) else [])]
    wrong = [check["check"] for check in listed if isinstance(check, dict) and check.get("check") in CHECKS
             and CHECKS[check["check"]].judges != judges]
    return [f"the checks {wrong} do not judge a {judges} file"] if wrong else []


def is_quad(value: object) -> bool:
    return isinstance(value, list) and len(value) == 4 and all(isinstance(corner, list) and len(corner) == 2
                                                               and all(isinstance(v, (int, float)) for v in corner) for corner in value)


def are_edges(edges: object, letters: int) -> bool:
    """A word's letter edges (T47): one fewer than its letters, each a number greater than the one
    before and between 0 and 1."""
    return (isinstance(edges, list) and letters > 1 and len(edges) == letters - 1
            and all(isinstance(e, (int, float)) and not isinstance(e, bool) for e in edges)
            and all(a < b for a, b in zip([0.0, *edges], [*edges, 1.0])))


def words_problems(words: object) -> list[str]:
    """`words`: { page, picture, words: { text, quad, line, edges? }[] }[], a 1-based page and a
    picture's index on it, each quad four corners in the picture's own pixels."""
    if not isinstance(words, list) or not words:
        return ["words must be a list of { page, picture, words }"]
    problems = []
    for each in words:
        if not (isinstance(each, dict) and set(each) == {"page", "picture", "words"} and isinstance(each["page"], int) and each["page"] >= 1
                and isinstance(each["picture"], int) and each["picture"] >= 0 and isinstance(each["words"], list)):
            problems.append("words must be a list of { page, picture, words }")
            continue
        if not all(isinstance(word, dict) and set(word) - {"edges"} == {"text", "quad", "line"} and isinstance(word["text"], str) and word["text"]
                   and is_quad(word["quad"]) and isinstance(word["line"], int) and ("edges" not in word or are_edges(word["edges"], len(word["text"])))
                   for word in each["words"]):
            problems.append(f"a word on page {each['page']} is not {{ text, quad, line, edges? }}")
    return problems


def since_problems(since: object) -> list[str]:
    if isinstance(since, dict) and set(since) == {"redact", "pseudonymise"} and all(
            isinstance(value, str) and SLICE.fullmatch(value) for value in since.values()):
        return []
    return ["since must be { redact, pseudonymise }, each a slice such as 'S2'"]


def more_problems(more: object, mark: object) -> list[str]:
    if mark is not None and isinstance(more, list) and more and all(
            isinstance(each, dict) and set(each) == {"page", "box"} and isinstance(each["page"], int) and each["page"] >= 1 and is_box(each["box"])
            for each in more):
        return []
    return ["more must be a list of { page, box }, with a 1-based page and four numbers, after a mark"]


def password_problems(entry: dict) -> list[str]:
    """A protected fixture has both its password and the plain file, another PDF fixture."""
    password, plain = entry.get("password"), entry.get("plain")
    if not (isinstance(password, str) and password and isinstance(plain, str) and plain != entry["fixture"]
            and re.fullmatch(r"fixtures/[a-z0-9-]+\.pdf", plain)):
        return ["password and plain go together: the text that opens the fixture, and the PDF it was locked from"]
    return [] if (ROOT / plain).is_file() else [f"{plain} does not exist"]


def source_of(entry: dict) -> str:
    """The file the checker reads as the entry's source: a protected fixture's plain one."""
    return entry.get("plain", entry["fixture"])


def takes_stand_in(entry: dict) -> bool:
    """A text mark of a type other than Redacted on a value with a letter or a digit, in any script:
    Pseudonymise writes a stand-in for it, as for what Auto finds; every other mark is removed in both modes."""
    mark = entry["mark"]
    if "auto" in entry:
        return True
    return (isinstance(mark, dict) and ("select" in mark or "drag" in mark or "find" in mark) and entry["markType"] != "Redacted"
            and isinstance(entry["value"], str) and re.search(r"[^\W_]", entry["value"]) is not None)


def pseudonymise_problems(entry: dict) -> list[str]:
    field = entry["pseudonymise"]
    if not takes_stand_in(entry):
        return ["only an entry with a typed text mark has 'pseudonymise'"]
    if not (isinstance(field, dict) and set(field) == {"expect", "checks"}):
        return ["pseudonymise must be { expect, checks }"]
    expect = field["expect"]
    problems = checks_problems(field["checks"])
    if isinstance(expect, dict) and "warning" in expect:
        problems += warning_problems(expect, field["checks"])
    elif isinstance(expect, dict):
        problems += refusal_problems(expect, field["checks"])
    elif expect != "clean":
        problems.append("pseudonymise's expect must be 'clean', a refusal or a warning")
    # The text pass that deletes too much is the same in both modes (slice S1's leak list row).
    if entry["expect"] == {"warning": "extra-text-removed"} and expect != entry["expect"]:
        problems.append("a file Redact writes with a warning for removing more text than was marked is warned of the same way in Pseudonymise")
    return problems


def test_ids_are_unique():
    ids = [entry["id"] for entry in VECTORS]
    assert sorted(ids) == sorted(set(ids)), "an id is listed twice"


@pytest.mark.parametrize("entry", VECTORS, ids=[entry["id"] for entry in VECTORS])
def test_entry(entry: dict, tmp_path: Path):
    assert malformed(entry) == []
    output = read_as_the_app_holds_it(entry, tmp_path)
    judged(source_of(entry), entry["expect"], entry["checks"], output)
    if "pseudonymise" in entry:
        judged(source_of(entry), entry["pseudonymise"]["expect"], entry["pseudonymise"]["checks"], output)
    if "labelled" in entry:
        judged(source_of(entry), entry["expect"], entry["labelled"], output)


def invisible_layer(words: list[dict]) -> str:
    """A page's words as invisible Helvetica text (render mode 3), each at the bottom-left corner of
    its quad and as tall as it, in a page picture of 0.6 points a pixel drawn over the whole page."""
    shows = []
    for word in words:
        (x, y), height = word["quad"][3], math.dist(word["quad"][0], word["quad"][3])
        size = height * fx.POINTS_A_PIXEL
        shows.append(f"BT 3 Tr /F1 {size:.2f} Tf {x * fx.POINTS_A_PIXEL:.2f} {792 - y * fx.POINTS_A_PIXEL:.2f} Td {fx.literal(word['text'])} Tj ET")
    return "\n".join(shows) + "\n"


def read_as_the_app_holds_it(entry: dict, folder: Path) -> str:
    """The file an export would be if the app removed nothing. For a scan with `words`, that is the
    fixture with those words added as an invisible text layer, as the app's working copy holds them
    once the scan is read; otherwise, a phase 5 scan whose text is another program's layer included,
    the fixture itself."""
    name = source_of(entry).removeprefix("fixtures/")
    # A phase 5 scan arrives with its words as another program's text layer already.
    if "words" not in entry or name not in fx.SCANS:
        return str(ROOT / source_of(entry))
    pages = list(fx.SCANS[name])
    assert fx.scan_pdf(pages) == (ROOT / source_of(entry)).read_bytes(), "make_fixtures.py no longer makes the committed fixture"
    for each in entry["words"]:
        page = pages[each["page"] - 1]
        pages[each["page"] - 1] = dataclasses.replace(page, after=page.after + invisible_layer(each["words"]))
    layered = folder / name
    layered.write_bytes(fx.scan_pdf(pages))
    return str(layered)


def judged(fixture: str, expect: object, checks: list[dict], output: str | None = None):
    """The checks' negative control: each is run with the uncleaned fixture as the input and, as the
    output, `output` (the fixture itself unless given)."""
    if isinstance(expect, dict):
        return
    unknown = [check["check"] for check in checks if check["check"] not in CHECKS]
    assert unknown == [], "checks not in CHECKS"
    leaks = [check for check in checks if CHECKS[check["check"]].sort == "leak"]
    path = str(ROOT / fixture)
    passing = [check["check"] for check in checks if not run({"input": path, "output": output or path, "checks": [check]})]
    if expect == "kept":
        assert leaks == [], "an entry whose value is kept by decision has no leak check"
        assert any(check["check"] == "kept" for check in checks), "an entry whose value is kept has a kept check"
        assert len(passing) == len(checks), "every check passes on the uncleaned fixture, which holds the value"
        return
    assert leaks, "an entry expecting a clean output has a leak check"
    assert [check["check"] for check in leaks if check["check"] in passing and check["check"] != "structure"] == [], \
        "a leak check passes on the uncleaned fixture, so it can't fail"
    assert any(check["check"] not in passing for check in leaks), "no leak check fails on the uncleaned fixture"


def test_phase_7s_entries_and_fixtures_are_what_make_fixtures_writes():
    # Their regions are checked against the drawn pictures only as make_fixtures.py writes them, so
    # neither the entries nor the files may be edited by hand.
    ours = {entry["id"] for entry in fx.leak_entries()}
    assert [entry for entry in VECTORS if entry["id"] in ours] == fx.leak_entries()
    for name, build in fx.PHASE_7.items():
        assert build() == (ROOT / "fixtures" / name).read_bytes(), name


def test_the_plain_texts_and_their_entries_are_what_text_leaks_writes():
    ours = {entry["id"] for entry in text_leaks.entries()}
    assert [entry for entry in VECTORS if entry["id"] in ours or is_plain_text(entry)] == text_leaks.entries()
    for name, data in text_leaks.fixtures().items():
        assert data == (ROOT / "fixtures" / name).read_bytes(), name


def test_a_scans_control_is_judged_on_the_text_layer_the_app_adds(tmp_path: Path):
    # A scan arrives with no text, so `absent` passes on the fixture itself; with the words the app
    # reads added as its invisible layer, every name is found again.
    scan = next(entry for entry in VECTORS if entry["id"] == "ocr-scan-no-mark")
    check = {"input": str(ROOT / scan["fixture"]), "checks": scan["checks"]}
    assert run(check | {"output": str(ROOT / scan["fixture"])}) == []
    assert len(run(check | {"output": read_as_the_app_holds_it(scan, tmp_path)})) == 3 * 2


TYPED = next(entry for entry in VECTORS if entry["id"] == "text-in-marked-content-with-properties")
BOXED = next(entry for entry in VECTORS if entry["mark"] is not None and "box" in entry["mark"])


def test_a_warning_has_a_shape_of_its_own():
    taller = next(entry for entry in VECTORS if entry["id"] == "refused-letters-declared-taller")
    assert malformed(taller) == []
    assert "a warning entry has rule 'warn'" in malformed(taller | {"rule": "refuse"})
    assert "a warning needs a mark" in malformed(taller | {"mark": None, "markType": None})
    assert any("is not a warning a file reaches on Preview" in each for each in malformed(taller | {"expect": {"warning": "text-moved", "at": "preview"}}))
    assert "a warning has no checks" in malformed(taller | {"checks": [{"check": "absent", "values": ["Jane"]}]})
    assert "rule 'warn' needs a refusal or a warning" in malformed(TYPED | {"rule": "warn"})


@pytest.mark.parametrize(("change", "problem"), [
    ({"pseudonymise": None}, "pseudonymise must be { expect, checks }"),
    ({"pseudonymise": {"expect": "clean"}}, "pseudonymise must be { expect, checks }"),
    ({"pseudonymise": {"expect": "kept", "checks": []}}, "pseudonymise's expect must be 'clean', a refusal or a warning"),
    ({"pseudonymise": {"expect": {"refusal": "open-failed", "at": "preview"}, "checks": []}}, "is not a refusal a file reaches, at its stage"),
    ({"pseudonymise": {"expect": {"refusal": "extra-text-removed", "at": "preview"}, "checks": []}}, "is not a refusal a file reaches, at its stage"),
    ({"pseudonymise": {"expect": {"warning": "extra-text-removed"}, "checks": [{"check": "absent"}]}}, "a warning has no checks"),
    ({"pseudonymise": {"expect": {"warning": "apply-failed"}, "checks": []}}, "is not a warning a file reaches on Preview"),
    ({"pseudonymise": {"expect": "clean", "checks": ["absent"]}}, "checks must be a list of { check, ... }"),
    ({"markType": "Redacted"}, "only an entry with a typed text mark has 'pseudonymise'"),
    ({"value": "--"}, "only an entry with a typed text mark has 'pseudonymise'"),
])
def test_pseudonymise_has_a_shape_of_its_own(change: dict, problem: str):
    assert any(problem in each for each in malformed(TYPED | change)), malformed(TYPED | change)


def test_pseudonymise_is_needed_on_a_typed_text_mark_and_optional_on_others():
    assert malformed(TYPED) == [] and malformed(BOXED) == []
    without = {key: value for key, value in TYPED.items() if key != "pseudonymise"}
    assert malformed(without) == ["an entry with a typed text mark says what Pseudonymise writes, in 'pseudonymise'"]
    assert malformed(BOXED | {"pseudonymise": TYPED["pseudonymise"]}) == ["only an entry with a typed text mark has 'pseudonymise'"]
    taller = next(entry for entry in VECTORS if entry["id"] == "refused-letters-declared-taller")
    assert malformed(taller | {"pseudonymise": {"expect": "clean", "checks": []}}) == [
        "a file Redact writes with a warning for removing more text than was marked is warned of the same way in Pseudonymise"]


def test_pseudonymise_checks_have_the_negative_control_of_checks():
    # An order check for text the uncleaned fixture already holds passes there, so it can't fail.
    holds = {"check": "order", "page": 1, "standIn": "Tagged", "places": [{"before": "", "after": " 4400 1111"}]}
    absent = next(check for check in TYPED["pseudonymise"]["checks"] if check["check"] == "absent")
    with pytest.raises(AssertionError, match="a leak check passes on the uncleaned fixture"):
        judged(TYPED["fixture"], "clean", [absent, holds])
    with pytest.raises(AssertionError, match="checks not in CHECKS"):
        judged(TYPED["fixture"], "clean", [{"check": "stand-ins"}])


TEXT = next(entry for entry in VECTORS if entry["id"] == "text-overlap-redacted-part")
EXACT, ABSENT = TEXT["checks"]


def with_ranges(ranges: object) -> dict:
    return {"checks": [EXACT | {"ranges": ranges}, ABSENT]}


@pytest.mark.parametrize(("change", "problem"), [
    ({"mark": {"page": 1, "box": [0, 0, 1, 1]}}, "a text's mark must be { find, nth }, a place that is in the text"),
    ({"mark": {"find": "Rajesh Sharma", "nth": 2}}, "a text's mark must be { find, nth }, a place that is in the text"),
    ({"mark": {"find": "", "nth": 1}}, "a text's mark must be { find, nth }, a place that is in the text"),
    ({"mark": None, "markType": None}, "a text's mark must be { find, nth }, a place that is in the text"),
    ({"more": [{"page": 1, "box": [0, 0, 1, 1]}]}, "a text's more must be a list of { find, nth, markType }"),
    ({"more": [{"find": "Meera", "nth": 1, "markType": "Person"}]}, "a text's more must be a list of { find, nth, markType }"),
    ({"more": [{"find": "Delhi", "nth": 1, "markType": "Town"}]}, "a text's more must be a list of { find, nth, markType }"),
    ({"more": []}, "a text's more must be a list of { find, nth, markType }"),
    ({"expect": "kept", "rule": "keep"}, "a text entry expects 'clean'"),
    ({"checks": [ABSENT]}, "a text's checks are one text-exact"),
    ({"checks": [EXACT]}, "a text's checks are one text-exact"),
    ({"checks": [EXACT, {"check": "absent", "values": ["Rajesh"]}]}, "do not judge a text file"),
    (with_ranges([]), "a text's checks are one text-exact"),
    (with_ranges([{"at": [3, 99], "put": ""}]), "a text's checks are one text-exact"),
    (with_ranges([{"at": [9, 16], "put": ""}, {"at": [3, 10], "put": ""}]), "a text's checks are one text-exact"),
    (with_ranges([{"at": [3, 9], "put": "[REDACTED]"}]), "a mark of the entry is in no range that Redact writes"),
    ({"pseudonymise": {"expect": "clean", "checks": [EXACT | {"ranges": [{"at": [0, 16], "put": "PERSON_1"}]}, ABSENT]}}, "Pseudonymise hides something that Redact does not"),
    ({"pseudonymise": {"expect": "clean", "checks": [EXACT]}}, "pseudonymise's checks of a text are those of checks"),
])
def test_a_text_entry_has_a_shape_of_its_own(change: dict, problem: str):
    assert malformed(TEXT) == []
    assert any(problem in each for each in malformed(TEXT | change)), malformed(TEXT | change)


def test_a_text_entrys_ranges_never_cut_a_character():
    accents = next(entry for entry in VECTORS if entry["id"] == "text-accents")
    exact, absent = accents["checks"]
    [first, *rest] = exact["ranges"]
    cut = exact | {"ranges": [first | {"at": [first["at"][0], first["at"][0] + 4]}, *rest]}
    assert any("a text's checks are one text-exact" in each for each in malformed(accents | {"checks": [cut, absent]}))
