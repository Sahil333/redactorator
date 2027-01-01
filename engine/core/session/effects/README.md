# Session effects

## Overview

The asynchronous work behind the Session's commands: opening a document in the
PDF worker, applying (writing the cleaned file), planning and confirming an
approval, adding documents, reading stored readings, searching the documents
for the project's hidden values and answering proposals, preparing documents
again for this build, saving the project record, and Auto mode's runs, findings
reviews, the rows of the list and the project's choices. Each effect receives its
dependencies (store, folder, PDF client, the host's image codec, the gate's `allowed`, `view`,
`dispatch` and `change`, and for adding, `intake`, which reads the chosen files
and has the PDF worker prepare them within the allowance's budget, an image
file decoded by the host and wrapped as a one-page PDF first, and the
`allowance`, which the written documents are claimed from) from
[`../facade.ts`](../facade.ts), and reports what happened as `SessionChange`
records that the [slices](../slices/README.md) reduce.

## Interface

- `open.ts`
  - `viewerOf(host)`: builds `Session["viewer"]` with `open`, `render`,
    `pageText` and `images`.
  - `staleHandle`: the `stale-handle` error result, shared with `apply.ts` and
    the facade.
- `apply.ts`
  - `writeFile(host, document, { marks, given? }, appearance)`: has the PDF worker
    write and check `document`'s file from `marks`, the document open in it, and for
    an image document its file in its format, checked too (`WrittenFile`). With
    `table` it is pseudonymised with the stand-ins the table gives, its edits read on
    the document's stored page text. A text document's is written by
    `textFile.ts:writeTextFile`. The preview, the approval and a version's
    pseudonymised file use it; it dispatches nothing.
  - `applyOutput(view, host, dispatch)`: writes and checks the open
    document's cleaned file in the Session's mode through `PdfClient.apply`,
    passing a refusal's code and data through. `host` is the PDF client, the
    host's image codec (`ImageCodec`), the
    project's store and folder, and the saver's `file` and `flush`. For a
    document made from an image file (`ProjectDocument.format`), the PDF once
    checked is made into an image in that format by `cleanedImage`; a refusal
    there dispatches `applyFailed` and is returned, and otherwise `applied`
    carries the image as `image` (docs/designs/ocr-and-images.md, T39). A document
    with a lost mark (`documentStatus`) is refused as `mark-lost`, naming its
    first page, before the worker is asked. Whether our OCR layer stays in the
    file (`hadLayer`, T33) is read from the removal kinds the document's stored
    text holds (`model/document.ts:hadForeignLayer`). When the Session keeps a file for
    the document whose tag still matches (`selectors.ts:keptFile`), it writes
    nothing: `PdfClient.show` opens the kept bytes as the output, and
    `keptShown` is dispatched with the kept pages object itself, and the kept
    `image` when there is one, so the app
    sees the same file and raises no new "Checked" notice (decision 61); no
    `applyStarted`, so the operation stays idle, and no stand-ins are given.
- `textFile.ts` (docs/designs/text-documents.md, sections 3 and 7)
  - `writeTextFile({ source, ruler }, document, marks, given, appearance)`: a text
    document's cleaned file, written with no worker (`engine/text`), read back,
    checked and laid out. It writes nothing from a working copy that is not the
    text the marks were made on (`busy-updating`), from a mark that no longer
    reads there (`mark-lost`), or with a drawn box (`apply-failed`).
  - `shownText(document, bytes, written, ruler)`: a cleaned text's sheet and where
    its stand-ins stand, for the file just written and for a version's kept one.
- `cleanedImage.ts` (docs/designs/ocr-and-images.md, T39)
  - `cleanedImage(format, client, codec)`: the open document's cleaned file,
    which `apply` wrote and checked as a PDF, as a file of `format`. A PNG or a
    JPEG is written by the PDF worker (`PdfClient.encode`); a WebP is written
    by the host without loss (`ImageCodec.encodeWebp`), and the colour profile
    its encoder adds is cut by the PDF worker (`PdfClient.cutProfile`). The
    file is decoded again by the host and checked against the page as drawn:
    a PNG or a WebP must show every pixel of it, and a JPEG must keep every
    change the cleaning made (`keepsChanges`): each pixel the page changed
    from the working copy (`before`) moves from it by at least half as far,
    in its largest channel; pixels the page did not change are not judged. A
    file that fails, decodes at another size or holds more than one frame is
    refused with `check-failed`, and a WebP the host can't write with
    `apply-failed`.
- `standIns.ts`
  - `giveStandIns(view, giving, document, marks)`: gives stand-ins to the
    values `marks` make in `document` alone, for a pseudonymised file, and waits
    for the save (below); `StandInsGiven`, the table and the merges the values were worked out by
    (`model/acrossFiles.ts:mergesFor`), with the table's revision, or `save-failed`.
  - `textsOf(source, document)`: a document's stored page texts by page.
  - `linkingOf({ allowed, folder, file, dispatch })`: builds
    `Session["standIns"]`. `link(survivor, others)` and `split(type, key)`
    make the table's new links from the table as it is (`model/standIns.ts`),
    dispatch `standInsLinked` or `standInSplit`, and queue the table with the
    saver's `file()`. A refusal of the table's (`LinkRefusal`) is returned as
    its code, and nothing changes.
- `acrossFiles.ts` (docs/designs/merge-across-files.md)
  - `acrossOf(allowed)`: `review.elsewhere` and `review.mains`. `mainsIn(view, document, values)`: the main spellings a merge can have.
  - `readKeptStandIns(store, folder, project)`: the stand-ins of every version's kept pseudonymised file, read as the project opens.
- `restore.ts`
  - `restoreOf(allowed, client)`: builds `Session["restore"]`. `text(source)` restores
    a reply with every record of the table (`model/restore.ts:restoreText`),
    in use or not. `pdf(bytes)` has the restore worker restore an AI's PDF with
    those records (`RestoreClient.restore`); `page(id, page, scale)` draws one of
    its pages and `close(id)` lets it go. None keeps, dispatches or saves anything.
- `plan.ts` (docs/designs/phased-workbench.md, section 7)
  - `approvalOf(host)`: builds `Session["approval"]` (`plan`, `confirm`,
    `cancel`) plus `settled()` and `closing()`. `plan` reads every joined
    document's reading, settles the document's open findings on its own
    (`../settled.ts`; those that no longer read are handed to
    `host.unreadable`, and it is refused with `findings-dropped`), finds the
    hidden values and the document's own in them, then hands what it found to `host.searched`, the proposals' `record`,
    for every document. When the document then has a proposal it must answer
    (`model/proposals.ts:holdsApproval`), it dispatches `approvalCancelled`
    and is refused with `proposals-open`. Otherwise `model/spread.ts:approve`
    works out the plan: the version's number, what changed since the draft
    began (`model/versions.ts:changesSince`), the documents that will ask with
    their own findings settled (`asks`) and the removed kinds not listed before. `planned` opens the
    dialog, and the redacted file is written and checked behind it from the
    planned marks in the current colour, after `outputDropped`; its answer
    lands as `approvalFile` unless the plan is gone. `confirm` refuses with
    `not-checked-yet` while the file is made, keeps the file (for an image
    document also the PDF it was drawn from) and `version.json` in a new folder,
    each read back (`stored/versions.ts:keep`), then dispatches
    `approvalCommitting` and has the save queue `commit` the record: it lands
    as `approved`, then the document's findings files are removed. A write
    that failed is checked against the record on disk: when it did land, it is
    approved; when it did not, the folder is removed and `save-failed` leaves
    the dialog open. `cancel` refuses with `committing` once the record is
    being written.
- `versions.ts` (section 8)
  - `versionsOf(host)`: builds `Session["versions"]`. `start` dispatches
    `draftStarted`, refused with `has-draft` and `no-version`. `discard`
    closes the draft's findings, removes their files through the save queue
    and dispatches `draftDiscarded`, refused with `no-version` and `no-draft`.
    `file` reads a kept file against its hash (`version-file-changed`), with
    no document open, and gives again what its check found, as recorded (but for a redacted file that is no text); a pseudonymised file not yet made is made for the open
    document from `version.json`'s marks placed again on the current text
    (`mark-lost`), with stand-ins given to its values, in the version's colour,
    kept and read back with `pseudonymised.json`, then recorded with
    `versionFileKept` and flushed before its bytes are handed over. A kept
    pseudonymised file read again comes with the warnings its
    `pseudonymised.json` recorded, as a file made now comes with its check's. `show` opens a kept file in the PDF worker as
    the output (for an image document the PDF it was drawn from), and gives its
    pages from `version.json` (`version-file-changed`, `stale-handle`). A text
    document's kept file is laid out instead, which gives its size and where its
    stand-ins stand; a
    pseudonymised file not made yet is made, kept and recorded first, as `file`
    does, and comes with its check's warnings. Making a file and showing one hold the worker between
    `versionWriting` and `versionWritten`, so no apply or approval writes in it
    meanwhile.
- `spreadHere.ts`
  - `spreaderOf(host)`: `spread(document, marks)`, which spreads new marks to
    the other places of their values in their document and lands them as
    `markSpread`, hidden, or left visible where their row reaches only here as it lands; `others(document, target)`, how many
    other places of a value the document has, for the type picker, which starts no update when the
    reading is missing; `landed()`, told of every change, which starts again the
    spreads that wait while the gate refuses `add` on their document; and
    `settled()`, once none but those waiting is under way, which an apply and
    a close wait for. A spread whose marks no step of the document holds is
    dropped. One whose reading can't be had or searched dispatches
    `spreadFailed` while its marks stand.
- `add.ts`
  - `adderOf(host)`: builds `documents.add` and `waiting.unlock` plus `settled()`.
    `unlock` tries the password on one waiting file, or on each that needs one, in list
    order; `addStarted`, sent first with no names, is sent again with those it
    opened, and they go through intake's second entry and the same steps after
    it (docs/designs/password-protected-pdfs.md, section 4). A refusal of the
    reader's own lists the file as `cannot-clean`; a worker that stopped never
    does. Once the record has landed the `locked/` folders of the files that
    joined are deleted, which `settled` waits for, and so does the next write of
    a waiting file. The password is in no change. For `add`, `addStarted`
    names the chosen documents `../../intake.ts:chosenDocuments` gives. A file intake
    marks to be read is written still being read (`ocr: "pending"`) and
    queued (`ocrQueued`); `add` names it in `reading` as well as
    in `added` (docs/designs/ocr-and-images.md, T5). Intake gets the
    project's `held`; a file given a removed document's id has that id's
    stored words and findings files removed through the save queue, after any
    removal under way, before anything is written (T43), unless a newer
    release keeps a record of the project (`host.newer`); the change that
    writes the documents takes their ids out of `held` and off every hidden
    value's list. A file that needs a password is written first, after any
    removal under way, and listed by `waitingListed`; an id a waiting file has
    is taken out of `held` before intake, so it is not given twice
    (docs/designs/password-protected-pdfs.md, section 3). Every document joins with no marks; the proposals' search
    takes it up from `documentsAdded`.
- `remove.ts` (docs/designs/ocr-and-images.md, T40)
  - `removerOf(host)`: builds `documents.remove` plus `settled()`. With
    `host.newer` set it saves the record and deletes no file.
  - `queuedFiles(folder, document)`: a document's stored words folder and its
    six findings files in this build's tag folder, removed through the save
    queue.
  - `clearRemoved(store, folder, project, waiting)`: run as a project opens, before
    its Session: removes again, for each id in `held` and in `waiting`, the ids
    of waiting files and never a document's, its stored words, findings and
    prepared files in this build's tag folder, versions and unlocked copy, and every file in
    the project's folder that no document lists and whose bytes are a held
    file's. A failure waits for the next opening.
- `waiting.ts` (docs/designs/password-protected-pdfs.md, section 7)
  - `waitingRemoverOf(host)`: builds `waiting.remove` plus `settled()`.
- `ocrQueue.ts` (docs/designs/ocr-and-images.md, T12 to T17)
  - `ocrQueueOf(host)`: the reading queue: `wake()`, `landed(change)`,
    `readNext(document)`, `retry()`, `halt()`, which ends a reading in order
    and resolves once it has ended, `resume()`, and `forget(document)`, which
    drops what the queue holds of a document about to be removed and, when it
    is the document whose turn it is, halts the queue (T16, T40).
  - A document's turn is T13's six steps: the worker opens its working copy
    and pictures; the engine is loaded, unless the worker holds one, behind the
    loading mark `ocr/engine-loading.json`, written and waited for first and
    taken away when the worker answers; each page with pictures and no final
    outcome is marked `progress` with its attempt, written and waited for,
    asked for, and its answer written and waited for, a page the engine gives
    no words asked for once more; the layer step; the working copy and text
    saved in the tag folder, and the words left out marked `unplaced`; and the
    join, with no marks, which writes the record before it dispatches
    `documentJoined`, so a record that cannot be saved leaves the document
    still being read and stops the queue with `save-failed`. The proposals'
    search takes the document up from `documentJoined`.
  - The setting `ocr` is checked before each page: off, the page in hand
    finishes, the rest are recorded `none`, and every document waiting, or
    stopped, joins unread, with its layer when pages were read (T6).
  - A page found with `progress` on its first attempt is read again; on its
    second it is `failed` with `interrupted`, and the queue stops. A loading
    mark found on its first attempt loads the engine again; on its second the
    queue stops with `engine-load`. `retry()` reads on from there (T15).
  - A reading stopped after its last page starts again at the layer step, on
    the document prepared again from its original (T16) through
    `../../intake.ts:prepareOriginal`: an image file's original is decoded by
    the host's codec and wrapped by the PDF worker first (T38), and a PDF that
    needs a password is prepared from its unlocked copy.
  - The worker is ended when the queue is empty or stops (T17).
  - `pause()` and `unpause()` keep the OCR worker apart from the model
    worker (T17): `pause` lets a page already asked for finish, its answer
    written, then ends the worker, with an engine loading, an open or a layer
    step in hand; it resolves once the worker is ended, or at once without
    ending it when `unpause` came while the page finished. Every request to the
    worker is checked against a halt or a pause just before it is sent, so
    none starts a worker then. A page paused between its two tries keeps its
    first try's mark and is read again as its second (T15). A layer step
    ended by a pause starts again at the layer step on `unpause`, on the
    stored working copy when this Session read a page of the document, and
    on the document prepared again otherwise (T16).
- `proposals.ts` (docs/designs/phased-workbench.md, section 9)
  - `proposalsOf(host)`: the search for where the project's hidden values
    stand in each document, and the answers. `searchAll()` searches every
    joined document; `facade.ts:begin` calls it as the project opens when no
    update runs. `landed(change)`, told of every change, searches the
    documents of `documentsAdded` that joined, the document of
    `documentJoined`, and every document after `updateFinished`.
    `record(from, to, readings, places)` lands an approval's own search, for
    every joined document of `from`, with the hidden values of both records.
    `commands` is `Session["proposals"]`: `answer` and `search`.
  - A search dispatches `proposalsSearching`, reads each document's reading on
    its own (`readings.ts:documentReadings`), finds the text values with
    `readings.ts:findPlaces`, and dispatches `proposalsSearched` with each
    document's `Standing` (`model/proposals.ts:standingOf`), and
    `proposalsFailed` for each document whose reading could not be had or
    whose search threw. With nothing hidden it lands an empty `Standing` for
    each document and reads nothing.
  - `answer(document, keys, answer)` passes the gate as `answer`; it is refused
    with `unknown-proposal` unless every key is one of the document's
    proposals. Hide makes its marks with `model/proposals.ts:hideMarks` from the document's last
    `Standing`; Keep visible makes no row: the value's key goes on `shown`, and its row leaves the open
    reviews in the same step (`findings.ts:keptVisible`); the next run lists it unticked (docs/designs/phased-workbench.md, section 9). Only a value with a row here, or a
    ticked finding, gets visible places in it with `model/proposals.ts:keepPlaces`. Both take the source `project`, and land as one `proposalsAnswered`, through `change`,
    which saves it.
  - `search(document)` passes the gate as `search`, and resolves to
    `search-failed` when the document could not be searched.
- `readings.ts`
  - `ReadingSource`: `store`, `folder`, `failed(document)` (it could not be
    prepared again) and `unavailable()` (a reading is missing or damaged).
  - `documentReadings(source, documents)`: each document's reading (page texts
    and images) from the tag folder; documents whose original is gone or is
    not the one recorded (`stored/projects.ts:findOriginal`), or that could
    not be prepared again, are left out.
  - `imagesOf(source, document)`: a document's placed images.
  - `findPlaces(client, keys, documents)`: every place `PdfClient.match` finds
    each key in each document's text. A text with invisible characters is sent
    twice, its second reading as a document of its own, and what only that finds
    is placed on the page's own entries (docs/designs/text-documents.md, section 3).
  - `storedReading(source, document)`: a document's stored text file, its
    page texts and pictures, refused with `busy-updating` when it is missing
    or damaged (the caller starts the update), or with `original-missing`
    when its original is gone too. `detect.ts` reads through it.
  - `storedTexts(source, document)`: the page texts of `storedReading`, refused
    as it is. `apply.ts`, `open.ts` and `standIns.ts` read through it.
  - `storedRemoved(source, document)`: what preparing the document removed, by
    kind, from the same file and refused as it is; `apply.ts` reads it.
- `reprepare.ts`
  - `updaterOf(host)`: `update()` prepares again, one document at a time,
    every document whose tag-folder files are missing or damaged, then saves;
    `settled()`. It prepares each original through
    `../../intake.ts:prepareOriginal` with the host's `preparers`, the PDF
    worker and the image codec, so an image file's original is decoded and
    wrapped again first (T38), and a PDF that needs a password is prepared from
    its unlocked copy (`stored/projects.ts:readUnlocked`). It is the only code that prepares a document again. It halts
    the reading queue first, which drops an answer in flight, and lets it read
    again when it has finished (T13, T16). A joined document with stored words
    gets our layer again on its prepared copy from the OCR worker, with no
    engine (T19); when that step fails its checks, the prepared copy is saved
    and every page with pictures is named as not read, and when the worker
    gives no answer the preparation fails, so the next update tries again. A document still being read is
    only prepared again: its reading starts again at its first step. The
    layer step waits while a model stage runs (`host.modelStage()`), and one
    that a model stage ends starts again when that stage ends (T17).
  - `preparedFilesOf(store, folder, document)`: its text, removed kinds and
    working copy from the tag folder, or undefined when one is missing or
    damaged, or when a text's page text is not what its working copy reads as.
  - `anchorDocument(host, document, files, workingChanged, unread?)`: dispatches
    `documentPrepared`, and `reanchored` when its marks moved or its working
    copy changed, then calls `host.prepared(document, texts)`, which opens the
    document's stored findings review.
- `save.ts`
  - `saver({ store, folder, latest, dispatch })`: returns `flush()`,
    `changed()` for one Session's project record, `file(path, content)`,
    which queues a write of a findings file, or its removal when `content` is
    undefined, and dispatches `filing`, and `commit(make, landed)`, an
    approval's one write of the record: once every write asked for before it
    has landed, `make` builds the record from the project as it is then, it is
    written, and `landed` runs at once, before any later write.
- `detect.ts`
  - `detectionOf(host)`: builds `Session["detection"]` (`run`, `stop`) plus
    `landed()` and `end()`. While a run goes, starts or waits, `run` puts the document in the Auto queue
    (`runQueued`; docs/designs/auto-queue.md). As a run ends, and at every change (`landed`), the first waiting
    one starts, unless an approval's hold or an update holds it back; one refused for another reason leaves the
    queue (`runNotStarted`), and the next has its turn. `run` reads what to look for once, from the call or `choicesOf`, then the document's stored page texts: missing
    or damaged ones start the update and refuse with `busy-updating`, and with
    the original gone too it refuses with `original-missing`. It asks the gate
    again (`modelKinds`: with
    no kind on, the run has the pattern stage alone, T27), has
    `host.findings.settleBefore` settle and save what an earlier run left open,
    and asks the gate a last time. Then it dispatches, as changes that are saved,
    `runStarted` with the run's stages, sends the pages through
    `DetectionClient.run`, dispatches `pageSearched` as each answers and
    `runEnded` with the pattern stage's record, and hands the stage to
    `host.findings.ended`. It tells `host.findings.started` as the run
    starts, so a stored notice goes. With "patterns and the model" and a
    pattern stage that finished, `runEnded` carries `next: "model"` and the
    model stage runs with the same run id (docs/designs/model-stage.md,
    Technical Plan, section 2): `host.findings.modelStarting` writes its hits
    file with what the pattern stage owns and resolves once every queued
    write has landed, and only then does `ModelClient.run` start the worker,
    with the kinds that are on. `modelLoaded` follows its `ready`; each
    page's answer is written by `host.findings.modelRead` and dispatched as
    `pageSearched`, and in a text, whose one page the model reads in parts, what is
    found so far after each part the same way, with `partRead`; at its end `host.findings.modelEnded` gets the stage's
    record before `runEnded`. A stage that ended with `model-missing`,
    `model-damaged` or `self-test-failed` calls `host.checkModel`.
    Before the model worker starts, `host.heavy.modelStarting()` resolves
    once no OCR worker is alive, and `host.heavy.modelEnded()` follows the
    stage's end, however it ends (T17); Stop, or the Session closing, ends
    that wait for the page in hand and starts no worker; the pattern stage
    alone touches neither. `run` also reads the document's pages not read from its stored
    words, and the run's last `runEnded` carries them as `unread`, so they are
    named again with Auto's result (docs/designs/ocr-and-images.md, section
    16). `stop` takes a waiting document out of the queue, or stops the stage running on that document: the detection worker in
    the pattern stage, which ends the run, or the model worker; a Stop before
    the model worker starts keeps it from starting. `end()` stops both and
    resolves once a run in progress has ended, for `close`.
- `findings.ts`
  - `findingsOf(host)`: builds `Session["findings"]` plus
    `settleBefore(document, texts)`, `unreadable(document, stages)`,
    `started(document, texts)`, `ended(document, record, hits)`, `modelStarting`,
    `modelRead`, `modelEnded`, `reopened(document, stored, texts)`,
    `prepared(document, texts)` and `landed(change)`. `settleBefore` dispatches
    `findingsSettled` for what an earlier run left open and waits for its save;
    with nothing to settle it ends the reviews alone. `started` removes the
    document's hits and state files of each stage. `ended` stores the run record, then runs the resolver on the run's
    hits and opens a findings review (`findingsOpened`), also when marks cover
    every hit, storing the hits and a state file with no changes; or, with no
    hit, sets the `nothing-found` notice. Both carry how the run ended and the pages it did
    not search. A run that failed before any page answered, such as one whose
    worker could not start, could not load its packs or failed on the first
    page, sets the `run-failed` notice with its code instead. `reopened`
    opens a review from its stored files, with no run, once the document's
    marks are placed on its prepared page texts (see Invariants). `landed` runs
    the resolver again on an open findings review once its document's count of
    edits (`MarksPart.edits`) has changed, and after `documentPrepared` and
    `reanchored`, which do not change the count; and on every open review once
    `project.hidden` has changed, since found values take their types from it.
    A finding whose type changed raises the count that puts the document's file
    out of date (`slices/output.ts:reviewed`). A review left with no finding
    stays open. `started` and `reopened` keep the document's page texts with a
    finder of values in them (`SearchedText`), which each review holds: it gives
    the rows their more places, and settling its text. `prepared` puts new ones
    in their place when the document is prepared again while the Session is open,
    and drops a review that no longer reads there. A tick in one row ticks the
    place in every other row that reads as the same value there
    (`model/findings.ts:keepingVisible`). `setPlaces` and `changeRows`, the findings' half of a row's
    tick, type, reach or removal, dispatch one `findingChanged` for their findings,
    one step of the review's undo with its tag (`changeRows` with `isHalf` when the row's marks just
    made a step, whose number it shares), then
    resolve again and store the state of each stage it changed. `step` undoes
    or redoes a step of the review (`reviewUndo`, `reviewRedo`), then resolves
    and stores every open stage again (docs/designs/review-undo.md); a key that is no finding is refused with `unknown-finding`. `removeRow` takes a row out of the open reviews, with every place that reads as one of its values there or in
    another row (`removals`), one step of the review's undo or the other half of the step on its marks, and keeps it out of
    what the run going finds later (`removedInRun`, `firstChanges`); a review opened after a removal follows its undo and redo too (`stepRemoval`). `settleLegacy` settles the rows
    whose edges an earlier build moved, or that it merged, as their review opens, before any step of undo.
    `setPlaces` lists what it unticks by where it stands, and with
    the places a mark covers now too, which come back as they were left (`uncovered`). `modelRead` writes the model stage's hits file after each page, or part of a text, and
    resolves its hits so far without what the pattern stage owns
    (`OpenFindings.owned`), opening its review, with no ending, once it has a
    hit the pattern stage does not own (`foundOwn`), or giving it the page's
    findings with the user's changes kept.
    `modelEnded` stores the model stage's run record and resolves its hits
    with the changes made while it read, opening its review with its hits
    file given the ending; with no hit of its own it deletes the hits and
    state files and sets a notice: `run-failed`
    for a model that could not be loaded or used, `nothing-found` with the
    pages not read otherwise. `reopened` also ends a model hits file with no
    ending as "stopped", writing its run file; one that read no page is
    dropped with the reason `interrupted`, and one with no hit of its own
    gets the `nothing-found` notice with the pages not read.
    `dismissNotice` dispatches `noticeDismissed`, and removes the hits and state
    files of a `dropped` notice.
- `rows.ts`
  - `rowsOf(host)`: builds most of `Session["review"]`: `setTicked`, `retype` and `setReach` on whole rows,
    the marks' half first, and `skip`. A merged row's command acts on its places alone, not on the other places of its values.
- `shape.ts`
  - `shapeOf(host)`: the commands that shape rows, `setEdges`, `merge`, `mergeAsOne`, `setMain` and `split`, over `model/rowEdges.ts`,
    `model/merges.ts` and `model/oneValues.ts` (docs/designs/phased-workbench.md, section 5).
- `removals.ts`
  - `removalsOf(host)`: `remove`, `onlyHere` and `bringBack`, over `model/removals.ts` (section 3 there). A shorter value that stood under
    the one removed has a row again (`withUncovered`).
- `shaping.ts`: what those two share: `shaperOf(host)`, which reads a document's page texts, settles the rows named and lands what a
  command makes as one `rowsShaped`; `namedIn`, the place a `RowPlaceRef` names; `withEveryPlace`, every place of a text in its row.
- `record.ts`
  - `choicesCommandsOf(host)`: builds `Session["choices"]`. `save` dispatches
    `choicesSaved` through `change`, so the project is saved.
  - `projectOf(host)`: builds `Session["project"]`. `rename` takes the name
    through `projectName`, refuses an empty one with `empty-name`, and
    dispatches `projectRenamed` through `change`. Both pass the gate as
    `record`.

## Invariants

- Every command built here first asks the gate through `allowed(...)` and
  returns its refusal unchanged (`viewerOf`, `approvalOf`, `adderOf`,
  `detectionOf`, `findingsOf`, `rowsOf`, `choicesCommandsOf`).
  `apply.ts:applyOutput` does not call the gate; the facade calls
  `allowed("apply")` before it and passes the allowed view
  (`facade.ts:openSession`, `output.apply`).
- Opens are numbered; an open overtaken by a newer one never dispatches
  `opened`. It returns `staleHandle` when it is overtaken after reading the
  working copy or after `PdfClient.open` answers; a failed read or a worker
  error is returned as is, even when a newer open has started
  (`open.ts:viewerOf`, `latest`, `isLatest`).
- Opening reads the document's working copy, never the user's file. A
  document that could not be prepared again is refused with `prepare-failed`;
  one whose working copy is missing starts the update and returns
  `busy-updating`, or `original-missing` when its original is gone too.
- Opening also reads the document's stored page texts, and gives the PDF worker
  each page's `ocrWords` (an empty list for a page with none): the worker hands
  them back with each page's text, and writes our OCR layer out of the file at
  apply (docs/designs/ocr-and-images.md, T23, T34). A document whose page texts
  cannot be read is not opened: the error `storedTexts` gives is returned
  (`open.ts:viewerOf`).
- A text document opens from its stored page text, which `pageText` gives, and
  `PdfClient.close` lets go of the PDF opened before, so a call that should not
  reach the worker is refused, `render` among them. A page text that is not what
  the working copy reads as starts the update, as a missing one does
  (`open.ts:openText`).
- Each page's text is fetched once per open document and cached as a promise
  (`open.ts:viewerOf`, `texts`, `pageText`).
- `images` returns success with no value when reading the images throws, so
  the images are only not shown as such (`open.ts:viewerOf`, `images`).
- `render` of `"output"` refuses when there is no valid output, and drops a
  page that arrives after the output went out of date (`open.ts:render`,
  `current`, using `selectors.ts:validOutput`).
- The cleaned file is tagged with the document, its edit count, the
  appearance and the mode at the time the apply started, so a change made
  during the write leaves the output out of date (`apply.ts:applyOutput`,
  `OutputTag`). In Redact the edits written are `marks.flatMap(toEdits)` (`apply.ts:writeFile`).
- **Pseudonymise (D13).** Inside the operation `applying`, in this order:
  `standIns.ts:giveStandIns` works out the stretches of the open document
  (its marks placed since the project opened and, if two of its marks partly
  overlap, its stored page text read with `readings.ts:storedTexts`), leaving
  out marks that lost their position, and gives each value with no record one
  (`model/standIns.ts:give`), adding to the table as it is then
  (`Giving.latest`), so a link or a split made while the values were found is
  kept; in the order of its pages and stretches (only its own document's values
  are given, docs/designs/phased-workbench.md, slice 2); dispatches `standInsGiven`; queues the table with the saver's
  `file()` if it gained a record; then always awaits `flush()` and refuses with
  `save-failed` unless it returns true, also when nothing was added. Only then
  are the open document's edits made, from the same state: each removal as a
  text or box edit, each stretch as a `standIn` edit read on its stored page
  text (`apply.ts:pseudonymised`), and the tag gets the table's new revision and the other documents' merges.
  The open document must have its marks placed (`busy-updating`); a lost mark
  refuses it with `mark-lost`, as in Redact.
- An approval's plan is worked out on the record as it was when the hold
  began, and lands on the record as it is when the record is written
  (`model/versions.ts:withVersion`): it changes the approved document and
  `project.hidden` only, and is refused (`approval-failed`) when either changed
  since. A run that ended on another document meanwhile keeps what it
  recorded. It ends the undo history of that document alone
  (`../slices/index.ts:marksKeeping`).
- `confirm` and `cancel` act only on the plan whose dialog is open and whose
  `planId` matches; otherwise they return `no-plan` (`plan.ts:waiting`).
- Adding writes no mark into the documents it adds, and no search stands
  before the write: a failed write refuses every chosen file and adds none
  (`add.ts:run`, `add-save-failed`). Any other failure, such as `intake`
  rejecting, also refuses every chosen file with `add-save-failed`
  (`add.ts:adderOf`). A search of the added documents that fails leaves them
  added and not checked (`proposals.ts:land`, `proposalsFailed`).
- Adding writes, then counts: once every file is written, `writeOriginals`
  claims their ids from the allowance (`claim.ts:keepClaimed`), removes the
  files of those not granted, and only the granted documents join; the others
  are refused with `free-limit` or `count-unreachable`. A file refused by
  intake, or an add that fails before the claim, is not counted. A removed
  file added again is claimed under its old id, which the server grants at no
  cost (T43).
- Removing a document saves the record first; its stored words and findings
  files are removed through the save queue, behind every write still
  waiting; only once the save queue has landed are its working copy, text,
  images, versions, unlocked copy, any folder in `locked/` and original removed. Older builds' tag folders are left as they are
  (`remove.ts:removerOf`). A delete that fails is tried again when the project
  next opens (`remove.ts:clearRemoved`, called from
  `library/effects/open.ts:openProject`). While a newer release keeps a
  record of the project, `.localguard/project-4.json`, neither the removal,
  nor adding the file again, nor the opening deletes any file of it
  (docs/designs/phased-workbench.md, section 10).
- Each document's latest search wins: searches are numbered, and one that
  lands after a later search of the same document started, or after the
  document was removed, is dropped (`proposals.ts:land`). Nothing of a search
  is stored.
- An approval, the preview and a new run settle every open review with
  `engine/model/settle.ts`, on the page texts stored now: marks for the ticked
  places, visible places for the others, and rejected keys for the unticked
  values that wait at the gate. When any stage's hits no longer read there, that
  stage's review is dropped with the notice `text-changed` and the command is
  refused with `findings-dropped` (`findings.ts:dropUnreadable`).
- A pattern stage's hits are held in memory until it ends; the pages that
  answered keep theirs however it ends, and the others are its `notSearched`
  (`detect.ts:patterns`). A run the Session's closing stopped opens no
  findings review (`findings.ts:ended`). A model stage's hits file is written
  before its worker starts and again after each page, with the thread count
  and the spans dropped so far (`detect.ts:readModel`); a stage the closing
  stopped leaves it with no ending, which the next opening gives "stopped"
  (`findings.ts:modelEnded`, `endedModel`).
- Project saves run one after another, so an older project never lands after
  a newer one; changes made during a save are saved together next, and a failed
  save is retried by the next change or flush (`save.ts:saver`, `writing`,
  `queued`, `unsaved`). Findings files are written in the same rounds, after
  the project and only once it landed, each path's latest content in the order
  it was last asked for; one that fails waits, with those after it, for the
  next round. `saved` is dispatched only once both are written, so the saving
  indicator, `Session.flush` and `Session.close` cover the findings files
  (`save.ts:saveFiles`, `files`).
- A findings review is stored in the reader folder, under `findings-4/`: the
  hits file once, when a run that found something ends; the state file
  then, and on each change; and the run record when every run ends, whatever
  its outcome (`findings.ts:ended`,
  `storeState`). A new run deletes both stages' hits, then their state, once what
  they settled to is saved; an approval and Discard delete all six files; a
  dropped review writes the `dropped` state, then deletes the hits
  (`findings.ts:started`, `forget`, `drop`).
- A findings review ends as it settles, with its draft or its document, or
  dropped: not when it has no row left, as a mark undone brings its value back
  into it. A row removed does not: `removed` lists its places in each finding's change, and undoing
  the removal takes them off again (`findings.ts:removeRow`, `step`).
- When the Session begins, a document's stored review opens, with or without
  findings, exactly when its hits file can be read, a hit is the stage's own
  and every hit's text still reads at its place in the prepared page texts; a hit that no longer reads drops the review with the
  `text-changed` notice. Its changes come from a state file of kind `open` of
  the same run, and none from one of another run; how its run ended from a run
  record of the same run. A `dropped` state file with no hits file is a
  notice. A review whose hits or state file is there and can't be read is not
  opened, as its unticked values would come back ticked: the document says that
  its findings were dropped, and the files stay until the notice is dismissed or
  the next run (`findings.ts:sayUnreadable`,
  `stored/findings.ts:readFindings`). Hits that are missing are no review: a tab
  can close between the two deletes. An approved document opens none, and its
  files are deleted; one not started, whose first run's draft an earlier build
  did not save, gets that draft (`findings.ts:reopened`, `restoreDraft`). The model stage's review reopens the
  same way from its own three files, against the `owned` its hits file keeps;
  a change of model does not drop it (`findings.ts:reopenModel`,
  `stored/modelFindings.ts:readModelFindings`).
- A reading is never read again from the original here: a missing or damaged
  one starts the update and throws `ReadingUnavailable`, so nothing is
  approved (`readings.ts:readingOf`). A document whose original is gone has no
  reading.
- `findPlaces` throws `ReadingUnavailable` when the PDF worker returns an error
  (`readings.ts`).
- The update re-anchors each document's marks on the text it now has
  (`model/textAnchor.ts:reanchor`). `workingChanged` is true when the working
  copy's SHA-256 or its removed kinds differ from those stored before, and
  always when none was stored, as on the first open under a new tag. A
  document that fails dispatches `preparationFailed` and the rest carry on.
  Once it is done, the open document is opened again when its working copy was
  made again (`facade.ts`, `updated`).

## Side Effects

- Storage reads through `Store` (via `engine/core/stored/projects`):
  `readWorking` and `findOriginal` (`open.ts`), `readTexts`, `readImages` and
  `findOriginal` (`readings.ts`, `reprepare.ts`); `readTexts` and
  `findOriginal` through `readings.ts:storedTexts` (`detect.ts`,
  `apply.ts`).
- Storage writes through `Store`: `saveProject` and the findings files
  (`save.ts`, asked for by `findings.ts`), `writeOriginals` (`add.ts`), and
  `savePrepared` (`reprepare.ts`), all into the tag folder.
- PDF worker calls through `PdfClient`: `open`, `text`, `render` (`open.ts`),
  `apply` (`apply.ts`), `encode` and `cutProfile` (`cleanedImage.ts`),
  `prepare` and `wrap` (`reprepare.ts`, `ocrQueue.ts`) and `match`
  (`readings.ts:findPlaces`, used by `plan.ts` and `proposals.ts`).
- Host measure of text calls through `LoadRuler` (`reprepare.ts`, `textFile.ts`).
- Host image codec calls through `ImageCodec`: `decode` (`reprepare.ts`,
  `ocrQueue.ts`, `cleanedImage.ts`) and `encodeWebp` (`cleanedImage.ts`).
- Restore worker calls through `RestoreClient`: `restore`, `page` and `close`
  (`restore.ts`).
- Dispatches `SessionChange` records to the engine state, including
  `opening`, `opened`, `pageTextLoaded`, `applyStarted`, `applied`,
  `applyFailed`, `planning`, `planned`, `approved`, `approvalFailed`,
  `approvalCancelled`, `proposalsSearching`, `proposalsSearched`,
  `proposalsFailed`, `proposalsAnswered`, `addStarted`, `documentsAdded`, `addFailed`, `saved`,
  `saveFailed`, `updateStarted`, `updateFinished`, `documentPrepared`,
  `preparationFailed`, `reanchored`, `autoSkipped`, `choicesSaved`, `projectRenamed`, and Auto mode's records,
  among them `findingsOpened`, `findingChanged`, `findingsSettled`,
  `findingsClosed`, `noticeSet`,
  `noticeDismissed` and `filing`.
- No network requests are made in this directory.

## Verification

- Run: `pnpm test`
- `cleanedImage.test.ts` checks the JPEG check: a JPEG that moved every pixel
  a little but kept every change is kept; one with part of a blanked region
  still holding the original pixels, or one that decodes at another size, is
  refused.
