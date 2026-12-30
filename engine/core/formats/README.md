# Stored formats

## Overview

Encoders and parsers for the JSON files that the app keeps in the user's
browser or folder across app versions:

- a project's record, `project-4.json`, and an earlier build's `project.json`,
  read only to take it over;
- a version's `version.json` and `pseudonymised.json`;
- each document's text;
- each document's images;
- each document's findings review and the record of its last run, for each
  stage;
- each page's stored words, what OCR read there, and the mark that an engine
  is being loaded;
- a project's table of stand-ins, `stand-ins.json`;
- a waiting file's `entry.json`;
- the app's `settings.json`.

Each file carries a `format` name and a `version`, and is checked as a whole
when it is read. [`../stored`](../stored/README.md) uses this folder to read and
write project folders.

## Interface

- `project.ts`
  - `StoredFileProblem`: `"damaged" | "newer"`, the reason a stored file could
    not be used. It is shown to the user.
  - `parseProject4(text)` and `project4Json(project, reader)`: format
    `redactorator-project`, version 4, the project's record
    (docs/designs/phased-workbench.md, section 10): `{ project, reader }`,
    `Project4`, the reader tag it was last written with. Every field of section
    10's shapes is read and written: a
    document's `visible`, `draft`, `versions` and `lastVersion`, a mark's
    `source`, `reach`, `merged`, `plain`, `merge`, `edged`, `asks` and `removed`, a document's `oneValues`, a removed file's `lastVersion`, and the
    project's `takenFrom`. The released build drops `merge`, `plain`, `edged`,
    `asks`, `removed` and `oneValues`; what they shape is in marks it reads (`tests/e2e/earlier-release.spec.ts`). A field it does not know is dropped; one it knows and
    can't read makes the file `"damaged"`. It holds no review or download state,
    and a hidden value's list is `documents`, with no `from`.
  - `parseProject(text)`: format `redactorator-project`, versions 1 to 3, as
    earlier builds write `project.json`, taken over in memory (`Project3`): a
    document with marks, or in review or approved, is a first draft with an
    empty start; `approved` says whether one was approved. Nothing writes this
    format any more. A document's `ocr: "pending"` is read
    when present; a file without it, of any version, has every document
    joined. The project's `held`, its removed files `{ sha256, id }`, is read
    when present and not empty, and a hidden value's `from` may be absent: a
    file without `held` has none (docs/designs/ocr-and-images.md, T40, T43).
    A text document carries `format: "text"`, which earlier builds call damaged.
    A document made from an image file carries its `format`, `png`, `jpeg` or
    `webp`; a document without it is a PDF, and one with any other value makes
    the file `"damaged"` (T38). A hidden value carries `documents`, the ids of
    the documents that hide it (`HiddenValue.hiddenBy` in the model), and
    still `from`, for earlier builds (docs/designs/phased-workbench.md,
    slice 1).
  - `parseTexts(text, pages)` and `textsJson(texts, readerTag, removed,
    pictures?)`: format `redactorator-text`, version 2, `{ readerTag, removed,
    pages, pictures? }`, each page `{ chars, boxes, ocrWords? }`, the quads of
    `ocrWords` kept to a hundredth of a point as boxes are, and a word's letter
    `edges` (T47) as read; and a text document's page also `{ wraps, quotes,
    gaps, looks, size }`, all five or none (docs/designs/text-documents.md, section 4).
    `parseTexts`
    returns `StoredTexts`, `{ pages, readerTag?, removed?, pictures? }`;
    version 1, with neither tag nor kinds, is still read, to migrate marks
    from it. A file without pictures or OCR ranges, of either version, has
    none (docs/designs/ocr-and-images.md, "Shapes decided here").
  - `parseImages(text, pages)` and `imagesJson(images)`: format
    `redactorator-images`, version 1.
  - `parseSettings(text)` and `settingsJson(settings)`: format
    `redactorator-settings`, version 1. `auto` and `kinds` are read with their
    defaults when absent, as in a file written before phase 6, and `ocr`,
    `"on"`, when absent, as in one written before phase 7.
  - `versioned`, `oneOf` and `parseProfile`, which `findings.ts` shares.
- `ocr.ts` (docs/designs/ocr-and-images.md, T18)
  - `parseOcrPage(text)` and `ocrPageJson(page)`: format
    `redactorator-ocr-page`, version 1, `OcrPage`: `{ stamp?, outcome, words }`,
    the outcome `"none"`, `{ progress: 1 | 2 }`, `"read"` or `{ failed: code }`,
    each word `{ text, quad, line, score, unplaced? }`. It holds the words read.
    A damaged or newer file reads as undefined, as a page with no file.
  - `parseLoading(text)` and `loadingJson(attempt)`: format
    `redactorator-ocr-loading`, version 1, `{ attempt: 1 | 2 }`.
  - `isFinal(outcome)`: all but `progress`; `withUnplaced(page, unplaced)`:
    the page with exactly those words marked as left out of the layer.
- `versions.ts` (docs/designs/phased-workbench.md, section 8)
  - `versionJson(facts)` and `parseVersionFacts(text)`: format
    `redactorator-version`, version 1, `VersionFacts`: the version's number,
    time, reader tag, build, appearance, pages' sizes, marks, visible places,
    kept-visible keys, removed kinds, the check's warnings, the runs of this
    and earlier versions, and the pages not read. It holds marked text.
  - `pseudonymisedJson(facts)`: format
    `redactorator-pseudonymised`, version 1, `PseudonymisedFacts`: the file's
    name, size, hash, build, warnings and the stand-ins it writes;
    `parsePseudonymisedFacts(text)` reads it, for the warnings a later
    download shows again.
  - Each parser returns undefined for a file it can't use.
- `findings.ts` (docs/designs/auto-mode.md, Technical Plan, section 5)
  - `parseHits(text)` and `hitsJson(stored)`: format `redactorator-hits`,
    version 1, `{ run, notSearched, hits }` (`StoredHits`). It holds the found
    values' text.
  - `parseState(text)` and `stateJson(state)`: format
    `redactorator-findings-state`, version 1, `FindingsState`: `{ kind:
    "open", run, changes }`, the user's changes by finding key (`ticked`,
    `type`, and `moves`, each `{ edge, adds }` or `{ edge, removes }`, and `joins`, which earlier builds wrote and
    this one settles as the review opens and never writes; `gone`, set on a value that is out of the review whole, wherever a run finds it later; and
    `unticked`, the places unticked alone, by where they stand; `removed`, the places taken away with a
    row removed, each with that row's key; `reach`, "here" for a row that does not spread; `more` is read and kept,
    and nothing fills it), or
    `{ kind: "dropped", reason }`, `"reader-changed"` or `"text-changed"`
    (`DroppedReason`). A change holding `candidate` or `edge`, as an older
    build wrote it, makes the file one this build cannot read.
  - `parseRun(text)` and `runJson(record)`: format `redactorator-run`,
    version 1, a `RunRecord`. It holds no value from the document.
  - Each parser returns undefined for a file it can't use, damaged or newer:
    such a file is left alone.
- `modelFindings.ts` (docs/designs/model-stage.md, Technical Plan, section 8)
  - `parseModelHits(text)` and `modelHitsJson(stored)`: format
    `redactorator-model-hits`, version 1, `ModelHits`: the model stage's run
    id, spec id, threads, the pattern stage's keys and places (`owned`), the
    pages read so far and their hits, how much of a text not read to its end they
    are from (`parts`), the spans dropped, and how it ended once
    it has (docs/designs/model-stage.md, Detailed Implementation Plan, P3). It
    holds the found values' text. `modelRunOf(stored)`: the run record of a
    stage that has ended, worked out from its hits file.
  - `parseModelRun(text)` and `modelRunJson(record)`: format
    `redactorator-model-run`, version 1, a `ModelRunRecord`. It holds no value
    from the document.
  - Each parser returns undefined for a file it can't use: such a file is
    left alone.
- `standIns.ts` (docs/designs/pseudonyms-and-restore.md, Technical Plan,
  section 3)
  - `parseStandIns(text)` and `standInsJson(table)`: format
    `redactorator-stand-ins`, version 1, `{ given, links }` (`StandInTable`
    in `engine/model/standIns.ts`). It holds the marked values' text.
- `waiting.ts` (docs/designs/password-protected-pdfs.md, section 2)
  - `parseWaitingEntry(text)` and `waitingEntryJson(entry)`: format
    `redactorator-waiting-file`, version 1 (`WaitingEntry`), whose `now` is
    `needs-password`, or `cannot-clean` with the reader's `code`. One it can't use is `"damaged"` or `"newer"`.

## Invariants

- A file whose JSON does not parse, whose `format` is wrong, or whose version
  is missing or below 1 is `"damaged"`. A file whose version is higher than this
  app reads is `"newer"` (`versioned`).
- A project version is raised only together with a migration from every
  earlier version. `parseProject` reads versions 1 to 3. Version 1 had no review
  fields, no hidden values and no spreading: on read, its marks get
  `isNew: false`, and a document with marks is `in-review` (`parseMark`,
  `parseReview`, `parseProject`). Version 2 had no image anchors. A box mark's
  anchor is optional on read, and such boxes are anchored when their document
  is next approved (`project.ts:optionalAnchor`,
  `../../model/spread.ts:anchored`).
- The project format stays version 3 in Phase 3. A text piece gains an
  optional `text`, its letters; one stored without it reads as `""`, which is
  unknown, so the piece is lost until `migratePieces` fills it
  (`project.ts:parsePiece`). Only builds that write reader-tag folders write
  it, and older builds never read those folders. A document gains an optional
  `removedSeen`, the removed kinds its approval dialog listed; one stored
  without it reads as `[]` (`project.ts:parseReview`).
- It stays version 3 in Phase 4 too, with no migration. A project gains an
  optional `profile`, the countries and industries Auto mode looks for, absent
  until the user chooses; a document gains an optional `rejected`, the keys of
  values the user unticked in a confirmed findings review, read as `[]` when
  absent. A file of any version reads them so (`project.ts:optionalProfile`,
  `project.ts:parseDocument`). An older build that saves the project drops
  both.
- From slice 6 of the phased workbench `project-4.json` may carry the project's own choice for the model (`model`,
  beside `profile`), a draft may say that Auto was skipped (`skipped`), and `settings.json` may carry the user's patterns
  for all projects (`profile`). Each is absent until it is set, and a build that does not know it drops it as it next
  saves (`project.ts:optionalModelChoice`, `optionalDraft`, `parseSettings`).
- From 19 Dec 2026 `rejected` keeps its key and its form but not its
  meaning: a later run offers its values again, their rows unticked, where
  builds before left them out (`docs/designs/auto-mode.md`, D18). Lists
  written before are read the new way, with no migration. A build from
  Phase 4 up to this change reads a list this build saved as it always did and
  does not offer those values; it keeps the list when it saves.
- From slice 4 of the phased workbench an unticked value is stored among the
  document's `visible` places, and `rejected` gains only one that waits at the
  gate (`model/settle.ts`). A visible place with `reach: "here"` in a row that
  reaches every place says that the value's more places were unticked. A build
  from before keeps `unticked` in open findings but does not follow it, so an
  Accept there hides those places.
- It stays version 3 for the phased workbench's slice 1, with no migration. A
  hidden value gains an optional `documents`, its list. One stored without
  it, as every earlier build writes it, is read with the document of its
  `from` and every document that marks it; each id is listed once
  (`project.ts:withLists`). Slice 1 wrote the list as `documents` and, as
  `from`, the first document of the list still in the project; from slice 2
  nothing writes this format. An earlier build drops the list when it saves,
  and it is worked out again on the next read. A
  `documents` that is not a list of document ids makes the file `"damaged"`
  (`project.ts:parseHiddenValue`).
- From the phased workbench's slice 2 the record is format 4, a file of its
  own, `project-4.json`, which no earlier build reads, so its version is not
  raised in `project.json` (docs/designs/phased-workbench.md, section 10).
  Versions 1 to 3 are read to take them over.
- A record that fails any field check makes the whole file `"damaged"`
  (`parseProject`, `parseDocument`, `parseSettings`).
- Stored text must have one entry per page, and its boxes must account for
  every non-newline character. Stored images must each be on an existing page
  (`parseTexts`, `parseStoredPage`, `parseImages`).
- Text boxes are stored rounded to a hundredth of a point (`textsJson`,
  `hundredths`).
- `parseStandIns` refuses a file as `"damaged"` when a stand-in, or a key and
  type, is listed twice in `given`; a stand-in is not of the form `CODE_n`;
  two records of one type have different codes; a key and type is listed
  twice in `links`; a link's stand-in has no record or is of another type; a
  link's key and type has no record; or a link points at a stand-in whose own
  value is linked, so links never chain (`standIns.ts:givenRefused`,
  `standIns.ts:linksRefused`).
- `standInsJson` writes each record's and link's fields in a fixed order, with
  no indentation, as `project4Json` does, so the same table is always the same
  bytes (`standIns.ts:standInsJson`).
- Settings need a valid `appearance` (`parseAppearance`), custom mark types
  must be non-blank strings, `auto` one of `autoRuns` and each `kinds` entry
  on or off. Otherwise the file is `"damaged"`. A `kinds` entry that names no
  kind of the model spec is dropped (`parseSettings`).

## Side Effects

- None. All functions are pure string and value transforms.

## Verification

- Run: `pnpm test`
