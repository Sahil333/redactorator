"""Shared by the harness commands: the data folder, the documents, and loading an adapter by name."""

from __future__ import annotations

import importlib
import json
import os
import sys
from pathlib import Path


def data_dir() -> Path:
    return Path(os.environ.get("REDACTORATOR_DATA", "~/redactorator-data/phase-6")).expanduser()


def parse_options(pairs: list[str]) -> dict:
    """["labels=full", "max_width=12"] -> {"labels": "full", "max_width": 12}."""
    options = {}
    for pair in pairs:
        key, _, value = pair.partition("=")
        options[key] = int(value) if value.lstrip("-").isdigit() else value
    return options


def load_adapter(name: str, options: dict):
    module = importlib.import_module(f"harness.adapters.{name}")
    return module.load(**options)


def load_docs(only: list[str] | None = None) -> list[dict]:
    """Every document that has both a located plant list and page text, sorted by id."""
    data = data_dir()
    docs = []
    for path in sorted((data / "plants").glob("*.located.json")):
        doc_id = path.name.removesuffix(".located.json")
        if only and doc_id not in only:
            continue
        text_path = data / "text" / f"{doc_id}.text.json"
        if not text_path.exists():
            print(f"{doc_id}: no page text; left out", file=sys.stderr)
            continue
        located = json.loads(path.read_text())
        text = json.loads(text_path.read_text())
        if text["sha256"] != located["sha256"]:
            print(f"{doc_id}: page text and plants are of different PDFs; left out", file=sys.stderr)
            continue
        docs.append({"doc_id": doc_id, "located": located, "text": text})
    if not docs:
        sys.exit(f"no located documents in {data}")
    return docs
