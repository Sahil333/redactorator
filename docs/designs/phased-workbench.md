# A workbench in phases, with document versions

*   **Author:** Sahil Chaddha
*   **Status:** Draft. Reviewed as a whole and rewritten, then slices 1 and 2 reviewed and corrected. Slices 1
    and 2 are built (pull requests 232 and 233), with the owner's decisions after their prototypes written in
    here. Slice 3 is built in one pull request; its rules and files below were checked against the code then.
    Slices 4 and 5 are built after a review of their own, whose points are settled in here (Order of decisions).
    Slice 6 is built after the owner played its prototype; what they chose, and what the check against the code
    changed, is written in here. Slice 7 is built from the owner's choices in its prototype: section 5 is
    new, and what it changes in sections 1, 3, 6, 7, 9 and 10 is written there. Slice 8, the cross that removes
    and the one value merge, is built from the owner's choices in its prototype; it changes sections 1, 3, 5, 6,
    9 and 10. The report, which was slice 8, is dropped for now, and has no number. The first-time tour is slice 9.
*   **Date:** 2026-12-25

> **Changed by [auto-queue.md](./auto-queue.md), 27 December 2026 (section 2).** Run Auto on a document while
> another run goes puts it in a queue. While it waits, the band says so, and Approve and Skip wait too.

--------------------------------------------------------------------------------

## Overview

The workbench takes a document from the original to a file that is safe to send. This design leads each
document through three phases: **Auto**, which finds personal data; **Review**, where the user decides what is
hidden; and **Approved**, where the files are downloaded. The top bar shows what each phase needs, with one
main button that leads on.

Each approval saves a **version** with its exact files. Later edits start a new version from the last one. A
value hidden in one document no longer appears as marks in the project's other documents: it is proposed
there, and the user answers in each.

The work is eight steps, called slices. Each is released on its own, and the first three change today's
screens least.

### Terms

| Term | Meaning |
|---|---|
| Value | A text, or one part of an image. Two texts are one value when `keyOf` (`engine/model/match.ts`) reads them the same: it ignores case, spaces, and the dashes and dots inside a number, whatever their types. A box over no image is a value of its own |
| Place | One position of a value in a document |
| Mark | A place that is hidden: its content is deleted from the written file |
| Visible place | A place the user left readable. It is stored and listed, unticked |
| Finding | A value a run of Auto found, with its places and its tick, before it is settled |
| Row | One value in the list, with all its places in the document |
| Reach | A row reaches **every place**, or **only here**. It decides two things: whether places found later join ticked or unticked, and whether the value is proposed to other documents |
| Settle | To turn findings into marks and visible places, which are saved with the project |
| Draft | What is being reviewed and not yet approved. A **first draft** has no version yet |
| Version | What one approval fixed: its marks and its files |
| Proposal | A value hidden in another document and readable in this one, not answered here |
| Gate | The list of proposals at the top of the panel. (`gate.ts`, in the code, is something else: it refuses commands) |
| Stand-in | What a pseudonymised file writes in place of a value, such as `PERSON_1` |
| Reader tag | The name of how a build reads PDFs, such as `pdf-5`. When it changes, every document is prepared again |
| Format 3, format 4 | Today's stored project, and the one this design adds |

### How it works today

*   **Adding** a document prepares a working copy without hidden content, and stores its text. Its marks are
    made on that copy.
*   **Auto** lists findings. **Accept** turns the ticked ones into marks. **Close** ends the findings and
    keeps none. A document can't be approved, or searched again, before one of the two.
*   **A mark made by hand spreads** to every place of its value in the document at once. A box over an image
    spreads to the image's copies.
*   **Approve** marks the document's values in every other document of the project, and sends those documents
    back to In review. If the approved document no longer hides a value it used to, the value is shown again
    in all of them (`engine/model/spread.ts:241-245`).
*   **Download** makes the file from the marks, checks it, and keeps it nowhere. The check warns and never
    refuses. A file downloaded before approval has a name ending in `-preview`.

### What this design overrides

| Document | What it says | What replaces it |
|---|---|---|
| [mark-during-review.md](./mark-during-review.md) | Two tabs; findings end only by Accept or Close; undo stops at the start of a run until they do | One panel; findings are settled; undo stops there only while the run goes |
| [merge-findings.md](./merge-findings.md) | M1: a bar over the rows. M2: one section, with the text between. M5: undo only. M6: only findings of the mark's type are left out inside it. M7: no hand marks | A card at the picked values; any rows, as a Fill merge, a Concatenate merge or a One value merge, on two pages too; Split; every type inside a merge |
| [auto-mode-polish.md](./auto-mode-polish.md) | A row keeps the text found as its name, says "Edges moved in 1 of 3 places", and never joins or splits | A row is the text it hides; it splits and joins as its edges move (section 5) |
| [spread-in-document.md](./spread-in-document.md) | Findings keep to their places until approval; no choice, and no notice | They show their other places in review; "Only here" |
| [auto-mode.md](./auto-mode.md) | D15 and D18: a value the user kept visible or unticked is offered again. D13: undo of an Accept leaves the unticked values rejected | It is in the list already, and one removed is offered again, unticked (section 3). The undo takes back what was left visible too |
| [ocr-and-images.md](./ocr-and-images.md) | T40: a removed document's id leaves its values. T43: the same file added again takes its old id | The id stays in the values' lists; T43 stays |
| [pseudonyms-and-restore.md](./pseudonyms-and-restore.md) | Making a file gives stand-ins to the values of every document. The Stand-ins tab says "Link others into this" | To those of its own document. "One value merge" there too; a merge in a document's list writes one stand-in with no link (section 5) |
| [pdf-leak-suite.md](./pdf-leak-suite.md) | Part 3: every record is in a reader tag's folder | Format 4's record is beside them |
| [warn-never-refuse.md](./warn-never-refuse.md) | "No click stands before a download" | One does, for an approved file that shows a value hidden elsewhere or could not be checked (section 8) |
| [walkthrough.md](./walkthrough.md) | Section 3, the tour's steps | Section 11 |
| [panels-and-page.md](./panels-and-page.md) | The cross on the page unticks a found value | It removes the value at every place, found or marked by hand (section 3) |

## The Problem

*   **The way through is not shown.** Every control is on screen at all times. A new user has to work out that
    findings are accepted, then the document approved, then the file downloaded.
*   **Two confirmations look alike.** Accept turns findings into marks. Approve spreads them to other
    documents. Neither name says which.
*   **Nothing records what was approved.** A year later the user can't get a file back, or say what was
    removed from it. A mark does not say whether Auto or the user made it.
*   **An approved document does not stay so.** A stray mark, an approval of another document or an app update
    sends it back to In review.
*   **A value spreads without being asked about.** Marking an age, "30", hides every "30" in the document, and
    approving hides it in every other document.

## Goals

*   **G1. One next step.** In each phase the bar has one main button: Run Auto, or Stop while it runs;
    Approve; Download.
*   **G2. The list is the file.** Every place of a listed value is in the list, ticked or not. The ticked
    places are hidden, in the preview and in the approved file, and approving hides nothing else.
*   **G3. A version gives back exactly any file made from it,** whatever later builds do. The redacted file is
    made at approval, the pseudonymised one the first time it is shown or downloaded.
*   **G4. Nothing is reworked.** A new version starts with everything the last one had. What is new is flagged
    and listed first.
*   **G5. The user's choice wins.** Without saying so, the app never hides a place the user left visible, and
    never shows one they hid.
*   **G6. One press marks by hand.** The press on a type hides every place. "Only this", chosen first, or
    Shift+Enter hides one.
*   **G7. Another document changes only by an answer given in it.**
*   **G8. A document not approved can't be downloaded while it shows a value hidden elsewhere that the user
    has not answered. An approved one says so in the document list and the gate, and its download asks once
    first.**
*   **G9. The report is safe to send.** It holds no removed value, no file name, no hash of the original and
    no email address.

**How we know it works.** One browser test takes a document through all three phases and into a second
version. The outside checker in `tests/oracle/` finds none of the hidden values in any file kept. Version 1,
read back after version 2 is approved and after an update, has the hash recorded at its approval.

## Non-Goals

*   Running Auto on, or approving, a whole project at once.
*   Continuing from any version but the latest, or comparing two versions.
*   Deleting one version's files. Removing the document deletes them all.
*   One answer that fills in other documents' gates.
*   Bringing together work done in two releases after going back (section 10).
*   Signing the report.
*   Any change to how a cleaned file is written (`engine/pdf/`).

## Open Questions

*   **A file without approving.** Settled by the owner on 25 December 2026, after trying slice 2: a preview is
    never downloaded, anywhere in the app. Saving a file always makes a version.
*   **How long an approval takes, and how much disk space it uses.** Writing a 100-page scan took 17 to 28
    seconds under Node ([ocr-and-images.md](./ocr-and-images.md), section on measurements), so the dialog says
    that the file is being made. Slice 2 measures both in the app, and the owner decides from them whether
    anything must change.

## Critical User Journeys (CUJs)

The last column of the build plan says in which slice each journey is tested as written.

### CUJ 1: From a new file to a download

*   **Given** a new document and the default settings.
*   **When** the user presses Run Auto, unticks a wrong value, marks a name Auto missed, presses Approve, and
    Approve in the dialog.
*   **Then** the document is Approved as version 1, and Download gives the redacted file. The unticked value
    is in it and the others are not.

### CUJ 2: An age

*   **Given** "30" at four places, one of them the tenant's age, in a project where another document hides
    "30".
*   **When** the user selects the age, chooses "Only this" and picks a type, and approves.
*   **Then** that place alone is hidden. The row says "1 of 4 places" and is not spread. No other
    document changes, and none is asked because of this one.

### CUJ 3: A name that is also a word

*   **Given** a run that found the person "Will" at 2 places, in a document with the word "will" at 9.
*   **Then** the row says "9 more places", ticked.
*   **When** the user unticks that line and approves.
*   **Then** the 2 places are hidden and the 9 are not, in this version and the next, also after an app
    update.

### CUJ 4: A second version

*   **Given** an approved version 1 that hides "Project Heron".
*   **When** the user presses New version, unticks "Project Heron", runs Auto again, which finds a phone
    number, and approves.
*   **Then** the dialog says "1 newly hidden, 1 no longer hidden". Version 1 can still be downloaded from the
    list of versions.

### CUJ 5: A value from another document

*   **Given** Invoice.pdf, approved, which shows "Dana Whitlock".
*   **When** the user approves Lease.pdf with that name hidden.
*   **Then** Invoice.pdf stays approved, with "1 to check" in the document list. Downloading it asks first, in
    one line. Opening it shows the gate. "Hide" starts version 2 as a draft. "Keep visible" starts none, and
    the download asks nothing.

### CUJ 6: Changing one's mind at the gate

*   **Given** the draft that "Hide" started in CUJ 5.
*   **When** the user downloads version 1. **Then** it still asks first.
*   **When** they discard the draft. **Then** the proposal is unanswered again.

### CUJ 7: An approval that is cut short

*   **Given** an approval under way.
*   **When** the disk is full, or the tab closes, or the user presses Cancel.
*   **Then** the document is still in Review, with its rows, ticks and edges as they were, and no version is
    listed.

### CUJ 8: An update of the app during a review

*   **Given** a draft with 40 ticked findings and 3 unticked ones.
*   **When** a build with another reader tag opens the project.
*   **Then** the 43 are listed with the same ticks. A ticked one that can't be placed on the new text is
    listed as lost, and the document can't be approved until it is marked again, unticked or removed.

### CUJ 9: A project from today's build

*   **Given** a project with one approved document and one with findings open and no marks.
*   **When** the build of slice 2 opens it.
*   **Then** both are in Review as first drafts, the findings as they were. Approving the first again makes
    its file. An earlier release still opens the project as that release last saved it.

### CUJ 10: A second run

*   **Given** 40 ticked findings, one of them "Dana Whitlock".
*   **When** the user turns the model off and runs Auto again, which does not find that name, or stops the run
    half way.
*   **Then** "Dana Whitlock" is still listed and ticked.

## Technical Plan (Architecture)

Most of the change is in the Session (`engine/core/session/`, the open project's commands and state), the
stored project, and the app's side panel and top bar. The workers' code does not change; the PDF worker's
existing search is asked more often, but for a finding's other places, which the engine finds itself. There
is no new outbound request.

```text
   Auto (patterns, model)       hand marks       proposals answered
            |                       |               |            |
            v                       v             Hide      Keep visible
   findings (hits, changes)      marks  <-----------+            |
            |      settle          ^                             v
            +----------------------+----------------------->  visible
            |                      |                             |
            +----------+-----------+-----------------------------+
                       v
              the list, and the preview
                       |  Approve
                       v
   hold -> complete the list -> plan -> dialog, with the file written behind it
                                              |  Approve in the dialog
                                              v
        keep the files in .localguard/versions/...   then save .localguard/project-4.json
                                                                 |
                                       project.hidden  ->  proposals in the other documents
```

### 1. What a document holds

`document.marks` keeps its one meaning: every place in it is deleted when a file is written. Nothing that
reads it today needs to change to stay safe. What the user leaves readable is a list of its own.

| Field of `ProjectDocument` | Meaning |
|---|---|
| `marks` | As today, the hidden places. A mark may also hold `source`: `pattern`, `model`, `manual`, or `project` for one made by an answer at the gate; absent means it was not recorded. `reach: "here"` when its row reaches only here; on a visible place of a row that reaches every place, that its "more places" were unticked at Accept, so a place that joins later joins unticked. `merged: true` for a merge (section 5). `edged` and `asks`, from slice 7 (section 5). `isNew` keeps today's meaning, brought by an approval in an older build. Which rows are new in a version is worked out from `draft.start` and not stored |
| `visible` | New. The visible places, each kept as a mark is, with the same fields. They are never written. From slice 8 a place the user removed is one of them too, and says so in `removed` (section 3, "A removed value") |
| `oneValues` | From slice 8: the rows that a one value merge shows as one (section 5) |
| `draft` | New. Present while the document is in Review: the number of the version it began from, if any; `start`, the `marks`, `visible`, `shown` and `oneValues` it began with; `runs`, what Auto did in it, for the report; and `skipped`, from slice 6, once Skip or a first mark by hand took a first draft past its Auto phase |
| `versions` | New. For each: its number, its folder, the time of approval, and each file's kind, name, size and SHA-256 |
| `shown`, `rejected` | Today's lists of value keys. `shown` holds the values answered Keep visible at the gate with no row here; from slice 3 to 5 nothing was added to it. A key in `rejected` starts unticked in a run; from slice 4 only an unticked value that waits at the gate is added to it (section 6) |
| `review` | Removed in slice 2, when the phase is worked out (section 2) |
| `download` | Removed in slice 2. Nothing sets it today |

**`project.hidden`** is the project's list of values hidden across it. Each entry gains the documents that
hide it.

*   **It changes only when a document is approved.** The document is added to each value it has ticked with
    the reach "every place", and taken off every other value. "Only here" values never join. So a document
    hides a value while its latest approval did, whether or not it has a draft now.
*   **Removing a document** leaves its id in the entries, so its values are still proposed. When the file is
    added again under its old id ([ocr-and-images.md](./ocr-and-images.md), T43), that id is taken off every
    list in the same change, and the document is asked about those values too. An entry with an empty list, as
    in a project from today's build, is proposed to every document.
*   **An approval removes an entry only when it takes the last document off,** never because the list was
    empty. So a value whose only documents were removed is asked about for good. Accepted: it errs towards
    asking.
*   **What Auto looks for** (slice 6) is `profile`, the patterns, and `model`, whether the model runs and each of
    its kinds, on or off. A project has both once its card was saved, one of them from before slice 6 at most
    `profile`, and most have none (section 2).
*   **An entry's type** is the one it was last approved with. A value Auto finds in another document takes it,
    unless that document gives the value a type itself, or the user picks one there
    ([text-documents.md](./text-documents.md), section 6; owner, 30 December 2026). Redacted is taken over too.
*   **Approving never removes a mark,** here or in another document. Today's rule that stops hiding a value
    everywhere is removed.

### 2. The phases

The phase is worked out from the record, so it can't disagree with it.

From slice 2 a band under the top bar shows the open document's phase (owner, 25 December 2026, after the
prototype of slice 2): the file's name, then one line of three steps, Auto, In review and Approved, a few
words on the current step only, and the phase's buttons. From slice 6 these stand right after the three steps,
the file's name at the left (owner, 26 December 2026). The steps are not buttons;
each step's state is said in words as well as drawn, and each change of the current step is announced.
The line into a step is thick, and takes the done colour once the step is reached, so the colour moves
along as the steps do. While a tab that is not a document's is in front, Stand-ins or a restored reply, the
band keeps its height and shows that tab's own line instead, its name and what it holds ("Stand-ins · 4
values", with an icon of two arrows chasing each other round; "Restore · reply.txt"), with no steps or
buttons, so nothing below moves (owner, 25 December 2026, after trying slice 2).

| Step | Its words while current |
|---|---|
| Auto | "Not run yet"; during a first run, "Page 2 of 3". A draft no run has touched names this step "Marked by hand", drawn dashed, or "Auto skipped" while no mark made by hand is in it |
| In review | The first that holds: a run going, "Auto: page 2 of 3"; the search running, "Checking"; failed, "Couldn't check"; proposals, "2 to answer"; lost marks, "1 lost place"; a draft of a later version, "Draft of version 2"; else "3 values", the values that will be hidden, in marks and ticked findings together, or "Nothing listed". Open findings are no reason to wait |
| Approved | "Version 2", or with values hidden elsewhere readable in it, "2 to check": "Approved · 2 to check" |

A control of the top bar that can't be used in the document's phase is not shown: an approved document
shows no marking tools, undo, redo or Auto. One only off for the moment stays, greyed, with its reason on
it: Approve while values wait or a check runs, Undo with nothing to undo in a draft. No phase has a
preview download: a file is had by approving (owner, 25 December 2026). While a draft of a later version is open, the band shows Discard draft beside Approve, and neither
while Auto runs; the earlier versions download from the Versions menu, and a later draft has no
preview download (owner, 25 December 2026, after trying slice 2, replacing "Download version 1" and the
"⋯" menu). In Approved the list shows no boxes and no menus, since none could be used.

| Phase | When | In the band | In the top bar |
|---|---|---|---|
| Auto | No draft and no version | **Run Auto**, Skip | What Auto looks for, marking tools |
| A run going | A draft, and Auto runs on it | **Stop** | Marking tools, undo and redo, the switch and the preview |
| Review | A draft | **Approve**, and once there is a version Discard draft | The same; Run Auto again with what it looks for; Versions |
| Approved | A version and no draft | **Download** | The switch and the preview, New version, Versions |

The button says "Run Auto" until Auto has run once on the document, then "Run Auto again". While another kind
of tab is in front, which has a line of its own in the band's place, or no document is open, the top bar holds
Run Auto, or Stop. The band and the top bar each keep to one line at 1280 pixels, for a later draft too: the
status and the project's name are cut short first, and Versions shows its icon alone.

**What Auto looks for** (owner, 26 December 2026) is one button in the top bar, "Auto settings", which says on
hover what is chosen ("India, Finance, Legal · Model: 7 kinds") and opens one card: the patterns on the left, the model with its switch and its kinds on the right. The
card opens under the band while the band holds Run Auto. For the patterns and for the model alike, the first
of these that exists counts:

1.  "Run once with these", for one run, stored nowhere. Pressing Run Auto with a box changed in the open card
    does the same.
2.  The project's own, by "Save for this project", which saves every box. A project from before slice 6 may have
    patterns alone, and takes the model's from the next.
3.  The user's, for all projects, in Settings under Auto. A change counts at once. The switches a user set
    before slice 6 are these.
4.  What we ship: India, Finance and Legal, and the model's kinds that are on by default.

There is no way back from a project's own choice to the user's. Closing the card drops what was changed in it.
"Run without the model", in the question about its download, leaves the model out at the level in force. The
names of the choices and their counts stay in the browser.

Add documents, Restore and Settings stay in every phase. The Redact and Pseudonymise switch stands beside the
preview and says which pages the eye shows. A version's Download never follows it: Download opens a short
menu, Redacted, Pseudonymised, or Both (.zip), and each version in the Versions menu offers the same three
(owner, 25 December 2026, after trying slice 2).

A first draft that holds only values taken from other documents at the gate, with no run and no mark made by
hand, is still shown at Auto, "Not run yet", in the band and the document list, so running Auto stays the
next step; it is never shown as "Marked by hand" (owner, 25 December 2026). The engine keeps it a draft.

| Event | From | To |
|---|---|---|
| Run Auto, Skip, or a first mark by hand | Auto | Review. Undoing that first mark leaves the draft |
| A run ends, is stopped or fails | Review | Review |
| Approve | Review | Approved |
| New version, or "Hide" at the gate | Approved | Review |
| "Keep visible" at the gate | Any | The same. In Approved it is saved with no draft and makes no step of undo |
| Discard draft | Review, with a version | Approved, with `marks`, `visible` and `shown` as in `draft.start`. The app asks first; it can't be undone. It ends the draft's findings, with their files, and the document's undo |
| An approval of another document | Any | The same |
| An app update | Any | The same, but for the first one to format 4 (section 10) |

*   **Approve is refused** during a run, with a proposal unanswered, or with a lost mark, but for one whose
    text a ticked finding marks again on the same page: settling replaces it (section 6). The button says
    which. It is allowed with nothing hidden, and with nothing changed since the last version, which is how a
    file gets a new colour.
*   **In Approved** the engine refuses marks, ticks and runs. New version is one press away.
*   **Undoing the step that started a draft** leaves the draft. A first draft can't be discarded: the user
    unticks what they don't want, or removes the document. Removing is refused only during a run, an approval
    or another operation.
*   **A document still being read by OCR** has no phase until it joins.
*   **At Auto the gate does not show,** nor during a first run, and the document list does not say "to check".
    It comes when the first run ends. It then comes into view, unless the user is typing or dragging just then,
    and never takes the focus by itself. The Auto phase offers no Approve; the engine still takes one from a
    script, which starts the first draft itself, with an empty `start`.

### 3. The list

One panel, "Values" (owner, 26 December 2026), takes the place of the findings panel and the marks panel. A
row is one value. Its places come from `marks`, `visible` and the draft's findings, and are shown together.
The box beside the panel's name ticks or unticks every value; the sections' headings have none. The panel
counts its values, and what is new among them: "14 values, 3 new". The headings scroll away with the rows, and
one line at the top of the list says where it is, "Pattern › Phone · 15". Within a type the rows follow the
document, so a tick, an approval or a second run moves none.

**Rules for a row**

1.  **Every place of a listed value is in the list,** ticked or not. No place of a value is in both `marks`
    and `visible`.
2.  **Section.** By what found or made the value first: Manual, Pattern or Model, in that order
    in the list (owner, 26 December 2026, after trying slice 6). A row never changes its
    section: a value marked by hand stays under Manual when the model finds it later, and one Auto found stays
    where it is when a place of it is marked by hand, whose mark takes the source of the finding. Under
    Manual, a value from the gate says "From another document", and one with no source "Made before versions".
    An approved document's list is grouped by type alone (owner, 26 December 2026).
3.  **A type picked for all places, and Spread switched on,** tick every place, those left visible before too, and set the reach to
    every place.
4.  **"Only this"** in the picker, "only here" in the rest of this design, ticks its one place and unticks nothing. If the value was not listed, its other places
    join unticked and the reach is only here. If the value already reaches every place, it stays so, and the
    picker says that the place is already hidden when it is.
5.  **Spread switched off,** in any row's ⋯ menu, sets the reach to only here and changes no tick. A row that
    reaches only here has a mark for "Not spread", a crossed-out signal.
6.  **Unticking** a place moves it to `visible`; ticking moves it back, each keeping its id: marks and visible
    places share one run of ids. A place left visible has a tick
    ("Tick Jane Roe"): with no place hidden, in a row that reaches every place, it takes them all back; else
    that place alone. It shows the cross of rule 7 beside it. The row's box ticks or unticks all of them, and one place alone is unticked in the
    row's list of places. Ticking and unticking never move a row.
7.  **Remove,** by the cross on the page ("Remove Jane Roe") or in the row's menu, also of a value Auto found
    and while a run goes, takes the row away with all its places (owner, 27 December 2026, in place of a cross that
    unticked them). It is not found again before the next run, which offers it again, unticked. Undo brings the row
    back, and so does Bring back in the list. "A removed value", below, says the rest.
8.  **Overlaps.** An unticked place holds back only its own value. Where a ticked value overlaps it, hiding
    wins, and the unticked row says "Partly hidden by Dana Whitlock".
9.  **Lost places** are listed as lost. Unticking or removing a lost mark lifts the block on approval. A lost
    visible place blocks nothing. The places its value gains at the next approval join unticked, so a place
    the user left visible is never hidden by itself; the text where a lost mark was joins ticked as new,
    when its value reaches every place.
10. **A place that joins later,** in a run, at an approval or after an update, joins ticked only if its value
    has a ticked place, none it left visible is lost, and its "more places" were not unticked. Else it joins
    unticked (`joinUnticked`, `engine/model/places.ts`). A row that reaches only here decides nothing for a
    finding.

#### A removed value

A removed place is a place of `visible` that says so: `removed: { by, ticked?, as? }`. `by` numbers the removal
among the document's; `ticked`, that the place was hidden before; `as` is absent for a place of the row removed, `"place"`
for one removed alone, by "Only here", and `"under"` for one that stood under a merged mark removed with it.

*   **It is in no row.** `rowKey` gives it a name of its own, `removed:12`, so nothing that acts on a row sees
    it: a tick, a type, Spread, a merge, a count. All that asks whether a place may be hidden, or asked about,
    goes by its text, and finds it left visible: an approval's search, a spread, settling, the gate, an update,
    Discard draft and `version.json` need nothing new.
*   **What goes.** The row's places. What Auto found of it settles first, for that row alone, as when an edge
    moves. Of a merged mark that is ticked, the places wholly inside it go too, at that place alone, whatever row
    they are in. A longer value that no merge made takes nothing with it: a shorter one inside it is listed again.
    Of two rows that split, only the one removed goes.
*   **While a review is open,** a value removed whole is no finding of it, also where a page read later finds it.
*   **The next run** gives a removal back once it finds the value, or a place of it: its places are in the list again,
    all unticked, in the row they had. It is no step of undo, and it changes the steps that hold the removal too. A
    removal made while the run goes stays.
*   **Bring back** puts the removal's places back as they were, in the type and reach of their value's row if it
    has one by then. So does a mark by hand of the text, ticked; one value of a removed merge comes back alone. A value has a row or is removed, never both: where a row of
    its text comes by a merge or a moved edge, its removed places join it unticked. A place removed alone stays out.
*   **"Only here"** takes the removal back and removes the one place instead, as one step.
*   **It answers the gate** here (settled with slice 8), as Keep visible does, by the text and not only by place. One function
    says so, `answersGate` in `engine/model/removals.ts`.
*   **The list** has "Removed · 8" at its end, folded, with Bring back for each; not in an approved document. The
    record keeps them there, and New version shows them again.

`shown` was looked at first, since a run offers its values again unticked too. It holds keys alone: it can say neither what
Bring back puts back, nor that one place of a value is removed and the others hidden. An earlier release drops
`removed` and lists the places unticked, which is what the cross did there; nothing is hidden or shown by going back.

**What a run may offer is judged by place.** A finding's place that is already in `marks` or `visible` for its
value is not offered again. A value kept visible at the gate (`shown`) is offered, unticked (section 9). A place it finds that is in neither joins its row, ticked when the row reaches
every place and has a ticked place, and unticked otherwise, so a value unticked whole is never hidden again
by itself.

**New** (owner, 26 December 2026) is a label on the row of a value that a run found since the last version. A
new row leads its type, and its type leads the section; there is no group of that name. A value the user
marks, or takes at the gate, gets none, and a first draft shows none, where every row would have it.

**One row, one step.** A row can have both marks and findings, as when "Only this" is picked at one place of a
value Auto found. What the row's box, Spread, Change type and Remove do to it, and the box for every value,
is one step of undo: a step on the marks and one in the findings review, of one number.

**Why Auto found a value** ("strong match") shows on the selected row only. Where the row's type comes from
another document and Auto did not find it, the row says "Type from another document" instead.

**The places Auto did not find.** Until slice 4 an approval hid them, and nothing listed them. A finding's row
counts them in "11 places", and has one more line for them, "9 not found by Auto", with a tick of its own, ticked at first. The row's places open as
a list, the ones found and the others, each with a box and the words around it, so one can be unticked alone.
An unticked place shows on the page with the thin outline.

*   **They are every other place of the value as found.** A place one row has is never another row's.
*   **Their edges move with the found ones** (owner, 27 December 2026). A move applies at every place, found or
    not, that can read as the new text; any other keeps what it hid, as a row of its own (section 5). Every
    place of the selected value has edge handles.
*   **A place wholly inside a longer value of the same type is the longer one's** (owner, 27 December 2026): with
    "SHAJI" found at one place and "SHAJI P." at another, "SHAJI" lists only the places that are not part of
    "SHAJI P.", and is no row when none is left. While the longer value is
    unticked the shorter is listed there too, with its own tick, so nothing is hidden that no row lists. A value of another type inside a longer one, as a name in an email
    address, stays listed. From slice 7 the same goes for marks (section 5).
*   **The engine finds them,** with the matching rules of spreading, over the same characters as the
    approval's search. Each page is read into its normalised form once, and each value searched once, so no
    search can be unfinished or fail.
*   **What is unticked is one list,** by place, compared by overlap (`unticked`). Unticking "9 more places"
    lists each of them, as one step, so a place stays unticked when the model finds it itself later.
*   **A row stays while any place of its value is left:** in neither `marks` nor `visible`, not taken into
    a merge, and not removed with its row (rule 7). With no found place left, its line counts the others.
*   **The row's box, and the box for all findings,** set every place and clear single unticks. A dash shows
    while only some are ticked. The cross on the page removes the value ("A removed value"); the tick on an
    unticked place takes them all back while none is ticked, else that place alone.

**Marks and findings look and move alike in review** (owner, 27 December 2026). Every hidden place is outlined in
dashes, whoever found or marked it, in this version or an earlier one; an approved document's are filled. The
value selected has edge handles at each of its places, ticked or not. Section 5 says how they move. A drawn box
has no handles.

### 4. Marking by hand

The type picker of a new mark has two headed parts (owner, 25 December 2026). "Hide where?" is one pill, "All
4 places" or "Only this", the chosen half filled and ticked; it opens on all places each time. "Mark type?" is
the text field and the types. A type is picked with one press, or Enter; Shift+Enter picks it for this place
only, whatever the pill says. The key help is for screen readers only.

*   The pill says "All places" until the search has answered, and when the value stands nowhere else. It never
    waits. Under the types, "Already hidden." shows at once when a mark of a value that reaches every place
    hides the place. Other documents are not counted: the prototype showed that "and in 2 other documents"
    reads as "will be hidden there too". Retyping and Mark all use the picker without either.
*   "Only this" on a place a mark already hides changes nothing. For a box on no image both choices hide the
    same one place.
*   One Undo takes back the mark and every place that came with it. Mark all in the search bar hides every
    match and reaches every place.

### 5. Merging, and rows that say what they hide

The owner chose all of this in the prototype of slice 7 (27 December 2026), but for what "Settled with slice 7"
lists under Order of decisions.

**Two things a row's text rests on.** A row is one text: what its places read as, but for punctuation at their
ends. A merged row is one text too, that of its values together.

**What Auto found settles when its row is reshaped.** Moving an edge of a found row, or merging it as a Concatenate
merge, first turns that row's found places into marks and visible places, by the rules of section 6 for that
row alone, in the same step of undo. From then on there is one kind of place to move, split, join and merge. An
unticked row whose value waits at the gate still leaves the gate asking: its visible places carry `asks`, which a
tick or an answer takes off. The row loses its reason ("strong match") and its line "9 not found by Auto", as
after an approval. After an edge moved, the reviews offer the value as it was found no more before the next run,
as for a removed row (section 3, rule 7).

#### An edge moves

Pure, in `engine/model/rowEdges.ts`, over the document's lists and its page texts, so a move lands whole: nothing
is searched afterwards, and a second move can't come before the first has landed.

1.  The place moved reads as a new text, **K**.
2.  **The row's other places follow where they can.** With an end moved, a place whose text from its start on
    also reads as K gets the new end; with a start moved, the same from its end back. A new edge between two words
    follows only to an edge between two words. Any other place keeps what it hid, so no move at one place makes another
    readable, and is a row of its own: **the row splits.** Its ticks go with the places.
    The row that is left still lists every place of its text: those inside what moved on are left visible in it, and so
    show only where the longer text is unticked. Without them an approval would hide them again.
3.  **Where K has a row already,** marked or found, the places join it: they take its type, reach and section.
    That row's other places keep their ticks. Where K has no row, its other places in the text join, ticked if the
    place moved is, and unticked for a row that reaches only here.
4.  **Too far, then corrected.** Each place that took part says so in `edged`: `by`, the id of the place first
    moved, which names the rows that were one; its role, `moved`, `left` with what it hid, or `joined` by step 3; and
    `was`, the texts the row had before. A later move of a `moved` place asks those `left` to follow too; a move
    of one `left` asks only its own row. A `joined` place goes again once the row reads as a text it had before
    that place joined. Ticking, unticking, retyping or spreading a row ends this for its places (`own`).
5.  No place comes to stand twice: where K is held already, the place moved takes its stand, with its tick.
    A place that follows onto one the user left visible stays as it was.

Punctuation alone, taken in or left out at an edge, splits nothing. The new row stands right under the one it
came from: rows of one `edged.by` stay together at the first one's place in the document, the one with the
place moved first, also once ticked.

While the pointer drags, only the row's text follows, from the page's own state; the engine hears of the move
once, on letting go. By arrow key the text follows each press, and the engine hears half a second after the last
one, or at once on a click, Undo, or when the edge loses the focus. Presses on one edge are one step of undo.
Every place of the selected row has handles, ticked or not. "Edges moved in 1 of 3 places" is gone.

#### Merging

Any values, of any section, by hand or found. "Merge with…" in a row's ⋯ menu, or Cmd-click (Ctrl-click elsewhere)
on a value on the page or in the list, picks the first; plain clicks then pick the others, or take one out. A
value picked in the list stands for the place last gone to in its row, else its first. The pages scroll to that place
if it is out of view, the row says "Picked · 1 of 3", and the row's ‹ › arrows and its list of places move the pick
to another of its places (owner, 27 December 2026). A merged row is taken whole. A drawn
box, and a place that no longer matches its page, can't be picked.

A pill at the foot of the pages says "2 picked" (owner, 27 December 2026, chosen from three drawings). It stands clear
of what the user picks next, where a card by the last value picked covered it. Its button does the likeliest merge in one
press, and an arrow beside it opens the others in a card, each with a picture of what it gives and an "i" that says what it does.

| The picked places | The ways | The button of the pill |
|---|---|---|
| Two of one row only | None: "These are one value already." | None |
| Values that read alike | All three where the places allow them | "One value merge" |
| On one page, no letter or digit between them | The whole stretch, or a One value merge | "Merge" |
| On one page | Fill merge, Concatenate merge, One value merge | "Merge…", which opens the card |
| On different pages, or one holding all the others | Concatenate merge, One value merge | "Concatenate merge" |

**What the pages show is what the button takes** (owner, 27 December 2026). A Fill or a Concatenate merge takes the places
picked; a One value merge takes every place of each value. So while it is the one the button names, all of those are drawn as
picked, a row says "Picked · all 3 places" and the pill "All 5 places, pages 1–2". A click on one of them then takes its
whole value out.

*   **Pointing at a way in the card, or focusing it, chooses it:** it gets a blue border, names the button, and the pages
    and rows show what it takes. The way last chosen stays while the user moves a pick by the arrows of its row, or
    on the page, though the card folds away; the arrow opens the card with it chosen. A screen reader is told its name and how
    many places it takes: "One value merge, all 5 places", "Concatenate merge, 2 picked".
*   It is let go of by closing the card with that arrow, by picking a further value, and by pointing at the pill's own button
    while the card is open, which shows its own merge again. A Fill merge chosen becomes a Concatenate merge once a pick is on another page.

**Fill merge** adds a mark with `merged: true` over the stretch from the first picked place to the
last, and at every other place where the same whole text stands. It takes the first value's type and section;
where the whole text has a row already, it joins that one.

*   **The parts stay,** under it, as marks or findings. A place wholly inside a longer hidden place is not
    listed while that one is ticked, if the two are of one type, or if the longer one is merged, whatever the type. This one
    rule (`engine/model/rows.ts`) holds for marks and findings alike, in the list, on the pages, in counts and
    in what an approval spreads and proposes: a value with no listed place does none of these.
*   Values that stand elsewhere keep their own rows there. Unticking the merged row lists its parts again,
    hidden as they were.
*   Findings under it settle as marks too, so Split has them back after an approval.
*   **Split** removes the merged marks. Only the text between becomes readable. Where the whole text is a value of
    its own too, hidden elsewhere, its row stays, with the merge's places in it left visible.

**Concatenate merge** makes the places picked one row, and says so on each of them (`Mark.merge`): the values, in page
order of the places picked, and the type and reach the place had before. It moves no place and changes no tick, and
hides nothing between them.

*   **Only the places picked** (owner, 27 December 2026, after trying it on a tax form). The values' other places stay in
    the row they were in, so one last name can be in the rows of two people. Before, a merged row took every place of
    each value, and a second merge joined all three names. A place in a merged row brings that whole row.
*   **The row is one item** (owner, 27 December 2026), named in one line by its whole text, "Ludmila Volkov". What it
    spreads is that text, never one of its values alone: every place in the document where the whole text stands is hidden with it,
    as a mark with `merged: true`, and joins the row; and other documents are asked about that text. A place left visible stays so.
    A value with a row of its own spreads as any other. Where a place picked for a merge stands, the whole text of another merge is
    none: in a table "Radu" and the last name under the person beside him read as "Radu Volkov" too.
*   A value that is words of another picked, or that the merged row has already, adds nothing to the text: "Ludmila Volkov"
    merged with "Ludmila" is "Ludmila Volkov", which other documents are then asked about.
*   Its places take the first value's type, or that of the row the whole text has already; the row stands in its section;
    it reaches only here if any of its values did.
*   A merged row removed while a value of it has a row of its own leaves its place there, left visible, or the approval
    would hide it again.
*   An edge moved in it moves the places of that row alone, and the row is named by the text they make then. Where that text has a row, they join it, in its type and reach. The places
    of the old whole text stay hidden, as a value of their own. Left with one value it is no merge any more.
*   **Split** puts each place back in its value's row, or gives it back its type and reach where there is none, and takes
    away the marks the merge made where its whole text stands.

Merging, Split, a row split and a join are each one step of undo. A merge holds through a second run, an approval,
New version, Discard draft, a reload and an update: all of it is in the record, and in `draft.start` and
`version.json`. A run that finds a part again finds it hidden, and offers nothing.

#### One value, spelled in several ways

The third merge (owner, 27 December 2026) makes rows whose texts differ one value: "A S H O K R A O", a letter to a box, and
"ASHOK RAO". The three are called **Fill merge**, **Concatenate merge** and **One value merge** everywhere: in the card, on
the merged row, in Undo and Redo, and to a screen reader. Where the first two give the same, the row says "Merged" (`Mark.plain`).

**It is a list beside the rows, not a field of each place.** `oneValues` holds, for each merge, `main`, the row whose text
names it; `type`; and `rows`, each with its name (`rowKey`), its text, and the type and reach it had. The rows themselves
stay as they are: each keeps its places, and spreads, is completed by an approval and is found by a run by its own text. So
a place that joins one later is in the merge with nothing more to do. What shows or changes a row, shows or changes all of them:
the list, its counts, a tick, a type, Spread, Remove, in one step of undo.

*   **It takes every place of each value,** whatever place was picked. A row picked that is merged already, in any of the
    three ways, comes whole; one of this kind brings its spellings and its main one.
*   **The type** is Person if any row is a Person, else that of the first picked; the card asks when they differ. All
    places take it. It reaches only here if any of its rows did.
*   **The main spelling** offered is the main one of a merge picked, else the first not spaced out letter by letter, and among texts that
    read alike one with no digit before others, else the first picked. "Main spelling" in the row's ⋯ menu changes it, as one step.
*   **An edge moved** in one spelling makes the new text a spelling in its place, or beside it while some places still
    read as it. Where that text is another value's row, the places leave for it, as from any row.
*   **A spelling with no place left** goes, and with one spelling left the merge does. One that a gate brought in with no place here stays.
*   **Split** gives each row back its type and reach. A Concatenate merge among them is a row again, which Split takes apart in turn.

**Which values read alike.** Values read alike (`engine/model/spellings.ts`) when only spaces, punctuation or the case differ; or one
letter does, or a letter and a digit that scans mix up (0 and O, 1 and I, 5 and S). Where a third or more of the characters are digits, as in phone,
account and ID numbers, only spaces and punctuation may differ, and a digit more, less or other never reads alike.

#### The stand-in

A place of a merge is written with the stand-in of the whole text, "Shams Hasan Rizvi", its values in order with a space
between: the one that text has wherever it stands, here or in another document. Where two different values of one merge
stand side by side, with no letter or digit between, one stand-in is written for both. Restore puts the whole name at
each.

**How this lives with links.** A link says how the whole project writes a value; a merge says what is one value in
this document. The table never learns of a merge but as one more value.

*   Merging gives "Shams" alone nothing new: its own stand-in, given before or in another document, stays, and files
    already sent restore as they did.
*   **"Link others into this"** on a merged value's stand-in writes "Shams", wherever it is a value of its own, with the
    merged one. Merged places are written with it already.
*   A merged value linked into another stand-in is written with that one, and **"Split off"** gives it its own
    again. Neither touches the merge. Split, in the list, does not touch the table.

**A one value merge makes no link.** Each place of its spellings is written as its main spelling is, by `oneValues`, as the file is
made: with the main spelling's record, or the stand-in that is linked to. So a merged row has one stand-in whatever the table
says, a merge undone or split leaves nothing behind, and records given before stay. The Stand-ins tab lists the spellings of
the merges its documents hold under the main one's stand-in, with no "Split off": they are taken apart in the list. A link is made only
in the tab, by its own One value merge (before, "Link others into this").

**Changed on 1 January 2027** ([merge-across-files.md](./merge-across-files.md)): a merge counts for the stand-ins of every document of
the project, so a spelling that stands in another document as a row of its own is written with the merge's stand-in there too. A
stand-in that has gone out in an approved file is borrowed, and settles the main spelling and the type. Values of other documents can be
picked from the pill.

#### Other documents

`project.hidden` has one entry for a merged row, its whole text, as for any value, and none for its values unless they
have rows of their own. So another document is asked about "Ludmila Volkov" where that text stands, and not about
"Volkov" (owner, 27 December 2026, in place of one question that named every value).

Of a one value merge it has one entry for each spelling, as for any rows, and the question is one: the gate puts together the
values that another document's latest approval holds in one merge. Hide hides each as a row of its own, and both files write one
stand-in (before 1 January 2027, Hide made the same merge here). A spelling that is answered here already, kept visible, unticked or removed, is no part of the question, nor of the
merge. Merges of two documents that share a spelling are one question. Keep visible answers for each. Nothing of this is stored with `project.hidden`, so it ends as the last
document that holds the merge approves without it.

### 6. Settling

**Settling** is one function, `engine/model/settle.ts`. It takes the page texts; each stage's hits, changes
and owned values; the document's marks and visible places, with which of them are lost; `rejected`; and the
values hidden in another document. It gives the new marks and visible places, with ids after the highest of
both lists; the lost marks they replace; what joins and leaves `rejected`; and the stages whose hits no longer
read, which settle nothing.

*   **A ticked place** becomes a mark. Its value comes off `rejected`.
*   **An unticked place** becomes a visible place as it was found, without its moved edges, and in an unticked
    merge as its parts, so the next run does not offer it. Where the longer text is hidden elsewhere in the
    document, the place is left visible for that text too, or an approval would hide it.
*   **Unticking a found value does not answer the gate.** While its value is hidden in another document and
    nothing hides it here, it adds no visible place, and its key goes on `rejected`, so a later run starts it
    unticked. Once a place of it is hidden here, the approval completes the row, so the unticked places are
    left visible.
*   **Every place of a value hidden here is in one of the lists** once its findings are settled, also one that
    stands inside a mark of another value, so an approval of the same text adds nothing. What the user
    unticked stays so under such a mark.
*   **An untick never widens a row** that reaches only here.
*   **Where two rows read as one value at one place** and one of them is unticked, the place is left visible.
*   **An Accept that changes `marks` or `visible`** is one step of undo, which takes both back.

Findings belong to the last run. **Whatever would end them settles them first:** Run Auto again, an approval,
and an update to a new reader tag. Only Discard draft, removing the document, and an update that can't read
them end them without.

*   **A second run,** in this order: every reason to refuse a run; settle, in one change, which ends the
    review and the document's undo, since an older step would bring back marks without the settled ones; save,
    and if that fails start no run and say so; delete both stages' findings files; start. After it, what the
    first run found has no edge handles. With no findings open nothing settles, and undo stays. So a run that
    is stopped, fails or is cut off by a reload keeps the pages it read, as each stage does today, and never
    brings the first run's findings back.
*   **One row can settle alone** (slice 7), as its edge moves or it is merged (section 5), by the same function
    asked for that row.
*   **A stored review from an earlier build** can hold moved edges and merges in its changes (`moves`, `joins`).
    Nothing writes them any more. As such a review opens, those rows settle, a merge as a merged mark
    over its parts, so they split and join as any other. An update settles them the same way. Each place is read as its moves
    leave it; a place that joined on the way to a later text is not listed again.
*   **If findings can't be settled,** because their hits no longer read on their pages, the action stops, an
    approval, a run or the preview. Those findings are dropped, with today's notice, which names no value.
    Pressing the button again goes on without them.
*   **A stored review that can't be read** is not opened, whether its hits or its ticks are damaged: its unticked
    values would come back ticked. The document says that its findings were dropped. Its files stay until the
    notice is dismissed or the next run, since a read that failed once may work the next time.
*   **"None of what Auto found"** is the box above the list, which unticks everything. Those values stay listed,
    unticked.
*   **When a run found nothing but values already listed,** the notification area says "Auto found
    nothing new."
*   **An update** settles while the project is taken over, with the older build's stored text, before anything
    is prepared again. The other places of each value are found in that text, which needs no worker. Then
    `marks`, `visible` and `draft.start` are placed on the new text as marks are today. A document that
    settles anything gets a draft. An approved one, with no draft, has its leftover findings deleted, not
    settled. If the older text, the findings or their ticks can't be read, the findings are dropped with the
    notice; a read that fails stops the update, to be tried again. A model stage the
    update cut off settles the pages it read, and still says which it did not. The older reader's files stay
    until the record names the new tag, so an update cut short settles again.
*   **Files left behind** by a tab that closed after an approval are deleted when an approved document opens.
    A document with neither a draft nor a version keeps its findings: until slice 5 a first run's draft was not
    saved by itself. It is given that draft, with what the run did.

**Undo** stops at the start of a run only while the run goes, and says "Earlier steps can be undone once Auto
has finished." After it, undo reaches the steps before the run again. A run that settles findings ends the
document's undo; one with none to settle ends nothing.

**The preview** is written from the marks and what the ticked findings settle to, by the function the
approval's plan uses. The findings have a count of their own for its being out of date: it rises with a tick,
type, edge or merge, or the undo of one, once another document's approval changes the type of one, and once as a stage of a run ends, not for each page read. So the
preview can be used while Auto runs. The line after the check and the Stand-ins tab count what the file was
made from. In Pseudonymise it gives lasting stand-ins, as today's does, so a value unticked later leaves
a gap in the numbers.

### 7. Approving

1.  **Hold.** From the press until the end, every command that changes the project or its findings is refused
    as `busy-approving`, and no other document opens until the file is written: the PDF worker writes the one
    it has open. The document approved must be that one. An update that is needed meanwhile waits for the end
    of the hold.
2.  **Settle, then complete the list.** The document's open findings settle first (section 6), in the plan
    alone. Each value that reaches every place is searched again, and so are proposals. New
    places join their rows ticked, as new. If a search fails, the approval stops and says so. If a proposal
    turns up, it stops and shows the gate.
3.  **Plan.** The marks, `visible`, the version's entry, no draft, and `project.hidden`. Settling and
    completing are part of the plan: nothing lands yet.
4.  **The dialog opens.** It counts, in one line and with no lists (owner, 25 December 2026): "3 newly
    hidden, 1 no longer hidden" since `draft.start`, a part that is zero left out, the values whose places
    step 2 added counted as newly hidden; for a first version "3 values hidden", or "Nothing is hidden.";
    with nothing changed, "Nothing has changed." From slice 7 it counts what can be read, not rows: a row counts as newly
    hidden if a letter or digit of it was readable, and as no longer hidden if one of it is now. So merging only the
    values, or Split of them, changes nothing. Then how many other documents will need checking ("2 other
    documents will need checking."), and what preparing the
    file removed. Behind it the redacted file is written from the planned marks, and checked, while a line
    says "Making the file…". The worker reports no amount done, so the line shows none.
5.  **Warnings** of the check show in the same dialog. Its Approve button works once the check is done, or
    could not run. If the file can't be written at all, the dialog says why, and only Cancel is left.
6.  **Approve keeps and commits.** The files and `version.json` are written to a new folder, outside the save
    queue, and each is read back and compared by SHA-256. Then, once every write waiting has landed, the
    project record is written: the plan applied to the record as it is then, changing this document and
    `project.hidden` only, so a run that ended on another document meanwhile keeps what it recorded. It fails
    only if this document or `project.hidden` changed since the plan. That one write makes the version exist.
    Only then does the document show as Approved, and its findings files are deleted.

**Cancel** works until the write of the project record begins; from then on the dialog waits for its result.
It ends the hold and removes the folder, if there is one. The rows, ticks, edges and undo are as they were.
The worker can't be stopped in the middle of a file: it finishes, its answer is dropped, and pages may be slow
to draw until then. **A failure** in step 6 does the same, with the dialog still open to try again. The folder
is removed only once the record is known not to have landed. If the tab closes first, the folder is left and
no record names it: opening the project removes it, unless the project holds a record of a newer format.
Approving ends the document's undo, as today.

**The worker holds one written file at a time.** So writing or showing a file for an approval or a version
first drops the preview's, as making a file does today. If the preview was on, its kept file is shown again,
or made again, before any more of its pages are drawn.

### 8. Versions

`.localguard/versions/<document id>/<random name>/` holds:

*   **`version.json`,** written once: the marks and visible places; the reader tag, colour and label setting
    they were written with; the build; the pages' sizes; and the report's facts (section 9).
*   **The redacted file,** exactly as downloaded. For an image document, also the PDF it was drawn from, which
    the app shows.
*   **The pseudonymised file,** once it was asked for, with `pseudonymised.json`, its own facts: hash, size,
    warnings, build, and the stand-ins written.

It sits beside the reader tags' folders, as OCR words do, since a build may make everything in those again.
The project's copies, moves and imports take it with them. A downloaded file's name carries its version:
`Lease-v2-redacted.pdf`.

**The pseudonymised file** is made the first time it is shown or downloaded (owner, 25 December 2026: the
preview shows at once, with no "Made at its first download."), from the version's marks, always placed again on the
current working copy's text, in the version's colour. It is kept, read back and recorded before it is handed
over, so no file is out that can't be had again. If a mark is lost or the table of stand-ins can't be read,
the app says that this version can't be pseudonymised, and offers New version. Its warnings show as a file's
do today.

**A version's kept file can always be had.** It is read and checked against its hash with no document open.
Only making the pseudonymised file, and showing pages, need the document. A document that can't be opened, as
when its original is gone, still offers its versions, and counts as not checked for proposals.

**Showing a version.** In Approved, the preview button shows the kept file, whatever the settings are now.
With no pseudonymised file yet it makes it, keeps it and shows it, so a download afterwards gives back that
file. A pseudonymised file on show explains its stand-ins on hover, as the preview does: the stand-ins it
writes come from its `pseudonymised.json` (owner, 25 December 2026).

**A kept file that is missing or whose hash differs** is never made again under its number. The app says "This
file was changed or removed outside the app", and offers New version.

**Removing a document** deletes its versions, and its dialog says how many. The entry of a removed file keeps
the last version's number and hands it to the document if the file is added again, so a number is not used
twice.

**Download and values hidden elsewhere** (owner, 25 December 2026, after the prototype):

| The document | Its Download |
|---|---|
| Not approved, the preview's download | Off while a value hidden elsewhere waits for an answer here ("Check the hidden values first"), while the search runs ("Checking for hidden values"), and after it failed ("Couldn't check against your other documents.", with Try again in the document list). The reason is on the button, as Approve's is |
| Approved, with a value hidden elsewhere readable in it | On. The press opens one line, "2 values hidden in other documents are readable here.", with Download anyway, and Check, which goes to the gate |
| Approved, whose search failed | On. One line, "Couldn't check against your other documents.", with Download anyway and Try again |
| Approved, still being searched | On. The press waits for the search, then downloads or asks, unless another document comes in front or the document stops being approved first |

From slice 2 a version's Download is always available, in every phase, and asks nothing more than the line
above: the latest version's asks while a value hidden elsewhere is readable in its file, inside a draft
too, where that file is what the draft began with (CUJ 6). The versions are a menu in the top bar (owner,
25 December 2026), newest first, each under its number, date and size, with its three downloads: Redacted,
Pseudonymised, and Both, the two in one .zip made in the browser. No version carries a label such as
"Replaced by version 2" (owner, after trying slice 2). There is no label for a draft that hides more than its version, so no comparison of letters is
made. The kept files of a document that can't be opened stay available.

### 9. Proposals and the gate, and the report

**A document has a proposal** for a value of `project.hidden` when:

*   its entry names another document, or its list is empty;
*   the value stands here at a **readable place**: one with a letter under no mark, whatever the value of that
    mark, or for a part of an image, one that no box covers;
*   that place is not in `visible`, and the value's key is not in `shown`.

It goes by place, so a mark on two places of five answers for those two. From slice 3 a row made by hand or
at the gate holds every place of its value, so it leaves nothing to propose, and from slice 4 one made by
Accept does too. A row from an earlier build can hold only some, so the rule stays by place:

*   If the document already has a mark of the value, the gate says "partly hidden here", and an approval is
    not held back: the row reaches every place, so the approval hides the other places itself, as today. The
    document can't be downloaded before it is approved, and an approved one asks first, all the same. From
    slice 3 the gate offers Keep visible beside Hide for it too, which lists the other places unticked in its row.
*   From slice 5 a document's proposals are judged on what it would settle to, in the gate, the document list
    and the count of other documents an approval names. A ticked finding answers at the places it hides. An
    unticked one does not answer: the gate still asks.

From slice 3 to 7, removing a row had a value hidden in another document asked about again. From slice 8 a removal answers, as
Keep visible does (section 3, "A removed value"). Unticking keeps the row, and answers.

**The search** runs in memory, as the project opens, and again for what changed: a value that joins
`project.hidden`, a document that is added or joins after OCR, and an update. Each document is searching, done
or failed. The document list says "3 to check", or "Couldn't check" with Try again, and nothing while the
search runs. While it runs, Approve, and the Download of a document not approved, are off, with "Checking for
hidden values" as the reason. When an approval's own search finds a proposal, the gate comes forward and takes
the focus.

**The gate** is at the top of the panel once Review begins, and over an approved document that has proposals.
From slice 6 it does not show in the Auto phase or during a first run: what Auto finds answers many of them. Its heading says "These
values are hidden in other documents", and nothing more. Each proposal shows the value, its type and its
places, under a heading per type as the marks are; neither it nor the heading says which document hides it. Hide
all stands beside the heading. Each row's
arrows step through its value's places in page order, "Place 1 of 2", as a mark's row does: each step selects
the row and brings the place into view. Selecting a row goes to its first place. The page outlines every
proposed place faintly, dashed in the accent colour, apart from marks and findings, and the one stepped to stronger. Hide and Keep visible stand side by side under
the row, alike in outline, Hide filled. An accent bar down its left edge, not a box, sets the gate apart from the marks. A part of an
image shows its picture.

*   **Hide** ticks every place, with the source `project`. In Approved it starts a draft.
*   **Keep visible** makes no row (owner, 26 December 2026, after trying slice 5): the value's key joins
    `shown`. An unticked finding of the value goes with the answer. The next run lists the value again,
    unticked, under Pattern or Model, and the gate does not ask again (owner, 26 December 2026, after trying
    slice 6); ticking it hides it. Undo asks again, and marking the value by hand hides it. A value that has a row here already gets its other places there,
    unticked.
*   **Hide all** answers all that are listed. Each answer is one step of undo in a draft.
*   A value this document already marks in another type is listed in that type, and Hide hides its other
    places in it, so it keeps one type here; its row says "partly hidden here".

**The report** is a web page in one file (`.html`) that loads nothing from the network. It is made when asked
for, from `version.json` and `pseudonymised.json`, so a later run or update can't change it. Its name and
title are "Redaction report, version 2". It holds:

*   the version's number, time of approval and build;
*   for each file made: its kind, SHA-256 and number of check warnings;
*   counts of the values and places removed, by type and by source: Pattern, Model, Manual, from another
    document, source not recorded. A custom type prints as "Custom type";
*   the kinds of hidden content that preparing the file removed;
*   whether the patterns and the model ran, in this version or an earlier one, and a count of the pages they
    did not search and of the pages with pictures that were not read, those left out while OCR was off
    included;
*   the sentence "This report shows what was removed. It does not show that nothing was missed.";
*   a reference, if the user types one. The field says that whoever gets the report will read it.

Which pages those are shows in the app only.

### 10. The stored project

**Format 4** is one file, `.localguard/project-4.json`, beside the reader tags' folders. It names the reader
tag it was last written with. Its findings files are in that tag's folder under names of their own
(`findings-4/`), so no earlier release touches them. A later format gets a file name of its own again.

**Reading.** `project-4.json`, if it is there. Otherwise `project.json`, in the order used today, taken over.
`project.json` is never written again.

**Taking over** is one function, for the home page too. It runs before the first write of any kind, a findings
file included, and until then in memory only: listing projects writes nothing. It fills in the letters that
old marks lack from the older stored text, copies the open findings, or writes the notice that an update
dropped them, and writes `project-4.json` last. While that file is absent, a copy made earlier is made afresh.

| Format 3 | Format 4 |
|---|---|
| A document with marks, with findings open, or in review or approved | A first draft with the same marks, no source recorded, and an empty `start`. An approved one has to be approved once more before it is a version, since no file of it was kept |
| Any other document | The same, in the Auto phase |
| Open findings | Copied into the new names |
| `shown`, `rejected`, removed files, profile | The same |
| A hidden value with a list, from slice 1 | The same |
| A hidden value with one document, or none | The same value, with that document and every document that marks it, approved or not |

**Going back to an earlier release.**

*   The release of slice 1 already looks for `project-4.json`. If it is there, it says "This project was
    changed in a newer version. Those changes aren't shown here", and deletes no file of a removed document,
    neither as the project opens nor when one is removed there. A duplicate, or an import that gets a new id, leaves
    out `project-4.json`, `findings-4/` and `versions/`, so no two projects share an id.
*   Back in the newer release: `project-4.json` holds the path and hash of the `project.json` it came from. If
    the one that would be read now has another path or hash, the app says once "An earlier release changed
    this project on its own. Those changes are not here." The path is relative to the project's folder. A copy
    with a new id keeps neither, and with nothing to compare there is no notice.
*   A project made in format 4 does not appear in an earlier release.
*   Two releases of format 4 with different reader tags share the one record. Each places the marks on its own
    text, as at any opening. When the record names another tag, a release first deletes findings files it left
    under its own.
*   If two folders hold one id, as a release from before slice 1 can leave them, the second is given a new one
    before either can be changed.
*   **Going back from slice 1** to a release before it: that release reads an unanswered proposal as a value
    no longer hidden. Approving the document there stops hiding it in the whole project, and its dialog says
    so. Accepted; proposals should be answered first.
*   **Accepted:** a release from before slice 4 keeps the places unticked in open findings but does not follow
    them, so an Accept or an approval there hides them.
*   **Accepted:** a release from before slice 1 can delete the project's copy of a document that was removed
    there and added again in the newer one. The document can't be opened then. Its versions stay.

**Copies.** A move, and an import that keeps its id, copy everything. A duplicate, and an import that gets a
new id, are taken over first and written as `project-4.json` with the new id, and only then leave out every
`project.json`.

**The shapes.** Slice 2 reads, keeps and writes all of this, so going back to it from a later slice loses
nothing. A field it does not know is dropped. One it knows and can't read makes the file damaged, as today.

```text
project-4.json     today's fields, version 4, and
                   reader: ReaderTag;  takenFrom?: { path, sha256 }
                   model?: { auto;  kinds }                  beside `profile` (slice 6)
  document         today's, without review and download, and
                   visible: Mark[];  versions: Version[];  lastVersion?: number
                   oneValues?: OneValue[]                   absent for none (slice 8)
                   draft?: { from?: number;  start: { marks, visible, shown, oneValues? };  runs: Run[];  skipped?: true }
  OneValue         { main: string;  type;  rows: { key;  text;  type;  reach?: "here" }[] }
  Merge            { parts: { key;  text }[];  type;  reach?: "here" }
  Mark             today's, and source?: "pattern" | "model" | "manual" | "project"
                   reach?: "here";  merged?: true
                   edged?: { by: number;  role: "moved" | "left" | "joined";  was: string[];  own?: true }     (slice 7)
                   merge?: Merge                            (slice 7)
                   asks?: true                              (slice 7)
                   plain?: true                             a merge with nothing between its values (slice 8)
                   removed?: { by: number;  ticked?: true;  as?: "place" | "under" }     (slice 8)
  Run              { stage: "patterns" | "model";  ended;  notSearched: PageIndex[] }
  Version          { number;  folder;  approved: ISO time;  files: VersionFile[] }
  VersionFile      { kind: "redacted" | "pseudonymised";  name;  size;  sha256 }
  hidden value     today's, and documents: DocumentId[]
  removed file     today's, and lastVersion?: number
a finding's change today's, and unticked?: FindingPlace[]    places found, and more places
                   removed?: (FindingPlace and key)[]        taken away with a removed row (slice 5)
                   reach?: "here"                            its Spread is off (slice 6)
                   more?: false                              read and kept; nothing fills it
                   moves?, joins?                            read, and settled as the review opens (slice 7)
settings.json      today's, and profile?                     the user's patterns for all projects (slice 6)
version.json       number;  approved;  reader;  build;  appearance;  pages: { width, height }[]
                   marks;  visible;  shown;  oneValues?;  removed: RemovalKind[];  warnings: CheckReport
                   runs: (Run and version: number)[];  notRead: PageIndex[]
pseudonymised.json name;  size;  sha256;  build;  warnings: CheckReport;  standIns
```

A document's `lastVersion` is the number a removed file's entry handed back as the file was added again
(section 8); it is dropped once the document has a version of its own. A pseudonymised file's hash is in the
record and in its own facts; the record's counts. The report's counts
are worked out from `marks`.

**Going back from slice 6** to slices 2 to 5: that release drops `model`, `skipped` and the settings' `profile`
as it next saves, and reads a finding's `reach` without following it. The project then follows the settings'
model switches again, one skipped with nothing marked is at Auto again, and a project with no `profile` asks
for its patterns at the first run. A test checks that every other field of both files is one that release knows; its own reader was tried on them by hand.

**Going back from slice 7** to slices 2 to 6: every file stays readable there, since each new field is one those
releases do not know and drop, and `merged: true` is one they read. That release

*   shows a Concatenate merge as one row for each value, every place hidden as it was, and asks other
    documents about each value by itself;
*   shows a merge with the text between as a row, and its parts as rows under it, all hidden;
*   gives "Shams" and "Hasan Rizvi" stand-ins of their own again. The merged value's record in `stand-ins.json` is one it
    reads, keeps and restores by;
*   reads a value unticked while it waited at the gate, then merged or moved, as answered there.

Once it saves, each mark's `merge` is gone for the newer release too: the rows are apart, and nothing
hidden is shown. Open findings are as that release writes them, but for `moves` and `joins`, which are gone.

**Going back from slice 8** to slices 2 to 7: every file stays readable there, by the same rule. That release

*   lists each removed place unticked in its value's row, and "Removed" is gone; nothing changes what is hidden, and the gate stays
    answered;
*   shows a one value merge as a row for each spelling, of the merge's type, every place hidden as it was, writes each with a stand-in
    of its own, and asks other documents about each by itself.

`stand-ins.json` has nothing new in it. Once that release saves, the newer one has neither the removals nor the merges any more.

**Two rules for originals,** in slice 1, so that every release that can be gone back to has them. A new
original takes a name that is free in the folder itself, not only in the record
(`engine/core/stored/projects.ts`, `writeOriginals`). And an original is used only if its SHA-256 is the one
recorded; another counts as missing. The check is in `findOriginal`, which an update, the reading queue and a
duplicate share.

### 11. The tour

The first-time tour ([walkthrough.md](./walkthrough.md)) runs on the app's own controls and stops, with a
notice, when one it waits for is not there. So it changes in the same slice as each control it uses.

| Slice | What would stop or mislead the tour | What changes |
|---|---|---|
| 1 | "Hide a name once, and it's hidden in all", and Approve's words, are no longer true | New words for the first and last step |
| 2 | The approval's dialog now always comes, and its button works only once the file is checked. The tour waits 1.2 seconds for a dialog that may not come. After the approval, Approve is gone | It waits for the dialog, for its button, then for Approved, and lights whichever of Download and Approve is there |
| 3 | Nothing: "Hide where?" stands above the types, whose rows keep their text | Nothing |
| 4 | It unticks a row by the row's first tick box | The row's own box stays first |
| 5 | Accept is gone. The step that runs Auto waited for its button | Its step goes: nine steps until slice 6. The step that runs Auto waits for the run to end and for the findings' rows |
| 6 | The two panels go. It marks by hand first, which would leave the Auto phase before the tour shows it | Auto runs before the mark by hand. The demo project is made in the step on patterns |
| 8 | The way to merge that the tour picks is renamed, and the pill's button changes | It picks Concatenate merge, by its `data-way` (`app/tourSteps.ts:concatenate`) |
| 9 | It never names the phases, and says that other documents ask without showing it | A new story, below |

**The tour from slice 9.** The owner chose a new story from three played in the prototype (27 December 2026):
it follows the phases, on a letter and its invoice, and ends with the invoice asking about the name and
address hidden in the letter. Its nine steps, their words, how each repeats until Next and what the demo
project holds are in [walkthrough.md](./walkthrough.md), sections 2 to 4. It names the phases, and shows a
merge and the gate, which the tour of slice 6 left out; it no longer shows the list by itself.

### 12. Risks

| Risk | What happens | Answer |
|---|---|---|
| A first project from today's build | Every approved document has to be approved once more, and that takes the time of a write for each | It is said once, as the project opens. There are about six accounts |
| A proposal is not answered | A value hidden in one file is readable in another, from slice 1 on. Someone with both can match a stand-in to its name | The document list and the gate. A document not approved can't be downloaded until it is answered, and an approved one asks once before its download |
| Spreading hides ordinary words | "will" is blacked out beside "Will" | The places show in the row before Accept, or an approval, and the picker says how many there are |
| A first run's wrong values stay after a second run | The user unticks them again | The alternative drops values that were ticked |
| The project grows | Each version adds a file about as large as its document, with no limit | The size is shown for each version. A full disk stops an approval and loses nothing. In the browser's own storage, clearing its data deletes versions with the rest, as it does projects today |
| Approving a long scan is slow | The user waits in the dialog, and after Cancel the pages are slow until the worker is done | The line in the dialog. Showing how far it is needs a change to the PDF worker, and can follow if slice 2's measurements ask for it |

## Alternatives Considered

### Alternative A: Write every found value into the project as a row at once

*   **Pros**: One place for everything.
*   **Cons**: A run finds values page by page, and an edge moved on page 2 must apply to what page 20 brings.
    The resolver does this by working rows out again from the hits. Saved rows would need the same done to
    them in place, during a run and after it.
*   **Reason for Rejection**: Settling gives the same promise and keeps the resolver as it is.

### Alternative B: A tick on each mark, in one list

*   **Pros**: One list in place of `marks` and `visible`.
*   **Cons**: Every reader of `marks` would have to leave out the unticked ones: the writer, stand-ins,
    counts, the page, the label export. One that forgets hides what the user chose to show.
*   **Reason for Rejection**: `marks` should keep one meaning.

### Alternative C: Keep a version's marks only, and make its file again

*   **Pros**: Almost no disk space.
*   **Cons**: A newer reader can lose a mark, and any change to the writer changes the bytes.
*   **Reason for Rejection**: Rejected by author: an old version must give back the exact file.

### Alternative D: Both files at approval

*   **Pros**: Everything about a version is fixed at one moment.
*   **Cons**: A project whose table of stand-ins can't be read could approve nothing. Twice the time and
    space. People who only redact would get a table of the values they removed.
*   **Reason for Rejection**: A file not yet made was never sent.

### Alternative E: The redacted file at its first download too

*   **Pros**: Approving is instant.
*   **Cons**: "Approved" would not mean that a checked file exists, and a version never downloaded might not
    be possible to make later.
*   **Reason for Rejection**: The user should learn of a warning before approving, not after.

### Alternative F: Approval marks the other documents, as today

*   **Pros**: One decision covers the project. Nothing stays readable while it waits.
*   **Cons**: It changes documents the user has finished, and spreads "30" or "Will" with no question.
*   **Reason for Rejection**: Rejected by author: values go to other documents as proposals.

### Alternative G: One answer for every document that asks

*   **Pros**: A name first hidden in the last of 30 files takes one answer, not 29.
*   **Cons**: The gates close with nobody looking at the pages.
*   **Reason for Rejection**: Rejected by author: each document is answered on its own.

### Alternative H: A question after each hand mark, "Found 3 more places, hide there as well?"

*   **Pros**: The choice is made with the places in view.
*   **Cons**: Two steps for every mark.
*   **Reason for Rejection**: Rejected by author, who also made spreading the default.

### Alternative I: Keep Accept, Close and the two tabs

*   **Pros**: Far less work.
*   **Cons**: Two confirmations stay, and version 2 would show found and carried values under different tabs.
*   **Reason for Rejection**: It leaves the first two problems. It is the state after slice 4, where the work
    can pause.

### Alternative J: A second run replaces the first one's findings

*   **Pros**: Wrong values from a run with the wrong settings go by themselves.
*   **Cons**: A ticked value that the second run does not find, or does not reach, becomes readable with
    nothing said.
*   **Reason for Rejection**: It is a leak.

### Alternative K: A tick for each way a value is written

*   **Pros**: "WILL" can be hidden and "will" left, in one press.
*   **Cons**: More lines and more rules for the same result: one tick for "9 more places", and single places,
    cover the case it was made for.
*   **Reason for Rejection**: It can be added if users ask.

### Alternative L: Ask which record to use after going back a release

*   **Pros**: Work done in the earlier release is not lost.
*   **Cons**: A dialog, a new command and rules for every way two records can differ, for a step only the
    owners can take.
*   **Reason for Rejection**: A notice says what happened. The work can be done again.

### Alternative M: Raise the format version in `project.json`

*   **Pros**: No second file.
*   **Cons**: After a return to an earlier release, that release can't open the project.
*   **Reason for Rejection**: Rejected by author: the old project file is never written over.

### Alternative N: The report as a PDF

*   **Pros**: What a client or a regulator expects to receive.
*   **Cons**: The bundled MuPDF has no page layout from HTML, so our own code would place each line.
*   **Reason for Rejection**: Rejected by author: a web page opens in any browser, prints to PDF, and is the
    least work.

### Alternative O: Count the new items nobody looked at, in the approval dialog

*   **Pros**: Warns a user who approves without reading.
*   **Cons**: The app can't know what was looked at, and the count would be lost on a reload.
*   **Reason for Rejection**: A number that is often wrong teaches people to ignore the dialog.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Privacy.** Nothing new leaves the browser. `version.json` and `pseudonymised.json` hold marked text, as
    the project record and the table of stand-ins do today. Kept files hold none of the hidden values. Errors
    and the report carry no document text.
*   **Leaks.** Every way a file is made ends in a test judged by the outside checker: section "Tests" names
    each.
*   **Speed.** A tick waits for no search. Progress never enters the engine's root state.
*   **Accessibility.** WCAG 2.2 AA holds. "New", "lost", "left visible" and "partly hidden" are words, not
    only colours. Each change of phase is announced, and focus goes to the panel's heading when the control
    that had it goes. The approval's dialog says when its button starts to work.
*   **Going back.** Slice 2 reads and keeps every field of format 4 and of its findings files, those that
    later slices fill included, so going back from any later slice to slice 2 loses no choice. Before slice 2,
    section 10 holds.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Order of work

| Slice | What the user sees after it | Still worse than today if work stops here | Journeys tested as written |
|---|---|---|---|
| **1. Proposals** | Other documents ask, in a strip at the top of the Marks panel, and no longer change. Download off until answered, and one line before an approved file's | A value stays readable elsewhere until it is answered, in each document | 5, but for the version it starts |
| **2. Versions** | Approve keeps the file. Approved documents are read-only, with New version, Discard draft and older versions. The phase band | Approved documents need approving once more. Approving waits for the file | 5, 6, 7, 9 |
| **3. Only here** | "Hide where?" in the type picker. Visible places in the Marks panel, with ticks, and Spread | Nothing more | 2 |
| **4. More places** | "9 more places" in a finding's row. Findings survive an app update | Nothing more | 3, 8 |
| **5. One confirmation** | Approve takes the findings with it, and the preview hides the ticked ones. Accept and Close are gone; the tabs stay | A run's findings can be unticked, not thrown away together | 1, 4, 10 |
| **6. One panel and the phases** | The bar of each phase, one list, the gate in it | A file may need Approve first (Open Questions) | 1 and 4 again, in the new screens |
| **7. Merge across sections** | Merging any rows, with the text between or without it, and Split. A row splits and joins as its edges move | Nothing more | |
| **8. Remove, and one value** | The cross on the page removes a value; "Removed" at the end of the list; the One value merge | Nothing more | |
| **9. The first-time tour** | The tour in the new screens | Nothing more | |
| **Later, no number: the report** | Report, for every version since slice 2 | Nothing more | |

**The safest pause is after slice 5.** Slice 2 is the largest. It is one pull request of two commits, the
record and then versions, so `main` never holds the first alone.

Each slice changes the README beside each folder it touches, adds a note at the top of each design it
overrides, and changes the tour as section 11 says. New files fall in zones `.fallowrc.json` has.

### Commands added or changed

Each returns a `Result`. "Busy" stands for the refusals the gate gives today while another operation runs
(`busy-applying` and the like), and `busy-approving`, `busy-updating`, `still-reading` and `session-closed`.

| Command | Slice | Gives | Refused with |
|---|---|---|---|
| `proposals.answer(document, keys, "hide" or "keep")` | 1 | Nothing. All of `keys` are one step | Busy; `unknown-proposal` |
| `proposals.search(document)` | 1 | Whether the search landed. For Try again | Busy; `search-failed` |
| `approval.plan(document)` | 1, 2, 5 | Slice 1: as today, but it changes no other document, and the dialog also opens when another document will ask. Slice 2: opens the dialog always, and gives the plan's id | As today; from slice 1 `proposals-open`; from slice 2 `approved` with no draft, `mark-lost`, and `stale-handle` when the document is not the open one; `findings-open` until slice 5; from slice 5 `busy-detecting` and `findings-dropped` |
| `approval.confirm(planId)` | 2 | The version's number | `no-plan`; `not-checked-yet`; `save-failed`, with the dialog still open |
| `approval.cancel(planId)` | 2 | Nothing. Drops the answer of a write under way | `no-plan`; `committing` once the record is being written |
| `versions.start(document)` | 2 | Nothing | Busy; `has-draft`; `no-version` |
| `versions.discard(document)` | 2 | Nothing | Busy; `busy-detecting`; `no-version`; `no-draft` |
| `versions.file(document, number, mode)` | 2 | The bytes, and the check's warnings for a file made now | `version-file-changed`. For a file made now also busy, `mark-lost`, `stand-ins-unreadable`, `save-failed`, and `stale-handle` when the document is not the open one |
| `versions.show(document, number, mode)` | 2 | The pages to show | Busy; `stale-handle`; `version-file-changed`; for a pseudonymised file made now, as `versions.file` |
| `marks.add`, `marks.addAll` | 3 | As today; `add` takes a `reach`, and "here" on a place already hidden gives the mark that hides it | As today, and `approved` from slice 2 |
| `marks.setHidden(document, places, hidden)` | 3 | Nothing. `places` are mark ids, of `marks` or `visible` | Busy; `approved`; `unknown-mark` |
| `marks.setEdges(document, mark, start, end, nudged)` | 6 | Nothing. One step of undo; presses on one edge join | Busy; `approved`; `unknown-mark` for a box, a lost mark, or a range that changes nothing |
| `marks.setReach(document, key, reach)` | 3 | Nothing. "Every place" ticks all; "only here" changes no tick | Busy; `approved`; `unknown-mark` |
| `marks.places(handle, target)` | 3 | How many other places of the value the open document has (`others`) | `stale-handle`; `search-failed` |
| `findings.setPlaces(document, stage, key, places, ticked)` | 4 | Nothing. `places` are named by where they stand, never by index, or "more" | As `findings.setTicked` |
| `findings.confirm`, `findings.close` | 5 | Removed, with the operation `marking` and the codes `findings-open`, `confirm-failed` and `busy-marking` | |
| `detection.run(document)` | 5 | As today; it settles an earlier run's findings first | As today, but not for findings open; `save-failed` and `findings-dropped` |
| `review.skip(document)` | 6 | Nothing | Busy; `has-draft`, but for a draft still at Auto; `approved`; `busy-detecting` |
| `review.setTicked(document, rows or "all", ticked)`, `retype`, `setReach`, `remove(document, row, …)` | 6 | Nothing. A row is named by its value's key, and each is one step of undo over its marks and its findings. They take the place of `marks.retype`, `remove` and `setReach`, and of `findings.setTicked`, `setAllTicked` and `choose` | As `marks.setHidden`; `unknown-row` |
| `choices.save(choices)` | 6 | Nothing. In place of `profile.set` | Busy |
| `detection.run(document, once, options)` | 6 | As before. `once`, the patterns and the model's kinds for this run only, takes the place of a profile; `no-profile` is gone | As before, for the model `once` asks for |
| `review.setEdges(document, place, start, end, nudged)` | 7 | The id of the mark the place is now. In place of `marks.setEdges` and `findings.setEdges`. `place` is a mark's id, or a found value's key and place | Busy; `approved`; `unknown-mark` for a box, a lost place or a range that changes nothing; `search-failed` when the page's text can't be read |
| `review.merge(document, places, how)`, `review.split(document, row)` | 7 | The id of the mark to select; nothing. `how` is "between" or "values". In place of `findings.merge` | Busy; `approved`; `unknown-mark`; `unknown-row`; `search-failed` |
| `review.remove(document, row, at)` | 8 | Nothing; now once its page texts are read. One step: every place of the row leaves the list. `at` is the place whose cross was pressed | As `review.setEdges`; `unknown-row` |
| `review.onlyHere(document)` | 8 | Nothing. Takes the last step, a removal by a cross, back, and removes that place alone, still as one step | As above; `unknown-row` when the last step is no such removal |
| `review.bringBack(document, by)` | 8 | Nothing. The removal `by` taken back, its ticks as they were | As above |
| `review.mergeAsOne(document, places, { main, type })`, `review.setMain(document, row)` | 8 | The id of the mark to select; nothing | As `review.merge`; `unknown-row` |
| `versions.report(document, number, reference)` | Later | The page's text | `version-file-changed` |

**State added to `SessionState`:** slice 1: `proposals`, for each document its search (`searching`, `done`,
`failed`) and its values with places; and why Approve is refused, if it is. Slice 2: each document's `phase`;
the labels on the versions; and `approval`, with the plan's lists and its file (`writing`, `ready` with warnings,
or `failed`). Slice 5: `toApprove`, for each document how many values approving would hide and how many lost
places it has left; and `writtenMarks`, the marks the preview was made from.

### Slice 1. Proposals

| File | What changes, and why |
|---|---|
| `engine/model/project.ts` | A hidden value may list its documents. `withoutDocument` leaves the lists alone. When a record without lists is read, each is worked out: the value's old document and every document that marks it. `withDocuments` takes the id of a file added again off every list |
| `engine/model/spread.ts` | `approve` changes the approved document and `project.hidden` only, with two lists of its own: the values it hides, whose marks it never removes, and those that spread. `stopped`, `keptMarks` and `spreadToAdded` go. `reachOf` goes with the Whole project view; `newFrom` goes, and marks still flagged new keep their strip without the names of documents |
| `engine/model/proposals.ts` | New. Section 9's rule, from the hidden values, where they stand, and a document |
| `engine/core/formats/project.ts` | Reads and writes the lists, an optional field of format 3, and goes on writing `from`. An earlier release drops the lists, and they are worked out again |
| `engine/core/stored/projects.ts` | The two rules for originals, the second in `findOriginal`. Finding `project-4.json`, for the notice. What a copy leaves out |
| `engine/core/library/effects/open.ts`, `engine/core/session/effects/remove.ts` | With `project-4.json` there: the notice, and no file of a removed document deleted, by either |
| `engine/core/session/effects/proposals.ts`, `slices/proposals.ts` | New. The search, in the PDF worker, and answers. Hide makes marks at every place; Keep visible adds the key to `shown`, and is a "note" (`slices/marks.ts`), so an approved document stays approved |
| `engine/core/session/effects/plan.ts` | Searches again itself, refuses with a proposal open, and names the documents that will ask |
| `engine/core/session/effects/add.ts`, `ocrQueue.ts` | A document joins with no marks from hidden values, and is searched. Adding is no longer refused when that search fails |
| `engine/core/session/effects/reprepare.ts` | A search again after an update |
| `engine/core/session/facade.ts`, `gate.ts`, `changes.ts`, `selectors.ts`, `slices/index.ts`, `slices/marks.ts`, `slices/operation.ts` | The commands and state above. Removing a mark adds its key to `shown` when section 9 would then propose it; `marks.keepHere` goes, being the same |
| `engine/api/facade.ts`, `state.ts`, `errors.ts` | The same, published |
| `app/ProposalGate.tsx`, `app/ProposedPlaces.tsx`, `app/DownloadWarning.tsx` | New. The gate, first shown in the Marks panel, each row with its arrows through its places; the proposed places drawn on the page; Download off for a document not approved, and the one line before an approved file's download |
| `app/MarksPanel.tsx` | Its views go: no "This document", "Whole project" or "New", and nothing in their place |
| `app/MarksPanel.tsx`, `app/Explorer.tsx`, `app/ApproveDialog.tsx`, `app/TopBar.tsx`, `app/ProjectView.tsx`, `app/Workspace.tsx`, `app/NewMarks.tsx`, `app/useCleanedView.ts`, `app/useMessages.ts`, `app/undoSteps.ts`, `app/errors.ts` | The gate in place of "Don't hide here"; "to check"; why Approve and Download are off, on their buttons; how many documents will need checking; the line before an approved file's download; the message after an approval, "Lease.pdf is approved." |
| `app/Home.tsx`, `app/tourSteps.ts` | The words that promise "hidden everywhere". The home page's steps, option C of the prototype (Order of decisions) |

**Tests.** New: `proposals.spec.ts`: CUJ 5; each answer; an image part; a removed source; a document that
joins by adding and after OCR; a search that fails; a value un-hidden in one document that stays hidden in
another; a document removed and added again, asked about its own old values, whose approval unmarked leaves
the other document asked; Auto's findings accepted at 2 of 5 places, before and after the other document's
approval, with Download off; a document that is not started; why Approve and Download are off, a search
running included; the gate's arrows; an approved file's download, with its line, Check, Download anyway and
Try again, and a press that waits for the search; a file downloaded after "Hide", judged by the outside
checker. `tour.spec.ts`: what the first step lights, for a new account and for one with projects. `engine/model/proposals.test.ts`. In `projects.spec.ts`: two files with
one name, one of them not in the record; an original changed on disk; with a `project-4.json` there, a
document removed, and the project duplicated and imported. **Existing:** `spreading`, `approval`, `reading`,
`images`, `remove`, `stand-ins`, `history`, `round-trip`, `tour`, `auto-review`, `cleaned-view`, `kept-file`,
`labelling`, `mark-in-review`, `model-stored`, `model-undo`, `page-clicks`, `panel-tabs`, `pseudonymise`,
`restore-text`, `review-undo`, `golden` with `goldenSession.ts`, and the helper `approvalLands` in `app.ts`,
where an approval marks another document or "Don't hide here" is pressed, and `engine/model/spread.test.ts`,
`engine/core/session/facade.test.ts`. In `remove.spec.ts`, the last check of the test at line 192, that the
value is still on the project's list, must pass as it is.

### Slice 2. Versions

**First commit, the record:**

| File | What changes, and why |
|---|---|
| `engine/model/project.ts`, `engine/model/marks.ts` | The shapes of section 10, those that later slices fill included. `download` goes. `review` stays until the second commit, so that approving works in the first; `main` never holds the first alone |
| `engine/core/formats/project.ts` | Reads and writes format 4 whole; reads formats 1 to 3 and takes them over |
| `engine/core/formats/findings.ts`, `engine/core/stored/findings.ts`, `modelFindings.ts` | The new names, copied from the old once. A change may hold the reach, the places unticked and whether "more places" is ticked: read and kept from here, filled from slice 4 |
| `engine/core/stored/projects.ts` | The one record, the order of reading, taking over, the path and hash it came from, and what each kind of copy takes (section 10) |
| `engine/core/library/facade.ts`, `library/effects/open.ts`, `manage.ts`, `move.ts`, `create.ts`, `refresh.ts` | Read and save through the same functions; approved documents are counted by phase; the notice about an earlier release's changes |
| `engine/core/session/effects/reprepare.ts`, `changes.ts`, `slices/marks.ts` | `visible` and `draft.start` are placed on a new text as marks are. A mark of `draft.start` that can't be placed is listed as lost after Discard |
| `engine/core/session/effects/remove.ts` | Deletes the findings files of format 3 too |

**Second commit, versions:**

| File | What changes, and why |
|---|---|
| `engine/model/project.ts`, `engine/core/formats/project.ts`, `engine/model/spread.ts` | `review` goes. `phaseOf`. Starting, discarding and approving a draft, as pure functions. The last version's number on a removed file, handed back when it is added again |
| `engine/core/session/effects/ocrQueue.ts`, `spreadHere.ts`, `add.ts`, `slices/marks.ts`, `slices/index.ts`, `app/ProjectView.tsx`, `app/TopBar.tsx`, `app/Explorer.tsx`, `app/useCleanedView.ts` | Read the phase where they read `review`. An update leaves a document approved. Discard and an approval end the document's undo |
| `engine/model/proposals.ts`, `engine/core/session/effects/proposals.ts` | Hide gives the source `project` and starts a draft in Approved. A place in `visible` is an answer, and a mark with `reach: "here"` stays out of `project.hidden`, as a record from slice 3 needs |
| `engine/model/versions.ts` | New. A version's entry and contents, the report's facts, what changed since `draft.start`, and the letters the draft hides that the version shows |
| `engine/core/formats/versions.ts`, `engine/core/stored/versions.ts` | New. `version.json` and `pseudonymised.json`; writing a folder with each file read back; reading a file against its hash; removing folders no record names |
| `engine/core/session/effects/save.ts` | `commit(project)`: waits for the writes before it, writes that record, says whether it landed |
| `engine/core/session/effects/apply.ts` | For an approval, writes from marks and a colour it is given, and returns the file. The preview publishes its own as today |
| `engine/core/session/effects/plan.ts`, `slices/approval.ts`, `slices/operation.ts` | Section 7. The end of an approval ends no update. That the approval respects `visible` was built in slice 3 |
| `engine/core/session/effects/versions.ts` | New. Start; discard, which ends the draft's findings with their files; a version's file; and showing it |
| `engine/core/session/effects/standIns.ts` | Gives stand-ins to one document's values |
| `engine/core/session/effects/remove.ts` | Deletes the versions and keeps the last number |
| `engine/core/session/effects/detect.ts`, `engine/model/detection.ts` | A draft's `runs`: which stages ran, and the pages not searched |
| `engine/model/findingMarks.ts`, `engine/core/session/facade.ts` | Each mark made from now on gets its `source`. Closing the project waits for an approval's files, or cancels one whose dialog waits |
| `engine/core/session/gate.ts`, `changes.ts`, `selectors.ts`, `slices/output.ts`, `engine/api/*.ts` | The hold; `approved`; a run started by the user makes a draft, and is refused in Approved, as Accept is; the commands and state. That an unticked place of `visible` is never spread to was built in slice 3 |
| `engine/core/createEngine.ts`, `engine/host-browser/createBrowserEngine.ts`, `app/App.tsx`, `deploy/release` | The build's name. `deploy/release` hands its commit id to the build as `VITE_BUILD`; without it, "development" |
| `app/tourSteps.ts` | The last step, as section 11 says |
| `app/ApproveDialog.tsx`, `app/VersionsMenu.tsx`, `app/TopBar.tsx`, `app/DownloadWarning.tsx`, `app/RemoveDocumentDialog.tsx`, `app/download.ts`, `app/useCleanedView.ts`, `app/errors.ts` | The dialog, with its counts, "Making the file…" and the warnings. The menu of versions in the top bar, with their dates and sizes, is new, and shows for a document that can't be opened. New version, Discard draft, a version's Download always on, as a menu of its redacted file, its pseudonymised one, or both in a .zip, how many versions a removal deletes, and the kept file on show. The controls an approved document can't use are not shown |
| `app/PhaseBand.tsx`, `app/BandActions.tsx`, `app/ProjectView.tsx` | New. The band of section 2, with its main button, a later draft's "Download version 1" and its "⋯" menu |

**Tests.** New: `versions.spec.ts`: CUJs 6, 7 and 9, a second version with a mark removed; a store that fails
at each write of section 7, step 6; Cancel before and after the check; another document opened meanwhile; an
approval whose check warns; a kept file changed on disk; a document removed and added again; a copy and an
import that carry versions; a new colour; version 1's hash after version 2 and after an update; a version
downloaded with its original gone; an update during a second draft, then Discard; Hide, the mark removed and
the draft discarded, with the gate back; a run on another document that ends while the dialog is open; an
update needed during the hold; Cancel while the record is being written; the preview after a cancelled
approval. The redacted file of both versions, and a pseudonymised file made after a change of reader tag, are
judged by the outside checker. `earlier-release.spec.ts`: a project taken there and back, both notices,
findings open in both; findings closed or ticked with no other change, and a rename from the home page, then
opened again; a move before and after taking over; a record that slice 3 would write. A file with every later
field filled is read, written and compared. `engine/model/versions.test.ts`; format 4 in
`engine/core/formats/project.test.ts`. **Existing:** the helpers in `tests/e2e/app.ts` that approve and that
read `project.json`, through which most specs change, and `goldenSession.ts`; the specs that name
`project.json` (`anchoring`, `approval`, `auto-review`, `auto-stored`, `folder`, `golden`, `projects`,
`pseudonymise`, `saving`, `spreading`, `stand-ins`, `top-bar`, `account-paid`, `account-sign-in`); those that
approve and then mark; those that name the findings folder: the helpers `auto.ts` and `fakes.ts`, `auto-edit`
and `remove`; `golden.spec.ts` must hide each file's hash; the tests in `engine/core/session/` that set
`review` or `download`, or make writes to `/project.json` fail.

### Slice 3. Only here

| File | What changes, and why |
|---|---|
| `engine/model/places.ts` | New. Rules 1, 3, 4, 5, 6 and 8 of section 3, as pure functions over `marks` and `visible`: ticking and unticking places, a row's reach, a new mark by a type's name or by "Only here", and "Partly hidden by". Marks and visible places share one run of ids |
| `engine/model/marks.ts`, `engine/model/spread.ts` | `markedText` and `coveredBox` move to `marks.ts`. The approval respects `visible`, and an unticked place of `visible` is never spread to: a place left visible holds back its own value, so neither a new mark's spread nor an approval hides it; the type's name and "Hide all" still do. A spread within the document adds its places hidden, or for "Only here" left visible. A place an approval adds joins ticked only when its value has a ticked place and reaches every place, and left visible where a visible place of its value was lost. Approving completes and spreads only the values whose rows reach every place, passing over places left visible; a row that reaches only here does not join `project.hidden`, and leaves it if it was there; its marks stay. `otherPlaces` answers the picker |
| `engine/model/proposals.ts` | Hide's ids follow on from the visible places; `keepPlaces` makes Keep visible's places |
| `engine/model/resolver.ts`, `engine/core/session/effects/findings.ts` | Leaves out a place that `visible` has for its value. Accept's ids follow on from the visible places. A row reaches only here while every place of it does, so Accept's marks, which reach every place, make it reach every place again |
| `engine/core/session/effects/spreadHere.ts` | The other places join ticked or unticked, by the reach. Also answers the picker's question |
| `engine/core/session/slices/marks.ts`, `slices/index.ts`, `changes.ts`, `facade.ts`, `selectors.ts`, `engine/api/*.ts` | The commands, through the gate's `mark` and `add`, so an approved document takes none. Each undo step holds `visible` beside the marks. Removing a row no longer adds its key to `shown` |
| `engine/core/session/effects/proposals.ts` | "Keep visible" makes unticked places, and adds no key to `shown` |
| `engine/core/session/effects/reprepare.ts`, `selectors.ts` | A lost visible place is listed as lost, and blocks nothing |
| `app/TypePicker.tsx`, `app/PageList.tsx`, `app/useMarks.ts`, `app/Workspace.tsx` | "Hide where?", Shift+Enter and "Already hidden.". Retyping and Mark all use the picker without them |
| `app/MarksPanel.tsx`, `app/PlaceTicks.tsx`, `app/surroundings.ts`, `app/SwitchTrack.tsx` (new), `app/Menu.tsx`, `app/InfoHint.tsx`, `app/PageView.tsx`, `app/PlaceCross.tsx`, `app/undoSteps.ts` | A box for the row. "1 of 4 places" opens the list of places, each with a box and the words around it. "‹ 2 / 4 ›" at the line's end goes through them. The ⋯ menu has Spread, a switch with an "i" that says what it does, Change type and Remove. "Not spread", "Partly hidden by". Hidden places solid, visible ones with a thin outline. An approved document shows no boxes, menu or crosses |
| `app/ProposalGate.tsx` | Keep visible beside Hide for a value partly hidden here |

**Tests.** New: `only-here.spec.ts`: CUJ 2, by mouse and keyboard, for text and for a box on an image; a value
hidden in version 1 and made "Only here" in version 2; "Only here" on a value already listed and on a place
already hidden; two values that overlap; undo and the page's crosses; Keep visible at the gate; a lost place
and an update. Each file is judged by the outside checker. **Existing:** `marking`, `page-clicks`,
`panel-tabs`, `mark-in-review`, `auto-review`, `history`, `proposals`, `spreading`, `versions`, `golden`, where
the page's cross removed a value, Keep visible added a key to `shown`, or a removed row kept its value visible.

### Slice 4. More places

| File | What changes, and why |
|---|---|
| `engine/model/settle.ts` | New, in place of `findingMarks.ts`. Section 6. Used by Accept and by an update |
| `engine/model/resolver.ts`, `findings.ts` | Each finding's more places and every place's tick; the parts of a merged place; a row that stays for its other places |
| `engine/model/match.ts`, `pageText.ts`, `edges.ts` | `placesFinder`: a document searched one value at a time, each page read once. The two forms of a page's characters, the detection worker's and the approval's search's, moved here from the Session's effects |
| `engine/model/places.ts`, `spread.ts` | `joinUnticked`, rule 10 of section 3, which the approval follows too |
| `engine/core/session/effects/findings.ts`, `detect.ts` | `setPlaces`; the search, over the page texts a run or an opened review already has; Accept through `settle` |
| `engine/core/session/slices/marks.ts`, `slices/index.ts`, `changes.ts`, `facade.ts`, `engine/api/facade.ts`, `state.ts` | An Accept that carries visible places, and its one step of undo; the command and its step |
| `engine/core/stored/projects.ts` | Taking a project over to another reader tag settles the findings on the older stored text, with no worker, so a rename or an archive from the home page does it too. `effects/reprepare.ts` needs no change |
| `app/FindingRow.tsx`, `FindingPlaces.tsx`, `foundPlaces.ts`, `TickBox.tsx`, `PlaceTicks.tsx`, `FindingsPanel.tsx`, `useFindings.ts` | "9 more places" and its tick, the list of places, a dash where some are ticked. The arrows "‹ 2 / 4 ›" of the marks' rows, here and in `ProposalGate.tsx` |
| `app/FoundValues.tsx`, `pageTargets.ts`, `usePointerMarking.ts` | Every place on the page, the unticked ones thinly with a tick. A drag that starts on one Auto did not find still selects text, so a word can be marked by hand |
| `app/ConfirmFindingsDialog.tsx`, `UndoFindingsDialog.tsx`, `errors.ts`, `undoSteps.ts` | The words: "3 unticked values stay readable.", "Everything Auto found is already in Marks." |

**Tests.** New: `more-places.spec.ts`: CUJ 3; CUJ 8, with one value read otherwise in the older text; one
place unticked alone; the row's box and the box for all; a place the model finds after it was unticked; a hand
mark and a merge over the found place; a value shortened by its edge; the gate; the undo of an Accept with
nothing ticked; a model stage cut off by an update; a format 3 project from another reader; an approved
document with findings left behind. Each file is judged by the outside checker. `engine/model/settle.test.ts`.
**Existing:** the specs that read `rejected`, or count marks after an Accept: `auto-review`, `auto-stored`,
`model-review`, `model-stored`, `model-undo`, `mark-in-review`, `merge-findings`, `panel-tabs`; those that
expect an unticked value to leave the page: `page-clicks`, `review-undo`; `place-steps`, `auto-edit`; and
`proposals`, where Accept no longer hides 1 of 2 places.

### Slice 5. One confirmation

| File | What changes, and why |
|---|---|
| `engine/core/session/settled.ts` | New. A document as its open findings would settle now, worked out once for each change, and the same on page texts just read. The gate, the band, the preview, the approval and a new run all ask it |
| `engine/model/settle.ts`, `marks.ts` | Fast enough to run at every tick: about 50 ms for 2,000 values, where it took 30 seconds. Its callers may hand it the finder of values they keep |
| `engine/model/findings.ts`, `resolver.ts`, `slices/findings.ts` | One tick for a place that two rows share, once a moved edge makes them one value (a fix of slice 4). Each review keeps the page texts its findings stand in |
| `engine/core/session/effects/findings.ts`, `detect.ts` | `confirm` and `close` go. A new run settles and saves first (section 6), and deletes the hits files too. What no longer reads is dropped. A stored review that can't be read says so. An approved document opens none. A run saves the draft it starts (a fix of slice 4) |
| `engine/core/session/effects/plan.ts`, `apply.ts` | The plan and the preview start from the settled findings, and so do the preview's stand-ins. The other documents an approval counts are judged on theirs |
| `engine/core/session/effects/proposals.ts`, `selectors.ts`, `gate.ts` | Proposals and lost marks judged on what the document would settle to. Only a run going refuses an approval or another run. Undo's limit holds only during a run. Removing a document no longer waits for its findings |
| `engine/core/session/changes.ts`, `slices/marks.ts`, `index.ts`, `operation.ts`, `detection.ts`, `output.ts` | `findingsSettled` in place of the three records of an Accept: no step of undo, and it ends the document's. An approval ends the findings. The preview's own count of what the findings changed |
| `engine/core/stored/findings.ts`, `modelFindings.ts` | Whether a stored review can't be read |
| `engine/api/facade.ts`, `state.ts`, `errors.ts` | The commands, the codes and the undo step of an Accept go; `toApprove` and `writtenMarks` |
| `app/FindingsPanel.tsx`, `useFindings.ts`, `Workspace.tsx`, `ProjectView.tsx`, `AutoControls.tsx`, `undoSteps.ts`, `useMessages.ts` | No Accept or Close. Run Auto with findings open. The empty tab goes |
| `app/PhaseBand.tsx`, `Explorer.tsx`, `errors.ts`, `RunNotices.tsx` | The band's count, no "Findings to review", and the words of Undo's limit and of a review that can't be read |
| `app/tourSteps.ts`, `Tour.tsx`, `App.tsx` | Nine steps, and the wait for the run to end |
| `app/ConfirmFindingsDialog.tsx`, `CloseFindingsDialog.tsx`, `UndoFindingsDialog.tsx`, `useNotAccepted.ts` | Go, with what they were for |

**Labelling mode** reads marks only: a found value gets a link id after Approve and New version.

**Tests.** New: `one-confirmation.spec.ts`: CUJs 1, 4 and 10; a second run that finds less, is stopped, fails and
is reloaded, and one that can't save; Cancel after ticks, an edge and a merge were changed; a value hidden
elsewhere, found here ticked and unticked; a preview with ticked findings, in both modes, checked on the page,
and one made while Auto runs; a lost mark a finding marks again; findings that don't read; a stored review that
can't be read; Discard with findings open. The approved redacted file and the version's pseudonymised file are
judged by the outside checker. No preview is ever downloaded. **Existing:** every spec that pressed Accept or
Close, most through the helper `auto.ts`, which has `runAuto` and `settle` in its place: `auto-*`, `model-*`,
`mark-in-review`, `more-places`, `merge-findings`, `review-undo`, `panel-tabs`, `page-clicks`, `place-steps`,
`only-here`, `proposals`, `remove`, `images`, `mixed-page`, `reading-auto`, `search`, `cleaned-view`,
`earlier-release`, `phase-band`, `tour` and `review-cost`; and `engine/core/session/facade.test.ts` and
`output.test.ts`.

### Slice 6. One panel and the phases

| File | What changes, and why |
|---|---|
| `engine/model/project.ts`, `kinds.ts`, `engine/core/formats/project.ts` | `choicesOf`, the four levels of what Auto looks for; the project's `model`, the settings' `profile` and a draft's `skipped`, stored so that earlier releases drop them |
| `engine/model/findings.ts`, `resolver.ts`, `settle.ts`, `places.ts` | A finding's Spread switched off, and how it settles; `rowSource`, which keeps a row in its section |
| `engine/core/session/effects/rows.ts` | New. The commands on a whole row, and Skip |
| `engine/core/session/effects/record.ts` | `profile.ts`, renamed: saving the choices, and the project's name |
| `engine/core/session/effects/findings.ts`, `detect.ts`, `facade.ts`, `gate.ts`, `selectors.ts`, `changes.ts`, `slices/*.ts`, `engine/api/*.ts` | The findings' half of a row's change, and undo of both halves together; a removed row not found again in the run going; a run's choices, and the model's state judged by them |
| `engine/core/createEngine.ts`, `model-store/slice.ts` | The model's download starts by itself for the open project's own choice too |
| `app/ReviewPanel.tsx`, `app/ReviewSection.tsx`, `app/ReviewRow.tsx`, `app/useReview.ts` | New. One row for each value from marks, visible places and findings; the sections; the line at the top. They take over the groups by type, the merge bar, the run's notices, the gate, lost marks, retyping, the place steps and the link field for labelling. "Stays in this document" on a box stays |
| `app/MarksPanel.tsx`, `app/FindingsPanel.tsx`, `app/FindingRow.tsx`, `app/FindingPlaces.tsx`, `app/PanelTabs.tsx`, `app/usePanelTab.ts`, `app/NewMarks.tsx`, `app/Patterns.tsx` | Go. The strip that stepped through marks an earlier build's approval brought goes too: their rows say "From another document" |
| `app/AutoChoices.tsx` | New. The button, the card, and the same boxes in Settings |
| `app/TopBar.tsx`, `app/AutoControls.tsx`, `app/BandActions.tsx`, `app/PhaseBand.tsx`, `app/SettingsPanel.tsx`, `app/Explorer.tsx`, `app/VersionsMenu.tsx` | The bar and the band of each phase; the document list at Auto |
| `app/Workspace.tsx`, `app/ProjectView.tsx`, `app/PageList.tsx`, `app/PageView.tsx`, `app/FoundValues.tsx`, `app/usePointerMarking.ts`, `app/useFindings.ts`, `app/useMarks.ts`, `app/undoSteps.ts` | One panel. A cross acts on every place of its value, as section 3, rule 6 says |
| `app/tourSteps.ts` | The new order |

**Tests.** New: `review-list.spec.ts`: one main button in each phase; Skip and the first mark; the levels of
choices, with a project from before this slice; a run once from the open card; "New" in a second version and
not in a first; Remove during a run, undone, and found again; the gate at the end of a run; the approved list.
In `earlier-release.spec.ts`, a project and settings of this build, whose every other field the released build knows.
`panel-tabs.spec.ts` goes. **Existing:** `tests/e2e/app.ts` and `auto.ts`, whose helpers find the one panel, and
press Skip where a test approves, switches the output or previews a document at Auto; the specs that named
either panel, a tab, or a patterns popover.

### Slice 7. Merge across sections, and rows that split

| File | What changes, and why |
|---|---|
| `engine/model/rows.ts` | New. Which row a place is in, which places a longer one covers, and the rows a document hides |
| `engine/model/rowEdges.ts` | New, in place of `markEdges.ts`: a moved edge, and the places that follow, split off, join and go |
| `engine/model/merges.ts` | What picked places allow, the two merges, Split, and what a merged value is called |
| `engine/model/settle.ts`, `resolver.ts`, `findings.ts` | One row settled alone; `moves` and `joins` read only to be settled; a place inside a longer one is `rows.ts`'s to leave out |
| `engine/model/spread.ts`, `proposals.ts`, `versions.ts`, `stretches.ts` | What an approval completes, proposes and counts; the one question; the stand-in. The part of `spread.ts` that followed a moved mark goes |
| `engine/model/project.ts`, `marks.ts`, `engine/core/formats/project.ts`, `versions.ts` | `merge`, `edged`, `asks` |
| `engine/core/session/effects/shape.ts` | New, in place of `markEdges.ts`: the three commands |
| `engine/core/session/effects/findings.ts`, `rows.ts`, `spreadHere.ts`, `slices/*.ts`, `changes.ts`, `selectors.ts`, `facade.ts`, `engine/api/*.ts` | A row named by all its values; the findings' half of a step; `findings.setEdges` and `merge` go |
| `app/MergeCard.tsx`, `app/useMerging.ts`, `app/liveEdge.ts` | New. The card, the picks, and a row's text while an edge moves |
| `app/useReview.ts`, `ReviewPanel.tsx`, `ReviewRow.tsx`, `PageList.tsx`, `PageView.tsx`, `EdgeHandles.tsx`, `FoundValues.tsx`, `ProposalGate.tsx`, `useFindings.ts`, `undoSteps.ts` | One row for a merged value, its handles at every place, the gate's stacked names. The merge bar goes |

**Tests.** `merge-findings.spec.ts` grows: both kinds of merge over the three sections; values on two pages; the
owner's example for each pair of places; Split after a reload, an approval and an update; the gate with all and
with one of the values; Pseudonymise and Restore. New: `row-split.spec.ts`, by mouse and key, with the two faults left in
slice 6; it takes over `auto-moves.spec.ts`. `earlier-release.spec.ts`: a project of this build. Judged by the outside checker.

### Slice 8. The cross removes a value, and one value in several spellings

| File | What changes, and why |
|---|---|
| `engine/model/removals.ts` | New. What a removed place is, taking a row out and back, what a run and a mark by hand give back, and whether a removal answers the gate |
| `engine/model/oneValues.ts` | New. The list of one value merges: what they join, their type, main spelling and stand-in, and what is left of one as rows change |
| `engine/model/spellings.ts` | New. Which texts read alike, the main spelling and the types offered |
| `engine/model/marks.ts`, `places.ts`, `rowEdges.ts`, `merges.ts`, `settle.ts`, `spread.ts`, `resolver.ts`, `proposals.ts`, `project.ts`, `versions.ts`, `stretches.ts` | `removed` and `plain`; every rule on rows leaves removed places out; the gate's question for several spellings; the stand-in of the main one |
| `engine/core/formats/project.ts`, `versions.ts`, `engine/core/stored/projects.ts` | `oneValues`, `removed`, `plain`, each a field that earlier releases drop |
| `engine/core/session/effects/removals.ts`, `shaping.ts` | New. The three commands on removals; and what they share with merges and edges: a row settled, its places in the text, one step |
| `engine/core/session/effects/shape.ts`, `rows.ts`, `findings.ts`, `proposals.ts`, `plan.ts`, `apply.ts`, `standIns.ts`, `versions.ts`, `slices/*.ts`, `changes.ts`, `selectors.ts`, `facade.ts`, `engine/api/*.ts` | The new merge; a command on one row reaches all of its merge; a run that gives removals back |
| `app/PlaceCross.tsx`, `pageTargets.ts`, `PageView.tsx`, `FoundValues.tsx`, `usePointerMarking.ts` | The cross, and beside it the tick of an unticked place |
| `app/useMessages.ts`, `Notifications.tsx`, `ProjectView.tsx`, `ReviewPanel.tsx` | The message with Undo and Only here, and "Removed" at the end of the list |
| `app/useMerging.ts`, `MergeCard.tsx`, `InfoHint.tsx`, `ReviewRow.tsx`, `PlaceTicks.tsx`, `Menu.tsx`, `useReview.ts`, `undoSteps.ts`, `marks.ts` | The three ways, what the pill's button does, the row's "also" line and its main spelling |
| `app/ProposalGate.tsx`, `StandInsTab.tsx` | One question for several spellings; "One value merge" and the spellings of a merge in the tab |

**Tests.** New: `removals.spec.ts` and `one-value-merge.spec.ts`, in both modes, judged by the outside checker, the second with a
restored text, over `spelled-form.pdf` and `spelled-letter.pdf`; `spellings.test.ts`; the session's commands in `facade.test.ts`.
Grown: `page-clicks.spec.ts`, `mark-in-review.spec.ts`, `merge-findings.spec.ts`, `review-list.spec.ts`,
`earlier-release.spec.ts`. That no place left readable is without a row or a removal, and that each file hides what the list
says, was checked with random steps through the real Session before the merge (the pull request says over how many).

### Later: the report

Dropped for now by the owner (27 December 2026), with no number.

| File | What changes, and why |
|---|---|
| `engine/model/report.ts` | New. The page's text from a version's facts. It takes no value, file name or hash of an original, so none can be put in |
| `engine/core/session/effects/versions.ts`, `facade.ts`, `engine/api/*.ts` | `versions.report` |
| `app/ReportDialog.tsx`, `app/TopBar.tsx`, `app/download.ts` | The finished report on show, the reference, and Save |

**Tests.** New: `report.spec.ts`: the text searched for every marked value, the file name, the original's
hash, the account's address and a custom type's name; each hash against its file, the pseudonymised one too;
pages not read with OCR off; a run in version 1 named in version 2's; the page asks the network for nothing; a
reference that holds HTML shows as text.

### Slice 9. The tour

| File | What changes, and why |
|---|---|
| `app/tourSteps.ts`, `app/Tour.tsx`, `app/App.tsx` | The nine steps; each repeats until Next, with Pause; two demo files |
| `engine/core/detect-client/demoModel.ts`, `engine/core/library/effects/*.ts`, `engine/api/facade.ts` | The demo project's Session finds its addresses with a model of its own ([walkthrough.md](./walkthrough.md), section 8) |
| `tests/oracle/make_fixtures.py`, `app/public/` | The letter with a line of boxes, and the invoice |

**Tests.** `tour.spec.ts`: walkthrough.md, section 9.

### Verification Plan

*   **For each slice:** `pnpm test`, which runs the typecheck, the module boundaries, the unit and browser
    tests, the outside checker's tests and `fallow audit`. The lists of existing specs were made by reading,
    so each run has the last word.
*   **Before the release with slice 2:** a project is opened by the new build, by the release before it, and
    by the new build again. The time and disk space of an approval are measured on a long text document and a
    large scan, and given to the owner.
*   **Before slice 6 merges:** the owner takes a long document through two versions by hand.

### Changes for the owner to make elsewhere

The PRD (goal 4, SET-2, SET-6, REV-4, REV-7, REV-9, RED-4, RED-5, AUD-1), the HLD (working sets, D11, what an
export keeps) and the Implementation Plan's phase 2 describe today's behaviour.

## Order of decisions

Decided by the owner in the brainstorm of 24 and 25 December 2026:

| Point | Choice |
|---|---|
| Phases | Auto, which can be skipped; Review; Approved |
| The list | Three sections: Pattern, Model, Manual. New items flagged and first in each |
| Versions | An old one gives back the exact file. A new one starts from the last. Old projects are approved once more, and their file is never written over |
| Spreading by hand | The default. "Only here" is the second choice, in the same picker, and never spreads |
| Other documents | Proposals at a gate, not marks. Each document is answered on its own |
| Merging | Across all sections, hand marks included |
| The report | The user's own record, one kind, always safe to send. A web page, not a PDF |
| After the review | Every place in the list, ticked or not. A second run settles the first. A notice in place of the question about earlier releases. One tick for more places. No gate in the Auto phase. No deleting of one version's files. Proposals built first |
| After the prototype of slice 1 (25 December 2026) | Fewer words. The gate says "These values are hidden in other documents", and neither it nor a row says which document. Arrows step through every proposed place. The approval dialog says "2 other documents will need checking." The message after an approval is "Lease.pdf is approved." A document not approved can't be downloaded while it shows an unanswered value, or while it is searched; an approved one always downloads, after one line. A version's Download is always available. The home page is option C, one page from start to end: "Add documents", "Review what to hide", "Approve and download", folded under "How it works" once there are projects; "Change it later" waits for slice 2 |
| After the owner tried slice 1 (25 December 2026) | The Marks panel loses its views, "This document", "Whole project" and "New", with nothing in their place. Each row of the gate has its own arrows through its places, in place of one set for the gate. The page outlines every proposed place, the one stepped to stronger. Hide and Keep visible side by side, alike in outline, Hide filled. The gate's values under a heading per type. An accent bar down its left edge, chosen from four drawings, sets the gate apart; the place counts keep their room so the arrows stay put |

| After the owner tried slice 2 (25 December 2026) | A version's pseudonymised file is made the first time it is shown or downloaded. Download is a menu of Redacted, Pseudonymised and Both (.zip), never following the switch. A later draft's band has Discard draft beside Approve. No "Replaced by version 2". No remove crosses in Approved, and its marks panel's type and places are plain readable text. Thick step lines in the done colour. The Stand-ins and Restore tabs keep the band's height with their own line. The stand-in helper shows in Approved. No preview download anywhere. Gate answers alone leave a new document at Auto |
| After the owner tried slice 3 (25 December 2026) | In the picker one pill, "All 4 places" or "Only this", under "Hide where?", with the types under "Mark type?", in place of "Only here" on every row. A cross on the page unticks every place of its value again. In the panel, no "hidden" or "visible" beside each place, no "Hidden only here." and no "Hide all 4"; the places open as a list with the words around each, and "‹ 2 / 4 ›" goes through them, always in one spot. "Spread", a switch in the ⋯ menu, in place of "Only the ticked places" and "Hide every place"; its "i" reads "On: Hides everywhere in this document, and spreads to other documents. Off: Hides only the ticked places in this document, doesn't spread to other documents." A crossed-out signal marks a row that isn't spread. Remove is in the ⋯ menu, with a cross. A row keeps its place as it is unticked |
| After the prototype of slice 2 (25 December 2026) | The approval dialog counts and lists nothing: "3 newly hidden, 1 no longer hidden", "3 values hidden" for a first version, "Nothing has changed." A control the document's phase can't use is not shown; one only off for the moment stays greyed with its reason. No "Your draft hides more" label. The versions are a menu in the top bar. The phase band comes with slice 2, not slice 6. A later draft keeps its version's Download beside Approve, and a "⋯" menu with the preview's download and Discard draft. An approved document's Download is always on, with slice 1's line while values wait |

| After the review of slice 4 (26 December 2026) | One list of unticked places in place of a flag for "more places". The engine searches, not the PDF worker. A row stays while any place of its value is left. A place that joins later joins unticked where its more places are. An unticked finding settles as found, a merge as its parts. Unticking does not answer the gate. An Accept is one step of undo, and its undo takes back what was left visible too. A finding's other places can be unticked one by one now, not only from slice 6 |

| After the owner tried slice 5 (26 December 2026) | Keep visible makes no row, and Auto does not offer the value again. Before, it made a row with every place unticked. "Everything Auto found is already in Marks." became "Auto found nothing new.", as a value kept visible is not in Marks |
| After the owner tried slice 5 (26 December 2026) | Remove under Marks takes a value Auto found away too, until the next run. Before, it came back as a finding, ticked if it had been, and the Findings tab came to the front |
| After the review of slice 5 (26 December 2026) | The gate knows about findings: a ticked one answers, an unticked one does not. A second run settles, saves, deletes and starts, in that order. Cancel in the approval's dialog changes nothing. The preview has a count of its own and can be used while Auto runs. An empty Findings tab goes away. The box above the list is how the user says "none of what Auto found". A lost mark whose text a ticked finding marks again holds nothing back. A notice for dropped findings names no value |

| After the prototype of slice 6 (26 December 2026) | One panel, "Values". The line at the top of the list as it scrolls. "New" on the row, which leads its type and its section, and no group. Why Auto found a value on the selected row only. Remove in every row's menu. The approved list by type alone. The band's buttons right after the steps, and "Run Auto" until Auto has run. The gate as a first run ends. One button and one card for what Auto looks for, kept at four levels |
| After the owner tried slice 6 (26 December 2026) | The type shows on a tag over a found value too, as over a mark. Clicking a value on an approved document's page selects its row. Approve is green. A finished step is filled green with a white tick, and the current one is a dot in a ring on yellow, also at Auto. Part of a word selected by hand spreads inside words at the end cut there. A value kept visible is listed by the next run, unticked. Manual is the first section of the list. Download on an approved document and "Save for this project" are Approve's green. The other dark buttons and Hide are blue, chosen from three options in the prototype (27 December 2026); one that deletes, Discard draft or Remove, is red, which the owner was told and did not object to. The top bar's button for what Auto looks for reads "Auto settings", with what is chosen on hover. A place wholly inside a longer value of its type is the longer one's. Every place has edge handles, and an edge taken too far at one place leaves the others hidden. A row counts all its places, "9 not found by Auto" among them (section 3). Marks in review are outlined as found values are, and have edge handles, also those of an earlier version. Merging marks with found values stays in slice 7 |
| Settled with slice 6, by its planning session, for the owner to object to | The gate comes into view unless the user types or drags. "14 values, 3 new". "Auto skipped". No "to check" at Auto. The cross on every place. "New" only for what a run found. A row keeps its section. One red for every box. One line at 1280 pixels |

| After the prototype of slice 7 (27 December 2026) | Any values merge, of any section, by hand or found. "Merge with…" in a row's menu, or Cmd-click, picks the first, and plain clicks the others; no button on the page. A card shows a picture of each result, and a click on one merges: with the text between, or only the values, with no choice where there is nothing between. The text between is hidden wherever the same whole text stands; values elsewhere keep their rows. Only the values: one row over every place of each, its names one under the other. The merged row takes the first value's type and section, and Split is in its menu. One stand-in at each value of a merge, one for two side by side; Restore puts the whole there. Another document is asked once about all the values. "Edges moved in 1 of 3 places" goes: a row splits, or joins, so that each says what it hides, on letting go, or half a second after the last arrow press |
| Settled with slice 7, by its planning session, for the owner to object to | Punctuation at a value's ends splits no row. An edge dragged too far and corrected takes along the places split off on the way, until their row is ticked or retyped. Ticks go with their places. The approval dialog counts text newly hidden or no longer hidden, not rows. The card's picture shows the exact stretch; a value picked in the list stands for the place last gone to in its row, else its first. A merged value gets a stand-in of its own, its parts' never change, and it restores to its values in page order with a space between. A merge, a Split and a row split are each one step of undo. A drawn box can't be merged. Not built: stand-ins with letters (PERSON_1A), and taking one place out of a merge |
| Settled while slice 7 was built, for the owner to object to | An unticked place of the selected row has edge handles too. A found row whose edge moved or that was merged as only the values loses its reason and its line "9 not found by Auto". A row left behind lists the places inside the longer text once that is unticked. A value marked by hand again in another type changes the type of its row. Arrow keys stop at a full stop, and pass spaces and dashes. Split of a merge of merges gives every value back. |

| After slice 7 merged (27 December 2026) | A value picked to merge in the list shows which of its places it stands for, on its page and in its row, and the row's arrows move the pick |
| After the prototype of slice 8 (27 December 2026) | The cross removes the value at every place, found or marked by hand, and its row goes; the row's box still unticks. The next run offers it again, unticked. No Remove on the pill. The three merges are named Fill merge, Concatenate merge and One value merge everywhere, each with a picture and an "i"; a row never suggests one. A One value merge takes every place, and shows them all as picked. The way last pointed at in the card stays chosen while picks move, and names the pill's button |
| Settled with slice 8, by its planning session, for the owner to object to | A removal answers another document's question about that value, as Keep visible does. Which values read alike (section 5). The card says "all 4 places". No link in the table of stand-ins for a One value merge |
| Settled while slice 8 was built, for the owner to object to | A spelling that stands in another document as a row of its own keeps its own stand-in there (changed on 1 January 2027, [merge-across-files.md](./merge-across-files.md)). A merge whose removed text gets a row again comes back whole, unticked. A value kept removed from an earlier version is not "New" when a run offers it again. The removal's message has no "Only here" for a merged row, shows for nine seconds, and goes with the next step. A box's cross says "Removed a box" |
| After the owner tried slice 7 (27 December 2026) | Only the values takes the places picked, not every place of each value, so that one last name can be in two people's rows, as a tax form needs. A merged row reads as one line and spreads as one item, its whole text, never one of its values. A pill at the foot of the pages in place of the card. Queueing Auto runs on several documents is work of its own |

The rest is proposed with this document. In this rewrite, "More places" was moved before "One confirmation":
once Accept is gone, a user must be able to untick what an approval would add.

--------------------------------------------------------------------------------

*Drafted with EGM*
