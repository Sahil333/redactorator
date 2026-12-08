"""GLiNER2-PII through the authors' own `gliner2` library (PyTorch).

    load(labels="small" | "trained42" | "untrained" | "full" | "trained42org", max_width=8, device="cpu" | "mps", batch_size=8)
    load(org=<ORG_VARIANTS key>, ...)   # follow-up: the 42 trained labels + an organisation variant

Everything between the text and the scored spans is the library's: its word splitter, its
tokenizer, its encoder, its span head and its decoding with its own per-label overlap rule
(`overlap_policy=None`, the confidence-first greedy rule the library uses for span models).
This file only loads the model, counts tokens through the library's own record builder, and
turns the library's result dicts into `Span`s.

Two library paths give the same spans and both are the library's:
- `predict(texts, threshold)` calls `GLiNER2.batch_extract`.
- `predict_thresholds(texts, thresholds)` runs the encoder once per batch with the library's
  `encode_tokens` and hands the states to `batch_extract(hidden_states=...)` for each
  threshold: the path the library offers to serving engines that already ran the encoder.
  The decoding at each threshold is still the library's. `adapters/gliner2_pii_check.py`
  checks on a sample that both paths give the same spans and scores.

`max_width` above 8: the span head's weights do not depend on the width (`SpanMarkerV0`
projects start and end tokens; the width only shapes the enumeration of candidate spans), so
the checkpoint's `config.json` is loaded, `span_head.max_width` is changed in memory, and the
weights are loaded with the library's strict `load_state_dict`: a weight that depended on the
width would fail to load. No file on disk changes. The model never saw spans longer than 8
words in training.

A "word" here is a token of the library's word splitter: a run of letters or digits (joined by
`-` or `_`), an email, a URL, or any single other character. So "Dayton, OH 45402" is four
words, not three.
"""

from __future__ import annotations

import hashlib
import os
from importlib.metadata import version
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

import torch  # noqa: E402

from ..adapter import Span  # noqa: E402

REVISION = "1cb4166094dc58fa8d836429f060d6c95f62b495"
MODEL_DIR = Path("~/redactorator-data/phase-6/models/gliner2-pii").expanduser() / REVISION
MODEL_FILES = ("config.json", "encoder_config/config.json", "tokenizer.json", "tokenizer_config.json", "model.safetensors")
SAFETENSORS_SHA256 = "0280f6f39f6012da50b6640bad438d9b7e763a1b0102094115d1b710c4dd79b6"

# The 42 labels the model was trained on (the model card, README.md beside the weights), by our
# kind (harness/kinds.py).
TRAINED = {
    "person": ["person", "full_name", "first_name", "middle_name", "last_name"],
    "date-of-birth": ["date_of_birth"],
    "email": ["email"],
    "phone": ["phone_number"],
    "address": ["address", "street_address", "city", "state_or_region", "postal_code", "country"],
    "government-or-tax-id": ["government_id", "national_id_number", "tax_id", "tax_number"],
    "passport": ["passport_number"],
    "licence": ["drivers_license_number", "license_number"],
    "bank-account": ["bank_account", "account_number", "iban"],
    "bank-routing": ["routing_number"],
    "payment-card": ["payment_card", "card_number", "card_expiry", "card_cvv"],
    "account-id": ["username", "account_id", "sensitive_account_id"],
    "ip-address": ["ip_address"],
    "credential": ["password", "secret", "api_key", "access_token", "recovery_code"],
    "date": ["sensitive_date", "document_date", "expiration_date", "transaction_date"],
}
# Labels the model was not trained on, for the kinds that have no trained label. Plain wordings,
# lower case like the trained labels, chosen once and not tuned.
UNTRAINED = {
    "organisation": ["organization", "company"],
    "designation": ["job title"],
    "relative-name": ["relative name"],
    "amount": ["money amount"],
    "gender": ["gender"],
    "nationality": ["nationality"],
    "status": ["status"],
    "relationship": ["relationship"],
    "reference-number": ["reference number"],
}
SMALL = {
    "person": ["person", "full_name"],
    "address": ["address", "street_address", "city", "postal_code"],
    "date-of-birth": ["date_of_birth"],
    "organisation": ["organization", "company"],
}
# What the owner decided to ship (8 December 2026): always the 42 trained labels and the custom
# labels we ship, asked together. Here the custom labels are the two bare organisation names.
TRAINED42ORG = {**TRAINED, "organisation": UNTRAINED["organisation"]}
LABEL_SETS = {"small": SMALL, "trained42": TRAINED, "untrained": UNTRAINED, "full": {**TRAINED, **UNTRAINED}, "trained42org": TRAINED42ORG}
assert sum(len(group) for group in TRAINED.values()) == 42

# Follow-up round (fixed 8 December 2026, before any follow-up score was seen).
# The 42 trained labels in the same order as TRAINED (order changes the prompt), with the owner's
# identifier groups as kinds of their own: tax id, government id, bank account without IBAN.
TRAINED_SPLIT = {}
for _kind, _labels in TRAINED.items():
    if _kind == "government-or-tax-id":
        TRAINED_SPLIT["government-id"] = ["government_id", "national_id_number"]
        TRAINED_SPLIT["tax-id"] = ["tax_id", "tax_number"]
    elif _kind == "bank-account":
        TRAINED_SPLIT["bank-account"] = ["bank_account", "account_number"]
        TRAINED_SPLIT["iban"] = ["iban"]
    else:
        TRAINED_SPLIT[_kind] = _labels
assert [l for g in TRAINED_SPLIT.values() for l in g] == [l for g in TRAINED.values() for l in g]

# The organisation label variants: label -> description (None: the bare label). Always asked
# together with the 42 trained labels, after them.
ORG_DESCRIPTION = "the name of a company, business, bank, firm, government department or other institution, not a person's name"
COMPANY_DESCRIPTION = "the name of a company, business, firm or bank, not a person's name"
ACCOUNTANT_DESCRIPTION = (
    "the name of an employer, client business, bank, accounting or law firm, trust, or government body "
    "as printed on a tax form, payslip, bank statement or payroll register; not a person's name and not an address"
)
INSTITUTION_DESCRIPTION = "a named business, employer, bank, partnership, society, trust or government department or office; never a person's name"
ORG_VARIANTS: dict[str, dict[str, str | None]] = {
    "none": {},
    "org": {"organization": None},
    "company": {"company": None},
    "orgco": {"organization": None, "company": None},
    "org-desc": {"organization": ORG_DESCRIPTION},
    "company-desc": {"company": COMPANY_DESCRIPTION},
    "orgname-acct": {"organization name": ACCOUNTANT_DESCRIPTION},
    "institution": {"business or institution": INSTITUTION_DESCRIPTION},
}
UNTRAINED_LABELS = frozenset(label for group in UNTRAINED.values() for label in group) | {label for variant in ORG_VARIANTS.values() for label in variant}


def label_config(labels: str, org: str | None) -> tuple[dict, list[str], dict, str]:
    """(kind -> labels, the label list in prompt order, label -> description, run name part)."""
    if org is None:
        if labels not in LABEL_SETS:
            raise ValueError(f"labels must be one of {sorted(LABEL_SETS)}")
        kinds, descriptions, part = LABEL_SETS[labels], {}, labels
    else:
        if org not in ORG_VARIANTS:
            raise ValueError(f"org must be one of {sorted(ORG_VARIANTS)}")
        variant = ORG_VARIANTS[org]
        kinds = {**TRAINED_SPLIT, **({"organisation": list(variant)} if variant else {})}
        descriptions = {label: text for label, text in variant.items() if text}
        part = f"t42-{org}"
    return kinds, [label for group in kinds.values() for label in group], descriptions, part


def entity_spec(label_list: list[str], descriptions: dict):
    """What `Schema.entities` takes: the bare list, or a dict that gives some labels a description."""
    if not descriptions:
        return list(label_list)
    return {label: ({"description": descriptions[label]} if label in descriptions else {}) for label in label_list}

def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 22), b""):
            digest.update(block)
    return digest.hexdigest()


class Gliner2Pii:
    def __init__(self, labels: str = "trained42", max_width: int = 8, device: str = "cpu", batch_size: int = 8, model_dir: str | None = None, org: str | None = None):
        from gliner2 import GLiNER2

        self.labels, self.label_list, self.descriptions, name_part = label_config(labels, org)
        self.batch_size = int(batch_size)
        self.max_width = int(max_width)
        self.model_dir = Path(model_dir).expanduser() if model_dir else MODEL_DIR
        part = self.model_dir / "model.safetensors.part"
        if part.exists():
            raise RuntimeError(f"{part} exists: the model download has not finished")

        config = GLiNER2.config_class.from_pretrained(str(self.model_dir / "config.json"))
        self.trained_max_width = config.max_width
        if self.max_width != config.max_width:
            config.span_head = {**config.span_head, "max_width": self.max_width}
            config.max_width = self.max_width
        self.model = GLiNER2.from_pretrained(str(self.model_dir), config=config)
        self.model.eval()
        self.device = torch.device(device)
        self.model.to(self.device)
        if self.model.max_width != self.max_width or self.model.span_rep.span_rep_layer.max_width != self.max_width:
            raise RuntimeError("max_width did not reach the span head")
        self.schema = self.model.create_schema().entities(entity_spec(self.label_list, self.descriptions))
        self._prompt = self._record("x", self.schema).text_word_first_positions[0]
        # Text tokens do not depend on the labels (each word is tokenized alone), so counting uses a
        # one-label schema, which is faster to build than one with 52 labels.
        self._count_schema = self.model.create_schema().entities(["x"])
        self._count_prompt = self._record("x", self._count_schema).text_word_first_positions[0]

        name = f"gliner2-pii-{name_part}" + (f"-w{self.max_width}" if self.max_width != 8 else "")
        self.name = name
        self.description = {
            "model": "fastino/gliner2-privacy-filter-PII-multi",
            "revision": REVISION,
            "model_dir": str(self.model_dir),
            "library": "gliner2 (authors' library), PyTorch",
            "versions": {pkg: version(pkg) for pkg in ("gliner2", "torch", "transformers", "tokenizers")},
            "device": str(self.device),
            "dtype": str(next(self.model.parameters()).dtype),
            "labels": self.labels,
            "label_set": name_part,
            "descriptions": self.descriptions,
            "untrained_labels": [label for label in self.label_list if label in UNTRAINED_LABELS],
            "max_width_words": self.max_width,
            "max_width_trained": self.trained_max_width,
            "max_width_change": None
            if self.max_width == self.trained_max_width
            else f"config.json loaded with GLiNER2.config_class.from_pretrained; span_head.max_width and max_width set to {self.max_width} in memory; weights loaded by the library's strict load_state_dict",
            "overlap_policy": "library default for span models (None: confidence-first greedy, per label)",
            "batch_size": self.batch_size,
            "prompt_tokens": self._prompt,
        }

    def hash_files(self) -> dict:
        hashes = {name: _sha256(self.model_dir / name) for name in MODEL_FILES}
        if hashes["model.safetensors"] != SAFETENSORS_SHA256:
            raise RuntimeError("model.safetensors does not have the pinned SHA-256")
        return hashes

    # Tokens ---------------------------------------------------------------------------------

    def _record(self, text: str, schema):
        return self.model.processor.transform_record(text, schema)

    def prompt_tokens(self) -> int:
        """Every token before the first text token: the labels, their markers and the separators."""
        return self._prompt

    def count_tokens(self, text: str) -> int:
        """Tokens after the prompt, exactly as the encoder gets them: the library lower-cases each
        word, tokenizes it alone, and appends "." to a text that does not end in . ! or ?."""
        return len(self._record(text, self._count_schema).input_ids) - self._count_prompt

    # Prediction -----------------------------------------------------------------------------

    @staticmethod
    def _spans(result: dict) -> list[Span]:
        out = []
        for label, items in result.get("entities", {}).items():
            for item in items or []:
                out.append(Span(int(item["start"]), int(item["end"]), label, float(item["confidence"])))
        return sorted(out, key=lambda span: (span.start, span.end, span.label))

    def predict(self, texts: list[str], threshold: float) -> list[list[Span]]:
        results = self.model.batch_extract(
            texts, self.schema, batch_size=self.batch_size, threshold=threshold, include_confidence=True, include_spans=True
        )
        return [self._spans(result) for result in results]

    @torch.inference_mode()
    def predict_thresholds(self, texts: list[str], thresholds: list[float]) -> dict[float, list[list[Span]]]:
        from gliner2.training.trainer import ExtractorCollator

        model = self.model
        model.processor.change_mode(is_training=False)
        schema_dicts, _ = model._build_schema_dicts_and_metadata([self.schema] * len(texts))
        collator = ExtractorCollator(model.processor, is_training=False, architecture=model.architecture)
        out: dict[float, list[list[Span]]] = {threshold: [] for threshold in thresholds}
        for start in range(0, len(texts), self.batch_size):
            chunk = texts[start : start + self.batch_size]
            batch = collator(list(zip(chunk, schema_dicts[start : start + self.batch_size]))).to(self.device)
            states = model.encode_tokens(batch)
            lengths = batch.attention_mask.sum(dim=-1).tolist()
            rows = [states[index, :length] for index, length in enumerate(lengths)]
            for threshold in thresholds:
                results = model.batch_extract(chunk, self.schema, threshold=threshold, include_confidence=True, include_spans=True, hidden_states=rows)
                out[threshold] += [self._spans(result) for result in results]
        return out


def load(**options) -> Gliner2Pii:
    return Gliner2Pii(**options)
