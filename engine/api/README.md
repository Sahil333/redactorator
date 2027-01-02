# engine/api

## Overview

The engine's public contract. This folder holds only types. The app, or a
script, drives the engine through them: one `Engine` object, commands grouped
by role (`Library` and `Session`), one immutable `EngineState`, and the error
codes that every command result can carry. The implementation lives in
`engine/core`, and `engine/host-browser` builds it for a browser page.

The fallow boundary rules in `.fallowrc.json` (`{ "from": "api", "allow": ["model", "storage"] }`)
limit this folder to importing [engine/model](../model/README.md) and
[engine/storage](../storage/README.md).

## Interface

### `facade.ts`

- `Engine` has these members:
  - `getState()`
  - `subscribe(listener)`, which returns an unsubscribe function
  - `library`
  - `session()`
- `Library` has three groups:
  - `projects`: `refresh`, `create`, `open`, `rename`, `duplicate`, `archive`, `remove`
  - `folders`: `check`, `switchTo`, `importFrom`. `check` resolves to
    `"usable"`, or `"one-project"` when the folder is itself one project's
    folder. `switchTo` resolves to the `leftBehind` project names, which stay
    because they are open in another tab.
  - `settings`: `update`
- `Engine.model` (`ModelStore`): the model of Auto mode's model stage, as this
  browser keeps it (docs/designs/model-stage.md, Technical Plan, section 11).
  `download()` records the user's agreement and starts the download from where
  it stopped, only while the model is absent or its download failed.
  `remove()` deletes the stored model and the agreement, and is refused with
  `model-in-use` while the model downloads. `progress()` and
  `subscribeProgress()` tell the download's bytes as they arrive, apart from
  `EngineState` (appendix D, D-11).
- `Session` is one open, locked project. It has these groups:
  - `marks`: `add`, with an optional `reach` ("here" hides the one place), `addAll`,
    `setHidden`, which ticks or unticks places, and `places`, how many other places a value has in
    the open document (docs/designs/phased-workbench.md, slice 3). A mark id names a mark or a
    visible place, which share one run of ids (`facade.ts:Session.marks`)
  - `review`: the list's rows, each named by its value's key: `setTicked` (of some rows, or `"all"`), `retype`,
    `setReach`, which sets how far a row reaches, `remove`, which takes it off the list until the next run finds it, `onlyHere` and `bringBack`, which take that back but for one place, or whole, each on
    its marks and its findings together, as one step of undo; `setEdges`, which moves the edges of one place, found or
    marked (`RowPlaceRef`), and splits and joins rows so that each says what it hides, `merge`, `mergeAsOne`, which makes values one with a main spelling and a type, those of other documents too (`elsewhere` lists them, and `standInsOf` says which stand-in the merge has), `setMain` and `split`; and `skip`, which takes a document past its Auto
    phase with no run (docs/designs/phased-workbench.md, sections 2 and 3)
  - `proposals`: `answer(document, keys, answer)` and `search(document)`, the
    values hidden in other documents that stand readable in a document
    (docs/designs/phased-workbench.md, section 9). `answer` takes `"hide"`,
    which marks every place of each value, or `"keep"`, which keeps each
    visible here; all of `keys` are one step, and a key that is not one of the
    document's proposals, or one it can only hide, is refused with
    `unknown-proposal`. `search` searches the document again (Try again), and
    is refused with `search-failed` when that fails
  - `history`: `undo` and `redo`, per document: of the steps on its marks and
    of its open findings review (docs/designs/review-undo.md) in one order,
    down to the start of the run while one goes
    (docs/designs/phased-workbench.md, section 6)
  - `approval`: `plan`, `confirm`, `cancel` (docs/designs/phased-workbench.md,
    section 7). An approval keeps the redacted file as a version, and changes
    the approved document and the project's hidden values only; the other
    documents are asked about its values as proposals. `plan` holds the
    project, searches every document again, and is refused with
    `proposals-open` while the document has a proposal it must answer, with
    `approved`, `mark-lost`, `stale-handle`, `busy-detecting`, `waiting-for-auto` and
    `findings-dropped`; the document's open findings settle in it; it gives the
    plan's id, and the plan, in the state, opens the dialog while the file is
    written. `confirm` gives the version's number, refused with
    `not-checked-yet` and `save-failed`; `cancel` is refused with `committing`.
  - `versions`: `start`, `discard`, `file` and `show` (section 8): New
    version, Discard draft, a version's file in a mode (`VersionDownload`),
    and its kept file opened to draw.
  - `documents`: `add`, whose result names in `reading` the documents written still to be read, each joining with no marks and then searched for the project's hidden values; `readNext(document)`, which moves one to the front of the reading queue; `retryReading()`, which has a stopped queue read on; and `remove(document)`, which removes a document and its files and cannot be undone, refused with `remove-while-busy` while an operation runs or a run of Auto is on it; the hidden values keep its id in their lists (docs/designs/ocr-and-images.md, T40; docs/designs/phased-workbench.md, section 1)
  - `waiting`: `unlock(password, only)`, which tries a password on the file `only`, or
    with none given on every file that needs one, and adds those it opens as one
    add, with the answer of `documents.add` (`Added`); nothing added and nothing
    refused means it opened none (section 4); and `remove(id)`, which deletes the project's copy of a file that is
    not a document, refused with `remove-while-busy` while an operation runs and
    `newer-release` while a newer release keeps a record of the project
    (docs/designs/password-protected-pdfs.md, section 7). `documents.add` and
    `projects.create` list a PDF that needs a password, rather than refuse it.
  - `viewer`: `open`, `render`, `pageText`, `images`
  - `detection`: `run` (with optional choices for this run only) and
    `stop`, per document: Auto mode's run. `run` resolves once the run has
    started, or with its refusal, after the document's stored page texts are
    read; or at once, with the document in the queue, while another run goes
    (docs/designs/auto-queue.md). `stop` ends the run, or takes the document out of the queue
  - `findings`: `setPlaces` (some of its places, or its more places) and
    `dismissNotice`, per document, stage (`"patterns"` or `"model"`) and
    finding key: that stage's findings review, each change one undo step of
    the review
  - `choices`: `save`, what Auto looks for in the project, its own from then on: the patterns, whether the
    model runs and its kinds
  - `project`: `rename`, the open project's name, saved with the next save.
    The Library's `rename` refuses the open project (`open-here`), since the
    Session would write over it; both take `model/project.ts:projectName`, so
    a name loses its spaces at either end and an empty one is refused
    (`empty-name`)
  - `output`: `setMode`, `apply`, `bytes`
  - `restore`: `text(source)`, in either mode: the reply with each stand-in
    the project ever gave replaced by the text it stood for, as a
    `model/restore.ts:Restored` (the text, the ranges of the restored values,
    their count); `pdf(bytes)`, an AI's PDF restored in the restore worker,
    as a `RestoredPdf` (`id`, `pages`, `bytes`, `count`), or refused with
    `encrypted`, `open-failed` or `restore-failed`; `page(id, page, scale)`, a
    page of it drawn; `close(id)`. A restore is refused with
    `stand-ins-unreadable` while the table can't be read
  - `standIns`: `link(survivor, others)`, every value written with one of
    `others` written with `survivor` from now on; `split(type, key)`, that
    value written with its own stand-in again. Both are for the whole project,
    take effect at once, are not undone, never change what a stand-in
    restores to, and raise the table's revision, so a pseudonymised file kept
    is out of date. Refused with `stand-ins-unreadable` while the table can't
    be read, and with a `LinkRefusal` (below)
  - `labelling`: `link`, `exportGroundTruth`; this `link` pairs a label with
    its value in a document and has nothing to do with the table's links

  It also has `flush()`, `close()` and `projectId`. `flush()` resolves to a
  `boolean`, not a `Result`: `true` when every change so far was written
  (`facade.ts:Session.flush`).
- `TargetInput` is the text pieces from `selectionPieces`, or a drawn box.
- `SettingsChange` is a partial `appearance`, `auto`, `kinds` and `ocr`.
- `IncomingFile` has `name`, `path`, `type`, `read()` and, when known, `size`.
- `AllowancePort`, the account's allowance of documents, which the app
  implements and gives the engine: `budget()`, the number of documents the
  account may still add or `"unlimited"`, and `claim(ids, allOrNothing)`, the
  ids granted or `"unreachable"`.

### `state.ts`

- `EngineState` holds `revision`, `worker` status, `problems`, `library`,
  `model` and an optional `session`.
- `ModelState`: `checking`; `absent`, with whether the user `agreed`;
  `downloading`, `done` bytes of `of`; `ready`; or `failed`, with a
  `DownloadErrorCode` and the HTTP `status` of a fetch that had one.
- `LibraryState` holds `place` (`none`, `browser`, or `folder` with a name),
  `phase` (`none | loading | ready | moving | opening`), `projects` (undefined
  until the first list lands), `settings`, `creating` (while files are made
  into a project: its name, and the chosen document being added, `at` of `of`), and
  the `can` gate for the Library's commands.
- `Problem` and `ProjectSummary` (readable, with `needPassword`, how many of its
  files wait for a password, or `unreadable: "damaged" | "newer"`).
- `WaitingFile`: a file listed in the project that is not a document: its `id`,
  its name, the folder it was chosen from, and its `state` (`WaitingState`),
  `needs-password`, `cannot-clean` with the reader's `code`, or `unusable`.
- `SessionState` holds `project`, `folder`, `waiting`, the `save` status, `operation`
  (including `"updating"`, while documents are prepared again for this
  build), `adding` (the names of the PDFs and image files being added), `approval`, the `open` and `output` handles, `mode`,
  `writtenMarks` and `writtenStandIns`, what `output` was made from and holds, `shownVersion` (the handle of a version's kept file the
  PDF worker holds to draw, as `versions.show` gave it, until another file is
  written there), `warnings` (for each document, what the check found in the last file
  written for it and the mode it was written in, until its next file; docs/designs/warn-never-refuse.md), `standIns` (the Stand-ins tab's rows, below), `can`,
  `proposals`: per joined document from its first search, its
  `DocumentProposals`; `approveRefused`, the code the open document's
  approval is refused with now, when it is; `outOfDate`: the approved documents whose last
  version is outdated, as its pseudonymised file has a stand-in a new one would not (docs/designs/merge-across-files.md, section 2); `toApprove`: per joined document,
  how many values approving it would hide, its ticked findings' among them, and
  how many lost places it has left; `documentStatus`: per document, its removed kinds, the ids of
  its lost marks, and the code it failed to prepare again with, if it did,
  `detection`: per joined document, its `DocumentDetection`, with its place in the Auto queue as `waiting`,
  and `notRun`: the documents whose turn there came and whose run could not start. The operation
  `"joining"` runs while
  a document whose reading ended joins. The project's own choices, `profile` and `model`, are part of
  `project`. `ocr` (`OcrState`) is the reading queue: each document still being
  read, in the order it is read, `waiting`, `reading` on `page` of `of` (its
  pages with pictures) or `stopped`, why the queue stopped, and for
  `interrupted`, at which page; `unread` lists the joined documents with pages
  OCR gave no words, as each joined (docs/designs/ocr-and-images.md, "Shapes
  decided here").
- `DocumentStatus`.
- `StandInRow`: one row of the Stand-ins tab, for a stand-in in use: the
  stand-in, its spellings with its own first (each a key and a text, so a
  spelling can be split off), its record's type, and `reach`,
  its places and documents (`Reach`).
  `SessionState.standIns` holds the rows in Pseudonymise, in the order the
  stand-ins were given, none in Redact, and `"unreadable"` in both modes while
  the table can't be read.
- `DocumentDetection`: a document's `run` (`idle`, or `running` with the stage
  running, the page being searched of how many, 0 while the model stage
  starts, and the run's `stages`), `reviews`, each stage's
  open findings review (`StageReview`: its run, findings, how it ended, absent
  while the model stage still reads, and the pages not searched), `notices`,
  each stage's `RunNotice` about its last run or its dropped findings review,
  `nextUndo` and `nextRedo` (`UndoStep`: an `EditStep`, what the user
  did to the marks, of which value and at which mark, or a `ReviewStep`, what the user
  changed in the open review and on which finding, or a `ProposalStep`, an
  answer to proposals: Hide, or Keep visible in a document in review, of how
  many values, with the value's text when it is one and the first mark Hide
  made), `earlierSteps`, whether
  undo has steps from before the run it does not reach yet, and `can` (`run`, `stop`, and `dismiss` per stage) (docs/designs/model-stage.md,
  Technical Plan, sections 8 and 9, and appendix C).
- `DocumentProposals`: a document's search for where the project's hidden
  values stand in it, `searching`, `done` or `failed` (not checked), and its
  `values`, each a `model/proposals.ts:Proposal`. While it searches, or once
  it failed, `values` are those of its last search, if any.
- `DocumentHandle` and `ApprovalPlan`. A plan holds the `version` it makes,
  `changes`, what it changes by value since the draft began
  (`model/versions.ts:Changes`), `asks`, the other documents that will ask
  about its values, `removed`, `file`, the redacted file being written,
  ready with its check's warnings, or failed, and `committing`; it changes no
  other document.
- `SessionState.can.answer`: whether the open document's proposals can be
  answered, an approved document's too, whose Hide starts a draft.
  `DocumentProposals.inVersion`: for a draft of a later version, the values
  readable in its last version's file, which that file's Download asks about.
  `DocumentStatus.startLost`: the lost marks of what a draft began with.

### `errors.ts`

- `ErrorCode` is the union of:
  - `ReaderErrorCode` and `WriterErrorCode` from [engine/model](../model/README.md);
  - `bad-message`;
  - `PdfClientErrorCode`;
  - the Library, add-file, save and approval codes, among them
    `unsupported-file`, a chosen file that is not a PDF, PNG, JPEG or WebP
    file;
  - a free account's: `free-limit` (the allowance is used up) and
    `count-unreachable` (the server that counts documents did not answer),
    which refuse a chosen file or an import, and `import-over-limit`, whose
    data holds `needed`, the documents of the project the account has not
    added before, and `left`, the documents it has left;
  - `original-missing`, when the open document's original is not in the
    project's folder;
  - `busy-updating`, while documents are prepared again, and for an approval
    of a document whose prepared files are not read yet;
  - `busy-adding`, `busy-approving`, `busy-applying` and
    `busy-joining`, while another operation runs: the app shows them where no
    state disables the control, as when saving the choices or for a dropped
    file;
  - `still-reading`: a command on a document still being read;
  - `remove-while-busy`: a removal refused while work runs on the document;
  - `DetectionErrorCode` from [engine/model](../model/README.md): why a run of
    Auto mode ended as failed;
  - `RestoreErrorCode` from [engine/model](../model/README.md): `restore-failed`,
    an AI's PDF that could not be written or failed restore's check twice;
  - `proposals-open`: an approval refused while the document has a value
    hidden in another document that it has not answered; `search-running`:
    one refused while the document is still being checked for them;
    `search-failed`:
    where the hidden values stand in a document could not be found, so it is
    not checked; `unknown-proposal`: an answer to a key that is not one of
    the document's proposals;
  - `newer-release`: a notice as a project opens whose folder holds
    `.localguard/project-4.json`, a newer release's record that this one
    does not read;
  - `stand-ins-unreadable`: the project's table of stand-ins can't be used.
    It is raised as a notice, with the file's path as `file`, once the project
    has opened, and refuses what would give, link or restore a stand-in;
    it never crosses a worker;
  - `LinkRefusal` from [engine/model](../model/README.md):
    `stand-in-types-differ`, `stand-in-not-linkable` and
    `spelling-not-linked`, a link or a split the table refuses;
  - the refusal codes that the app never shows.
- `PdfClientErrorCode`: `worker-stopped`, `worker-not-running`,
  `unexpected-reply`, `unreadable-reply`, `unknown-request`, `stale-handle`.
- `EngineError` has `code`, and optionally `data` (values its sentence names,
  and where a refusal applies: a 0-based `page` and `boxes`) and `message`.
- `Result<T>` is `{ ok: true, value }` or `{ ok: false, error }`.
- `Refusal` is a file that was not added, with the reason.

## Invariants

These are contracts stated in the type docs. The implementation in
`engine/core` must keep them.

- The engine state is one immutable value. It stays the same object until
  something changes, and `revision` rises on every change
  (`state.ts:EngineState`).
- Commands report failure through `Result<T>` and an `ErrorCode`. The one
  exception is `flush()`, which resolves to `false` when a change did not land.
  The app maps each code, with its `data`, to a sentence. `message` carries a
  sentence that the PDF worker composed, unchanged (`errors.ts:EngineError`).
- Adding, approving, applying, marking confirmed findings, updating documents
  and joining a document run one at a time (`state.ts:SessionState.operation`). A run of
  Auto mode is not an operation: one runs at a time in a project, and the others wait.
- Viewer results (pixels, page text, images) never enter the state
  (`facade.ts:Session.viewer`). A text document's handle, and its cleaned text's,
  hold its sheet as laid out (`state.ts:DocumentHandle.sheet`), which the app draws.
- The cleaned output's bytes stay inside the engine. `output.bytes()` releases
  them for Download (`state.ts:SessionState.output`, `facade.ts:Session.output`):
  the PDF, or for a document made from an image file the image in its own
  format, or for a text document the text.
- The mode, Redact or Pseudonymise, is the Session's and never stored; a project
  opens in Redact. `output.setMode(mode)` sets it and changes nothing else.
  `apply()` and `bytes()` make and return the file in the Session's mode; the
  published `output` and `writtenStandIns` are of that mode only
  (`state.ts:SessionState.mode`). In Pseudonymise `apply()` gives stand-ins
  first and is refused with `stand-ins-unreadable` while the table cannot be
  read, and with `save-failed` unless the table and every pending file are on
  disk.
- Nothing of a restore enters the state, is dispatched or is saved: the reply
  and the result live only in what `restore.text` and `restore.pdf` return,
  and a restored PDF also in the restore worker until `restore.close` or the
  Session closes (`facade.ts:Session.restore`). `can.restore` says whether it is taken.
- The Stand-ins tab's rows are worked out from the marks and never read a
  page. A value of marks that partly overlap counts as found the last time
  stand-ins were given to its document, while it has as many stretches as it
  had then, and not at all before that since the project opened (P15;
  `state.ts:StandInRow`).
- `marks.add` is refused with `stale-handle` once its handle no longer belongs
  to the open document (`facade.ts:Session.marks.add`).
- `marks.addAll` makes a mark at each of its targets, as `marks.add` makes one,
  and they are one step of undo; it adds none when any target is refused
  (`facade.ts:Session.marks.addAll`; docs/designs/search-and-mark.md).
- Retyping a row retypes every place of its value, because a value has one
  type (`facade.ts:Session.review.retype`).
- Approving a document changes no other document. Its values join
  `project.hidden`, and each other document that shows one readable is asked
  about it there (`facade.ts:Session.approval`).
- `proposals.answer` with `"keep"` leaves an approved document approved, and
  makes a step of undo only in a document in review
  (`facade.ts:Session.proposals.answer`).
- No chosen file is left out silently. Each file that is not added comes back
  as a `Refusal` (`errors.ts:Refusal`, DOC-4).
- `IncomingFile.read()` is called only for PDFs and PNG, JPEG and WebP files,
  by type or name, and `.txt` files that are in no folder and not too large, one file at a time, in order
  (`facade.ts:IncomingFile`).
- `close()` saves every change before it releases the project. If the save
  fails, the Session stays open and the result is `save-failed`
  (`facade.ts:Session.close`).

## Side Effects

- None at runtime. The folder exports only types and interfaces.

## Verification

- Run: `pnpm test`. It includes `tsc -p engine/api` and
  `pnpm exec fallow architecture --boundaries`.
