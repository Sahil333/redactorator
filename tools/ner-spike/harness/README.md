# The harness

Measures a named-entity model on the synthetic set: the page text of each document, cut into
windows, run at thresholds 0.1 to 0.9, scored against the plants. Everything it writes goes to
the data folder (`REDACTORATOR_DATA`, default `~/redactorator-data/phase-6/`), never to the
repository. Run every command from `tools/ner-spike`.

## Files

| File | What it does |
|---|---|
| `adapter.py` | The contract a model meets (`load(**options)` gives an adapter with `labels`, `count_tokens`, `prompt_tokens`, `predict`). |
| `kinds.py` | Our kinds (person, address, tax id, organisation, amount, ...), the plant types each counts for, and the identifier types the app's pattern packs already find. |
| `windows.py` | Cuts every page into windows of whole lines under a token budget, once, for every run. |
| `run.py` | Runs one adapter over the windows at every threshold, writes `predictions.jsonl` and `run.json`, then scores. |
| `score.py` | `scores.json` and `tables.md` for one run. Its docstring defines row, true row, recall, precision and the rest. |
| `report.py` | Tables across the label sets: the headline, every other type, the cost of more labels, width 12, timing. |
| `time_labels.py` | Time per window for each label set, on CPU and MPS. Run when the machine is quiet. |
| `carry.py` | Compares runs over windows with 0, 3 and 10 lines carried from the page before. |
| `selftest.py` | Seven small documents for testing the harness in a scratch data folder. |
| `adapters/gliner2_pii.py` | GLiNER2-PII through the authors' `gliner2` library. |
| `adapters/gliner2_pii_check.py` | Checks for that adapter: its two library paths agree, batch size and CPU against MPS change no span, width 12 loads every weight. |

## GLiNER2-PII on the set

```
# 1. Windows, cut once, sized for the largest label set (52 labels, 211 prompt tokens).
uv run python -m harness.windows --adapter gliner2_pii --option labels=full
# 2. Checks on 40 windows of the set (about 5 minutes).
uv run python -m harness.adapters.gliner2_pii_check --windows gliner2-pii-full-b512
# 3. The runs. Each writes runs/<name>/ and prints the headline curve.
for set in small trained42 untrained full; do
  uv run python -m harness.run --option labels=$set --option device=mps --windows gliner2-pii-full-b512
done
uv run python -m harness.run --option labels=trained42 --option max_width=12 --option device=mps --windows gliner2-pii-full-b512
# 4. Across the runs: runs/report-gliner2-pii.md
uv run python -m harness.report
# 5. When the machine is quiet: runs/timing/
uv run python -m harness.time_labels --windows gliner2-pii-full-b512 --sample 20 --repeats 5
uv run python -m harness.report
```

Pages read with carried lines (the product reads the last lines of page N in front of page N+1):

```
uv run python -m harness.windows --adapter gliner2_pii --option labels=full --carry-lines 3
uv run python -m harness.windows --adapter gliner2_pii --option labels=full --carry-lines 10
uv run python -m harness.run --option labels=full --option device=mps --windows gliner2-pii-full-b512-carry3 --name gliner2-pii-full-carry3
uv run python -m harness.run --option labels=full --option device=mps --windows gliner2-pii-full-b512-carry10 --name gliner2-pii-full-carry10
uv run python -m harness.carry --runs gliner2-pii-full gliner2-pii-full-carry3 gliner2-pii-full-carry10
```

The label sets (`adapters/gliner2_pii.py`): `small` (person, full_name, address, street_address,
city, postal_code, date_of_birth, organization, company), `trained42` (the 42 labels of the model
card), `untrained` (organization, company, job title, relative name, money amount, gender,
nationality, status, relationship, reference number), `full` (both). Trained and untrained
labels are reported in separate tables.

## Choices, and why

- **Budget: 512 tokens per window, prompt included.** The encoder (mDeBERTa-v3-base) has
  `max_position_embeddings` 512; it uses relative positions only, so the library does not stop a
  longer input, but 512 is the length it was trained to. The library's own long-text helper
  (`extract_long`) splits at 384 *words* with 64 overlap; a word there is any letter-digit run or
  single punctuation mark, and tax forms run to well over one token per word, so 384 words can
  pass 512 tokens. We count tokens instead, with the library's own record builder, exactly as the
  encoder gets them.
- **Same windows for every label set**, cut for the `full` prompt (211 tokens, 301 text tokens a
  window). `report.py` says how many more text tokens a smaller prompt could have had.
- **Overlap of at most 64 text tokens** of whole lines, as the library's helper; each window owns
  half of the shared lines, and a span is kept only from the window that owns its first character
  (`windows.py`). No span is merged or rescored.
- **Thresholds.** One encoder pass per window, then the library's own `batch_extract` with those
  encoder states at each threshold (`predict_thresholds`). The check shows it gives the same spans
  and scores as calling `batch_extract` per threshold. The decoding and its per-label overlap rule
  are the library's.
- **Width 12.** The span head's weights do not depend on the width, so the checkpoint's config is
  loaded, `max_width` set to 12 in memory, and the weights loaded with the library's strict
  `load_state_dict`; no file changes. The model was trained at 8.
- **Device.** MPS: the check found the same spans as CPU at every threshold, scores within
  3e-5 on the self-test windows. Run the check on the set's windows before the runs.

## Another model

Write `adapters/<name>.py` with `load(**options)` returning an object with:

- `name`: names the run folder; include the options that change results.
- `labels`: our kind (a key of `kinds.KINDS`) -> the model's labels for it.
- `description`: model, revision, versions, device, dtype; put the labels it was not trained on in
  `description["untrained_labels"]`.
- `count_tokens(text)` and `prompt_tokens()`: so windows fit.
- `predict(texts, threshold)` -> one list of `Span(start, end, label, score)` per text, decoded by
  the model's own code. Optionally `predict_thresholds(texts, thresholds)` -> {threshold: lists},
  and `hash_files()` -> {file: sha256}.

Then `uv run python -m harness.windows --adapter <name> ...` (or reuse a windows file if it has
the same tokenizer) and `uv run python -m harness.run --adapter <name> --windows <windows>`.
Nothing model-specific lives outside its adapter.

## Testing the harness

```
export REDACTORATOR_DATA=/private/tmp/<scratch>/data
uv run python -m harness.selftest
```

then the commands above against that folder. `selftest.py` refuses to write into the real data
folder.
