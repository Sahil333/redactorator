# B4: the TypeScript the product would need around the ONNX graph

Read from the installed `gliner2` 2.2.0 source (paths are under
`.venv/lib/python3.12/site-packages/gliner2/`). The graph is the one in
`export/gliner_onnx.py`: everything below sits outside it. No TypeScript was
written. **Every size is a guess**, in lines of TypeScript without tests;
"easy" and "hard" are judgements from reading the source, not from building it.

The order is the order of one call to `batch_extract` for an entity schema.

## Before the graph

1. **Make the text end in a sentence mark.** `processor.py`,
   `SchemaTransformer._normalize_text`: empty text becomes `"."`; text not
   ending in `.`, `!` or `?` gets `"."` appended. The extra word's character
   end is clipped to the caller's length (`_transform_record`:
   `min(end, caller_len)`), so a span can end on it without reaching past the
   text. Easy. *Guess: 10 lines.*

2. **Split into words.** `processing/word_splitter.py`,
   `WhitespaceTokenSplitter`: one Python regex, case-insensitive, in this order
   of alternatives: a URL (`https?://…` or `www.…` up to whitespace); an email
   (`[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}`); an `@handle`; a run of word
   characters joined by `-` or `_` (word characters = Python's Unicode `\w`
   plus every combining mark, category `M*`, plus ZWNJ and ZWJ); otherwise any
   single non-space character. Each word is lower-cased (Python
   `str.lower()`) and keeps its start and end offsets into the original text.
   Hard in the details: Python's `\w` (Unicode letters, digits incl. all
   `Nd`, underscore) is not JavaScript's `\w`; it needs `/[\p{L}\p{N}\p{M}_‌‍]/u`
   or similar and a check that the two agree on Devanagari, Tamil and Kannada
   text and on digits like `²`; lower-casing must not change offsets (the
   library lower-cases the token only, never the text; `"İ".lower()` grows).
   Offsets must be in UTF-16 code units for the app but Python counts code
   points: every offset needs converting at the boundary. *Guess: 60 lines,
   plus a parity test against Python on the synthetic set.*

3. **Build the prompt.** `processor.py`, `_process_entities` and
   `_transform_schema`: for an entity schema the token list is
   `( [P] entities ( [E] label1 [E] label2 … ) )`, labels in the order given;
   label descriptions add ` [DESCRIPTION] label: text` to the prompt word
   (we use none). Then `_format_input_with_mapping`: schema tokens, `[SEP_TEXT]`,
   then the text words. There is **no `[CLS]` and no `[SEP]`**. A label like
   `street_address` is one "token" here and is tokenized whole. Easy.
   *Guess: 30 lines.*

4. **Tokenize each token alone.** `_format_input_with_mapping` calls
   `tokenizer.tokenize(token)` per prompt token and per word, never on the
   whole text. The tokenizer is mDeBERTa-v3's SentencePiece Unigram
   (`tokenizer.json`, 250,101 pieces, no byte fallback): normalizer = replace
   runs of whitespace and `\n\r\t` with a space, NFC, strip right;
   pre-tokenizer = Metaspace `▁`, prepend always; then Unigram Viterbi. So
   `")"` becomes `▁`, `)` and `"o'connell"` becomes `▁ o ' c onnell`. The ten
   added tokens are matched whole: `[SEP_STRUCT]` 250102, `[SEP_TEXT]` 250103,
   `[P]` 250104, `[C]` 250105, `[E]` 250106, `[R]` 250107, `[L]` 250108,
   `[EXAMPLE]` 250109, `[OUTPUT]` 250110, `[DESCRIPTION]` 250111; `[PAD]` 0,
   `[UNK]` 3. Hard: either a Unigram tokenizer must be written (Viterbi over a
   16 MB vocabulary file, which must also be shipped or trimmed) or a library
   adopted (Transformers.js has one; it is a new dependency and its Unigram
   and Metaspace handling would need a parity test against Python). A word
   that tokenizes to nothing keeps a placeholder position (the library logs a
   warning). Per-word tokenizing makes a cache by word worthwhile, as the
   library does. *Guess: 150 to 250 lines written by us, or about 30 lines of
   glue plus a dependency; either way a parity test over every word of the
   synthetic set.*

5. **Build the index tensors.** `_format_input_with_mapping` and
   `_pad_batch`: `input_ids`; `attention_mask`; `word_index` = position of
   each text word's first subword (pooling is `first`, `config.json`
   `token_pooling`); `prompt_index` = position of `[P]`; `label_index` =
   positions of the `[E]` tokens (only the marker slots, never a special
   token that appears inside a label's text); `word_count`; `span_widths` =
   `0..max_width-1`. Batches pad ids with 0 and indices with 0. Easy once 3
   and 4 exist. *Guess: 50 lines.*

6. **Windows.** The library's own long-text helper (`inference/chunking.py`,
   `split_text_into_chunks`) cuts at 384 words with 64 overlapping; the harness
   instead cuts at line ends under a token budget (`harness/windows.py`). The
   product would use the app's reading order and lines; the prompt costs 39
   tokens for 9 labels and 184 for the 42 trained labels, and is paid again in
   every window. A text word must never be cut inside its subwords. Medium:
   the rules are ours to choose, which is the hard part. *Guess: 80 lines.*

## The graph

7. **Run the graph.** ONNX Runtime Web with int64 inputs (`BigInt64Array`),
   one session per file, inputs above, outputs `span_logits` and
   `count_logits`. Easy. *Guess: 40 lines.*

## After the graph

8. **The count gate.** `inference/runtime.py`,
   `_compute_direct_span_logits_batched` and `_extract_span_result`:
   `argmax(count_logits)`; if it is 0, the row has no entities at all,
   whatever the span scores. Easy but easy to forget. *Guess: 5 lines.*

9. **Sigmoid and threshold.** `_extract_span_result` takes
   `sigmoid(span_logits)`; `_find_spans` keeps every `(start word, width)` with
   probability `>=` the threshold (per-label thresholds from the schema
   metadata override it; we set none), skipping `-inf` cells. Easy.
   *Guess: 20 lines.*

10. **Back to characters.** `_find_spans`: `char_start = start_map[start]`,
    `char_end = end_map[start + width]`; the returned text is
    `text[char_start:char_end].strip()` and a span whose stripped text is
    empty is dropped, but the offsets are **not** moved by the strip. Easy,
    apart from the code-point to UTF-16 conversion in step 2. *Guess: 20 lines.*

11. **Overlap removal, per label.** `inference/candidate_decoder.py`,
    `finalize_spans` with `overlap_policy=None` (the span architecture's
    default, `runtime.py` `_resolved_overlap_policy`): sort by confidence,
    descending (Python's stable sort keeps the `(start, width)` scan order on
    ties), keep a span unless it overlaps one already kept, in characters.
    This is per label only: the same text can come back as `person` and as
    `full_name`. Deciding between labels is ours (the harness maps labels to
    our kinds). Easy; the tie order must match. *Guess: 25 lines.*

12. **Merging across windows.** The library's `merge_chunk_results`
    (`inference/chunking.py`) maps chunk offsets back to the document, then per
    label resolves overlaps with the **`disallow`** policy (weighted interval
    scheduling: the non-overlapping set with the largest total score,
    `inference/overlap.py`, `resolve_overlaps`), not the greedy rule of step 11.
    If the product keeps overlapping windows it needs this or a rule of its own;
    if windows do not overlap, only the offset shift. Medium. *Guess: 60 lines.*

## Total

Steps 1 to 12: roughly 550 to 650 lines of our own TypeScript if we write the
tokenizer, or 350 to 450 with a tokenizer library (a guess). The two parts
that carry the risk are the word splitter (Python Unicode regex semantics and
offsets) and the Unigram tokenizer; both need a test that runs the Python
library and the TypeScript side over the same texts and compares words, ids
and offsets exactly. Shipping also needs `tokenizer.json` (16 MB) or a
trimmed vocabulary.
