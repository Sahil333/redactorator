# Stored projects

## Overview

Projects as they are kept in a `Store` (`engine/storage/store.ts`). Each
project is a folder that holds its original files under their own names and its
records in a hidden `.localguard/` folder. The project's record is
`.localguard/project-4.json`, format 4 (docs/designs/phased-workbench.md,
section 10), which names the reader tag it was last written with. Each reader
tag (`READER_TAG`, such as `pdf-4`) has a folder of its own there, and files are only ever added:
an older build still finds the project as it last saw it
(docs/designs/pdf-leak-suite.md, part 3). The one exception is removing a
document: its files in this build's tag folder, its stored words and its
original are deleted; older builds' tag folders keep theirs
(docs/designs/ocr-and-images.md, T40; `../session/effects/remove.ts`). While
the folder holds a later release's record, below, no file of a removed
document, and no waiting file, is deleted.

- `<folder>/.localguard/project-4.json`: the project's record, whose text
  pieces carry their letters. Format 4 is written only once a project is taken
  over, before its first write of any kind.
- `<folder>/.localguard/project.json`, `text/<id>.json` and
  `images/<id>.json`: as the last build before reader tags wrote them; never
  written again.
- `<folder>/.localguard/<tag>/project.json`: an earlier build's record, read
  only to take it over; never written again, so an earlier release still opens
  the project as it last saved it.
- `<folder>/.localguard/<tag>/text/<documentId>.json`: the document's page
  text as this build reads it, with the tag and the removed kinds.
- `<folder>/.localguard/<tag>/images/<documentId>.json`: its placed images.
- `<folder>/.localguard/<tag>/working/<documentId>.not-redacted.pdf`, or
  `.not-redacted.txt` for a text document, whose working copy is the text
  itself: its
  working copy, which holds every marked value until export, so its name says
  so.
- `<folder>/.localguard/<tag>/findings-4/<documentId>.hits.json`,
  `.state.json` and `.run.json`: its open findings review's hits, that
  review's state or the notice left in its place, and the record of its last
  run (docs/designs/auto-mode.md, Technical Plan, section 5). The hits hold
  the found values' text; the run record holds no value.
- `<folder>/.localguard/<tag>/findings-4/<documentId>.model.hits.json`,
  `.model.state.json` and `.model.run.json`: the same three for the model
  stage (docs/designs/model-stage.md, Technical Plan, section 8), written by
  the Session's findings effect; the hits file is written again after each
  page the model reads. Earlier builds keep theirs under `findings/`, which
  this build reads only to take them over.

Everything in a tag folder but `project.json` and the findings files is derived from the original, so
any of it that is missing or damaged is made again by preparing that document.

`<folder>/.localguard/ocr/<documentId>/<page>.json` holds what OCR read on one
page of a document, a file a page counted from 0, and
`<folder>/.localguard/ocr/engine-loading.json` the mark that an engine is
being loaded for the project (docs/designs/ocr-and-images.md, T18). Like the
table of stand-ins, they sit beside the tag folders: they are data of record,
which nothing but a reading makes, so a new build keeps them, and copying,
moving and importing a project take them with it. They hold the words read,
so a document's text.

`<folder>/.localguard/stand-ins.json` is the project's table of stand-ins
(docs/designs/pseudonyms-and-restore.md, Technical Plan, section 3). It sits
beside the tag folders, not in one: a stand-in rests on a value's text and
type, not on how a build reads a PDF, so every build reads the one file, and an
older build never touches it. It holds the marked values' text. Duplicating,
moving and importing a project copy its whole `.localguard/` folder, so the
file goes with it.

`<folder>/.localguard/versions/<documentId>/<random name>/` holds one version
of a document (docs/designs/phased-workbench.md, section 8): `version.json`, the
redacted file exactly as downloaded, for an image document also the PDF it was
drawn from, and once asked for the pseudonymised file with
`pseudonymised.json`. They sit beside the tag folders, as OCR words do, since a
build may make everything in those again. Every copy of a project takes them
with it.

`<folder>/.localguard/locked/<documentId>/` holds a file that needs a password
(docs/designs/password-protected-pdfs.md, section 2): `file.pdf`, as it was
chosen, and `entry.json`, written last and deleted first, so a folder without
one is an add or a removal that did not finish. The project's record does not
mention these files. A project without `locked/` has none. A folder there whose
id is a document's is what its add left behind, and is never listed.

`<folder>/.localguard/unlocked/<documentId>.not-redacted.pdf` holds the file of a
document that needs a password to open, without it (section 6). It is read
(`projects.ts:readUnlocked`) only once the original in the project's folder is
refused as `encrypted`.

`<folder>/.localguard/project-5.json` and later would be a later release's
record, in a format this one does not read. It looks only for one, for the
notice that a newer release has worked on the project (`hasNewerRecord`).

The app's settings live in `.localguard/settings.json` at the store's root.
The files are encoded and decoded by [`../formats`](../formats/README.md).

## Interface

- `projects.ts`
  - Types:
    - `StoredProject`: `{ folder, project }`; `ReadProject` adds `source`, the
      tag folder, or `"root"`, it was read from (`ProjectSource`).
    - `PreparedFiles`: a working copy's bytes, its reading and its removed
      kinds. `NewDocument` adds a prepared file's `id`, `file`, `bytes` (as
      the user picked it), `sha256`, `toRead`: whether it is written
      still to be read (docs/designs/ocr-and-images.md, T5), and `format`,
      an image file's format, absent for a PDF (T38).
    - `ProjectEntries`.
  - Reading projects (each takes this build's `tag`):
    - `readProject(store, folder, tag)`: returns a `ReadProject`, an
      unreadable entry with its `problem`, or undefined. It reads
      `project-4.json`; else, in memory only, an earlier build's
      `project.json`, taken over: the tag folder's, else the newest older tag
      folder's, the highest number below this build's, else the root one.
      `ReadProject.record` says which (`RecordSource`): format 4 with the
      reader it was last written with and the `project.json` an earlier
      release would read now (`current`), or format 3 with where it was, its
      path and hash (`from`), and whether a document of it was approved.
      Listing projects writes nothing.
    - `listProjects(store, tag)`
  - `recordsIn(folder, source)`: the folder of a project's records from a tag
    folder or the root, which the findings paths are built from.
  - Taking over: `inRecord(store, read, tag, noticing?)`, the one function for
    every write, the home page's included: the project as format 4 keeps it
    (`Kept`). From format 3 it is taken over first (`takeOver`): each text
    piece's letters filled by `migratePieces` from the older stored text, the
    open findings copied to `findings-4/` from this build's tag folder, or from
    another reader settled on its stored text (`withFindingsSettled`), a
    document with findings open made a first draft, and `project-4.json`
    written last, holding the path and hash it came from. From a format-4 record
    another reader's build wrote last, that build's findings are settled the
    same way, and the record names this build's tag. An approved document's
    are left-overs, and are not settled. Where the older text, the
    findings or their ticks can't be read the notice of kind `dropped`, reason `reader-changed`, takes their place;
    a model stage the update cut off leaves its hits file with no hits, which
    opens as the notice of the pages it did not read. The other reader's
    files stay, so an update cut short settles again. With `noticing`, as the
    project opens, a `project.json` an earlier release changed since is noted
    (`Kept.earlier`), and the record's `takenFrom` follows it, so the notice is
    said once. `Kept.migrated` asks the Session to prepare every document
    again; `Kept.again` says it was just taken over with an approved document.
  - Making and saving projects:
    - `saveProject(store, stored, tag)`: writes `project-4.json`, naming
      `tag`; no `project.json` is written again.
    - `createProject(store, name, added, tag, keep, writeWaiting)`: in a new
      folder named by the project's id, of the waiting files `writeWaiting`
      writes there first and the documents `keep` keeps, saved once. Returns the
      project, absent when there is none of either, and the files refused by
      both. The writer is passed in, as `waiting.ts` imports this file.
    - `duplicateProject(store, read, tag)`: in a new folder named by the
      copy's id, with everything, versions included; taken over, written as
      `project-4.json` with its new id and no record of where it came from, and
      only then without any `project.json` (`withNewId`).
    - `writeOriginals(store, stored, added, tag, keep)`: returns the new
      `ProjectDocument`s, each with no marks and nothing `rejected`,
      `ocr: "pending"` when its `toRead` is set, and the `format` of an image
      file. Each original keeps its chosen name, and so its type, unless a
      file in the folder already has it, whether the record lists that file
      or not: then it gets ` (2)` and so on. One whose
      name leaves nothing once made safe is named `Document.pdf`, or for an
      image file or a text `Document` with its format's ending (`formatFiles`). Once
      every file is written it asks `keep` which ids to keep,
      removes the files of the others with the paths it holds for undoing a
      failed write, and returns the reason `keep` gave (`free-limit` or
      `count-unreachable`) with those others, `left`. A document with an
      `unlocked` copy has it written too.
    - `preparedPaths(folder, tag, id)`: every path a document's working
      copy, text and images can have in a tag folder, the working copy's as a PDF
      and as a text, since a removed file's entry keeps no format; `originalPath(folder, document)`:
      the path of its original. Removing a document deletes them
      (docs/designs/ocr-and-images.md, T40).
    - `savePrepared(store, folder, tag, id, prepared)`: a document's working
      copy, text (with each page's pictures to read and our layer's ranges)
      and images.
  - Moving and importing:
    - `moveProjects(from, into, locks, tag)`: each folder keeps its name,
      unless its project's id is already in `into` with other content: then it
      becomes a copy with a new id, which names its folder.
      Returns the names of projects left behind.
    - `importProject(from, into, tag, allowed)`: into a folder named by the
      project's id there, its own or, when that id is already in use, the new
      id of the copy. It asks `allowed`, after reading the project and
      before copying anything, whether its documents may come in. Returns
      undefined, `"projects"`, `"missing"`, a `StoredFileProblem`, or why
      `allowed` refused it: `{ needed, left }` or `"count-unreachable"`. The copy must hold only the documents
      it claimed: one that holds any other, as when the picked folder changed
      during the claim, is removed and the import throws (`import-failed`).
  - Document records: `readTexts`, `readImages` and `readWorking` (from the tag
    folder; a text's working copy whose SHA-256 is not its document's counts as
    missing), and `findOriginal(store, folder, document)`: the original, or
    undefined when it is gone or its SHA-256 is not the one recorded. An
    update, the reading queue, the readings a search or an approval uses,
    opening a document and a duplicate all read the original through it.
  - `storedRecord(store, folder)`: the project as `project-4.json` holds it on
    disk now, or undefined; approval reads it to learn whether a failed commit
    landed.
  - `hasNewerRecord(store, folder)`: whether the project's `.localguard/`
    folder holds a later format's record, `project-5.json` or later; one that
    can't be listed counts as holding one, so nothing of a removed document is
    deleted on a guess.
  - Settings: `loadSettings(store)` (returns `defaultSettings` when the file is
    absent) and `saveSettings(store, settings)`.
  - `unnamed(taken)`: "Unnamed (1)", "Unnamed (2)" and so on, the lowest not
    in `taken`, compared without regard to case.

- `ocr.ts`
  - `ocrDocumentFolder(folder, document)`, `ocrPageFile(folder, document,
    page)` and `loadingFile(folder)`: the paths of the stored words and of the
    loading mark.
  - `pageContent(page)` and `loadingContent(attempt)`: what the save queue
    writes for each; writes and removals go through the Session's save queue.
  - `readOcrPages(store, folder, document, pages)`: the stored words of each of
    `pages` that has a file this build can read; `readLoading(store, folder)`:
    the attempt the loading mark records.
  - `pagesWithPictures(pictures)`, `layerWords(stored, pages)`: the pages to
    read, and each page's words to write into the layer; `unplacedWrites`:
    the writes that record which words the layer left out.

- `standIns.ts`
  - `standInsFile(folder)`: the table's path.
  - `readStandIns(store, folder)`: the project's `StandInTable`; the empty
    table when there is no file; `"unreadable"` when the file is refused, is
    not UTF-8, or reading it fails. Writes go through the Session's save queue
    (`../session/effects/save.ts`); none is made yet.

- `versions.ts` (docs/designs/phased-workbench.md, section 8)
  - `versionFolder(folder, document, name)`, `versionsPath(folder, document)`,
    `factsPath`, `pseudonymisedFactsPath`, `keptName(kind, format)` and
    `drawnName(kind)`: the paths of a version's folder and files.
  - `keep(store, path, content)`: writes a file and reads it back, compared
    whole (bytes by SHA-256): its size and hash, or a throw (`KeepFailed`).
  - `readKept(store, folder, document, version, file)`: a kept file's bytes
    while they are the ones recorded, else `"changed"`; it needs no document
    open. `readUnlisted` reads the drawn PDF of an image document.
  - `readFacts`: `version.json`, or undefined; `readPseudonymisedFacts`:
    `pseudonymised.json`, or undefined.
  - `removeUnnamed(store, folder, project)`: removes each version folder the
    record does not name, as a tab that closed during an approval leaves one.
- `waiting.ts` (docs/designs/password-protected-pdfs.md, section 2)
  - `writeWaiting(store, folder, files)`: writes each `NewWaiting`, read again
    and checked against its hash; one that can't be written is refused alone
    with `add-save-failed`.
  - `listWaiting(store, folder, project)`: the project's `WaitingFile`s by the time they
    were added, then by path. One whose entry can't be read or is newer, has
    another folder's id, or has no `file.pdf` is `unusable`; it never fails the
    list. `countNeedPassword`: how many need a password, 0 when they can't be
    listed.
  - `readWaiting(store, folder, id)`: a waiting file's bytes once they match the
    hash its entry records, else undefined; `storeCannotClean`: records why a
    file a password opened can't be cleaned.
  - `removeWaiting(store, folder, id)`; and as a project opens,
    `clearLocked(store, folder, project)`, which deletes each folder with no
    entry or with a document's id, and `clearUnlocked`, which deletes each
    unlocked copy that is no document's. `waitingIds` gives the ids in
    `locked/` that are no document's.
- `findings.ts`
  - `findingsFiles(readerFolder, document)`: the paths of a document's three
    findings files.
  - `readFindings(store, readerFolder, document)`: `StoredFindings`, each file
    parsed, or undefined when it is missing, can't be read or doesn't parse, and
    `isUnreadable`: a review is stored whose hits or ticks can't be read
    (`readReview`). Writes and removals go through the
    Session's save queue (`../session/effects/save.ts`).
  - `modelFindingsFiles(readerFolder, document)`: the paths of the model
    stage's three files; `everyFindingsFile(readerFolder, document)`: all six,
    which removing a document deletes.
- `modelFindings.ts`
  - `readModelFindings(store, readerFolder, document)`: the model stage's
    three files, read as `StoredModelFindings`, when a Session begins.

## Invariants

- Folder and file names are made safe for every desktop. Characters that
  Windows or macOS refuse, and control characters, become `-`. Leading and
  trailing dots and spaces are trimmed, and names are cut to 120 characters
  (`safeName`). A name already taken gets ` (2)`, ` (3)` and so on, compared
  without regard to case (`unique`). The records folder's name, and `models`,
  where the model is kept (`engine/model/modelFiles.ts:modelsFolder`), are
  always treated as taken.
- A folder the app makes for a project, new, duplicated or imported, is named
  by the project's id. No rename moves a folder, and no code reads a project
  from its folder's name; folders made by earlier builds keep their names.
- No code writes the root files, or another tag's folder. The table of
  stand-ins is the one file at the root that this build will write; nothing
  writes it yet.
- An unreadable table of stand-ins is never read as an empty one, which would
  give its stand-ins to other values (`standIns.ts:readStandIns`).
- A new original never writes over a file in the project's folder: a name is
  free only when no file there has it, as well as no document of the record
  (`projects.ts:writeOriginals`).
- An original whose SHA-256 differs from the one recorded counts as missing
  (`projects.ts:findOriginal`).
- `writeOriginals` removes every file it started to write if any write fails,
  or `keep` throws, the original, working copy, text and images, so the folder
  never holds a file that the project does not list. The files of documents
  `keep` does not keep are removed too; since the claim has been made by then,
  a file that can't be removed is left, as one a closed tab leaves.
- `createProject`, `duplicateProject` and imports fill a new folder, and remove
  that folder again if filling it fails (`intoNewFolder`).
- When a project is moved, imported or duplicated, its whole `.localguard/`
  folder is copied, older tag folders included, and each copied file is read
  back and compared byte for byte; the copy throws on a mismatch
  (`copyFolder`). `duplicateProject` copies the originals with plain writes.
  Every copy takes everything, versions included. A duplicate, and an import
  or a move whose copy gets a new id, are taken over first and written as
  `project-4.json` with the new id, and only then leave out every
  `project.json`, so no earlier release lists two projects of one id
  (`projects.ts:withNewId`). A move or an import that keeps its id copies the
  folder as it is.
- `duplicateProject` names the copy `<name> (copy)` and gives it a new id and
  creation time (`projects.ts:duplicateProject`).
- A copy never writes over a project that is already in the target. A copy
  whose id is already there gets a new id and a name like `Name (2)`, in the
  tag folder only (`copyProjectInto`). Re-identifying a copy read from an older
  folder migrates it first, so its marks keep their letters.
- A readable project is moved only while its lock is held. If another tab holds
  the lock, the project is left behind and its name is returned. A project
  already gone from the source once the lock is taken counts as moved. The old
  copy is removed only after the new one has been copied and checked, or after
  an identical copy with the same id is found to be there already
  (`moveProject`, `alreadyThere`, `moveFolder`).
- A project whose name another in the target has, ignoring case, is first
  renamed where it is, "Name (2)" or the next free "Unnamed (n)", so a move tried
  again finds the same name. The record renamed is the one read under the lock,
  taken over first as any rename does (`renameApart`, `inRecord`).
- An unreadable project folder is moved without a lock, under its folder name
  (`projects.ts:moveProjects`).
- Moving settings does nothing when the source has no settings file. Otherwise
  it writes them into a store that has none, or adds only the custom types that
  store lacks, and it never writes over that store's own settings. When either
  side's settings are `"damaged"` or `"newer"`, nothing is written. Either way
  the source's `.localguard` folder is then removed, so settings that can't
  be read are dropped (`moveSettings`).

## Side Effects

- Reads, writes and removes files and folders in a `Store`. This includes the
  document's original bytes, its page text and its images, all in the user's
  chosen store.
- Acquires and releases project locks through `LockPort` (`moveProject`).
- Calls `crypto.randomUUID()` and `new Date()` for new project ids and creation
  times (`createProject`, `duplicateProject`). `copyProjectInto` calls only
  `crypto.randomUUID()`, and the copy keeps its `created`.

## Verification

- Run: `pnpm test`
