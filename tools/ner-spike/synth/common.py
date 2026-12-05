"""What every document generator shares: where files go, the plant list, and a
deterministic save.

A generator makes one PDF in `filled/` and one plant list in `plants/`. A plant
is one printed string at one place: the generator knows it exactly, because it
put it there. `locate.py` then finds each plant in the page text the app would
read and writes the ground truth. Nothing here reads a PDF.

Run from `tools/ner-spike`:  uv run python -m synth.build --help
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
import os
import random
from pathlib import Path

GENERATOR_VERSION = "1"
DEFAULT_SEED = 20261205

REPO = Path(__file__).resolve().parents[3]
SPIKE = Path(__file__).resolve().parents[1]

# The types a plant may have. Every made-up value a generator prints is planted (the owner's
# scope of 5 December 2026: measure more kinds than four).
#
# A type of dataset/ground-truth.schema.json goes into the truth file: "person", "address",
# "date-of-birth", "email", "phone", "payment-card", "government-id", "financial-account", "url",
# and the identifier types ("us-ssn", "in-pan", ...).
#
# A kind the schema has no type for goes into the side file beside the truth file:
SIDE_KINDS = (
    "organisation",  # needs org_kind
    "date",  # any date that is not a date of birth; role says which (joining, issue, period, transaction, tax-year, ...)
    "amount",  # money
    "designation",  # job title, occupation, capacity ("Partner", "Proprietor")
    "gender",
    "nationality",  # nationality or citizenship
    "status",  # residential, marital or filing status, kind of entity ("Individual", "HUF")
    "relationship",  # a printed relationship ("Spouse", "Son", "Father")
    "reference-number",  # an identifier with no schema type; role says which (employee-number, cin, ...)
)
ORG_KINDS = ("employer-or-client", "bank", "public-body")
HEADLINE_TYPES = ("person", "address", "date-of-birth", "organisation")


def _schema_types() -> frozenset[str]:
    defs = json.loads((REPO / "dataset" / "ground-truth.schema.json").read_text())["$defs"]
    return frozenset(entry["const"] for name in ("generalType", "identifierType") for entry in defs[name]["oneOf"])


SCHEMA_TYPES = _schema_types()


def data_dir() -> Path:
    return Path(os.environ.get("REDACTORATOR_DATA", "~/redactorator-data/phase-6")).expanduser()


def rng_for(seed: int, *names: str) -> random.Random:
    """A random source that depends only on the seed and the names given, so one
    document's values do not change when another document is added."""
    digest = hashlib.sha256("/".join([str(seed), *names]).encode()).digest()
    return random.Random(int.from_bytes(digest[:8], "big"))


@dataclasses.dataclass
class Plant:
    type: str  # a type of the ground-truth schema, or one of SIDE_KINDS
    value: str  # the string exactly as printed
    page: int  # zero-based
    slot: str  # the field or slot it went into, for a person reading the list
    link_id: str  # shared by every spelling and part of one person, address or organisation
    origin: str | None = None  # persons: the name-origin group
    role: str | None = None  # for example employee, employer, preparer, father
    org_kind: str | None = None  # organisations: one of ORG_KINDS
    rect: tuple[float, float, float, float] | None = None  # where it was put, in page points, when known
    spaced: bool = False  # printed one character to a box, so the page text may read it with gaps


class Doc:
    """One synthetic document being made."""

    def __init__(self, doc_id: str, kind: str, country: str, *, variant: str, source: str, licence: str, seed: int):
        if country not in ("US", "IN"):
            raise ValueError(country)
        self.doc_id = doc_id
        self.kind = kind
        self.country = country
        self.variant = variant
        self.source = source
        self.licence = licence
        self.seed = seed
        self.plants: list[Plant] = []

    @property
    def pdf_path(self) -> Path:
        return data_dir() / "filled" / f"{self.doc_id}.pdf"

    @property
    def plants_path(self) -> Path:
        return data_dir() / "plants" / f"{self.doc_id}.plants.json"

    def plant(self, type: str, value: str, page: int, slot: str, link_id: str, **tags) -> str:
        """Record one printed string. Returns the value, so a call can sit where the value is used."""
        value = " ".join(str(value).split())
        if not value:
            raise ValueError(f"{self.doc_id}: empty plant in slot {slot}")
        if type not in SCHEMA_TYPES and type not in SIDE_KINDS:
            raise ValueError(f"{self.doc_id}: {type!r} is neither a ground-truth schema type nor one of {SIDE_KINDS}")
        if type == "organisation" and tags.get("org_kind") not in ORG_KINDS:
            raise ValueError(f"{self.doc_id}: organisation {value!r} needs org_kind, one of {ORG_KINDS}")
        if type == "person" and not tags.get("origin"):
            raise ValueError(f"{self.doc_id}: person {value!r} needs an origin tag")
        self.plants.append(Plant(type=type, value=value, page=page, slot=slot, link_id=link_id, **tags))
        return value

    def save_plants(self) -> None:
        self.plants_path.parent.mkdir(parents=True, exist_ok=True)
        body = {
            "doc_id": self.doc_id,
            "kind": self.kind,
            "country": self.country,
            "variant": self.variant,
            "source": self.source,
            "licence": self.licence,
            "seed": self.seed,
            "generator_version": GENERATOR_VERSION,
            "split": "development",
            "pdf": self.pdf_path.name,
            "plants": [dataclasses.asdict(plant) for plant in self.plants],
        }
        self.plants_path.write_text(json.dumps(body, indent=1, ensure_ascii=False) + "\n")


def save_pdf(document, path: Path) -> None:
    """Save a PyMuPDF document so that the same content gives the same bytes: no
    dates, no producer, no random file identifier."""
    document.set_metadata({})
    try:
        document.del_xml_metadata()
    except Exception:
        pass
    trailer = document.pdf_trailer()
    if "/ID" in trailer:
        document.xref_set_key(-1, "ID", "null")
    path.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(path), garbage=3, deflate=True, no_new_id=True)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()
