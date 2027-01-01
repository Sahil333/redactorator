# engine/model

## Overview

The engine's shared data model and the pure functions over it. It defines the
types for documents, pages, text, images, marks, projects and settings, the
parsers that turn `unknown` values (worker messages, stored JSON) into those
types, and the rules for selecting text, matching values, spreading a mark's
value within its document, hiding values across a project and proposing them
to its other documents. The UI and the PDF worker both use these
functions, so a text mark is boxed the same way on screen and in the file
(`pageText.ts` header comment).

The fallow boundary rules in `.fallowrc.json` (`{ "from": "model", "allow": [] }`)
forbid this folder from importing any other engine zone. The only file it reads
from outside `engine/` is the dataset schema,
`dataset/ground-truth.schema.json` (imported by `markTypes.ts` and
`groundTruth.ts`). `tsconfig.json` extends `engine/tsconfig.base.json`, which
compiles with `lib: ["ES2024"]` and no DOM types. The only platform globals
available are the ones declared in `engine/globals.ts`.

## Interface

### Branded primitives and guards

- `brand.ts`: `Brand<T, Name>`, a nominal-typing helper.
- `guards.ts`: `isRecord`, `isPositiveNumber`, `isOffset`, `isText`, and
  `parseAll(values, parse)`. `parseAll` returns `undefined` when the input is
  not an array or when any element fails to parse.
- `geometry.ts`: `PageIndex` (zero-based), `Points` (PDF points in MuPDF page
  space: origin top-left, y grows down, rotation and crop box applied), `Box`,
  `Matrix`, `isPageIndex`, `isPoints`, `isMatrix`, `pointBox`, `parseBox`;
  `optionalEdges` and `letterShare`: a word's letter edges, and where each of
  its letters runs along it (docs/designs/ocr-and-images.md, T47).

### Document and reading types (`document.ts`)

- `Appearance` (redaction colour as `#rrggbb`, and whether the box carries a `[TYPE]` label).
- `isPdfFile(file)`: whether a chosen file is a PDF, by its type `application/pdf` or a `.pdf`
  name; intake and restore both tell a PDF by it.
- `imageFormats` (`png`, `jpeg`, `webp`) and `ImageFormat`: the image files
  that can be documents (docs/designs/ocr-and-images.md, G22). `imageFiles`
  gives each format's name, its media type, and the endings its files' names
  may have, the one it is saved with first (`.png`, `.jpg` then `.jpeg`,
  `.webp`); `imageEnding` matches any of them. `isImageFile(file)`: whether a
  chosen file may be an image document, by its type or its name's ending. `imageFormatOf(bytes)`: the format a file's first bytes say it is (the
  PNG signature, a JPEG's `FF D8 FF`, or `RIFF` and `WEBP`), or undefined for
  none of the three; intake decides by it (T38).
- `DocumentFormat`, `documentFormats` and `formatFiles`: what a document that is
  no PDF is made from, an image file or plain text (`"text"`,
  docs/designs/text-documents.md), with each one's name, media type and endings.
  `isTextFile(file)`: whether a chosen file is a text, by a `.txt` name alone.
  `withoutEnding(name)`: a document's file name without its ending.
- `PageModel` and `DocumentModel` (at least one page).
- `PageChar` and `PageText`. A character's index in `PageText.chars` is its offset.
  `PageText.ocrWords`, absent on a page with none, holds one `OcrRange` (`start`,
  `end`, `quad`, `edges?`) for each word of our layer: where its letters are in
  `chars`, its four corners, and the edges between its letters as OCR found
  them (docs/designs/ocr-and-images.md, T23, T47). The space the layer
  writes after a word is in no word's range.
  `wraps`, `quotes` (`QuoteMarks`), `gaps`, `looks` (`EntryLook`) and `size` (`SheetSize`) are how a text
  document's one sheet is laid out and read; a PDF's page has none of them
  (docs/designs/text-documents.md, section 4).
- `PlacedImage` (page, placement `matrix`, `aspect`, 64-bit difference-hash `fingerprint`).
- `Reading` (each page's text plus the images, as stored for a project, and
  `pictures`, each page's pictures to read; absent reads as none).
- `Picture` (`key`, `place`, `width`, `height`): a picture a page draws that
  OCR reads (T9), and `MIN_PICTURE_POINTS` and `MIN_PICTURE_PIXELS`, T9's two
  starting values.
- `Edit`: a text range with the letters it was made on, or a box, each with a
  label; or a `standIn` edit, a stand-in and one `StretchPart` (`page`, `start`,
  `end`, `text`) for each page its stretch covers.
- `WrittenStandIn` (`page`, `box`, `standIn`): a stand-in a written file holds.
- `Source` (`"original"`, the document's working copy, or `"output"`).
- `Mode` (`"redact"` or `"pseudonymise"`): what a file made from the marks
  does with a marked value. The Session holds it.
- `ReaderTag` (a format's name and a number, like `pdf-5`), `isReaderTag` and
  `readerTag`.
- `RemovalKind` and `removalKinds`: what preparing a document removed, by
  kind, never what or how much. `hadForeignLayer(removed)`: whether the
  original had another program's text layer over a picture, which preparation
  deleted (`foreign-text-layer`); a cleaned file then keeps our own layer
  without the marked words (docs/designs/ocr-and-images.md, T32, T33).
- `Pixels` (RGBA bytes).

### The check on a written file (`check.ts`)

docs/designs/warn-never-refuse.md.

- `checkCodes` and `CheckCode`: `check-failed`, `extra-text-removed`,
  `text-moved`, `partly-covered-drawing`, `drawing-under-value`,
  `stand-in-missing`, and `text-differs`, which only a text document's check gives.
- `checkRules`: for each code, `"warn"` (the file is given out with a warning)
  or `"refuse"` (no file). Every entry is `"warn"` (owner, 16 December 2026).
  It is a constant, read by the PDF worker's apply and by the check on an image
  file's final bytes; turning a rule back on is changing its entry.
- `refusing(findings, rules)`: the first finding whose code `rules` says
  refuses, or undefined.
- `CheckPlace` (`{ page?, boxes? }`, where a finding or a writer's refusal
  applies, never document text), `CheckFinding` (a code and a place),
  `CheckReport` (`findings`, at most 20, in the order the rules ran, and
  `more`, how many past those) and `FileWarnings` (a report with the `mode` the
  file was written in).
- `noFindings`, `withFindings(report, added)`: a report with more findings,
  within the cap, counting what it leaves out.
- `parsePlace(value, ...others)`, `parseCheckReport(value)`: a place, or a
  report, from a worker message, holding nothing but codes, pages and boxes.

### Error codes (`errors.ts`)

- `ReaderErrorCode`: `open-failed`, `encrypted`, `text-failed`, `render-failed`,
  `unsupported-form`, `prepare-failed`; `unlock-failed`, for a file whose
  password was right and whose copy without it could not be used; and `image-too-large` and
  `image-frames`, an image file of more than 40 million pixels or more than
  one frame, refused once the browser decoded it (docs/designs/ocr-and-images.md, T38).
- `WriterErrorCode`: `apply-failed`, `mark-lost`, and the check's codes
  (`checkCodes` below), why no cleaned file was written or a rule switched to
  refuse refused it.
- `RestoreErrorCode`: `restore-failed`, why an AI's PDF could not be restored
  (`restoreErrorCodes`).
- `ModelStageErrorCode`: `model-missing`, `model-damaged`, `runtime-failed`,
  `self-test-failed`, `inference-failed`, why a model stage ended as failed
  (`modelStageErrorCodes`; docs/designs/model-stage.md, Technical Plan,
  section 5). Declared here once; the model protocol imports it.
- `DetectionErrorCode`: `detector-not-started`, `recognizer-failed`,
  `detector-failed` and the five model-stage codes, why a run of Auto mode
  ended as failed. A stored run file's code is read against
  `detectionErrorCodes`.
- `DownloadErrorCode`: `fetch-failed`, `hash-mismatch`, `storage-full`,
  `storage-failed`, why the model's download failed (`downloadErrorCodes`;
  docs/designs/model-stage.md, Technical Plan, section 11). The download
  protocol declares the same list for itself; `engine/core/model-store`
  checks that the two agree.
- `OcrPageErrorCode`: `picture-unreadable`, `picture-too-large`,
  `engine-error`, `interrupted`, `layer-failed`, why OCR gave a page no words
  (`ocrPageErrorCodes`). `OcrEngineErrorCode`: `engine-missing`,
  `engine-load`, `self-test` (`ocrEngineErrorCodes`). `OcrStopCode`: those
  three and `save-failed`, why the reading queue stopped (`ocrStopCodes`;
  docs/designs/ocr-and-images.md, "Shapes decided here").

### Auto mode (`findings.ts`, `detection.ts`, `identifiers.ts`, `resolver.ts`, `settle.ts`)

The contracts of docs/designs/auto-mode.md, Technical Plan, section 3, and the
resolver.

- `findings.ts`: `EvidenceKind`, `EvidenceLevel`, `Evidence`, `Hit`,
  `FindingPlace`, `Candidate`, `Finding`, and `FindingChange`, what the user
  changed in an open findings review: `removed` lists the places taken away with a row the user
  removed, which the resolver leaves out, and `unticked` each place unticked, found or more, by where
  it stands. `legacyRows` are the rows an earlier build moved or merged, which settle as their review opens. A `Finding` has the places Auto found, its more places (`more`), and a tick for each,
  with the key each place reads as now. `agreed(findings)`: the rows with one tick for each place,
  where a moved edge made two of them one value; `keepingVisible` finds the ticks that hold such a
  place visible.
  `overlaps(a, b)` is how two places are compared. `droppedReasons`: why a review was
  dropped with a notice in its place, `reader-changed`, `text-changed`, or
  `interrupted` for a model stage cut off before it read a page. `parseHit(value: unknown): Hit | undefined`
  reads a hit, with its evidence, from a worker's reply or a stored file; both
  worker protocols and the stored hits use it.
- `detection.ts`: `Country` and `countries`, `Industry` and `industries`,
  `PackId`, `packOrder` (which breaks a tie between two identifiers with equal
  evidence), `packNames`, `Profile`, `profilePacks(profile)` (the packs a run
  loads, `universal` always first), and `RunRecord`. `stages` / `Stage`
  (`"patterns"`, `"model"`): the two stages of a run, in the order they run;
  `modelStageRunning(documents)`: whether a run that has a model stage is
  going on any of them, when the model cannot be removed (T23); the core's
  model-store client and the settings panel both ask it; `NothingFound`, the
  notice of a stage that found nothing of its own (a kind of the API's
  `RunNotice`), and `foundNothing(notice)`: whether a stage's notice says only
  that it read every page and found nothing, which the core's detection slice clears once a review of the run
  ends and the app keeps out of the message area and the panel's sections;
  `ModelRunRecord`: what a model stage did, kept after its review ends, with no
  text from the document (docs/designs/model-stage.md, Technical Plan,
  section 8). `RunNumber` and
  `isRunNumber`: the number of each run the core starts, from 1, which every
  message of both worker protocols names; the guard accepts only a positive
  integer.
- `identifiers.ts`: `identifierPacks`, each of the 65 identifier type ids and
  its pack.
- `resolver.ts`: `resolve({ hits, marks, visible, rejected, changes, types, elsewhere, pages, owned, others })`, the
  findings of one ended run. A row whose key is rejected starts unticked. `owned`
  (`Owned`: keys and places) is what the pattern stage found in the run, given
  when the model stage's hits are resolved: a hit whose key is owned, or that
  lies at or inside an owned place (same page, both ends within its range), is
  left out; one that only overlaps an owned place stays. Hits on one span
  are one finding's candidates, one per identifier, the default first: the
  nearest naming label, then the stronger evidence, then the pack order, then
  the order of the hits (the order of the rules). Places that share a key are
  one finding, titled as its first place's hit reads. The order comes from the
  hits alone, the default's evidence strongest first, then the first place, so
  no change of the user's and no mark moves a row. The user's changes apply by
  key: the tick, the type (`Finding.type`; its `reasons` are empty for a type
  no candidate has), and what only an earlier build stored, moved edges and merges, worked out from `pages`, the
  characters of the document's pages. A row takes the type the document has it in (`types`), else the one picked, else
  the one another document hides it with (`elsewhere`; `Finding.typeFrom` says so), else its default candidate's
  (docs/designs/text-documents.md, section 6). What covers a place is judged by the default candidate's
  type, whichever the row shows. A place where a text mark of its own key, or of its span's key,
  overlaps it is left out, and one the user left visible for its value. The caller passes the marks
  and visible places without the lost ones.
  With `others` (`match.ts:placesFinder`), a row also has its more places: where its value stands in the text (`moreSpans`), but for a place a row has, a mark of it hides, or
  the user left visible (docs/designs/phased-workbench.md, section 3). A place inside a longer one stays in the finding:
  `rows.ts` leaves it out of the list. A row stays while one is
  left, so a hand mark or a merge over its found places never drops it (`resolver.ts:rowsOf`).
- `settle.ts`: `settle(input)`, the marks and visible places a findings review stands for, each of the type its value has here already, used by
  an approval, the preview, a new run and an update to a new reader tag (docs/designs/phased-workbench.md, section 6). A ticked
  place becomes a mark over its span, its target built by `textTarget` as a hand mark's is; an
  unticked one a visible place as it was found, a merged one its parts, and for the longer text too
  where that is hidden elsewhere in the document. With `only`, the rows of those keys alone settle, as an edge of one
  moves or it is merged, and an unticked value that waits at the gate is listed with `asks`. Ids follow the highest of both lists, and `source`
  is the stage's. An unticked value in `asked`, and hidden nowhere here, adds no visible place and is
  `rejected`. Every place of a value it hides ends in one of the two lists, also one inside a mark of
  another value, and an untick holds there too. A stage whose hits no longer read is `unreadable` and settles nothing. A lost mark or
  place holds nothing. `askedHere(project, document)`: the values the document's gate asks about. `hiddenTypes(project, document)`:
  the types of the values other documents hide. `resolvedAgainst`: what a
  document's findings are resolved against, in the review as when they settle. `withSettled`: the document with
  what they settled to.

### Parsers (`parse.ts`)

- `parseEdit`, `parseAppearance`, `parseDocumentModel`, `parsePageText`,
  `parsePlacedImage`, `parseReading`, `parseRemovalKind`, `isFingerprint`. Each returns the typed
  value, or `undefined` when the input does not fit. `optionalOcrWords` and
  `optionalPictures` read a page's OCR ranges and a document's pictures, each
  absent or whole, for the stored formats too. `optionalSheet` reads how a text
  document's sheet is laid out, which only the stored page text carries.

### Page text helpers (`pageText.ts`)

- `bounds`, `sharesColumns`, `readingOrder`, `rangeBoxes`, `rangeText`,
  `contains`, `charAt`, `wordAt`, `textsByPage`. `rangeBoxes` starts a new box at
  a line end and at a wrap (`PageText.wraps`).
- **Two readings** (docs/designs/text-documents.md, section 3). A text with
  invisible characters is searched as it is, and once more with a space at each
  of its `gaps`; a page with none has one reading.
  - `secondReading(text)`: the page so read, and the entry each of its characters
    is; `ownEntries`: a range of it as the page's own entries.
  - `textPlaces(texts)`: where each value stands, in either reading
    (`match.ts:placesFinder` on both); `onlyInSecond`: what only the second finds.
  - `readings(text, start, end)`: each way a range reads. A place found with an
    invisible character for its space reads as the value it was found as, not as
    the letters glued together, so its mark has that value's key and stand-in:
    `rangeTextAs(text, start, end, key)` picks the reading, and
    `selection.ts:textTarget`, `spread.ts:textTargetAt` and `stretches.ts` use it.
    `textAnchor.ts:readsAt` accepts either.
- A page's characters in two forms: `workerChars`, as the detection worker takes them, with a line end
  for a character with no box, and `searchChars`, as the approval's search reads them. They can find a
  number at a line's end in different places, so a value's other places are searched in the second.

### Selection (`selection.ts`)

- `Position`, `Selection`, `Texts`, `Run`, `TextPieceRange`.
- `sorted`, `pageText`, `shown`, `lines`: a line ends at its line end, where a
  text document wraps, or where the text ends.
- `selectionPieces(texts, first, last)` returns a range per page, or `"page-text-missing"`.
  Line and block ends are trimmed from either side of each range. On our OCR
  layer a range is made by letter, as on typed text; a double click takes the
  word (docs/designs/ocr-and-images.md, T25).
- `textTarget(texts, pieces)` returns a `TextTarget`, `"page-text-missing"` or `"empty-target"`.
  Each piece gets its letters, read with `rangeText`, or for one found as a value's `key` with `rangeTextAs`; `TextPieceRange` has
  neither boxes nor letters, so the app never supplies them.

### Keeping marks on their letters (`textAnchor.ts`)

- A text piece's letters and boxes are its identity; its offsets only point at
  them in the text as this build reads it.
- `readsAt(texts, { page, start, end, text })`: whether the text still reads
  at its offsets, as `rangeText` reads them; empty text never does. It tells a
  lost piece, and at confirm a hit whose text changed.
- `lostPieces(target, texts)`: the pieces whose `rangeText` at their offsets is
  not their letters, or that have none.
- `reanchor(target, texts)`: each lost piece placed again, or `"lost"`. Among
  the characters whose centres fall inside the piece's boxes, from the first to
  the last, the one range that reads as its letters is its new offsets; with
  none, or more than one, the mark is lost. There is no tolerance constant. In
  a text document the letters move and the offsets stay: a piece that reads at its
  offsets takes its boxes from the sheet as it is laid out now, and one that
  does not is lost.
- `migratePieces(target, oldTexts)`: fills the letters of pieces stored before
  pieces kept them: a one-piece mark's are the mark's text, the others' are
  read at their offsets in the older build's text, or left empty, so lost.

### Marks and mark types

- `markTypes.ts`: `MarkType`, `MarkTypeOption`, `builtInMarkTypes` (read from
  the schema's `$defs.generalType.oneOf`, then `$defs.identifierType.oneOf`),
  `generalTypeIds`, `customMarkType`, `customTypeName`, `markTypeLabel`, and
  `typeOrder(a, b)`: the order that breaks a tie between types (D4 of
  docs/designs/pseudonyms-and-restore.md), the built-in types in the schema's
  order, then custom types by name, compared code point by code point.
- `marks.ts`: `TextPiece` (with `text`, its letters), `MarkTarget`, `TextTarget`, `Mark`, `nextId`,
  `markSources` / `MarkSource` (a mark's optional `source`: `pattern`, `model`, `manual`, or
  `project` for one Hide made at the gate; absent on one made before versions), a mark's optional
  `reach: "here"`, set when its row reaches only here, `merged: true`, on one that covers a merge's values and the text
  between, `edged`, its part in a move of an edge, and `asks`, on a visible place whose value still waits at the gate
  (docs/designs/phased-workbench.md, sections 1 and 5),
  `markKey`, `itemKey`, `markPages`, `boxesOn`, `firstPage`, `markName`,
  `markedText`, whether a text mark of the same value holds the whole of a place, and `coveredBox`,
  whether a box mark covers a box,
  `toEdits`, and `markedAgain(lost, target)`: the lost marks a new text mark
  takes the place of, those with the same letters on a page it shares (CUJ 7),
  for a hand mark and for a confirmed findings review alike.

### The model stage's model (`modelSpec.ts`, `kinds.ts`, `modelFiles.ts`)

docs/designs/model-stage.md, Technical Plan, sections 3, 4 and 11, and
Detailed Implementation Plan, P3.

- `modelSpec.ts`: `KindId` (a mark type's id), `ModelKind`, `ModelPiece`,
  `ModelFile`, `ModelSpec`, and `modelSpec`, the one spec: GLiNER2-PII, its 43
  labels in the order they are asked, its 14 kinds with their mark types,
  thresholds and defaults, the join of Address, the strong score and the window
  size. Its `files` are the ones `tools/model/publish.py` printed for the
  published model (slice A2); its `selfTest`, a made-up text and the spans the
  adapter must return for it, is `selfTest` of the file `tools/model/reference.py`
  wrote: the spans of that text that scored 0.8 or more. It is the only text the
  spec holds.
- `kinds.ts`: `isOn(kind, switched)`, whether a kind is on, by its switch or
  else its default; `kindsOn(spec, switched)`, the ids of the kinds that are
  on, in the spec's order; `modelKinds(spec,
  settings)`, the kinds a run's model stage looks for, or undefined when the
  run has no model stage: "patterns only" is chosen, or no kind is on (T27); `kindOf(spec,
  label)`, the kind a label belongs to, undefined for a label asked and never
  shown.
- `modelFiles.ts`: where the model is kept in the browser's private file
  system: `modelsFolder` (`models`), which no project's folder may take,
  `storedPath(file, piece)` (`models/<file's SHA-256>/<piece>`, pieces
  numbered from 0), `storedMarker(file)` (`models/<file's SHA-256>/stored`)
  and `agreedMarker` (`models/agreed`). `vite.config.ts` writes them into
  `model-files.json` for the download worker.

### Stand-ins (`standIns.ts`, `stretches.ts`)

docs/designs/pseudonyms-and-restore.md, Technical Plan, sections 3 to 5.

- `standIns.ts`
  - `StandIn`, `parseStandIn(text)` and `isStandIn`: the form `CODE_n`, a code
    of two to sixteen letters A to Z and a number with no leading zero.
  - `builtInCodes`: the code of each of the 77 built-in types but Redacted
    (`other`). A code never changes once a build has shipped it.
  - `Identity` (`type`, `key`), `StandInRecord`, `StandInLink`,
    `StandInTable` (`given`, `links`) and `emptyTable`.
  - What a table works out: `writtenWith(table, value)`, `spellings(table,
    standIn)` (each a `Spelling`: key and text, its own first),
    `typeCode(table, type)` and `nextNumber(table, code)`.
  - `give(table, values)`: the table with a record for each value that has
    none, in the order given.
  - `link(table, survivor, others)`: the table with every value written with
    one of `others`, in use or not, linked to `survivor`. `split(table,
    value)`: the table without `value`'s link. Each refuses with a
    `LinkRefusal`: `stand-in-types-differ`, `stand-in-not-linkable` (never
    given, its own value linked away, or the survivor among the others) or
    `spelling-not-linked`.
- `stretches.ts`
  - `PageRange`, `Stretch` (`ranges`, `type`, `key`, `text`),
    `StretchValue` (`type`, `key`, `text`) and `DocumentStretches`
    (`removals`, `stretches`).
  - `needsPageText(marks)`: whether working out the values needs the page
    text, which is only when two marks partly overlap (cases C, D and E).
  - `stretchValues(marks, merges, texts)`: the values stand-ins are given to, in the
    order of D1, or `"page-text-missing"` or `"mark-lost"`. A stretch that one
    mark covers (one mark alone, cases A and B) is worked out from the marks.
  - `stretchesOf(marks, merges, texts)`: the removals and the stretches with their
    exact ranges, read on the page, for the document being written.
  - `isRemoval(mark)`: whether a pseudonymised file deletes and boxes the
    mark, as Redact does.
  - `markedValues(marks, merges)`: each stretch's value in the order of D1, from the
    marks alone; undefined for a stretch of marks that partly overlap. The
    Stand-ins tab's rows are worked out from it. All three give each value as `acrossFiles.ts:writtenAs` has it by `merges`.

### Restore (`restore.ts`)

docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7. The matcher
for values (`match.ts`) is not reused: it drops the spaces between digits, so
it would read "PERSON_1 5 years" as `PERSON_15`.

- `restoreText(source, records)`: `source` with each stand-in of `records`
  replaced by its record's `text`, as a `Restored`: the restored `text`, the
  `ranges` (`TextRange`, offsets in UTF-16 code units) that hold the restored
  values in it, and their `count`. Nothing else in `source` changes, its line
  endings included.
- `findStandIns(text, records)`: the stand-ins of `records` in `text`, each with
  its range and record, as `restoreText` finds them; restore into a PDF matches
  each line of a page with it. `RestoreRecord` is what restore reads of a
  record: the stand-in and its text.
- What matches: a record's stand-in, with capitals or small letters, a
  backslash before its underscore, and one line break (a line feed, or a
  carriage return with a line feed) between two of its characters but not
  between two digits. Before and after it come the text's edge or a character
  that is not a letter, a digit or an underscore, but for one or two
  underscores of markdown emphasis with no letter or digit beyond them; after it
  a letter may come too, the rest of a word whose start was marked. A space
  or a hyphen for the underscore is no match, nor is text shaped like a
  stand-in that no record has. A shape is read whole, so the longer stand-in
  wins: `PERSON_1` is found in `PERSON_1ji`, never in `PERSON_10` or `MY_PERSON_1`.
- The table of cases is `restore.test.ts`.

### Value matching (`match.ts`)

- `placesFinder(pages, charsOf)`: `findAll` for one key at a time over one document, each page
  normalised once and each key searched once.

- `keyOf(value)` gives a value's normalised key. Case is folded, NFKC is
  applied, spacing is collapsed, joiners between the digit groups of a number
  are dropped, and punctuation is trimmed from both ends: every character
  that is not `letterOrDigit`, a letter or a digit of any script, the test
  `edges.ts` uses too. Each character is normalised on its own.
- A bracket at an end stays when its partner is inside the value (decision
  56 of docs/designs/pseudonyms-and-restore.md): the brackets of the value
  are paired as text nests them, a closer with the innermost opener still
  open if it is of its kind, and the trimmed value grows while a bracket
  inside it has its partner outside, taking in what lies between. So
  "(555) 123-4567," keeps "(555) 123-4567" and "(Jane Roe)" keeps
  "Jane Roe". Brackets are round, square and curly, read after NFKC.
- `keptSpan(chars)`: the part of a list of characters that a key is made
  from: without the characters at its two ends that `keyOf` drops, those
  whose NFKC form holds no letter or digit, but for a bracket kept as
  above. A combining mark right after a kept character belongs to it.
  `stretches.ts` trims a mark's text and a page's characters with it.
- `normalise(chars)` gives the text a key is searched in, as a `TextView`.
- `joinerClass`: the joiners as a regular expression's character class (white
  space, a hyphen, a dot, the dashes U+2010 to U+2015 and the minus sign).
- `Found` and `findAll(pages, keys)`; `findAnywhere(pages, key)`, the same
  search inside words too, which only the app's find bar uses
  (docs/designs/search-and-mark.md).

### A text's sheet (`textSheet.ts`)

- `mostCharacters`, `charactersIn`: the most characters a text document can have, and how many a text has, in code points.
- `textSheet`: its measures in points; `TextRuler`: the width of a piece of text;
  `sheetPage`: the one page a text document has.

### Text view (`textView.ts`)

- `TextView { text, from }`: a string made from a page's characters, and for
  each code unit the index of the character it came from.
- `mapText(write)`: builds one; `normalise` and `textView` both use it, so
  positions are mapped in one place.
- `textView(chars)`: the page as written, line ends included. Auto mode's
  rules run on it.
- `charRange(view, start, end)`: the characters a string range covers, or
  `undefined` for an empty range.

### Images (`images.ts`)

- `ImageAnchor`, `anchorOf`, `placesOnCopies`, `imageKey`, `fingerprintOf`,
  `MIN_IMAGE_SIDE`, `GRID_COLUMNS`, `GRID_ROWS`.

### Projects (`project.ts`)

- `DocumentId`, `isDocumentId`, `newDocumentId`.
- A document's phase (docs/designs/phased-workbench.md, section 2):
  `phaseOf(document)`, `"review"` while it has a `draft`, `"approved"` with a
  version and none, else `"auto"`, worked out from the record so it can't
  disagree with it. `shownPhaseOf(document)` is the phase the band and the
  document list show: a first draft holding only values taken at the gate,
  with no run and no mark made by hand, shows as `"auto"`. `withDraft(document)` gives it a draft when it has none: a
  first draft, with `emptyStart`, when it has no version, else a draft of the
  next version, which begins with its `marks`, `visible` and `shown`.
  `withoutDraft(document)` goes back to what the draft began with.
- `Draft`, `DraftStart`, `Run`, `Version`, `VersionFile` (`versionFileKinds`; `fileKindOf(mode)` the kind made in a mode)
  and `TakenFrom`: the shapes of format 4 (section 10). A document's `visible`
  holds the places the user left readable, never written; `versions` its
  approvals, oldest first; `lastVersion` the number a removed file's entry
  handed back as it was added again. A project's `takenFrom` is the
  `project.json` it was taken over from.
- `ProjectDocument`, `HiddenValue`, `Project`, `Settings`, `defaultSettings`.
  `Settings.auto` (one of `autoRuns`) is what a press of Auto runs,
  `"patterns-and-model"` by default; `Settings.kinds` holds the model's kinds
  the user switched on or off, none by default.
  `Settings.profile` is the user's patterns for all projects, absent until they choose. A project's optional
  `profile` and `model` (`ModelChoice`) are its own choices, and `choicesOf(project, settings)` says which are in force
  (`AutoChoices`): the project's, else the user's, else what we ship. A document's
  `rejected` holds the keys of values Auto mode does not offer again there.
  `Settings.ocr` (one of `ocrSettings`) is whether scanned pages and pictures
  are read, `"on"` by default. A document's optional `ocr: "pending"` says it
  is still being read; absent, it has joined (docs/designs/ocr-and-images.md,
  T1 and T2). A hidden value's `hiddenBy` lists the documents whose latest
  approval hides it. A removed document's id stays on the list, so the value
  is still proposed; an empty list, as an earlier build can leave, is proposed
  to every document (docs/designs/phased-workbench.md, sections 1 and 9). A
  document's `shown` holds the keys it keeps visible: answered Keep visible at
  the gate, with no row there; a run lists them unticked (`settle.ts:resolvedAgainst`). A document's
  optional `format` is that of the image file it was made from; absent, it is
  a PDF. The image is wrapped as a one-page PDF, and its cleaned file is
  written in this format (T38, T39).
- `HeldFile` and `Project.held`: each file removed from the project, by the
  SHA-256 of its bytes and the id its document had; absent when there are
  none (T43). `withoutDocument(project, held)` removes a document: its file
  joins `held` with the number of its last version, and the hidden values are
  left as they are, its id in their lists. `withDocuments(project, added)` adds
  documents after the others and takes the ids they use out of `held` and off
  every hidden value's list, so a file added again under its old id is asked
  about the values it hid before, and hands each its `lastVersion`.

### Versions (`versions.ts`)

- `nextNumber(document)`: the number its next version takes.
- `Changes`, `changesSince(start, marks, added, first)`: what an approval's
  dialog counts, by value: a first version's values, or the values newly
  hidden since the draft began (a value whose places the approval adds among
  them) and those no longer hidden.
- `VersionFacts`, `VersionRun`: what `version.json` holds.
- `withVersion(current, from, planned, hidden, version)`: the record once an
  approval lands, on the record as it is then; undefined when the approved
  document or the hidden values changed since the plan was made from `from`.
- `namesVersion(project, document, folder)`: whether a record names a version
  folder, for a commit whose write failed and may have landed.
- `joined(project)`, `pending(project)` and `everyDocument(project)`: the
  documents list as each kind of code needs it (T3), each the same array for
  the same record. No other file reads `Project.documents`;
  `project.test.ts` fails when one does.

### A document's places (`places.ts`)

A row of the list is one value, with every place of it: its marks, which are hidden, and its visible
places, which the user left readable (docs/designs/phased-workbench.md, section 3). `Places` holds the
two lists; `RowReach` is `"every"` or `"here"`.

- `nextPlaceId(places)`: marks and visible places share one run of ids, so a place keeps its id as it is
  ticked and unticked.
- `reachesHere(places, key)`, true while every place of the row reaches only here, and `listed(places, key)`.
- `holds(list, target)`, `hiddenAt(marks, target)`: whether a place of a list holds the whole of a
  target, and the mark that hides it.
- `withHidden(places, ids, hidden)`: rule 6, places ticked or unticked.
- `withReach(places, key, reach)`: rules 3 and 5; "every" ticks every place, "here" changes no tick.
- `withMarked(places, made, reach)`: a new mark by a type's name (every place ticked, the visible ones
  too) or by "Only here" (its one place ticked, nothing unticked).
- `reachingEvery(places)`: the keys of the rows that reach every place.
- `joinUnticked(places, lost)`: rule 10, the keys of the values a later place joins unticked: none of
  its places is ticked, one left visible is lost, or its more places were unticked in a review that settled, which
  `reach: "here"` on those places says. The approval and a run's findings both follow it.
- `removals.ts`: a removed place is one of `visible` with `removed`, whose `rowKey` is of no row. `withRemoved`, `withBroughtBack`,
  `withListedBack` (a text with a row again has no removal), `withMarkedAgain`, `foundAgain` and `withOfferedAgain` (what a run gives
  back), `removalsIn`, the list of them, and `gateAnswers`, the one place that says a removal answers the gate.
- `partlyHiddenBy(marks, place)`: rule 8, the mark of another value that hides part of a visible place.

### Rows, moved edges and merges (`rows.ts`, `rowEdges.ts`, `edges.ts`, `merges.ts`)

What the rows of the list are, and what shapes them (docs/designs/phased-workbench.md, section 5). Pure, over a
document's lists (`Places`: `marks` and `visible`) and its page texts.

- `rows.ts`: `coveredPlaces`, the marks and visible places a longer ticked place covers: one of the same type, or a
  merged one whatever the type. A covered place is in no row, count, spread or proposal. `listedMarks` and
  `listedFindings` are those left, and `hidingRows` the rows that hide something, as counts have them.
- `rowEdges.ts`: `withMovedEdges(rows, id, start, end, on)`, a place's edges moved, with the row's other places that
  follow, those left behind as a row of their own, and those that join. No place left behind loses what it hid.
  `onItsOwn` ends the bond between rows that were one, and `rowJoined` says what a text's row gives a place that joins.
- `edges.ts`: a page's characters as the edges read them (`edgePage`, `pageChars`): `endReading` and `startReading`,
  how far a text reaches from a still edge, and `trimmedRange`. `spanOf` applies the moves an earlier build stored.
- `merges.ts`: `mergeWays(picked)`, what the picked places allow, `withStretch` (a Fill merge),
  `partsOf` and `withPlacesMerged` (a Concatenate merge: the places picked, each of which then has a `merge`), `withWholes`, which
  adds the places where a merged row's whole text stands, and `withSplit`.
- `oneValues.ts`: the rows a One value merge shows as one, `OneValue`, a list beside the places. `rowsWith(oneValues, row)`, every row to act
  on for one; `withOneValue`, `withoutOneValue` and `oneValuesAfter`, what is left of them once rows
  changed. A row with no place here is a spelling of another document.
- `acrossFiles.ts` (docs/designs/merge-across-files.md): a One value merge counts for the stand-ins of every document of the project.
  `mergesFor(project, document)` gives `Merges`, the document's `own` and the `others` that count: not one typed Redacted, nor
  one with no spelling in its document's list. `writtenAs(merges, value)`: what a place is written as, the main spelling of the
  document's own merge, and on from there through every merge while they agree, so that two merges which share a spelling join
  nobody else. `mainChoice(values, others, table, out)`: the main spellings a merge can have, where `out` are the stand-ins that
  went out in an approved document's kept file. `otherValues(documents, here)`: what other documents hide that can be picked.
- `spellings.ts`: `readsAlike` and `allAlike`, whether texts are likely one value, `likeness`, how alike two are, to order a list, and `mainOffered` and `typesOffered`.
- `marks.ts:rowKey` names the row a place is in: its value's `itemKey`, or for a merged place the key of the whole text its
  values make. Use `rowKey` for what a row does, its spread and its stand-in too, and `itemKey` or `markKey` for the text at a
  place: one value can be in several rows.

### Spreading hidden values (`spread.ts`)

- `Reach`: how many places, in how many documents, a stand-in is written.
- `TextPlace`, `textTargetAt(text, place)`: a text place's target, or
  undefined when its range has no boxes; `imagePlaces(values, readings)`, where each hidden part of an
  image falls on every copy of its image.
- `hiddenTextKeys`, `keysToFind`.
- `Approval`, `approve(project, id, readings, textPlaces, removed)`: the
  record after approving document `id`, and `hidden`, how many more places
  of its own values it hid there. It changes the approved document and
  `project.hidden` only.
- `keysOfTargets(targets)`, `SpreadHere`, `spreadHere(places, spread)`: a new mark's spread within its own
  document (docs/designs/spread-in-document.md), its places hidden, or left visible where the row reaches only here as it lands.
- `otherPlaces(target, reading, textPlaces)`: how many other places of a value a document has, for the
  type picker.

### Proposals (`proposals.ts`)

A proposal is a value hidden in another document of the project and readable
in this one, which the user answers here (docs/designs/phased-workbench.md,
section 9). `ProposalAnswer` is the user's answer, `"hide"` or `"keep"`, the one type
the API, the Session's changes and the app share.

- `Standing`: where each hidden value stands in one document, by key: each
  place's target, and for text the letters and digits in it with their
  offsets and boxes.
  `standingOf(document, reading, hidden, textPlaces)` works it out from where
  the engine found the text values and from the copies of each hidden part of
  an image in the reading.
- `Proposal`: a value's key, text, type and image part, its readable places
  in page order, `hideOnly`, whether the document already marks the value
  somewhere with a row that reaches every place, which the approval completes, and `typeHere`, the type it is marked with here when that differs.
- `hiddenElsewhere(value, document)`: whether another document hides the
  value, or its list is empty, as an earlier build can leave it.
- `proposalsOf(project, document, standing)`: the document's proposals, in
  the order of their first places.
- `holdsApproval(proposals)`: whether one of them must be answered before the
  document is approved: one that is not `hideOnly`.
- `hideMarks(project, places, standing, keys)`: the marks Hide makes, one at
  each place of each value that no mark of that value holds whole, those left visible included, in the
  value's type, not new, with ids following on from the document's places.
- `keepPlaces(places, proposals)`: the visible places Keep visible makes for
  values with a row here, one at each proposed place.

### Ground truth (`groundTruth.ts`)

- `DocumentFacts`, `countries`, `formats`, `splits`.
- `groundTruth(marks, facts, sha256)` and the `GroundTruth` type.

## Invariants

- The parsers never throw on bad input. Each returns `undefined` instead.
  `parseAll` fails the whole list when one element fails (`guards.ts:parseAll`).
- `parseBox` rejects non-finite coordinates and any box with `x0 > x1` or
  `y0 > y1` (`geometry.ts:parseBox`). `pointBox` returns `undefined` when a
  coordinate is not finite.
- A `PageChar` whose `c` is `"\n"` marks the end of a line or block and has
  `box: undefined`. Every other character has a box. `parse.ts:parsePageChar`
  enforces both rules.
- `parseEdit` accepts a text edit only when `start < end`, with both offsets
  non-negative integers, and a `standIn` edit only with a stand-in in the form
  of `standIns.ts`, at least one part, no two parts on one page, and each part's
  `start < end` and `text` not empty (`parse.ts:parseEdit`). `parseWrittenStandIn` reads a stand-in a
  written file holds.
- `parsePlacedImage` requires a fingerprint of exactly 16 lowercase hex digits
  (`parse.ts:isFingerprint`).
- `markKey` is `undefined` in two cases: a box that is not anchored to an image,
  and text whose `keyOf` is empty. `itemKey` falls back to `mark:<id>`
  (`marks.ts:markKey`, `marks.ts:itemKey`).
- Text keys are lower-cased, so they never collide with image keys, which start
  with `"Image "` (`images.ts:imageKey`).
- `give` never changes or removes a record: `given` only grows, one record
  per key and type, and a code's next number is one above the highest it has
  given, so no stand-in is given twice. A type's code is that of its records;
  a type with none takes its built-in code, or a custom code that no built-in
  type and no record has (`standIns.ts:typeCode`, `standIns.ts:give`).
- `link` and `split` change `links` only, so a stand-in always restores to its
  own record's text, and no number is freed. Links never chain: a link goes
  only to a stand-in whose own value is not linked away, and the values linked
  to one of the others move to the survivor (`standIns.ts:link`).
- A stretch's value is worked out from the marks wherever one mark covers
  the whole stretch: its text is that mark's text without the end
  characters `keptSpan` drops, and its type the first, in the order of D4, of
  the marks whose text keeps the same. For marks that read at their offsets
  this is what the page gives, which a test checks. Its exact ranges are
  trimmed on the page's characters, never counted from a mark's text:
  `rangeText` reads a run of white space or a line end as one space and drops
  white space at a range's two ends, so the two do not agree one for one (D3
  of docs/designs/pseudonyms-and-restore.md) (`stretches.ts:valueOf`,
  `stretches.ts:trimmed`).
- A stretch's key is `keyOf` of its text, which for one mark is `keyOf` of
  the mark's text: `keptSpan` keeps exactly what `keyOf` keeps at the ends,
  a combining accent after the last letter and a kept bracket included.
  `match.test.ts` checks it over generated strings.
- `stretchesOf`, and `stretchValues` where it reads the page, fail the whole
  document when a stretch's mark does not read at its offsets, so no stretch
  is made of other text.
- `findAll` reports a match only on word boundaries, so "Roe" never matches
  inside "Monroe". The boundary is checked only at an end of the key that is
  a letter, a digit or a mark, so a key that starts with a bracket is found
  after a letter too. Each page is searched separately, so a match never crosses
  pages. A line end keeps the digits on either side apart
  (`match.ts:findAll`, `match.ts:joinerUnits`). `findAnywhere` drops only the
  word boundaries; spreading never uses it (`match.ts:placesOf`).
- A value selected by hand from inside a word is cut at that end (`selection.ts:selectedTarget`,
  `match.ts:cutAt`). The mark's target says so (`cut`), and so does its key, with a "*" at the cut end
  (`cutKey`): the key is another value's than the whole word's, and `findAll` checks no boundary there.
  Every place it spreads to has the same `cut` (`spread.ts:textTargetAt`).
- A box is anchored to an image only when at least half of the box's area lies
  on that image (`images.ts:anchorOf`). An image counts as a copy of the anchor's
  image when two conditions hold (`images.ts:isCopy`):
  - the fingerprints differ in at most `MAX_DIFFERING_BITS` (10) bits;
  - the aspect ratios differ by at most a factor of `MAX_ASPECT_RATIO` (1.1).
- `fingerprintOf` returns `undefined` when an image's 9 × 8 grey grid has a
  contrast below `MIN_IMAGE_CONTRAST` (12), so such an image is not listed
  (`images.ts:fingerprintOf`).
- A new mark spreads within its own document only, and approving a document
  changes no other document (`spread.ts` header). `spreadHere`
  adds each place of the new marks' values in their document that no mark of
  the same value holds and that a visible place of its own value does not hold, in the mark's type and
  not new, as a mark, or where the row reaches only here as a visible place; for a box lying
  mostly on an image, it anchors the box and adds the same part of each copy of
  that image in the document. It returns `undefined` when nothing changes, as
  when the marks are gone (`spread.ts:spreadHere`).
- No place of a value is in both `marks` and `visible`, and every function of `places.ts` keeps it so.
- `approve` has these effects (`spread.ts:approve`):
  - The approved document's marks are cleared of `isNew`; its version is added as the approval lands (`versions.ts:withVersion`).
  - No other document changes: its marks, draft and `isNew` flags stay as they were.
  - Before anything spreads, each box mark of the approved document that is not
    anchored yet is anchored to the image it lies mostly on (`spread.ts:anchored`).
  - Each of its own values whose row reaches every place, and each part of an image its boxes are
    anchored to, is marked at every place of it in the document that no mark there holds yet and that
    is not left visible, in the type of the document's mark. A value whose row reaches only here keeps
    its marks and nothing more. No mark is removed (`spread.ts:withPlaces`). A place of a value in
    `places.ts:joinUnticked` joins left visible.
  - The document joins the list of each value it marks whose row reaches every place, whose entry
    takes the type it marks it with, and leaves the list of every other value. An entry
    leaves `project.hidden` only when this approval takes the last document
    off its list; an entry whose list was already empty stays
    (`spread.ts:hiddenAfter`).
  - The approved document's `removedSeen` becomes the `removed` kinds it was
    given, and `Approval.removed` holds those not in its `removedSeen` before,
    which the approval dialog lists.
  - `approve` returns `undefined` for an unknown document id.
- When a selection runs over a page edge, `selectionPieces` leaves out running
  headers and footers. A running block repeats on a neighbouring page within
  `RUNNING_PLACE` (3) pt and reads the same there, ignoring digits. A running
  block that holds an end of the selection is kept. A page left with nothing
  gets no range (`selection.ts:runningBlocks`, `selection.ts:pieceRange`).
- Spreading skips a place that an existing mark already covers: text by its
  range, boxes within `BOX_TOLERANCE` (0.5 pt) (`spread.ts:placeMark`).
- A document has a proposal for a value of `project.hidden` when its list
  names another document or is empty, its key is not in the document's
  `shown`, and it stands in the document at a readable place not covered by one of its
  `visible` places of the value: for text, a
  place with a letter or digit under no mark, whatever that mark's value; for
  a part of an image, a place no box covers (`proposals.ts:proposalsOf`,
  `proposals.ts:readable`). A value whose list names only this document is
  never proposed to it.
- A letter lies under a box mark when its box's middle is inside it, and
  under a text mark when its offset is inside one of the mark's pieces on
  its page (`proposals.ts:underMark`).
- `groundTruth` always writes `schema_version: 1`, `box_unit: "pt"` and an empty
  `hidden_occurrences`. Its `countries`, `formats` and `splits` options come
  from the schema itself, so a file the app writes passes the schema
  (`groundTruth.ts`). Text marks that share type, text and link id share one
  entity, and each box mark is its own entity (`groundTruth.ts:groundTruth`).
- The docstring of `markName` says the marked text it returns is shown only in
  the marks list and never sent anywhere (`marks.ts:markName`).
- The spec's `labels` are `LABELS` of `tools/model/library.py`, in that
  order: the order changes the model's prompt, and the parity references are
  made with it. A label belongs to at most one kind, and every kind's id is a
  built-in mark type (`modelSpec.ts:modelSpec`).
- New built-in types go after the existing ones in the schema, so no type
  changes its place in `typeOrder` (`dataset/ground-truth.schema.json`).

## Side Effects

- `project.ts:newDocumentId` calls `crypto.randomUUID()`. It throws `"No id"` if
  the result is not a valid `DocumentId`.
- Every other export is a pure function or a type. Nothing in this folder does
  I/O, makes network requests, or holds state between calls.

## Verification

- Run: `pnpm test`. It includes `tsc -p engine/model` and
  `pnpm exec fallow architecture --boundaries`. The unit tests that sit beside
  this folder include `images.test.ts`, `match.test.ts`, `proposals.test.ts`
  and `spread.test.ts`.
