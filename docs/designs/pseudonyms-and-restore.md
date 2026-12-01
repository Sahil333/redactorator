# Pseudonyms and restore: the design of Phase 5

*   **Author:** Sahil Chaddha
*   **Status:** Proposed
*   **Date:** 2026-12-01

This design is drafted from `concepts_brief.md`, the record of the Phase 5
brainstorm. The brief went through one review by seven reviewers
(`goldfish_brainstorm_findings.md`) and one spike
(`docs/designs/pdf-restore-reflow-spike.md` on the branch
`claude/pdf-restore-reflow-spike-a7db58`). "The author" is the one person
who owns this product.

--------------------------------------------------------------------------------

## Overview

Redactorator runs in the browser and removes personal data from documents.
Today it has one output: a redacted PDF, in which each marked value is
deleted and a box is drawn in its place.

Phase 5 adds a second output and the way back from it.

*   **A pseudonymised PDF.** Each marked value is replaced by a numbered
    stand-in such as `PERSON_1`. The user gives this file to an AI tool
    such as Claude or ChatGPT.
*   **A table of stand-ins**, kept with the project. It records which
    stand-in stands for which value, in every document of the project.
*   **Restore.** The user brings the AI's reply back, as pasted text, a
    text file or a PDF. The app puts the real values back in place of the
    stand-ins and shows the result.

The user chooses the output with a switch in the top bar, Redact or
Pseudonymise. Marking, Auto mode, approval and spreading stay as they are.
The redacted output does not change.

The reader of a pseudonymised file is an AI tool. People may read it too,
but how it looks to a person is not a goal of this phase.

The author expects no outside users before the MVP. Phase 6 will add models
that find names and link different spellings of one person. The data built
here has to carry that without changing shape.

## Terms

*   **Stand-in:** the text the app writes in place of a marked value. The
    PRD calls it a surrogate.
*   **Value:** a marked piece of text. Two values are the same when they
    are equal after the app normalises case, spacing and number grouping.
*   **Place:** one spot where a value occurs in one document.
*   **Mode:** Redact or Pseudonymise, the two positions of the switch.
*   **Pseudonymise:** write a file in which each marked value is replaced
    by its stand-in.
*   **Restore:** put the real values back in a reply that holds stand-ins.
*   **Entry:** one row of the table of stand-ins: a type, a stand-in and
    one or more spellings.
*   **In use:** a stand-in is in use while a mark or a stretch that
    produces it exists somewhere in the project.
*   **Stretch:** the joined range of text marks that overlap on a page.
*   **The OCR case:** a scanned page whose text layer lies over a picture
    of the same words.
*   **The app's own check:** the check in `engine/pdf/write/check.ts` that
    runs on every download.
*   **The outside checker:** the program in `tests/oracle/` that judges
    output files in tests and shares no code with the app.

## The Problem

A redacted file is of little use to an AI tool. Every person is the same
black box, so the AI cannot tell the tenant from the landlord, and its
answer cannot be tied back to the people in the file. The user this
product is built for first, a lawyer or accountant who asks an AI about a
case file, needs three things a redacted file cannot give:

1.  The AI can tell the parties apart and follow each one through the
    file, and through every other file of the same matter.
2.  The real values never reach the AI.
3.  The answer comes back with the real names in it.

Five things make this hard in this app.

*   **A PDF has no reflow.** Every run of text sits at fixed coordinates.
    A stand-in is almost never as wide as the value it replaces, and a
    real value is often several times as wide as its stand-in.
*   **An AI chat outlives the marks.** The user keeps working in the
    project after a download: a mark is removed, a type is changed, another
    document is approved. A reply that arrives later still holds the
    stand-ins of the earlier file.
*   **One person is written in several ways.** "Jane Roe" and "J. Roe" are
    two values. Until models link them in Phase 6, names are marked by
    hand.
*   **AI tools change what they are given.** A stand-in comes back in
    another case, in brackets, in bold, with an escaped underscore, with a
    possessive, or broken over two lines.
*   **The write path is guarded.** The app's own check assumes a box
    over every removed value and refuses a file that has letters where a
    box should be. Any change to how a file is written needs a leak
    fixture that the outside checker judges.

## Goals

Each goal is a statement a test can show to be true or false.

*   **G1. Two outputs from one set of marks.** A marked PDF downloads in
    both modes. One document can be downloaded both ways.
*   **G2. Nothing marked is left.** In a pseudonymised PDF the outside
    checker finds every marked value gone from the text, and finds each
    stand-in as text at the place of its value. The hidden content that
    Redact removes is removed here too. The leak suite passes in both
    modes.
*   **G3. One stand-in per value and type, across the project.** The same
    value with the same type gets the same stand-in in every document.
*   **G4. A reply as text restores exactly.** A pasted reply or a `.txt`
    or `.md` file restores when stand-ins come back with changed case,
    brackets, quotes, emphasis, a possessive, an escaped underscore or a
    line break inside it, except a break between two digits.
    `PERSON_1` is never matched inside `PERSON_10`.
    Text shaped like a stand-in that the project did not give is left as
    it is.
*   **G5. A reply as a PDF restores.** In a PDF the AI made, every intact
    stand-in is replaced by its value. The values read back in two
    readers that share no code with the app. Nothing else on the page
    moves.
*   **G6. An old reply still restores.** A stand-in that has gone out of
    use still restores to the text it stood for. Marking its value again
    gives the same number. A number is never given to a second value.
*   **G7. The user can see which stand-in is which.** On the cleaned page
    and in a list for the whole project, while the switch is on
    Pseudonymise. Never in the marks panel.
*   **G8. The user can link spellings.** Linking two spellings changes
    what new files write. It never changes what an older reply restores
    to.
*   **G9. Overlapping marks have a defined outcome.** Each of the nine
    overlap cases in the Technical Plan has a browser test.
*   **G10. Nothing is stored or sent by restore.** A reply, and the
    restored result, are held in memory only and are gone on reload. No
    request carries any of it.

## Non-Goals

All decided by the author in the brainstorm.

*   **Real-looking fake values.** Not before the MVP.
*   **Scanned PDFs and images.** Phase 7. The OCR case is handled only
    for scans that already have a text layer, which the app opens today.
*   **Text files as documents.** No redaction or pseudonymising of `.txt`
    or `.md` in this phase. They are an input for restore only.
*   **Pasted text as a document.**
*   **Linking spellings automatically.** Phase 6.
*   **Reflow when restoring into a PDF.** A piece of its own after
    Phase 5. In this phase the value is squeezed into the stand-in's
    place.
*   **Mixing Redact and Pseudonymise by type inside one download.** Only
    marks of the type Redacted, and drawn boxes, are removed in both
    modes.
*   **A stand-in the user can rename.**
*   **A project code inside stand-ins.** `PERSON_1` exists in every
    project. Restoring in the right project is the user's responsibility.
*   **Reporting stand-ins the project does not know,** or proving that a
    restore was right.
*   **Restoring stand-ins that the AI's PDF split** or drew in an unusual
    way.
*   **Refusing a pseudonymised PDF because a stand-in fits badly.**
*   **A "pseudonymise a message" box** for the user's own question to the
    AI.
*   **Restoring each pseudonymised file inside the product as a check.**
    It is a test scenario only.
*   **A new project format version or a migration.** The author is the
    only user.
*   **A sign that an earlier download is out of date.** The download chip
    is removed.
*   **Tracking stand-ins outside the app,** such as a key file.
*   **How a pseudonymised PDF looks to a person.**
*   **Tidying the top bar.**

## Open Questions

Questions the Technical Plan answers have been removed from this list.

*   **Q1. How do AI tools read a pseudonymised PDF?** Not tested. The
    writer adds text at the end of a page's drawing instructions. The
    spike saw text drawn that way read out of place by pdfminer and
    PDFium. If Claude and ChatGPT do the same, a stand-in has to be placed
    where its value was drawn, which may need a change inside MuPDF. No
    fallback is decided, and refusing the file is ruled out. The first
    slice settles this before the writer is built.
*   **Q2. Does MuPDF.js report invisible text per letter?** The OCR case
    depends on it. A scan's text layer is drawn as invisible text, which
    is a fact in the file.
*   **Q3. Does MuPDF.js report a letter's colour?** A stand-in takes the
    colour of the letters it replaces if it does, and is black if not.
    Black on a dark band could not be seen by a tool that reads the
    page's picture.
*   **Q4. What stand-in does a part of a name get?** A decided but
    unbuilt rule (GitHub issue 7) hides "Jane" and "Roe" on their own
    once "Jane Roe" is approved. When it is built, a part is a value of
    its own and gets its own stand-in by the rules here, unless the
    author decides otherwise then.
*   **Q5. What do react-markdown and remark-gfm add to the app's
    download?** To be measured when they are installed.

## Critical User Journeys (CUJs)

### CUJ 1: Download a pseudonymised PDF

*   **Given**: a project with a PDF in which "Jane Roe" is marked as
    Person and "123-45-6789" as SSN.
*   **When**: the user sets the switch to Pseudonymise and downloads.
*   **Then**: the file has `PERSON_1` and `SSN_1` as ordinary text where
    the values were, with no box. The values are nowhere in the file. No
    other text has moved.

### CUJ 2: Check before sending

*   **Given**: the same document, with the switch on Pseudonymise.
*   **When**: the user turns the eye on.
*   **Then**: the pages show the pseudonymised file. Each stand-in has a
    dotted underline that exists only in the app. Hovering one shows the
    real value, its type and its places. Setting the switch to Redact
    shows the redacted file instead.

### CUJ 3: The same person in two documents

*   **Given**: "Jane Roe" is marked as Person in document A, and A is
    approved, so the mark has spread to document B.
*   **When**: the user downloads A and B pseudonymised.
*   **Then**: both files write `PERSON_1` for "Jane Roe".

### CUJ 4: A mark that is always removed

*   **Given**: a document with a value marked with the default type,
    Redacted, and a box drawn over a signature.
*   **When**: the user downloads it pseudonymised.
*   **Then**: both are removed and boxed as in Redact. Nothing is said
    about it.

### CUJ 5: A name inside an email address

*   **Given**: "jane.roe@example.com" is marked as Email, and a second
    mark covers "jane.roe" inside it.
*   **When**: the user downloads the document pseudonymised.
*   **Then**: the place holds one stand-in, the email's.

### CUJ 6: Restore a pasted reply

*   **Given**: a project whose table has `PERSON_1` for "Jane Roe".
*   **When**: the user opens Restore, pastes a reply that says
    "**PERSON\_1**'s lease ends in May", and confirms.
*   **Then**: a new tab shows "**Jane Roe**'s lease ends in May",
    formatted, with the restored name highlighted. A notification says
    one stand-in was restored and that the result is not saved. The user
    can download the result.

### CUJ 7: Restore a file the AI wrote

*   **Given**: the same project, and a `.md` file from the AI that holds
    stand-ins, a table and a link.
*   **When**: the user chooses the file in Restore.
*   **Then**: the tab shows the formatted text with real values. The link
    cannot be clicked. The download is the restored markdown source.

### CUJ 8: Restore a PDF the AI made

*   **Given**: the same project, and a PDF from the AI in which
    `PERSON_1` appears intact.
*   **When**: the user chooses the PDF in Restore.
*   **Then**: the tab shows the same PDF with "Jane Roe" drawn in the
    stand-in's place, squeezed to its width. Nothing else on the page has
    moved. A stand-in that the file split over two lines is left as it
    is.

### CUJ 9: A reply that arrives after the marks changed

*   **Given**: document B was downloaded pseudonymised with `PERSON_4`
    for "Harlow House". Later the user approved document A, where "Harlow
    House" is an Address, so B's marks became Address and new files write
    `ADDRESS_1`.
*   **When**: the user restores a reply to the earlier file, which holds
    `PERSON_4`.
*   **Then**: `PERSON_4` restores to "Harlow House".

### CUJ 10: Remove a mark and mark again

*   **Given**: "Sam Okafor" is marked and has `PERSON_5`.
*   **When**: the user removes the mark, later marks "Sam Okafor" again
    as Person, and uses undo and redo several times in between.
*   **Then**: the value has `PERSON_5` every time. No other value ever
    gets that number.

### CUJ 11: Look up a stand-in read in a reply

*   **Given**: the user reads `PERSON_12` in an AI reply in another
    window.
*   **When**: the user sets the switch to Pseudonymise, opens the
    Stand-ins tab pinned first in the tab row, and types `PERSON_12` in
    its search box.
*   **Then**: the row shows the real value, its type and where it occurs.

### CUJ 12: Link two spellings

*   **Given**: the switch is on Pseudonymise, and the Stand-ins tab lists
    `PERSON_1` for "Jane Roe" and `PERSON_12` for "J. Roe".
*   **When**: the user ticks both rows and chooses "Link as one".
*   **Then**: one row shows `PERSON_1` with both spellings. New files
    write `PERSON_1` for both, and it restores to "Jane Roe". A reply to
    an older file still restores `PERSON_12` to "J. Roe". "Split off"
    gives "J. Roe" its own stand-in back.

### CUJ 13: A scanned page with a text layer

*   **Given**: a scanned PDF whose invisible text layer lies over the
    picture of the page, with a name marked.
*   **When**: the user downloads it pseudonymised.
*   **Then**: the picture's pixels under the name are blanked, a patch is
    painted there, and the stand-in is written on the patch.

### CUJ 14: A stand-in the project did not give

*   **Given**: a reply in which the AI invented `PERSON_9`.
*   **When**: the user restores it.
*   **Then**: `PERSON_9` stays in the text. Nothing is said about it.

### CUJ 15: A reply restored in the wrong project

*   **Given**: two projects that both have a `PERSON_1`.
*   **When**: the user restores a reply to project A while project B is
    open.
*   **Then**: the stand-ins are replaced with project B's values. The app
    gives no warning. The author accepts this.

### CUJ 16: Reload with a restore result open

*   **Given**: a restore result is open in a tab.
*   **When**: the page is reloaded.
*   **Then**: the tab is gone, and nothing of the reply or the result is
    on disk.

### CUJ 17: Set the switch to Pseudonymise for the first time

*   **Given**: a project with marks in three documents and no stand-in
    yet. The switch is on Redact, and there is no Stand-ins tab.
*   **When**: the user sets the switch to Pseudonymise.
*   **Then**: every marked value in the project gets a stand-in, numbered
    in the order of the documents and then of the pages. The Stand-ins
    tab appears first in the tab row and lists them. A mark made after
    that, while the switch stays on Pseudonymise, gets its stand-in at
    once. Set back to Redact, the tab goes; the stand-ins are kept.

## Technical Plan (Architecture)

Six choices in this plan were made by the author on 1 December from options
put side by side. They are marked **(author's choice)**. A point marked
**(proposed)** is the draft's own answer to a question the brief left open;
approving this section confirms it. Section 12 lists both kinds.

### 1. The shape

```text
 marks (unchanged)                      a reply from the AI
      |                                        |
      v                                        v
 [units]  overlap rules,            [matcher]  finds stand-ins
      |   one unit per stretch          |      in text or on a PDF page
      v                                 v
 [table of stand-ins] <-----------  looks up every stand-in ever given
      |   its own file                  |
      v                                 +--> text:  restored source
 stage 1: today's writer                |           -> markdown viewer
   boxes, Redacted marks                +--> PDF:   restore worker
      |                                             value drawn in place
      v                                             -> PDF viewer
 stage 2: new
   delete letters, write stand-ins
      |
      v
 pseudonymised PDF (download)
```

Left side: Pseudonymise. Right side: Restore. They share one thing, the
table of stand-ins. Nothing on the right side is stored.

### 2. The mode

*   The Session gains a mode: `redact` or `pseudonymise`. It is not
    stored. A project opens in `redact`. **(proposed)**
*   The mode is engine state, not only a control in the app, because
    setting it has an effect on the project: it gives numbers (section 3).
*   The eye and Download act on the output of the mode that is set. The
    cached output's tag gains the mode and the table's revision, so a
    change of mode, a new number or a link makes the cached file out of
    date (`engine/core/session/changes.ts`, `OutputTag`).
*   Marking, Auto mode, approval, spreading, undo and redo do not read the
    mode.

### 3. The table of stand-ins

**Where it lives (author's choice).** In a file of its own:
`<project folder>/.redactorator/stand-ins.json`. It sits beside the tag
folders, not inside one, because a stand-in depends on a value's text and
type and not on how a build reads a PDF. An older build never touches it.
**(proposed: the place beside the tag folders.)**

**Write order.** When both the table and the project record have changed,
the table is written first. A crash between the two writes leaves entries
that nothing uses yet, which is harmless. The other order could leave a
downloaded stand-in with no entry.

**If the file cannot be read.** A missing file with no stand-in ever given
is an empty table. A file that exists and does not parse is never replaced
by an empty one: the mode stays Redact, Restore is refused, and a problem
says the table is unreadable. Replacing it would give old numbers to new
values.

**What it holds.**

```text
{
  format: "redactorator-stand-ins", version: 1,
  codes:   { "<custom type id>": "CLIENT", ... },      // custom types only, fixed once given
  given:   [ { standIn: "PERSON_1", type, key, text }, ... ],   // only ever grows
  entries: [ { standIn: "PERSON_1", type, keys: [key, ...], main: key }, ... ]
}
```

*   `given` is every stand-in ever given, with the type, the normalised
    key and the exact text it stood for. A row is never changed or
    removed. Restore reads only this list.
*   `entries` says what new files write. Each entry has one stand-in and
    one or more keys, one of them the main one. Until two spellings are
    linked, every entry has one key. Writing looks an entry up by key and
    type.
*   The next number for a code is the highest number in `given` for that
    code, plus one. No counter is stored.

**When a number is given (author's choice).** Setting the mode to
`pseudonymise` gives a number to every unit in the project that has none:
documents in project order, then pages, then position on the page. While
the mode stays `pseudonymise`, a change to a document's marks gives
numbers to that document's new units at once. In `redact` nothing is
numbered. Marks made in `redact` are numbered the next time the mode is
set to `pseudonymise`.

**How numbering runs.** It is an effect, not a reducer step, because a
unit can need the page's text (section 5). It begins an operation
`numbering`, reads the stored page texts it needs, works out the units,
dispatches one record with the new rows, and the save writes the table.
The eye and Download wait for it.

**In use.** A stand-in is in use while some unit in some document writes
it. This is worked out from the units and stored nowhere. The Stand-ins
tab lists stand-ins in use. Restore reads all of `given`.

**Removing and marking again.** Removing a mark changes neither list.
Marking the value again finds its entry by key and type and writes the
same stand-in. Undo and redo change marks only, so they never touch the
table.

**A change of type.** The key includes the type, so a value that becomes
another type gets another entry and stand-in. The old row stays in
`given` and still restores.

**Linking (author's decision in the brief).**

*   *Link as one*, on two or more entries of the same type: the first
    entry takes the others' keys. Its stand-in and main key stay. The
    other entries are removed from `entries`; their rows stay in `given`.
*   *Split off*, on a key that is not the main one: the key leaves its
    entry and gets an entry of its own. Its stand-in is the one `given`
    already holds for that key and type, so it gets its old stand-in
    back.
*   A link is for the whole project and takes effect at once.
*   After a link, a place that held "J. Roe" is written as `PERSON_1`, and
    `PERSON_1` restores to "Jane Roe", the text of its row in `given`.
*   Phase 6 makes the same change to `entries` from a model. `given` does
    not change shape.

### 4. The form of a stand-in

`<CODE>_<number>`: capital letters A to Z, one underscore, then digits with
no leading zero. A code holds no digit and no underscore, so the last
underscore always separates the code from the number.

*   **Built-in types (author's choice).** A hand-written table gives each
    of the 73 built-in types a short code: `person` is `PERSON`, `us-ssn`
    is `SSN`, `uk-nino` is `NINO`, `us-routing-number` is `ROUTING`. Codes
    differ from each other. A code never changes once a build has shipped
    it. The table is in the Detailed Implementation Plan; a unit test
    checks its form and that no two types share a code.
*   **Custom types.** The name's letters A to Z in capitals, everything
    else dropped, cut to 16 letters. If nothing is left, or the result is
    a built-in code or already another custom type's code, the code is
    `TYPEA`, `TYPEB` and so on, the first one free. The code is stored in
    `codes` when first given and never worked out again.
    **(proposed)**
*   Each stand-in is stored as the text that was written, in `given`. No
    code path builds a stand-in from a type a second time.
*   The type Redacted (`other`) has no code: its marks are always removed.

### 5. From marks to units

A unit is what one place in a pseudonymised file becomes. Units are
worked out by a pure function in `engine/model` from a document's marks
and, where needed, its stored page text.

1.  Text marks of the type Redacted, and drawn boxes, are **removals**.
    They go to stage 1 as they do today.
2.  The other text marks on a page are grouped into **stretches**: marks
    whose ranges share a letter, chains included.
3.  A stretch's **text** is the page's text over the joined range. When
    one mark covers the whole stretch, that is the mark's own text and no
    page text is read.
4.  A stretch's **type**: the type of the mark with the most letters in
    the stretch. On a tie, the type that comes first in the app's type
    list, built-in types before custom ones, custom ones by name.
5.  **Letters under a removal** are taken out of the stretch: letters a
    Redacted-type mark covers, and letters whose centre lies in a drawn
    box, which is the rule the writer uses. This needs the page text. The
    stretch still stands for its whole text.
6.  What is left is one or more **runs** of letters. The stand-in is
    written in one run, the widest. The other runs are only deleted. A
    stretch over two lines or two pages is the same case: one run per
    line, the widest gets the stand-in. Runs on one baseline with nothing
    kept between them count as one run. **(proposed: the baseline rule)**
7.  If no letter is left, the unit is nothing: the removals already cover
    it.

The nine cases of the brief follow from these rules:

| Case | Rule |
| --- | --- |
| A. One mark inside another | 2 and 3: the stretch is the outer mark |
| B. Same letters, two types | 4: the tie rule |
| C. Partial overlap, one type | 3: the joined text, keyed like any value |
| D. Partial overlap, two types | 3 and 4 |
| E. A chain | 2 |
| F. Shares a letter with a removal | 5 and 6 |
| G. Over a line or page break | 6 |
| H. Overlap in one document only | Each document has its own stretches |
| I. A value only inside stretches | Its mark makes no unit of its own, so no number is given to it |

A unit carries: the page and ranges to delete, the run that gets the
stand-in, the key, the type, the text and, once numbered, the stand-in.

### 6. Writing a pseudonymised PDF

**Two stages (author's choice).** Today's writer is not changed.

*   **Stage 1** is `writeAndCheck` as it is, given the removals only. It
    deletes letters, pixels and covered lines under them, draws the boxes
    and labels, strips metadata and checks the result. With no removals,
    the working copy passes through its structure check, as today.
*   **Stage 2** is new. It opens stage 1's output and, for each unit:
    1.  deletes the letters of every run with a Redact annotation over
        their ink bands, applied for text only. Pictures and drawn lines
        are not touched;
    2.  writes the stand-in in the widest run's place, as ordinary filled
        text added at the end of the page's content, in the page's own
        coordinates.
    It then saves a full rewrite, as stage 1 does, and runs its own check.

Both stages work on geometry from the working copy's text. Stage 1 moves
no text, so the ranges stage 2 was given still point at the same letters.

**How a stand-in is drawn.**

*   **Font:** Helvetica, not embedded, as labels use today. Stand-ins are
    plain ASCII, so it can draw every one. No font is shipped.
*   **Size, baseline and direction:** those of the first letter it
    replaces, so it follows rotated text.
*   **Colour:** that of the first letter it replaces if MuPDF.js reports
    it, otherwise black. (Open question Q3.)
*   **Start:** the left end of the run.
*   **Width:** it may run to the next kept letter on its line, or to the
    next stage 1 box, less a small gap; with nothing after it, to the
    page's edge. If its natural width is more than that, it is squeezed
    in width to fit. It is never made smaller in height and never
    refused.

**The OCR case.** For a unit whose letters are invisible text over a
picture, stage 2 also blanks the picture's pixels under the run, paints a
white patch there, and writes the stand-in in black as visible text.
**(proposed: white and black.)** This depends on Q2: whether MuPDF.js
reports invisible text per letter.

**Stage 2's check.** It fails closed, like the redaction check, with the
same refusal codes and data (a code, a page, boxes; never text).

*   The output passes the shared structure check. The stand-in font's
    resource name joins the allowlist.
*   Every non-whitespace letter of stage 1's output that no run touches is
    still at its place: none removed, none moved. This reuses the
    functions the redaction check has for it, exported from `check.ts`
    without a change inside them.
*   No letter of any run is left.
*   The letters centred in each stand-in's place spell that stand-in and
    nothing else.

**Reading order (Q1).** Stand-ins are added at the end of a page's
content. If the first slice shows that AI tools read them out of place,
stage 2 has to place each one where its value was drawn. That would be a
change inside MuPDF's content filter, and it is not designed here. The
writer is built only after that slice reports.

**The worker's interface.** `apply` gains the mode and the units:

```text
{ type: "apply", file, edits, appearance, pseudonyms?: Replacement[] }

Replacement = { page, runs: [{ start, end, text }], at: number /* index of the widest run */, standIn }
```

With `pseudonyms` absent, the worker does exactly what it does today.
`edits` is then every mark, as today; in Pseudonymise it is the removals
only.

### 7. Restore

**The matcher (author's choice: its own letters only).** One pure function
in `engine/model` takes text and the `given` list and returns the places
of stand-ins. The value matcher is not reused.

*   A stand-in matches by its own letters, digits and underscore, in any
    case.
*   The underscore may be written with a backslash before it, as markdown
    does.
*   One line break may sit inside, but not between two digits, so
    "PERSON_1" at a line end followed by "5 days" is never read as
    `PERSON_15`.
*   The character before it is not a letter or a digit. One underscore
    before it is allowed if that underscore is itself not after a letter
    or digit; that is markdown emphasis. The same holds after it, so
    `PERSON_1` is never found inside `PERSON_10` or `MY_PERSON_1`.
*   Anything else around it is allowed: brackets, quotes, asterisks, a
    possessive.
*   A space or a hyphen in place of the underscore does not match.
*   Text shaped like a stand-in that is not in `given` is not a match.
*   Where two stand-ins could match at one spot, the longer wins.

**Text.** A pasted reply, or a `.txt` or `.md` file read as UTF-8 (a file
that is not UTF-8 is refused). Each match is replaced by its row's text.
The result is the restored source, the list of replaced ranges, and the
number replaced. This runs in the core; it is small and needs no worker.

**The markdown viewer.** A pasted reply and a `.md` file are shown with
react-markdown and remark-gfm. A `.txt` file is shown as it is.

*   Raw HTML in a reply is shown as text. The app adds no plugin that
    would run it.
*   A link is shown as its text followed by its address, and cannot be
    clicked. A picture is shown as its description and address and is not
    loaded. An address can hold a restored value. **(proposed)**
*   Highlights: for display only, each restored value is wrapped in two
    private-use characters before the text is formatted, and a small
    plugin turns what lies between them into a highlight. The download is
    the restored source without them.
*   The two packages are loaded only when a restore tab first opens.

**A PDF, in a worker of its own (author's choice).** The host starts a
second PDF worker for restore, from the same worker script, when the first
PDF is restored. It ends when the last restored PDF's tab closes, and when
the Session closes. A file that crashes it does not stop the project's
worker.

For each page the restore worker:

1.  reads the page's text with MuPDF and finds stand-ins with the matcher,
    on one line at a time. A stand-in over two lines is not intact and is
    left;
2.  deletes each found stand-in's letters, for text only;
3.  draws the value at the stand-in's start, in its size and direction,
    with the same width rule as section 6: up to the next letter, then
    squeezed. **(proposed: the same rule in both directions.)**

*   **Font:** one of the fonts inside the MuPDF build, chosen by the
    replaced letters' font: serif, sans or fixed width, bold or not. They
    cover Latin with accents, Greek, Cyrillic, Chinese, Japanese and
    Korean. **(proposed. The brief's idea of borrowing letters from the
    document's own font is left for the reflow work, which records the
    page.)**
*   **A value with a letter none of those fonts can draw** is not
    restored: its stand-in stays. The count leaves it out.
    **(proposed)**
*   **No cleaning.** The file keeps its tags, links, form fields and
    layers. It is saved as a full rewrite, so the deleted stand-ins are
    not left in an earlier revision of the file.
*   **Refused whole:** a file that needs a password, or does not open as a
    PDF.
*   **Its check:** each drawn value reads back at its place, and no other
    letter was removed or moved. If it fails, there is no result and a
    message says the file could not be restored.

**Where results live.** The restored text, or a restored PDF's bytes and
page count, are returned to the app and held in its memory. They are not
part of the engine's state, so no save can write them. The restore worker
keeps each restored PDF open so its pages can be drawn.

**The Session's interface.**

```text
session.mode.set(mode)
session.standIns.link(standIns[]) / .split(standIn, key)
session.restore.text(source)              -> { text, ranges, count }
session.restore.pdf(bytes)                -> Promise<{ id, pages, bytes, count }>
session.restore.page(id, page, scale)     -> Promise<Pixels>
session.restore.close(id)
```

Restore is allowed in both modes. It is refused while the table is
unreadable.

### 8. The app

**The top bar.** The switch, then the eye and Download. A Restore button.
No button for the Stand-ins list.

**Tabs.** A tab is one of three kinds: a document, the Stand-ins list, a
restore result.

*   The **Stand-ins tab (author's choice)** is pinned first in the row
    whenever the mode is Pseudonymise. It cannot be closed. It is not
    among the remembered tabs; it follows the mode.
*   A **restore tab** is in memory only. Its name is the file's name, or
    "Pasted reply", in italics with the restore icon. Closing it discards
    the result.
*   With a tab that is not a document in front, the tools, Auto, the eye
    and undo are dimmed. In a restore tab the switch is dimmed too and
    Download saves the result. In the Stand-ins tab the switch works; set
    to Redact, the tab goes and the last document shows.

**The Stand-ins tab.** One row per stand-in in use: the stand-in, its
spellings with the main one first, the type, and where it occurs (places
and documents). A search box filters by stand-in or by value. Ticking two
or more rows of one type offers "Link as one". A spelling that is not the
main one has "Split off".

**On the cleaned page.** In Pseudonymise with the eye on, each stand-in's
place has a dotted underline drawn by the app over the page picture.
Hover or keyboard focus shows the real value, its type and its places. The
places come from the units, not from reading the written file.

**Restore.** The button opens a dialog with a text box, a file button for
`.txt`, `.md` and `.pdf`, the project's name, and Restore. The result
opens in a new tab. A notification says how many stand-ins were restored
and that the result is not saved. With none found it says so, and the tab
still opens.

**Words. (proposed)**

| Thing | Redact | Pseudonymise |
| --- | --- | --- |
| The switch | "Redact" | "Pseudonymise" |
| The eye, off | "Show cleaned pages" | "Show pseudonymised pages" |
| The eye, on | "Show original pages" | "Show original pages" |
| Download, not approved | "Download preview" | "Download pseudonymised preview" |
| Download, approved | "Download cleaned" | "Download pseudonymised" |
| File name, not approved | `<name>-preview.pdf` | `<name>-pseudonymised-preview.pdf` |
| File name, approved | `<name>-redacted.pdf` | `<name>-pseudonymised.pdf` |
| After the check | "Checked: no text is left under the 9 marks…" | "Checked: 7 values are replaced by stand-ins and no text is left under the 2 boxes…" |
| Restore's download | | `<name>-restored.<ending>`; a pasted reply is `Restored reply.md` |

**The download chip.** It is no longer shown and no longer changed. The
stored field stays in the record and is written as it was read, so the
format does not change.

### 9. What is stored, and what never is

| Thing | Where | Holds real values |
| --- | --- | --- |
| The table of stand-ins | `.redactorator/stand-ins.json` | Yes, like the project record beside it |
| The mode | Nowhere | |
| Units | Nowhere; worked out from marks | |
| A pasted reply, a chosen file | Memory | |
| A restore result | Memory; a restored PDF also in the restore worker | Yes |
| Open restore tabs | Nowhere | |

No request carries any of it. The page's policy already blocks pictures
from other sites (`vite.config.ts`), and links in a reply cannot be
clicked.

### 10. Zones

Each folder of the engine is a zone with a list of zones it may import.

| New code | Zone | May import |
| --- | --- | --- |
| Stand-in form, table, units, matcher | `model` | Nothing |
| The table's file format | `core` (`formats`, `stored`) | As today |
| Mode, numbering, linking, restore of text | `core` (`session`) | As today |
| Stage 2 and its check | `pdf-write` | `model`, `pdf` |
| Restore into a PDF | `pdf-restore` (new: `engine/pdf/restore/`) | `model`, `pdf` |
| Worker requests for stage 2 and restore | `pdf-protocol` | `model` |
| The restore worker's client | `core` | As today |
| Starting the restore worker | `host-browser` | As today |

`pdf-apply` stays the only zone that may import `pdf-write`; it runs stage
1 and then stage 2. `pdf` may import `pdf-restore`, as it imports
`pdf-apply`.

### 11. Failures

| What goes wrong | What happens |
| --- | --- |
| The table file does not parse | The mode stays Redact; Restore is refused; a problem names the file |
| Numbering cannot read a page text | The mode stays Redact; the same message as an approval that cannot read |
| Stage 1 refuses | As today; no file |
| Stage 2's check fails | No file; the refusal shows where, as stage 1's does |
| A stand-in does not fit | It is squeezed. Never a failure |
| A reply holds no stand-in of this project | The result opens unchanged; the notification says none were found |
| A file is not UTF-8, needs a password, or is not a PDF | Refused with a sentence; no tab |
| The restore worker stops | Open restored PDFs show a message; the project's worker and documents go on |
| The restore check fails | No result; "could not be restored" |

### 12. Decisions in this plan

**The author's choices of 1 December**

| Question | Choice | Not chosen |
| --- | --- | --- |
| Where the table lives | A file of its own, written before the project record | Fields inside the project record |
| When a number is given | Whole project when the switch goes to Pseudonymise; new marks at once while it stays there | When a value is marked; per document when its file is first made |
| How the list is opened | A pinned tab, only in Pseudonymise; no top-bar icon | A row in the documents list |
| How a pseudonymised PDF is written | Two stages; today's writer unchanged | One writer with two kinds of replacement |
| Where a restored PDF is made | A PDF worker of its own | A second slot in the project's worker; swapping in the one slot |
| The first part of a stand-in | A short hand-written code per built-in type | The type's id; the name the user sees |
| How loosely restore matches | The stand-in's own letters only | Also a space or hyphen for the underscore |

**Proposed here; approving this section confirms them**

1.  A project opens in Redact; the mode is not stored.
2.  The table's file sits beside the tag folders.
3.  A custom type's code: its capital letters, at most 16, or `TYPEA`
    onwards.
4.  Runs on one baseline with nothing kept between them are one run.
5.  The OCR case: a white patch and black letters.
6.  Restore into a PDF uses the same width rule as a stand-in: up to the
    next letter, then squeezed.
7.  A restored value is drawn in a font inside the MuPDF build; no
    borrowing from the document's font in this phase.
8.  A value with a letter those fonts cannot draw is left as its
    stand-in.
9.  Links and pictures in a formatted reply are shown with their address
    and cannot be clicked or loaded.
10. The words and file names of section 8.
11. The download field stays in the stored record, unchanged.
12. From the brief, unconfirmed there: in overlap case F the stand-in is
    written once in the widest remaining run and restore puts the whole
    value back; the restore tab's look; restore does not clean the file.

## Alternatives Considered

Each entry says what the alternative was, what it offered, what it cost,
and who set it aside. "Rejected by author" is a decision of the author.
"Set aside in the brainstorm" was a choice made in the brainstorm that the
author did not object to. For the six choices of 1 December the author
picked from options put side by side and gave no reason; the entry then
states the cost the option was known to carry.

### Scope and the two modes

#### A project setting: redact or pseudonymise

*   **Pros**: One choice per project. A project's files could not go out
    in mixed kinds by accident.
*   **Cons**: A user who wants both files of one document has to change a
    setting back and forth.
*   **Reason for Rejection**: Rejected by author, who chose it first and
    then replaced it with a switch: fewer moving parts for the user.

#### Mixing Redact and Pseudonymise by type in one document

*   **Pros**: The PRD's model: ID numbers removed, names replaced, in one
    file.
*   **Cons**: An action per type or per value, shown and stored for every
    mark.
*   **Reason for Rejection**: Rejected by author: keep it simple. Only
    marks of the type Redacted, and drawn boxes, are removed in both
    modes.

#### Real-looking fake values

*   **Pros**: The file reads naturally to the AI and to a person.
*   **Cons**: A name the AI invents cannot be told from a fake, so restore
    cannot leave it alone with confidence. The AI draws conclusions from a
    fake name. A fake can match a real person in another document.
*   **Reason for Rejection**: Rejected by author: not before the MVP.

#### Text files as documents in this phase

*   **Pros**: The PRD lists text import as P0. A text file has no fit
    problem.
*   **Cons**: Every mark has a page and boxes, and spreading drops a place
    without boxes. A text reader, a text writer, a text leak list and a
    text mode in the outside checker would all be new.
*   **Reason for Rejection**: Rejected by author to reduce scope. Text
    files stay an input for restore.

#### Pasted text as a document

*   **Pros**: Covers text that lives in no file, such as an email body.
*   **Cons**: A new way into a project, with a name to invent for each
    paste.
*   **Reason for Rejection**: Rejected by author: no use case; a file
    covers it.

#### A "pseudonymise a message" box

*   **Pros**: The user's own question to the AI names people too. A box
    that swaps known values for their stand-ins would stop a name being
    typed by hand.
*   **Cons**: It finds only values the project already knows, and could be
    taken to find new names.
*   **Reason for Rejection**: Rejected by author: not at this point. The
    user looks the stand-in up in the list.

### Stand-ins

#### A project code in every stand-in

*   **Pros**: A reply restored in the wrong project would match nothing.
*   **Cons**: Every stand-in is longer, which worsens the fit in a PDF and
    gives the AI more to alter.
*   **Reason for Rejection**: Rejected by author: restoring in the right
    project is the user's responsibility.

#### One counter per type for every project on the device

*   **Pros**: Each number would exist in one project only, so a wrong
    project restores nothing, with no code in the stand-in.
*   **Cons**: Numbers do not start at 1 in a project. Two computers that
    both gave numbers before a project was copied can still clash.
*   **Reason for Rejection**: A reviewer's proposal, not taken up by the
    author, who keeps numbering per project.

#### A stand-in that is forgotten when its last mark goes

*   **Pros**: The table holds only what is marked. A value marked by
    mistake leaves nothing behind.
*   **Cons**: Removing a mark, changing a type, or approving another
    document would stop an older reply from restoring, and nothing would
    say so.
*   **Reason for Rejection**: The author's first rule. Rejected by author
    after the review, in favour of entries that are kept.

#### Giving an unused number to a new value

*   **Pros**: No gaps in the numbers.
*   **Cons**: An older reply would restore to the wrong value.
*   **Reason for Rejection**: Rejected by author.

#### Letting the user rename a stand-in

*   **Pros**: `CLIENT` says more than `PERSON_1`.
*   **Cons**: A name the user types must be checked against every other
    stand-in and against the document's own words.
*   **Reason for Rejection**: Rejected by author: not for now.

#### Stand-ins tied to a mark's id

*   **Pros**: A direct link from a mark to its stand-in.
*   **Cons**: A mark is one place in one document, and its number is
    unique only there. Spreading makes new marks with new numbers.
*   **Reason for Rejection**: Raised by author as a question; set aside in
    the brainstorm. A stand-in is found by value and type.

#### A number given when a value is marked

*   **Pros**: The list is complete at all times. Numbers follow the order
    of marking, which tests can predict.
*   **Cons**: Every marked value gets an entry even if nothing is ever
    pseudonymised. A mark made by mistake uses up a number.
*   **Reason for Rejection**: Rejected by author on 1 December, for
    numbering when the switch goes to Pseudonymise.

#### A number given per document, when its file is first made

*   **Pros**: The fewest entries.
*   **Cons**: The list shows only documents already shown. Two spellings
    cannot be linked until both documents were shown. Numbers depend on
    which document was opened first.
*   **Reason for Rejection**: Rejected by author on 1 December.

#### The first part of a stand-in taken from the type's id

*   **Pros**: Unique and fixed with no table: `US_SSN_1`, `UK_NINO_1`. It
    tells the AI the country.
*   **Cons**: Long: `US_ROUTING_NUMBER_1`. The underscores inside make the
    form harder to match safely.
*   **Reason for Rejection**: Rejected by author on 1 December, for a
    short code per type.

#### The first part of a stand-in taken from the name the user sees

*   **Pros**: Matches the type picker.
*   **Cons**: A name can change between builds, as Other became Redacted.
    Two names can give the same letters. Some are very long.
*   **Reason for Rejection**: Rejected by author on 1 December.

### Where the table lives

#### Fields inside the project record

*   **Pros**: One file, always in step with the marks.
*   **Cons**: An older build that saves the project keeps only the fields
    it knows. It would drop the table, and numbers would be given twice.
*   **Reason for Rejection**: Rejected by author on 1 December, for a file
    of its own.

#### A new project format version with a migration

*   **Pros**: An older build would see the project as newer and leave it
    alone.
*   **Cons**: A migration from three earlier versions, and older builds
    could no longer open the project.
*   **Reason for Rejection**: Rejected by author: the author is the only
    user. The table's own file removes most of the risk this answered.

### A stand-in in a PDF

#### A stand-in drawn in a box

*   **Pros**: A person can see at once what was swapped. It reuses the
    box and label the writer draws today.
*   **Cons**: It does not read as text of the document.
*   **Reason for Rejection**: Rejected by author: it should look like
    ordinary text.

#### Blanking pictures and removing drawn lines under a value

*   **Pros**: Nothing of the original can show through in a picture.
*   **Cons**: With no box over it, a tinted band is left with a white
    hole, and the underline of a form field is gone.
*   **Reason for Rejection**: Rejected by author, for deleting letters
    only, except in the OCR case.

#### Replacing the value inside the page's drawing instructions

*   **Pros**: The stand-in would sit where the value was, in reading
    order, and nothing around it would be touched.
*   **Cons**: A PDF's font usually holds only the letters the file uses,
    so the stand-in often cannot be written in it. Many fonts give no way
    from a letter to its code. It needs code that edits content streams.
*   **Reason for Rejection**: Raised by author; set aside in the
    brainstorm. Deleting letters only reaches the same aim. It may come
    back if open question Q1 shows that reading order fails.

#### A wider stand-in running over the next word

*   **Pros**: No squeezing.
*   **Cons**: A tool that reads text by position can mix the letters of
    two overlapping words, which breaks the stand-in and so the restore.
*   **Reason for Rejection**: Set aside in the brainstorm.

#### Shifting the rest of the line when pseudonymising

*   **Pros**: A stand-in at its natural width.
*   **Cons**: The app's check and two patches to MuPDF exist to keep text
    from moving in a file the app writes.
*   **Reason for Rejection**: Rejected by author.

#### Refusing the file when a stand-in fits badly, and offering its text

*   **Pros**: The user never gets a stand-in too squeezed for a
    picture-reading tool.
*   **Cons**: Some documents could not be pseudonymised as PDFs.
*   **Reason for Rejection**: Rejected by author.

#### One writer with two kinds of replacement

*   **Pros**: One piece of code deletes for both modes, and one check
    judges both, so a fix cannot land in one and not the other.
*   **Cons**: It edits code that every redacted file goes through, so the
    whole leak suite has to prove redaction again.
*   **Reason for Rejection**: Rejected by author on 1 December, for two
    stages with today's writer unchanged.

### Overlapping marks

#### Removing the whole stretch when it touches a Redacted mark or a box

*   **Pros**: The simplest rule.
*   **Cons**: Text the user wanted replaced is lost, and cannot be
    restored.
*   **Reason for Rejection**: Rejected by author: only the letters under
    the removal go.

#### Separate stand-ins for the letters left beside a removal

*   **Pros**: Each stand-in stands for exactly the letters it replaced.
    Nothing removed enters the table.
*   **Cons**: "Jane" and "Ltd" become two small values with two
    stand-ins, and the AI sees two things.
*   **Reason for Rejection**: Rejected by author, for one stand-in that
    stands for the whole value.

#### Treating a partial overlap as removed in this phase

*   **Pros**: No joined values, and no rules for their type.
*   **Cons**: Those places cannot be restored.
*   **Reason for Rejection**: A reviewer's proposal. Rejected by author,
    who agreed the rules for joined text instead.

### Restore

#### Reporting stand-ins the project does not know

*   **Pros**: The only sign of a reply restored in the wrong project, or
    of a stand-in the AI altered.
*   **Cons**: A message the user has to read and judge after every
    restore.
*   **Reason for Rejection**: Rejected by author, also as a bare count.

#### Matching a space or a hyphen in place of the underscore

*   **Pros**: "Person 1" and "PERSON-1" would restore.
*   **Cons**: Ordinary prose could match. With a custom type Section, the
    words "section 2" would be replaced by a real value, with no sign of
    it.
*   **Reason for Rejection**: Rejected by author on 1 December.

#### No restored view; download only

*   **Pros**: Nothing to build for viewing.
*   **Cons**: The user has to open another program to see whether the
    restore did anything.
*   **Reason for Rejection**: Rejected by author, who reversed an earlier
    choice: the result shows in a tab.

#### A line above the restored page with the count

*   **Pros**: The count stays in sight while the result is open.
*   **Cons**: A permanent strip in a simple viewer.
*   **Reason for Rejection**: Rejected by author, for a notification.

#### Showing a reply as plain text

*   **Pros**: The app never interprets text an AI wrote.
*   **Cons**: A reply's tables and headings are hard to read as source.
*   **Reason for Rejection**: Rejected by author: the viewer formats
    markdown.

#### markdown-it, marked or micromark

*   **Pros**: Smaller than react-markdown.
*   **Cons**: Each makes HTML text that the app would have to put into the
    page; marked also passes raw HTML through and needs a second tool to
    clean it.
*   **Reason for Rejection**: Rejected by author, for react-markdown with
    remark-gfm, which builds page elements directly and lets links and
    pictures be made inert in one place.

#### Restoring each pseudonymised file inside the product as a check

*   **Pros**: A stand-in broken in writing would be caught before the
    file leaves.
*   **Cons**: One more read and compare on every download, for a file
    whose original is already there.
*   **Reason for Rejection**: Rejected by author. It is a test scenario.

### Restore into a PDF

#### Shifting the rest of the line and squeezing the whole line

*   **Pros**: The spike measured lines at 0.55 to 0.82 of their width, which
    a person can read, against 0.19 to 0.36 for a value squeezed in place.
*   **Cons**: About nine more working days. The page is drawn again, so
    tags are lost and links and form fields must be put back. It broke on
    a two-column justified page, where MuPDF reported each word as a
    line.
*   **Reason for Rejection**: Chosen by the author at first, and
    recommended again in the brainstorm after the spike. Rejected by
    author, for squeezing in place.

#### Reflowing the paragraph, with the content below moving down

*   **Pros**: The result is closest to what the generator itself would
    have made.
*   **Cons**: About ten guesses about page structure, which the author
    does not want written by hand. It fails badly on two columns,
    right-to-left text and footers. About 37 working days.
*   **Reason for Rejection**: Wanted by author; moved by the author to a
    piece of its own after Phase 5, after the spike.

#### Drawing a restored value letter by letter in two fonts

*   **Pros**: As many letters as possible keep the document's own font.
*   **Cons**: Width handling per letter, and an uneven look inside one
    word.
*   **Reason for Rejection**: Raised by author as a question; set aside in
    the brainstorm, for the whole value in one font.

#### Borrowing a value's letters from the document's own font

*   **Pros**: The value looks like the text around it.
*   **Cons**: The spike did this only where it recorded and redrew the
    page. Writing new text in a foreign font and its encoding, in place,
    is not something the spike showed.
*   **Reason for Rejection**: Proposed in the brief; set aside in this
    draft for the fonts inside the MuPDF build. It belongs with the reflow
    work.

#### A second slot in the project's PDF worker

*   **Pros**: No second copy of MuPDF in memory.
*   **Cons**: A long restore blocks the drawing of the project's pages. A
    file that crashes MuPDF takes the project's worker down.
*   **Reason for Rejection**: Rejected by author on 1 December, for a
    worker of its own.

#### Swapping the restored PDF into the worker's one slot

*   **Pros**: No extra memory and no new worker.
*   **Cons**: Every switch between a restore tab and a document opens a
    file again, and the eye's cleaned file is lost each time.
*   **Reason for Rejection**: Rejected by author on 1 December.

### The app

#### Stand-ins shown in the marks panel

*   **Pros**: The stand-in sits beside the mark it belongs to.
*   **Cons**: The panel is about what is hidden in this document, and the
    stand-in belongs to the project.
*   **Reason for Rejection**: Rejected by author: not in the marks panel.

#### A top-bar button for the Stand-ins list

*   **Pros**: Reachable in both modes.
*   **Cons**: One more control in a full top bar, for a list that means
    something only in Pseudonymise.
*   **Reason for Rejection**: Rejected by author on 1 December: not the
    right place.

#### A Stand-ins row in the documents list

*   **Pros**: The tab row holds only what the user opened.
*   **Cons**: Hidden when the documents list is hidden.
*   **Reason for Rejection**: Rejected by author on 1 December, for a
    pinned tab.

#### Keeping the download chip

*   **Pros**: It is the only sign that a file already downloaded is out of
    date after a later change.
*   **Cons**: With two modes it cannot say which kind was downloaded, and
    saying so would give it more states.
*   **Reason for Rejection**: Rejected by author: it gave little value,
    and keeping downloads current is the user's responsibility.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Privacy.** No request carries a reply, a restored result, a
    stand-in or a value. A formatted reply loads nothing from another
    site and its links cannot be clicked. The network test records a full
    pseudonymise and restore session and fails on any request it does not
    know.
*   **Fail closed, for output that leaves.** A pseudonymised file reaches
    the user only after both stages' checks pass. A refusal carries a
    code, a page and boxes, never text.
*   **Memory.** A pseudonymised file is written twice. The engine keeps
    one checked output, for the mode that is set; it never keeps both.
    The restore worker is a second copy of MuPDF (10.4 MB before any file)
    and exists only while a restored PDF is open.
*   **Download size.** react-markdown and remark-gfm are loaded when a
    restore tab first opens and are not in the main bundle. A test checks
    that.
*   **Accessibility.** WCAG 2.2 AA, as in every phase. The switch, the
    Stand-ins tab, each stand-in's underline on the cleaned page and the
    restore dialog can all be reached and used from the keyboard. Keyboard
    help is for screen readers only.
*   **Rollout and rollback.** No format version changes. An older build
    ignores `stand-ins.json`. The stored download field is kept, so an
    older build still opens the project.

## Additional Resources

*   `concepts_brief.md`: the brief this design was drafted from.
*   `goldfish_brainstorm_findings.md`: the seven reviewers' merged
    findings on the brief.
*   `docs/designs/pdf-restore-reflow-spike.md` on the branch
    `claude/pdf-restore-reflow-spike-a7db58`: the spike on restore into a
    PDF, with its fixtures and prototypes under `spikes/restore-reflow/`.
*   `docs/designs/auto-mode.md` and `docs/designs/auto-mode-polish.md`:
    marks, findings, the eye and Download as they are today.
*   `docs/designs/pdf-leak-suite.md`: the leak list and the outside
    checker.
*   `engine/pdf/write/README.md`: today's writer and its check.

## Future Improvements

*   **Reflow on restore.** A piece of its own after this phase: tagged
    files first, then untagged files once a learned layout model can
    supply paragraphs, columns and margins. The spike's page model is its
    base.
*   **Squeezing the whole line on restore.** Readable where squeezing in
    place is not. It comes with the page model.
*   **Borrowing a value's letters from the document's own font.**
*   **A font for scripts the built-in fonts cannot draw.**
*   **Text files as documents,** and pasted text.
*   **Automatic linking of spellings** in Phase 6, on the two lists of
    section 3.
*   **Real-looking fakes,** as a second kind of stand-in.
*   **A box for the user's own question to the AI.**
*   **Opening a place from the Stand-ins tab.**

## Appendix: how this design differs from the brief

The draft was checked against `concepts_brief.md` on 1 December. Each
difference was decided by the author.

| The brief | This design | Decided |
| --- | --- | --- |
| "Recommended: when the mark is made" | Numbers are given when the switch goes to Pseudonymise | By the author's choice while drafting |
| "One deletion path with two kinds of replacement, not two copies of the writer" | Two stages; today's writer unchanged | By the author's choice while drafting |
| "A Stand-ins tab for the whole project" | A pinned tab that exists only in Pseudonymise; no top-bar icon | By the author's choice while drafting |
| "The value is drawn in the stand-in's place, squeezed in width" | It first uses the free space up to the next letter, then is squeezed | With the Technical Plan |
| Proposed: "letters borrowed from the document's own font where it has them" | Only the fonts inside the MuPDF build | With the Technical Plan |
| Overlap case I: "It has a stand-in that is written nowhere" | No number until the value occurs outside a stretch | At the check against the brief |
| "An entry has an id of its own" | An entry is identified by its stand-in | At the check against the brief |
| "Done": restores with "a line break inside" | Not when the break falls between two digits | At the check against the brief |
| Accepted: "an older build that saves a project would drop the table" | No longer so: the table has a file of its own | By the author's choice while drafting |

## Appendix: changes proposed to the live documents

`docs/PRD.md`, `docs/HLD.md` and `docs/Implementation-Plan.md` are copies
of live documents and are not edited here. These are the changes this
design asks the author to make to them.

**PRD**

*   Core concepts, REV-2, REV-3, SET-3 and the per-type default action in
    Configuration: there is no action per entity. The mode is set with a
    switch, per download.
*   DOC-2: text files and pasted text are not documents in this phase.
*   PSE-3: Download only; no copy to the clipboard.
*   PSE-6, and "a report of anything unrecognised" in the risk table:
    dropped.
*   PSE-8: linking spellings by hand is in this phase.
*   PSE-10: restore also takes a PDF.
*   SET-6: the changed-since-download status is removed.
*   RED-5: a value has a stand-in entry once the switch has been on
    Pseudonymise, also if it is only ever redacted; in overlap case F an
    entry holds letters that a Redacted mark removes.
*   "Placeholders fitted into the redaction box": ordinary text, no box.
*   "A crash loses no work": a reload loses a restore result.
*   The 99% restore measure: replaced by the goals of this design.
*   The pasted-text allowance in accounts has no use without pasted
    text.
*   The backup prompt after pseudonymising is not built here.
*   The risk table: a reply restored in the wrong project is an accepted
    risk.

**HLD**

*   "A surrogate is assigned once per entity": it is given when the
    switch goes to Pseudonymise, keyed by value and type, and kept.
*   The entity table with an action column; redacted entities kept with
    no surrogate: replaced by the two lists of section 3, in a file of
    their own.
*   "Redaction destroys, pseudonymisation maps. They are different code
    paths": two stages, the first of them today's writer.
*   The pseudonym "fitted into the box with a fallback font", and "remove
    as for redaction, then draw the surrogate": no box; letters only are
    removed.
*   A writer always scrubs side channels: restore does not clean.
*   Unknown tokens are reported: dropped.
*   The restore view "so the user can check each one": a highlight, with
    no duty to check.
*   The surrogate generator's contract takes a type and an id: the form
    of section 4 and its code table replace it.
*   The stale flag and the export table that serve SET-6.
*   "The Restorer ignores case and tolerates … a line break inside a
    token": kept, with the limits of section 7.

**Implementation Plan**

*   The Phase 5 row and entry: what it delivers, its tests and its exit
    are replaced by this design's goals and slices.
*   "Pseudonymised PDF output: open, phase 5 or v1": Phase 5.
*   The checkpoint with pilot users at the end of Phase 5: none before the
    MVP.
*   Phase 2's chip and download status.
*   The text adapter moves out of Phase 5.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### 1. The slices

Each slice is built by its own session, in its own worktree, with its own
review loop, as in Phase 4. A slice starts only when the slices it waits
for are merged.

```text
 S0a reading test ----------------------+
 S0b MuPDF facts ------+                |
                       v                v
 S1 model ----------> S4 checker ----> S5 stage 2 ----> S6 eye, words
   |                    |                                  ^
   v                    v                                  |
 S2 table and mode ---> S7 restore text ---> S8 restore PDF
   |
   v
 S3 switch and tab ---> S9 linking ----------------------> S10 exit
```

| Slice | Delivers | Waits for | Done when |
| --- | --- | --- | --- |
| **S0a. The reading test** | A table of how each reader takes stand-ins added at the end of a page, at several widths. No app code | Nothing | The table is in `docs/designs/pseudonyms-and-restore/reading-test.md`, and the author has read it |
| **S0b. Three facts about MuPDF.js** | Whether it reports invisible text per letter; whether it reports a letter's colour; exactly which letters stage 1 removes under a drawn box | Nothing | Each fact has a small test that states it |
| **S1. The model** | The form of a stand-in, the code table, the two lists and their operations, units, the matcher. Pure functions with unit tests | S0b, for the box rule | The unit tables pass |
| **S2. The table and the mode** | The table's file, its read and write order, the mode, numbering, the Session's new commands, the output tag | S1 | Engine tests show numbering order, kept entries, the write order, and an unreadable file leaving the mode on Redact |
| **S3. The switch and the Stand-ins tab** | The switch, tab kinds, the pinned tab with its list and search. Download and the eye still act as in Redact | S2 | Browser tests for journeys 11 and 17 |
| **S4. The outside checker** | The new checks, their negative controls, the new fixtures and their truth files | S1, S0a | Every new check fails its negative control |
| **S5. Stage 2** | The writer's second stage and its check, the worker message, the leak suite in both modes | S0a, S0b, S2, S4 | Every clean leak entry passes in both modes; journeys 1, 3, 4, 5 and 13 pass; one browser test per overlap case |
| **S6. The eye, Download and words** | The eye and Download per mode, file names, messages, the underline with hover, the chip removed | S3, S5 | Journey 2 passes; the chip's tests are replaced |
| **S7. Restore from text** | The dialog, restore of pasted text and text files, the result tab, the markdown viewer, the notification | S2 | Journeys 6, 7, 9, 10, 14, 15 and 16 pass; the bundle test passes |
| **S8. Restore into a PDF** | The restore worker, finding, drawing, its check, the PDF result tab | S4, S7 | Journey 8 passes on every AI-style fixture, judged by the outside checker |
| **S9. Linking** | Link as one and Split off | S3, S7 | Journey 12 passes, old replies included |
| **S10. The exit** | The round trips of section 5, the network test, the READMEs brought in line, this design updated with what building changed | All | The Verification Plan passes |

**S0a's stop rule.** The fixtures hold one stand-in per sentence, at full
width and squeezed to 0.8, 0.5 and 0.2. They are read by pdfminer, PDFium,
pdftotext and pypdf, and uploaded by hand to Claude and ChatGPT, which are
asked to repeat each sentence. Only synthetic fixtures are uploaded. The
test passes if every reader returns every stand-in whole and inside its
own sentence. If Claude or ChatGPT fails that, S5 does not start, and the
author decides between placing stand-ins where the value was drawn and
another route. What the local readers do is recorded but does not stop
the work.

### 2. Decisions fixed here, so that no slice has to make them

1.  **The order numbers are given in.** Documents in the order of the
    project record; in a document, units by page, then by the start of
    their first run.
2.  **A unit's key** is `keyOf` of its text, as marks use today.
3.  **The text an entry stores** is the unit's text the first time it is
    numbered: the mark's text as marked, or the page's text over a joined
    range.
4.  **Where a stand-in's place ends.** At the left edge of the next kept
    letter on the same baseline, or of the next stage 1 box, less 0.15 of
    the font size. With nothing after it: at the page's crop box edge less
    one font size.
5.  **Squeezing** is a horizontal scale on the text only. The height does
    not change.
6.  **Helvetica's widths** for a stand-in come from the table the label
    code already has.
7.  **Numbering needs page text** only for a document that has two marks
    whose ranges overlap without one covering the other, or a drawn box
    over a text mark's boxes. Other documents are numbered from their
    marks alone.
8.  **The mode and the gate.** `mode.set` is refused while an apply, an
    approval, an add or a confirm of findings runs. While numbering runs,
    every command that changes marks is refused, as during an approval's
    planning.
9.  **The output tag** gains the mode and a count that goes up with every
    change to the table.
10. **A restored PDF's fonts.** A letter's font is taken as fixed width if
    its name says Courier or Mono, as serif if it says Times, Roman,
    Serif, Georgia or Garamond, otherwise sans; bold if its name says
    Bold. This picks a look; it reads no structure.
11. **A restored text file** is written as UTF-8 with the line endings
    the input had.
12. **New refusal and error codes:** `stand-ins-unreadable`, `not-text`,
    `restore-failed`. A PDF that needs a password uses the reader's
    `encrypted`; one that does not open uses `open-failed`.
13. **Packages:** `react-markdown` 10.1.0 and `remark-gfm` 4.0.1, pinned
    to those exact versions.

### 3. The code table

Proposed by this draft. A code is two to sixteen capital letters, differs
from every other code, and is not `TYPE` followed by letters, which is
kept for custom types. Checked against the schema's 73 types by a script
when this was written.

| Type id | Name the user sees | Code | Example |
| --- | --- | --- | --- |
| `other` | Redacted | none: always removed | |
| `person` | Person | `PERSON` | `PERSON_1` |
| `address` | Address | `ADDRESS` | `ADDRESS_1` |
| `email` | Email | `EMAIL` | `EMAIL_1` |
| `phone` | Phone | `PHONE` | `PHONE_1` |
| `date-of-birth` | Date of birth | `DOB` | `DOB_1` |
| `government-id` | Government ID | `GOVID` | `GOVID_1` |
| `financial-account` | Financial account | `ACCOUNT` | `ACCOUNT_1` |
| `payment-card` | Payment card | `CARD` | `CARD_1` |
| `ip-address` | IP address | `IP` | `IP_1` |
| `credential` | Credential | `CREDENTIAL` | `CREDENTIAL_1` |
| `url` | URL | `URL` | `URL_1` |
| `signature` | Signature | `SIGNATURE` | `SIGNATURE_1` |
| `photo` | Photo | `PHOTO` | `PHOTO_1` |
| `iban` | IBAN | `IBAN` | `IBAN_1` |
| `us-ssn` | SSN | `SSN` | `SSN_1` |
| `us-itin` | ITIN | `ITIN` | `ITIN_1` |
| `us-ein` | EIN | `EIN` | `EIN_1` |
| `us-ptin` | PTIN | `PTIN` | `PTIN_1` |
| `us-routing-number` | Bank routing number (US) | `ROUTING` | `ROUTING_1` |
| `us-bank-account` | Bank account number (US) | `USACCOUNT` | `USACCOUNT_1` |
| `us-passport` | Passport number (US) | `USPASSPORT` | `USPASSPORT_1` |
| `us-drivers-license` | Driver's license (US) | `USLICENSE` | `USLICENSE_1` |
| `us-npi` | NPI | `NPI` | `NPI_1` |
| `us-dea-number` | DEA number | `DEA` | `DEA_1` |
| `us-mbi` | Medicare Beneficiary Identifier | `MBI` | `MBI_1` |
| `uk-nino` | National Insurance number | `NINO` | `NINO_1` |
| `uk-nhs-number` | NHS number | `NHS` | `NHS_1` |
| `uk-utr` | UTR | `UTR` | `UTR_1` |
| `uk-vat-number` | VAT number (UK) | `UKVAT` | `UKVAT_1` |
| `uk-driving-licence` | Driving licence (UK) | `UKLICENCE` | `UKLICENCE_1` |
| `uk-passport` | Passport number (UK) | `UKPASSPORT` | `UKPASSPORT_1` |
| `uk-sort-code-account` | Sort code and account number | `SORTCODE` | `SORTCODE_1` |
| `uk-vehicle-registration` | Vehicle registration (UK) | `UKVEHICLE` | `UKVEHICLE_1` |
| `in-aadhaar` | Aadhaar | `AADHAAR` | `AADHAAR_1` |
| `in-aadhaar-vid` | Aadhaar Virtual ID | `AADHAARVID` | `AADHAARVID_1` |
| `in-pan` | PAN | `PAN` | `PAN_1` |
| `in-gstin` | GSTIN | `GSTIN` | `GSTIN_1` |
| `in-voter-id` | Voter ID (EPIC) | `VOTERID` | `VOTERID_1` |
| `in-passport` | Passport number (India) | `INPASSPORT` | `INPASSPORT_1` |
| `in-driving-licence` | Driving licence (India) | `INLICENCE` | `INLICENCE_1` |
| `in-vehicle-registration` | Vehicle registration (India) | `INVEHICLE` | `INVEHICLE_1` |
| `in-bank-account` | Bank account number (India) | `INACCOUNT` | `INACCOUNT_1` |
| `in-ifsc` | IFSC | `IFSC` | `IFSC_1` |
| `in-upi-id` | UPI ID | `UPI` | `UPI_1` |
| `in-tan` | TAN | `TAN` | `TAN_1` |
| `in-uan` | UAN | `UAN` | `UAN_1` |
| `in-abha-number` | ABHA number | `ABHA` | `ABHA_1` |
| `ca-sin` | SIN | `SIN` | `SIN_1` |
| `ca-business-number` | Business Number (Canada) | `CABN` | `CABN_1` |
| `ca-bc-phn` | BC Personal Health Number | `PHN` | `PHN_1` |
| `ca-bank-account` | Bank account number (Canada) | `CAACCOUNT` | `CAACCOUNT_1` |
| `ca-passport` | Passport number (Canada) | `CAPASSPORT` | `CAPASSPORT_1` |
| `ca-drivers-licence` | Driver's licence (Canada) | `CALICENCE` | `CALICENCE_1` |
| `au-tfn` | TFN | `TFN` | `TFN_1` |
| `au-abn` | ABN | `ABN` | `ABN_1` |
| `au-acn` | ACN | `ACN` | `ACN_1` |
| `au-medicare-number` | Medicare number (Australia) | `MEDICARE` | `MEDICARE_1` |
| `au-bank-account` | Bank account number with BSB | `AUACCOUNT` | `AUACCOUNT_1` |
| `au-passport` | Passport number (Australia) | `AUPASSPORT` | `AUPASSPORT_1` |
| `au-drivers-licence` | Driver's licence (Australia) | `AULICENCE` | `AULICENCE_1` |
| `bic` | BIC | `BIC` | `BIC_1` |
| `lei` | LEI | `LEI` | `LEI_1` |
| `isin` | ISIN | `ISIN` | `ISIN_1` |
| `cusip` | CUSIP | `CUSIP` | `CUSIP_1` |
| `crypto-wallet-address` | Crypto wallet address | `WALLET` | `WALLET_1` |
| `us-court-case-number` | Court case number (US) | `CASE` | `CASE_1` |
| `mac-address` | MAC address | `MAC` | `MAC_1` |
| `imei` | IMEI | `IMEI` | `IMEI_1` |
| `us-provider-tax-id` | Provider tax ID (US) | `PROVIDERTAX` | `PROVIDERTAX_1` |
| `health-insurance-member-id` | Health insurance member ID | `MEMBERID` | `MEMBERID_1` |
| `insurance-claim-number` | Insurance claim number | `CLAIM` | `CLAIM_1` |
| `prescription-number` | Prescription number | `RX` | `RX_1` |

### 4. Target files, by slice

Every file a slice creates or changes, with what changes and why. A
folder's `README.md` is changed by the slice that changes the folder; it
is listed once per slice.

#### S0a. The reading test

| File | | What and why |
| --- | --- | --- |
| `tests/oracle/make_fixtures.py` | Modify | Builders for the reading fixtures: sentences with one stand-in each, added at the end of the page's content as stage 2 will add them, at four widths. The same fixtures later serve S4 |
| `fixtures/reading-*.pdf` and their truth files | Create | The fixtures, generated; synthetic text only |
| `docs/designs/pseudonyms-and-restore/reading-test.md` | Create | The result table: reader by fixture by width, and the verdict against the stop rule |

#### S0b. Three facts about MuPDF.js

| File | | What and why |
| --- | --- | --- |
| `engine/pdf/glyphs.ts` | Modify | Read, per letter, whether it is drawn invisible and its fill colour, if the structured-text walk or a device gives them. If neither does, the file is left alone and the report says so |
| `engine/pdf/glyphs.test.ts` | Modify | One test per fact, on fixtures below |
| `tests/oracle/make_fixtures.py` | Modify | `ocr-layer.pdf` (invisible text over a picture of the same words), `coloured-text.pdf`, `box-edges.pdf` (a box that covers a letter fully, by its centre only, and by an edge only) |
| `fixtures/ocr-layer.pdf`, `fixtures/coloured-text.pdf`, `fixtures/box-edges.pdf` | Create | As above |
| `docs/designs/pseudonyms-and-restore/mupdf-facts.md` | Create | The three answers. The third fixes rule 5 of section 5 of the Technical Plan: which letters count as under a box |

#### S1. The model

| File | | What and why |
| --- | --- | --- |
| `engine/model/standIns.ts` | Create | The form of a stand-in and its parser; the code table; the code of a custom type; the two lists and their operations: find an entry by key and type, give a number, link, split off, the next number for a code, which stand-ins are in use |
| `engine/model/standIns.test.ts` | Create | The code table's form and uniqueness against the schema; custom codes and clashes; numbers never reused; link and split keep `given` unchanged |
| `engine/model/units.ts` | Create | The pure function from a document's marks, and page text where needed, to its units, by the seven rules; whether a document needs page text |
| `engine/model/units.test.ts` | Create | One case per overlap case A to I, the tie rule, runs over lines and pages, the baseline rule |
| `engine/model/restore.ts` | Create | The matcher and the restore of text: the places found, the restored text, the replaced ranges, the count |
| `engine/model/restore.test.ts` | Create | The table of what matches and what does not: case, the escaped underscore, a line break, emphasis, brackets, a possessive, `PERSON_1` beside `PERSON_10`, a line break before a digit, a space or hyphen, text not in the list |
| `engine/model/markTypes.ts` | Modify | The order of types for the tie rule: built-in types in schema order, then custom types by name |
| `engine/model/document.ts` | Modify | The `Mode` type and the `Replacement` type the worker takes |
| `engine/model/parse.ts` | Modify | A parser for `Replacement`, beside `parseEdit`, so a worker message with a wrong shape is refused |
| `engine/model/errors.ts` | Modify | The three new codes |
| `engine/model/README.md` | Modify | The new files and their invariants |

#### S2. The table and the mode

| File | | What and why |
| --- | --- | --- |
| `engine/core/formats/standIns.ts` | Create | Encoder and parser for `stand-ins.json`, version 1 |
| `engine/core/formats/standIns.test.ts` | Create | A file that parses; one that does not; one with a stand-in listed twice, which is refused |
| `engine/core/formats/README.md` | Modify | The new format |
| `engine/core/stored/standIns.ts` | Create | Read and write `.redactorator/stand-ins.json` through the Store. Missing is an empty table; unreadable is a problem, never an empty table |
| `engine/core/stored/projects.ts` | Modify | Only if moving or importing a project copies named files: the table's file joins them. Duplicating already copies the whole records folder |
| `engine/core/stored/README.md` | Modify | The new file and why it sits beside the tag folders |
| `engine/core/session/changes.ts` | Modify | Records for the mode, numbering started, numbers given, numbering failed, linked and split. `OutputTag` gains the mode and the table's count |
| `engine/core/session/slices/standIns.ts` | Create | The slice that holds the mode, the table, each document's units and the table's count |
| `engine/core/session/slices/index.ts` | Modify | The new slice joins `SessionParts` |
| `engine/core/session/slices/operation.ts` | Modify | The operation `numbering` |
| `engine/core/session/slices/README.md` | Modify | The new slice |
| `engine/core/session/effects/standIns.ts` | Create | Numbering: reads the page texts it needs through `readings.ts`, works out units, dispatches the new rows. Also link and split |
| `engine/core/session/effects/open.ts` | Modify | Opening a project reads the table |
| `engine/core/session/effects/save.ts` | Modify | When the table changed, it is written before the project record |
| `engine/core/session/effects/README.md` | Modify | The new effect and the write order |
| `engine/core/session/gate.ts` | Modify | The new commands; refusals while numbering runs and while the table is unreadable |
| `engine/core/session/selectors.ts` | Modify | `validOutput` compares the mode and the table's count. The published state gains the mode and the rows of the Stand-ins tab: stand-ins in use, their spellings, types and places |
| `engine/core/session/facade.ts` | Modify | `mode.set`, `standIns.link`, `standIns.split` |
| `engine/core/session/facade.test.ts` | Modify | Numbering order; kept entries after a mark goes; the same number on marking again; an unreadable table |
| `engine/core/session/output.test.ts` | Modify | A change of mode or of the table makes the output out of date |
| `engine/core/session/README.md` | Modify | The mode, numbering and the new commands |
| `engine/api/facade.ts`, `engine/api/state.ts`, `engine/api/errors.ts` | Modify | The Session's new commands, the new parts of the published state, the new codes |
| `engine/api/README.md` | Modify | The same |

#### S3. The switch and the Stand-ins tab

| File | | What and why |
| --- | --- | --- |
| `app/ModeSwitch.tsx` | Create | The two-position switch |
| `app/TopBar.tsx` | Modify | The switch joins the bar; controls are dimmed by the kind of tab in front |
| `app/useTabs.ts` | Modify | A tab is a document, the Stand-ins list or a restore result. Only document tabs are remembered. The Stand-ins tab is derived from the mode |
| `app/DocumentTabs.tsx` | Modify | Draws the three kinds; the pinned tab has no close button |
| `app/StandInsTab.tsx` | Create | The list, the search box, and the row selection that S9 uses |
| `app/ProjectView.tsx` | Modify | Shows the view for the tab in front |
| `app/useDocumentInEngine.ts` | Modify | Only a document tab opens a document in the engine |
| `app/errors.ts` | Modify | Words for `stand-ins-unreadable` |
| `app/README.md` | Modify | Tab kinds and the new files |
| `tests/e2e/stand-ins.spec.ts` | Create | Journeys 11 and 17; the tab comes and goes with the switch; numbers in the fixed order; search |
| `tests/e2e/top-bar.spec.ts` | Modify | The switch's place and name |
| `tests/e2e/app.ts` | Modify | Helpers: set the switch, open the Stand-ins tab, read its rows |

#### S4. The outside checker

| File | | What and why |
| --- | --- | --- |
| `tests/oracle/oracle/checks.py` | Modify | New checks. `stand-in`: the letters in a region spell exactly a given stand-in, in pdfminer and PDFium, and nothing else is there. `reads-as`: the file's text, without whitespace, is the expected text in both readers. `unmoved`: every word outside the given regions is where the input has it |
| `tests/oracle/oracle/__main__.py` | Modify | The checks join the list the spec names |
| `tests/oracle/tests/test_checks.py`, `tests/oracle/tests/test_manifest.py` | Modify | A negative control for each new check: a file that must fail it |
| `tests/oracle/make_fixtures.py` | Modify | Fixtures for S5 and S8, below |
| `tests/oracle/leak-vectors.json` | Modify | Each clean entry with a text mark gains the checks that judge it in Pseudonymise: `absent` for the value, `stand-in` for the place, `unmoved` for the rest. Entries with a box or the type Redacted are judged as today in both modes |
| `tests/oracle/README.md` | Modify | The new checks |
| `fixtures/pseudonym-*.pdf` and truth files | Create | A short value ("Al"); a value at a line end; a value on a tinted band with an underline; a value on rotated text; each overlap case A to I |
| `fixtures/ai-*.pdf` and truth files | Create | AI-style PDFs with known stand-ins, one per way generators place text: one text object with relative moves; a matrix per run; kerned arrays; one word per operator; a table cell; a stand-in split over two lines; an invented stand-in; a value with a letter no built-in font draws |

#### S5. Stage 2

| File | | What and why |
| --- | --- | --- |
| `engine/pdf-protocol/messages.ts`, `engine/pdf-protocol/parse.ts` | Modify | `apply` gains the optional replacements |
| `engine/pdf-protocol/README.md` | Modify | The same |
| `engine/pdf/write/standIns.ts` | Create | Stage 2's writer: delete each run's letters for text only, write each stand-in, save a full rewrite |
| `engine/pdf/write/standInCheck.ts` | Create | Stage 2's check, by the four rules of section 6 |
| `engine/pdf/write/check.ts`, `engine/pdf/write/redact.ts` | Modify | Only `export` is added to the functions stage 2 reuses: the missing and moved letter checks, the hex string, Helvetica's widths. No line inside a function changes, so the redaction path needs no new fixture |
| `engine/pdf/write/index.ts` | Modify | Exports stage 2 |
| `engine/pdf/write/README.md` | Modify | Stage 2, its check and its invariants |
| `engine/pdf/apply.ts` | Modify | With replacements: stage 1 on the removals, then stage 2 on its output. Without: as today |
| `engine/pdf/handler.ts` | Modify | Passes the replacements to `apply` |
| `engine/pdf/allowlist.ts`, `engine/pdf/allowlist-decisions.json` | Modify | Only if the structure check refuses the stand-in font's resource name |
| `engine/pdf/README.md` | Modify | The two stages |
| `engine/core/pdf-client/client.ts` | Modify | `apply` takes the replacements |
| `engine/core/pdf-client/README.md` | Modify | The same |
| `engine/core/session/effects/apply.ts` | Modify | In Pseudonymise: the removals as edits, the units as replacements, the tag with the mode. In Redact: as today |
| `tests/e2e/pseudonymise.spec.ts` | Create | Journeys 1, 3, 4, 5 and 13, each judged by the outside checker |
| `tests/e2e/overlap-stand-ins.spec.ts` | Create | One test per overlap case |
| `tests/e2e/leak-suite.spec.ts` | Modify | Runs each clean entry in both modes |
| `tests/e2e/preview.spec.ts` | Modify | Stage 2's refusals show where, as stage 1's do |
| `tests/e2e/oracle.ts` | Modify | Writes specs for the new checks |

#### S6. The eye, Download and words

| File | | What and why |
| --- | --- | --- |
| `app/useCleanedView.ts` | Modify | The words, the checked line and the file names per mode. A download no longer changes the stored download state |
| `app/StandInMarks.tsx` | Create | The dotted underline at each unit's place on a cleaned page, with the value, type and places on hover and on focus |
| `app/PageView.tsx`, `app/PageList.tsx` | Modify | Mount the underlines in Pseudonymise with the eye on |
| `app/Explorer.tsx` | Modify | The chip is removed |
| `engine/core/session/slices/marks.ts`, `engine/model/spread.ts`, `engine/core/session/facade.ts` | Modify | Nothing sets the download state to changed or downloaded any more. The stored field stays and keeps the value it was read with |
| `engine/model/project.ts`, `engine/model/README.md` | Modify | The field's comment says it is kept only for older builds |
| `tests/e2e/cleaned-view.spec.ts`, `tests/e2e/history.spec.ts`, `tests/e2e/spreading.spec.ts` | Modify | Assertions on the chip are removed; the eye and the file names are tested in both modes; journey 2 |
| `app/README.md` | Modify | The same |

#### S7. Restore from text

| File | | What and why |
| --- | --- | --- |
| `package.json`, `pnpm-lock.yaml` | Modify | `react-markdown` 10.1.0 and `remark-gfm` 4.0.1 |
| `engine/core/session/effects/restore.ts` | Create | Restore of text from the table's `given` list. It keeps nothing |
| `engine/core/session/facade.ts`, `engine/core/session/gate.ts` | Modify | `restore.text`; refused while the table is unreadable |
| `engine/api/facade.ts` | Modify | The same |
| `app/RestoreDialog.tsx` | Create | The text box, the file button, the project's name |
| `app/useRestore.ts` | Create | Holds restore results in memory, keyed by tab; reads a chosen file as UTF-8 and refuses one that is not |
| `app/RestoreTab.tsx` | Create | The result's view for text: formatted for a paste or `.md`, as it is for `.txt` |
| `app/RestoredMarkdown.tsx` | Create | The only file that imports react-markdown, loaded on demand: no raw HTML, links and pictures shown with their address and inert, the highlight plugin |
| `app/TopBar.tsx` | Modify | The Restore button; in a restore tab Download saves the result |
| `app/download.ts` | Modify | Saving a text file; the restored file's name |
| `app/useMessages.ts`, `app/Notifications.tsx` | Modify | The restored count and "not saved" |
| `app/errors.ts` | Modify | Words for `not-text` |
| `app/README.md` | Modify | The same |
| `tests/e2e/restore-text.spec.ts` | Create | Journeys 6, 7, 9, 10, 14, 15 and 16; a link that cannot be clicked; raw HTML shown as text |
| `tests/e2e/bundle.spec.ts` | Modify | The main bundle does not hold the markdown packages |
| `tests/e2e/network.spec.ts` | Modify | A restore session with a reply that holds a remote picture and a link sends no request |

#### S8. Restore into a PDF

| File | | What and why |
| --- | --- | --- |
| `.fallowrc.json` | Modify | The zone `pdf-restore` and its rules |
| `engine/pdf/restore/index.ts` | Create | Restore of one PDF: open, per page find, delete, draw; save; check |
| `engine/pdf/restore/find.ts` | Create | Stand-ins on a page, one line at a time, with the model's matcher |
| `engine/pdf/restore/draw.ts` | Create | A value at a stand-in's place: the built-in font by rule 10, the width rule, letters no font draws |
| `engine/pdf/restore/check.ts` | Create | Each value reads back; nothing else removed or moved |
| `engine/pdf/restore/README.md` | Create | The folder's contract |
| `engine/pdf-protocol/messages.ts`, `engine/pdf-protocol/parse.ts` | Modify | Requests to restore a PDF, draw a page of a result, and close a result; their replies |
| `engine/pdf/handler.ts`, `engine/pdf/state.ts`, `engine/pdf/render.ts`, `engine/pdf/messages.ts` | Modify | The worker routes the new requests and keeps restored documents by id. The project's worker never receives them |
| `engine/pdf/README.md`, `engine/pdf-protocol/README.md` | Modify | The same |
| `engine/core/pdf-client/client.ts` | Modify | A client for the restore worker, started on first use and ended with the last result |
| `engine/core/createEngine.ts`, `engine/core/ports.ts` | Modify | The engine takes a function that starts the restore worker, as it takes one for detection |
| `engine/host-browser/createBrowserEngine.ts`, `engine/host-browser/workerChannel.ts` | Modify | Starts a second worker from the PDF worker's script |
| `engine/core/session/effects/restore.ts`, `engine/core/session/facade.ts`, `engine/api/facade.ts` | Modify | `restore.pdf`, `restore.page`, `restore.close`; closing the Session ends the worker |
| `engine/core/README.md`, `engine/host-browser/README.md` | Modify | The same |
| `app/RestoreTab.tsx`, `app/useRestore.ts` | Modify | The view for a restored PDF, drawn page by page from the restore worker |
| `app/errors.ts` | Modify | Words for `restore-failed`, and for `encrypted` and `open-failed` in a restore |
| `tests/e2e/restore-pdf.spec.ts` | Create | Journey 8 on each AI-style fixture, judged with `reads-as` and `unmoved`; a stopped restore worker leaves the project's documents working |

#### S9. Linking

| File | | What and why |
| --- | --- | --- |
| `app/StandInsTab.tsx` | Modify | "Link as one" for ticked rows of one type; "Split off" on a spelling |
| `tests/e2e/linking.spec.ts` | Create | Journey 12: what new files write, what an old reply restores to, and splitting off |

#### S10. The exit

| File | | What and why |
| --- | --- | --- |
| `tests/e2e/round-trip.spec.ts` | Create | The round trips of section 5 |
| `engine/README.md` | Modify | The restore worker and the new zone |
| `docs/designs/pseudonyms-and-restore.md` | Modify | This design, brought in line with what building changed, with an appendix of those changes |

### 5. Round trips with no AI in the loop

1.  **Text.** Pseudonymise a fixture PDF in the browser. The test builds a
    reply from its stand-ins with each change of goal G4, restores it, and
    compares the result with an expected string.
2.  **PDF.** The AI-style fixtures are restored and judged by the outside
    checker.
3.  **The app's own file.** A pseudonymised PDF is given to Restore. At
    each place the restored text is the original's. This is a test only;
    the product does not do it.
4.  **After changes.** Download, then retype by approval, remove and mark
    again, link: the reply to the first file still restores.

### Verification Plan

*   **Compilation/Build**: `pnpm typecheck`, `pnpm build`.
*   **Unit Tests**: `vitest run`, with the new tables for the stand-in
    form, units, the matcher and the table's file format.
*   **Static Analysis & Linting**: `pnpm exec fallow architecture
    --boundaries` with the new zone, and `pnpm exec fallow audit`.
*   **Outside checker**: `pnpm test:tools`; every new check has a
    negative control that fails it.
*   **E2E/Integration**: `pnpm test:coverage` in Chrome. The leak suite
    passes for every clean entry in both modes. Each of the seventeen
    journeys and the nine overlap cases has a browser test. The network
    test sees no unknown request during a pseudonymise and restore
    session.
*   **Test Coverage Requirement**: none as a number. Every goal G1 to G10
    is shown by at least one browser test, named in the slice that builds
    it.
*   **By hand**: the reading test of S0a in Claude and ChatGPT; one real
    round trip with a synthetic case file at the end.

--------------------------------------------------------------------------------

*Drafted with EGM*
