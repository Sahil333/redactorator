# Session

## Overview

The open Session: one project held open for editing. `openSession` builds the
`Session` API (marks, review, proposals, history, approval, versions, documents, viewer, detection,
findings, choices, output, restore, labelling, flush, close) over a project record. Every command passes the gate first; the
state it reads and changes is the `SessionParts` reduced by the
[slices](./slices/README.md) from `SessionChange` records, and the asynchronous
work is done by the [effects](./effects/README.md). The selectors turn the
parts into the published `SessionState`.

## Interface

- `facade.ts`
  - `openSession(host, opening, hold, onClosed): OpenSession`: the Session over
    `opening.project`, holding the `LockHold` until it closes, and holding
    `opening.standIns`, the project's table of stand-ins or `"unreadable"`.
    `opening.newer`: a newer release keeps a record of the project,
    `.localguard/project-4.json`, so no file of a removed document is deleted
    (docs/designs/phased-workbench.md, section 10). `opening.waiting`: the
    project's files that are not documents.
  - `OpenSession`: `session`, `store`, `folder`, `parts`, `hasDemoModel`, set
    for the tour's project, `begin()` and `ocrSettingChanged()`, which has the
    reading queue check the setting.
  - `SessionHost`: what the engine root gives a Session: `state()`,
    `dispatch(from, change, ...effects)`, `client` (`PdfClient`), `codec`
    (`ImageCodec`, the host's image decoder and WebP writer, for image files), `detection`
    (`DetectionClient`), `ocr` (`OcrClient`), `intake`, which gives a file the
    project holds as removed its old id, `allowance` (the
    account's `AllowancePort`, which adding documents claims from) and
    `addCustomType`.
- `changes.ts`
  - `SessionChange`: the union of every change to the Session's state
    (mark commands, `proposalsAnswered`, and the search's
    `proposalsSearching`, `proposalsSearched` and `proposalsFailed`,
    `undo`/`redo`/`restored`, `reviewUndo`/`reviewRedo`/
    `reviewRestored` for the steps of a findings review, approval, adding,
    opening, applying, saving and closing records, and Auto
    mode's: a run, a findings review and notices), `autoSkipped`, `choicesSaved`,
    `projectRenamed`, `standInsGiven`: the table with its new records and
    the values of the stretches found in each document they were given to,
    and `standInsLinked` and `standInSplit`: the table with its new links;
    and the reading's (docs/designs/ocr-and-images.md, "Shapes decided here"):
    `ocrQueued`, `ocrStarted`, `ocrPageDone`, `ocrNext`, `ocrStopped`,
    `ocrPaused`, `ocrResumed`, `joinStarted` and `documentJoined`; and
    `documentRemoved`, which carries the removed file's `held` entry (T40);
    and `waitingListed`, `waitingChanged` and `waitingRemoved`, of the files that
    are not documents.
  - `Edits`: a document's `marks`, its `visible` places and its kept-visible `shown` list.
  - `OutputTag`: what a cleaned file was written from (`document`, `edits`,
    `appearance`, `mode`, and `revision`: the table of stand-ins' revision in
    Pseudonymise, 0 in Redact).
- `gate.ts`
  - `gate(view, command, document?)`: the `ErrorCode` a command is refused
    with now, or `undefined`.
  - `SessionView`: `worker`, `settings`, `model` (the model's state) and
    `parts`, as the gate and selectors read them.
- `settled.ts` (docs/designs/phased-workbench.md, section 6)
  - `settledDocument(parts, document, project?)`: the document as it would be if
    its open findings were settled now, itself with none open. Worked out once
    for its record, its reviews, its lost marks and the hidden values.
  - `settledIn(parts, id)`: the same for a document's id.
  - `settledOn(parts, document, texts, options?)`: what the findings settle to
    on page texts just read, with the stages that no longer read there: for an
    approval, the preview and a new run.
- `selectors.ts`
  - `sessionState(view, folder)`: the Session's part of the published state,
    including `can`, `proposals` (per joined document, from its
    first search), `approveRefused` (the gate's code for approving the open
    document, when it is refused), the Stand-ins tab's rows (`standInRows`)
    and, per document, `detection`.
  - `nextStep(view, document, direction)`: the step undo or redo takes next,
    its tag and the gate's command for it (see Invariants).
  - `validOutput(view)`: the output while it still matches what it was written
    from.
  - `keptFile(view)`: the file kept for the open document while it still
    matches what it was written from, by the same test (`matches`).
- Subdirectories
  - [Slices](./slices/README.md): pure reducers for `SessionParts`.
  - [Effects](./effects/README.md): opening, applying, approving, adding,
    readings, proposals, saving, the rows of the list, and Auto mode's runs, findings reviews and
    choices.

## Invariants

- Every command goes through `allowed`, which returns `session-closed` once
  this Session is no longer the open one, then the `gate` code
  (`facade.ts:openSession`, `allowed`, `view`).
- The gate checks in order: closing (`session-closed`), an unknown document
  (`unknown-document`), found among every document; for `documents.remove`,
  then only whether an operation runs, the document's prepared files are not
  read yet, or a run of Auto is on it
  (`remove-while-busy`, `gate.ts:removing`); for every other command, a document still being read
  (`still-reading`) for `add`, `mark`, `history`, `open`, `apply`, `approve`,
  `run`, the findings commands and `proposals.search` (docs/designs/ocr-and-images.md, T3 and T4), an update or prepared files not read yet
  (`busy-updating`), a run on a document that could not be prepared (its
  reader error code), approval, another running operation, Auto mode (a run, or
  no findings review), for `approve` a search of the document still running
  (`search-running`) or a proposal it must answer (`proposals-open`,
  `gate.ts:answering`), an unreadable table of stand-ins for an apply in
  Pseudonymise, for `restore.text` and `restore.pdf`, and for `standIns.link`
  and `standIns.split` (`stand-ins-unreadable`), the model's state for a run
  the settings ask the model for,
  the PDF worker's status (`worker-not-ready`), and an apply with nothing open
  (`stale-handle`) (`gate.ts:gate`). A restore reads the table only, so nothing
  else refuses it; `restore.page` is a query. A link or a split changes the
  table alone and is taken at any time, while a file is made too: stand-ins are
  given from the table as it is once the values are found, so the link is kept
  (`effects/standIns.ts:giveStandIns`), and the raised revision leaves that file
  out of date.
- An approval holds the project from the press until the end
  (docs/designs/phased-workbench.md, section 7): every command that changes the
  project or its findings, every other operation, and every write or showing of
  a file in the PDF worker is refused as `busy-approving`
  (`gate.ts:waitsForApproval`, `gate.ts:approving`). No other document opens
  until the approval's file is written, since the PDF worker writes the one it
  has open; approving needs its document open (`stale-handle`) and no lost
  mark (`mark-lost`) (`gate.ts:versioning`). An update needed during the hold
  waits for its end (`facade.ts:afterHold`).
- The plan opens the dialog, in the state, while the redacted file is written
  from the planned marks and checked behind it, after the preview's output is
  dropped (`effects/plan.ts`). Confirming keeps the files and `version.json`
  in a new folder under `.localguard/versions/`, each read back, then has the
  save queue write the project record, the plan applied to the record as it is
  then (`save.ts:commit`, `model/versions.ts:withVersion`): that write makes
  the version exist. Cancel works until it begins (`committing`). A folder is
  removed only once the record is known not to have landed; one a closed tab
  left is removed as the project opens. Closing cancels a dialog that waits,
  and waits for a commit under way.
- An approved document, with a version and no draft, refuses marks, ticks,
  runs, undo and approval with `approved` (`gate.ts:approvedAlready`); Hide at
  its gate, `answer`, starts a draft of the next version. Every edit of a
  document with no draft starts one (`slices/marks.ts:withEdits`), and so does
  a run (`runStarted`), which records each stage that ends in it.
  `versions.start` starts a draft from the last version; `versions.discard`
  goes back to it, ending the draft's findings with their files and the
  document's undo, its lost marks those of what the draft began with
  (`effects/versions.ts`). A version's kept file is read against its hash with
  no document open; its pseudonymised file is made the first time it is shown or downloaded, for
  the open document, from the version's marks placed again on the current
  text, kept, read back and recorded before it is handed over.
- `history`, `open`, `apply`, `approve`, `choices.save`, `review.skip`
  and `project.rename` are refused while an apply runs or documents are added
  (`gate.ts:oneOperation`, `busy`); `documents.add` has its own codes
  (`gate.ts:addRefused`).
- One run at a time in a project; one asked for meanwhile waits in the Auto queue
  (docs/designs/auto-queue.md). A second run on a document a run is going on is refused with
  `busy-detecting`, and so is approving it; on one that waits, both are refused with `waiting-for-auto`
  (`gate.ts:detecting`). Its marks are changed at any time,
  and a changed mark resolves the review's rows again (below); undo and redo
  stop at the start of the run while it goes (`selectors.ts:nextStep`).
  Undo and redo of the review's own steps have a command of their own
  (`reviewHistory`, docs/designs/review-undo.md): taken during a run, refused
  with `no-findings` when no review is open; `setPlaces` with `no-findings` when no review of its stage is
  open, and is taken during the run (`gate.ts:detecting`,
  docs/designs/model-stage.md, Technical Plan, section 8, and appendix C).
- When the choices in force (`model/project.ts:choicesOf`: the project's own, else the settings', else
  what we ship; or those a run is given for itself) run the model and at least one kind is
  on (`model/kinds.ts:modelKinds`; with none on a run has the pattern stage
  alone, T27), a run is refused while the model is not `ready`:
  `model-checking`, `model-absent`, `model-downloading` or `model-failed`, by its state (`gate.ts:needsModel`,
  docs/designs/model-stage.md, Technical Plan, section 13). A document's
  `can.run` is `true` or the code its run is refused with.
- `detection.run` reads the choices once, at the press, and asks the gate again once the stored page texts
  are read (`effects/detect.ts`).
- Every record the Session dispatches also tells the findings review, which
  resolves an open review again when the record changed its document's marks,
  told by the count of its edits, or placed them again
  (`facade.ts:openSession`, `dispatch`).
- The reading queue (`effects/ocrQueue.ts`) reads the documents still being
  read, one at a time, in the order the record lists them, unless the user
  moved one to the front (`documents.readNext`); `documents.retryReading` has
  a stopped queue read on. It starts when `begin` has queued every document
  still being read, once the update has settled, and halts while documents are
  prepared again (T13, T16). A join is the operation `joining`: it starts only
  when no other operation runs, and while it runs every command that starts an
  operation is refused with `busy-joining` (T14).
- `documents.remove` (`effects/remove.ts`, T40) asks the queue to forget the
  document, which ends a reading of it as closing does, any answer in flight
  dropped, asks the gate again, and then, in the same task, dispatches
  `documentRemoved`, so the queue cannot pick it up between. The record is
  saved first, then the stored words and findings files are removed through
  the save queue, and only once those have landed its prepared files and
  original. Every slice drops what it holds for the document, the values
  stand-ins found in it included; the table of stand-ins keeps every
  record. Adding waits for a removal under way before it clears and writes
  a removed file's id again (`effects/add.ts`). Closing waits for a
  removal under way. With `opening.newer` set, the record is saved and no
  file is deleted, neither by the removal nor by adding the file again
  (docs/designs/phased-workbench.md, section 10).
- `waiting.remove` (`effects/waiting.ts`) deletes a waiting file's copy, and
  only then takes it off the list. It is refused with `remove-while-busy` unless
  the operation is `idle`, and with `newer-release` when `opening.newer` is set.
  Adding a file that needs a password, and closing, wait for it as for a
  document's removal (docs/designs/password-protected-pdfs.md, section 7).
- The OCR worker and the model worker are never alive together (T17). Before
  a run's model stage starts its worker, the Session dispatches `ocrPaused`,
  lets the page in hand finish, and ends the OCR worker, with a layer step in
  hand, the update's included; when the stage ends it dispatches `ocrResumed`,
  and the reading picks up and an update's layer step goes on
  (`facade.ts:openSession`, `heavy`; `effects/ocrQueue.ts`, `pause`;
  `effects/reprepare.ts`). The pattern stage alone stops no reading.
- Closing waits for the update, then ends the reading in order, taking the
  mark off the page in hand before it ends the OCR worker (T13).
- Closing stops a run and ends the detection worker first; the run's hits are
  lost. It ends the restore worker too, and every restored PDF it held (`facade.ts:close`).
- An open findings review holds nothing back (docs/designs/phased-workbench.md,
  slice 5). The gate judges approving, its lost marks and the proposals on what
  the document would settle to (`gate.ts:versioning`, `answering`,
  `selectors.ts:proposalsState`, `settled.ts`): a ticked finding answers a
  proposal at the places it hides and stands for a lost mark whose text it marks
  again; an unticked one does neither. `toApprove` counts the values and lost
  places the same way, but while a run goes on the document, of its marks alone.
- An approval settles the findings in its plan alone, on the page texts it just
  read, and `approved` lands them and ends their reviews
  (`effects/plan.ts:work`); a cancelled one leaves ticks, edges, merges and undo
  as they were. The preview is written from the same (`effects/apply.ts`), also
  while a run goes. Findings that no longer read in the texts are dropped with
  the notice `text-changed`, and the approval, preview or run is refused with
  `findings-dropped`; asked again it goes on without them.
- A new run settles what an earlier one left open (`effects/detect.ts:run`,
  `effects/findings.ts:settleBefore`), in this order: every refusal of a run;
  one `findingsSettled`, which ends the reviews and the document's undo; the
  save, whose failure refuses the run with `save-failed`; the gate once more;
  both stages' hits and state files deleted; the start. With nothing to settle,
  undo stays. So a run cut short never brings an earlier run's findings back.
- While documents are prepared again for this build, `add`, `mark`, `history`,
  `open`, `apply`, `approve`, `confirm` and `addDocuments`
  and Auto mode's commands are refused with `busy-updating`
  (`gate.ts:waitsForUpdate`). `approve`, `detection.run` and the `findings`
  commands are also refused with it for a document whose prepared files are
  not read yet: the approval dialog lists what preparing it removed, and Auto
  mode reads its page texts (`gate.ts:waitsForPrepared`).
- When the Session becomes the open one, `begin` reads each document's
  prepared files in the tag folder, places its marks again on that text, and
  starts the update when the project was just migrated or any document's
  files are missing or damaged (`facade.ts:begin`). Closing waits for the
  update. It also starts reading every document's findings files at once, and
  opens a document's stored findings review, or shows its stored notice (an
  approved document's files are deleted instead), as
  its marks are placed, with its files already read, so no run can start on
  it before; a document the update prepares again, whichever command started
  the update, opens its review once that is done (`facade.ts:prepared`). No
  run starts.
- `history`, `apply` and `approve` need the PDF worker started; a mark needs
  only the page text the Session holds and is refused only while the worker is
  starting; `documents.add` is refused with `worker-not-ready` once the worker
  has stopped (`gate.ts:needsWorker`, `gate.ts:waitsForWorker`).
- `history.undo` and `redo` act on the step `selectors.ts:nextStep` names, of
  the document's marks or of its open findings review
  (`effects/findings.ts:step`): undo takes the newest of the two histories'
  steps, redo the one undone last. While a run goes on the document they stop at
  the counter kept as the run started
  (`slices/undoOrder.ts`), and `DocumentDetection.earlierSteps` says whether
  steps to undo lie behind it. With no step to take they still ask the gate for
  `history` and return its refusal, or success, and change nothing
  (`facade.ts:openSession`, `step`).
- An output is valid only while the open document, its edit count, its findings'
  count (`slices/output.ts:reviewed`), the appearance (by identity), the mode and, in Pseudonymise, the table's revision
  match its tag, and the PDF worker has not stopped
  (`selectors.ts:validOutput`). `output.bytes` returns `stale-handle` otherwise
  (`facade.ts`, `output.bytes`). For a document made from an image file it
  returns the output's `image`, the cleaned file in the document's format;
  otherwise the PDF.
- A written file is given out with what its check found: the PDF worker's
  findings, and for an image file the check on its final bytes
  (`effects/cleanedImage.ts`), joined in one report (`effects/apply.ts`). The
  report reaches the published state as `warnings`, by document, and stays
  there until that document's next file (docs/designs/warn-never-refuse.md). A
  finding refuses the file only when its code's switch in `checkRules` is
  `"refuse"`.
- A kept file is shown again only by `output.apply`, and only while the same
  test passes for its tag (`selectors.ts:keptFile`, `matches`); a kept file
  whose tag no longer matches is never shown or downloaded, and the file is
  made again (`effects/apply.ts:applyOutput`).
- The Stand-ins tab's rows are worked out in Pseudonymise only, from each
  document's marks without its lost ones (`model/stretches.ts:markedValues`),
  its ticked findings' among them; while a run goes on it, from the values its
  last file was made from.
  A stretch of marks that partly overlap takes the value `standIns.found` holds
  for it, by its place in the document's stretches, only while the document
  has as many stretches as then; otherwise it is left out
  (`selectors.ts:documentStandIns`). An approved document keeps the stand-in its kept file has for a value that
  another document merged since (docs/designs/merge-across-files.md, section 5).
- `marks.add` and `marks.addAll` (both `facade.ts:addMarks`, one `markAdded`
  record of every new mark, so one step of undo) then spread the new marks to
  the other places of their values in the document (`effects/spreadHere.ts`): by a type's name every
  place is ticked; by "Only here" (`reach: "here"`) only a value not listed before spreads, its other
  places left visible, and a place a mark already hides changes nothing
  (docs/designs/phased-workbench.md, section 3, rules 3 and 4),
  whose `markSpread` record amends every step that holds the marks. They refuse a handle that is not
  the open one (`stale-handle`) and a
  text piece whose offsets fall outside its page's text, or a box that is empty
  or off the document's pages (`facade.ts:fits`, `facade.ts:targetOf`).
- Every change to the project record is dispatched through `change`, which
  schedules a save (`facade.ts:openSession`, `change` with `saving.changed`).
- Closing lets a mark's spread within its document land first, then a running add or approval plan, cancels a plan
  waiting for its heads-up, and releases the lock only after the save
  succeeds; a failed save dispatches `closeFailed` and keeps the Session open
  (`facade.ts:close`).
- Each mark records its `source`: `manual` for a hand mark of a new value,
  `pattern` or `model` for a finding that settled, `project` for Hide at the gate.
- `review.*` name a row of the list by its value's key and act on its marks and its findings as one
  step of undo (`effects/rows.ts`): a step in each history, of one number, undone and redone together
  (`selectors.ts:nextStep`, `isBoth`). A hand mark of a value Auto found takes the finding's `source`, and one of a value listed
  already its row's, so a row keeps its section (`facade.ts:addMarks`, `model/places.ts:rowSource`).
- `review.skip`, and a first mark by hand, start a first draft with `skipped`, which stays once that mark is undone
  (`model/project.ts:withSkipped`). Skip is refused with `has-draft` past Auto `busy-detecting` during a run and `waiting-for-auto` while one waits.
- `review.remove` takes a row off the list, every place of it, hidden or left visible, and what the open
  reviews have of its value, also what the run going finds of it later (`effects/removals.ts`, `effects/findings.ts`). Its places stay in `visible`,
  marked `removed` (`model/removals.ts`), so the document answers for the value at the gate, and `review.bringBack` can put them back. The next
  run that finds the value offers it again, unticked: `removedFound`, which is no step and changes the steps kept too. `review.onlyHere` replaces the
  removal just made by one of its places, in the same step. A key in `shown`, of
  a value answered Keep visible, counts as an answer, and marking the value again takes the key off (`slices/marks.ts:withEdits`).
- `review.setEdges`, `merge`, `mergeAsOne`, `setMain` and `split` (`effects/shape.ts`) shape the rows of the open document or another: each
  works on the page texts it holds, or reads them, waits for a mark that is still spreading, and lands whole as one
  `rowsShaped`, one step of undo. A found row that is moved, merged as a Concatenate merge or as one value, or removed, settles in the same step
  (`settled.ts:settledOn` with `only`) and leaves its review as a removed row does. A press on the same edge joins
  the step before it (`nudged`). Refused with `unknown-mark` or `unknown-row`, and `search-failed` where the texts
  can't be read.
- Rows of a One value merge are listed in the document's `oneValues` (`model/oneValues.ts`), each still a row by its own text. A
  command on one of them acts on all (`rowsWith`), and they always have one type. The merges of every document count for a file's
  stand-ins (`model/acrossFiles.ts`), so a kept file is made again once another document's change (`selectors.ts:matches`).
- `marks.setHidden` and the row commands pass the gate as `mark`, so an approved document takes
  none; they are refused with `unknown-mark` and `unknown-row` for what the document does not have.
  `marks.places` passes it as `query` and counts with `effects/spreadHere.ts:others`.
- `proposals.answer` passes the gate as `answer`, and `proposals.search` as
  `search`, which waits for an update and for the document to join
  (`gate.ts`). Each document's latest search wins, an approval's own search
  among them: one that lands after a later search of the same document
  started is dropped (`effects/proposals.ts:land`).
- A document's proposals are searched as the project opens (after the update,
  when there is one), for each document added or joined after OCR, after an
  update, and in each approval's plan. Nothing of a search is stored
  (`facade.ts:begin`, `effects/proposals.ts:landed`).

## Side Effects

- Project storage through `Store`: the project record is saved on every
  record change, and originals, texts and images are read and written by the
  effects (see [effects](./effects/README.md)). The saver writes the findings
  files and the table of stand-ins with `file()`.
- PDF worker calls through `SessionHost.client` (`PdfClient`), made by the
  effects. Image decoding and WebP writing through `SessionHost.codec`
  (`ImageCodec`), made by `effects/apply.ts`, `effects/ocrQueue.ts` and
  `effects/reprepare.ts`. `SessionHost.detection` makes none yet: until the detection worker
  exists, `createEngine` gives the Session the stand-in `notStarted`.
- Restore worker calls through `SessionHost.restore` (`RestoreClient`), made by
  `effects/restore.ts`. Nothing of a restore is dispatched.
- Dispatches `SessionChange` records to the engine root through
  `SessionHost.dispatch`.
- `SessionHost.addCustomType` adds a mark type the user typed to the settings
  (`facade.ts:rememberType`).
- `LockHold.release()` and `onClosed()` run once a close's save succeeds
  (`facade.ts:close`).
- No network requests are made in this directory or its subdirectories.

## Verification

- Run: `pnpm test`
