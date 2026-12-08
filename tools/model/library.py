"""What export.py and reference.py share: the labels, the graph's inputs and outputs, and the
`gliner2` library's own preparation of a text for the graph. Needs the `export` group.

The graph takes, all int64 (every axis is dynamic):
  input_ids      [batch, tokens]  the tokens' ids, padded with 0
  attention_mask [batch, tokens]  1 on real tokens
  word_index     [batch, words]   the position of each word's first token, padded with 0
  word_count     [batch]          words per row
  label_index    [batch, labels]  the position of each [E] marker
  prompt_index   [batch]          the position of the [P] marker
  span_widths    [widths]         0 .. MAX_WIDTH - 1
and gives, as float32:
  span_logits    [batch, labels, words, widths]  -inf where start + width >= word_count
  count_logits   [batch, 20]                     argmax 0: the library returns no entity
"""

import os

# The library reads the authors' folder only; it must never fetch or report anything.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

from pathlib import Path  # noqa: E402

import numpy as np  # noqa: E402

from datafolder import WEIGHTS  # noqa: E402

# The labels the app asks, in the order it asks them, which changes the prompt: those the model
# was trained on, in the spike's order, then `company` (docs/designs/model-stage.md, TP 3 and 4).
LABELS = [
    "person", "full_name", "first_name", "middle_name", "last_name",
    "date_of_birth",
    "email",
    "phone_number",
    "address", "street_address", "city", "state_or_region", "postal_code", "country",
    "government_id", "national_id_number", "tax_id", "tax_number",
    "passport_number",
    "drivers_license_number", "license_number",
    "bank_account", "account_number", "iban",
    "routing_number",
    "payment_card", "card_number", "card_expiry", "card_cvv",
    "username", "account_id", "sensitive_account_id",
    "ip_address",
    "password", "secret", "api_key", "access_token", "recovery_code",
    "sensitive_date", "document_date", "expiration_date", "transaction_date",
    "company",
]
MAX_WIDTH = 8  # the longest span in words, as the model was trained
INPUTS = ("input_ids", "attention_mask", "word_index", "word_count", "label_index", "prompt_index", "span_widths")
OUTPUTS = ("span_logits", "count_logits")


def load_processor():
    """The library's preparation of a text, built as `GLiNER2.from_pretrained` builds it, without
    the weights."""
    from gliner2.configuration import ExtractorConfig
    from gliner2.models.base import load_extractor_tokenizer
    from gliner2.processor import SchemaTransformer

    config = ExtractorConfig.from_pretrained(str(WEIGHTS / "config.json"))
    return SchemaTransformer(tokenizer=load_extractor_tokenizer(str(WEIGHTS)), token_pooling=config.token_pooling)


def entity_schema(labels: list[str]):
    from gliner2 import Schema

    return Schema().entities(labels)


def collate(processor, texts: list[str], labels: list[str]):
    """The library's own batch for `texts`, each asked `labels`."""
    from gliner2.training.trainer import ExtractorCollator

    processor.change_mode(is_training=False)
    schema = entity_schema(labels)
    return ExtractorCollator(processor, is_training=False, architecture="span")([(text, schema) for text in texts])


def graph_feed(batch) -> dict[str, np.ndarray]:
    """The graph's inputs, read off the library's batch. Each row must ask one entity task, and
    every row the same labels."""
    rows = range(len(batch))
    for row in rows:
        if batch.task_types[row] != ["entities"]:
            raise ValueError(f"row {row} asks {batch.task_types[row]}; the graph runs one entity task: "
                             "collate with an entity schema only")
    markers = [batch.schema_special_indices[row][0] for row in rows]
    if len({len(marker) for marker in markers}) != 1:
        raise ValueError("every row of a batch must ask the same labels: collate each label list on its own")

    def int64(values) -> np.ndarray:
        return np.ascontiguousarray(np.asarray(values, dtype=np.int64))

    return {
        "input_ids": int64(batch.input_ids.numpy()),
        "attention_mask": int64(batch.attention_mask.numpy()),
        "word_index": int64(batch.text_word_indices.numpy()),
        "word_count": int64(batch.text_word_counts),
        "label_index": int64([marker[1:] for marker in markers]),
        "prompt_index": int64([marker[0] for marker in markers]),
        "span_widths": np.arange(MAX_WIDTH, dtype=np.int64),
    }


def onnx_runner(path: Path):
    """A function from the graph's inputs to (span_logits, count_logits), on Python ONNX Runtime's
    CPU provider."""
    import onnxruntime

    session = onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"])

    def run(feed: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
        span_logits, count_logits = session.run(list(OUTPUTS), feed)
        return span_logits, count_logits

    return run
