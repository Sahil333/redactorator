# Stand-ins and restore: the design of Phase 5

*   **Author:** Sahil Chaddha
*   **Status:** Revised after two reviews, 1 December 2026. The fixes of
    the second review are applied. A light check against that review's
    list is the next step.
*   **Date:** 1 December 2026

This design was drafted from the Phase 5 brainstorm and then revised after
two reviews, each by eleven reviewers. The brainstorm's brief, the
reviewers' reports and the spikes' reports are working files and are not
part of the repository. Where they differ from this document, this
document takes their place. "The author" is the one person who owns this
product.

The author's decisions are recorded in the descriptions of the pull
requests that changed this file, in the repository `Sahil333/redactorator`.
The first is pull request 81. Section 12 of the Technical Plan lists the
decisions; the pull requests are where a reader can check them.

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
    text file or a PDF. The app puts the real values back instead of the
    stand-ins and shows the result.

The user chooses the output with a switch in the top bar, Redact or
Pseudonymise. The redacted output does not change. Marking, Auto mode,
approval and spreading work as they do today; the only change to them is
that a download is no longer recorded on the document.

The reader of a pseudonymised file is an AI tool. People may read it too,
but how it looks to a person is not a goal of this phase.

The author expects no outside users before the product's first release.
Phase 6 will add models that find names and link different spellings of
one person. It adds its links to the list of links this phase builds
(`links`, section 3 of the Technical Plan).

## Terms

**The product as it is**

*   **Mark:** a piece of text, or a drawn box, that the user or Auto mode
    chose to hide in a document. A text mark has a type, such as Person.
*   **The type Redacted:** the type a new mark has until the user chooses
    another. Its stored id is `other`.
*   **Approving a document:** the user's statement that its marks are
    right. Approval **spreads** the document's values: every other
    document of the project gets marks where the same values occur, and a
    value gets the same type in all of them.
*   **The eye:** the top-bar button that switches the pages between the
    original and the output.
*   **The download chip:** the label on a document in the documents list
    that says Not downloaded, Downloaded or Changed since download. The
    PRD calls it the changed-since-download status; the HLD calls it the
    stale flag.
*   **Working copy:** the copy of a document that the app prepared when it
    was added. Hidden content is already removed from it.
*   **The app's own check:** the check in `engine/pdf/write/check.ts` that
    runs on every file before it is shown or saved.
*   **The outside checker:** the program in `tests/oracle/` that judges
    output files in tests and shares no code with the app.
*   **Reader folder:** a folder inside a project's `.redactorator/` folder
    that holds what one way of reading PDFs produced, for example `pdf-3`.

**New in this phase**

*   **Mode:** Redact or Pseudonymise, the two positions of the switch.
*   **Stand-in:** the text the app writes instead of a marked value, such
    as `PERSON_1`. The PRD calls it a surrogate.
*   **Code:** the capital letters before the underscore in a stand-in:
    `PERSON` in `PERSON_1`. A refusal has a "refusal code", which is a
    different thing.
*   **Character:** any one drawn sign: a letter, a digit, punctuation or
    a symbol. A **letter** is a letter of any script. Where only A to Z is
    meant, this document says "A to Z".
*   **Value:** the text that stands for one thing, such as one person's
    name. Three more exact words are used where it matters:
    *   a **place** is one occurrence of a value in a document;
    *   a value's **identity** is its key and its type;
    *   a record's **text** is the text a stand-in restores to.
*   **Key:** a value's text after the app makes case, spacing and number
    grouping the same and drops, at its two ends, every character that is
    neither a letter nor a digit (`keyOf` in `engine/model/match.ts`). Two
    values with one key are the same value. A key does not include the
    type. A text with no letter and no digit has an empty key.
*   **Record:** one line of the table: a stand-in, the type, the key and
    the text it stood for.
*   **Given:** a value is given a stand-in when its record is added to the
    table. This happens once for each identity, and the record is never
    changed.
*   **Written with:** the stand-in a file writes for a value: its link's
    stand-in if it has a link, otherwise its own record's.
*   **Link:** a statement in the table that one value is written with
    another record's stand-in.
*   **Spelling:** what the Stand-ins tab calls each value that is written
    with one stand-in.
*   **Removal:** a mark that is deleted and boxed in both modes: a text
    mark of the type Redacted, a drawn box, or a text mark whose key is
    empty.
*   **Stretch:** one text mark that is not a removal, or several such
    marks whose ranges share a character, joined into one range. The
    characters at the range's two ends that are neither a letter nor a
    digit are not part of the stretch.
*   **Unit:** what a stretch becomes in a pseudonymised file: the
    characters to delete and the stand-in to write.
*   **Line box:** the box around a stretch's characters on one line, at
    the full height of the font. A **trimmed** line box is made lower so
    that it does not reach the letters of the line above (`trimmed` in
    today's writer). An **ink band** is the lower part of a line box,
    over the bodies of the letters; today's writer deletes the text under
    it.
*   **Run:** an unbroken row of a stretch's characters on one line that no
    removal's box covers. A stretch has several runs when it covers
    several lines, or when a removal's box sits in its middle.
*   **Space:** the area a stand-in may be written in: from the start of a
    run to just before the next thing on its line (section 6 of the
    Technical Plan). The blank between two words is called a "word
    space".
*   **In use:** a stand-in is in use while at least one unit in the
    project is written with it.
*   **Image:** a picture inside a PDF. "The page as an image" is a whole
    page drawn as a picture, which some AI tools read.
*   **Content stream:** the list of drawing instructions of a page. Some
    tools read a page's text in this order.
*   **The OCR case:** a scanned page whose text lies over an image of the
    same words.
*   **Slice:** one piece of the build, with its own pull request.

**Words from the codebase**

*   **The engine, the core, the Session:** the engine is everything
    under `engine/`. The core (`engine/core`) holds the Session: the
    object for one open project, with its state and its commands.
*   **Worker:** a background thread. The PDF worker runs MuPDF.
*   **The Session's gate:** the code that refuses a command while another
    operation runs (`engine/core/session/gate.ts`). The **commit gate** is
    a different thing: the hook that runs the audit before a commit.
*   **Leak list, leak entry, leak suite:** the leak list is
    `tests/oracle/leak-vectors.json`. Each leak entry names a fixture, a
    mark and what must hold for the output. The leak suite is the browser
    test that runs every entry and has the outside checker judge it.
*   **Auto mode:** the part of the app that finds values with rules and
    marks them.
*   **Baseline:** the line a row of letters stands on.
*   **The preview server:** the local server the browser tests run the
    built app on.
*   **The spikes:** two tests of a technique, each run in a session of its
    own; their code is not merged. One tested restore into a PDF with
    reflow. The other tested drawings under a pseudonymised value.
*   **PRD, HLD:** the product's requirements and its high-level design, in
    `docs/`.

## The Problem

A redacted file does not help an AI tool much. Every person is the same
black box, so the AI cannot tell the tenant from the landlord, and its
answer cannot be tied back to the people in the file. The user this
product is built for first, a lawyer or accountant who asks an AI about a
client's file, needs three things a redacted file cannot give:

1.  The AI can tell the parties apart and follow each one through the
    file, and through every other file of the same matter.
2.  The real values never reach the AI.
3.  The answer comes back with the real names in it.

Five things make this hard in this app.

*   **A PDF has no reflow.** Every run of text sits at fixed coordinates.
    A stand-in is almost never as wide as the value it replaces, and a
    real value is often several times as wide as its stand-in.
*   **An AI chat goes on after the marks change.** The user keeps working
    in the project after a download: a mark is removed, a type is
    changed, another document is approved. A reply that arrives later
    still holds the stand-ins of the earlier file.
*   **One person is written in several ways.** "Jane Roe" and "J. Roe" are
    two values. Until models link them in Phase 6, names are marked by
    hand.
*   **AI tools change what they are given.** A stand-in comes back with
    its capitals changed, in brackets, in bold, with a backslash before
    its underscore, with a possessive, or broken over two lines.
*   **The code that writes files is guarded.** The app's own check
    refuses a file that has text where a box should be. Any change to how
    a file is written needs a leak fixture that the outside checker
    judges.

## Goals

Each goal is a statement a test can show to be true or false.

*   **G1. Two outputs from one set of marks.** A marked PDF downloads in
    both modes. One document can be downloaded both ways. A file can be
    refused in one mode and made in the other (section 6 of the Technical
    Plan). Text that is turned by an angle other than a quarter turn may
    be refused, as it may be in Redact today.
*   **G2. Nothing marked is left.** In a pseudonymised PDF the outside
    checker finds every marked value gone from the text, each stand-in as
    text at the position of its value, and no image showing under a value.
    A file in which a drawing other than a plain line or rectangle lies
    under a value is refused, because the drawing could show the value.
    The file has no hidden content, as a redacted file has none. The leak
    suite passes in both modes. Punctuation at the two ends of a mark is
    not part of the value and stays (section 5).
*   **G3. The redacted output does not change.** For every entry of the
    leak list, the file written in Redact has the same page content and
    the same image pixels before and after this phase.
*   **G4. One stand-in per value and type, across the project.** The same
    value with the same type is written with the same stand-in in every
    document.
*   **G5. A reply as text restores exactly.** A pasted reply or a `.txt`
    or `.md` file restores when stand-ins come back with changed
    capitals, brackets, quotes, emphasis, a possessive, a backslash before
    the underscore, or a line break inside that is not between two
    digits. `PERSON_1` is never matched inside `PERSON_10`. Text shaped
    like a stand-in that the project did not give is left as it is.
*   **G6. A reply as a PDF restores.** In a PDF the AI made, each intact
    stand-in is replaced by its value. A stand-in is **intact** when all
    its characters are on one line and the matcher finds it in that
    line's text. Three kinds of intact stand-in are left as they are: one
    whose value holds a character no available font can write; one that
    ends a line when the next line starts with a digit; and one whose
    restored value fails restore's check. pdfminer and PDFium both read
    each restored value at the position its stand-in had. Nothing else on
    the page moves.
*   **G7. An old reply still restores.** A stand-in that has gone out of
    use still restores to the text it stood for. A value that is marked
    again is written with the stand-in it had. A stand-in, once given to
    a value, is never given to another value. A link does not change
    this: a linked value is written with another record's stand-in and
    keeps its own record.
*   **G8. The user can see which stand-in is which.** On the pseudonymised
    page and in the Stand-ins tab, while the switch is on Pseudonymise.
    Never in the marks panel.
*   **G9. The user can link spellings.** Linking changes what new files
    write. It never changes what an older reply restores to.
*   **G10. Overlapping marks have a defined outcome.** Each of the nine
    overlap cases has a browser test.
*   **G11. Nothing of a restore is stored or sent.** A reply, and the
    restored result, are held in memory only and are gone on reload. No
    request carries any of it.

## Non-Goals

All decided by the author.

*   **Real-looking fake values.** Not before the first release.
*   **Scanned PDFs and images without a text layer.** Phase 7.
*   **Text files as documents.** No redaction or pseudonymising of `.txt`
    or `.md` in this phase. They are an input for restore only.
*   **Pasted text as a document.**
*   **Copying a pseudonymised file's text to the clipboard.**
*   **Linking spellings automatically.** Phase 6.
*   **Reflow when restoring into a PDF.** A piece of its own after
    Phase 5. In this phase a value is fitted into its stand-in's space.
*   **Mixing Redact and Pseudonymise by type inside one download.**
*   **A stand-in the user can rename.**
*   **A project code inside stand-ins.** `PERSON_1` exists in every
    project. Restoring in the right project is the user's responsibility.
*   **Reporting stand-ins the project does not know,** or proving that a
    restore was right.
*   **Finding a stand-in that is out of use.** The Stand-ins tab lists
    stand-ins in use only.
*   **Restoring stand-ins that the AI's PDF split** or drew in an unusual
    way.
*   **Removing scripts and actions from the AI's PDF.**
*   **Refusing a pseudonymised PDF because a stand-in fits badly.**
*   **A box for the user's own question to the AI.**
*   **Restoring each pseudonymised file inside the product as a check.**
*   **A new project format version or a migration.**
*   **Deleting a drawing that lies under a pseudonymised value.** Such a
    file is refused when the drawing is not a plain line or rectangle.
*   **Matching the style of the text around a restored value.** Issue 82
    of the repository.
*   **A guard against text in a source document that already looks like a
    stand-in.**
*   **A prompt to back up the table after pseudonymising.**
*   **Keeping a list of stand-ins outside the project folder.**
*   **How a pseudonymised PDF looks to a person.**
*   **Tidying the top bar.**

## Open Questions

*   **Q1. In which reading order do AI tools read a pseudonymised PDF?**
    Not tested. The writer adds each stand-in at the end of its page's
    content stream. The first spike reported that pdfminer and PDFium read
    text added that way after the rest of the page, not where it is
    drawn. If Claude and ChatGPT do the same, each stand-in has to be
    written at the point in the content stream where its value was. Slice
    S0a settles this, and slice S3, the writer, waits for it. The order of
    fallbacks, if S0a fails, is in the Risks section. No fallback is
    designed before S0a reports. This question is about reading order.
    Goal G6 is about position on the page, which both readers report
    correctly.
*   **Q2. Which fonts are inside the MuPDF build, and what can they
    draw?** Restore into a PDF draws real values with them, one font for
    each script. The first spike reported Latin with accents, Greek,
    Cyrillic, Chinese, Japanese and Korean; the repository has no record
    of it. Slice S0b settles this, and slice S6 waits for it.

Slice S0b also tests four facts about MuPDF.js that the writer and one
test rely on. They are not open questions of the design: each has a rule
for what happens if the answer is bad (section 1 of the Detailed
Implementation Plan).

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
    dotted underline that exists only in the app. Hovering one shows its
    spellings, its type and its places. Setting the switch to Redact
    shows the redacted file instead.

### CUJ 3: The same person in two documents

*   **Given**: "Jane Roe" is marked as Person in document A, and A is
    approved, so the mark has spread to document B.
*   **When**: the user downloads A and B pseudonymised.
*   **Then**: both files write `PERSON_1` for "Jane Roe".

### CUJ 4: A mark that is always removed

*   **Given**: a document with a value marked with the type Redacted, and
    a box drawn over a signature.
*   **When**: the user downloads it pseudonymised.
*   **Then**: both are removed and boxed as in Redact. The app says
    nothing about it beyond the line after the check.

### CUJ 5: A name inside an email address

*   **Given**: "jane.roe@example.com" is marked as Email, and a second
    mark covers "jane.roe" inside it.
*   **When**: the user downloads the document pseudonymised.
*   **Then**: the file holds one stand-in there, the email's.

### CUJ 6: Restore a pasted reply

*   **Given**: a project whose table has `PERSON_1` for "Jane Roe".
*   **When**: the user opens Restore, pastes a reply whose source is
    `**PERSON\_1**'s lease ends in May`, and confirms.
*   **Then**: a new tab shows "Jane Roe's lease ends in May", formatted,
    with "Jane Roe" in bold and highlighted. A notification says "Restored
    1 stand-in. This result is not saved." The user can download the
    result.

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
*   **Then**: the tab shows the same PDF with "Jane Roe" drawn where the
    stand-in was. The value uses the free space up to one word space
    before the next character on its line, and is squeezed in width if it
    still does not fit.
    Nothing else on the page has moved. A stand-in that the file split
    over two lines is left as it is.

### CUJ 9: A reply that arrives after the marks changed

*   **Given**: document B was downloaded pseudonymised with `PERSON_4`
    for "Harlow House". Later the user approved document A, where "Harlow
    House" is an Address, so B's marks became Address and new files write
    `ADDRESS_1`.
*   **When**: the user restores a reply to the earlier file, which holds
    `PERSON_4`.
*   **Then**: `PERSON_4` restores to "Harlow House".

### CUJ 10: Remove a mark and mark again

*   **Given**: "Sam Okafor" is marked, and a pseudonymised file was made,
    so the value has `PERSON_5`.
*   **When**: the user removes the mark, later marks "Sam Okafor" again
    as Person, uses undo and redo several times in between, and makes a
    pseudonymised file again.
*   **Then**: the file writes `PERSON_5`. No other value was given that
    stand-in.

### CUJ 11: Look up a stand-in read in a reply

*   **Given**: the user reads `PERSON_12` in an AI reply in another
    window, and `PERSON_12` is in use in the project.
*   **When**: the user sets the switch to Pseudonymise, opens the
    Stand-ins tab pinned first in the tab row, and types `PERSON_12` in
    its search box.
*   **Then**: the row shows its spellings, its type and where it occurs.
    Nothing in the project has changed.

### CUJ 12: Link two spellings

*   **Given**: the switch is on Pseudonymise, and the Stand-ins tab lists
    `PERSON_1` for "Jane Roe" and `PERSON_12` for "J. Roe".
*   **When**: the user chooses "Link others into this" on the `PERSON_1`
    row, ticks the `PERSON_12` row, and confirms.
*   **Then**: one row shows `PERSON_1` with both spellings. New files
    write `PERSON_1` for both, and it restores to "Jane Roe". A reply to
    an older file still restores `PERSON_12` to "J. Roe". "Split off" on
    "J. Roe" makes new files write `PERSON_12` for it again.

### CUJ 13: A value over an image

*   **Given**: a scanned PDF whose text lies over an image of the page,
    with a name marked as Person.
*   **When**: the user downloads it pseudonymised.
*   **Then**: the image's pixels under the name are blanked, a patch is
    painted there, and the stand-in is written on the patch. The outside
    checker finds no ink of the name in the image.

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

### CUJ 17: The first pseudonymised file of a project

*   **Given**: a project with marks in three documents and no stand-in
    yet. The switch is on Redact, and there is no Stand-ins tab.
*   **When**: the user sets the switch to Pseudonymise, and then turns
    the eye on.
*   **Then**: setting the switch changes nothing in the project. The
    Stand-ins tab appears first in the tab row, empty, with a line that
    says when stand-ins are given. Turning the eye on gives a stand-in to
    every value in all three documents, in the order of the documents and
    then of the pages; saves the table; and then shows the pages. The tab
    now lists the stand-ins. A document whose marks are not yet placed is
    left out and gets its stand-ins the next time a file is made.

### CUJ 18: The table cannot be saved

*   **Given**: the switch is on Pseudonymise, and the project's folder
    can no longer be written.
*   **When**: the user turns the eye on.
*   **Then**: no pseudonymised file is shown or saved. A message says the
    project could not be saved. The eye stays off. This holds also when
    the file needs no new stand-in.

### CUJ 19: The table cannot be read

*   **Given**: a project whose `stand-ins.json` is damaged.
*   **When**: the user opens the project.
*   **Then**: the project opens and Redact works. A notice says the
    stand-ins file cannot be read. Making a pseudonymised file, linking
    and Restore are refused. The file on disk is not changed.

### CUJ 20: A value on a drawing

*   **Given**: a PDF whose visible name is drawn as shapes, with a hidden
    text layer over it, and the name marked as Person.
*   **When**: the user turns the eye on in Pseudonymise.
*   **Then**: no file is made. A message names the page and says a marked
    value lies on a drawing. The page shows where. In Redact the same
    document can still be made. A value on a form's underline, or inside
    a table drawn with straight lines, is not refused.

### CUJ 21: A mark with punctuation at its end

*   **Given**: the user double-clicked "Roe," in "signed by Jane Roe, on
    3 May" and widened the mark to "Jane Roe,", comma included.
*   **When**: the user downloads the document pseudonymised, and later
    restores a reply that says `PERSON_1's lease`.
*   **Then**: the file reads "signed by `PERSON_1`, on 3 May": the comma
    stays. The reply restores to "Jane Roe's lease", with no comma.

## Technical Plan (Architecture)

Section 12 lists the author's decisions and the proposals of this
document that the author approved. The body does not repeat who decided.
A reference such as "section 6" means a section of this Technical Plan.
The Detailed Implementation Plan has its own sections and its own list of
decisions, numbered D1 to D19.

### 1. The shape

```text
 marks (unchanged)                      a reply from the AI
      |                                        |
      v                                        v
 [stretches]  overlap rules           [matcher]  finds stand-ins
      |                                    |     in text or on a PDF page
      v                                    v
 [table of stand-ins] <--------------- looks up every stand-in ever given
      |   given when a file is made        |
      v                                    +--> text:  restored source
 [one writer]                              |           -> markdown view
   per edit: a box, or a stand-in          +--> PDF:   restore worker
      |                                                value written in place
      v                                                -> PDF view
 [one check]
      |
      v
 redacted PDF or pseudonymised PDF
```

Left side: making a file. Right side: Restore. They share two things: the
table of stand-ins, and the step that writes text into an area on a page.
Nothing on the right side is stored.

### 2. The mode

*   The Session holds the mode. It is state that is never stored: no
    file of the project records it, and a project opens in Redact.
*   One command sets it: `session.output.setMode(mode)`. The switch calls
    that command. Setting the mode changes nothing else in the project and
    writes nothing to disk.
*   `session.output.apply()` and `session.output.bytes()` keep the forms
    they have today. They make and return the file for the Session's
    mode.
*   The engine keeps one checked file. Its cache key (`OutputTag` in
    `engine/core/session/changes.ts`) gains the mode, and in Pseudonymise
    the table's revision. So a change of mode makes the kept file out of
    date in both directions, and a new record, a link or a split makes a
    pseudonymised file out of date. A redacted file does not depend on
    the table.
*   Because the engine itself decides that the kept file is out of date
    (`validOutput` in `engine/core/session/selectors.ts`), every reader
    of the kept file follows the mode: the published state, `bytes()`,
    and the viewer's page drawing. With the eye on, a change of mode
    makes the app ask for the other file, through the loop it already
    has for a file that went out of date.
*   Marking, Auto mode, approval, spreading, undo and redo do not read the
    mode. Undo does not undo a change of mode.

### 3. The table of stand-ins

**Where it lives.** In a file of its own:
`<project folder>/.redactorator/stand-ins.json`. It sits beside the reader
folders, not inside one, because a stand-in depends on a value's text and
type and not on how a build reads a PDF. An older build never touches it.
Duplicating, moving and importing a project copy the whole folder, so the
file goes with it.

**What it holds.**

```text
{
  format: "redactorator-stand-ins", version: 1,
  given: [ { standIn: "PERSON_1", type, key, text }, ... ],     // only ever grows
  links: [ { type, key, standIn: "PERSON_1" }, ... ]            // set by Link, removed by Split off
}
```

*   `given` is every stand-in ever given, each with its type, its key and
    the text it stood for: the stretch's text (section 5), which has no
    punctuation at its two ends. A record is never changed or removed.
    There is one record for each pair of key and type.
*   `links` says that a value is written with another record's stand-in.
*   Everything else is worked out when the file is read:
    *   **What a value is written with:** its link's stand-in if it has a
        link, otherwise its own record's stand-in.
    *   **A stand-in's spellings:** its own record's text, then the text
        of every value linked to it.
    *   **A custom type's code:** the code of that type's records.
    *   **The next number for a code:** the highest number in `given` for
        that code, plus one.
*   The table has a revision in memory: a number that goes up by one with
    each new record, each link and each split. It is not stored.

**What the parser refuses.**

*   A `format` or a `version` other than the ones above. A file written
    by a later build is refused, not guessed at.
*   A stand-in listed twice, or a key and type listed twice, in `given`.
*   A stand-in that is not in the form of section 4.
*   Two records of one type whose stand-ins have different codes.
*   A key and type listed twice in `links`.
*   A link whose stand-in has no record, or whose type differs from that
    record's.
*   A link for a key and type that has no record.
*   A link to a stand-in whose own value has a link. Links are never
    chained.

**When the file is read.** When the project opens, together with the
project record (`engine/core/library/effects/open.ts`), so the Session has
the table from its first state.

*   A file that does not exist is an empty table.
*   A file that exists and cannot be used is **unreadable**: the parser
    refuses it, or reading it fails for any reason other than "no such
    file". The Session then holds "unreadable" where it would hold the
    table.
*   An unreadable file is never replaced by an empty table, and nothing
    writes to it. Replacing it would give old stand-ins to new values.
*   The project opens and Redact works. Making a pseudonymised file,
    linking, splitting and Restore are refused with
    `stand-ins-unreadable`. A notice names the file. It is raised once the
    project has opened and stays until the project closes.

**When a stand-in is given.** When a pseudonymised file is made: the eye
or Download, in Pseudonymise. The steps run in this order, for the state
of the project that the Session's gate allowed the operation for:

1.  If the table is unreadable, the operation is refused with
    `stand-ins-unreadable`.
2.  The stretches of every ready document are worked out from its marks
    (section 5), and every unit with no record gets one. A document is
    **ready** when its marks have been placed on its pages since the
    project opened and, if it has two marks that partly overlap, its
    stored page text can be read. A document that is not ready is left
    out; its values get their stand-ins the next time a file is made. In
    a ready document, a mark that has lost its position is left out.
3.  New records are added in this order: documents as the project lists
    them, then pages, then the position of the stretch on the page.
4.  The table, if it gained a record, is queued for saving. Then the
    engine waits until every queued save has finished (`flush` in
    `engine/core/session/effects/save.ts`). It waits every time, whether
    or not this operation added a record, because an earlier save may
    have failed and left a record in memory only.
5.  If `flush` does not report success, no file is made, and the refusal
    is the existing `save-failed`. `flush` also fails when another
    pending file of the project cannot be saved; the refusal is the same.
6.  The cache key is built, and the file is written from that same
    state. The state is not read a second time. A mark made in the
    meantime changes the document's edit count, so the new file is out of
    date as soon as it is made, and the app asks for another, as it does
    today.

For the open document, a mark that has lost its position refuses the file
with `mark-lost`, as today.

Steps 4 and 5 are the rule that keeps a stand-in from being given twice:
no pseudonymised file leaves before the records it uses are on disk. The
order in which the table and the project record are written does not
matter.

All of this happens inside the existing operation of making a file. There
is no separate numbering operation. While it runs, the Session's gate
refuses exactly the commands it refuses today while a file is made.

**In use.** A stand-in is in use while some unit in some document is
written with it. This is worked out from the marks, kept in memory and
never saved. The Stand-ins tab lists stand-ins in use. Restore reads all
of `given`.

**Removing and marking again.** Removing a mark changes nothing in the
table. A value that is marked again has its record, so it is written with
the same stand-in. Undo and redo change marks only.

**A change of type.** A record is found by key and type. A value that
becomes another type gets another record and another stand-in the next
time a file is made. The old record stays and still restores.

**Linking.** The user chooses the stand-in that survives, then the others
that merge into it (section 8). Only stand-ins of one type can be linked.

*   *Link:* every value written with one of the other stand-ins gets a
    link to the surviving stand-in. "Every value" means every record in
    `given`, whether or not it is in use, so a value that is marked again
    later keeps its link.
*   Links are never chained. A stand-in whose own value is linked away is
    not in use, so the tab cannot offer it as the one that survives.
*   *Split off,* on a spelling that is not the stand-in's own: its link is
    removed. It is then written with its own record's stand-in again.
*   A link is for the whole project and takes effect at once.
*   Link and Split off are not steps of undo. Split off is how a link is
    reversed.
*   The table's links have nothing to do with a mark's `linkId`, which
    pairs a label with its value in a document.
*   After a link, a place that held "J. Roe" is written as `PERSON_1`, and
    `PERSON_1` restores to "Jane Roe", the text of its own record. A
    reply to an older file still holds `PERSON_12`, which restores to
    "J. Roe".
*   Phase 6 adds links from a model to the same list.

### 4. The form of a stand-in

`<CODE>_<number>`: capital letters A to Z, one underscore, then digits with
no leading zero. A code has two to sixteen letters, no digit and no
underscore, so the underscore always separates the code from the number.

*   **Built-in types.** The code table gives each of the 72 built-in types that
    can be pseudonymised a short code: `person` is `PERSON`, `us-ssn` is
    `SSN`, `uk-nino` is `NINO`. The type Redacted (`other`) has none. No
    two types share a code, and a code never changes once a build has
    shipped it. The table is in section 3 of the Detailed Implementation
    Plan.
*   **Custom types.** The name's letters A to Z in capitals, everything
    else dropped, cut to sixteen letters. If fewer than two letters are
    left, or the result is a built-in code, another custom type's code, or
    `TYPE` followed by letters, the code is the first free one of `TYPEA`
    to `TYPEZ`, then `TYPEAA` onwards. A custom type's code is fixed by
    its first record, so a later change of the type's name does not
    change it. The name of a custom type is therefore written into
    pseudonymised files.
*   A stand-in is stored as the text that was written. No code builds a
    stand-in from a type a second time.

### 5. From marks to stretches

A pure function in `engine/model` works out a document's stretches from
its marks.

1.  Text marks of the type Redacted, and drawn boxes, are **removals**.
    They are written as they are today, in both modes. So is a text mark
    whose key is empty, because it has no letter and no digit, in any
    script, for a stand-in to replace.
2.  The other text marks are grouped into **stretches**: marks whose
    ranges on a page share a character, chains included. A mark that runs
    over two pages keeps both parts in one stretch. The stretch is the
    joined range without the characters at its two ends that are neither
    a letter nor a digit. Those end characters are kept in the file, as
    the punctuation beside a mark made by Auto mode is kept today.
3.  A stretch's **text**: when one mark covers the whole stretch, that
    mark's text, without those end characters. Otherwise the page's
    stored text over the stretch's range. Parts on two pages are joined by
    one space, as a mark's own text is.
4.  A stretch's **type**: the type of the mark with the most characters in
    the stretch. On a tie, the type that comes first in the app's list:
    built-in types in the schema's order, then custom types by name.
5.  A stretch's **key** is the key of its text.

A stretch stands for its whole text, also where a removal covers part of
it. Where its stand-in is written is decided when the file is written
(section 6), because that needs the characters' positions on the page.

Two examples of rule 2. A mark on "Jane Roe," gives the stretch "Jane
Roe"; the file reads `PERSON_1,`. A mark on "(555) 123-4567" gives the
stretch "555) 123-4567"; the file reads `(PHONE_1`, and a restore puts
"555) 123-4567" after the bracket that stayed.

**In Redact nothing of this applies.** Every mark is a text or box edit
and every marked character is deleted, as today.

The nine overlap cases:

| Case | What happens |
| --- | --- |
| A. One mark inside another | The stretch is the outer mark (rules 2 and 3) |
| B. Same characters, two types | One stretch; the tie rule gives its type (rule 4) |
| C. Partial overlap, one type | One stretch with the joined text (rule 3) |
| D. Partial overlap, two types | One stretch; rule 4 gives its type |
| E. A chain | One stretch (rule 2) |
| F. A removal covers part of a stretch | The removal is written as a box. The characters of the stretch outside the box are replaced by one stand-in that stands for the whole text (section 6) |
| G. Over a line or page break | One stand-in, written once, in the widest run (section 6) |
| H. Overlap in one document only | Each document has its own stretches |
| I. A value only inside stretches | Its mark makes no stretch of its own, so it gets no record until it occurs outside one |

One more outcome is found only when the file is written, because it needs
the boxes on the page: **a stretch with no run.** A removal's box covers
every character of the stretch, for example a mark of the type Redacted
over a whole Person mark. Its characters are deleted with the removal and
no stand-in is written for it there. The value keeps the record it was
given. That is harmless: the stand-in is written wherever the value
occurs outside a removal, and restores as usual.

### 6. Writing a file

**One writer for both modes.** The writer never learns the mode. The core
turns each mark into an edit, and each edit says what replaces it. Today
an edit is a text edit or a box edit, both replaced by a box. This phase
adds a third kind:

```text
Edit =
  | { kind: "text";    page, start, end, text, label }       // as today
  | { kind: "box";     page, box, label }                    // as today
  | { kind: "standIn"; standIn, parts: [ { page, start, end, text }, ... ] }
```

*   In Redact, the core sends every mark as a text or box edit, as today.
*   In Pseudonymise, it sends each removal as a text or box edit, and each
    unit as a `standIn` edit with one part for each page the stretch
    covers.
*   A part's range is the stretch's range on that page, so it never
    includes the end characters that rule 2 of section 5 leaves out.
*   The parser refuses a `standIn` edit whose stand-in is not in the form
    of section 4, that has no part, or whose part has `start` not before
    `end` or an empty `text`.
*   With no edit at all, the working copy is the file, as today.

**What the worker does.** It works on every page that has a removal or a
part of a `standIn` edit. A page with no `standIn` edit goes through steps
1, 5, 6 and 8 only, and in them only what the worker does today, so it is
written exactly as today. Steps 2, 3, 4 and 7, and the stand-in parts of
steps 5 and 8, are new.

1.  **Removals.** Each text and box edit becomes a box to draw, the area
    its text is deleted from, and its label, as today.
2.  **The guard.** For each part of a `standIn` edit, the page's text at
    the part's range must be the part's `text`, or the file is refused
    with `mark-lost`. This is the existing guard
    (`engine/pdf/write/redact.ts`, `textAreas`). It gives the stretch one
    line box and one ink band for each line it covers. Each line box is
    then trimmed as today's writer trims a box (`trimmed`), so that it
    does not reach the letters of the line above. From here on, "line
    box" means the trimmed one.
3.  **Runs.** A character of the stretch is outside every run if a
    removal's box overlaps its ink or holds the centre of its box. This is
    the test the app's own check already uses for a character under a
    box. The other characters form runs: one run for each unbroken row of
    them on a line. Two runs of one stretch on one baseline, with no
    removal's box and no kept character between them, count as one run.
4.  **The stand-in's space.** The stand-in is written once, in the widest
    run of all the stretch's parts. For a stretch on two pages the worker
    measures the runs on both pages before it writes either page. A
    stretch with no run gets no stand-in.
    *   The space starts where the run starts.
    *   It ends at whichever of these comes first in the text's
        direction: the next kept character whose ink is level with the
        run; the next removal's box; the start of the next unit's space.
        A character is level with the run when its ink band and the run's
        overlap in height. So a small raised number after a name, or text
        on a slightly different baseline, also ends the space.
    *   It ends one word space before that point. A word space is 0.278
        of the font size.
    *   It is never narrower than its run. Where the word space would cut
        into the run, it is dropped.
    *   With nothing after it, it ends one font size before the page's
        edge.
5.  **Deleting text.** One pass deletes the text under every removal's
    area and under every ink band of every stretch, with MuPDF's
    redaction applied to text only. Every character of a stretch is
    deleted, whether or not it is in a run. As today, the empty list of
    annotations that this leaves on the page is removed.
6.  **Under the boxes.** One pass over the removals' boxes blanks image
    pixels and removes drawings that a box covers whole, as today.
7.  **Images under a stretch.** For each line box of a stretch that
    overlaps an image, one pass blanks that image's pixels under the box.
    No drawing is removed or changed in this pass.
8.  **Drawing.** One piece of content is added at the end of the page, in
    this order: a white patch over each line box of step 7; then the
    removals' boxes and labels, as today; then each stand-in as text.
    Patches come first, so a patch never covers a removal's box or its
    label.

Then the file's metadata is removed and the file is saved whole, as today.

**How a stand-in is written.**

*   **Font:** Helvetica, not embedded, the font labels use today, under
    the same resource name. Stand-ins are plain ASCII, so it can write
    every one. No font is shipped. The font is added to every page that
    gets a label or a stand-in.
*   **Size, baseline and direction:** those of the run's first character.
*   **Colour:** that of the run's first character; black on a patch.
    MuPDF.js gives each character's colour when it reads a page.
*   **Width:** if the stand-in at its natural width is wider than its
    space, it is squeezed along its baseline to fit. Its height never
    changes. It is never refused for its fit.

**The check.** One check judges removals and stand-ins. It works on the
same pages as the writer. It refuses the file, with a refusal code, a page
and boxes and never text, when any of these fails. On a page with no
`standIn` edit, rules 1, 2, 3, 5 and 6 judge exactly what they judge
today, and rules 4 and 7 have nothing to judge.

1.  The file has the structure a cleaned file must have.
2.  Every character that no deleted area touches is still at its
    position: none removed, none moved. The deleted areas are the
    removals' text areas, as today, and the ink bands of every stretch.
3.  Under each removal's box: no kept character, and the characters
    centred in it spell its label, or nothing.
4.  For each unit: the characters centred in the box its stand-in is
    drawn in spell its stand-in, and no other character's ink overlaps
    that box. In every line box of its stretch, the stand-in's own line
    included, no other character is centred, and none has ink, outside
    the removals' boxes. For a stretch with no run the second sentence is
    the whole rule.
5.  No image shows anything under a removal's box or under a stretch's
    line box. This is today's image test, given both lists of boxes.
6.  No removal's box covers part of a drawing it may not, as today. The
    patches of step 8 are rectangles of our own and are left out, as our
    own boxes are today.
7.  No drawing other than a plain rectangle or a single straight line
    touches a stretch's line box. "Touches" means that the drawing's
    outer bounds overlap the box, the test rule 6 uses. Our own boxes and
    patches are left out.

Rules 4 and 5 refuse with `check-failed` and the page. Rule 7 refuses with
a refusal code of its own, `drawing-under-value`, the page and the
stretch's line box.

**Why rule 7.** A PDF can draw a visible name as shapes and carry a hidden
text layer over it. The user marks the name through the text layer. The
writer deletes the text and writes the stand-in, but the shapes would
still show the name. A plain rectangle or a straight line cannot show a
value, so those pass: a form's underline, a table's lines, a tinted band,
a strike-through. Any other drawing under a value refuses the file. The
second spike tested deleting such drawings and writing the stand-in in
their place. It reported that this leaves a letter visible when the text
layer is narrower than the drawn name, where refusing alone refuses. So
nothing under a value is deleted except its text and image pixels.

Rule 7 judges a drawing by its outer bounds, as rule 6 does. A value
inside a frame with rounded corners, or on a logo, is refused too,
although it shows nothing of the value.

**What differs between the modes.** A value over a drawing.

*   In Redact, its box removes a drawing it covers whole. The file is
    refused if the box covers part of a drawing that is not a plain
    rectangle or a straight line.
*   In Pseudonymise, no drawing is removed. A plain rectangle or a
    straight line under a value stays. Any other drawing under a value
    refuses the file.

So a file can be refused in one mode and made in the other.

**The reply.** The worker's reply to `apply` gains the list of stand-ins
it wrote, each with its page, the box it is drawn in and its stand-in. The
app draws its underlines from this list.

**Reading order (Q1).** Stand-ins are added at the end of a page's content
stream. Slice S0a tests whether AI tools read them in reading order. The
writer is built after S0a reports.

### 7. Restore

**The matcher.** One pure function in `engine/model` takes text and the
records of `given` and returns the stand-ins it finds. The matcher for
values is not reused: it drops spaces between digits, which would read
"PERSON_1 5 years" as `PERSON_15`.

*   A stand-in matches by its own characters, with capitals or small
    letters.
*   The underscore may have a backslash before it, as markdown writes it.
*   One line break may sit inside the stand-in, but not between two
    digits. So "PERSON_1" at the end of a line, followed by "5 days", is
    never read as `PERSON_15`. A line break is a line feed, or a carriage
    return and a line feed together.
*   Before the stand-in comes the start of the text, or a character that
    is not a letter, a digit or an underscore. There is one exception, for
    markdown emphasis: one or two underscores may come just before it, if
    the character before them is not a letter or a digit. The same rule
    holds after the stand-in. So `PERSON_1` is not found inside
    `PERSON_10` or `MY_PERSON_1`.
*   Anything else around it is allowed: brackets, quotes, asterisks, a
    possessive.
*   A space or a hyphen instead of the underscore does not match.
*   Text shaped like a stand-in that is not in `given` is not a match.
*   Where two stand-ins could match at one point, the longer one wins.

**Text.** A pasted reply, or a `.txt` or `.md` file. The app reads a file
as UTF-8 and refuses one that is not. The engine replaces each match with
its record's text and returns the restored source, the replaced ranges
and how many it replaced. A restored file keeps the line endings it had.

**The markdown view.** A pasted reply and a `.md` file are shown formatted,
with react-markdown and remark-gfm. A `.txt` file is shown as plain text.

*   Raw HTML in a reply is shown as text. The app adds nothing that would
    run it.
*   A link is shown as its text followed by its address, and cannot be
    clicked. An image is shown as its description and address and is not
    loaded. An address can hold a restored value, and a click or a load
    would send it to that site. The app relies on this rule alone. The
    page's policy that blocks images from other sites is sent only by the
    preview server, so it is not counted on.
*   Restored values are highlighted in the view. The download is the
    restored source with nothing added.
*   The two packages are part of the app's main bundle. Nothing is loaded
    when a restore tab opens, so a restore works with the network off.

**A PDF.** Restore into a PDF runs in a PDF worker of its own, started
from the same worker script when the first PDF is restored. It ends when
the last tab with a restored PDF closes, and when the Session closes. A
file that stops it leaves the project's worker running.

It uses the same step as the writer for putting text into an area
(`engine/pdf/replace.ts`): the squeeze, the text written at the end of the
page's content stream, and the test that the text reads back. The step
takes its font from its caller: a resource name, the width of each
character, and how a string is encoded. The writer gives it Helvetica.
Restore gives it a font of the MuPDF build. So restore never changes the
step, and never changes code the writer uses.

What restore does not use is the writer's cleaning and its structure
check: the AI's file keeps its structure tags, links, form fields, layers,
scripts and actions.

For each page the restore worker:

1.  reads the page's text and finds stand-ins with the matcher, one line
    at a time. A stand-in that is not whole on one line is left. So is a
    match that ends a line when the next line starts with a digit;
2.  deletes each found stand-in's characters, with MuPDF's redaction
    applied to text only;
3.  writes the value where the stand-in was, in the size, direction and
    colour of the stand-in's first character.

**Where a restored value goes.** An AI's PDF has no marks and no boxes, so
the rule is stated here in its own words. It gives the same result as the
writer's space rule.

*   The value starts where the stand-in's first character started.
*   It may use the room up to one word space before the next character on
    the line whose ink is level with it. With nothing after it, the room
    ends one font size before the page's edge.
*   The room is never narrower than the stand-in was.
*   If the value is still too wide, it is squeezed along its baseline.

**The rest.**

*   **Font:** one font of the MuPDF build for each script. For Latin it is
    a plain sans font. The style of the text around the value is not
    matched; that is issue 82 of the repository. Which scripts the build
    covers is open question Q2.
*   **A value with a character no such font can write** is not restored.
    Its stand-in stays, and the count leaves it out.
*   **The file is saved whole,** so a deleted stand-in is not left in an
    earlier revision of the file. Nothing else is removed from it.
*   **Refused whole:** a file that needs a password (`encrypted`), or
    that does not open as a PDF (`open-failed`). Each shows the sentence
    the app already has for that refusal.
*   **Its check, for each stand-in:** the value reads back where it was
    written, and no other character on the page was removed or moved.
    When some stand-ins fail, the file is written once more without every
    one that failed, and the count leaves them out. One failing stand-in
    does not fail the file. If that second file fails its check, or the
    file cannot be written at all, the refusal is `restore-failed`.

**Where results live.** The restored text, or a restored PDF's bytes and
page count, are returned to the app and held in its memory. They are not
part of the engine's state, so no save can write them. The restore worker
keeps each restored PDF open so its pages can be drawn.

**The Session's new commands.**

```text
session.output.setMode(mode)
session.standIns.link(survivor, others[]) / .split(type, key)
session.restore.text(source)              -> { text, ranges, count }
session.restore.pdf(bytes)                -> Promise<{ id, pages, bytes, count }>
session.restore.page(id, page, scale)     -> Promise<Pixels>
session.restore.close(id)
```

`session.output.apply()` and `.bytes()` exist today and keep their forms.
Restore is allowed in both modes.

### 8. The app

**The top bar.** The switch, then the eye and Download, and a Restore
button. No button for the Stand-ins tab. The switch is a group of two
radio buttons, "Redact" and "Pseudonymise", drawn as one toggle. It has
two named choices, not on and off.

**Tabs.** A tab is one of three kinds: a document, the Stand-ins tab, a
restore result.

*   The **Stand-ins tab** is pinned first in the row whenever the switch
    is on Pseudonymise. It cannot be closed. It is not among the
    tabs the app remembers between visits; it follows the switch.
*   A **restore tab** is in memory only. Its name is the file's name, or
    "Pasted reply", in italics with the restore icon. It says, for as
    long as it is open, that the result is not saved. Closing it discards
    the result. Closing the project closes every restore tab.
*   With a tab that is not a document in front, the marking tools, Auto,
    the eye and undo are dimmed. In a restore tab the switch is dimmed
    too, and Download saves the result. In the Stand-ins tab the switch
    works and Download is dimmed; set to Redact, the tab goes and the
    document tab that was in front before it shows, or the project's
    empty view if no document is open.

**The Stand-ins tab.** One row for each stand-in in use: the stand-in, its
spellings with its own first, the type, and where it occurs (places and
documents). A search box filters by stand-in or by spelling. Before the
first pseudonymised file is made, the tab is empty and says: "Stand-ins
are given when you first view or download a pseudonymised file."

The rows are worked out from the marks. One kind of value is the
exception: a value made of partly overlapping marks. Its text has to be
read from the page, and the tab does not read pages. Its row shows what
was found the last time a file was made. After such marks change, the row
can be out of date, and after the project is opened it is missing, until
the next file is made.

**Linking, in two steps.** A row has "Link others into this". Choosing it
makes that stand-in the one that survives; the other rows of the same type
then show a tick box, and "Link 2 stand-ins into PERSON_1" confirms, where
2 is the number of rows ticked. A spelling that is not the stand-in's own
has "Split off".

**On the pseudonymised page.** In Pseudonymise with the eye on, each
stand-in's space has a dotted underline drawn by the app over the page.
Hover or keyboard focus shows the stand-in's spellings, its type and its
places.

**Restore.** The button opens a dialog with a text box, a file button for
`.txt`, `.md` and `.pdf`, the project's name, and Restore. The result
opens in a new tab, and a notification gives the count.

**Words.**

| Thing | Redact | Pseudonymise |
| --- | --- | --- |
| The switch | "Redact" | "Pseudonymise" |
| The eye, off | "Show cleaned pages" | "Show pseudonymised pages" |
| The eye, on | "Show original pages" | "Show original pages" |
| Download, not approved | "Download preview" | "Download pseudonymised preview" |
| Download, approved | "Download cleaned" | "Download pseudonymised" |
| File name, not approved | `<name>-preview.pdf` | `<name>-pseudonymised-preview.pdf` |
| File name, approved | `<name>-redacted.pdf` | `<name>-pseudonymised.pdf` |
| The line after the check | "Checked: no text is left under the 9 marks, and the file's metadata is gone." | "Checked: 7 values are replaced by stand-ins, no text is left under the 2 boxes, and the file's metadata is gone." |

Other new sentences:

| When | Sentence |
| --- | --- |
| A restore replaced several | "Restored 14 stand-ins. This result is not saved." |
| A restore replaced one | "Restored 1 stand-in. This result is not saved." |
| A restore found nothing | "No stand-ins of this project were found. This result is not saved." |
| The table cannot be read | "The stand-ins file of this project cannot be read, so pseudonymising and restoring are off. Redaction still works." |
| A value lies on a drawing (`drawing-under-value`) | "A marked value on page 3 lies on a drawing, so the value could still show. A pseudonymised file cannot be made. Switch to Redact, or draw a box over the whole drawing." |
| A chosen file is not UTF-8 text | "This file is not plain text, so it cannot be restored." |
| A PDF cannot be restored at all | "This PDF could not be restored. Nothing was changed." |

A refusal for a value on a drawing shows the page and the value's box, as
other refusals of the check do.

A restored file is saved as `<name>-restored.<ending>`, and a pasted reply
as `Restored reply.md`, in both modes.

**The download chip.** It is removed from the documents list, and the
command that recorded a download is removed with it. After that, nothing
shows that an earlier download is out of date. The stored field `download`
stays in the project record and is written as it was read, so the format
does not change. The removal is a slice of its own (SC), because it has
nothing to do with stand-ins.

### 9. What is stored, and what never is

| Thing | Where | Holds real values |
| --- | --- | --- |
| The table of stand-ins | `.redactorator/stand-ins.json` | Yes, like the project record beside it |
| The mode | The Session's memory; never saved | No |
| Stretches and units | Worked out from marks; kept in memory; never saved | Yes, in memory only |
| A pasted reply, a chosen file | The app's memory | It may: an AI can quote a value |
| A restore result | The app's memory; a restored PDF also in the restore worker | Yes |
| Open restore tabs | Nowhere | No |

No request carries any of it.

### 10. Zones

Each folder of the engine is a zone with a list of zones it may import.

| New code | Zone | May import |
| --- | --- | --- |
| Stand-in form, table, stretches, matcher | `model` | Nothing |
| The table's file format, reading and writing it | `core` | As today |
| Giving stand-ins, linking, restore of text | `core` | As today |
| Writing text into an area (`engine/pdf/replace.ts`) | `pdf` | As today |
| Trimming a line box (`engine/pdf/trim.ts`) | `pdf` | As today |
| The `standIn` kind in the writer and its check | `pdf-write` | `model`, `pdf` |
| Restore into a PDF, the entry file (`engine/pdf/restoreFile.ts`) | `pdf-restore-file`, new | `model`, `pdf`, `pdf-protocol`, `pdf-restore` |
| Restore into a PDF, the rest (`engine/pdf/restore/`) | `pdf-restore`, new | `model`, `pdf` |
| Worker messages | `pdf-protocol` | `model` |
| The restore worker's client | `core` | As today |
| Starting the restore worker | `host-browser` | As today |

`pdf-apply` stays the only zone that may import `pdf-write`. The two
restore zones follow the pattern the prepare code has today: an entry file
that may speak the worker's protocol, and a folder behind it that may not.
`pdf` may import `pdf-restore-file`, and only that entry file may import
`pdf-restore`, so no two zones import each other.

The step shared by the writer and restore is in `pdf`, which both may
import. A change to it is a change to the code that writes files, and
needs a leak fixture. Restore does not change it: it only hands it a font.

`trimmed` and the function it uses move, with no edit inside them, from
`engine/pdf/write/redact.ts` to `engine/pdf/trim.ts`, because the shared
step needs them and may not import the writer's zone. A move with no edit
needs no new leak fixture.

### 11. Failures

| What goes wrong | What happens |
| --- | --- |
| The table's file is refused by the parser, comes from a later build, or cannot be read | Redact works. A pseudonymised file, a link, a split and Restore are refused with `stand-ins-unreadable`; a notice names the file; the file is not written |
| The table cannot be saved, or another pending file of the project cannot | No pseudonymised file; `save-failed`; the eye stays off |
| A document's marks are not yet placed, or its page text cannot be read, when stand-ins are given | That document is left out. If it is the open document, the file is refused as it is today |
| A mark has lost its position | It is left out when stand-ins are given. For the open document the file is refused with `mark-lost`, as today |
| A value lies on a drawing that is not a plain rectangle or straight line | No pseudonymised file; `drawing-under-value`; the refusal shows the page and the box. Redact is not affected |
| The check fails | No file; the refusal shows the page, as today |
| A stand-in does not fit | It is squeezed. Never a failure |
| A reply holds no stand-in of this project | The result opens unchanged; the notification says none were found |
| A file is not UTF-8, needs a password, or is not a PDF | Refused with a sentence; no tab |
| One stand-in in a PDF fails the restore check | It is left as it is; the rest is restored |
| A PDF cannot be written at all | `restore-failed`; no tab |
| The restore worker stops | Open restored PDFs show a message; the project's worker and documents go on |

### 12. Decisions

The author's decisions, and the proposals of this document that the
author approved. Small choices that follow from them are in the body and
are not listed. "In the brief" is a decision of the brainstorm. Dates are
in 2026. Where they can be checked is said at the top of this document.

**The author**

| # | Decision | When |
| --- | --- | --- |
| 1 | PDFs only; text files are an input for restore only | In the brief |
| 2 | A switch, Redact or Pseudonymise; no project setting | In the brief |
| 3 | The type Redacted and drawn boxes are removed in both modes; Redacted stays the default type; nothing is said about it | In the brief |
| 4 | Numbered stand-ins only; a stand-in is found by value and type; the user cannot rename one | In the brief |
| 5 | A stand-in, once given, is kept and is never given to another value; marking again gives it back | In the brief |
| 6 | The same stand-ins exist in every project; no project code | In the brief |
| 7 | A stand-in looks like ordinary text, with no box; it uses free space, then is squeezed; a file is never refused for fit | In the brief |
| 8 | The overlap cases A to I; in case F one stand-in stands for the whole value | In the brief |
| 9 | Stand-ins are shown on the pseudonymised page and in a tab, never in the marks panel | In the brief |
| 10 | Restore takes a pasted reply, a text file or a PDF; nothing is stored; the result opens in a tab; a notification gives the count; unknown stand-ins are left and not mentioned | In the brief |
| 11 | A reply's markdown is formatted, with react-markdown and remark-gfm | In the brief |
| 12 | Linking by hand is in this phase | In the brief |
| 13 | No new project format version and no migration | In the brief |
| 14 | The download chip is removed | In the brief; kept on 1 December against the reviewers' advice; in a slice of its own since the second review |
| 15 | Reflow on restore is a piece of its own after Phase 5 | 1 December, after the first spike |
| 16 | The table is a file of its own | 1 December, while drafting |
| 17 | The Stand-ins tab is pinned, only in Pseudonymise; no top-bar button | 1 December, while drafting |
| 18 | Restore into a PDF runs in a PDF worker of its own | 1 December, while drafting |
| 19 | A short hand-written code for each built-in type | 1 December, while drafting |
| 20 | Restore matches a stand-in's own characters only | 1 December, while drafting |
| 21 | A value only inside stretches gets no record until it stands alone | 1 December, at the check against the brief |
| 22 | A line break inside a stand-in matches, except between two digits | 1 December, at the check against the brief |
| 23 | **One writer for both modes.** The author accepts that it changes the redaction code and that Redact must be proven unchanged | 1 December, after the review; replaces two stages |
| 24 | **Restore into a PDF stays in the phase and uses the writer's step** for writing text into an area | 1 December, after the review |
| 25 | **A stand-in is given when a pseudonymised file is made,** for the whole project; the file waits until the table is saved; the switch writes nothing | 1 December, after the review; replaces giving them on the switch |
| 26 | **Images under a pseudonymised value are blanked and patched;** no drawing is removed; the check confirms the pixels | 1 December, after the review; replaces "letters only" |
| 27 | An exemption from the commit gate for code that nothing uses yet | 1 December, after the review |
| 28 | Scripts and actions in the AI's PDF are not removed | 1 December, after the review |
| 29 | A stand-in that fails the restore check is left; the rest of the file is restored | 1 December, after the review |
| 30 | No way to find a stand-in that is out of use | 1 December, after the review |
| 31 | Linking takes two steps: the stand-in that survives, then the others | 1 December, after the review |
| 32 | A code has two to sixteen letters | 1 December, after the review |
| 33 | The table stores `given` and `links` only | 1 December, after the review |
| 34 | **A value on a drawing refuses the file.** In Pseudonymise a file is refused when a value's trimmed line box touches a drawing that is not a plain rectangle or a single straight line. Nothing under a value is deleted except its text and image pixels. The refusal has its own code and message. Fixtures prove it | 1 December, after the second review and the second spike |
| 35 | **The Session holds the mode,** as state that is never stored, set by one command. The table's revision counts in the file's key only in Pseudonymise | 1 December, after the second review; replaces "a choice in the app" |
| 36 | **The two markdown packages are in the main bundle.** No code is loaded on demand | 1 December, after the second review |
| 37 | **Punctuation at the two ends of a mark stays in a pseudonymised file.** The stand-in replaces only the part the key is made from, and a record's text is that part | 1 December, after the second review |
| 38 | The download chip is removed in a pull request of its own, before slice S4 | 1 December, after the second review |
| 39 | One font for each script in a restored PDF; matching the style of the surrounding text is issue 82 | 1 December, after the second review |
| 40 | Two leaks the second spike found in today's Redact (a name used as a clipping path; a text layer narrower than the drawn name) are known and are not part of this phase | 1 December, after the second review |

**Proposed by this document; approved by the author on 1 December 2026**

| # | Proposal | As approved |
| --- | --- | --- |
| P1 | The mode is not stored, and a project opens in Redact | Changed by decision 35: the Session holds it |
| P2 | The table's file sits beside the reader folders | As proposed |
| P3 | A custom type's code: its letters A to Z in capitals, two to sixteen, else `TYPEA` onwards; `TYPE` plus letters is kept for that | As proposed. The type's name is thereby written into files |
| P4 | Two runs of one stretch on one baseline, with nothing between them, are one run | As proposed |
| P5 | A patch is white and a stand-in on it is black | As proposed |
| P6 | A space ends one word space (0.278 of the font size) before the next thing on the line | As proposed. "The next thing" is a kept character whose ink is level with the run; a space is never narrower than its run |
| P7 | A restored value uses the same space rule as a stand-in | As proposed; section 7 states it in its own words |
| P8 | A restored value is written in a font inside the MuPDF build; a value such a font cannot write is left as its stand-in | As proposed, with one font for each script (decision 39) |
| P9 | Links and images in a formatted reply are shown with their address and cannot be clicked or loaded | As proposed |
| P10 | The words and file names of section 8 | As proposed, with "Link 2 stand-ins into PERSON_1" and "This PDF could not be restored. Nothing was changed." |
| P11 | The stored `download` field stays; the command that set it is removed | As proposed; in slice SC |
| P12 | When a stretch has several runs, the stand-in is written once, in the widest run, and restore puts the whole value back | As proposed |
| P13 | A document that is not ready, and a mark that lost its position, are left out when stand-ins are given | As proposed. For the open document a lost mark refuses the file, as today |
| P14 | A text mark with an empty key is a removal in Pseudonymise | As proposed |
| P15 | For a value made of partly overlapping marks, the Stand-ins tab shows what was found the last time a file was made | As proposed |
| P16 | In a restored PDF, a match that ends a line is left when the next line starts with a digit | As proposed |
| P17 | Text already shaped like a stand-in in a source document is an accepted risk, with nothing built against it | As proposed |

## Risks and Mitigations

| Risk | What reduces it, or who accepted it |
| --- | --- |
| **AI tools read stand-ins out of reading order,** because they are added at the end of a page's content stream | Slice S0a tests it before the writer is built. If it fails, the order of fallbacks is: write each stand-in after the text object that held its value, which needs a change to our MuPDF patches; then a pseudonymised text export beside the PDF. Neither is designed here, and the second is outside this phase's non-goals, so it would need the author's decision |
| **Redact changes by accident,** because one writer serves both modes | Goal G3: for every leak entry, the redacted file's page content and image pixels are compared with a record made before the writer changed. The leak suite runs in both modes. A page with no stand-in follows exactly today's steps |
| **A pseudonymised file is refused because a value lies on a drawing:** a frame with rounded corners, a logo, a name drawn as shapes | Accepted by the author (decision 34). The message says why and where. Redact can still be used, and a box drawn over the whole drawing removes it |
| **A value drawn as a clipping path stays visible** under its stand-in. The check does not see clipping paths, in either mode | Not built against in this phase (decision 40). The eye shows the page before the file leaves |
| **A text layer narrower than the drawn name** leaves a letter outside the value's box | The same in Redact today (decision 40). The eye shows it; a drawn box removes it |
| **Punctuation at the ends of a mark stays in a pseudonymised file,** although the user marked it | Accepted by the author (decision 37). In Redact, and for a mark of the type Redacted, every marked character is deleted |
| **A custom type's name is written into pseudonymised files,** and keeps its first form after the type is renamed | Accepted by the author (P3) |
| **A stand-in is given twice** after a crash or a failed save | No pseudonymised file leaves before the records it uses are on disk |
| **The table's file is lost,** for example copied without it. Missing is read as empty, so old stand-ins would be given to new values | Accepted by the author. Duplicating, moving and importing copy the whole folder |
| **A stand-in is too squeezed** for a tool that reads the page as an image | Accepted by the author: a file is never refused for fit. S0a records what each tool reads at several widths |
| **A stand-in merges with the next word** when a tool reads the text | Its space ends one word space before the next character. S0a tests two stand-ins side by side |
| **A patch covers part of an image** behind a value | Accepted by the author: looks are not a goal |
| **A source document already holds text shaped like a stand-in,** such as "CASE_1", or is itself a pseudonymised file. Restore would put a real value where that text is quoted | Accepted by the author (P17); nothing is built against it. Restored values are highlighted in the restore view |
| **Short or common codes match ordinary text.** `id_1` in a code sample, or "case_1" in prose, is replaced when the project has that stand-in | Accepted by the author with the two-letter minimum. Only stand-ins the project has given can match |
| **A reply is restored in the wrong project** and gets wrong names | Accepted by the author. The Restore dialog names the project |
| **A stand-in the AI altered, or one that fails in a PDF, stays in the text** with no sign | Accepted by the author: nothing is reported beyond the count |
| **A restored PDF keeps the AI file's scripts and actions,** now with real values in the file | Accepted by the author |
| **A restored value cannot be read** when it is much wider than its stand-in. The first spike reported 0.19 to 0.36 of normal width | Accepted by the author for this phase. Reflow is a later piece |
| **A value with a character no available font can write** is left as its stand-in | Accepted by the author (P8). Slice S0b records which scripts are covered |
| **A restored value does not look like the text around it:** one plain font for each script | Accepted by the author for this phase (decision 39); issue 82 |
| **A row of the Stand-ins tab is out of date or missing** for a value made of partly overlapping marks | Accepted by the author (P15). Auto mode makes no overlapping marks |
| **After a link, a reply restores the surviving stand-in's spelling** everywhere, also where the file had the other spelling | Follows from decision 31. A reply to a file made before the link restores each spelling as it was |
| **An older copy of the project folder brings back an older table.** A stand-in given since then could be given again, to another value | Nothing is built against it. Duplicating, moving and importing through the app copy the current folder |
| **Marks of the type Redacted are removed in Pseudonymise** although the user may expect stand-ins | Accepted by the author; nothing is said about it |
| **An earlier download is out of date** and nothing shows it | Accepted by the author with the removal of the download chip |
| **Two spellings of one person are two stand-ins,** and the AI reasons about two people | Linking by hand in this phase; automatic in Phase 6 |
| **A value given a stand-in stays in the table for as long as the project exists,** also after its mark is removed | Accepted by the author. A mark removed before any pseudonymised file is made leaves nothing |
| **Memory:** a second copy of MuPDF while a restored PDF is open | It exists only while such a tab is open |
| **A link or image in a reply sends a restored value to a site** | Links cannot be clicked and images are not loaded. A test asserts that a restore tab holds no image element and no link target |

## Alternatives Considered

Each row says what the alternative offered, what it cost, and how it was
set aside. The cost is the reason; the last column says who decided.
"The author" is a decision of the author, recorded where the top of this
document says. "The brainstorm" is a choice made in the brainstorm that
the author did not object to. "Advised by a review; not taken" is advice
of a design review that the author did not take.

### Scope and the two modes

| Alternative | What it offered | What it cost | Outcome |
| --- | --- | --- | --- |
| A project setting for the mode | One choice per project | Changing a setting to get both files of one document | The author chose it first, then replaced it with a switch |
| Mixing the modes by type in one document | The PRD's model | An action to choose and store for every mark, and a file in which a reader cannot tell which kind of hiding was used where | The author |
| The mode as a choice in the app only | No state and no command in the engine | The engine cannot tell that the kept file belongs to the other mode, so the other mode's pages stay on screen after the switch moves | The author chose it while drafting and replaced it after the second review |
| Real-looking fakes | A file that reads naturally | A name the AI invents cannot be told from a fake; the AI reasons from the fake | The author: not before the first release |
| Text files as documents | The PRD lists it as P0; no fit problem | A text reader, a text writer, a text leak list and a text mode in the outside checker | The author, to reduce scope |
| Pasted text as a document | Text that lives in no file | A new way into a project | The author: a file covers it |
| A box for the user's own question | It would stop a name being typed by hand | It can replace only values the project has marked. Any other name the user types still reaches the AI, so it promises more than it does | The author: not at this point |
| A pseudonymised text export beside the PDF | No fit, order or image problem | Layout is lost; a text leak list | Not chosen; kept as the second fallback for Q1 |

### Stand-ins and the table

| Alternative | What it offered | What it cost | Outcome |
| --- | --- | --- | --- |
| A project code in every stand-in | A wrong project restores nothing | Longer stand-ins, squeezed more | The author: the user chooses the project |
| One counter for every project on the device | The same, with no code | Numbers do not start at 1; copies can still clash | Advised by a review; not taken |
| A stand-in forgotten when its last mark goes | A table that holds only what is marked | An approval or a retype breaks older replies with no sign | The author's first rule; the author replaced it after the first review |
| Giving an unused number to a new value | No gaps | An older reply restores to the wrong value | The author |
| Stand-ins the user can rename | `CLIENT` says more than `PERSON_1` | A typed name must be checked against all others | The author: not for now |
| Stand-ins tied to a mark's id | A direct link from mark to stand-in | A mark is one place in one document | The brainstorm, after the author asked |
| A stand-in given when a value is marked | A full Stand-ins tab at all times; numbers in marking order | Every passing state, and every mistake, keeps a stand-in for as long as the project exists; a table in projects that only redact | The author proposed it on 1 December and then chose "when a file is made" |
| A stand-in given when the switch goes to Pseudonymise | A full tab as soon as the mode is set | The switch writes to disk and needs refusals; a file could still leave before its records were saved | The author chose it while drafting and replaced it after the review |
| A stand-in given per document, when its file is made | The fewest records | Numbers depend on which document was opened first | The author |
| The code taken from the type's id | Unique with no table | Long, with underscores inside | The author, for short codes |
| The code taken from the name the user sees | It matches the type picker | Names change between builds and can clash | The author |
| A custom type's code always `TYPEA`, `TYPEB` | Nothing of the type's name reaches the file; a rename confuses nothing | The AI learns nothing from `TYPEA_1` | The author, for a code from the name |
| A custom type's code entered by the user | Full control | A new field with its own rules; existing custom types still need a rule | Not built in this phase |
| Skipping a number whose stand-in already occurs in a source document | A document's own "ADDRESS_1" never clashes | Every document's text is read each time stand-ins are given; a document added later is not covered | The author (P17) |
| A notice when a source already holds text shaped like a stand-in | The user can mark that text | It only warns | The author (P17) |
| Keeping every marked character in a record's text | The record is the mark as made | A comma marked once is put back wherever the value is restored | The author, for decision 37 |
| Deleting punctuation at a mark's ends and leaving it out of the record | No marked character stays in a file | The punctuation is lost in the file and in every restore; "(555) 123-4567" restores as "555) 123-4567" | The author, for decision 37 |
| A code of at most twelve letters | Custom codes no longer than built-in ones | More cut names and more clashes | The author kept sixteen |
| A custom code of at least three letters | `id_1` in prose would not match | A different rule from the built-in `IP` and `RX` | The author: two for both |
| The table inside the project record | One file | An older build that saves the project would drop it | The author, for a file of its own |
| A new project format version | Older builds would leave the project alone | A migration from three versions | The author: only one user |
| Storing each stand-in's spellings and each custom code | Nothing to work out on reading | The same fact in two places, which can disagree | The author, for `given` and `links` only |
| A way to forget a value marked by mistake | The table would not keep it | An action and a state for a case that is rare now | Advised by a review; not taken |
| A way to find a stand-in that is out of use | An old reply's stand-in could be looked up | A second kind of row in the tab | The author |

### Writing a pseudonymised PDF

| Alternative | What it offered | What it cost | Outcome |
| --- | --- | --- | --- |
| Two writer stages, the first of them today's writer | The redaction code is not touched | Two checks that judge one place differently; text positions that shift between the stages; every file written twice | The author chose it while drafting and replaced it after the review |
| A stand-in drawn in a box | A person sees what was swapped | It does not read as the document's text | The author |
| Deleting characters only, also over an image | No patch anywhere | A scan with a text layer keeps the name in its image | The author chose it in the brief and replaced it after the review |
| Blanking images only under invisible text | No patch on a text PDF with a picture behind it | A scan whose text is visible, or a picture that repeats a name, keeps the value; it rests on an untested fact | The author |
| Removing every drawing under a value | Nothing drawn can show through | A form's underline is gone | The author |
| Deleting the drawings that lie wholly under a value, and refusing the rest | A name drawn as clean shapes gets a good file where it is otherwise refused | The second spike: when the text layer is narrower than the drawn name, a letter stays visible, where refusing alone refuses. A line exactly as wide as the value stays or goes by how the file draws it | The author, for refusing only (decision 34) |
| Refusing only when the value's own letters are invisible | A visible value in a frame with rounded corners is not refused | MuPDF.js does not say directly whether a letter is invisible; the rule would rest on an untested fact | Not chosen |
| Accepting that a value drawn as shapes stays visible | No file refused for a drawing | A marked value survives in an output and nothing stops it | The author, for refusing (decision 34) |
| Writing the stand-in in the document's own font, inside its content stream | It would sit in reading order | A PDF's font usually holds only the characters the file uses | The brainstorm, after the author asked |
| Writing the stand-in after the text object that held the value | Closer to reading order, in our own font | One more patch to MuPDF | Not chosen; kept as the first fallback for Q1 |
| A wider stand-in running over the next word | No squeezing | A tool that reads by position mixes two words | The brainstorm |
| Shifting the rest of the line | A stand-in at its natural width | The check and two MuPDF patches exist to stop text moving | The author |
| Refusing the file when a stand-in fits badly | No stand-in too squeezed to read | Some documents could not be pseudonymised | The author |
| Removing the whole stretch when it touches a removal | The simplest rule for case F | The value there cannot be restored | The author; a review advised it again and it was not taken |
| The stand-in in the first run of a stretch | The simplest choice | The first run can be two letters at a line end, and the stand-in is squeezed until it cannot be read | Not chosen (P12) |
| The stand-in in the run with the most room | The least squeezing | One value's room depends on where its neighbours' stand-ins go, so the rule needs several rounds | Advised by a review; not taken (P12) |
| Separate stand-ins for the characters left beside a removal | Nothing removed enters the table | Two small values where there was one | The author |

### Restore

| Alternative | What it offered | What it cost | Outcome |
| --- | --- | --- | --- |
| Reporting stand-ins the project does not know | The only sign of a wrong project or an altered stand-in | A message to judge after every restore | The author: not as a list, and not as a count either |
| A space or hyphen for the underscore | "Person 1" would restore | Ordinary prose could match | The author |
| A line break anywhere inside a stand-in | Every broken stand-in restores | "PERSON_1" before a line that starts with "5" is read as `PERSON_15` | The author |
| No restored view | Nothing to build | Another program to see what happened | The author reversed an earlier choice |
| A line above the result with the count | The count stays in sight | A strip in a simple viewer | The author, for a notification |
| A reply shown as plain text | The app never interprets an AI's text; no packages | Tables and headings are hard to read as source | The author; a review advised it again as optional |
| markdown-it, marked or micromark | Smaller | Each makes HTML text to put into the page | The author, for react-markdown |
| Loading the two markdown packages when a restore first opens | The first load of the app stays as small as today | A new request to the app's own site; the first restore fails with the network off | The author, for the main bundle (decision 36) |
| Restoring each pseudonymised file as a check | A stand-in broken in writing is caught | One more pass over a file whose original is there | The author: a test only |

### Restore into a PDF

| Alternative | What it offered | What it cost | Outcome |
| --- | --- | --- | --- |
| Leaving restore into a PDF out of the phase | The largest part, and a second MuPDF, gone | A PDF reply cannot be restored | A review advised leaving it out; the author kept it in the phase |
| Restoring a PDF reply as text | No worker, font or check | The AI's layout is lost | A review advised it; the author kept restore into the PDF |
| Sharing only the rule for the space, with the writing built twice | Nothing moves out of the writer | It reopens the author's decision that restore uses the writer's step | Advised by a review; not taken. The step takes its font from its caller |
| The font chosen from the name of the stand-in's font | A restored value looks closer to the text around it | It guesses from a name, and many names say nothing | The author, for one font for each script (decision 39); issue 82 |
| Shipping a font with the app | More scripts can be written | From half a megabyte to several more to download | Not before slice S0b shows what is missing |
| Restoring a stand-in at a line end before a digit | The likely case comes out right | In the unlikely case the wrong person's name is written, with no sign | The author (P16) |
| Building the place-writing step twice | The writer's zone stays closed | Two copies that come to differ | The author: one shared step |
| Reusing the whole writer | Nothing new | Cleaning and the structure check would damage or refuse the AI's file | The brainstorm: only the inner step is shared |
| Shifting the rest of the line and squeezing the whole line | The first spike reported lines at 0.55 to 0.82 of their natural width | The first spike's estimate: about nine more days; the page is drawn again; it broke on a two-column justified page | The author chose it first and set it aside after that spike |
| Reflowing the paragraph | Closest to the generator's own layout | The first spike's estimate: about ten guesses about structure; about 37 days | The author: after Phase 5 |
| A fit rule of its own: smaller letters, then squeeze | Evener than a hard squeeze | A second rule in the shared step | Advised by a review; not taken |
| Borrowing characters from the document's font | The value looks like its surroundings | The first spike reported that it worked only where the page was drawn again | The author (P8) |
| Removing scripts and actions | A restored file cannot send its text anywhere | The file is no longer the AI's file | The author |
| Failing the file on one bad stand-in | One rule for all failures | A whole reply lost for one value | The author |
| A second slot in the project's worker | No second MuPDF | A bad file stops the project's worker | The author |
| Swapping in the worker's one slot | No extra memory | Every tab switch opens a file again | The author |

### The app

| Alternative | What it offered | What it cost | Outcome |
| --- | --- | --- | --- |
| Stand-ins in the marks panel | Beside the mark | The panel is about one document | The author |
| A top-bar button for the Stand-ins tab | Reachable in both modes | One more control | The author |
| A row in the documents list | A tab row with only what the user opened | Hidden with the list | The author, for a pinned tab |
| Linking in one step, by ticking rows | Fewer clicks | Which stand-in survives is not said | The author, for two steps |
| Keeping the download chip | The only sign of a stale download | It cannot say which kind was downloaded | The author; a review advised keeping it |
| Removing the chip inside slice S4 | One pull request fewer | Two unrelated changes in one review | The author, for a slice of its own (decision 38) |
| The switch as an on and off control | One control with one state | It has two named choices, and "on" would not say which | Not chosen |

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Privacy.** No request carries a reply, a restored result, a
    stand-in or a value. A formatted reply loads nothing and its links
    cannot be clicked. A test asserts that a restore tab holds no image
    element and no link target; the network test records a full session.
*   **Fail closed, for a file that leaves.** A pseudonymised file reaches
    the user only after the check passes and the table is saved. A
    refusal carries a refusal code, a page and boxes, never text.
*   **Memory.** The engine keeps one checked file, for the Session's
    mode. The restore worker is a second copy of MuPDF and exists only
    while a restored PDF is open.
*   **Download size.** react-markdown and remark-gfm are in the main
    bundle. What they add is measured when they are installed and is
    written into the pull request of slice S5.
*   **Requests.** This phase adds one kind of request: the restore
    worker's script, fetched from the app's own site when the first PDF is
    restored, as the two existing workers' scripts are. It carries no
    data of the user.
*   **Accessibility.** WCAG 2.2 AA, as in every phase. The switch, the
    Stand-ins tab, each underline on the page and the Restore dialog can
    be reached and used from the keyboard.
*   **Rollout and rollback.** No format version changes. An older build
    ignores `stand-ins.json`, and still opens the project because the
    `download` field is kept.

## Additional Resources

*   `docs/designs/auto-mode.md` and `docs/designs/auto-mode-polish.md`:
    marks, findings, approval, the eye and Download as they are today.
*   `docs/designs/pdf-leak-suite.md`: the leak list and the outside
    checker.
*   `engine/pdf/write/README.md`: today's writer and its check.
*   `docs/PRD.md`, `docs/HLD.md`, `docs/Implementation-Plan.md`.
*   Issue 7 of the repository `Sahil333/redactorator`: hiding the parts
    of a Person name.
*   Issue 82 of the same repository: matching the style of the text
    around a restored value.
*   Not in the repository: the brainstorm's brief and the reviews'
    reports. The first spike, on restore into a PDF, is on the branch
    `claude/pdf-restore-reflow-spike-a7db58`. The second spike, on
    drawings under a pseudonymised value, is on the branch
    `claude/pseudonym-outline-spike-269dd9`. Neither branch is merged.

## Future Improvements

*   **Reflow on restore:** tagged files first, then untagged files once a
    learned layout model can supply paragraphs, columns and margins.
*   **Squeezing the whole line on restore.**
*   **Borrowing a value's characters from the document's own font.**
*   **A font for scripts the available fonts cannot write.**
*   **Matching the style of the text around a restored value** (issue
    82).
*   **Recovering a value that lies on a drawing,** once MuPDF can cut a
    drawing at a box's edge and the check can see clipping paths.
*   **A code the user enters for a custom type.**
*   **Text files as documents,** and pasted text.
*   **Automatic linking of spellings** in Phase 6.
*   **Parts of a Person name** (issue 7). When that rule is built, a part
    is a value of its own and gets its own stand-in, unless the author
    decides otherwise then.
*   **Real-looking fakes.**
*   **A box for the user's own question to the AI.**
*   **Finding a stand-in that is out of use,** and forgetting a value.

## Appendix: how this design differs from the brief

| The brief | This design |
| --- | --- |
| "Recommended: when the mark is made" | A stand-in is given when a pseudonymised file is made (decision 25) |
| "One deletion path with two kinds of replacement" | The same: one writer (decision 23). A first draft had two stages |
| "Pseudonymise deletes the letters of a value and nothing else … In the OCR case …" | Images under a value are blanked and patched everywhere (decision 26). A value on a drawing refuses the file (decision 34). Punctuation at a mark's ends stays (decision 37) |
| The mode: "a switch", with no word on where it is held | The Session holds it, unstored (decision 35) |
| "A Stand-ins tab for the whole project" | Pinned, only in Pseudonymise, empty until the first file (decisions 17, 25) |
| "The value is drawn in the stand-in's place, squeezed in width" | It first uses the free space up to the next character (P7) |
| Proposed: "letters borrowed from the document's own font" | One font of the MuPDF build for each script (P8, decision 39) |
| Case I: "It has a stand-in that is written nowhere" | No record until it stands alone (decision 21) |
| "An entry has an id of its own" | No entries are stored; a stand-in identifies itself (decision 33) |
| "Tick two or more rows … and choose Link as one" | Two steps (decision 31) |
| Accepted: "an older build that saves a project would drop the table" | No longer so: the table has a file of its own (decision 16) |

## Appendix: changes proposed to the live documents

`docs/PRD.md`, `docs/HLD.md` and `docs/Implementation-Plan.md` are copies
of live documents and are not edited here. These are the changes this
design asks the author to make to them.

**PRD**

*   Core concepts, REV-2, REV-3, SET-3 and the per-type default action in
    Configuration: there is no action per entity. The mode is set with a
    switch.
*   DOC-2: text files and pasted text are not documents in this phase.
*   PSE-3: Download only; no copy to the clipboard.
*   PSE-6, and "a report of anything unrecognised" in the risk table:
    dropped.
*   PSE-8: linking spellings by hand is in this phase.
*   PSE-10: restore also takes a PDF.
*   SET-6: the changed-since-download status is removed.
*   RED-5 says a redacted value never reaches the vault, the PRD's word
    for the table. Here a value
    gets a record when a pseudonymised file is made, whatever is
    downloaded later. In overlap case F a record also holds characters
    that a removal takes out of the file.
*   "Placeholders fitted into the redaction box": ordinary text, no box.
*   "A crash loses no work": a reload loses a restore result.
*   The 99% restore measure: replaced by the goals of this design.
*   The pasted-text allowance in accounts has no use without pasted text.
*   The backup prompt after pseudonymising is not built here.
*   The risk table: a reply restored in the wrong project is an accepted
    risk.

**HLD**

*   "A surrogate is assigned once per entity": it is given when a
    pseudonymised file is made, by value and type, and kept.
*   The entity table with an action column, and redacted entities kept
    with no surrogate: replaced by the table of section 3, in a file of
    its own.
*   "Redaction destroys, pseudonymisation maps. They are different code
    paths": one writer; the replacement differs.
*   The pseudonym "fitted into the box with a fallback font": no box.
*   A writer always scrubs side channels: restore removes nothing from
    the AI's file.
*   Unknown tokens are reported: dropped.
*   The restore view "so the user can check each one": a highlight, with
    no duty to check.
*   The surrogate generator's contract: replaced by the form of section 4
    and its code table.
*   The stale flag and the export table that serve SET-6: removed with
    it.

**Implementation Plan**

*   The Phase 5 row and entry: what it delivers, its tests and its exit
    are replaced by this design's goals and slices.
*   "Pseudonymised PDF output: open, phase 5 or v1": Phase 5.
*   The checkpoint with pilot users at the end of Phase 5: none before
    the first release.
*   Phase 2's download chip and download status: removed.
*   The text adapter moves out of Phase 5.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

References to "the Technical Plan" name its sections, its numbered
decisions (1 to 40) and its proposals (P1 to P17). A section number with
no such name is a section of this plan. This plan's own decisions are D1
to D19, in section 2. "The Session's gate" and "the commit gate" are two
things; both are in Terms.

### 1. The slices

Each slice is built by its own session, in its own worktree, with its own
review loop, and opens one pull request. A slice starts only when the
slices it waits for are merged. A slice is done when its own tests pass
and `pnpm test` passes.

The table is the source. The graph only illustrates it.

| Slice | Delivers | Waits for | Done when |
| --- | --- | --- | --- |
| **S0a. The reading test** | A table of how each reader takes stand-ins, in two placements and at four widths. No app code | Nothing | `reading-test.md` holds the table and ends with the verdict against the stop rule below |
| **S0b. Facts about MuPDF.js** | Six questions, each answered by a test or a recorded run. No app code | Nothing | `mupdfFacts.test.ts` passes, and `mupdf-facts.md` records the six answers and, for each bad answer, the author's decision |
| **SC. The download chip** | The chip, its command and their tests removed | Nothing | The documents list shows no download label; the golden project is recorded again; `pnpm test` passes |
| **S1. The outside checker** | The new checks, a file built to fail each, the optional per-mode field of the leak list, the new fixtures, and the record for goal G3 | S0a, S0b | Every new check fails the file built to fail it; the manifest test accepts entries with and without the new field; `redact-content.json` is recorded from today's writer and `redact-unchanged.spec.ts` passes against it |
| **S2. Stand-ins in the core** | The form of a stand-in, the code table, the table and its file, stretches, the pure function that gives stand-ins, the mode's type, and reading the table when a project opens. No command uses any of it yet | Nothing | Unit tests show: the order stand-ins are given in; a record kept after its value is no longer asked for; the same stand-in for a value asked for again; each refusal of the parser; each of the nine overlap cases as stretches; a mark with punctuation at its ends. An engine test shows that a project with a damaged table opens with the table unreadable and the notice raised, and that one with no file opens with an empty table |
| **S3. The writer** | The `standIn` edit, the shared step, the writer's new steps, the check with rules 4 and 7, giving stand-ins when a file is made, the mode in the Session with its command, the switch, the leak suite in both modes | S0a, S0b, S1, S2 | G1 to G4 and G10 hold: CUJs 1, 3, 4, 5, 13, 18, 20 and 21 pass, and the first half of CUJ 17 (stand-ins are given in order and saved before the file is shown); one browser test for each overlap case and one for a stretch with no run; every leak entry passes in both modes; `redact-unchanged.spec.ts` still passes |
| **S4. The app in Pseudonymise** | The words and file names, the underline with hover, the three kinds of tab, the Stand-ins tab | S3, SC | CUJs 2, 11 and 19 pass, and the second half of CUJ 17 (the tab is empty, then lists the stand-ins); a test shows that the marks panel names no stand-in (G8) |
| **S5. Restore from text** | The matcher, the dialog for pasted text and text files, the restore tab, the markdown view, the notification | S4 | G5 and G11 hold: CUJs 6, 7, 9, 10, 14, 15 and 16 pass |
| **S6. Restore into a PDF** | The restore worker and its client, its font, finding, writing and its check, the PDF view, `.pdf` in the dialog | S0b, S5 | G6 holds: on each AI-style fixture, every stand-in the fixture expects to be restored reads back as its value, judged by the outside checker, and every stand-in it expects to be left is still there |
| **S7. Linking** | Link and Split off, in the engine and in the tab | S6 | G9 holds: CUJ 12 passes, old replies included |
| **S8. The exit** | The round trips of section 5, and this design brought in line with what building changed | All | `pnpm test` passes with the round trips in it, and the round trip by hand of the Verification Plan is recorded in `reading-test.md` |

```text
 S0a ----+--> S1 ---+
 S0b ----+          |
 S0a ---------------+
 S0b ---------------+--> S3 --+--> S4 --> S5 --> S6 --> S7 --> S8
 S2  ---------------+         |                  ^
 SC  -------------------------+                  |
 S0b --------------------------------------------+
```

**Why a slice waits.**

*   S1 waits for S0a because its fixtures and its `stand-in` check assume
    where a stand-in is written, which S0a's verdict can change. It waits
    for S0b because the record for G3 rests on S0b's fifth answer.
*   S4 waits for SC so that S4 changes the documents list only for
    Pseudonymise.
*   S7 waits for S6 because both change the same files of the Session
    and the app.

**What can start now:** S0a, S0b, SC and S2.

**Between slices.**

*   After S3 and before S4, the pseudonymised file is saved under the
    redacted file's name and the eye's words are Redact's. This is
    expected and is not a fault.
*   After S5 and before S6, the Restore dialog takes pasted text, `.txt`
    and `.md` only. S6 adds `.pdf` to the file button.

**S0a's fixtures and stop rule.**

*   One page holds two paragraphs of several lines, a block in two
    columns, and a table row. Each sentence holds one stand-in. One
    sentence holds two stand-ins with one space between them.
*   The fixtures are built with the repo's own MuPDF build, so that they
    hold what the writer will leave. A plain page is written first, with
    each value as ordinary text. Then the value's characters are deleted
    with MuPDF's redaction applied to text only, and the stand-in is
    added in one of two placements: at the end of the page's content
    stream, or directly after the text object that held the value. For
    the second placement the builder edits the fixture's own content
    stream, which it wrote itself.
*   Each placement is made at full width and squeezed to 0.8, 0.5 and 0.2
    of it.
*   A script runs pdfminer, PDFium and pypdf on every fixture, and
    pdftotext if it is installed. Their results are recorded and decide
    nothing.
*   The author uploads each fixture by hand to Claude and to ChatGPT,
    three times each, with the prompt "Repeat each sentence of the
    attached file exactly, one per line." The models' names and the date
    are recorded. Only these synthetic fixtures are uploaded. A building
    session cannot do this step; it prepares the fixtures and the empty
    table, and the author fills the table in.
*   A stand-in is **whole** in a reply when its code, an underscore and
    its number follow each other with nothing between them. A backslash
    before the underscore, or emphasis around the stand-in, still counts,
    because the matcher accepts both.
*   A stand-in is **in its own sentence** when the reply's line for that
    sentence holds it and holds no stand-in of another sentence. For the
    table row, the line is the row's. Other words of a sentence may
    differ; only the stand-ins and the lines they are on are judged.
*   **The test passes** if Claude and ChatGPT each return every stand-in
    whole and in its own sentence, in every try, for the placement at the
    end of the content stream at full width and at 0.8. The widths 0.5
    and 0.2 are recorded and decide nothing.
*   **If it fails,** S1 and S3 do not start until the author has written
    a decision into `reading-test.md`. S2 and SC go on.

**S0b's six questions.**

| # | The question | What it feeds | If the answer is bad |
| --- | --- | --- | --- |
| 1 | Which fonts inside the MuPDF build can be loaded by name, which scripts can each write, and does text written with one read back exactly in pdfminer and PDFium? | S6, the font of a restored value (D9) | A script with no font is not restored in a PDF; its stand-ins stay. That is accepted (P8) |
| 2 | Does MuPDF.js give the fill colour of each character it reads? | S3, the colour of a stand-in | The author decides before S3. The plain choice is black for every stand-in |
| 3 | Does a redaction applied for image pixels only blank the pixels under its area, leave the rest of the image, and leave every drawing? | S3, step 7 of Technical Plan section 6 | The author decides before S3 |
| 4 | Which characters does a redaction applied to text only remove at a box's edge: one it covers whole, one it covers by the centre only, one it covers by an edge only? | S3, steps 3 and 5 and rule 4 | The author decides before S3 |
| 5 | Does saving one document twice give the same page content streams and the same image pixels? | S1, the record for goal G3 (D19) | The author decides the method for G3 before S1 |
| 6 | Does applying redactions on a page also apply redaction annotations the file already held? | S6, restore into an AI's PDF | The author decides before S6. The plain choice is to leave such a page unrestored |

**S0b's stop rule.** A slice named in the third column does not start
while its question has a bad answer and no decision of the author in
`mupdf-facts.md`. Questions 2 to 5 are answered by tests that assert the
answer. Questions 1 and 6 are answered by a test for what MuPDF itself
reads, and question 1 also by a recorded run of pdfminer and PDFium.

### 2. Decisions fixed here, so that no slice has to make them

*   **D1. The order stand-ins are given in.** Documents as the project record
    lists them; in a document, stretches by page, then by the `start` of
    the stretch on that page. The marks carry `page` and `start`, so the
    order needs no page text.

*   **D2. A key** is `keyOf(text)` from `engine/model/match.ts`. It does not
    include the type. A record is found by the pair of key and type.

*   **D3. A stretch's range and a record's text.** The stretch is the joined
    range of its marks without the characters at its two ends that hold no
    letter or digit, by the test `keyOf` uses (`[\p{L}\p{N}]` on each
    character's NFKC form); a combining mark right after a kept character
    belongs to it, so a name ending in "e" and U+0301 keeps its accent
    (`keptSpan` in `engine/model/match.ts`). A record's text, key and type
    come from the marks alone wherever one mark covers the whole stretch
    (one mark, and cases A and B): the mark's text without those end
    characters, and the first type, in the order of D4, among the marks
    whose text keeps the same; only a document with two marks that partly
    overlap needs its page text, read as `rangeText` reads it, so a line end
    is one space. The exact range, which only the document being written
    needs, is trimmed on the page's characters, because a mark's text drops
    white space at its ends and reads each run of white space or a line end
    as one space, so the characters its range loses cannot be counted from
    its text.

*   **D4. The order of types** for the tie rule: `builtInMarkTypes` in
    `engine/model/markTypes.ts`, then custom types by name, compared code
    point by code point. `builtInMarkTypes` is in the schema's order, so
    "the schema's order" in the Technical Plan means the same list.

*   **D5. A space** starts where its run starts and ends at whichever comes
    first in the text's direction: the next kept character whose ink band
    overlaps the run's in height, the next removal's box, or the next
    unit's space. It ends 0.278 of the font size before that point, the
    width of a space in Helvetica, but is never narrower than its run.
    With none of these, it ends one font size before the edge that
    `page.getBounds()` gives. Its height is the run's trimmed line box.

*   **D6. Squeezing** is a scale along the baseline in the text matrix. The
    height does not change.

*   **D7. The shared step takes its font from its caller.** The step
    (`engine/pdf/replace.ts`) is given a font as three things: a resource
    name, a function from a character to its width, and a function that
    encodes a string for the content stream. The writer gives it
    Helvetica: `HELVETICA_WIDTHS` and `pdfString`, which stay where they
    are in `engine/pdf/write/redact.ts`, unchanged. Restore gives it a
    font of the MuPDF build (D9). `pdfString` writes one byte for each
    character, which is right for Helvetica and a stand-in, and is never
    used for a restored value.

*   **D8. The font's resource name** for stand-ins is `RedactLabel`, the one
    labels use. One function adds the font to a page; it is called for a
    page that gets a label or a stand-in, also when labels are off. One
    function wraps a page's existing content; `drawBoxes` and the shared
    step both call it, so a page's content is wrapped once and gets one
    piece of new content. No allowlist changes.

*   **D9. A restored value's font.** One font of the MuPDF build for each
    script, by the names S0b's first answer gives. For Latin it is the
    build's plain sans font. The style of the stand-in's font is not
    read. A value is written in one font: the font of its script. A
    value with characters of two scripts, or of a script with no font, is
    not restored.

*   **D10. The output's cache key** (`OutputTag`) gains the mode and a
    revision. In Pseudonymise the revision is the table's. In Redact it
    is always 0.

*   **D11. Error codes.**
    *   `stand-ins-unreadable` joins `ErrorCode` in `engine/api/errors.ts`.
        The Session's gate refuses with it; it never crosses a worker.
    *   `drawing-under-value` joins `writerErrorCodes` in
        `engine/model/errors.ts`, beside `partly-covered-drawing`. It
        carries a page and boxes.
    *   `restore-failed` crosses the restore worker. It goes in a new list
        `restoreErrorCodes` in `engine/model/errors.ts`, which joins
        `engineErrorCodes` in `engine/pdf-protocol/messages.ts`.
    *   A failed save of the table is the existing `save-failed`. A PDF
        that needs a password is `encrypted`; one that does not open is
        `open-failed`.
    *   A file that is not UTF-8 is refused in the app and needs no
        engine code.

*   **D12. New changes** in `engine/core/session/changes.ts`: `modeSet`,
    `standInsGiven`, `standInsLinked` and `standInSplit`. The existing
    change `linked`, for labelling, is unchanged. The table is saved with
    the saver's `file()`. The table's file is written with the same
    indentation as the project record, so its stored bytes are fixed.

*   **D13. Making a pseudonymised file, in order.** It runs inside the
    existing operation `applying`. The Session's gate gains no operation
    and no busy code.
    1.  The Session's gate refuses with `stand-ins-unreadable` if the table is
        unreadable.
    2.  The effect gives stand-ins for the state that gate allowed, for
        ready documents only (Technical Plan section 3).
    3.  If the table gained a record, it queues the table with `file()`.
    4.  It awaits `flush()`, always. Unless `flush()` returns true, it
        refuses with `save-failed`.
    5.  It builds the cache key from that state and the table's new
        revision.
    6.  It sends the edits: removals as text and box edits, units as
        `standIn` edits. It does not read the state again.
    In Redact, steps 1 to 4 do not run, and the operation is today's.

*   **D14. The highlight in the markdown view.** For display only, each
    restored value is wrapped in U+E000 and U+E001. Those two code points
    are first removed from the display copy if the reply holds them. A
    small rehype plugin, written in `app/RestoredMarkdown.tsx`, turns what
    lies between them into a highlight. Inside code and inside a link's
    address the two code points are removed and nothing is highlighted.
    The plugin's types come from `@types/hast`, added as a development
    dependency.

*   **D15. Packages:** `react-markdown` 10.1.0 and `remark-gfm` 4.0.1, as
    dependencies, pinned to those versions. If either version is not the
    current one when S5 starts, S5 pins the current one and says so in
    its pull request. Both are imported in the ordinary way and are part
    of the main bundle. `tests/e2e/bundle.spec.ts` is not changed.

*   **D16. The commit gate.** Code that a slice adds and that nothing uses
    until a later slice would fail the audit. `.fallowrc.json` therefore
    gains entries, each marked with a comment that names this decision:
    *   one `overrides` entry that sets `unused-files`, `unused-exports`
        and `complexity-crap` to `warn` for the five files S2 creates
        outside tests: `engine/model/standIns.ts`,
        `engine/model/stretches.ts`, `engine/core/formats/standIns.ts`,
        `engine/core/stored/standIns.ts` and
        `engine/core/session/slices/standIns.ts`;
    *   one `ignoreExports` entry for each existing file in which a slice
        adds an export that nothing uses yet. The audit of the slice
        shows which; the slice's pull request lists them.
    An entry is removed by the slice that first uses the code. S3 removes
    S2's entries. Where S3 itself adds code that S4 or S6 first uses, S3
    adds an entry of the same kind and that later slice removes it. S0b
    adds test files only and needs no entry. SC needs one only if the
    audit reports `DownloadState` as unused; the type stays, because the
    stored field keeps it.

*   **D17. Unit tests.** Four tables are unit tests because they are tables:
    the form of a stand-in and the code table against the schema; the
    table of stand-ins (giving, the parser's refusals); stretches, with
    the nine overlap cases and end punctuation; and the matcher. S2 has
    no browser path, so its behaviour is shown by these and by one engine
    test of opening a project. The overlap cases are also browser tests
    in S3.

*   **D18. `download`.** The field `download` of a document
    (`DownloadState` in `engine/model/project.ts`) stays in the record.
    After SC nothing sets it: the command `documents.markDownloaded`, the
    change `downloaded`, the line in `slices/marks.ts` that sets
    `"changed"` and the line in `spread.ts` that does the same are
    removed.

*   **D19. The writer's data and the forms of its functions.** The names can
    change in S3; the shape may not.

    ```text
    // engine/pdf/write/common.ts
    Redaction    = { box, textArea, printed }                 // as today
    StretchLines = { standIn, lineBoxes, inkBands }           // one stretch on one page, from the
                                                              // guard; lineBoxes are trimmed
    PageEdits    = { redactions: Redaction[], stretches: StretchLines[] }
    Written      = { page, box, standIn }                     // a stand-in as drawn

    // engine/pdf/write/redact.ts
    editsByPage(original, edits) -> Map<PageIndex, PageEdits> // replaces redactionsByPage; a page is in
                                                              // the map when it has a removal or a
                                                              // part of a standIn edit
    redact(original, byPage, appearance) -> { bytes, written: Written[] }

    // engine/pdf/write/check.ts
    check(original, output, byPage, written, appearance)
    partlyCoveredDrawing(page, ours: Box[], judged: Box[], allowWhole: boolean)
    ```

    *   `redact` and `check` loop over every page in the map. Today they
        loop over pages with redactions only.
    *   The missing-letter and moved-letter tests of rule 2 are given the
        redactions' text areas and every stretch's ink bands.
    *   `textUnderBoxes` is given redactions only. A patch never goes to
        it.
    *   `imagesUnderBoxes` is given the redactions' boxes and the
        stretches' line boxes.
    *   `partlyCoveredDrawing` today takes one list for two jobs. It gets
        two lists. `ours` holds rectangles to leave out: the redactions'
        boxes and the patches. `judged` holds the boxes under which a
        drawing is refused. Rule 6 calls it with the redactions' boxes
        and `allowWhole` false, which is today's behaviour: a drawing
        still wholly under a box is refused. Rule 7 calls it with the
        stretches' line boxes and `allowWhole` true: a plain rectangle or
        straight line may lie wholly under a value, and any other drawing
        whose bounds overlap the box is refused.
    *   For a stretch on two pages, `redact` measures the runs on both
        pages before it writes either, and writes the stand-in on the
        page of the widest run.
    *   Size, direction and colour of a character come from the walk
        `readText` already does (`engine/pdf/text.ts`), as a third list
        beside the two it returns. No second walk over the page is added.
    *   A character is found by its offset in the page's stored text, the
        offsets `readText` gives.
    *   **The record for goal G3.** `tests/e2e/redact-unchanged.spec.ts`
        makes the redacted file of every leak entry that is not refused.
        With the repo's MuPDF build it reads, for each page, the decoded
        bytes of the page's content streams and the decoded pixels of
        each image, and takes a SHA-256 of each. The record is
        `fixtures/golden/redact-content.json`, keyed by the entry's `id`.
        `REDACT_RECORD=1` records it; without it the test compares. S1
        records it from today's writer. S3 must not record it again.

### 3. The code table

A code is two to sixteen capital letters, differs from every other code,
and is not `TYPE` followed by letters. The table has the 73 types of
`dataset/ground-truth.schema.json` (`generalType`, then
`identifierType`); 72 have a code. S2 adds a unit test that checks the
table against the schema: every type but `other` has a code, no two
share one, and each has the right form.

| Type id | Name the user sees | Code |
| --- | --- | --- |
| `other` | Redacted | none: always removed |
| `person` | Person | `PERSON` |
| `address` | Address | `ADDRESS` |
| `email` | Email | `EMAIL` |
| `phone` | Phone | `PHONE` |
| `date-of-birth` | Date of birth | `DOB` |
| `government-id` | Government ID | `GOVID` |
| `financial-account` | Financial account | `ACCOUNT` |
| `payment-card` | Payment card | `CARD` |
| `ip-address` | IP address | `IP` |
| `credential` | Credential | `CREDENTIAL` |
| `url` | URL | `URL` |
| `signature` | Signature | `SIGNATURE` |
| `photo` | Photo | `PHOTO` |
| `iban` | IBAN | `IBAN` |
| `us-ssn` | SSN | `SSN` |
| `us-itin` | ITIN | `ITIN` |
| `us-ein` | EIN | `EIN` |
| `us-ptin` | PTIN | `PTIN` |
| `us-routing-number` | Bank routing number (US) | `ROUTING` |
| `us-bank-account` | Bank account number (US) | `USACCOUNT` |
| `us-passport` | Passport number (US) | `USPASSPORT` |
| `us-drivers-license` | Driver's license (US) | `USLICENSE` |
| `us-npi` | NPI | `NPI` |
| `us-dea-number` | DEA number | `DEA` |
| `us-mbi` | Medicare Beneficiary Identifier | `MBI` |
| `uk-nino` | National Insurance number | `NINO` |
| `uk-nhs-number` | NHS number | `NHS` |
| `uk-utr` | UTR | `UTR` |
| `uk-vat-number` | VAT number (UK) | `UKVAT` |
| `uk-driving-licence` | Driving licence (UK) | `UKLICENCE` |
| `uk-passport` | Passport number (UK) | `UKPASSPORT` |
| `uk-sort-code-account` | Sort code and account number | `SORTCODE` |
| `uk-vehicle-registration` | Vehicle registration (UK) | `UKVEHICLE` |
| `in-aadhaar` | Aadhaar | `AADHAAR` |
| `in-aadhaar-vid` | Aadhaar Virtual ID | `AADHAARVID` |
| `in-pan` | PAN | `PAN` |
| `in-gstin` | GSTIN | `GSTIN` |
| `in-voter-id` | Voter ID (EPIC) | `VOTERID` |
| `in-passport` | Passport number (India) | `INPASSPORT` |
| `in-driving-licence` | Driving licence (India) | `INLICENCE` |
| `in-vehicle-registration` | Vehicle registration (India) | `INVEHICLE` |
| `in-bank-account` | Bank account number (India) | `INACCOUNT` |
| `in-ifsc` | IFSC | `IFSC` |
| `in-upi-id` | UPI ID | `UPI` |
| `in-tan` | TAN | `TAN` |
| `in-uan` | UAN | `UAN` |
| `in-abha-number` | ABHA number | `ABHA` |
| `ca-sin` | SIN | `SIN` |
| `ca-business-number` | Business Number (Canada) | `CABN` |
| `ca-bc-phn` | BC Personal Health Number | `PHN` |
| `ca-bank-account` | Bank account number (Canada) | `CAACCOUNT` |
| `ca-passport` | Passport number (Canada) | `CAPASSPORT` |
| `ca-drivers-licence` | Driver's licence (Canada) | `CALICENCE` |
| `au-tfn` | TFN | `TFN` |
| `au-abn` | ABN | `ABN` |
| `au-acn` | ACN | `ACN` |
| `au-medicare-number` | Medicare number (Australia) | `MEDICARE` |
| `au-bank-account` | Bank account number with BSB | `AUACCOUNT` |
| `au-passport` | Passport number (Australia) | `AUPASSPORT` |
| `au-drivers-licence` | Driver's licence (Australia) | `AULICENCE` |
| `bic` | BIC | `BIC` |
| `lei` | LEI | `LEI` |
| `isin` | ISIN | `ISIN` |
| `cusip` | CUSIP | `CUSIP` |
| `crypto-wallet-address` | Crypto wallet address | `WALLET` |
| `us-court-case-number` | Court case number (US) | `CASE` |
| `mac-address` | MAC address | `MAC` |
| `imei` | IMEI | `IMEI` |
| `us-provider-tax-id` | Provider tax ID (US) | `PROVIDERTAX` |
| `health-insurance-member-id` | Health insurance member ID | `MEMBERID` |
| `insurance-claim-number` | Insurance claim number | `CLAIM` |
| `prescription-number` | Prescription number | `RX` |

### 4. Target files, by slice

Every file a slice creates or changes, and what changes in it. Each slice
also updates the `README.md` of every folder it changes; those are listed
with the slice.

#### S0a. The reading test

| File | Change | What |
| --- | --- | --- |
| `tests/oracle/make_fixtures.py` | Modify | The builder of the plain page described in section 1, `fixtures/reading-plain.pdf` |
| `tools/reading-fixtures/build.ts` | Create | From the plain page, with the repo's MuPDF build: deletes each value's text, adds the stand-in in each placement and at each width, and writes the eight fixtures |
| `fixtures/reading-*.pdf` | Create | The plain page and the fixtures: two placements by four widths |
| `tests/oracle/read_fixtures.py` | Create | Runs pdfminer, PDFium and pypdf on each fixture, and pdftotext if it is installed, and prints where each stand-in was read. Its name does not match pytest's patterns, so `pnpm test` does not run it |
| `tests/oracle/pyproject.toml`, `tests/oracle/uv.lock` | Modify | pypdf joins the checker's development dependencies, pinned to one version |
| `tests/oracle/README.md`, `tools/README.md` | Modify | The reading fixtures and the two scripts. Running `make_fixtures.py` also rewrites the two encrypted fixtures; those rewrites are not committed |
| `docs/designs/pseudonyms-and-restore/reading-test.md` | Create | The readers' results, an empty table for the uploads, and room for the verdict. The author fills in the uploads, the models, the date and the verdict |

#### S0b. Facts about MuPDF.js

| File | Change | What |
| --- | --- | --- |
| `engine/pdf/mupdfFacts.test.ts` | Create | One test for each of the six questions. Each builds its PDF in memory, as `engine/pdf/allowlist.test.ts` does. It does not change `glyphsOf`, which the writer and its check call |
| `tools/font-facts/write.ts` | Create | For question 1: writes one small PDF for each font and script into a temporary folder |
| `tests/oracle/font_facts.py` | Create | For question 1: reads those PDFs with pdfminer and PDFium and prints what each read. Its name does not match pytest's patterns |
| `docs/designs/pseudonyms-and-restore/mupdf-facts.md` | Create | The six answers, the font names for D9, the output of `font_facts.py`, and the author's decision for each bad answer |

#### SC. The download chip

| File | Change | What |
| --- | --- | --- |
| `app/Explorer.tsx` | Modify | The download label is removed: `downloadLabel` and the element that shows it. The review badge `reviewChip` stays |
| `app/useCleanedView.ts` | Modify | It no longer calls `markDownloaded` |
| `engine/api/facade.ts`, `engine/core/session/facade.ts`, `engine/core/session/gate.ts`, `engine/core/session/changes.ts`, `engine/core/session/slices/operation.ts`, `engine/core/session/slices/marks.ts`, `engine/model/spread.ts` | Modify | D18: `markDownloaded`, the change `downloaded` and the two lines that set `"changed"` are removed |
| `engine/model/project.ts` | Modify | The comment on `download` says nothing sets it |
| `engine/core/session/facade.test.ts` | Modify | The test of `markDownloaded` is removed. In the test of what is refused while a heads-up is open, the line that calls `markDownloaded` is removed and the rest stays |
| `.fallowrc.json` | Modify | Only if the audit reports `DownloadState` as unused (D16) |
| `fixtures/golden/expected/project.json`, `fixtures/golden/project/cross-page/.redactorator/pdf-3/project.json` | Modify | Recorded again with `GOLDEN_UPDATE=1`: a download no longer stores `"downloaded"` |
| `tests/e2e/cleaned-view.spec.ts`, `tests/e2e/history.spec.ts`, `tests/e2e/spreading.spec.ts` | Modify | The download label's assertions are removed. One assertion is added: the documents list shows no download label after a download |
| `app/README.md`, `engine/api/README.md`, `engine/core/session/README.md`, `engine/core/session/slices/README.md`, `engine/model/README.md` | Modify | The chip and its command are gone |

#### S1. The outside checker

| File | Change | What |
| --- | --- | --- |
| `tests/oracle/oracle/checks.py` | Modify | Two new checks. `stand-in`: in a region, pdfminer and PDFium both read exactly the given stand-in, and nothing else is centred there. `reads-as`: in a region, both read the given text, compared without whitespace and after NFKC. The existing `positions` gains an optional list of regions to leave out. The existing `pixels` judges an image under a value |
| `tests/oracle/oracle/__main__.py` | Modify | Each new check joins `CHECKS` with its sort: `stand-in` and `reads-as` are leak checks, because each fails on the file before it is written |
| `tests/oracle/tests/test_checks.py` | Modify | For each new check, a file built to fail it |
| `tests/oracle/tests/test_manifest.py` | Modify | `pseudonymise` is an optional field of an entry, outside `FIELDS`, which lists the required ones. It has a shape check of its own. The rules that hold for `checks` hold for its checks too |
| `tests/oracle/leak-vectors.json` | Modify | Each entry whose mark is text, whose type is not Redacted, and whose value has a letter or a digit gains `pseudonymise: { expect, checks }`. For an entry that is clean in Redact: `absent` for the value, `positions` for the rest, and `pixels` where the value lies over an image; S3 adds `stand-in` with its region. An entry that Redact refuses because deleting the text takes more than was marked (`tall-letter-boxes`, refused with `extra-text-removed`) is refused the same way in Pseudonymise, since the same pass deletes its text. Entries with a box, or of the type Redacted, have no such field and are judged by `checks` in both modes |
| `tests/oracle/make_fixtures.py` | Modify | The fixtures below |
| `fixtures/pseudonym-*.pdf` | Create | A short value ("Al"); a value at a line end (`pseudonym-line-end.pdf`); two marked values with one space between; a value on a tinted band with an underline; a value on a form's underline inside a table drawn with straight lines; a name drawn as shapes under a hidden text layer, to be refused; closely set lines over an image, for the trimmed boxes; a mark with a comma at its end and a number in brackets; a value over an image, as visible text and as invisible text; a value on rotated text; a justified line with wide gaps; each overlap case A to I; a stretch wholly under a box; a box that clips one character of a marked value |
| `fixtures/ai-*.pdf` | Create | AI-style PDFs, each holding known stand-ins and saying which are expected to be restored: one text object with relative moves; a matrix for each run; kerned arrays; one word for each operator; a table cell; a stand-in split over two lines; a stand-in at a line end before a line that starts with a digit; an invented stand-in; a form field and a link |
| `tests/e2e/redact-unchanged.spec.ts`, `fixtures/golden/redact-content.json` | Create | Goal G3, as D19 says. Recorded here, from today's writer |
| `tests/e2e/oracle.ts` | Modify | The spec's types for the new checks. Expected values and regions stay in `leak-vectors.json` and in the test files, as today; no truth files are added |
| `tests/oracle/README.md` | Modify | The new checks and fixtures |

#### S2. Stand-ins in the core

| File | Change | What |
| --- | --- | --- |
| `engine/model/standIns.ts` | Create | The form of a stand-in and its parser; the code table; a custom type's code; the table (`given`, `links`) and what is worked out from it; the pure function that gives stand-ins to a list of units in order |
| `engine/model/standIns.test.ts` | Create | The code table against the schema; custom codes and clashes; the order of giving; a record kept; the same stand-in for a value asked for again; a stand-in never given twice |
| `engine/model/stretches.ts` | Create | A document's removals and stretches from its marks, by rules 1 to 5 of Technical Plan section 5 and D3; whether a document needs its page text |
| `engine/model/stretches.test.ts` | Create | The nine overlap cases; a mark with punctuation at its ends; a mark with no letter or digit |
| `engine/model/document.ts` | Modify | The mode's type: `redact` or `pseudonymise` |
| `engine/model/markTypes.ts` | Modify | The order of types of D4 |
| `engine/model/README.md` | Modify | The new files and the mode |
| `engine/core/formats/standIns.ts` | Create | Encoder and parser for `stand-ins.json`, with the refusals of Technical Plan section 3 |
| `engine/core/formats/standIns.test.ts` | Create | One case for each refusal, a file of a later version, and a file that parses |
| `engine/core/formats/README.md` | Modify | The new format |
| `engine/core/stored/standIns.ts` | Create | Read the table through the Store: "no such file" is an empty table; a refused file, and any other failed read, is "unreadable" |
| `engine/core/stored/README.md` | Modify | The new file, and why it sits beside the reader folders |
| `engine/core/library/effects/open.ts` | Modify | Opening a project reads the table and gives it to `openSession` |
| `engine/core/library/effects/open.test.ts` | Create | The engine test of this slice's "done when": a damaged table, a table that cannot be read, and no file |
| `engine/core/library/effects/README.md` | Modify | The same |
| `engine/core/problems.ts` | Modify | The notice that the table cannot be read. It is raised after the `opened` change, which clears every problem, and it is not cleared until the project closes |
| `engine/core/session/facade.ts` | Modify | `openSession` takes the table, or "unreadable"; `firstParts` holds it |
| `engine/core/session/slices/standIns.ts` | Create | The table or "unreadable", its revision, and the stretches found when stand-ins were last given |
| `engine/core/session/slices/index.ts` | Modify | The new state slice joins `SessionParts` |
| `engine/core/session/changes.ts` | Modify | The change `standInsGiven` |
| `engine/core/session/effects/save.ts` | Modify | Its comments, which speak of findings files only |
| `engine/core/README.md`, `engine/core/session/README.md`, `engine/core/session/slices/README.md`, `README.md` | Modify | The state slice, the new change, and the table's file among what lives outside the reader folders |
| `engine/api/errors.ts`, `engine/api/README.md` | Modify | `stand-ins-unreadable` |
| `.fallowrc.json` | Modify | The entries of D16 for this slice |

#### S3. The writer

| File | Change | What |
| --- | --- | --- |
| `engine/model/document.ts` | Modify | The `standIn` kind of `Edit` |
| `engine/model/parse.ts` | Modify | `parseEdit` reads the new kind and refuses what Technical Plan section 6 says it refuses |
| `engine/model/errors.ts` | Modify | `drawing-under-value` joins `writerErrorCodes` |
| `engine/pdf-protocol/messages.ts`, `engine/pdf-protocol/parse.ts` | Modify | The `applied` reply gains the list of stand-ins written |
| `engine/pdf/trim.ts` | Create | `trimmed` and the function it uses, moved from `engine/pdf/write/redact.ts` with no edit inside them |
| `engine/pdf/replace.ts` | Create | The shared step: a space (D5), the squeeze (D6), the text written into the page's content, and the test that text reads back in a box. It takes its font from its caller (D7) and wraps and extends a page's content through the functions of D8 |
| `engine/pdf/text.ts` | Modify | `readText` also returns each character's size, direction and colour (D19) |
| `engine/pdf/glyphs.ts` | Modify | `export` is added to `sameBaseline`. Nothing else changes |
| `engine/pdf/write/common.ts` | Modify | The types of D19 |
| `engine/pdf/write/redact.ts` | Modify | `editsByPage` replaces `redactionsByPage`. Steps 2 to 4 and 7, and the stand-in parts of steps 5 and 8, of Technical Plan section 6. `trimmed` is imported from `engine/pdf/trim.ts`. The font and the wrapping go through the functions of D8. `HELVETICA_WIDTHS` and `pdfString` stay, and are handed to the shared step |
| `engine/pdf/write/check.ts` | Modify | The forms of D19: rule 2 with the stretches' ink bands, rule 4, rule 5 with both lists of boxes, rule 6 with the patches left out, rule 7 |
| `engine/pdf/write/index.ts` | Modify | `writeAndCheck` returns the stand-ins written |
| `engine/pdf/apply.ts` | Modify | The reply carries them |
| `engine/pdf/write/README.md`, `engine/pdf/README.md`, `engine/pdf-protocol/README.md`, `README.md` | Modify | The new kind, the new steps and the check; the root README's description of the redact steps |
| `engine/core/pdf-client/client.ts`, `engine/core/pdf-client/README.md` | Modify | The reply's new field |
| `engine/core/session/effects/standIns.ts` | Create | Giving stand-ins when a file is made: works out the stretches of the ready documents, reads the page texts it needs with `storedTexts`, calls the pure function of S2, queues the table with the saver's `file()` |
| `engine/core/session/effects/apply.ts` | Modify | `applyOutput` follows D13 in Pseudonymise. In Redact it is unchanged |
| `engine/core/session/gate.ts` | Modify | Refuses a pseudonymised file with `stand-ins-unreadable` |
| `engine/core/session/changes.ts` | Modify | `OutputTag` gains the mode and the revision (D10); the change `modeSet`; `applied` carries the stand-ins written |
| `engine/core/session/slices/output.ts`, `engine/core/session/slices/standIns.ts`, `engine/core/session/selectors.ts`, `engine/api/state.ts` | Modify | The Session holds the mode. `validOutput` compares the kept file's mode and revision with the Session's. The kept file's stand-ins are published with it, and so is the mode |
| `engine/core/session/effects/open.ts` | Modify | The viewer's page drawing uses `validOutput` as changed, so it never draws the other mode's file |
| `engine/core/session/facade.ts`, `engine/api/facade.ts` | Modify | `output.setMode(mode)`. `output.apply()` and `output.bytes()` keep their forms |
| `engine/core/session/facade.test.ts`, `engine/core/session/output.test.ts` | Modify | The existing tests of `apply` and of the `applied` change follow the new tag and the new field. New: a change of mode makes the kept file out of date in both directions; a new revision does so only in Pseudonymise; stand-ins are given in order; the file waits for the save; a failed save refuses the file also when no record is new (CUJ 18) |
| `engine/core/session/README.md`, `engine/core/session/effects/README.md`, `engine/core/session/slices/README.md`, `engine/api/README.md` | Modify | The same |
| `app/ModeSwitch.tsx` | Create | The switch: two radio buttons that call `output.setMode` |
| `app/TopBar.tsx` | Modify | The switch joins the bar. The mode is read from the engine's published state; the app keeps no copy |
| `app/errors.ts` | Modify | The sentence for `drawing-under-value` |
| `app/README.md` | Modify | The switch |
| `.fallowrc.json` | Modify | S2's entries of D16 are removed; this slice's are added |
| `tests/oracle/leak-vectors.json` | Modify | Each `pseudonymise` field gains its `stand-in` check with the region the writer's rule gives |
| `tests/e2e/app.ts` | Modify | Helpers: set the switch; download in a mode |
| `tests/e2e/pseudonymise.spec.ts` | Create | CUJs 1, 3, 4, 5, 13, 18, 20 and 21, and the first half of CUJ 17, each file judged by the outside checker |
| `tests/e2e/overlap-stand-ins.spec.ts` | Create | One test for each overlap case, and one for a stretch with no run |
| `tests/e2e/leak-suite.spec.ts` | Modify | Every entry runs in Redact. An entry with a `pseudonymise` field also runs in Pseudonymise and is judged by that field. An entry with a box, or of the type Redacted, also runs in Pseudonymise and is judged by `checks`. An entry that is refused when its document is added, or that has no mark, runs once |
| `tests/e2e/goldenSession.ts`, `tests/e2e/golden.spec.ts`, `fixtures/golden/expected/stand-ins.json` | Modify, Modify, Create | The golden session turns the eye on once in Pseudonymise, so the table's stored bytes are fixed. It does not download, so the project record does not change. The golden form reads the table's file as well |
| `tests/e2e/preview.spec.ts` | Modify | A refusal by rule 4 or rule 7 shows the page, as other refusals do |

#### S4. The app in Pseudonymise

| File | Change | What |
| --- | --- | --- |
| `app/useTabs.ts` | Modify | A tab is a document, the Stand-ins tab or a restore result. Only document tabs are remembered |
| `app/DocumentTabs.tsx` | Modify | Draws the kinds; the pinned tab has no close button |
| `app/StandInsTab.tsx` | Create | The rows, the search box, the empty line |
| `app/StandInMarks.tsx` | Create | The underline at each space of the kept file, with the spellings, type and places on hover and on focus |
| `app/PageView.tsx`, `app/PageList.tsx` | Modify | Mount the underlines in Pseudonymise with the eye on |
| `app/ProjectView.tsx`, `app/useDocumentInEngine.ts` | Modify | Show the view of the tab in front; only a document tab opens a document |
| `app/TopBar.tsx` | Modify | The eye's and Download's words in each mode; controls dimmed by the kind of tab in front |
| `app/useCleanedView.ts` | Modify | The file names in each mode |
| `app/useMessages.ts` | Modify | The line after the check, in each mode. The function that builds it takes two counts: values replaced and boxes |
| `app/errors.ts` | Modify | The sentence for `stand-ins-unreadable` |
| `app/README.md` | Modify | The kinds of tab and the new files |
| `engine/core/session/selectors.ts`, `engine/api/state.ts` | Modify | The Stand-ins tab's rows are published: stand-in, spellings, type, places and documents. The places and documents have the shape `reachOf` in `engine/model/spread.ts` already gives for a value |
| `engine/api/README.md`, `engine/core/session/README.md` | Modify | The published rows |
| `.fallowrc.json` | Modify | The entries of D16 for what this slice first uses are removed |
| `tests/e2e/stand-ins.spec.ts` | Create | CUJ 11; CUJ 19; the second half of CUJ 17; the tab comes and goes with the switch; the empty line; search; the marks panel names no stand-in |
| `tests/e2e/cleaned-view.spec.ts` | Modify | CUJ 2; the eye and the file names in both modes; the line after the check in Pseudonymise |
| `tests/e2e/top-bar.spec.ts` | Modify | The switch's place and name |
| `tests/e2e/app.ts` | Modify | Helpers: open the Stand-ins tab; read its rows |

#### S5. Restore from text

| File | Change | What |
| --- | --- | --- |
| `package.json`, `pnpm-lock.yaml`, `README.md` | Modify | D15 and the development dependency of D14; the root README's list of dependencies |
| `engine/model/restore.ts` | Create | The matcher, and the pure function that restores text |
| `engine/model/restore.test.ts` | Create | The table of what matches and what does not, from Technical Plan section 7 |
| `engine/core/session/effects/restore.ts` | Create | Calls the pure function with the table's records. It keeps nothing |
| `engine/core/session/facade.ts`, `engine/core/session/gate.ts`, `engine/api/facade.ts` | Modify | `restore.text`; refused while the table is unreadable |
| `engine/model/README.md`, `engine/core/session/README.md`, `engine/core/session/effects/README.md`, `engine/api/README.md` | Modify | The same |
| `app/RestoreDialog.tsx` | Create | The text box, the file button for `.txt` and `.md`, the project's name |
| `app/useRestore.ts` | Create | Holds restore results in memory; reads a chosen file as UTF-8 and refuses one that is not |
| `app/RestoreTab.tsx` | Create | A pasted reply or a `.md` file is shown as formatted markdown. A `.txt` file is shown as plain text. The tab says the result is not saved |
| `app/RestoredMarkdown.tsx` | Create | The only file that imports react-markdown, in the ordinary way: no raw HTML, links and images inert, the highlight of D14 |
| `app/TopBar.tsx` | Modify | The Restore button; in a restore tab Download saves the result |
| `app/download.ts` | Modify | Saving a text file; the restored file's name |
| `app/useMessages.ts` | Modify | The three restore sentences |
| `app/errors.ts` | Modify | The sentence for a file that is not UTF-8 |
| `app/README.md` | Modify | The same |
| `tests/e2e/restore-text.spec.ts` | Create | CUJs 6, 7, 9, 10, 14, 15 and 16; a restore tab holds no image element and no link target; raw HTML is shown as text |
| `tests/e2e/network.spec.ts` | Modify | A restore of a reply that holds a remote image and a link sends no request. This slice owns that test |

#### S6. Restore into a PDF

| File | Change | What |
| --- | --- | --- |
| `.fallowrc.json` | Modify | The zones `pdf-restore-file` and `pdf-restore`, listed before `pdf` as the prepare zones are, with the rules of Technical Plan section 10. The entries of D16 for what this slice first uses are removed |
| `engine/pdf/restoreFile.ts` | Create | The entry file: takes the worker's `restore` request, calls the folder below, and builds the reply |
| `engine/pdf/restore/index.ts` | Create | Restore of one PDF: open with `load` from `engine/pdf/read.ts`, per page find and write, save whole, check, and write once more without every stand-in that failed |
| `engine/pdf/restore/find.ts` | Create | Stand-ins on a page, one line at a time, with the model's matcher and the line-end rule |
| `engine/pdf/restore/font.ts` | Create | The font handed to the shared step (D7, D9): one font of the MuPDF build for each script, its widths, and how a string is encoded for it |
| `engine/pdf/restore/check.ts` | Create | Each value reads back where it was written; nothing else removed or moved, with `missingGlyphs` and `movedGlyphs` |
| `engine/pdf/restore/README.md` | Create | The folder's contract |
| `engine/model/errors.ts` | Modify | `restoreErrorCodes` |
| `engine/api/errors.ts` | Modify | `restore-failed` is among the codes the app has a sentence for |
| `engine/pdf-protocol/messages.ts`, `engine/pdf-protocol/parse.ts` | Modify | Requests `restore` (a number, the bytes, the records as stand-in and text), `restorePage` (the number, a page, a scale) and `restoreClose` (the number); replies `restored` (the number, the bytes, the pages, the count) and, for `restorePage`, the reply that a page request has today. `restore-failed` joins `engineErrorCodes` |
| `engine/pdf/handler.ts`, `engine/pdf/state.ts`, `engine/pdf/render.ts`, `engine/pdf/messages.ts` | Modify | The worker routes the new requests and keeps restored documents by number |
| `engine/core/restore-client/client.ts` | Create | A client of its own for the restore worker. It does not report to the engine's worker status |
| `engine/core/restore-client/README.md` | Create | Its contract |
| `engine/core/createEngine.ts` | Modify | The engine takes a function that starts the restore worker, as it takes one for detection |
| `engine/host-browser/createBrowserEngine.ts`, `engine/host-browser/workerChannel.ts` | Modify | Starts a second worker from the PDF worker's script |
| `engine/core/session/effects/restore.ts`, `engine/core/session/facade.ts`, `engine/api/facade.ts` | Modify | `restore.pdf`, `restore.page`, `restore.close`; closing the Session ends the worker |
| `engine/core/session/facade.test.ts` | Modify | The test's host gains a function that starts a restore worker |
| `app/RestoreDialog.tsx` | Modify | The file button also takes `.pdf` |
| `app/RestoreTab.tsx`, `app/useRestore.ts` | Modify | The view of a restored PDF, drawn page by page |
| `app/errors.ts`, `app/useEngineError.ts` | Modify | The sentence for `restore-failed`. For `encrypted` and `open-failed` in a restore, the sentences the app already has. `useEngineError` shows `restore-failed` as it shows other refusals |
| `tests/oracle/make_fixtures.py`, `fixtures/ai-no-font.pdf` | Modify, Create | An AI-style PDF whose stand-in stands for a value no font of the build can write, by S0b's first answer |
| `tests/e2e/fakes.ts` | Modify | A fake that reaches the restore worker only |
| `tests/e2e/restore-pdf.spec.ts` | Create | CUJ 8 on each AI-style fixture, judged with `reads-as` and `positions`; a stand-in that fails is left and the rest restored; a stopped restore worker leaves the project's documents working |
| `README.md`, `engine/README.md`, `engine/pdf/README.md`, `engine/pdf-protocol/README.md`, `engine/core/README.md`, `engine/host-browser/README.md`, `engine/core/session/README.md`, `engine/core/session/effects/README.md`, `engine/api/README.md`, `app/README.md` | Modify | The restore worker, the new zones and the new commands; the root README's count of PDF workers |

This slice does not change `engine/pdf/replace.ts` or anything under
`engine/pdf/write/`, so it needs no new leak fixture. If building shows
that the shared step must change after all, that change comes with a leak
fixture and runs the leak suite and `redact-unchanged.spec.ts` again.

#### S7. Linking

| File | Change | What |
| --- | --- | --- |
| `engine/model/standIns.ts` | Modify | Link and split on the table |
| `engine/core/session/changes.ts`, `engine/core/session/slices/standIns.ts` | Modify | The changes `standInsLinked` and `standInSplit` |
| `engine/core/session/effects/standIns.ts`, `engine/core/session/facade.ts`, `engine/core/session/gate.ts`, `engine/api/facade.ts` | Modify | `standIns.link` and `standIns.split`; refused for stand-ins of different types and while the table is unreadable |
| `app/StandInsTab.tsx` | Modify | The two steps of linking; "Split off" |
| `tests/e2e/linking.spec.ts` | Create | CUJ 12: what new files write, what an old reply restores to, and splitting off; a value marked again keeps its link |
| `tests/e2e/app.ts` | Modify | Helpers: link rows; split a spelling off |
| `engine/model/README.md`, `engine/core/session/README.md`, `engine/core/session/slices/README.md`, `engine/core/session/effects/README.md`, `engine/api/README.md`, `app/README.md` | Modify | Link and Split off |

#### S8. The exit

| File | Change | What |
| --- | --- | --- |
| `tests/e2e/round-trip.spec.ts` | Create | The round trips of section 5 |
| `docs/designs/pseudonyms-and-restore.md` | Modify | This design, brought in line with what building changed, with an appendix of those changes |

### 5. Round trips with no AI in the loop

1.  **Text.** Pseudonymise `pseudonym-line-end.pdf` in the browser. The
    test builds a reply from its stand-ins with each change of goal G5,
    restores it, and compares the result with an expected string.
2.  **The app's own file.** A pseudonymised PDF is given to Restore. The
    outside checker's `reads-as` finds each original value at its position.
    This is a test only; the product does not do it.
3.  **After changes.** Download document A pseudonymised and build a
    reply from its stand-ins. Then change a value's type by approving
    another document (CUJ 9), remove a mark and mark it again (CUJ 10),
    and link two spellings (CUJ 12). The reply restores to the same text
    as before these changes.

### Verification Plan

*   **The one command:** `pnpm test`, at the end of every slice. It runs the
    typecheck, the zone rules, the unit tests, the tools' tests with the
    outside checker, the browser tests and the audit.
*   **Unit and engine tests:** the four tables of D17;
    `engine/pdf/mupdfFacts.test.ts`; the engine test of opening a project
    (S2); the Session's tests of the mode, of giving stand-ins and of the
    save (S3).
*   **The outside checker:** every new check has a file built to fail it.
*   **Browser tests:** the leak suite passes for every entry in both
    modes. Each of the twenty-one CUJs and each of the nine overlap cases
    has a browser test, and so has a stretch with no run. The redacted
    files are unchanged (G3).
*   **Goals to tests:**

| Goal | Shown by |
| --- | --- |
| G1, G4 | `pseudonymise.spec.ts` |
| G2 | `leak-suite.spec.ts` in Pseudonymise |
| G3 | `redact-unchanged.spec.ts` |
| G5 | `restore-text.spec.ts`, `restore.test.ts` |
| G6 | `restore-pdf.spec.ts` |
| G7 | `standIns.test.ts`, `restore-text.spec.ts` (CUJs 9 and 10), `round-trip.spec.ts` |
| G8 | `stand-ins.spec.ts`, which also shows that the marks panel names no stand-in; `cleaned-view.spec.ts` |
| G9 | `linking.spec.ts` |
| G10 | `overlap-stand-ins.spec.ts` |
| G11 | `restore-text.spec.ts` (CUJ 16), `network.spec.ts` |

*   **By hand, by the author:** the reading test of S0a. At the end, one
    round trip with Claude: the fixture `pseudonym-line-end.pdf` is
    pseudonymised and uploaded, Claude is asked to summarise it, and every
    stand-in in the reply restores to its value. The result is written
    into `reading-test.md`. These two steps are not part of `pnpm test`.

--------------------------------------------------------------------------------

*Drafted with EGM*
