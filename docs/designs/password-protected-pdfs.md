# Opening password-protected PDFs

*   **Author:** Sahil Chaddha
*   **Status:** Reviewed on 2026-12-30, rewritten, and the new parts checked once more. Slices 1 and 2 are built
*   **Date:** 2026-12-30

--------------------------------------------------------------------------------

## Overview

A PDF that needs a password to open is refused today. With this feature it is listed in the project instead, as a
file that needs a password. When the user types a password, the app tries it on every such file in the project. The
files it opens are then added like any other files, unless the free limit is reached or a file can't be cleaned.

Three rules shape the design:

1.  **A waiting file is not a document yet.** It is kept apart from the project's record and becomes a document
    only once it is unlocked and added.
2.  **Unlocking comes before preparation.** It takes a file and a password and gives back an ordinary PDF.
    Preparation does not know there was a password.
3.  **One password is one ordinary add.** The files it opens go through the same steps, the same claim and the same
    notices as files the user drops on the project.

### Terms

| Term | Meaning |
| --- | --- |
| Project folder | A folder on the user's disk, or in browser storage, holding the project's files. App data is in its hidden `.localguard/` folder |
| Record | `project-4.json` in `.localguard/`: the project's documents, marks and settings |
| Prepare | Make the working copy of a PDF: hidden parts removed, saved without encryption. The app shows it, reads it and writes cleaned files from it |
| Update | After some releases the app prepares every document again from its original |
| Reader tag | The version of the preparation code. An update runs when it changes |
| Claim | Asking the server to count a document's id against the free limit of 10. An id already counted costs nothing |
| Removed file | A file taken out of the project. The record keeps its id and hash, so that adding it again gives it the same id |
| Waiting file | A file listed in the project that is not a document. It **needs a password**, **can't be cleaned**, or is **unusable** because its stored copy is damaged |

## The Problem

Accountants (CPAs) are early users. They add many client files at once, and some of those files are protected with a
password. One batch can hold several passwords.

Today each such file is refused with "This PDF is encrypted. Remove its password in the app that made it, then open
it again." The user has to:

*   remember which files were refused, since the message goes away once dismissed;
*   open each one in another app and save an unprotected copy, which then lies in an ordinary folder;
*   add the copies one more time.

When the user does not have the password, nothing in the project reminds them that a file is missing. A client's
folder can look finished without it.

## Goals

*   **Files that need no password are not held up as they are added.** They join as they do today, with no question
    in the way.
*   **Files that need a password are saved with the project.** They are there after a reload, and after the project
    is duplicated, moved or imported, until they are added or removed.
*   **A password is typed for one file, in its row, and can be tried on every file that needs one,** and one result
    says what was added.
*   **The app never saves or sends a password,** and Chrome does not offer to save it.
*   **An unlocked file is an ordinary document,** with the same counting, review and checks as any other PDF.
*   **The user can't miss that files wait.** A notice, the document list and Home say how many need a password.
*   **The user is told that protection is lowered,** where the password is typed.
*   **An older build still opens the project,** and leaves the waiting files alone (section 11 has the limits).

## Non-Goals

*   Remembering passwords, even until the tab closes. A password is typed again after an upgrade, after a failure,
    and for files added later.
*   Saying which password opened which file.
*   Encrypting the project folder. The decision of 21 November 2026 stands: no encryption at rest in v1.
*   PDFs locked with a certificate instead of a password. They are refused as today, as files that could not be
    opened. A sentence of their own can come once a real one is seen.
*   Protected PDFs in Restore, and a password on the cleaned file.
*   Counting files that can't be cleaned on Home. They are listed in the project only.
*   Finding, guessing or removing a password the user does not have.

## What the owner decided (30 December 2026)

This table is the record of these decisions.

| # | Question | Answer |
| --- | --- | --- |
| O1 | Who is it for? | CPAs who add many files at once, with several passwords in one batch |
| O2 | May asking hold up the other files? | No |
| O3 | What happens to a file whose password the user does not have yet? | It is saved with the project and stays listed until it is unlocked |
| O4 | May the project hold a readable copy of a file the client had protected? | Yes. Once added, the protected file is in the project folder, and the unlocked copy is hidden in `.localguard/` |
| O5 | How do these files meet the free limit? | They are always listed and count only when they are added. When a password opens more files than fit, they are added in list order until the limit is reached, and the rest wait. With none left, the limit notice and Upgrade take the place of the password field |
| O6 | Is there an exception to O5? | Yes: the field stays while the list holds a removed file that was added again, since it was already counted. Only such files can then be added |
| O7 | May the project be held while files are added? | Yes, as when files are added today |
| O8 | Do files join one by one, with the next password typed meanwhile? | No. One password is one add; the next one waits until it ends |
| O9 | Which password field? | Text that is masked, so Chrome does not offer to save it. A screen reader may speak the password; no note says so |
| O10 | Which sentence tells the user about the copy? | "This project keeps a copy that opens without a password." |

The owner was also told the following and did not object:

*   A file that opens but can't be cleaned stays listed, with Remove, and is not counted among those that need a
    password.
*   After a temporary failure, such as a failed save, the user types the password again.

Once the owner had tried slice 2 on localhost, on the same day, they changed four points. Where an older part of this
document differs, these hold:

| # | Question | Answer |
| --- | --- | --- |
| O11 | One field for all the files? | No. Each file's password is typed in its own row, one row open at a time, with a tick box, off at first, that uses it for all the files. Chosen from three clickable drawings, against a field on every row, and against the app trying the password on the other files by itself |
| O12 | Which sentence tells the user about the copy? | "This project keeps a non-encrypted copy of the original file.", or "files". It replaces O10's |
| O13 | Show and Hide? | An eye icon inside the field |
| O14 | Where do the messages go? | Inside the section "Need a password", as warnings: under the field for the file it was typed for, and under the section's title otherwise. None is in the notification area |

## Departures from the PRD and other designs

*   **`docs/PRD.md`, DOC-4** says a file that needs a password to open is "refused or flagged, never passed through
    silently". A waiting file is flagged, but the rule can be read as meaning it is never processed. The owner
    changes the PRD. Suggested wording: "A file that needs a password is never passed through silently. It is
    listed as needing one, and is processed once the user types the right one."
*   **`docs/Implementation-Plan.md`** also says "refuse password-protected" for DOC-4. It is a copy the owner
    changes.
*   **[accounts-and-offline.md](./accounts-and-offline.md)**, CUJ 2 and section 8: the protected file is listed, not
    refused, and a project can be made of waiting files alone.
*   **[pdf-leak-suite.md](./pdf-leak-suite.md)**: `encrypted` is no longer a refusal when a file is added.

## What was tried

All on 30 December 2026, with the repo's MuPDF build under Node and with Chrome 159 in a fresh profile on macOS.
The scripts are not in the repo.

| Trial | Result |
| --- | --- |
| Lock 207 of the repo's test PDFs with AES-256, unlock them, then prepare them | For 205, the same outcome, page text and list of removals as for the plain file. For the other two, only the note about earlier versions was missing, because locking them had merged the versions |
| Unlock `fixtures/encrypted.pdf`, which pikepdf had locked | Same text |
| Give the password, then run preparation without unlocking first | The file is still encrypted after the first save, and its text reads as empty, with no error |
| Open a file whose password holds an accented letter | The two Unicode forms of the letter, NFC and NFD, are different passwords |
| Count versions of a file with an earlier one (locked by MuPDF with RC4-128, AES-128 and AES-256, and by pikepdf with AES-256) | 2 without the password, 1 in the unlocked copy |
| Try a wrong password 50 times on a two-page file | About 14 ms each |
| Type into a real password field, with `autocomplete` absent, `off` and `new-password` | Chrome's password manager log says it would offer to save it, each time |
| Type into masked text | No offer, and the text was not among Chrome's network requests with enhanced spell check on. A plain text area's text was |
| Read both fields from Chrome's accessibility tree | The real field gives dots. The masked one gives the real characters |
| Slice 2's build: 12 synthetic protected files with four passwords, three files each, in Chrome on an Apple laptop with 11 cores. One file of each three is a scan of 6 pages, 4.9 MB; the others are typed, of 4 to 20 pages; 19 MB in all | From Enter to the result, 1.3 s for each password, 5.2 s in all. The tab, its workers included, peaked at 570 MB with reading scans turned off, from 210 MB before. With it on, as it is by default, the scans of the first password are read while the next is typed, and the tab peaked at 2.0 GB, which is reading's own need ([ocr-and-images.md](./ocr-and-images.md)) |

**Not tried:** PDFs protected by banks or tax software, real scans, memory and time for a real batch, a Chrome profile
signed in to Google, and VoiceOver. "By hand before release" lists them.

## Critical User Journeys (CUJs)

### CUJ 1: A batch with some protected files

*   **Given**: a CPA with an open project and room under their limit.
*   **When**: they add 40 PDFs, 12 of which need a password.
*   **Then**: the other 28 join as they do today. A notice says "12 files need a password." Above the documents, a
    group "Need a password (12)" lists them. They are not counted as documents.

### CUJ 2: Several passwords, to the end

*   **Given**: the 12 files, with four passwords between them.
*   **When**: the CPA types the first password in a file's row, ticks "Use for all 12 files" and presses Enter.
*   **Then**: the list shows the five files it opened as "Preparing…". Once they are added, the section says "5 files
    added." The field of the next file is open, empty and has the focus, ready for the next password.
*   **And when** the box is not ticked, only the file in whose row the password was typed is tried.
*   **And when** a password opens nothing, a warning under the field says "Wrong password", or with the
    box ticked "That password opened no files." What was typed stays in the field, so a slip can be corrected.
*   **And then** the CPA reviews, approves and downloads one of the five as any other document. The cleaned file has
    no password.

### CUJ 3: A password that comes two days later

*   **Given**: two files still need a password, and the CPA closes the browser to ask the client.
*   **When**: they come back two days later.
*   **Then**: the project on Home says "2 files need a password". Inside it the two files are still listed, and the
    password from the client opens them.

### CUJ 4: Every file in the batch is protected

*   **Given**: a user on Home with no project open.
*   **When**: they drop five PDFs that all need a password.
*   **Then**: a project is made and opened. It holds five waiting files and no documents, and shows the password
    field.

### CUJ 5: The free limit

*   **Given**: a free user with 2 documents left and 5 files that share one password.
*   **When**: they type it.
*   **Then**: the first two in the list are added and counted. The section says "2 files added." and goes on
    listing the other three. Their fields give way to the limit notice, with Upgrade. After upgrading, the user types the password again.
*   **And when** a free user with none left drops a folder, its protected files are still listed, and its other
    files are refused as today.

### CUJ 6: A file that opens but can't be cleaned

*   **Given**: a waiting file that is an XFA form.
*   **When**: the right password is typed.
*   **Then**: the file moves to the group "Can't be used", with the reason and Remove. It costs no free document, and
    later passwords are not tried on it.

### CUJ 7: An update of the app

*   **Given**: a project with documents that were unlocked earlier, one of which had an earlier version inside.
*   **When**: a new release prepares every document again.
*   **Then**: they are prepared from the unlocked copies, no password is asked for, and approving still lists
    "Earlier versions of the file" as removed.

### CUJ 8: The tab closes while files are being added

*   **Given**: a password has opened five files, and they are being added.
*   **When**: the tab closes.
*   **Then**: on the next opening, either all five are documents or all five still need a password. No file is listed
    twice, and none is lost.

### CUJ 9: Removing a waiting file

*   **Given**: a waiting file the user no longer wants.
*   **When**: they choose Remove on it and agree.
*   **Then**: the project's copy is deleted and the file leaves the list. The user's own file elsewhere is not
    touched.

### CUJ 10: At the limit, a removed file comes back

*   **Given**: a free user with none left, who removed an unlocked document and adds the same protected file again.
*   **When**: they look at the list.
*   **Then**: that file's row has a password field, below the limit notice. The password adds it and costs nothing.

## Technical Plan (Architecture)

### 1. The pieces

```text
 chosen files ─► intake ─┬─ needs no password ─► prepared files ─┐
                         │                                       ▼
                         └─ needs one                      write, claim, record ─► documents
                              │                                  ▲
                              ▼                                  │
                   .localguard/locked/<id>/                      │
                     file.pdf, entry.json                        │
                              │                                  │
      password ─► try each ───┴─► those it opens: unlock, prepare┘
```

| Piece | New or changed |
| --- | --- |
| PDF worker | Two new requests, `tryPassword` and `unlock`. A refusal with `encrypted` also says whether the file has earlier versions |
| Intake | A PDF that needs a password goes to a new list, `waiting`, instead of being refused. A second entry takes the files a password opened |
| Storage | Two new folders in `.localguard/`: `locked/` and `unlocked/` |
| Session | The list of waiting files, and the commands `waiting.unlock` and `waiting.remove` |
| Screen | Two groups above the documents, the password field, a notice, and a count on Home |

The record does not change. The reader tag does not change either, since the result for a file that opens is the same,
so this release does not make every document be prepared again.

### 2. Waiting files on disk

Each waiting file has a folder of its own, `.localguard/locked/<document id>/`:

*   `file.pdf`: the user's file, byte for byte.
*   `entry.json`: written last and deleted first, so a folder without it is an add or a removal that did not finish.

| Field of `entry.json` | Meaning |
| --- | --- |
| `format`, `version` | `redactorator-waiting-file`, 1. A higher version is listed as unusable and never written over |
| `id` | The id the document will have |
| `file`, `from` | The file's name, and the path of the folder it was chosen from, absent when there was none |
| `sha256`, `size` | Of `file.pdf` |
| `added` | The time of the add, the same for each of its files. The list is ordered by it, then by path |
| `state` | `needs-password`, or `cannot-clean` with the reason's `code` |

*   **A missing folder reads as empty.** No project made before this feature has `locked/` or `unlocked/`, and Home
    must go on listing those projects.
*   **An entry that can't be read is listed as unusable,** under its folder's name, with Remove. So is, under its own
    name, one whose `id` is
    not its folder's name, as after a folder was copied by hand, which would give two documents one id; and one whose
    `file.pdf` is missing, or whose hash turns out to be wrong when a password is tried. One bad entry never fails
    the list or Home.
*   **Waiting files take part in nothing else:** Auto, spreading marks, approval and downloads see documents only.

Duplicating, moving and importing copy `.localguard/` whole (`engine/core/stored/projects.ts:549`, `:563`, `:589`),
so waiting files go along with no new code. A duplicate keeps the ids, as it does for documents.

### 3. Adding files

Intake (`engine/core/intake.ts`) prepares each file and gets the code `encrypted` for one that needs a password. It now
puts that file in `waiting`.

*   **Ids.** A removed file takes its old id when it is listed, and the id is used up for the rest of the add. Later adds
    do not hand out an id a waiting file already has. Any other file gets a new id.
*   **Past the free limit** a file is refused without being opened (`:119`). A PDF there is now read, and `tryPassword`
    asks whether it needs a password. If it does, it is listed; if not, or if it can't be read, it is refused with
    `free-limit` as before. Files are taken in name order, so without this step a file's name would decide whether it
    is listed.
*   **Memory.** `waiting` keeps the chosen file, its hash and its size, not its bytes. The file is read again when it
    is written, and checked against the hash.
*   **The same file added twice is listed twice,** as an ordinary PDF becomes two documents.
*   **Order.** Waiting files are written first, which is only a copy, then the others join as today. One that can't be
    written is refused alone with `add-save-failed`.
*   **A removal under way ends first.** Removing a document frees its id at once and deletes its files a little later,
    its `locked/` folder included. A file added again under that id is therefore written only once no removal is under
    way, as `clearHeld` waits today (`engine/core/session/effects/add.ts:62`). `waiting.unlock` waits in the same way,
    and `waiting.remove` counts as a removal.

**Making a project from files** needs at least one document or one waiting file. The order is: waiting files,
documents, claim, record. If neither is left, the folder is removed and no project is made, as today. A document or the
record that can't be written fails the whole project, waiting files included, as today: nothing is left, and the user is
told that the change could not be saved.

### 4. A password is one add

`waiting.unlock(password, only)`, with `only` the one file to try, or none for every file that needs a password, does
this, inside the operation `adding` that files use today:

1.  The gate is asked as for `documents.add`, and `addStarted` begins the hold, with no names yet.
2.  For `only`, or each file that needs a password in list order: read `file.pdf`, check its hash, and ask `tryPassword`.
3.  If the password opened none, `addFailed` ends the hold, and the command says so. It never says so when a file could
    not be tried.
4.  Otherwise `addStarted` is sent again with the names of the opened files, which the list shows as "Preparing…".
5.  Intake's second entry takes the opened files one by one, up to the free limit: `unlock`, then `prepare`.
6.  Files that can't be cleaned get that state in their `entry.json`, while the hold still keeps them from being
    removed.
7.  The write step writes the others, one claim is made, and one `documentsAdded` adds them all.
8.  Once the record has landed, the `locked/` folders of the added files are deleted.

**Intake's second entry** shares the loop's body with the first and differs in four ways:

*   it takes the files in list order, not by path;
*   each file keeps its own id. Matching by hash, as for removed files today, could give a file its twin's id;
*   a file whose id the project holds as removed uses none of the free limit;
*   every refusal carries the file's id, since two files can have one name. The Session lists the file by it, and
    leaves it out of its answer.

| `tryPassword` answers | What happens |
| --- | --- |
| `opens` | The file is one of those to add |
| `wrong` | It goes on waiting |
| `not-needed` | It is added as an ordinary file, with no unlocked copy |
| `unreadable` | It is listed as unusable, and refused with `unreadable-file`, whose sentence is then the one for a damaged copy. The same holds for a stored copy that can't be read or whose hash is wrong |
| None: the worker stopped | Trying ends, and every file waits. The command answers with the worker's code |

*   **What the hold refuses** is what it refuses today while files are added: opening another document, approving, undo
    and redo, the project's name and choices, previews, versions, Discard, removing a document, and adding more files,
    which are refused with `busy-adding` (`engine/core/session/gate.ts:119-128`, `:258-262`). Marking the open
    document goes on. Scans that have been read join once it ends.
*   **Closing the project** waits for the whole add, as today, with step 8 included.
*   **Spellings.** The worker tries the password as typed, in Unicode's NFC and NFD forms, and each of these without
    spaces at the ends, since pasted passwords often carry one. A plain password has one spelling. A PDF
    can have a second password, for changing it, and that one opens it too.
*   **The password lives in the running command** and is dropped when the add ends.
*   **Unlocked files open no tabs,** so that the focus stays in the list.

### 5. When something goes wrong

| What goes wrong | Result |
| --- | --- |
| More files than free documents | The first in the list are added. The rest wait, and the limit notice shows in the section |
| The server is not reached | The files written are removed again, and all wait, with `count-unreachable` |
| A write fails | The files written are removed again, and all wait, with `add-save-failed` |
| The record can't be saved | The files are documents. The usual save-failed state shows, and the next change tries again. Their `locked/` folders stay until the project is next opened |
| `unlock` or preparation refuses a file | That file can't be cleaned. The others go on |
| The PDF worker stops | While passwords are tried: every file waits. Later: files already prepared are added, the rest wait. A stopped worker never marks a file as one that can't be cleaned |
| The tab closes | Section 7 |

**A file is a document or a waiting file, never both.** Once `documentsAdded` is sent it is a document, and a waiting
file whose id is a document is not listed, counted or tried. Without this rule a failed save followed by the same
password would add a second document with the same id.

**"Can't be cleaned" is stored** when the refusal's code is one of the reader's own (`readerErrorCodes`) other than
`encrypted`. Such a refusal can be a passing one, such as running out of memory. Removing the file and adding it again
starts afresh.

### 6. The unlocked copy

`.localguard/unlocked/<id>.not-redacted.pdf` holds the file without its password. The project folder has the protected
file under its own name, and the record keeps that file's hash. So a removed file that is added again still takes its
old id.

*   **It is used only when it is needed.** Preparing an original (`prepareOriginal`, `engine/core/intake.ts:53`) starts
    with the file in the project folder. Only if that is refused with `encrypted` is the unlocked file asked for. An
    unlock, an update (`engine/core/session/effects/reprepare.ts:175`) and the reading queue
    (`engine/core/session/effects/ocrQueue.ts:221`) all go through this function, and each says where its unlocked
    file comes from. A stray copy can't take the place of a PDF that never had a password.
*   **Earlier versions.** Unlocking merges a file's versions into one, so the count is taken from the protected file as
    it is refused. "Earlier versions of the file" is then added to what preparation removed, in sorted order, each time
    the document is prepared.
*   **The record does not mention the copy,** since an older build would drop the field at its next save.
*   **If the copy is missing,** an update fails for that document, which then can't be opened, as for any document that
    can't be prepared again. Removing it and adding the file again puts it right, without its marks.

### 7. Opening, removing and cleaning up

As a project opens, under the lock that keeps other tabs out, and in this order:

1.  Each `locked/` folder whose id is a document is deleted: its add had finished.
2.  Each `locked/` folder with no `entry.json` is deleted: its add or removal had not finished.
3.  What a cut-short add left under the id of a waiting file is cleared: working copy, page text, images and findings.
    `clearRemoved` (`engine/core/session/effects/remove.ts:94`) does this for removed files, and now takes these ids too.
4.  Each unlocked copy whose id is not a document is deleted. This also covers a document that an older build removed.

*   **Step 3 must never be given the id of a document.** `clearRemoved` deletes a document's versions too, so a
    `locked/` folder left over after its add would cost the approved files. The ids of all documents are taken out
    before the call.
*   **Waiting files are never matched by hash.** A user may keep the protected PDF in the project folder by hand, and
    matching would delete it. The price: a tab closed at the wrong moment can leave a protected file in the project
    folder that no document lists, and the next add then writes "name (2).pdf". The same happens with ordinary files
    today ([accounts-and-offline.md](./accounts-and-offline.md), section 8).
*   **When a newer release has saved a record of the project,** nothing in `locked/` or `unlocked/` is deleted or changed,
    as for removed documents today. That holds for steps 6 and 8 of section 4 too, and `waiting.remove` is refused with
    `newer-release`.

**Removing a waiting file** asks first, then deletes `entry.json`, the folder, and what step 3 names. It is refused with
`remove-while-busy` while an operation runs. **Removing a document** also deletes its unlocked copy, and any `locked/`
folder of its id, which would otherwise be listed again after a failed save.

### 8. The worker's requests

| Request | Answer |
| --- | --- |
| `tryPassword(bytes, password?)` | `opens`, `wrong`, `not-needed` or `unreadable`. With no password: `needs-password`, `not-needed` or `unreadable` |
| `unlock(bytes, password)` | The unlocked bytes, or a code |

`unlock` removes the password, saves the file without encryption, opens the result and compares it with the protected
file. The number and size of the pages must match, and no letter may be missing or moved, or the code is
`unlock-failed`. It has its own check because preparation compares its result only with the bytes it is given, which
here are the unlocked ones. The check sees letters, not pictures. A protected scan, judged by the outside checker,
covers those.

Both answer a fixed code for anything that is thrown, so no text of an error leaves the worker.

### 9. The password fields

Each file that needs a password has a row. One row at a time has a field: the first, or the one whose "Enter password"
was pressed. It is a text field whose characters CSS hides (`-webkit-text-security`), outside any form, with
autocomplete, spell check and capitalisation off, and an eye icon inside it that shows and hides what was typed. Chrome
offered to save the password for each real password field tried.

*   The field's name is "Password for" and the file's name. Under the section's title, once: "This project keeps a
    non-encrypted copy of the original files."
*   Below the field, when more than one file needs a password: "Use for all 4 files", a tick box, off at first. It stays as set
    while several files need one.
*   Enter tries the password. The field is then read-only until the add ends. It is not disabled, so it keeps the focus.
*   While documents can't be added for another reason (an approval, a preview, an update, or a stopped worker,
    `SessionState.can.add`), the field is read-only too, what was typed stays, and a line under it says why (section
    10). A password refused all the same, because work began at that moment, is treated in the same way. The sentences
    for adding files are not used here: "Add it again" would list the file twice.
*   When the file is added its row goes, and the next file's field opens with the focus, unless the user has moved the
    focus elsewhere. After a password that opened something but not this file, the field is emptied. After one that
    opened nothing, the text stays.
*   What is typed is kept in the field itself, and is gone when its row closes.
*   What the last password came to shows until the next thing the user does: another password or row, adding files,
    opening a document or removing one. When the last file is added, the message is all that is left of the section.

**Which files have a field:** every one, while the account is paid or has free documents left. After that, only one with
the id of a removed file, since it is counted already, and with no tick box. The limit notice then shows above the rows.

### 10. The screen

**Two groups, above the documents:** "Need a password (7)", with a row for each file and a field in the open one, and "Can't be used
(1)", for files that can't be cleaned or whose stored copy is damaged. A row shows the file's name, the folder it came
from, the reason in the second group, and Remove. A group with no rows is not shown. Waiting files can't be opened and
are not in the number beside "Documents". There is no padlock or tick, so a file looks neither protected by the app nor
finished.

**Words.** Each has a form for one file, and so do the first group's title, "Needs a password (1)", and slice 1's
sentence, "To use this file, save a copy …".

| When | Text |
| --- | --- |
| Files wait: when the project opens and when some are added, until dismissed | "12 files need a password." |
| A password added files | "5 files added." |
| It did not open the one file it was tried on | "Wrong password" |
| Tried on all, it opened none | "That password opened no files." |
| Passwords have to wait | "You can type a password once the current work is done." |
| The PDF worker stopped, also half way through the files | "The PDF engine stopped. Reload the page, then type the password again." |
| It opened files that were not added | The sentence for each reason, once. The files are still listed. For one that can't be used: "form.pdf can't be used.", with the reason on its row in the other group. For the free limit: the limit notice |
| `add-save-failed`, after a password, under the field | "This file could not be saved in the project. Check that the disk has space, then type its password again." |
| `unlock-failed` | "The password was right, but this PDF can't be opened here. Save a copy without its password in another app, then add that copy." |
| The stored copy is damaged | "The project's copy of this file is damaged or missing. Remove it here, then add the file again." |
| Removing a waiting file | "The project's copy is deleted. Your own file stays where it is." |
| Removing it is refused while work runs | "This file can't be removed yet. Try again once the current work is done." |
| Removing it is refused, as a newer release has a record of the project | "This file was not removed. Remove it in the newer version that changed this project." |
| A project with waiting files only, in slice 1 | "Drop PDFs or images here to add them." |
| The same, in slice 2 | "Type a password in the list to open a file, or drop PDFs or images here to add them." |
| On Home, beside the approved count | "3 files need a password" |

All of these but the first are in the section, and a live region of the list, there before any password, has a screen
reader say them.

### 11. Older builds

*   **The project opens as before,** without its waiting files. A tab not yet reloaded behaves the same way.
*   **Unlocked documents work** in an older build with the same reader tag, which every build before the next change of
    preparation has. One with another tag prepares every document again and fails on these with `encrypted`. They work
    again in the newer build.
*   **A project of waiting files alone looks empty** in an older build, and could be deleted by mistake.

### 12. Where a password can be

| Place | Rule |
| --- | --- |
| The field's component | Until it is emptied or gone from the screen |
| The running `waiting.unlock` | Until its add ends |
| Messages to the PDF worker | In `tryPassword` and `unlock` only. No answer or error contains it |
| MuPDF's memory | Not cleared until reused. Text about this feature may say "not saved or sent", never "erased" |
| Session state, stored files, error text, requests, logs | Never |

The password is not dispatched, because the Session's state is read by the whole app.

## Alternatives Considered

"Rejected by owner" names the decision in the table above. The others were rejected while this design was written or
reviewed, for the reason given.

### What happens to a protected file

| Alternative | For | Against, and why it was rejected |
| --- | --- | --- |
| **A1. Ask while adding, and save nothing** | Much the smallest change | Rejected by owner (O3): a file whose password comes days later must still be listed |
| **A2. Keep only the protected file, and ask again when it is needed** | No unlocked copy on disk | Rejected by owner (O4). Every update would ask for the password, while the working copy and page text stay readable anyway |
| **A3. Encrypt the project folder** | Would protect every document, not only these | A much larger project. It needs a passphrase, and forgetting it would lose the work (21 November 2026) |
| **A4. Point to the user's own file instead of copying it** | No second copy of the protected file | It breaks when the file is moved or renamed, and Chrome asks for permission again |
| **A5. Put the unlocked copy in the project folder in place of the protected file** | An older build could prepare the document again | It looks the same as the client's protected file, so it could be sent by mistake. Its hash differs, so a removed file added again would cost a second free document |

### Where waiting files are kept

| Alternative | For | Against, and why it was rejected |
| --- | --- | --- |
| **A6. As documents, with a flag** | One list for everything | A document needs at least one page (`engine/core/formats/project.ts:217`), so an older build calls the whole project damaged |
| **A7. A new list in `project-4.json`** | One file to save | An older build drops the list on its next save |
| **A8. A new `project-5.json`** | Room for any change | An older build goes on with an out-of-date record of the same project |
| **A9. One index file for all waiting files** | One file to read | If it is damaged, every waiting file is lost from the list, not one |
| **A10. A folder of files with no `entry.json`** | The smallest storage | No place for the id, the hash, the folder the file came from, or why it can't be cleaned |

### Unlocking and adding

| Alternative | For | Against, and why it was rejected |
| --- | --- | --- |
| **A11. Pass the password into preparation** | One request instead of two | Preparation saves the file and opens it again, twice. In the trial its text then read as empty, with no error. Updates and Restore share this code |
| **A12. Add the opened files one by one, and take the next password meanwhile** | A closed tab keeps the files already added, and passwords can be typed one after another | Rejected by owner (O8), after the review. It is a second way to add files, with a hold, a queue and a claim of its own. An update could end its hold early, and its result was said before it was true |
| **A13. Add the files in the background** | The user could open and approve documents meanwhile | Rejected by owner (O7): it needs a new queue that gives way to approvals, updates and closing |
| **A14. Write the unlocked copies to disk before the files are added** | The password is dropped sooner, and a closed tab could go on | A third state, and readable copies of files that never joined |
| **A15. A side file with a hash for each unlocked copy** | A damaged copy would be noticed | The working copy, from which cleaned files are written, has no such check either |
| **A16. Mark in `entry.json` that a claim was asked** | A crash could not cost the last free document | It covers one short moment. `account uncount` gives the document back |

### Asking for the password

| Alternative | For | Against, and why it was rejected |
| --- | --- | --- |
| **A17. A real password field** | A screen reader never gets the password | Rejected by owner (O9): Chrome offered to save the password in all three variants tried |
| **A18. A password field on each file's row** | Clear which file is meant | Rejected while designing, since a password shared by five files is typed five times. Chosen by the owner after trying one field for all (O11), with a tick box for that case |
| **A19. Several passwords at once, one a line** | Fewer steps for a long list | Hard to hide and to say which line was mistyped. It could be added later |
| **A20. Remember passwords until the tab closes** | Files added later could open by themselves | It needs the password in memory for hours. The goal is to keep none |
| **A21. Say which files each password opened** | More detail | The files leave the group and join the list, which shows it |

### Counting and limits

| Alternative | For | Against, and why it was rejected |
| --- | --- | --- |
| **A22. Count a file when it is listed** | One moment to count | A user would pay for files they may never open |
| **A23. Refuse protected files past the free limit** | No extra reading | Rejected by owner (O5): which files are listed would depend on their names |
| **A24. Show the number of waiting files at each download** | A reminder at the last moment | A download belongs to one document, so the notice would come back each time |

--------------------------------------------------------------------------------

## Risks and Mitigations

"Accepted" means the owner or this design knowingly leaves the risk in place.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| A readable copy of a file the client had protected lies in the project folder, which may sync to a cloud drive | Someone with the folder can read it | Accepted by the owner (O4). It is hidden, its name says `not-redacted`, and the app says it is kept. The app's working copies are readable today too |
| US rules ask tax preparers to encrypt client data at rest, or to use an approved alternative (16 CFR 314.4(c)(3)) | A CPA may be in breach by keeping projects on an unencrypted disk. This is true of every document today | Not settled. Get legal advice before marketing this to CPAs |
| A screen reader speaks the password | People nearby may hear a client's password | Accepted by the owner (O9), with no note |
| A browser extension that helps with writing reads the masked field, which it would skip if it were a password field | The password leaves the browser, by the extension's doing | Checked by hand before release |
| A later Chrome offers to save masked text, or stops masking it | The promise on saving breaks, or the password shows | A test checks the field's type and its masking. Chrome's offer itself can only be checked by hand |
| Protected PDFs from banks and tax software behave otherwise than the test files | They can't be unlocked, or come out wrong | `unlock`'s own check, and real files tried by hand before release |
| Unlocking damages a picture on a scanned page, which has no letters to compare | A cleaned file with a damaged picture | A protected scan judged by the outside checker. Accepted beyond that |
| A large batch takes long, and the project is held meanwhile | The CPA waits | Accepted by the owner (O7). Measured before release |
| The tab closes between the claim and the save, with the last free document | The document is counted, and the file can't be opened without upgrading | Accepted. `account uncount` gives it back. The same can happen when files are added today |
| A duplicated project's files were unlocked in the other copy, and none are left | They can't be unlocked in this copy without upgrading | Accepted |
| A changed unlocked copy is prepared as the document | Marks are placed on other text | Accepted: the working copy has the same exposure |
| An update starts while files are being added, and ends the hold early | An approval could start meanwhile | It can happen with any add today, and is not made worse here. It deserves a fix of its own |
| A project of waiting files alone is deleted in an older build, where it looks empty | The project's copies are lost | Accepted: it needs a rollback or an old tab, and the user's own files are untouched |

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Privacy.** No new request, and no new field in one. No password in state, storage, errors or logs.
*   **Memory.** An add holds each file's original and working copy until all are written. For unlocked files the
    protected original is on disk already and is read as it is written, so a batch holds two copies of each file, as an
    ordinary add does. Measured before release.
*   **Disk.** An unlocked document takes its file's size once more.
*   **Speed.** With 12 files and four passwords that open three files each, files are read and tried 30 times. Wrong
    passwords add more.
*   **Accessibility.** WCAG 2.2 AA, as in the rest of the app. The spoken password is the one known weakness.
*   **Going back to an earlier release** needs no step (section 11).

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Build order

Two slices, each its own pull request. `fallow audit` reports code that nothing uses, so each slice ends in something
the user sees and holds nothing for the other.

**Slice 1: files that need a password are listed and kept.** They are saved with the project, listed with Remove,
announced in a notice and counted on Home. There is no password field yet. In its place the group says: "To use one of
these files, save a copy without its password in another app and add that copy. Then remove the file here."

**Slice 2: a password opens them.** The field, the add, the unlocked copy and the free limit. The sentence of slice 1 is
deleted.

Avoid a release between the two. Do not build this at the same time as the work on pasted text and `.txt` documents:
both change `engine/core/intake.ts` and `engine/core/session/effects/add.ts`.

### Slice 1: files

| File | | Change, and why |
| --- | --- | --- |
| `engine/api/state.ts` | Modify | `WaitingFile`: `{ id, file, from?, state }`, where `state` is `needs-password` or `unusable`. `SessionState.waiting`, the list. `ProjectSummary.needPassword`, a number for Home. It is here and not in `engine/model/`, whose files may import nothing |
| `engine/api/facade.ts` | Modify | `Session.waiting.remove(id): Promise<Result<void>>`. The comments on `documents.add` and `projects.create`, which no longer refuse a protected PDF |
| `engine/api/errors.ts` | Modify | `unknown-waiting-file`, for an id no longer listed. The app never shows it |
| `engine/pdf-protocol/messages.ts`, `engine/pdf-protocol/parse.ts` | Modify | The request `tryPassword`, with a number and the bytes, and its answer `tried`: `needs-password`, `not-needed` or `unreadable`. No password yet |
| `engine/pdf/tryPassword.ts` | Create | Opens the bytes and answers. Anything thrown is `unreadable` |
| `engine/pdf/handler.ts` | Modify | Passes the request on |
| `engine/core/pdf-client/client.ts` | Modify | `tryPassword(bytes)`, with a `Waiting` list of its own that ends when the worker stops |
| `engine/core/formats/waiting.ts` | Create | Reads and writes `entry.json` (section 2). One that can't be read is a result, not an error |
| `engine/core/stored/waiting.ts` | Create | Writes a waiting file, entry last; lists them, a missing folder being empty; counts those that need a password; removes one, entry first; and step 2 of section 7, the only one a project can need before slice 2 |
| `engine/core/stored/projects.ts` | Modify | `createProject` takes a function that writes the waiting files and says which were written, so that this file does not import `waiting.ts` and make a cycle. Order as in section 3. The folder is removed only when neither a document nor a waiting file is left |
| `engine/core/intake.ts` | Modify | `Intake.waiting`: `{ id, file, from?, sha256, size }` and the chosen file to read again. Ids, and the question past the free limit, as in section 3 |
| `engine/core/library/effects/create.ts` | Modify | Goes on when only waiting files were taken |
| `engine/core/library/effects/open.ts` | Modify | Section 7's step 2, unless a newer record is there. Gives the Session the list |
| `engine/core/library/effects/refresh.ts`, `engine/core/library/effects/move.ts` | Modify | One function that lists the projects with their counts, used by both: Home's first list after a reload comes from `move.ts`. A count that fails is 0 and does not fail the list |
| `engine/core/session/changes.ts` | Modify | `waitingListed` with files, `waitingRemoved` with an id |
| `engine/core/session/slices/waiting.ts` | Create | The list, in order |
| `engine/core/session/slices/index.ts`, `engine/core/session/selectors.ts` | Modify | The new part, first filled from the opening's list, and `waiting` in the state |
| `engine/core/session/gate.ts` | Modify | `removeWaiting`: refused with `remove-while-busy` unless the operation is `idle` |
| `engine/core/session/effects/waiting.ts` | Create | `waiting.remove`: section 7's rules. A failed delete answers `change-failed` and the row stays |
| `engine/core/session/effects/add.ts` | Modify | Before intake, takes ids that already wait out of the removed files. Waits for removals under way, writes the waiting files and sends `waitingListed`, then goes on as today |
| `engine/core/session/facade.ts` | Modify | Wires the command, takes the list on opening, and `close` waits for a removal under way |
| `app/WaitingFiles.tsx` | Create | The two groups, their rows, and slice 1's sentence |
| `app/errors.ts` | Modify | "3 files need a password", which the notice and Home share, and the two refusals of removing a waiting file |
| `app/Explorer.tsx`, `app/ProjectView.tsx` | Modify | The groups above the documents, the remove command, and the text of a project with waiting files only |
| `app/useMessages.ts` | Modify | The notice "12 files need a password.", from the state, until dismissed |
| `app/RemoveDocumentDialog.tsx` | Modify | The text for a waiting file, which has no marks or versions |
| `app/Home.tsx` | Modify | "3 files need a password" on a tile |

At 0 left, Home shows no progress while it asks about each file (`app/Home.tsx:542`). Accepted for slice 1; if it is
felt, count these files too.

### Slice 2: files

| File | | Change, and why |
| --- | --- | --- |
| `engine/model/errors.ts` | Modify | `unlock-failed` in `readerErrorCodes` |
| `engine/api/facade.ts` | Modify | `Session.waiting.unlock(password, only)`, whose answer has the shape of `documents.add`: `added`, `reading`, `refused`. Nothing in any of them means the password opened no file. A worker that stopped while passwords were tried is an error, not an empty answer |
| `engine/api/state.ts` | Modify | The state `cannot-clean`, with its `code` |
| `engine/pdf-protocol/messages.ts`, `engine/pdf-protocol/parse.ts` | Modify | `password` on `tryPassword`, with the answers `opens` and `wrong`; the request `unlock` with `unlocked` or `not-unlocked`; `hadVersions` on an error, set only with `encrypted` |
| `engine/pdf/openLocked.ts` | Create | Opens bytes with a password, trying its spellings. Any answer of MuPDF but 0 opens the file. Used by `tryPassword.ts` and `unlock.ts` |
| `engine/pdf/passwordForms.ts` | Create | The spellings, in order, with no repeats |
| `engine/pdf/reopen.ts` | Create | Moved from `engine/pdf/prepare/reopen.ts`, unchanged: `unlock.ts` may not import from `prepare/` |
| `engine/pdf/prepare/reopen.ts` | Delete | Moved |
| `engine/pdf/prepare/annotations.ts`, `engine/pdf/prepare/page.ts` | Modify | Their import of it |
| `engine/pdf/glyphs.ts`, `engine/pdf/prepare/check.ts` | Modify | `shownGlyphs` moves from the second to the first, unchanged, so that `unlock` compares the letters preparation compares |
| `engine/pdf/unlock.ts` | Create | Section 8. Saves with `encrypt=none` |
| `engine/pdf/read.ts`, `engine/pdf/prepare/index.ts` | Modify | `load` counts versions before it lets go of a protected file, in a `try` of its own: an error there must not turn `encrypted` into `open-failed`. The refusal carries the answer. `index.ts` also has the moved import |
| `engine/pdf/tryPassword.ts`, `engine/pdf/handler.ts` | Modify | The password, and the new request |
| `engine/core/pdf-client/client.ts`, `engine/core/pdf-client/errors.ts` | Modify | `unlock(bytes, password)`, and `hadVersions` on `ClientError` |
| `engine/core/intake.ts` | Modify | `prepareOriginal` takes a function that gives the unlocked file, called only after `encrypted`, and adds "Earlier versions of the file" in sorted order. The second entry of section 4 |
| `engine/core/createEngine.ts` | Modify | Hands the second entry to the Session |
| `engine/core/stored/projects.ts` | Modify | `NewDocument` may have an unlocked file, and an original that is read as it is written. `writeOriginals` writes both, and removes them when the claim is not granted. The copy's path, and a function that reads it |
| `engine/core/formats/waiting.ts` | Modify | The state `cannot-clean` with its `code` |
| `engine/core/stored/waiting.ts` | Modify | Reads a file and checks its hash; stores `cannot-clean`; steps 1 and 4 of section 7. The list and the count leave out ids that are documents |
| `engine/core/library/effects/open.ts` | Modify | Steps 1, 3 and 4, in the order of section 7 |
| `engine/core/library/effects/refresh.ts` | Modify | Gives the count each project's document ids |
| `engine/core/session/changes.ts`, `engine/core/session/slices/waiting.ts` | Modify | `waitingChanged`: a file's new state. `documentsAdded` takes out the ids that joined |
| `engine/core/session/effects/add.ts` | Modify | `unlock` beside `add`: section 4. It waits for removals under way first. Both share the steps after intake and one `settled`, so closing waits for either, with the last deletes included |
| `engine/core/session/effects/reprepare.ts`, `engine/core/session/effects/ocrQueue.ts` | Modify | Give `prepareOriginal` the function that reads the copy |
| `engine/core/session/effects/remove.ts` | Modify | `clearRemoved` also takes the waiting ids, never a document's. Removing a document deletes its unlocked copy and a `locked/` folder of its id |
| `engine/core/session/facade.ts` | Modify | Wires the command |
| `app/PasswordField.tsx` | Create | Section 9: the field of one file, with its eye icon and what is said under it |
| `app/usePasswords.ts` | Create | Which files can be given a password, trying one, and what the last came to |
| `app/SectionNotice.tsx` | Create | A warning or a success inside a section of the documents list |
| `app/WaitingFiles.tsx`, `app/ProjectView.tsx` | Modify | The rows, of which one is open, the tick box, the limit notice and the messages, by section 9; what takes the messages away |
| `app/errors.ts` | Modify | `unlock-failed`, the sentences that differ after a password (`add-save-failed` and a stopped worker's), and what is said of the files a password opened |

`engine/core/session/gate.ts` and `slices/operation.ts` do not change: `waiting.unlock` is asked as `addDocuments`, and
the hold is the one files have today.

### Tests and fixtures

**Fixtures,** all synthetic, made by `tests/oracle/make_fixtures.py`:

| Fixture | Made from, and compared with | How |
| --- | --- | --- |
| `locked-letter.pdf`, `locked-letter-2.pdf` | `one-word.pdf`, `two-pages.pdf` | pikepdf, one password for both |
| `locked-accent.pdf` | `letter-a.pdf` | pikepdf, an accented password in NFD. The test types NFC |
| `locked-xfa.pdf` | `xfa-form.pdf` | pikepdf |
| `locked-scan.pdf` | `ocr-scan.pdf` | pikepdf |
| `locked-revisions.pdf` | A new `revisions.pdf`: the page draws one stream, and an appended revision makes it draw another | The first revision holds both streams, the second reachable from the catalog (`/Kept`), since pikepdf leaves out what nothing refers to. pikepdf locks it, with no object streams. The page's and the stream's numbers are then looked up in the locked file, and `append_revision` replaces the page object with `/Root`, `/Encrypt` and `/ID` in the trailer. The page object holds no text or stream, so it needs no encryption |

Tests that need five files with one password lock five copies under different names: the same bytes are listed as many
times as they are added.

| Test file | Slice | | Change, and the result it expects |
| --- | --- | --- | --- |
| `tests/e2e/waiting-files.spec.ts` | 1 | Create | CUJs 1 and 9; CUJ 4 without the field; CUJ 3 as far as the list and Home. A duplicate, a move and an import list the same files. A damaged entry is listed as unusable and the other files as usual. A folder with no entry is gone after opening. The same file twice gives two rows. A project made before this feature is listed on Home |
| `tests/e2e/unlock.spec.ts` | 2 | Create | CUJs 2, 3, 6, 7 and 8; 5 and 10 are in `account-free.spec.ts`. A password typed for one file opens that file alone, and the next field opens with the focus. After two adds, files join in list order. After a failed save the file is one document, and one after reopening. Server not reached: all wait. Worker stops on the first try: all wait, and the app does not say that the password opened no files. Worker stops half way: the files prepared are added, the rest wait, none is marked as one that can't be cleaned. During a preview, the field takes no password and says why. NFC opens the accented file. A file changed on disk becomes unusable. A resumed scan still lists "Earlier versions of the file" |
| `tests/e2e/password-stays.spec.ts` | 2 | Create | Types a known password and finds it in no stored file, request, console line or part of the state. The field is a text field, masked until the eye icon is pressed, outside any form |
| `tests/e2e/remove.spec.ts` | 2 | Modify | A `locked/` folder left over for an approved document costs it none of its versions. A protected PDF put in the project folder by hand stays. Removing an unlocked document deletes its copy, and after a failed save it is not listed again. The file added again while the removal is still deleting is kept, and its password opens it |
| `tests/e2e/account-free.spec.ts` | 1, 2 | Modify | 1: journey 2 lists the protected file, and listing does not count, also at 0 left. 2: unlocking counts; two of five are added with two left; a removed file costs nothing at 0 left |
| `tests/e2e/earlier-release.spec.ts` | 1, 2 | Modify | After a record saved as an older build saves it: 1: `locked/` is unchanged and the files are listed again. 2: `unlocked/` is unchanged too |
| `tests/e2e/projects.spec.ts`, `tests/e2e/redact.spec.ts`, `tests/e2e/spreading.spec.ts` | 1 | Modify | Where a protected PDF stood for a file that is refused, use `no-pages.pdf`. The test that an encrypted PDF is refused is deleted |
| `tests/e2e/leak-suite.spec.ts` | 1, 2 | Modify | 1: the `encrypted` sentence is deleted. 2: types an entry's password when it has one |
| `tests/e2e/leakVectors.ts` | 2 | Modify | The new fields |
| `tests/oracle/leak-vectors.json` | 1, 2 | Modify | 1: `refused-encrypted` is deleted. 2: entries for `locked-letter.pdf`, `locked-revisions.pdf` and `locked-scan.pdf`, with `password`, and `plain`, the file the checker reads as the source |
| `tests/oracle/tests/test_manifest.py` | 1, 2 | Modify | 1: `encrypted` leaves `REFUSALS`. 2: allows the two fields, and judges on `plain` |
| `tests/e2e/redact-unchanged.spec.ts`, `fixtures/golden/redact-content.json` | 2 | Modify | The new entries are recorded once, by the writer of this slice. No line already there changes |
| `tests/e2e/reading.spec.ts` | 2 | Modify | A protected scan is read once it is added |
| `tests/e2e/engine-replies.spec.ts` | 1, 2 | Modify | A malformed answer to each new request stops the worker |
| `tests/e2e/fakes.ts`, `tests/e2e/app.ts` | 1, 2 | Modify | 1: helpers for waiting rows, and a delete that fails. 2: `documentButtons` leaves the field's buttons out; a helper that types a password, and a worker that stops or answers `unlock-failed` |
| `engine/core/session/facade.test.ts`, `engine/core/session/output.test.ts`, `engine/core/library/effects/open.test.ts` | 1, 2 | Modify | Their whole fakes of the PDF client, intake and opening get the new members, or the typecheck fails |
| `engine/pdf/passwordForms.test.ts` | 2 | Create | The spellings and their order |
| `tests/oracle/make_fixtures.py`, `tests/oracle/README.md` | 1, 2 | Modify | 1: the README no longer says that a protected file is refused. 2: the fixtures above and the two fields |

`tests/e2e/restore-pdf.spec.ts` does not change: Restore still refuses a protected PDF with the same sentence.

### Documents

| File | Slice | Change |
| --- | --- | --- |
| `docs/designs/accounts-and-offline.md` | 1, 2 | 1: CUJ 2, and section 8 on refused files and on making a project. 2: files a password opens are claimed like any added file |
| `docs/designs/pdf-leak-suite.md` | 1 | A protected PDF is listed, not refused with `encrypted`, when it is added |
| `engine/api/README.md`, `engine/pdf/README.md`, `engine/pdf/prepare/README.md`, `engine/pdf-protocol/README.md`, `engine/core/README.md`, `engine/core/formats/README.md`, `engine/core/stored/README.md`, `engine/core/pdf-client/README.md`, `engine/core/library/README.md`, `engine/core/library/effects/README.md`, `engine/core/session/README.md`, `engine/core/session/effects/README.md`, `engine/core/session/slices/README.md`, `engine/model/README.md`, `app/README.md` | 1, 2 | New files, requests and functions, in the slice that adds them |
| `docs/PRD.md`, `docs/Implementation-Plan.md` | None | The owner changes them (see "Departures") |

### Verification Plan

*   **While building,** only what a slice changes. Slice 1:
    `pnpm exec playwright test waiting-files account-free earlier-release projects redact spreading leak-suite`.
    Slice 2 adds `unlock`, `password-stays`, `remove`, `redact-unchanged` and `reading`, and
    `pnpm exec vitest run engine/pdf/passwordForms.test.ts`.
*   **Types, boundaries and unused code:** `pnpm typecheck`, `pnpm exec fallow architecture --boundaries`, and
    `pnpm exec fallow audit`.
*   **Outside checker:** `pnpm test:tools`, and the leak suite. It must find no marked value in the files cleaned from
    the three locked fixtures.
*   **Everything:** `pnpm test`, once, after the owner has tried the slice on localhost.

**By hand before release:**

1.  In a Chrome profile signed in to Google, with enhanced spell check and a writing extension on: Chrome does not offer
    to save the password, and nothing marks or sends the text.
2.  With VoiceOver: the field is announced as "Password for" and the file's name, and what a password came to is read out. Whether the password is
    spoken is written down here; it does not stop the release.
3.  Real protected PDFs from a bank, a payroll service and tax software, scans among them: they open, each page looks
    like the protected file's, and marked text is not in the cleaned file. They never enter the repo.
4.  With 12 real files: the time from Enter to the result, and the tab's peak memory. The owner sees both numbers before
    the release.

--------------------------------------------------------------------------------

*Drafted with EGM*
