# Session slices

## Overview

The pure reducers for the open Session's part of the engine state. Each slice
takes its part and a `SessionChange` (from [`../changes.ts`](../changes.ts)) and
returns the next part, in most slices the same object when nothing changed
(see Invariants for where `history` differs). `session` in
`index.ts` combines the slices into `SessionParts`. No slice reads storage, calls
the PDF worker or dispatches; the effects in [`../effects`](../effects/README.md)
and the facade do that.

## Interface

- `index.ts`
  - `SessionParts`: `record: HistoryPart<MarksPart, Edits, MarkStep>`, `operation: OperationPart`,
    `viewer: ViewerPart`, `output: OutputPart | undefined`, `kept: KeptPart`,
    `warnings: WarningsPart`,
    `approval: ApprovalPart | undefined`, `documents: DocumentsPart`,
    `detection: DetectionPart`, `findings: HistoryPart<FindingsPart, ReviewEdits, ReviewStep>`,
    `autoQueue: AutoQueuePart`, `undoOrder: UndoOrderPart`, `standIns: StandInsPart`, `ocr: OcrPart`,
    `proposals: ProposalsPart`, `waiting: WaitingPart`.
  - `firstParts(project, table, waiting)`: the parts of a freshly opened Session, with
    the project's table of stand-ins as read, or `"unreadable"`, and its waiting files.
  - `session(parts, change)`: the combined reducer; returns `parts` itself when
    every slice returns its part unchanged. It gives both histories the
    counter of `undoOrder`, and has a new step in one clear the redo of the
    other (`histories`).
- `history.ts`
  - `HistoryPart<P, S, T>`: `present` (the wrapped part) and `steps`, a
    per-document map of `past` and `future` steps: each its `number` in the
    order of undo, which it keeps as it is undone and redone, its `snapshot`
    `S`, its `tag` `T` and the `join` token it was made with.
  - `Keeping<P, S, T>`: how a history keeps its steps: `stepping`, the record
    that undoes or redoes; `undoable`, the document an undoable record
    changes, its tag, worded from the record and the wrapped part before it,
    and its `join` token; `snapshot`; `restored`, the record
    that brings a snapshot back; `amended`, how a record changes a document's
    snapshots in place, adding no step and keeping redo; `ends`, the documents
    whose history a record ends.
  - `history(inner, keeping)`: wraps a slice with per-document undo and redo.
    The reducer it returns also takes the counter, and gives back with the
    part the document of a step the change made (`isNew`), undid or redid.
  - `withNoHistory(present)`, `stepsOf(part, document)`,
    `withoutRedo(part, document)`.
- `undoOrder.ts` (docs/designs/mark-during-review.md, section 3)
  - `UndoOrderPart`: the `counter` of steps made, undone and redone on any
    document, which only goes up, and per document the `limits`: the counter
    as its last run started.
  - `firstUndoOrder`, `undoOrder(part, change, stepped)`.
- `index.ts`: `marksKeeping`, the marks' history: a snapshot is a document's
  `marks`, `visible` and `shown` (`Edits`), its tag a `MarkStep`: an `EditStep`, which
  says what the user did, the value, unless it is a box, and the id of its
  first mark, a new mark's from the record and the others' from the marks
  before it (`editStep`); a `ProposalStep`, an answer to proposals: its
  answer, how many values, the value's text when it is one value with text,
  and the first mark Hide made (`answerStep`).
- `findings.ts`: `reviewKeeping`, the history of a document's findings
  reviews (docs/designs/review-undo.md): a snapshot is each open stage's
  `changes` (`ReviewEdits`), its tag the record's `ReviewStep`; `reviewUndo`
  and `reviewRedo` step; it ends once the document has no open review.
- `marks.ts`
  - `MarksPart`: `project` (the project record as saved) and `edits`, a
    per-document edit counter.
  - `firstMarks(project)`, `marks(part, change)`.
- `operation.ts`
  - `OperationPart`: `operation`, `save` (typed from `SessionState` in
    `engine/api/state`) and `closing`.
  - `firstOperation` (`idle`, `saved`, not closing), `operation(part, change)`.
- `viewer.ts`
  - `ViewerPart`: `handle` of the document open in the PDF worker and its
    page `texts`.
  - `firstViewer`, `viewer(part, change)`.
- `output.ts`
  - `OutputPart`: `tag` (`OutputTag`), the cleaned file's `bytes`, `shown`
    (`DocumentHandle`), and `written`, the stand-ins it holds; for a document
    made from an image file, `image`, the cleaned file in its format, which is
    downloaded, while `bytes` is the PDF it was drawn from, which is shown.
  - `output(part, change)`: set by `applied` and `keptShown`, each of which
    carries `image` when there is one.
  - `KeptPart`: the last file made for each document, oldest first, at most
    four (docs/designs/pseudonyms-and-restore.md, decision 51).
  - `kept(part, change)`: `applied` and `keptShown` put the document's file
    last and push out the oldest past four; `reanchored` drops its
    document's; `updateStarted` drops them all.
  - `WarningsPart`: for each document, the `FileWarnings` of the last file
    written for it, while its check found anything
    (docs/designs/warn-never-refuse.md).
  - `warnings(part, change)`: `applied` sets its document's, or removes them
    when the check found nothing; `documentRemoved` removes them. Nothing else
    changes them: they stay when the marks or the mode change, until a file is
    written again, and a kept file shown again brings none.
  - `mode(part, change)`: the Session's mode, set by `modeSet`; Redact in
    `firstParts`.
- `proposals.ts` (docs/designs/phased-workbench.md, section 9)
  - `ProposalsPart`: per joined document, from its first search until it is
    removed, its `search` (`searching`, `done` or `failed`) and `standing`,
    where the project's hidden values stand in it as its last search that
    landed found (`model/proposals.ts:Standing`). `firstProposals` is empty.
  - `proposals(part, change)`: `proposalsSearching` and `proposalsFailed` set
    each of their documents searching or failed, keeping its last `standing`;
    `proposalsSearched` sets each document it names done, with what was
    found; `documentRemoved` drops its document; `updateStarted` sets every
    document searching with nothing found, since the places found may sit at
    offsets this build no longer reads, so nothing is proposed or answered
    until the search after the update lands. The searcher
    (`effects/proposals.ts:landed`) drops any search under way as the update
    starts.
  - `proposalsIn(project, document, part)`: the document's
    `DocumentProposals`, worked out with `model/proposals.ts:proposalsOf`, or
    undefined before its first search. It is worked out again only when the
    document, its search, the project's hidden values or the number of
    documents change.
- `approval.ts`
  - `ApprovalPart`: the `plan` whose dialog is open, with its file's state
    (`approvalFile`) and whether its record is being written
    (`approvalCommitting`), the record it was worked out `from`, and the
    `project` record it makes (docs/designs/phased-workbench.md, section 7).
  - `approval(part, change)`.
- `ocr.ts` (docs/designs/ocr-and-images.md, T12)
  - `OcrPart`: the queue's `order`, the document being read, each document's
    progress (`done` of `of` pages with pictures), why the queue stopped and,
    for `interrupted`, at which page, the joined documents with pages not
    read (`Unread`, one object each time they are named), and whether a model
    stage has paused the reading (T17).
  - `firstOcr`, `ocr(part, change)`: `ocrQueued` adds documents at the end of
    the order; `ocrStarted` sets the one being read and its progress and clears
    a stop; `ocrPageDone` counts a page; `ocrNext` moves a document to the
    front; `ocrStopped` stops the queue; `documentJoined` takes its document out
    and names its pages not read; `documentPrepared` with `unread` names a
    document's pages whose layer could not be written again; the run's last
    `runEnded` names its document's pages not read again, as this Session knows
    them or else as its `unread` from the stored words (section 16);
    `ocrPaused` and `ocrResumed` set and clear the pause.
- `documents.ts`
  - `DocumentsPart`: per document, its removed kinds, lost marks and failed
    preparation, set by `documentPrepared` and `preparationFailed`.
  - `firstDocuments`, `documents(part, change)`.
- `detection.ts`
  - `DetectionPart`: per document, its run of Auto mode and, per stage, the
    notice about its last run or its dropped findings review.
  - `firstDetection`, `detection(part, change)`: `runStarted` sets the run
    running its stage on page 1, with the run's stages, and clears every
    stage's notice; each `pageSearched` of that stage moves it to the next
    page; `runEnded` sets it idle, unless it names the model stage as `next`,
    which then runs, on page 0 until `modelLoaded` moves it to page 1, and in a text
    each `partRead` says how much of it is read (`parts`);
    `noticeSet` sets a stage's notice, which the next `runStarted` or
    that stage's `noticeDismissed` clears. `findingsSettled`, `approved` and
    `findingsClosed` clear every notice of the document that says only that a
    stage read every page and found nothing: the run found something.
- `autoQueue.ts` (docs/designs/auto-queue.md)
  - `AutoQueuePart`: `waiting`, the runs that wait (`QueuedRun`: a document and what its run looks for, as chosen
    at the press), in the order asked for, and `notRun`, the documents whose turn came and whose run could not
    start, with the code.
  - `firstAutoQueue`, `autoQueue(part, change)`: `runQueued` adds one at the end; `runUnqueued`, `runStarted`,
    `runNotStarted`, `draftDiscarded` and `documentRemoved` take the document out. `runNotStarted` lists it in
    `notRun`, until `runQueued`, `runStarted`, `approved` or `documentRemoved` of that document.
- `findings.ts`
  - `FindingsPart`: per document with an open findings review, each stage's
    `OpenFindings`: the run's id, hits, the characters of the pages that hold
    them, the page texts they stand in with where each value stands (`SearchedText`), how it ended and pages not searched, the user's changes by finding
    key, the resolver's findings, and for the model stage what the pattern
    stage of its run owns (`owned`), which resolving it again leaves out.
  - `firstFindings`, `findings(part, change)`: `findingsOpened` opens a
    stage's findings review, or, while the model stage reads, replaces it with
    the pages read so far (`ended` absent until the stage ends);
    `findingChanged` merges each stage's change into the changes of each of
    its keys, `reviewRestored` sets each open stage's changes to those of an
    undo or redo's snapshot, `findingsResolved` replaces its findings, `findingsClosed` ends the
    reviews of the stages it names, and `findingsSettled` and `approved` every review of the document.
  - `agreedReviews(reviews)`: the reviews as the user sees them, one tick for each place whichever
    rows of either stage list it (`model/findings.ts:agreed`).
- `standIns.ts` (docs/designs/pseudonyms-and-restore.md, Technical Plan,
  section 3)
  - `StandInsPart`: the project's `table` of stand-ins, or `"unreadable"`; its
    `revision`; and per document, the values of the stretches `found` the last
    time stand-ins were given to it; and `kept` (`KeptStandIns`), the stand-ins of each version's
    kept pseudonymised file, one for each place, which have gone out.
  - `firstStandIns(table)`, `standIns(part, change)`: `standInsGiven` takes
    the new table, raises the revision by the number of new records, and sets
    the values found in each document it names; `standInsLinked` and
    `standInSplit` take the table with its new links and raise the revision
    by one. Neither is undoable: undo and redo change marks only.
    `standInsRead` and `versionFileKept` add to `kept`.
    `documentRemoved` drops the document from `found` and `kept` only: the table keeps
    every record (docs/designs/ocr-and-images.md, T40).
- `waiting.ts` (docs/designs/password-protected-pdfs.md)
  - `WaitingPart`: the project's files that are not documents, in order;
    `waiting(part, change)`: `waitingListed` adds at the end, `waitingChanged`
    gives one a new state, and `waitingRemoved`, and `documentsAdded` with its id,
    take one out.
- `maps.ts`: `without(part, document)`, a per-document map with no entry for
  the document, which the slices use on `documentRemoved`.

## Invariants

- Slices are pure. `index.ts:session`, `operation.ts:operation` and
  `viewer.ts:viewer` return their input part when the change does not affect
  it. `history.ts:history` does so only for a change that is neither undoable
  nor ends a history that has steps: an undoable change always returns a new
  part, even when the wrapped slice changed nothing, and so does one that ends
  a document's steps.
- `markAdded` and `findingsSettled` also drop the lost marks they `replace`,
  which the facade and the findings effect work out: the document's lost marks
  of the same letters on a page a new mark shares (`engine/model/marks.ts:markedAgain`;
  CUJ 7). One `markAdded` carries every mark of a search's Mark all.
- Only `markAdded`, `markRetyped`, `rowsShaped`, `placesHidden` and `reachSet`, tagged `edit`,
  and `proposalsAnswered`, tagged `proposal`, are undoable on the
  marks (`index.ts:marksKeeping`). `proposalsAnswered` with `"keep"` is
  undoable only in a document in review (`index.ts:answerStep`, by
  `marks.ts:answerKind`, which `marks.ts:answered` keeps it by too). `linked` is labelling data,
  and Keep visible in a document not in review changes nothing a file is written
  from: neither is undone, counts as an edit or starts a draft
  (`marks.ts:edited`, `marks.ts:answered`, `marks.ts:withEdits` with
  `kind: "note"`). So Keep visible leaves an approved document approved. Every
  edit of a document with no draft starts one, which begins with what the
  document held before it (`model/project.ts:withDraft`): a first draft with
  nothing, or a draft of the next version with the last one's marks, visible
  places and kept-visible keys. Undoing it leaves the draft.
- `approved` lands the plan on the record as it is (`model/versions.ts:withVersion`):
  the document gets its version and no draft, and the hidden values are the
  plan's. `draftStarted` and `draftDiscarded` start a draft of the next version,
  and go back to its start; `draftDiscarded` counts an edit and ends the
  document's undo, and its lost marks become those of what the draft began
  with (`documents.ts`). `versionFileKept` adds a file made later to its
  version's entry; its check's warnings come with its download, so
  `output.ts:warnings` stays the preview's. `runStarted` starts a draft, and `runEnded` records
  each stage that ends in it, for the report. All of them change the record,
  so they are saved (`operation.ts:changesRecord`).
- `outputDropped` drops the preview's output: the PDF worker holds one file,
  and an approval's takes its place. `versionWriting` drops it too, as a
  version's file is made or shown, and is an operation (`"applying"`) until
  `versionWritten`, which ends only that one. `approved` and
  `draftDiscarded` drop the document's kept preview file.
- `findingsSettled` adds its marks and visible places, and its `rejected` keys to the document's
  list. The marks reach every place, so a row that reached only here reaches every place again
  (`model/places.ts:reachesHere`). It ends the document's undo in both histories: an older step would
  bring back marks without the settled ones.
- An undoable change records a snapshot of the document's `marks`, `visible` and `shown`
  before it, or of its open reviews' changes, clears that document's redo in
  both histories, and keeps at most `HISTORY_LIMIT` (100) steps per document in
  each (`history.ts:history`, `index.ts:histories`). A change with a `join`
  token equal to the newest step's, while that step's number is still the
  counter, so while nothing was made, undone or redone since on any document,
  keeps that step's snapshot and number: an edge moved letter by letter from
  the keyboard is one step. A
  `markSpread` amends every snapshot that holds its marks, so a mark and the
  places it spread to are one step (`index.ts:marksKeeping`).
- A change of a row with marks and findings makes a step in each history, of one number (`isHalf`). Where
  one of the two is gone, dropped as the oldest or ended with its document's marks, the other goes too, with every
  step reached only through it (`history.ts:withWholeSteps`).
- `rowsShaped` sets the lists a moved edge, a merge or a Split gives: `marks`, `visible`, `shown`,
  `rejected` and `oneValues`, whole; so do a removal, Bring back and a One value merge. What a place is merged with is on the mark, so it is undone and redone with it.
- Undo and redo reach the wrapped slice only as a `restored` change, or in a
  review a `reviewRestored` one, which sets the changes of each stage still
  open (`history.ts:step`). Restoring keeps each mark's current `linkId`
  (`marks.ts:restored`).
- The counter is never worked out from the steps there are: `approved` empties
  a document's history, and the numbers of the steps made after it would start
  again below the document's limit, out of reach of undo (`undoOrder.ts`).
- `approved` removes the undo and redo history of the approved document, the
  one document it changes, and `reanchored` that of its document, as the snapshots hold offsets this
  build no longer reads (`history.ts:history`).
- `documentRemoved` (docs/designs/ocr-and-images.md, T40) removes its document
  from the record with `withoutDocument`: the file joins `held`, the hidden
  values keep its id in their lists, and its edit count goes; it changes the record,
  so it is saved (`marks.ts`, `operation.ts:changesRecord`). Every other slice
  drops what it holds for the document: its undo and redo
  history and limit, its output and kept file, the open document when it is the one,
  its findings reviews, its run and notices, its prepared status, and its
  place in the reading queue with its progress and pages not read; a queue
  stopped for a page of it interrupted twice is no longer stopped; and the
  values stand-ins found in it (`standIns.ts`), while the table of stand-ins
  keeps every record, and its search for proposals (`proposals.ts`).
  `approval.ts` holds nothing for it, as removal is refused during an
  approval's hold. `documentsAdded` takes the ids it adds out of `held` and
  off every hidden value's list (`withDocuments`).
- `documentJoined` removes its document's `ocr` field and changes nothing
  else of it: it joins with no marks. It counts an edit, and it changes the
  record, so it is saved (`marks.ts:joined`, `operation.ts:changesRecord`).
  `joinStarted` sets the operation `joining`, which `documentJoined` and
  `ocrStopped` end; neither ends any other operation, such as an update that
  started meanwhile.
- `reanchored` replaces a document's marks, visible places and what its draft
  began with without counting an edit; an approved document stays approved,
  its files kept (`marks.ts:reanchored`). It changes the project record, so it
  is saved (`operation.ts:changesRecord`).
- `updateStarted` and `updateFinished` set and clear the operation
  `"updating"`; `updateStarted` also drops the output, whose working copy may
  be made again (`operation.ts`, `output.ts`).
- An `edit` sets the document's `review` to `"in-review"`; a mark on a value
  drops that value from the document's kept-visible `shown` list
  (`marks.ts:withEdits`). A `restored` change, so an undo or redo, is applied
  as an `edit` and does the same (`marks.ts:restored`).
- `markRetyped` acts on every place of the rows it names, hidden or left visible, matched by `rowKey` (`marks.ts:edited`).
- `removedFound`, the removals a run found again, is a note: it is no step, and it changes the lists in every step kept, so
  that no undo takes the values off the list (`index.ts:marksKeeping`).
- `markAdded` with `reach` "every" ticks every place of its values and sets their rows to reach every
  place; with "here" it ticks its one place (`model/places.ts:withMarked`). `placesHidden` moves places
  between `marks` and `visible`, and `reachSet` sets a row's reach, "every" ticking every place
  (`model/places.ts:withHidden`, `withReach`). No place is ever in both lists.
- `proposalsAnswered` with `"hide"` adds its marks, takes the values' places out of `visible` and sets
  their rows to reach every place; with `"keep"` it adds its places to `visible`, and the
  keys it has no place for to `shown` (`marks.ts:answered`). It changes the record, so it is saved (`operation.ts:changesRecord`).
- Each document's edit counter rises on every edit, `restored`, `approved`
  (for the approved document), `documentsAdded` and `documentJoined` (`marks.ts:marks`,
  `marks.ts:counted`). The facade's output validity check compares against it.
- Every change that alters the project record sets `save` to `"saving"`
  (`operation.ts:changesRecord`, `operation.ts:saveAfter`); `saved` and
  `saveFailed` set `"saved"` and `"failed"`. `filing`, a findings file
  waiting to be written, sets `"saving"` too.
- `operation` moves only on the changes listed in `operation.ts:operationAfter`
  (for example `planned` to `"confirming"`, `applyStarted` to `"applying"`).
- `choicesSaved` sets what Auto looks for in the project, and `projectRenamed` its name.
  Neither is an edit: neither is undone, raises an edit counter or changes a
  review state. They and `findingsSettled` change the project record, so they
  are saved
  (`marks.ts:marks`, `operation.ts:changesRecord`).
  `closeStarted` sets `closing`; `closeFailed` clears it
  (`operation.ts:closingAfter`).
- `reviewed` (`output.ts`) counts, per document, what its findings changed of a
  file made from it: a tick, a type, an edge or a merge, the undo of one, a
  review dropped, and a stage that ended; not a page read.
- The output is dropped on `opening`, `applyStarted` and `updateStarted`,
  and on `reanchored` for its document (`output.ts:output`). A kept file
  outlasts `opening`, and goes on `updateStarted`, or `reanchored` for its
  document, since those can change the working copy or the marks without
  raising the edit count (`output.ts:kept`). Kept files are in memory only. The waiting approval ends on `approved`,
  `approvalFailed` and `approvalCancelled` (`approval.ts:approval`).
- A page text is kept only when its `handle` is the one open
  (`viewer.ts:viewer`, `pageTextLoaded`).
- An unreadable table of stand-ins stays unreadable until the project closes:
  `standInsGiven`, `standInsLinked` and `standInSplit` change nothing then,
  so no stand-in is ever given or linked over a
  table that could not be read (`standIns.ts:standIns`). The revision is not
  stored and starts at 0 when a project opens.

## Side Effects

- None. The slices only build new state objects.

## Verification

- Run: `pnpm test`
