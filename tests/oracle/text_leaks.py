"""The plain texts of leak-vectors.json and their entries (docs/designs/text-documents.md, section 8).
make_fixtures.py writes both.

What each output must be is written here by hand, as the piece of the text that goes, which place of
it, and what stands there instead; only the pieces' byte offsets are counted. Every name, number and
address is made up.
"""

from typing import NamedTuple

BYTE_ORDER_MARK = "\ufeff"
ZERO_WIDTH_SPACE = "\u200b"
SOFT_HYPHEN = "\u00ad"
REDACTED = "[REDACTED]"

# A piece of a text: its characters, and which place of them, counted from 1.
Piece = tuple[str, int]


class Leak(NamedTuple):
    name: str
    how_it_leaks: str
    text: str
    # What the user marks first, and its type; None where they mark nothing, and Auto alone finds the values.
    mark: Piece | None
    kind: str | None
    # What goes in each mode, in the text's order, and what stands there instead.
    redact: list[tuple[str, int, str]]
    pseudonymise: list[tuple[str, int, str]]
    # What must not be read in either file.
    values: list[str]
    # What they mark after it, each with its type.
    more: list[tuple[str, int, str]] = []
    # What stands in place of the values of `redact`, in their order, with labels on in Settings; not tried when empty.
    labels: list[str] = []


def everywhere(value: str, places: int, stand_in: str) -> dict:
    """One value that goes at each of its places."""
    return {"redact": [(value, n + 1, REDACTED) for n in range(places)], "pseudonymise": [(value, n + 1, stand_in) for n in range(places)]}


NAME = "Rajesh Sharma"
ADDRESS = f"{NAME}, Delhi"

LEAKS = [
    # Marked by hand: what must come out as it came in, around a hidden value.
    Leak("blank-lines", "Rebuilding a text from its lines loses its blank lines, tabs and trailing spaces",
         f"Dear Sir,\n\n\nNotice u/s 142(1) for {NAME}.   \n\tReply by 12/01/2027.\n\n\nRegards,\nWard 4(2)", (NAME, 1), "Person",
         **everywhere(NAME, 1, "PERSON_1"), values=[NAME], labels=["[PERSON]"]),
    Leak("crlf", "A Windows file's line ends and byte-order mark shift where a value is, or are lost",
         f"{BYTE_ORDER_MARK}Dear {NAME},\r\n\r\nPAN: ABCPS1234F\r\n\r\n\r\nRegards\r\n", (NAME, 1), "Person",
         **everywhere(NAME, 1, "PERSON_1"), values=[NAME]),
    Leak("emoji", "An emoji before a value shifts where it is, when it is counted as two characters",
         f"\U0001F64F Dear {NAME}\U0001F44D\U0001F3FD, \U0001F468\u200d\U0001F469\u200d\U0001F467 \U0001D49C ok \u2705\n", (NAME, 1), "Person",
         **everywhere(NAME, 1, "PERSON_1"), values=[NAME]),
    Leak("accents", "A name written with \u201cé\u201d as one character stays where it is written as two",
         "To Jos\u00e9 Pereira and Jose\u0301 Pereira, cafe\u0301.\n", ("Jos\u00e9 Pereira", 1), "Person",
         [("Jos\u00e9 Pereira", 1, REDACTED), ("Jose\u0301 Pereira", 1, REDACTED)],
         [("Jos\u00e9 Pereira", 1, "PERSON_1"), ("Jose\u0301 Pereira", 1, "PERSON_1")], ["Jose Pereira"]),
    Leak("part-of-word", "Marking a part of a word leaves that part, or takes the rest of the word",
         "Dear Sharmaji, namaste.\n", ("Sharma", 1), "Person", **everywhere("Sharma", 1, "PERSON_1"), values=["Sharma"]),
    Leak("whole-text", "A value that is the whole text has nothing around it to copy",
         NAME, (NAME, 1), "Person", **everywhere(NAME, 1, "PERSON_1"), values=[NAME]),
    Leak("over-a-wrap", "A value where the sheet wraps the line is cut short, or gains a line end",
         "The officer has considered the submissions filed by the assessee for the year, and asks for the ledger of "
         f"{NAME}, {'a' * 90}, {NAME} and the invoices.\n", (NAME, 1), "Person", **everywhere(NAME, 2, "PERSON_1"), values=[NAME]),
    # The rows of section 3's table of overlaps.
    Leak("overlap-address", "Two marks that overlap in part leave what only one of them covers",
         f"To {ADDRESS} today", (NAME, 1), "Person", [(ADDRESS, 1, REDACTED)], [(ADDRESS, 1, "PERSON_1")], ["Rajesh", "Sharma", "Delhi"],
         [("Sharma, Delhi", 1, "Address")], ["[PERSON]"]),
    Leak("overlap-redacted-part", "A part marked Redacted comes back with the name around it",
         f"To {ADDRESS} today", (NAME, 1), "Person", [(NAME, 1, REDACTED)], [("Rajesh ", 1, "PERSON_1"), ("Sharma", 1, REDACTED)], ["Rajesh", "Sharma"],
         [("Sharma", 1, "Redacted")], ["[PERSON]"]),
    Leak("overlap-redacted-whole", "A name marked Redacted as a whole still gets a stand-in, which Restore would bring back",
         f"To {ADDRESS} today", (NAME, 1), "Person", [(NAME, 1, REDACTED)], [(NAME, 1, REDACTED)], [NAME], [(NAME, 1, "Redacted")], [REDACTED]),
    # A stand-in keeps apart from its neighbours, or Restore would read another one.
    Leak("before-a-digit", "A stand-in before a digit reads as another one, PERSON_12",
         "User Rajesh2 signed in.\n", ("Rajesh", 1), "Person", [("Rajesh", 1, REDACTED)], [("Rajesh", 1, "PERSON_1 ")], ["Rajesh"]),
    Leak("after-a-letter", "A stand-in after a letter is not read as one, so the name is not put back",
         "To MrRajesh, by hand.\n", ("Rajesh", 1), "Person", [("Rajesh", 1, REDACTED)], [("Rajesh", 1, " PERSON_1")], ["Rajesh"]),
    Leak("side-by-side", "Two stand-ins that touch are read as neither",
         "Ref RajeshABCPS1234F.\n", ("Rajesh", 1), "Person", [("Rajesh", 1, REDACTED), ("ABCPS1234F", 1, REDACTED)],
         [("Rajesh", 1, "PERSON_1"), ("ABCPS1234F", 1, " PAN_1")], ["Rajesh", "ABCPS1234F"], [("ABCPS1234F", 1, "PAN")]),
    Leak("signs-at-the-ends", "The signs marked with a value are left in one mode and not in the other",
         f"To ({NAME}), by hand.\n", (f"({NAME}),", 1), "Person", [(f"({NAME}),", 1, REDACTED)], [(NAME, 1, "PERSON_1")], [NAME]),
    # Marked once where it is plain, and standing elsewhere as an email breaks it.
    Leak("invisible-inside", "An invisible character inside a name hides it from a search for the name",
         f"{NAME} wrote. Ra{ZERO_WIDTH_SPACE}jesh Shar{SOFT_HYPHEN}ma replied.\n", (NAME, 1), "Person",
         [(NAME, 1, REDACTED), (f"Ra{ZERO_WIDTH_SPACE}jesh Shar{SOFT_HYPHEN}ma", 1, REDACTED)],
         [(NAME, 1, "PERSON_1"), (f"Ra{ZERO_WIDTH_SPACE}jesh Shar{SOFT_HYPHEN}ma", 1, "PERSON_1")], [NAME]),
    Leak("invisible-after", "Leaving out an invisible character glues a name to the next word, where it is not found",
         f"{NAME} wrote. {NAME}{ZERO_WIDTH_SPACE}Director\n", (NAME, 1), "Person", **everywhere(NAME, 2, "PERSON_1"), values=[NAME]),
    Leak("after-an-emoji", "The invisible character that picks an emoji's look glues a name to the emoji, where it is not found",
         f"{NAME} wrote. \u2764\ufe0f{NAME} replied. 1\ufe0f\u20e3{NAME}\n", (NAME, 1), "Person",
         # Restore reads no stand-in right after such a character, so each has a space before it.
         [(NAME, 1, REDACTED), (NAME, 2, REDACTED), (NAME, 3, REDACTED)], [(NAME, 1, "PERSON_1"), (NAME, 2, " PERSON_1"), (NAME, 3, " PERSON_1")], [NAME]),
    Leak("invisible-between", "An invisible character in place of a name's space hides it from a search for the name",
         f"{NAME} wrote. Rajesh{ZERO_WIDTH_SPACE}Sharma replied.\n", (NAME, 1), "Person",
         [(NAME, 1, REDACTED), (f"Rajesh{ZERO_WIDTH_SPACE}Sharma", 1, REDACTED)],
         [(NAME, 1, "PERSON_1"), (f"Rajesh{ZERO_WIDTH_SPACE}Sharma", 1, "PERSON_1")], [NAME]),
    Leak("over-line-ends", "A name an email client wrapped, quoted or not, is not found where it runs over the line end",
         f"{NAME} wrote:\n> We ask Rajesh\n> Sharma for the ledger.\n>> Earlier: Rajesh\n>> Sharma.\nThanks, Rajesh\r\nSharma\n", (NAME, 1), "Person",
         [(NAME, 1, REDACTED), ("Rajesh\n> Sharma", 1, REDACTED), ("Rajesh\n>> Sharma", 1, REDACTED), ("Rajesh\r\nSharma", 1, REDACTED)],
         [(NAME, 1, "PERSON_1"), ("Rajesh\n> Sharma", 1, "PERSON_1"), ("Rajesh\n>> Sharma", 1, "PERSON_1"), ("Rajesh\r\nSharma", 1, "PERSON_1")], [NAME]),
    Leak("quoted-first-line", "A name at the start of a quoted first line stands after marks that belong to no line end",
         f"> {NAME} wrote to us.\n> Regards, {NAME}\n", (NAME, 2), "Person", **everywhere(NAME, 2, "PERSON_1"), values=[NAME]),
    # Marked by nobody: what only Auto finds, which an entry marked by hand would pass without.
    Leak("auto-invisible-inside", "Auto does not find a value that an invisible character cuts in two",
         f"PAN: ABC{ZERO_WIDTH_SPACE}PS1234F\nWrite to rajesh{ZERO_WIDTH_SPACE}sharma@example.com, or to meera@exam{SOFT_HYPHEN}ple.org.\n", None, None,
         [(f"ABC{ZERO_WIDTH_SPACE}PS1234F", 1, REDACTED), (f"rajesh{ZERO_WIDTH_SPACE}sharma@example.com", 1, REDACTED), (f"meera@exam{SOFT_HYPHEN}ple.org", 1, REDACTED)],
         [(f"ABC{ZERO_WIDTH_SPACE}PS1234F", 1, "PAN_1"), (f"rajesh{ZERO_WIDTH_SPACE}sharma@example.com", 1, "EMAIL_1"), (f"meera@exam{SOFT_HYPHEN}ple.org", 1, "EMAIL_2")],
         ["ABCPS1234F", "rajeshsharma@example.com", "meera@example.org"]),
    Leak("auto-invisible-after", "Auto does not find a value that only an invisible character sets apart from the next word",
         f"PAN: ABCPS1234F{ZERO_WIDTH_SPACE}Director\n", None, None, **everywhere("ABCPS1234F", 1, "PAN_1"), values=["ABCPS1234F"]),
]


def fixture(leak: Leak) -> str:
    return f"text-{leak.name}.txt"


def fixtures() -> dict[str, bytes]:
    """The files, by name."""
    return {fixture(leak): leak.text.encode() for leak in LEAKS}


def at_bytes(text: str, piece: str, nth: int) -> list[int]:
    """Where the `nth` place of `piece` is in `text`, in UTF-8 bytes."""
    at = -1
    for _ in range(nth):
        at = text.index(piece, at + 1)
    start = len(text[:at].encode())
    return [start, start + len(piece.encode())]


def checks(leak: Leak, cuts: list[tuple[str, int, str]]) -> list[dict]:
    return [{"check": "text-exact", "ranges": [{"at": at_bytes(leak.text, piece, nth), "put": put} for piece, nth, put in cuts]},
            {"check": "text-absent", "values": leak.values}]


def entry(leak: Leak) -> dict:
    marked = {"value": leak.values[0], "mark": None, "markType": None, "auto": True}
    if leak.mark is not None:
        find, nth = leak.mark
        marked = {"value": find, "mark": {"find": find, "nth": nth}, "markType": leak.kind}
    labels = [(piece, nth, put) for (piece, nth, _), put in zip(leak.redact, leak.labels, strict=False)]
    labelled = {"labelled": checks(leak, labels)} if labels else {}
    more = {"more": [{"find": piece, "nth": n, "markType": kind} for piece, n, kind in leak.more]} if leak.more else {}
    return {"id": f"text-{leak.name}", "spec": "docs/designs/text-documents.md, section 3", "howItLeaks": leak.how_it_leaks, "rule": "rewrite", "kind": None,
            "fixture": f"fixtures/{fixture(leak)}", **marked, **more,
            "expect": "clean", "checks": checks(leak, leak.redact), **labelled, "pseudonymise": {"expect": "clean", "checks": checks(leak, leak.pseudonymise)}}


def entries() -> list[dict]:
    """The entries, as leak-vectors.json holds them."""
    return [entry(leak) for leak in LEAKS]
