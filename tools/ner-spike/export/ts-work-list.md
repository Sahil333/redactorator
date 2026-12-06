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

---

# Part 2: matching the library in our own TypeScript (entity extraction only)

Added on the owner's decision that the product owns pre- and post-processing in
TypeScript on plain ONNX Runtime Web.

## The code read

`gliner2` **2.2.0**, the wheel `gliner2-2.2.0-py3-none-any.whl` from PyPI
(`uv.lock`: sha256 `649ec00350a2c337640ac980d5dd1b5a44402aaa59cdca9a4619b11f13d9d803`,
uploaded 2026-11-20), installed by uv into `tools/ner-spike/.venv`. A wheel
carries no git commit, so the code is identified by its dist-info:
`gliner2-2.2.0.dist-info/RECORD` sha256
`7cb466b2358fddc75e46814f2704dc5d23755552bea316b90856f2da937851be`,
`METADATA` sha256 `26a05cbad0008accc97dda43655e846e350833ef7dd56122a896204e6ee473da`.
The files cited, with their hashes as `RECORD` gives them (sha256, urlsafe base64):

| File | RECORD hash |
| --- | --- |
| `processor.py` | `wPlfJpmDdQEXIFC04Rt-Lzjx2EykeZFSi76a52Km2fA` |
| `processing/word_splitter.py` | `E_U7cBwp2W3DJBy0_rKlZ8ygp44uoIzwhj18OziuiHU` |
| `inference/runtime.py` | `rMUA7-aCCd92IMWBC1_zik1hUeh5kGPgE57GAiAYOmA` |
| `inference/candidate_decoder.py` | `7A-L26zZs0MKLjSoq_UaQKpE2rEyXPuKkMuz3gj0ezA` |
| `inference/overlap.py` | `EIpS5nBd0ufiotgWn5pbTmqdZcygEN1LHFbwcR7S36Q` |
| `inference/chunking.py` | `q5MinB29CuiOA2aITnbT-5VWTgUPmH4gQ3diIVBmoes` |
| `inference/schema.py` | `Y_nxaifUW-zonH9-vfFK-qcVCw6OWAARYe_ksW3iGJg` |
| `layers.py` | `v9Ldf58oAhsPAHAMB0F9OD5RAWfAL3R8fNygXOTFgBc` |
| `models/span/model.py` | `S_3f7-Wfoq-RqEj9fJxxFbx7CIL1ncUcGa0_WB3UzqQ` |
| `models/base.py` | `oA3G-Zu3JFLXB5PonPMr2lFVYcnlZ4RqFKZDlmzS7-I` |
| `training/trainer.py` (`ExtractorCollator`) | `hkDluU19SDmyJu31sAXVu47cf8D4mi8u5RfkGy0s_wo` |

The tokenizer runs in the `tokenizers` package 0.23.3, from `tokenizer.json`
beside the weights (sha256 `f6df10ec…d1bc4b5`, `models/manifest.json`).

Behaviour marked **(seen)** was observed with `export/reference_dump.py` on the
edge-case texts listed under (b); the rest is from reading.

## (a) What an adapter must reproduce

### Word splitting
`processing/word_splitter.py`, `WhitespaceTokenSplitter.__call__`, called from
`processor.py` `_transform_record` with `lower=True`.

- One regex, `re.VERBOSE | re.IGNORECASE`, alternatives tried in order at each
  position: `https?://[^\s]+` or `www\.[^\s]+`; email
  `[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}`; handle `@[a-z0-9_]+`; word
  `W+(?:[-_]W+)*` where `W` = Python `\w` plus every Unicode mark (`M*`) plus
  U+200C and U+200D; else any single `\S`.
- Offsets are code points into the caller's text; the word value is
  `token.lower()`, the text is never lower-cased.
- Python's `str` `\w` is "alphanumeric or underscore" by `str.isalnum()`:
  letters of every category, and digits **including** `No`/`Nl` (`²`, `½`,
  Roman numerals). JavaScript `\w` is ASCII only. The nearest JS class is
  `[\p{L}\p{N}\p{M}_‌‍]` with the `u` flag; it must be checked
  against Python, not assumed.
- `\s` is Python's Unicode whitespace: NBSP, tab and the like split words
  (seen: `Sunita Rao`). U+200B, U+00AD, U+FEFF and control characters are
  **not** whitespace and not word characters, so each becomes a one-character
  word (seen).
- URLs run to the next whitespace, so a trailing comma or full stop is part of
  the URL. An email needs a TLD of 2+ ASCII letters; ASCII-only parts mean
  `josé@x.com` splits into `josé`, `@x`, `.`, `com` (from reading the pattern).
  Under `IGNORECASE`, Python's Unicode case-folding lets `[a-z]` match a few
  non-ASCII letters (Kelvin sign, long s); JS `i` with `u` behaves similarly
  but not identically (not tested).
- Initials split on every dot: `K.V.S.` is six words (seen). Digits joined by
  `-` are one word (`91-98450-12345`), joined by `,` or `.` are several
  (`1,23,456.00` is seven words) (seen).
- A line with no spaces of word characters is one word, however long (seen:
  an 80-letter email-like string is one word of 5+ subwords).
- **Naive port gets wrong:** JS `\w`; UTF-16 offsets instead of code points
  (seen: after an emoji or a mathematical bold letter the UTF-16 offsets run
  ahead, `𝐊𝐮𝐦𝐚𝐫` is 5 code points and 10 UTF-16 units); lower-casing the text
  before splitting; treating U+200B/U+FEFF as space.

### The appended sentence mark and empty text
`processor.py`, `_normalize_text`, `_transform_record`.

- Empty text becomes `"."`; text not ending in `.`, `!`, `?` gets `"."`
  appended. The word for that mark gets start = its position and end clipped to
  the caller's length, so it is zero-width at the end (seen: `""` gives one word
  `.` at 0..0; `"   \t  "` gives `.` at 6..6).
- This word is real input to the encoder and can be the end of a span: a span
  ending on it ends at the text's end. A span made only of it has empty text
  after `.strip()` and is dropped by `_find_spans`.
- Text that ends with `.` gets nothing appended, so `"Rd."` and `"Rd"` give
  the same words and ids; only the last word's end offset differs (1 character
  in the first, clipped to 0 width in the second).
- **Naive port gets wrong:** forgetting the mark (every score moves);
  appending it after trailing whitespace without clipping.

### Prompt and label layout
`processor.py`, `_process_entities`, `_transform_schema`, `_format_input_with_mapping`.

- Tokens: `(`, `[P]`, `entities`, `(`, then `[E]`, label for each label in the
  order given, then `)`, `)`, then `[SEP_TEXT]`, then the words. No `[CLS]`,
  no `[SEP]`, no `[SEP_STRUCT]` for a single schema. Labels are **not**
  lower-cased. With label descriptions the third token becomes
  `entities [DESCRIPTION] label: text …` (we use none).
- Routing: the `[P]` position and the `[E]` positions are taken by slot
  (`schema_marker_orig_indices`: index 1, then 4, 6, … of the schema tokens),
  not by token id, so a label whose text contains `[E]` adds a `[E]` id to the
  sequence but not a label (seen: `name [E] x` gives 3 label positions for 3
  labels). A label that contains a special token still changes the encoding.
- Prompt cost: 39 tokens for the 9 small labels, 184 for the 42 trained.
- **Naive port gets wrong:** adding `[CLS]`/`[SEP]` (HF tokenizers add them by
  default when encoding a string); finding labels by searching for id 250106.

### The tokenizer and its normalisation
`processor.py`, `_format_input_with_mapping` calls `tokenizer.tokenize(token)`
once per prompt token and once per word, never on whole text.

- `tokenizer.json`: normalizer = Replace(`\s{2,}|[\n\r\t]` → space), **NFC**,
  Strip(right); pre-tokenizer = Metaspace `▁`, prepend always, split;
  model = Unigram, 250,101 pieces, no byte fallback, `[UNK]` = 3. Ten added
  special tokens 250102 to 250111 (listed in part 1, step 4), matched whole.
- Because the word is lower-cased first, the tokenizer sees lower case.
- Because of "prepend always", every word starts with `▁` or a piece starting
  with `▁`; often the first piece is a bare `▁` (id 260), e.g. `,` → `▁`,`,`;
  `shankar` → `▁`,`s`,`hankar` (seen). With first-subword pooling the word's
  vector is then the encoder output at that bare `▁`.
- NFC, not NFKC: ligatures `ﬁ`, `ﬃ`, mathematical letters, U+FFFD, ZWJ inside a
  Devanagari word and U+200B/U+FEFF become `[UNK]` (seen). NFD input
  (`René`) is composed before tokenizing and gives the same ids as NFC
  input, while the word offsets differ by the extra code points (seen).
- A word that tokenizes to nothing gets a placeholder position equal to the
  next subword position, with a warning (`_format_input_with_mapping`); I found
  no text that triggers it: Metaspace prepend always gives at least `▁`.
- **Naive port gets wrong:** tokenizing the whole text (different pieces at
  word joins); NFKC; skipping the per-word `▁`; a different Unigram tie-break
  in Viterbi (must match the `tokenizers` crate).

### Index tensors and span enumeration and width
`processor.py` `_pad_batch`; `layers.py` `SpanMarkerV0.score_queries`;
`models/span/model.py` `compute_span_scores_batched`.

- Word vector = encoder output at the word's first subword. Spans are every
  (start word, width) with width 0 to `max_width - 1` (config: 8) and
  start + width < word count. Width is counted in the splitter's words, so
  `Dayton, OH 45402.` is 5 words.
- Score logit = `q · W2 relu(W1s·relu(start_mlp(h_start)) + W1e·relu(end_mlp(h_end)) + b1) + q · b2`;
  invalid cells are `-inf`. This is inside our graph.
- No length limit in the code: `max_len` is `None` in `batch_extract`, the
  encoder has no absolute position embeddings (`position_biased_input:
  false`, relative buckets 256), so a 1,041-token input runs (seen). Memory
  grows with tokens squared. The library does not truncate; how the model
  behaves past the lengths it was trained on is not in the source.

### The count head
`inference/runtime.py`, `_compute_direct_span_logits_batched`,
`_extract_span_result`; `layers.py` `CountLSTM`.

- `count_pred` (MLP, 20 classes) on the `[P]` vector; `pred = argmax`.
- If `pred == 0`, the entity task returns `[]` for every label: no span is
  scored. Otherwise `count_embed(label_vectors, pred)` builds query vectors and
  **only instance 0 is used** for entities (`struct_proj[:1]`), so the value of
  `pred` beyond "non-zero" changes nothing.
- It was 1 on every text I ran, including empty text; I could not make it 0.
- **Naive port gets wrong:** dropping the gate (more spans on texts where the
  library returns none), or using `pred` instances.

### Score and threshold
`runtime.py` `_extract_span_result`, `_extract_entities`, `_find_spans`.

- Probability = `sigmoid(logit)` in float32; a span is kept if
  `prob >= threshold` (per-label threshold from schema metadata if set; we
  set none). The confidence returned is that float32 probability.
- `_extract_entities` slices `scores[0, :, -text_len:]`; with one schema the
  slice is the whole row.
- Characters: `start = start_map[start_word]`, `end = end_map[end_word]`.
  The text returned is `text[start:end].strip()`, but offsets are not moved
  by the strip; a span whose stripped text is empty is dropped.

### Overlap removal
`inference/candidate_decoder.py`, `finalize_spans`, `overlap_policy=None`
(`runtime.py` `_resolved_overlap_policy`: `None` for span models).

- Per label: sort by confidence descending with Python's stable sort (ties keep
  the scan order of `torch.where`: start word ascending, then width
  ascending); keep a span unless it overlaps a kept one in **characters**
  (`a.start < b.end and b.start < a.end`). Zero-width spans cannot overlap.
- Across labels nothing is removed: `person` and `full_name` on the same text
  both come back (seen).
- **Naive port gets wrong:** an unstable sort or a sort on (score, start)
  breaking ties differently; overlap by words instead of characters; removing
  overlaps across labels.

### Long text: splitting and merging
`inference/chunking.py`, `split_text_into_chunks`, `merge_chunk_results`;
`runtime.py` `batch_extract_long`.

- Only used by the `*_long` methods. Words by the same splitter; chunks of 384
  words stepping by 320 (64 overlap); each chunk's text is the original text
  from its first word's start to its last word's end, so it gets its own
  appended `.` (unless it ends in `.`, `!` or `?`). `batch_extract(max_len=384)`
  truncates after splitting, so on a full 384-word chunk the appended `.` is
  the word cut off.
- Merge: offsets shifted back; per label, exact duplicates collapsed to the
  highest score, then overlaps resolved with policy **`disallow`** (the
  default for merging, `normalize_overlap_policy(None, default="disallow")`):
  the non-overlapping set with the largest total score (weighted interval
  scheduling, `overlap.py` `resolve_overlaps`), ties broken by
  (score desc, start, end, index). This differs from the in-chunk greedy rule.
- **Naive port gets wrong:** using greedy for the merge; forgetting that each
  chunk gets its own appended mark.

### `error_policy="fallback"`
`processor.py` `collate_fn_inference` (default `"fallback"`, and
`ExtractorCollator` passes none), `_create_fallback_record`.

- If a record fails to transform, a dummy record replaces it: text tokens
  `["."]`, one dummy entity schema, and no `schema_special_positions`. From
  reading, the fast embedding path (`_extract_embeddings_fast`) then indexes
  `schema_special_indices[i][0]` on an empty list, which looks like it would
  raise for the whole batch rather than give an empty result; not run. I found
  no plain-text input that makes the entity transform fail. A port should
  raise, not substitute.

## (b) What a parity test set must hold

Texts (each as its own window, and some inside longer windows):

- ligatures (`ﬁ`, `ﬂ`, `ﬃ`); characters stored as two UTF-16 units (emoji,
  CJK Extension B such as `𠀀`, mathematical bold letters);
- combining accents, the same name in NFC and in NFD;
- Devanagari, Tamil, Kannada, Telugu, Bengali, Gujarati names and addresses,
  with virama, ZWJ and ZWNJ inside words;
- Indian names in Latin script with dots and initials (`K.V.S.`, `Dr.`,
  `M.G. Rd.`), apostrophes and hyphens (`O'Connell`, `Alvarez-Reyes`);
- identifiers with separators (PAN, IFSC, GSTIN, `+91-98450-12345`,
  `1,23,456.00`, `A/2`), emails, URLs with trailing punctuation, `@handles`,
  non-ASCII emails;
- very long lines (over 512 tokens) and a line with no spaces;
- tabs, NBSP, U+200B, U+00AD, U+FEFF, control characters;
- empty text, one space, one character, one `.`, `?!`, text ending in `.`
  and the same without;
- runs of U+FFFD (the Form 15G page text): every U+FFFD is its own word and a
  `[UNK]`, so such a page makes very many words;
- `²`, `½`, Roman numeral characters (Python `\w` takes them);
- labels with upper case, with a space, with `_`, and one containing `[E]`;
- texts where two spans of one label score the same (ties), and where a
  `person` and a `full_name` span coincide.

Compare at each stage:

| Stage | Compare | Tolerance |
| --- | --- | --- |
| Words | value, start, end (code points; and the UTF-16 offsets the app uses) | exact |
| Subwords | piece strings and ids, per word | exact |
| Index tensors | `input_ids`, `attention_mask`, `word_index`, `word_count`, `label_index`, `prompt_index` | exact |
| Graph outputs | `count_logits` argmax exact; span probabilities | fp32 graph vs PyTorch measured max 3.8e-5 (sample windows); allow 1e-4. fp16 file: measured max 4.7e-3 |
| Spans | (start, end, label) exact; score within the probability tolerance | a span whose score lies within the tolerance of the threshold may differ and must be reported, not counted as a failure |

**Can the exported graphs and the bench inputs serve as the reference?**
Partly. The graph is the reference for the tensor stage: given the same index
tensors, its outputs are the library's to 4e-5 (fp32). `prepare_bench.py`
gives the index tensors and the graph outputs per window, in binary with
`index.json`. It lacks: the text itself, the words and offsets, the subword
strings, and the library's final spans; and its windows are the harness's, not
an edge-case set. So it can test step 7 only.

`export/reference_dump.py` (60 lines) fills the gap: for any JSONL of texts
it writes, per text, the words with code-point and UTF-16 offsets, every
subword with its id, the index tensors, the count logits, the span
probabilities, and the library's final spans with scores. It takes logits from
the fp32 ONNX file (within 4e-5 of PyTorch) and decodes with the library's own
`_extract_sample`. Run once on 20 edge-case texts (the bullets above, except
the label cases) into the scratch folder; the "(seen)" notes in (a) come from
it. A full parity set would add the label cases and the real Indian
documents' page text.

## (c) What we would not port

| Feature | What it is | Why out, or what we lose |
| --- | --- | --- |
| Classification (`classify_text`, `classifications` in a schema) | Label the whole text from a list | Not entity extraction |
| Structured extraction (`json_structures`, `extract_json`, `StructureBuilder`) | Fill fields of a record, with `count` instances | Not entity extraction; it is where the count head's value matters |
| Relation extraction | Pairs of spans with a relation name | Not needed |
| Entity attributes (`AttributeGroup`, `_extract_entities_with_attributes`) | Extra labels attached to each entity | Not needed |
| Boundary architecture ("2.5", `models/boundary/`) | A different head and decoder | Not this checkpoint (`architecture` is span) |
| Training, LoRA, PEFT (`training/`) | Fine-tuning | Python-side work, not the product |
| API client (`api_client.py`, `from_api`) | Fastino's hosted service | Sends text out; forbidden |
| Regex validators (`RegexValidator`) | Drop spans that fail a pattern | Our pattern packs do this; losing it changes nothing we use |
| Label descriptions and few-shot examples (`[DESCRIPTION]`, `[EXAMPLE]`) | Extra prompt text per label | We use none; we would lose the option of describing an untrained label like `organization` |
| Per-label thresholds (`entity_metadata.threshold`) | A threshold per label | Trivial to do ourselves after the graph; no port needed |
| `dtype="str"` entities | Keep only the best span of a label | Not wanted: a page has many names |
| Overlap policies `allow`, `nested`, `longest` | Alternatives to greedy | Not the default; port only greedy (and `disallow` if we merge overlapping windows) |
| Constrained decoding (`classification/decoding`, `joint_ie/`) | Beam and exact decoders for classification and joint IE | Not used by entity extraction |
| Batching options (`num_workers`, `DataLoader`, `sync_collapsed_decode`, `hidden_states`) | Python throughput | The graph takes a batch; the rest is Python plumbing |
| FlashDeBERTa, disentangled flash attention, `compile`, `quantize` (half) | Faster PyTorch | Replaced by ONNX Runtime and our fp16 file |
| `char` word splitter | One token per non-Latin character, for Chinese | Not our languages; the default splitter is what the model was run with here |
| The library's long-text chunker (`extract_long`) | 384-word chunks, `disallow` merge | Out if we window by lines ourselves; we lose nothing if our windows do not overlap |
| `error_policy="fallback"` | Dummy record on failure | Out on purpose: a failure should stop the run |
