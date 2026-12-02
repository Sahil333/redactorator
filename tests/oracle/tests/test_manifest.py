"""The meta-test of leak-vectors.json (docs/designs/pdf-leak-suite.md, Detailed item 30).

Each entry's checks run with its uncleaned fixture as both input and output: what an export would be
if the app removed nothing. Every leak check must then fail, as its negative control, except
`structure`, which may pass where the fixture holds only kept keys, as a guard on what the app writes
(owner, 25 Nov 2026). That each entry passes on the app's output is `tests/e2e/leak-suite.spec.ts`'s job.

An entry whose mark is text of a type other than Redacted, with a letter or digit in its value, also
says what the file written in Pseudonymise must be: `pseudonymise: { expect, checks }`, under the same
rules (docs/designs/pseudonyms-and-restore.md, slice S1). Every other entry is judged by `checks` in
both modes.
"""

import json
import re
from pathlib import Path

import pytest

from oracle.__main__ import CHECKS, run

ROOT = Path(__file__).resolve().parents[3]
VECTORS = json.loads((ROOT / "tests/oracle/leak-vectors.json").read_text())
FIELDS = {"id", "spec", "howItLeaks", "rule", "kind", "fixture", "value", "mark", "markType", "expect", "checks"}
OPTIONAL = {"pseudonymise"}
RULES = {"strip", "flatten", "keep-redact", "rewrite", "refuse", "keep"}
# The refusals a synthetic file reaches, and when (owner, 25 Nov 2026). text-moved, check-failed and
# apply-failed are reached through the fake worker, and mark-lost through edited stored text.
REFUSALS = {"unsupported-form": "add", "prepare-failed": "add", "encrypted": "add", "open-failed": "add",
            "extra-text-removed": "preview", "partly-covered-drawing": "preview",
            "drawing-under-value": "preview", "stand-in-missing": "preview"}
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
    if not (isinstance(entry["fixture"], str) and re.fullmatch(r"fixtures/[a-z0-9-]+\.pdf", entry["fixture"])):
        problems.append("fixture is not a path under fixtures/")
    elif not (ROOT / entry["fixture"]).is_file():
        problems.append(f"{entry['fixture']} does not exist")
    if entry["value"] is not None and not isinstance(entry["value"], str):
        problems.append("value must be text or null")
    if mark is not None and not (isinstance(mark, dict) and isinstance(mark.get("page"), int) and mark["page"] >= 1
                                 and len(mark) == 2 and (is_box(mark.get("select")) or is_box(mark.get("box")))):
        problems.append("mark must be null or { page, select } or { page, box }, with a 1-based page and four numbers")
    if (mark is None) != (entry["markType"] is None) or (entry["markType"] is not None and entry["markType"] not in MARK_TYPES):
        problems.append("markType must be a mark type exactly when there is a mark")
    if isinstance(expect, dict):
        problems += refusal_problems(expect, entry["checks"])
        if entry["rule"] != "refuse":
            problems.append("a refusal entry has rule 'refuse'")
        if expect.get("at") == "preview" and mark is None:
            problems.append("a refusal at Preview needs a mark")
    elif expect not in ("clean", "kept"):
        problems.append("expect must be 'clean', 'kept' or a refusal")
    elif entry["rule"] == "refuse":
        problems.append("rule 'refuse' needs a refusal")
    elif (expect == "kept") != (entry["rule"] == "keep"):
        problems.append("rule 'keep' goes with expect 'kept'")
    problems += checks_problems(entry["checks"])
    if "pseudonymise" in entry:
        problems += pseudonymise_problems(entry)
    elif takes_stand_in(entry):
        problems.append("an entry with a typed text mark says what Pseudonymise writes, in 'pseudonymise'")
    return problems


def refusal_problems(expect: dict, checks: object) -> list[str]:
    problems = []
    if set(expect) != {"refusal", "at"} or REFUSALS.get(expect["refusal"]) != expect["at"]:
        problems.append(f"expect {expect!r} is not a refusal a file reaches, at its stage")
    if checks != []:
        problems.append("a refusal has no checks")
    return problems


def checks_problems(checks: object) -> list[str]:
    if isinstance(checks, list) and all(isinstance(check, dict) and isinstance(check.get("check"), str) for check in checks):
        return []
    return ["checks must be a list of { check, ... }"]


def takes_stand_in(entry: dict) -> bool:
    """A text mark of a type other than Redacted on a value with a letter or a digit, in any script:
    Pseudonymise writes a stand-in for it; every other mark is removed in both modes."""
    mark = entry["mark"]
    return (isinstance(mark, dict) and "select" in mark and entry["markType"] != "Redacted"
            and isinstance(entry["value"], str) and re.search(r"[^\W_]", entry["value"]) is not None)


def pseudonymise_problems(entry: dict) -> list[str]:
    field = entry["pseudonymise"]
    if not takes_stand_in(entry):
        return ["only an entry with a typed text mark has 'pseudonymise'"]
    if not (isinstance(field, dict) and set(field) == {"expect", "checks"}):
        return ["pseudonymise must be { expect, checks }"]
    expect = field["expect"]
    problems = checks_problems(field["checks"])
    if isinstance(expect, dict):
        problems += refusal_problems(expect, field["checks"])
    elif expect != "clean":
        problems.append("pseudonymise's expect must be 'clean' or a refusal")
    # The text pass that deletes too much is the same in both modes (slice S1's leak list row).
    if entry["expect"] == {"refusal": "extra-text-removed", "at": "preview"} and expect != entry["expect"]:
        problems.append("a file Redact refuses for removing more text than was marked is refused the same way in Pseudonymise")
    return problems


def test_ids_are_unique():
    ids = [entry["id"] for entry in VECTORS]
    assert sorted(ids) == sorted(set(ids)), "an id is listed twice"


@pytest.mark.parametrize("entry", VECTORS, ids=[entry["id"] for entry in VECTORS])
def test_entry(entry: dict):
    assert malformed(entry) == []
    judged(entry["fixture"], entry["expect"], entry["checks"])
    if "pseudonymise" in entry:
        judged(entry["fixture"], entry["pseudonymise"]["expect"], entry["pseudonymise"]["checks"])


def judged(fixture: str, expect: object, checks: list[dict]):
    """The checks' negative control: each is run on the uncleaned fixture."""
    if isinstance(expect, dict):
        return
    unknown = [check["check"] for check in checks if check["check"] not in CHECKS]
    assert unknown == [], "checks not in CHECKS"
    leaks = [check for check in checks if CHECKS[check["check"]].sort == "leak"]
    path = str(ROOT / fixture)
    passing = [check["check"] for check in checks if not run({"input": path, "output": path, "checks": [check]})]
    if expect == "kept":
        assert leaks == [], "an entry whose value is kept by decision has no leak check"
        assert any(check["check"] == "kept" for check in checks), "an entry whose value is kept has a kept check"
        assert len(passing) == len(checks), "every check passes on the uncleaned fixture, which holds the value"
        return
    assert leaks, "an entry expecting a clean output has a leak check"
    assert [check["check"] for check in leaks if check["check"] in passing and check["check"] != "structure"] == [], \
        "a leak check passes on the uncleaned fixture, so it can't fail"
    assert any(check["check"] not in passing for check in leaks), "no leak check fails on the uncleaned fixture"


TYPED = next(entry for entry in VECTORS if entry["id"] == "text-in-marked-content-with-properties")
BOXED = next(entry for entry in VECTORS if entry["mark"] is not None and "box" in entry["mark"])


@pytest.mark.parametrize(("change", "problem"), [
    ({"pseudonymise": None}, "pseudonymise must be { expect, checks }"),
    ({"pseudonymise": {"expect": "clean"}}, "pseudonymise must be { expect, checks }"),
    ({"pseudonymise": {"expect": "kept", "checks": []}}, "pseudonymise's expect must be 'clean' or a refusal"),
    ({"pseudonymise": {"expect": {"refusal": "encrypted", "at": "preview"}, "checks": []}}, "is not a refusal a file reaches, at its stage"),
    ({"pseudonymise": {"expect": {"refusal": "extra-text-removed", "at": "preview"}, "checks": [{"check": "absent"}]}}, "a refusal has no checks"),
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
        "a file Redact refuses for removing more text than was marked is refused the same way in Pseudonymise"]


def test_pseudonymise_checks_have_the_negative_control_of_checks():
    # An order check for text the uncleaned fixture already holds passes there, so it can't fail.
    holds = {"check": "order", "page": 1, "standIn": "Tagged", "places": [{"before": "", "after": " 4400 1111"}]}
    absent = next(check for check in TYPED["pseudonymise"]["checks"] if check["check"] == "absent")
    with pytest.raises(AssertionError, match="a leak check passes on the uncleaned fixture"):
        judged(TYPED["fixture"], "clean", [absent, holds])
    with pytest.raises(AssertionError, match="checks not in CHECKS"):
        judged(TYPED["fixture"], "clean", [{"check": "stand-ins"}])
