"""What a model must offer to be measured by this harness.

To add a model, write one file `harness/adapters/<name>.py` with a function

    def load(**options) -> Adapter

and run the harness with `--adapter <name>`. The adapter turns text into spans
with scores. Everything else is the harness's job and is the same for every
model: reading the page text, cutting it into windows at line ends, mapping the
model's labels to our types, sweeping thresholds, and scoring against the
plants.
"""

from __future__ import annotations

import dataclasses
from typing import Protocol

# The kinds the harness scores (harness/kinds.py). An adapter maps each to the labels it uses for it.
from .kinds import KINDS  # noqa: E402

TYPES = tuple(KINDS)


@dataclasses.dataclass(frozen=True)
class Span:
    start: int  # character offset in the text given, inclusive
    end: int  # exclusive
    label: str  # the model's own label
    score: float  # 0 to 1


class Adapter(Protocol):
    name: str
    """Names the run folder, with the options that change results (for example "gliner2-pii-w12")."""

    labels: dict[str, list[str]]
    """Our kind (a key of TYPES) -> the model's labels that count as that kind. A type the model has no label for is
    left out. For an open-label model these are also the labels given to the model."""

    description: dict
    """What a reader needs to repeat the run: model revision, file hashes, library versions, device,
    precision, options."""

    def count_tokens(self, text: str) -> int:
        """Tokens the model's tokenizer makes of `text` alone, for cutting windows."""
        ...

    def prompt_tokens(self) -> int:
        """Tokens the model spends on its labels and special tokens before any text."""
        ...

    def predict(self, texts: list[str], threshold: float) -> list[list[Span]]:
        """The spans the model returns for each text at this threshold, decoded the way the model's
        own library decodes them (its own overlap rule included). Offsets are into the text given."""
        ...
