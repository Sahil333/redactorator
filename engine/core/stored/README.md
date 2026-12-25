# Stored projects

## Overview

Projects as they are kept in a `Store` (`engine/storage/store.ts`). Each
project is a folder that holds its original files under their own names and its
records in a hidden `.localguard/` folder. Each reader tag (`READER_TAG`,
such as `pdf-4`) has a folder of its own there, and files are only ever added:
an older build still finds the project as it last saw it
(docs/designs/pdf-leak-suite.md, part 3). The one exception is removing a
document: its files in this build's tag folder, its stored words and its
original are deleted; older builds' tag folders keep theirs
(docs/designs/ocr-and-images.md, T40; `../session/effects/remove.ts`). While
the folder holds a newer release's record, below, no file of a removed
document is deleted.

- `<folder>/.localguard/project.json`, `text/<id>.json` and
  `images/<id>.json`: as the last build before reader tags wrote them; never
  written again.
- `<folder>/.localguard/<tag>/project.json`: this build's project record,
  whose text pieces carry their letters.
- `<folder>/.localguard/<tag>/text/<documentId>.json`: the document's page
  text as this build reads it, with the tag and the removed kinds.
- `<folder>/.localguard/<tag>/images/<documentId>.json`: its placed images.
- `<folder>/.localguard/<tag>/working/<documentId>.not-redacted.pdf`: its
  working copy, which holds every marked value until export, so its name says
  so.
- `<folder>/.localguard/<tag>/findings/<documentId>.hits.json`,
  `.state.json` and `.run.json`: its open findings review's hits, that
  review's state or the notice left in its place, and the record of its last
  run (docs/designs/auto-mode.md, Technical Plan, section 5). The hits hold
  the found values' text; the run record holds no value.
- `<folder>/.localguard/<tag>/findings/<documentId>.model.hits.json`,
  `.model.state.json` and `.model.run.json`: the same three for the model
  stage (docs/designs/model-stage.md, Technical Plan, section 8), written by
  the Session's findings effect; the hits file is written again after each
  page the model reads.

Everything in a tag folder but `project.json` is derived from the original, so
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

`<folder>/.localguard/project-4.json`, `<folder>/.localguard/versions/` and
`<folder>/.localguard/<tag>/findings-4/` are a newer release's record of the
project, its versions and its findings files (docs/designs/phased-workbench.md,
section 10). This build reads none of them. It looks only for
`project-4.json`, for the notice that a newer release has worked on the
project (`hasNewerRecord`).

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
      unreadable entry with its `problem`, or undefined. It reads the tag
      folder's project file; else the newest older tag folder's, the highest
      number below this build's; else the root one.
    - `listProjects(store, tag)`
  - `recordsIn(folder, source)`: the folder of a project's records from a tag
    folder or the root, which the findings paths are built from.
  - Migrating: `migrateToTag(store, read, tag)` copies a project read from an
    older folder into the tag folder, with each text piece's letters filled
    by `migratePieces` from the older stored text. It copies no findings
    file: each document whose older folder holds a readable hits file, of
    either stage, gets a state file of kind `dropped`, reason
    `reader-changed`, for that stage in the tag folder.
    Open, rename, archive, duplicate and import all reach it through
    `inTag`, or call it. `inTag(store, read, tag)`
    is the project as kept in the tag folder, migrated first when need be.
  - Making and saving projects (all into the tag folder only):
    - `saveProject(store, stored, tag)`
    - `createProject(store, name, added, tag, keep)`: in a new folder named by
      the project's id, of the documents `keep` keeps, saved once. Returns the
      project, absent when none was kept, and the files refused for not being
      kept.
    - `duplicateProject(store, read, tag)`: in a new folder named by the
      copy's id, without what only a newer release reads.
    - `writeOriginals(store, stored, added, tag, keep)`: returns the new
      `ProjectDocument`s, each with no marks and nothing `rejected`,
      `ocr: "pending"` when its `toRead` is set, and the `format` of an image
      file. Each original keeps its chosen name, and so its type, unless a
      file in the folder already has it, whether the record lists that file
      or not: then it gets ` (2)` and so on. One whose
      name leaves nothing once made safe is named `Document.pdf`, or for an
      image file `Document` with its format's ending (`imageFiles`). Once
      every file is written it asks `keep` which ids to keep,
      removes the files of the others with the paths it holds for undoing a
      failed write, and returns those others' chosen files as refusals with
      the reason `keep` gave (`free-limit` or `count-unreachable`).
    - `preparedPaths(folder, tag, id)`: the paths of a document's working
      copy, text and images in a tag folder; `originalPath(folder, document)`:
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
    folder), and `findOriginal(store, folder, document)`: the original, or
    undefined when it is gone or its SHA-256 is not the one recorded. An
    update, the reading queue, the readings a search or an approval uses,
    opening a document and a duplicate all read the original through it.
  - `hasNewerRecord(store, folder)`: whether the project's `.localguard/`
    folder holds `project-4.json`; one that can't be listed counts as holding
    it, so nothing of a removed document is deleted on a guess.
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

- `findings.ts`
  - `findingsFiles(readerFolder, document)`: the paths of a document's three
    findings files.
  - `readFindings(store, readerFolder, document)`: `StoredFindings`, each file
    parsed, or undefined when it is missing, can't be read or doesn't parse;
    `readHits` reads the hits file alone. Writes and removals go through the
    Session's save queue (`../session/effects/save.ts`).
  - `modelFindingsFiles(readerFolder, document)`: the paths of the model
    stage's three files; `everyFindingsFile(readerFolder, document)`: all six,
    which removing a document deletes.
- `modelFindings.ts`
  - `readModelFindings(store, readerFolder, document)`: the model stage's
    three files, read as `StoredModelFindings`, when a Session begins;
    `readModelHits` reads the hits file alone.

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
  A duplicate, and an import or a move whose copy gets a new id, leave out
  `.localguard/project-4.json`, `.localguard/versions/` and each tag folder's
  `findings-4/`, which hold the old id, so no two projects share an id there
  (`projects.ts:newerOnly`). A move or an import that keeps its id copies
  them.
- `duplicateProject` names the copy `<name> (copy)` and gives it a new id and
  creation time, in the tag folder only (`projects.ts:duplicateProject`).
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
