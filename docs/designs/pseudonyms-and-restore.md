# Stand-ins and restore: the design of Phase 5

*   **Author:** Sahil Chaddha
*   **Status:** Revised on 3 December 2026, in slice S8, after every
    slice was built. The design is brought in line with the code as built
    in slices S4 to S7 and with the author's decision 50. The appendix
    "What building changed" lists each difference and whose decision it
    was. The author tried the phase by hand on 3 December 2026; the fixes
    to the app from that feedback add decisions 51 to 55 and 60 to 62. This revision
    has not been checked by a fresh reviewer.
*   **Date:** 3 December 2026

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 2.** Making a file gives
> stand-ins to the values of its own document only, not to every document's. A version's
> pseudonymised file is made the first time it is shown or downloaded, from the version's marks, and kept.
> **And slice 7 (section 5 there).** A value merged with others as "only the values" is written with the stand-in
> of their whole text at each place merged, one for two side by side, and restores to that text.
> **And slice 8 (section 5 there).** "Link others into this" is called "One value merge" in the Stand-ins tab. A One value
> merge in a document's list writes all its spellings with the main one's stand-in, with no link in the table.

> **The check warns, and never refuses** (owner, 16 December 2026;
> [warn-never-refuse.md](warn-never-refuse.md)). Every rule of the check below
> still runs. Where this design says a failed rule refuses the file, or that no
> pseudonymised file is made (rules 1 to 7, `drawing-under-value`,
> `stand-in-missing`, `check-failed`, `extra-text-removed`), the file is now
> written and given out, and the user is warned of what was found and on which
> page; a rule can be switched back to refusing. The appendix "What the owner's
> decision of 16 December 2026 changed" lists it.

This design was drafted from the Phase 5 brainstorm and then revised after
two reviews, each by eleven reviewers. The brainstorm's brief, the
reviewers' reports and the spikes' reports are working files and are not
part of the repository. Where they differ from this document, this
document takes their place. "The author" is the one person who owns this
product.

The author's decisions are recorded in the descriptions of the pull
requests that changed this file, in the repository `Sahil333/redactorator`.
They are pull requests 81, 83, 91, 102 and 103, the pull request of
slice S8, which records decision 50, pull request 109, which records
decisions 51 to 55 and 60, pull request 108, which records decisions
56 to 59, and pull request 110, which records decisions 61 and 62. Section 12 of the Technical Plan
lists the decisions; the pull
requests are where a reader can check them.

Two spikes and two test slices ran before this revision. Their results
are in the appendix "Results of the tests and spikes", because two of
them were not merged.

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
*   **Reader folder:** a folder inside a project's `.localguard/` folder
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
*   **Content stream:** the list of drawing instructions of a page.
*   **Reading order:** the order in which a tool gets a page's text when
    it follows the content stream. The AI tools tested read in this
    order, so text that is added at the end of the stream is read after
    the rest of the page, wherever it is drawn.
*   **Patch 0006:** the sixth of our patches to MuPDF
    (`vendor/mupdf/patches/`). With it, MuPDF's redaction can write a
    replacement text at the point where it removes a character. In this
    document "the patch" means this one.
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
*   **The spikes:** three tests of a technique, each run in a session of
    its own. The first tested restore into a PDF with reflow. The second
    tested drawings under a pseudonymised value. The third tested writing
    stand-ins inside the content stream, and produced patch 0006. Only
    the patch and the third spike's report are merged.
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

Six things make this hard in this app.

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
*   **AI tools read a page in the order of its content stream,** not in
    the order a person sees. Text added to a page afterwards is read
    after everything else, wherever it is drawn. A stand-in has to be
    written into the stream at the point where its value was.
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
    not part of the value and stays, but for a bracket whose partner is
    inside the value, which is part of it (section 5, decision 56).
*   **G3. The redacted output does not change.** For every entry of the
    leak list, the file written in Redact has the same page content and
    the same image pixels before and after this phase.
*   **G4. One stand-in per value and type, across the project.** The same
    value with the same type is written with the same stand-in in every
    document. A value Auto finds takes the type another document hides it
    with, unless its own document gives it one
    ([text-documents.md](./text-documents.md), section 6).
*   **G5. A reply as text restores exactly.** A pasted reply or a `.txt`
    or `.md` file restores when stand-ins come back with changed
    capitals, brackets, quotes, emphasis, a possessive, a backslash before
    the underscore, or a line break inside that is not between two
    digits. `PERSON_1` is never matched inside `PERSON_10`. Text shaped
    like a stand-in that the project did not give is left as it is.
*   **G6. A reply as a PDF restores.** In a PDF the AI made, each intact
    stand-in is replaced by its value: in the page's text, in the value of
    a text field, and in the address of a `mailto:` or web link
    (decision 57). A stand-in is **intact** when all
    its characters are on one line and the matcher finds it in that
    line's text, whatever the next line starts with (decision 58). Two
    kinds of intact stand-in are left as they are: one whose value holds
    a character no available font can write, and one whose restored value
    fails restore's check. pdfminer and PDFium both read
    each restored value at the position its stand-in had. Nothing else on
    the page moves. pypdf reads each restored field's value and link's
    address, and pdfminer reads the value in the field's appearance.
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
*   **G12. A stand-in is read in its sentence.** In a pseudonymised PDF,
    PDFium and pypdf, two readers that follow the content stream, each
    read every stand-in between the text that came before its value and
    the text that came after it. Claude and ChatGPT, given the file,
    return every stand-in in its sentence. This is shown by tests and by
    hand; the app's own check does not judge the reading order.

## Non-Goals

All decided by the author.

*   **Real-looking fake values.** Not before the first release.
*   **Scanned PDFs and images without a text layer.** Phase 7.
*   **Text files as documents.** No redaction or pseudonymising of `.txt`
    or `.md` in this phase. They are an input for restore only.
*   **Pasted text as a document.**
*   **Copying a pseudonymised file's text to the clipboard.**

    Since 30 December 2026 `.txt` files and pasted text are documents, and
    an approved one's text can be copied
    ([text-documents.md](./text-documents.md)). A PDF's still can't.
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
*   **A stand-in stretched to fill the room its value had.** A reader that
    goes by position on the page, such as pdfminer, can split a line at
    the gap after a short stand-in. The AI tools tested do not read that
    way.
*   **A stand-in for text that the patch cannot write one for.** Such a
    file is refused in Pseudonymise (section 6).
*   **A prompt to back up the table after pseudonymising.**
*   **Keeping a list of stand-ins outside the project folder.**
*   **How a pseudonymised PDF looks to a person.**
*   **Tidying the top bar.**

## Open Questions

*   **Q1. In which reading order do AI tools read a pseudonymised PDF?**
    **Answered.** They follow the content stream. With stand-ins added at
    the end of the stream, Claude (Sonnet) returned every sentence
    without its stand-in. The reading test failed, and the author decided
    that stand-ins are written inside the stream, where the value was
    (decision 41). The results are in the appendix.
*   **Q2. Which fonts are inside the MuPDF build, and what can they
    draw?** **Answered.** Latin with accents, Greek, Cyrillic, Chinese,
    Japanese and Korean. No font for Devanagari, Arabic or Hebrew; the
    author accepts that (decision 43). The results are in the appendix.
*   **Q3. Do Claude and ChatGPT read the new output in order?**
    **Answered: yes.** The author uploaded the reading page as slice S3's
    writer makes it, and reports no fault of the kind seen before
    (decision 45). The result is in the appendix.

No question is open.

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
    over two lines is left as it is; one at a line's end is restored,
    whatever the next line starts with. A form field that held `PERSON_1`
    holds and shows "Jane Roe"; a link to `mailto:EMAIL_1` goes to the
    email address. The notice counts each of them.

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
*   **Then**: the image's pixels under the name are turned white, and
    the stand-in is written over them, visible, where the hidden text was.
    The outside checker finds no ink of the name in the image.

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
    value lies on a drawing. The page shows where. A box drawn over the
    whole drawing gets a file in both modes; in Redact the name's own
    mark has to be removed first, because it covers only part of the
    drawing (issue 101). A value on a form's underline, or inside a table
    drawn with straight lines, is not refused.

### CUJ 21: A mark with punctuation at its end

*   **Given**: the user double-clicked "Roe," in "signed by Jane Roe, on
    3 May" and widened the mark to "Jane Roe,", comma included. On the
    next line, "Call (555) 123-4567 after noon.", the user marked the
    phone with its brackets.
*   **When**: the user downloads the document pseudonymised, and later
    restores a reply that says `PERSON_1's lease` and `call PHONE_1`.
*   **Then**: the file reads "signed by `PERSON_1`, on 3 May": the comma
    stays. It reads "Call `PHONE_1` after noon.": the opening bracket
    goes with the value, as its partner is inside it (decision 56). The
    reply restores to "Jane Roe's lease", with no comma, and "call
    (555) 123-4567".

### CUJ 22: The AI reads each stand-in in its sentence

*   **Given**: the reading page, a synthetic page with two paragraphs, a
    block in two columns and a table row, in which 15 values are marked.
*   **When**: the page is downloaded pseudonymised. In tests, PDFium and
    pypdf read its text. By hand, the author uploads it to Claude and to
    ChatGPT with the prompt "Repeat each sentence of the attached file
    exactly, one per line."
*   **Then**: each reader gives every sentence with its stand-in in it:
    "Her return lists the house at `ADDRESS_1` as her main home for the
    year." No stand-in comes after the rest of the page.

### CUJ 23: A value that cannot take a stand-in

*   **Given**: a PDF in which a marked name is written as text used as a
    stencil, one of the kinds of text the patch writes no stand-in for.
*   **When**: the user turns the eye on in Pseudonymise.
*   **Then**: no file is made. A message names the page and says the
    value cannot take a stand-in. The page shows where. In Redact the
    document can still be made, and so it can in Pseudonymise once the
    mark's type is changed to Redacted.

## Technical Plan (Architecture)

Section 12 lists the author's decisions and the proposals of this
document that the author approved. The body does not repeat who decided.
A reference such as "section 6" means a section of this Technical Plan.
The Detailed Implementation Plan has its own sections and its own list of
decisions, numbered D1 to D21.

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
 [one writer]  MuPDF writes each stand-in  |           -> markdown view
   as it deletes the value's text          +--> PDF:   restore worker
      |                                                value written in place
      v                                                -> PDF view
 [one check]
      |
      v
 redacted PDF or pseudonymised PDF
```

Left side: making a file. Right side: Restore. They share two things: the
table of stand-ins, and the way text is written into a page: MuPDF writes
the new text at the point in the content stream where it deletes the old
text (patch 0006). Nothing on the right side is stored.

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
`<project folder>/.localguard/stand-ins.json`. It sits beside the reader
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
or Download, in Pseudonymise. The steps run in this order. The marks are
those of the state of the project that the Session's gate allowed the
operation for. The new records are added to the table as it is once the
values are found, not to the table as the gate saw it, so that a link or
a split made in the meantime is kept (decision 50):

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
6.  The cache key is built from that state's edit count and the
    table's revision after the new records. The file is written from that
    state's marks and that table. The state is not read a second time. A mark made in the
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
    a letter nor a digit, but for a bracket whose partner is inside the
    stretch (below). Those end characters are kept in the file, as the
    punctuation beside a mark made by Auto mode is kept today.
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

**A bracket at an end** (decision 56). The brackets of the joined text
are paired as written text nests them: a closing bracket pairs with the
innermost opening bracket still open, if that one is of its kind. The
brackets are round, square and curly, read after NFKC, so their
full-width and small forms count too; angle brackets and the corner
brackets of Chinese and Japanese do not. After the end characters are
dropped, the stretch grows while a bracket inside it has its partner
outside it, to take in that partner and every character between. So a
bracket at an end stays when its partner is inside, and a pair around the
whole value is still dropped. The same rule makes a value's key
(`engine/model/match.ts`), so it holds in Redact too: a value hidden
across documents spreads with its bracket.

Examples of rule 2. A mark on "Jane Roe," gives the stretch "Jane Roe";
the file reads `PERSON_1,`. A mark on "(555) 123-4567" gives the stretch
"(555) 123-4567"; the file reads `PHONE_1`. A mark on "Acme (UK)," gives
"Acme (UK)". A mark on "(Jane Roe)" gives "Jane Roe", with the same
stand-in as "Jane Roe" alone; the file reads `(PERSON_1)`. A mark on
"[(555) 987-6543]" gives "(555) 987-6543". A mark on "(Ext 12", whose
bracket has no partner, gives "Ext 12".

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

**How a stand-in gets into the page.** MuPDF deletes text by walking a
page's content stream and dropping each character that lies under a
redaction mark. Patch 0006 adds one thing to that walk. A redaction mark
may carry a replacement text. When MuPDF drops the character the
replacement belongs to, it writes the replacement there, inside the same
piece of text, and then goes on with the page's own text. So the stand-in
is in the content stream exactly where its value was, between the text
before it and the text after it:

```text
before:  (… lists the house at 18 Wren Lane, Leeds as her main home for)
after:   (… lists the house at ) (ADDRESS_1) ( as her main home for)
```

The writer hands the patch four things, as keys on the redaction mark:
the stand-in (`/ReplaceText`), its font (`/ReplaceFont`), the point where
the character it replaces starts (`/ReplaceAt`), and the width of its room
(`/ReplaceWidth`). With no mark that carries these keys, MuPDF's redaction
gives exactly what it gave before the patch.

**What the worker does.** It works on every page that has a removal or a
part of a `standIn` edit. A page with no `standIn` edit goes through steps
1, 5, 6 and 8 only, and in them only what the worker does today, so it is
written exactly as today. Steps 2, 3, 4 and 7, and the stand-in part of
step 5, are new.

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
    *   It never runs past a clipping path in force where the run's first
        character is drawn, even where that makes it narrower than the
        run (29 December 2026). A browser prints a page inside such a
        path, and a stand-in at the end of a line was cut at its edge.
5.  **Deleting text and writing the stand-ins.** One pass, with MuPDF's
    redaction applied to text only. A redaction mark is placed over every
    removal's area and over every ink band of every stretch. For each
    unit, the mark over its widest run carries the four keys: the
    stand-in, the font, the start of the run's first character, and the
    width of the space of step 4. MuPDF deletes every character under a
    mark, and writes each stand-in at the moment it drops the run's first
    character. Every character of a stretch is deleted, whether or not it
    is in a run. As today, the empty list of annotations that this leaves
    on the page is removed.
6.  **Under the boxes.** One pass over the removals' boxes blanks image
    pixels and removes drawings that a box covers whole, as today.
7.  **Images under a stretch.** For each line box of a stretch that
    overlaps an image, one pass blanks that image's pixels under the box.
    MuPDF turns them white. No drawing is removed or changed in this
    pass, and no text: the stand-ins written in step 5 come through it
    unchanged.
8.  **Drawing.** One piece of content is added at the end of the page:
    the removals' boxes and labels, as today. Nothing is added for a
    stand-in.

Then the file's metadata is removed and the file is saved whole, as today.

**How a stand-in is written.** MuPDF writes it; the worker only says what
and where.

*   **Font:** Helvetica, not embedded, as box labels use today. The
    worker makes one font dictionary with Helvetica's widths and hands it
    over as `/ReplaceFont`. The patch adds it to the resources of the
    page, or of the form the text is in, under a name of its own
    (`Rpl1`, `Rpl2`, …). Stand-ins are plain ASCII, so the font can write
    every one. No font is shipped.
*   **Size, baseline and direction:** those of the character it replaces,
    because it is written inside the same piece of text, with that text's
    own matrix and rise.
*   **Colour:** the colour in force for the character it replaces. The
    worker does not read it.
*   **Hidden text.** A scanned page carries its text as text that is not
    drawn. A stand-in there is drawn. It is black where the page's fill
    colour is a plain grey, RGB or CMYK colour, which the patch can set
    and set back exactly. In any other colour space the patch leaves the
    colour alone, and the check must find the stand-in visible (rule 4).
*   **Width:** if the stand-in at its natural width is wider than its
    space, the patch squeezes it along its baseline to fit. Its height
    never changes. It is never refused for its fit.
*   **After the stand-in,** the patch sends the text's own font and state
    again, and the next kept character stays exactly where it was.

**Text the patch writes no stand-in for.** It writes nothing where it
cannot write correctly:

*   text used as a stencil (a clipping text mode), and text modes PDF does
    not define;
*   vertical text;
*   text in a font whose letters are drawn as shapes (a Type3 font);
*   text with a width scaling of zero or less;
*   text that a clip cuts away, when the run's first letter is among
    what is cut away. If that letter shows, the stand-in is written, and
    any letters further on that the clip hides stay in the file, as they
    do in Redact (issue 98);
*   text MuPDF's redaction does not reach: inside a pattern or a soft
    mask.

The value's text is still deleted. The check then finds no stand-in where
one must be (rule 4), and the file is refused with `stand-in-missing`. It
is not written at the end of the stream instead: that would bring back,
for one value and with no sign, the fault this design removes.

**Turned text.** MuPDF deletes text under an area whose sides run along
the page's axes. On a line turned by an angle other than a quarter turn,
that area takes in letters of the words beside the value, and in
Pseudonymise no box covers the loss. So the worker refuses such a value
itself, before anything is written, with `stand-in-missing`. Text turned
by a quarter turn, half a turn or three quarters is written as usual.

One reader misreads two of those cases, and the author accepted both
(decisions 46 and 47). On a line turned half a turn, and on a page that is
itself rotated by 90 degrees, PDFium reads the stand-in before the text it
belongs to, while pypdf reads it in its sentence. A page rotated by 270
degrees, and a quarter-turned line in the margin of an upright page, are
read in order by both.

**The check.** One check judges removals and stand-ins. It works on the
same pages as the writer. It refuses the file, with a refusal code, a page
and boxes and never text, when any of these fails. (From 16 December 2026 it
finds each failure, with that code, page and boxes, and the file is given out
with a warning: warn-never-refuse.md.) On a page with no
`standIn` edit, rules 1, 2, 3, 5 and 6 judge exactly what they judge
today, and rules 4 and 7 have nothing to judge.

1.  The file has the structure a cleaned file must have.
2.  Every character that no deleted area touches is still at its
    position: none removed, none moved. The deleted areas are the
    removals' text areas, as today, and the ink bands of every stretch.
3.  Under each removal's box: no kept character, and the characters
    centred in it spell its label, or nothing.
4.  For each unit:
    *   the characters centred in the box its stand-in is drawn in spell
        its stand-in, and no other character's ink overlaps that box;
    *   the stand-in shows: drawn at four pixels a point, each of its
        letters shows against what is behind it. A stand-in under a
        picture or a filled shape that is drawn after it, or in the
        colour of what is behind it, fails this;
    *   in every line box of its stretch, the stand-in's own line
        included, no other character is centred, and none has ink,
        outside the removals' boxes.

    For a stretch with no run the last point is the whole rule.
5.  No image shows anything under a removal's box or under a stretch's
    line box. This is today's image test, given both lists of boxes.
6.  No removal's box covers part of a drawing it may not, as today.
7.  No drawing other than a plain rectangle or a single straight line
    touches a stretch's line box. "Touches" means that the drawing's
    outer bounds overlap the box, the test rule 6 uses. Our own boxes are
    left out. A clipping path, a gradient and a pattern count as drawings
    here. A gradient's bounds are cut to the outer bounds of every
    filled clipping path it is painted through.

Rule 5 refuses with `check-failed` and the page. Rule 4 refuses with
`stand-in-missing`, the page and the stretch's line box. Rule 7 refuses
with `drawing-under-value`, the page and the stretch's line box.

**The reading order is not a rule of the check.** That a stand-in is in
its sentence is shown by tests: the patch's own tests, and the outside
checker's `order` check on every pseudonymised file the tests make (D20).
The app does not check it again for each file a user makes.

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
although it shows nothing of the value. So is a value on a gradient band
or a patterned band. A name whose letter shapes are used as a clipping
path is refused as well, which is wanted: the name would show.

A gradient paints nothing outside the clipping paths in force when it is
painted. So its bounds are its own, cut to the outer bounds of each of
those paths that is filled. A gradient that states no bounds of its own reaches as far
as those paths let it, and across the whole page when there is none. A
heading's tab filled with a gradient, elsewhere on the page, is then
under no value. A clip made of a stroked path, of text, of an image mask
or of a soft mask cuts nothing: a gradient painted through one of those
alone, as a line stroked with a gradient is, is still taken to reach the
whole page.

Two limits of rule 7 are known. Each piece of a drawing is judged alone,
so a value written in many separate straight strokes passes, and stays
visible under its stand-in (issue 99). And text that a clip hides is not
seen by the app at all (issue 98).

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
worker works that box out from the run and the stand-in's width, and rule
4 confirms it against the written page. The app draws its underlines from
this list.

**What the patch costs.** It runs inside the code Redact uses. Goal G3's
test, that Redact's output is the same with no stand-in asked for, guards
that from now on. It sits on top of our patch 0002 and has to be carried
forward with it when MuPDF is updated. Its review took 13 rounds and found
some thirty faults before two rounds in a row found nothing important;
the tests of section 2 of the Detailed Implementation Plan (D20) exist
because of that.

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
    holds after the stand-in, but there a letter may come too: a value
    marked in part of a word, as "Sharma" in "Sharmaji", is written
    `PERSON_1ji` (decision 64). So `PERSON_1` is found in `PERSON_1ji`,
    but not in `PERSON_10` or `MY_PERSON_1`.
*   Anything else around it is allowed: brackets, quotes, asterisks, a
    possessive.
*   A space or a hyphen instead of the underscore does not match.
*   Text shaped like a stand-in that is not in `given` is not a match.
*   Where two stand-ins could match at one point, the longer one wins.

**Text.** A pasted reply, or a `.txt` or `.md` file. The app reads a file
as UTF-8 and refuses one that is not. The engine replaces each match with
its record's text and returns the restored source, the replaced ranges
and how many it replaced. A restored file keeps the line endings it had.
A pasted text with no stand-in of the project opens no tab: it may be a raw
email, which the dialog offers to take to "Paste text"
([text-documents.md](./text-documents.md), section 2).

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
the last tab with a restored PDF closes, when the Session closes, and on
any failure; the next PDF starts a new one. A file that stops it leaves
the project's worker running.

It writes text into a page the way the writer does: with patch 0006.
A redaction mark over the stand-in's characters carries the value as its
replacement text, and MuPDF writes the value at the point where it deletes
the stand-in. The part both share in our own code is small
(`engine/pdf/replace.ts`): working out the room, putting the keys on the
mark, and the test that the new text reads back. Each caller brings its
font. The writer brings Helvetica. Restore brings a font of the MuPDF
build.

What restore does not use is the writer's cleaning and its structure
check: the AI's file keeps its structure tags, links, form fields, layers,
scripts and actions. Its text fields' values and its links' addresses are
restored as well (below, decision 57).

For each page the restore worker:

1.  reads the page's text and finds stand-ins with the matcher, one line
    at a time. A stand-in that is not whole on one line is left. One
    that ends a line is restored whatever the next line starts with
    (decision 58);
2.  places a redaction mark with the keys over each found stand-in and
    applies MuPDF's redaction to text only. MuPDF deletes the stand-in's
    characters and writes the value there, in the size and direction of
    the stand-in's first character and in the colour in force for it.

Two things follow from using MuPDF's redaction on a file that is not ours.
It rewrites the content stream of every page it touches, though what the
page shows stays the same. And it carries out redaction marks that the
AI's file already held (decision 43).

**Scripts that Helvetica cannot write.** The patch as merged writes one
byte for each character, which serves a font such as Helvetica. A value
in Greek, Cyrillic, Chinese, Japanese or Korean needs an embedded font
and a two-byte encoding. Slice S6 extended the patch for this, with the
tests of D20 for the new case. When `/ReplaceFont` is a composite font
(`/Subtype /Type0`, `/Encoding /Identity-H`), the patch reads a new key,
`/ReplaceCodes`: the value already in that font's two-byte codes. It then
does not read `/ReplaceText`. Restore puts the keys with `putReplacement`
of `engine/pdf/replace.ts`, unchanged, and puts `/ReplaceCodes` beside
them. A simple font's one-byte path is unchanged.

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

*   **Font:** one font of the MuPDF build for each script: Helvetica for
    Latin, Greek and Cyrillic, and Droid Sans Fallback for Chinese,
    Japanese and Korean (the appendix). The style of the text around the
    value is not matched; that is issue 82 of the repository.
*   **A value with a character no such font can write** is not restored.
    Its stand-in stays, and the count leaves it out. That holds for every
    value in Devanagari, Arabic or Hebrew.
*   **A stand-in in text the patch cannot write into** (the list in
    section 6) is not restored either. It fails the check below and is put
    back.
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

**Form fields and link addresses** (decision 57). After the page's text,
restore reads the file's form fields and links with the same matcher, so
a stand-in the project did not give stays and `PERSON_1` is never found in
`PERSON_10`.

*   **Text fields.** A text field's value has each stand-in restored
    whose value a font of the build can write, as on the page. MuPDF sets
    the value and makes the field's appearance again, in a font it
    chooses: Helvetica for Latin, Greek and Cyrillic, and a Chinese,
    Japanese and Korean font that is not embedded. A field whose restored
    value is longer than its `MaxLen` is left. Rich text, comb, password
    and file-select fields are left, and so are choice fields, tick
    boxes, radio and push buttons and signatures. A field's name, tooltip
    and default value, and an XFA form beside it, are left.
*   **Link addresses.** A link annotation whose URI action goes to a
    `mailto:`, `http:` or `https:` address has each stand-in restored,
    but for one in the scheme, or in a web address's host, where a value
    would name another site. A value is written in UTF-8, each byte that
    is not a letter A to Z, a digit, `-`, `.`, `_`, `~` or `@` as `%` and
    two hex digits: a space is `%20`, an email address stays as it is, and
    no character of a value splits the address into parts. Any other
    address or action is left.
*   **The check.** After the file is written and opened again, each field
    reads as its restored value, and each of its widgets' appearance reads
    as it, white space aside; each address reads back as written. A field
    or a link that fails is left as it was, in the same second attempt as
    the page's stand-ins. A value too wide for a one-line field is
    clipped by it, so it fails and keeps its stand-in.
*   **The count** includes each stand-in restored in a field or an
    address.

A restored address holds the real value, so a click on the link in
another viewer sends the value there. The restore tab draws pages as
pictures and has no links, so the app sends nothing.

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

**The top bar.** Its controls are ordered by the steps of the work, in
groups with a thin line between them and no captions (decision 52):

1.  The project: the logo, the breadcrumb, the save state and the status,
    which takes the spare room.
2.  Add documents.
3.  Mark: Auto with its patterns chip, Select text and Draw box, then Undo
    and Redo.
4.  Make the file: the switch, the eye, Download and Approve. In the
    labelling build, Export labels comes last in this group.
5.  Restore.
6.  Settings.

The keyboard's Tab order is the same. No button for the Stand-ins tab. The switch is a group of two
radio buttons drawn as one toggle. Each shows an icon, not a word;
"Redact" and "Pseudonymise" are their names on hover and for screen
readers (decision 49). It has two named choices, not on and off. It
holds still while a download is made and saved, so the file is named for
the mode it was made in.

**Tabs.** A tab is one of three kinds: a document, the Stand-ins tab, a
restore result.

*   The **Stand-ins tab** is pinned first in the row whenever the switch
    is on Pseudonymise. It cannot be closed. It is not among the
    tabs the app remembers between visits; it follows the switch.
*   A **restore tab** is in memory only. Its name is the file's name, or
    "Pasted reply", in italics with the restore icon. It says, for as
    long as it is open, that the result is not saved. Closing it discards
    the result. Closing the project closes every restore tab.
*   **A restored text can be copied** (decision 63). The line that says
    the result is not saved has an icon button at its right, "Copy
    restored text", for a pasted reply, a `.md` file and a `.txt` file; a
    restored PDF has none. It puts the text on the clipboard as Download
    would save it: a pasted reply and a `.md` file as their markdown
    source. For two seconds the icon is a tick with the word "Copied"
    beside it, and a screen reader hears "Restored text copied." once for
    each copy. A copy the browser refuses says so in the notification
    area.
*   With a tab that is not a document in front, the marking tools, Auto,
    the eye, undo and Approve are dimmed. In a restore tab the switch is dimmed
    too, and Download saves the result. In the Stand-ins tab the switch
    works and Download is dimmed; set to Redact, the tab goes and the
    document tab that was in front before it shows, or the project's
    empty view if no document is open.
*   **Each document's tab keeps its eye** on or off, in both modes,
    when another document, the Stand-ins tab or a restore tab comes in
    front; closing the tab forgets it (decision 51).
*   **A made file is kept.** The Session keeps the last file made for
    each of the last four documents, in memory only. Coming back to a
    document whose eye is on shows its kept file again without making it,
    as long as the file's tag still matches: the document, its edit
    count, the appearance, the mode and, in Pseudonymise, the table's
    revision. A kept file whose tag no longer matches is never shown or
    downloaded; the file is made again. A mark added, removed or
    retyped, an approval of another document that changes the type of a
    value found in this one,
    a new appearance, a change of mode, and a link or a split each change
    the tag. Preparing the documents again drops every kept file.
    The "Checked: …" notice shows once, when a file is made and checked;
    a kept file shown again brings no new notice (decision 61).
*   With the eye on, a change of the switch asks for the new mode's file
    at once, as a press on the eye does. Pages of the other mode are never
    shown: the original pages show while the new file is made, and a
    refusal turns the eye off. With the table unreadable, the refusal also
    shows the notice again (slice S5).

**The Stand-ins tab.** One row for each stand-in in use: the stand-in, its
spellings with its own first, the type, and where it occurs (places and
documents). Since 2026-12-19 the rows sit under a header row per type, in
the order of types, and each type's group folds
([panels-and-page.md](./panels-and-page.md), section 1). A search box filters by stand-in or by spelling. Before the
first pseudonymised file is made, the tab is empty and says: "Stand-ins
are given when you first view or download a pseudonymised file."

The rows are worked out from the marks. One kind of value is the
exception: a value made of partly overlapping marks. Its text has to be
read from the page, and the tab does not read pages. Its row shows what
was found the last time a file was made. After such marks change, the row
can be out of date, and after the project is opened it is missing, until
the next file is made.

**Linking, in two steps.** A row has "Link others into this" when another
stand-in of its type is in use; otherwise there is nothing to tick
(decision 50). Choosing it makes that stand-in the one that survives; its
row says "Linking into this", the other rows of the same type then show a
tick box, and "Link 2 stand-ins into PERSON_1" confirms, where 2 is the
number of rows ticked. Cancel, or Escape, leaves without linking. A
spelling that is not the stand-in's own has "Split off". Focus moves to
the first tick box, and back to the survivor's button afterwards. A status
line for screen readers only says each step and what it did; no key hint
is shown. The tab never sends a link or a split the engine would refuse,
so the three refusals of linking show only if the rows change under the
user.

**On the pseudonymised page.** In Pseudonymise with the eye on, each
stand-in's space has a dotted underline drawn by the app over the page.
Hover or keyboard focus shows the stand-in's spellings, its type and its
places.

**Restore.** The button opens a dialog with a text box, a file button for
`.txt`, `.md` and `.pdf`, the project's name, and Restore. The result
opens in a new tab, and a notification gives the count. Its icon, on the
button and on a restore tab, is an arc that turns back counter-clockwise,
an arrow head of one upright and one level stroke with its corner at the
arc's end on the left, and a dot in the centre (decisions 54 and 61).

**Text boxes.** No text box in the app draws a focus outline, by mouse or
keyboard: the caret shows where focus is (decision 53). Buttons, tick
boxes, the switch's choices, tabs and links keep their outline under
keyboard focus.

**Words.**

| Thing | Redact | Pseudonymise |
| --- | --- | --- |
| The switch (its icons' names on hover and for screen readers) | "Redact" | "Pseudonymise" |
| The eye, off | "Show cleaned pages" | "Show pseudonymised pages" |
| The eye, on | "Show original pages" | "Show original pages" |
| Download, not approved | "Download preview" | "Download pseudonymised preview" |
| Download, approved | "Download cleaned" | "Download pseudonymised" |
| File name, not approved | `<name>-preview.pdf` | `<name>-pseudonymised-preview.pdf` |
| File name, approved | `<name>-redacted.pdf` | `<name>-pseudonymised.pdf` |
| The line after the check | "Checked: no text is left under the 9 marks, and the file's metadata is gone." | "Checked: 7 values are replaced by stand-ins, no text is left under the 2 boxes, and the file's metadata is gone." |
| While the file is made | "Making and checking the cleaned file…" | "Making and checking the pseudonymised file…" |
| Chrome opened no save dialog after a long check | "The cleaned file is checked. Press Download again to save it." | "The pseudonymised file is checked. Press Download again to save it." |

Other new sentences:

| When | Sentence |
| --- | --- |
| A restore replaced several | "Restored 14 stand-ins. This result is not saved." |
| A restore replaced one | "Restored 1 stand-in. This result is not saved." |
| A restore found nothing | "No stand-ins of this project were found. This result is not saved." |
| The table cannot be read | "The stand-ins file of this project cannot be read, so pseudonymising and restoring are off. Redaction still works." |
| A value lies on a drawing (`drawing-under-value`) | "A marked value on page 3 lies on a drawing, so the value could still show. A pseudonymised file cannot be made. Draw a box over the whole drawing." |
| A value cannot take a stand-in (`stand-in-missing`) | "A marked value on page 3 is written in a way that cannot take a stand-in. A pseudonymised file cannot be made. Switch to Redact, or change the mark's type to Redacted." |
| A chosen file is not UTF-8 text | "This file is not plain text, so it cannot be restored." |
| A PDF cannot be restored at all | "This PDF could not be restored. Nothing was changed." |
| Stand-ins of two types ticked (`stand-in-types-differ`) | "Only stand-ins of one type can be linked. Tick stand-ins of the same type as the one you link into." |
| A stand-in can no longer be linked (`stand-in-not-linkable`) | "These stand-ins can no longer be linked, so nothing was linked. Choose again from the stand-ins the list shows now." |
| A spelling is no longer linked (`spelling-not-linked`) | "This spelling is no longer linked, so there is nothing to split off. The list shows how it is written now." |

A refusal for a value on a drawing, or for a value that cannot take a
stand-in, shows the page and the value's box, as other refusals of the
check do.

A restored file is saved as `<name>-restored.<ending>`, and a pasted reply
as `Restored reply.md`, in both modes (decision 55).

**Words chosen while building.** The tables above did not give these. The
slice that built each chose it; the appendix "What building changed" says
whose decision each was.

| Where | Words | Slice |
| --- | --- | --- |
| The note after the check, Pseudonymise, approved | "This is the pseudonymised file." | S4 |
| The line after the check, one value, one box | "1 value is replaced by a stand-in", "no text is left under the box"; a part with a zero count is left out, and with neither, "nothing is marked" as in Redact | S4 |
| Read out when the eye switches, Pseudonymise | "Showing the pseudonymised pages." | S4 |
| The tab's name; the tab row's name | "Stand-ins"; "Open tabs" (was "Open documents") | S4 |
| The search box's name and placeholder | "Search stand-ins", "Stand-in or spelling" | S4 |
| The column heads | "Stand-in", "Spellings", "Type", "Where"; "Linking", for screen readers only | S4, S7 |
| Where a stand-in occurs | "2 places in 1 document", as the marks panel says it | S4 |
| No row matches the search; read out while searching | "No stand-in or spelling matches this search."; "3 stand-ins shown." | S4 |
| The Restore dialog | Title "Restore"; "Paste the AI's reply, or choose a .txt, .md or .pdf file. The stand-ins of the project “<name>” are replaced with their values."; the text box "Reply"; the file button "Choose a file"; Cancel; Restore | S5, S6 |
| The restore tab's line | "This result is not saved." | S5 |
| Download in a restore tab | "Download restored text"; "Download restored PDF" | S5, S6 |
| Copy in a restore tab (decision 63) | The button "Copy restored text"; "Copied" beside a tick; read out "Restored text copied."; a copy that fails: "The restored text could not be copied. Try again." | Owner's feedback of 19 December |
| A link and an image in the markdown view | "<text> (<address>)", the address once when it is the link's own text; "Image: <description> (<address>)", or "Image (<address>)" | S5 |
| Undrawn pages of a restored PDF when the restore worker stops | The sentence the app has for `worker-stopped`: "The PDF engine stopped. Reload the page to try again." | S6 |
| Linking | "Linking into this"; "Tick the stand-ins to link into PERSON_1." (shown and read out); "Link 1 stand-in into PERSON_1"; "Cancel"; a tick box "Link PERSON_2 into PERSON_1"; the bar "Linking into PERSON_1"; "Split off J. Roe" | S7 |
| Read out after linking | "Nothing was linked."; "Linked 2 stand-ins into PERSON_1."; "J. Roe is split off PERSON_1." | S7 |

**The download chip.** It is removed from the documents list, and the
command that recorded a download is removed with it. After that, nothing
shows that an earlier download is out of date. The stored field `download`
stays in the project record and is written as it was read, so the format
does not change. The removal is a slice of its own (SC), because it has
nothing to do with stand-ins.

### 9. What is stored, and what never is

| Thing | Where | Holds real values |
| --- | --- | --- |
| The table of stand-ins | `.localguard/stand-ins.json` | Yes, like the project record beside it |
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
| The room for a new text, the keys for patch 0006, the read-back test (`engine/pdf/replace.ts`) | `pdf` | As today |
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

The code shared by the writer and restore is in `pdf`, which both may
import. A change to it is a change to the code that writes files, and
needs a leak fixture. Restore does not change it: it only hands it a font.
The shared code works out a width, not a box, so `trimmed` stays in the
writer, where it is today.

**Patch 0006 is write-path code too.** It is in `vendor/mupdf/`, outside
every zone, but it decides what a written file holds. A change to it
follows the same rule as a change to the writer: a leak fixture judged by
the outside checker, and the tests of D20.

### 11. Failures

| What goes wrong | What happens |
| --- | --- |
| The table's file is refused by the parser, comes from a later build, or cannot be read | Redact works. A pseudonymised file, a link, a split and Restore are refused with `stand-ins-unreadable`; a notice names the file; the file is not written |
| The table cannot be saved, or another pending file of the project cannot | No pseudonymised file; `save-failed`; the eye stays off |
| A document's marks are not yet placed, or its page text cannot be read, when stand-ins are given | That document is left out. If it is the open document, the file is refused as it is today |
| A mark has lost its position | It is left out when stand-ins are given. For the open document the file is refused with `mark-lost`, as today |
| A value lies on a drawing that is not a plain rectangle or straight line | No pseudonymised file; `drawing-under-value`; the refusal shows the page and the box. Redact is not affected |
| The patch wrote no stand-in for a value, or the stand-in does not show | No pseudonymised file; `stand-in-missing`; the refusal shows the page and the box. Redact is not affected |
| The check fails | No file; the refusal shows the page, as today |
| A stand-in does not fit | It is squeezed. Never a failure |
| A reply holds no stand-in of this project | The result opens unchanged; the notification says none were found |
| A file is not UTF-8, needs a password, or is not a PDF | Refused with a sentence; no tab |
| One stand-in in a PDF fails the restore check | It is left as it is; the rest is restored |
| A PDF cannot be written at all | `restore-failed`; no tab |
| The restore worker stops | The pages of an open restored PDF not yet drawn show the sentence for `worker-stopped`; the project's worker and documents go on; the next PDF starts a new restore worker |
| The rows of the Stand-ins tab change under a link or a split | `stand-in-types-differ`, `stand-in-not-linkable` or `spelling-not-linked`; the tab shows the sentence; nothing changes |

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
| 26 | **Images under a pseudonymised value are blanked and patched;** no drawing is removed; the check confirms the pixels. The white patch was taken out again by P18 | 1 December, after the review; replaces "letters only" |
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
| 37 | **Punctuation at the two ends of a mark stays in a pseudonymised file.** The stand-in replaces only the part the key is made from, and a record's text is that part. A bracket at an end whose partner is inside the value is now part of it: decision 56 | 1 December, after the second review; changed by decision 56 |
| 38 | The download chip is removed in a pull request of its own, before slice S4 | 1 December, after the second review |
| 39 | One font for each script in a restored PDF; matching the style of the surrounding text is issue 82 | 1 December, after the second review |
| 40 | Two leaks the second spike found in today's Redact (a name used as a clipping path; a text layer narrower than the drawn name) are known and are not part of this phase | 1 December, after the second review |
| 41 | **Stand-ins are written inside the content stream, where the value was,** "and not at the end or somewhere else". MuPDF does it with patch 0006, which the author merged after a review of 13 rounds and a run of the repo's tests on the patched build | 1 and 2 December, after the reading test failed and the third spike |
| 42 | The reading test (slice S0a) and the facts about MuPDF.js (slice S0b) are spikes and are not merged. Their results are kept in this document's appendix | 2 December |
| 43 | On the facts about MuPDF.js: no font for Devanagari, Arabic and Hebrew is acceptable; MuPDF's rule for which characters a deletion removes is left as it is, with the risk it brings; restore carries out redaction marks that the AI's PDF already held | 1 December |
| 44 | **The testing of the in-line writing is strong in this phase** | 2 December |
| 45 | Q3 is passed: given the reading page as the real writer makes it, the AI tools showed no fault of the kind seen before | 3 December |
| 46 | Text turned half a turn is written with its stand-in. That PDFium reads the stand-in before the line's first words is accepted | 3 December |
| 47 | A page rotated by 90 degrees is written as it is, with no further action, although PDFium reads its stand-ins before the rest of the page | 3 December |
| 48 | Three gaps found while building are written down as issues of the repository and are not part of this phase: text hidden by a clip stays in a cleaned file (98); a value drawn as many straight lines or rectangles passes the drawing rules (99); Redact refuses a box over a whole drawing when another mark lies inside the box (101) | 3 December |
| 49 | The switch shows two icons, not words; its names are read on hover and by screen readers | 3 December |
| 50 | Slice S7 is accepted as built, in the author's words "Accept both": its words in the Stand-ins tab and its three refusal sentences (section 8); "Link others into this" shows only when another stand-in of the row's type is in use; and new records are added to the table as it is once the values are found, not as the gate saw it (section 3, D13) | 3 December |
| 51 | **Each tab keeps its eye, and a made file is kept and reused** while its tag matches (section 8). The author: "When I keep eye active in one tab and switch to other tab and come back to first tab, the eye button gets disabled. I would want it to remain active whether it is redact or pseudonym." And: "Why coming back needs to make the file again? For a long file the experience will be bad. No form of caching can't be done?" The bound of four kept files was accepted later (decision 60) | 3 December, after trying the phase by hand |
| 52 | **The top bar is ordered by the steps of the work,** option A of two drawn orders (section 8). The author: "We need to find a good way to order/group the icons in the top bar. Today, they seem random." and "Picking option A from the visuals" | 3 December, after trying the phase by hand |
| 53 | **No outline on text boxes** (section 8). The author: "When I open the restore dialog, there is blue border line across reply input box. Remove that. Same goes for when on projects page I try to rename the project. Also, same goes for the search bar in stand-ins tab. After clicking on link confirm button, focus goes to search bar with blue bordered outline. I don't want that" | 3 December, after trying the phase by hand |
| 54 | **Restore's icon** is the planning session's drawing: an arc that turns back counter-clockwise, an arrow head of one upright and one level stroke with its corner at the arc's end on the left, and a dot in the centre (as redrawn by decision 61). The author: "The restore icon's arrow on the tab doesn't match well with half round circle." and "I like your icon better with dot in the middle, use that." | 3 December, after trying the phase by hand |
| 55 | **A pasted reply is still saved as `Restored reply.md`.** The author: "understood, lets keep it that way then." | 3 December, after trying the phase by hand |
| 56 | **A bracket at a mark's end stays in the value when its partner is inside it;** a pair around the whole value, and other end punctuation, are dropped as before (section 5). In the author's words: "I don't like in phone with the bracket, open bracket is not included. Restore will look odd in such a case, the comma punctuation case is fine", and then "Approved the recommended rule". Which characters count as brackets, and how they pair, were chosen by the engine session and then accepted (decision 59) | 3 December |
| 57 | **Restore puts values back into a PDF's text fields and link addresses** (section 7). Asked "Why in ai-form-link.pdf doesn't restore PERSON_1?" and told that form fields and link addresses were left as the AI made them, the author said: "Restore them as well." The planning session read "them" as both and told the author so. Which fields and addresses, and how a value is written into an address, were chosen by the engine session and then accepted (decision 59) | 3 December |
| 58 | **In a restored PDF, a stand-in whole on one line is restored whatever the next line starts with;** the rule of P16 goes, and a stand-in split over two lines is still left (section 7). On a proposal to keep P16 only where the project gave a longer stand-in, the author said: "No, I think we need to reverse that." Asked "For point 5, should a stand-in at a line's end always be restored?", the author said: "Always restore it", knowing that `PHONE_1` before a line that starts with "2" is then restored as PHONE_1's value although the PDF may have broken `PHONE_12` there. Restore from text is unchanged | 3 December |
| 59 | **The engine session's eight own decisions of pull request 108 are accepted:** which characters count as brackets (round, square and curly, after NFKC); that a closing bracket pairs only with the innermost open bracket of its kind; that `findAll` checks a word boundary only at an end of the key that is a letter, a digit or a mark; which fields are restored (plain text fields only); that a value too long for its one-line field keeps its stand-in; that a Chinese, Japanese or Korean value in a field is drawn in a font that is not embedded; which links are restored (`mailto:`, `http:` and `https:`, not in the scheme or the host, written percent-encoded, and counted); and that a restored link holds the real value. Asked "Do you accept the engine session's eight own decisions in pull request 108?", the author said: "Accept all" | 3 December |
| 60 | **The app session's seven own decisions of pull request 109 are accepted:** at most four kept files, in memory only, the one used longest ago going first; that a kept file is shown without a second check, as it is the same bytes that passed the check when it was made and they never left memory; that showing a kept file, when the open document has changed, gives the same message as making one; that the top bar's lines have no captions and Export labels (labelling build only) is last in the "make the file" group; that the no-outline rule covers every text box, not only the three the author named; that leaving a tab before its file shows keeps its eye on; and that the open document's file is also dropped when its marks are placed again. Asked about the seven as one question, the author said: "Accept all" | 3 December |
| 61 | **Restore's icon is redrawn, and the "Checked: …" notice shows once for each file made** (section 8). The icon's head was turned to follow the arc, so both its strokes were slanted; it is now one upright stroke and one level stroke, from the planning session's own numbers. The notice no longer shows again when a kept file is shown again; a file made again still brings one. The author: "I merged both PRs and checked. The restore icons arrow is still weird, why yours looks good and on app looks crooked." And: "When switching the tabs with eye open in one tab. That tab gets "Checked: 1 value is replaced by a stand-in, and the file's metadata is gone. This document isn't approved yet, so this is a preview." notification again and again on switching". Shown both fixes, the author said: "Yes, fix both" | 3 December |
| 62 | **The app session's two own decisions of pull request 110 are accepted:** a "Checked: …" notice still showing when its tab is left is put away if another document is opened, and stays until it would go by itself if the Stand-ins tab or a restore tab is opened, and either way nothing new shows on coming back; and pressing the eye on a document whose kept file is shown again, such as after its tab was closed and opened again, brings no notice, as no file was made. Asked about the two as one question, the author said: "Accept both" | 3 December |
| 63 | **A restored text can be copied to the clipboard** (section 8). The owner, after testing the app: "In the restored text tab, give a copy button of the restored text/md file. Downloading as a file is fine but copy button is an easy direct way to do this as well." Shown three places for it, the owner chose the restore tab's own line, "but icon only, no labelled text"; a tick with the word "Copied" for two seconds as the confirmation; and "Markdown also gets copy button and pdf does not". Copying a pseudonymised file's text stayed a non-goal until a text document's got it ([text-documents.md](./text-documents.md), 30 December 2026) | 19 December |
| 64 | **A stand-in is restored with a letter right after its number** (section 7), in a text and in a PDF, so that a value marked in part of a word comes back. The cost: `PERSON_1x` that an AI made up is restored too, with the "x" kept. A letter before the stand-in, as in `ShriPERSON_1`, still stops it. The owner, on the proposal: "This is fine. Lets work on fixing restore for this case" | 30 December |

**Proposed by this document; approved by the author on 1 December 2026**

| # | Proposal | As approved |
| --- | --- | --- |
| P1 | The mode is not stored, and a project opens in Redact | Changed by decision 35: the Session holds it |
| P2 | The table's file sits beside the reader folders | As proposed |
| P3 | A custom type's code: its letters A to Z in capitals, two to sixteen, else `TYPEA` onwards; `TYPE` plus letters is kept for that | As proposed. The type's name is thereby written into files |
| P4 | Two runs of one stretch on one baseline, with nothing between them, are one run | As proposed |
| P5 | A patch is white and a stand-in on it is black | As proposed; replaced by P18, which took the patch out |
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
| P16 | In a restored PDF, a match that ends a line is left when the next line starts with a digit | As proposed; reversed by decision 58: such a match is restored |
| P17 | Text already shaped like a stand-in in a source document is an accepted risk, with nothing built against it | As proposed |

**Proposed by the revision of 2 December 2026; approved by the author on
2 December 2026**

These follow from decision 41. Seven were approved as proposed. P21 was
not: the author decided to rely on the tests alone.

| # | Proposal | What it replaces or adds |
| --- | --- | --- |
| P18 | No white patch is painted over a value that lies on an image. The blanked pixels are already white, and a patch at the end of the content would cover a stand-in written inside the stream | Part of decision 26, and P5 |
| P19 | A value whose stand-in the patch cannot write, or whose stand-in does not show, refuses the file with a refusal code of its own, `stand-in-missing`, and a message. It is never written at the end of the stream instead | New |
| P20 | A stand-in under a picture or a filled shape drawn after it is such a case: the file is refused by the "shows" test of check rule 4 | New |
| P21 | The app's own check confirms the reading order | **Not approved.** The author: no reading-order check in the app itself; rely on the tests alone |
| P22 | Restore into a PDF uses the patch as well. Slice S6 extends the patch for fonts with a two-byte encoding | Keeps decision 24 true now that the writer's step is in MuPDF |
| P23 | A value on a line turned by an angle other than a quarter turn is refused in Pseudonymise. MuPDF's deletion takes letters beside such a value with it, and no box covers the loss | Makes the "may be refused" of goal G1 a rule |
| P24 | A stand-in is not stretched to fill its value's room, although a reader that goes by position can then split the line | Keeps decision 7 |
| P25 | The tests of D20, with a test slice of their own (SP) before the writer is built | Decision 44 |

**Proposed on 3 December 2026; approved by the author on 3 December 2026**

| # | Proposal | Why |
| --- | --- | --- |
| P26 | The message for a value on a drawing loses the words "Switch to Redact, or". It reads: "A marked value on page 3 lies on a drawing, so the value could still show. A pseudonymised file cannot be made. Draw a box over the whole drawing." | Redact refuses the same mark for the same drawing, so "switch to Redact" does not help. A box over the whole drawing does, in both modes. Approved by the author on 3 December 2026; slice S4 changes the sentence |

## Risks and Mitigations

| Risk | What reduces it, or who accepted it |
| --- | --- |
| **AI tools read stand-ins out of reading order.** This happened: with stand-ins at the end of the content stream the reading test failed | Stand-ins are written inside the stream (decision 41). PDFium and pypdf read them in order, and the outside checker's `order` check judges every pseudonymised file the tests make. The app does not check the order of each file a user makes (P21, not approved). The AI tools read the real writer's output without that fault (Q3, decision 45) |
| **The patch changes what Redact writes.** It runs inside the code Redact uses, and its review found some thirty faults before it came out clean | With no stand-in asked for, the patched MuPDF gave the same bytes as the unpatched one on all 175 leak entries. Goal G3's test keeps that true. The tests of D20 cover each case the review raised |
| **The patch is lost or broken when MuPDF is updated.** It sits on top of our patch 0002 and uses the inner state of MuPDF's filter | The patch's own tests (slice SP) run on every build of MuPDF. A build on which they fail is not taken |
| **A pseudonymised file is refused because a value cannot take a stand-in:** text used as a stencil, vertical text, a Type3 font, a turned line | Accepted by the author (P19, P23). The message says why and where. Redact can still be used, and so can the type Redacted for that mark |
| **A reader that goes by position splits a line** at the gap after a short stand-in. pdfminer read 9 of 15 stand-ins in place on the reading page | Accepted by the author (P24). The AI tools tested follow the content stream, and read the new output without fault (Q3) |
| **A kept letter next to a value is deleted with it,** on very closely set lines or where a comma is tucked under the letter before it. MuPDF removes a character by its box, not its ink, and the check allows a loss that a deleted area touches | Accepted by the author (decision 43) |
| **Restore rewrites the content of every page it changes** in the AI's PDF, and carries out redaction marks that file already held | The second is accepted by the author (decision 43). What a page shows does not change; restore's check confirms that no other character moved |
| **Today's Redact keeps a font that only a deleted value used,** when a graphics-state command sits inside the value's text. With a font that holds only the letters the file uses, the shapes of the value's letters stay in the file. The third spike found it; the patch does not cause it | Not part of this phase unless the author says so. A fixture for it is kept with the patch's tests |
| **Redact changes by accident,** because one writer serves both modes | Goal G3: for every leak entry, the redacted file's page content and image pixels are compared with a record made before the writer changed. The leak suite runs in both modes. A page with no stand-in follows exactly today's steps |
| **A pseudonymised file is refused because a value lies on a drawing:** a frame with rounded corners, a logo, a name drawn as shapes | Accepted by the author (decision 34). The message says why and where. Redact can still be used, and a box drawn over the whole drawing removes it |
| **A name used as a clipping path** would show under its stand-in | In Pseudonymise the file is refused: check rule 7 counts a clipping path as a drawing. Redact is as before (decision 40) |
| **PDFium reads a stand-in out of its sentence** on a line turned half a turn and on a page rotated by 90 degrees. pypdf reads both in order | Accepted by the author (decisions 46 and 47). The AI tools have not been tried on such pages |
| **Text that a clip hides stays in a cleaned file,** in both modes. The app cannot see it, so it cannot be marked | Not part of this phase (decision 48, issue 98). All three readers read the hidden letters from the cleaned test file |
| **A value written in many separate straight strokes passes the drawing rule** and stays visible under its stand-in | Not part of this phase (decision 48, issue 99) |
| **Redact refuses a box over a whole drawing when another mark lies inside the box** | Not part of this phase (decision 48, issue 101). Removing the inner mark gets the file made |
| **Pseudonymise refuses a value on a gradient or a patterned band,** which shows nothing of the value | As built in slice S3: the rule fails closed. The message says why and where |
| **A text layer narrower than the drawn name** leaves a letter outside the value's box | The same in Redact today (decision 40). The eye shows it; a drawn box removes it |
| **Punctuation at the ends of a mark stays in a pseudonymised file,** although the user marked it | Accepted by the author (decision 37). In Redact, and for a mark of the type Redacted, every marked character is deleted |
| **A stand-in at a line's end in a restored PDF may be the start of a longer one.** If the project gave `PHONE_1` and `PHONE_12` and the AI's PDF broke `PHONE_12` after its "1", restore writes PHONE_1's value with a stray "2" after it: the wrong person's number, with no sign | Accepted by the author, who was told this cost before choosing (decision 58). `ai-line-end-twelve.pdf` keeps it on record |
| **A key now keeps a bracket whose partner is inside** (decision 56), so a value stored before keys a new way: at the next approval of a document that has it, an older project's hidden value stops being hidden and is hidden again under the new key, and the documents it changes go back to review; an older table gives the value a new record, while the old stand-in still restores to its old text; a value Auto mode was told to leave is offered again | No users yet, so nothing is migrated (decision 13) |
| **A restored field in Chinese, Japanese or Korean uses a font that is not embedded,** so a viewer without such a font shows boxes | MuPDF's choice when it makes the appearance. Accepted by the author (decision 59); the alternative is to leave such values as stand-ins |
| **A restored link address holds the real value,** which a click in another viewer sends to that site | Decision 57, accepted by the author (decision 59). The app's restore tab has no links |
| **A custom type's name is written into pseudonymised files,** and keeps its first form after the type is renamed | Accepted by the author (P3) |
| **A stand-in is given twice** after a crash or a failed save | No pseudonymised file leaves before the records it uses are on disk |
| **The table's file is lost,** for example copied without it. Missing is read as empty, so old stand-ins would be given to new values | Accepted by the author. Duplicating, moving and importing copy the whole folder |
| **A stand-in is too squeezed** for a tool that reads the page as an image | Accepted by the author: a file is never refused for fit. The reading test found that squeezing changed nothing for the text readers. The AI tools were not tried at each width |
| **A stand-in merges with the next word** when a tool reads the text | Its space ends one word space before the next character. The reading page has two stand-ins side by side, and PDFium and pypdf read them apart |
| **White pixels cover part of an image** behind a value | Accepted by the author: looks are not a goal |
| **A source document already holds text shaped like a stand-in,** such as "CASE_1", or is itself a pseudonymised file. Restore would put a real value where that text is quoted | Accepted by the author (P17); nothing is built against it. Restored values are highlighted in the restore view |
| **Short or common codes match ordinary text.** `id_1` in a code sample, or "case_1" in prose, is replaced when the project has that stand-in | Accepted by the author with the two-letter minimum. Only stand-ins the project has given can match |
| **A reply is restored in the wrong project** and gets wrong names | Accepted by the author. The Restore dialog names the project |
| **A stand-in the AI altered, or one that fails in a PDF, stays in the text** with no sign | Accepted by the author: nothing is reported beyond the count |
| **A restored PDF keeps the AI file's scripts and actions,** now with real values in the file | Accepted by the author |
| **A restored value cannot be read** when it is much wider than its stand-in. The first spike reported 0.19 to 0.36 of normal width | Accepted by the author for this phase. Reflow is a later piece |
| **A value with a character no available font can write** is left as its stand-in | Accepted by the author (P8). The appendix lists which scripts are covered |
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
| **The advice in the message for `stand-in-missing` does not help** for vertical text, text in a pattern and text in a soft mask. It says "Switch to Redact, or change the mark's type to Redacted", but Redact refuses these three with `check-failed` (D20, as built in S3), and a mark of the type Redacted is removed the way Redact removes it | Open. The author has not been asked. The tests check the refusal only |
| **A value with a space, restored into a link's address,** breaks a markdown link written as `[text](address)`: the view shows the brackets as text, and the downloaded markdown has the same broken link. An address in angle brackets keeps working | Open; found in slice S5. The author has not been asked |
| **A value whose accented letters are stored as a letter and a combining mark** is not restored in a PDF | Open; found by slice S6's review and left. The author has not been asked |
| **In the Stand-ins tab a tick stays when the search box hides its row,** and that stand-in is still linked on confirm. **Escape in the search box leaves the choosing** of linking | Open; seen while planning slice S8 and checked against `app/StandInsTab.tsx`. No test covers them. The author has not been asked |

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
| A pseudonymised text export beside the PDF | No fit, order or image problem | Layout is lost; a text leak list | Not chosen |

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
| Adding every stand-in at the end of the page's content stream | No change to MuPDF; the writer only adds content | The reading test: Claude (Sonnet) returned every sentence without its stand-in, and PDFium and pypdf read 0 of 15 in place | The author chose it, then replaced it after the reading test (decision 41) |
| Writing the stand-in after the text object that held the value | Closer to reading order, in our own font | The reading test: pypdf read 5 of 15 in place and joined others to the end of their line | The author (decision 41): "not at the end or somewhere else" |
| Editing the content stream ourselves after MuPDF has deleted the text | No change to MuPDF | The gap MuPDF leaves is not marked. Finding it needs a second reader of PDF text in our writer, with every font's widths, which must agree with MuPDF's to a hundredth of a point. The third spike put it at two to three weeks and did not build it | Not chosen |
| MuPDF's own option to write after a text object | No patch of ours | It is the placement the reading test already failed | Not chosen |
| Recording the page and drawing it again with the stand-ins in order | Full control of the order | It loses tags, annotations, form fields and layers, by the first spike's report | Not chosen |
| A white patch over a value on an image | A known background for the stand-in | At the end of the content it covers a stand-in written inside the stream; the blanked pixels are white without it | The author (P18) |
| Writing a stand-in at the end of the stream when the patch cannot write it | No file refused for it | The fault of decision 41 comes back for one value, with no sign | The author, for a refusal (P19) |
| Stretching a stand-in to fill its value's room | pdfminer then reads every line whole | A stand-in is never stretched (decision 7); the AI tools tested do not read by position | The author (P24) |
| A reading-order rule in the app's own check | A guard on every file a user makes, also after a later change to the writer or to MuPDF | One more rule in the check, resting on MuPDF reading a page in stream order | The author: no such check in the app; the tests are relied on (P21) |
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
| Sharing only the rule for the space, with the writing built twice | Nothing moves out of the writer | It reopens the author's decision that restore uses the writer's step | Advised by a review; not taken |
| Restore writing the value at the end of the stream | No change to the patch for two-byte fonts | Two ways of writing text into a page; copying and screen readers get the value out of order | The author (P22) |
| The font chosen from the name of the stand-in's font | A restored value looks closer to the text around it | It guesses from a name, and many names say nothing | The author, for one font for each script (decision 39); issue 82 |
| Shipping a font with the app | More scripts can be written | From half a megabyte to several more to download | Not in this phase. Missing are Devanagari, Arabic and Hebrew |
| Restoring a stand-in at a line end before a digit | The likely case comes out right | In the unlikely case the wrong person's name is written, with no sign | Left at first (P16); then taken by the author (decision 58) |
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
*   `docs/designs/pseudonym-inline-spike.md`: the third spike's report,
    on writing stand-ins inside the content stream, with the review of
    patch 0006 round by round.
*   `vendor/mupdf/README.md`: our patches to MuPDF, patch 0006 among them.
*   Pull requests 84 and 85 of the repository, closed without a merge:
    the reading test and the facts about MuPDF.js. Their fixtures and
    scripts are on the branches `claude/phase-5-s0a-reading-test-88b495`
    and `claude/phase-5-s0b-mupdf-facts-bc8ae7`.
*   The third spike's fixtures and scripts are on the branch
    `claude/pseudonym-inline-spike-64b60f`.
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
*   **A stand-in for text the patch cannot write one for:** stencil text,
    vertical text, Type3 fonts, turned lines.
*   **A fix for the font that Redact keeps** when a graphics-state command
    sits inside a deleted value's text.
*   **Sending patch 0006 to MuPDF,** in a form it could take.
*   **Text files as documents,** and pasted text.
*   **Automatic linking of spellings** in Phase 6.
*   **Parts of a Person name** (issue 7). When that rule is built, a part
    is a value of its own and gets its own stand-in, unless the author
    decides otherwise then.
*   **Real-looking fakes.**
*   **A box for the user's own question to the AI.**
*   **Finding a stand-in that is out of use,** and forgetting a value.
*   **One copy of the geometry the writer and restore share.**
    `engine/pdf/restore/place.ts` has its own copy of `dot`, `corners`,
    `along` and `level`, which `engine/pdf/write/redact.ts` keeps private,
    and a `drawnBox` with the same body as the writer's. About 20 lines.
    A move of them, word for word, into one module of `pdf` would end the
    copy. They were kept apart so that nothing under `engine/pdf/write/`
    changed in slice S6. That was the planning session's decision; the
    author has not been asked. Open.

## Appendix: how this design differs from the brief

| The brief | This design |
| --- | --- |
| "Recommended: when the mark is made" | A stand-in is given when a pseudonymised file is made (decision 25) |
| "One deletion path with two kinds of replacement" | The same: one writer (decision 23). A first draft had two stages |
| "Pseudonymise deletes the letters of a value and nothing else … In the OCR case …" | Images under a value are blanked and patched everywhere (decision 26). A value on a drawing refuses the file (decision 34). Punctuation at a mark's ends stays (decision 37) |
| The mode: "a switch", with no word on where it is held | The Session holds it, unstored (decision 35) |
| The brief had no word on where in a page's content a stand-in is written | Inside the content stream, where the value was, by a patch to MuPDF (decision 41) |
| "A Stand-ins tab for the whole project" | Pinned, only in Pseudonymise, empty until the first file (decisions 17, 25) |
| "The value is drawn in the stand-in's place, squeezed in width" | It first uses the free space up to the next character (P7) |
| Proposed: "letters borrowed from the document's own font" | One font of the MuPDF build for each script (P8, decision 39) |
| Case I: "It has a stand-in that is written nowhere" | No record until it stands alone (decision 21) |
| "An entry has an id of its own" | No entries are stored; a stand-in identifies itself (decision 33) |
| "Tick two or more rows … and choose Link as one" | Two steps (decision 31) |
| Accepted: "an older build that saves a project would drop the table" | No longer so: the table has a file of its own (decision 16) |

## Appendix: what building changed

Each place where the code as built in slices S4 to S7, and in the app's
fixes after the author's feedback of 3 December ("Feedback, app fixes"),
differs from this design as it stood after slice S3. The text above now says what was built.
"Not asked" means the slice's session chose it and no words of the author
on it are recorded.

| What changed | Slice, pull request | Whose decision |
| --- | --- | --- |
| The switch shows two icons whose names are read on hover and by screen readers | S4, 103 | The author (decision 49) |
| Approve is dimmed, with the other controls, when a tab that is not a document is in front | S4, 103 | Not asked |
| The switch holds still while a download is made and saved, so the file is named for its mode | S4, 103 | Not asked |
| In Pseudonymise, "Making and checking the pseudonymised file…" and "The pseudonymised file is checked. Press Download again to save it." | S4, 103 | Pull request 103 says the author approved them; no words of the author are quoted |
| The message for `drawing-under-value` loses "Switch to Redact, or" | S4, 103 | The author (P26) |
| The words of section 8's table "Words chosen while building" marked S4 | S4, 103 | Not asked |
| With the eye on, a change of the switch asks for the new mode's file at once, and pages of the other mode are never shown. It fixes a fault S4 found: with the table unreadable, the redacted pages stayed under a switch set to Pseudonymise | S5, 104 | S4's hand-over calls the fix the author's decision; no words of the author are quoted |
| The words of the Restore dialog and the restore tab, and how a link and an image show in the markdown view | S5, 104 | Not asked |
| Patch 0006 reads `/ReplaceCodes` for a composite font with `/Identity-H` | S6, 105 | Follows P22, which the author approved; the form is S6's |
| The restore worker also ends on any failure, and the next PDF starts a new one | S6, 105 | Not asked |
| The undrawn pages of a restored PDF show the sentence for `worker-stopped` when the restore worker stops; the design gave no sentence | S6, 105 | Not asked. Open |
| Restore keeps its own copy of about 20 lines of the writer's geometry (Future Improvements) | S6, 105 | The planning session's decision; not asked. Open |
| "Link others into this" shows only when another stand-in of the row's type is in use | S7, 106 | The author (decision 50) |
| New records are added to the table as it is once the values are found, not as the gate saw it, so a link made while a file is made is kept | S7, 106 | The author (decision 50) |
| S7's words in the Stand-ins tab and its three refusal sentences | S7, 106 | The author (decision 50) |
| Slices S6 and S7 changed files beyond their lists in section 4 of the Detailed Implementation Plan; their pull requests name them | S6, S7 | Not asked |
| The round trips, and a test of an older pseudonymised PDF restored after a link, which S7 left untested | S8 | Not asked |
| Which characters count as brackets (round, square and curly, after NFKC), and that a match's word boundary is checked only at an end of its key that is a letter or a digit | Feedback, engine | Accepted by the author (decision 59) |
| Which fields and addresses restore writes into, how a value is written into an address, that the count includes addresses, and that a value a one-line field clips keeps its stand-in | Feedback, engine | Accepted by the author (decision 59) |
| At most four kept files, one per document, the oldest made or shown going first; not "only documents with an open tab", as the engine does not know tabs and their number has no bound | Feedback, app fixes | Accepted by the author (decision 60) |
| A kept file is shown again by a new request to the PDF worker, `show`, which opens the kept bytes as the output and writes and checks nothing; the Session's `apply()` does it when the kept file's tag matches | Feedback, app fixes | Accepted by the author (decision 60) |
| When the open document has changed, showing a kept file gives the same message as making one | Feedback, app fixes | Accepted by the author (decision 60) |
| The line "Checked: …" shows once, when a file is made and checked; a kept file shown again brings no new one, in both modes and from every kind of tab | Feedback, app fixes | The author (decision 61) |
| A "Checked: …" notice still showing when its tab is left goes on until it would go by itself if the tab left for is the Stand-ins tab or a restore tab, and is put away if it is another document; nothing new shows on coming back | Feedback, icon and notice | Accepted by the author (decision 62) |
| Pressing the eye on a document whose kept file is shown again, such as after its tab was closed and opened again, brings no "Checked: …" notice either, as no file was made | Feedback, icon and notice | Accepted by the author (decision 62) |
| The thin lines of the top bar have no captions; Export labels is last in the "make the file" group | Feedback, app fixes | Accepted by the author (decision 60) |
| The outline rule leaves out every text input and textarea; the file inputs, which are hidden, keep their label's outline | Feedback, app fixes | Accepted by the author (decision 60) |
| Leaving a tab before its file shows is no refusal of the file: the eye stays on, and the file is shown once the tab is back | Feedback, app fixes | Accepted by the author (decision 60) |
| The open document's file, as well as its kept file, is dropped when its marks are placed again, which changes them without raising the edit count | Feedback, app fixes | Accepted by the author (decision 60) |

**Open points,** recorded under Risks, Future Improvements and section 11
of the Technical Plan, and not decided: the advice in the message for `stand-in-missing`; a value with a
space in a markdown link's address; a value with a combining mark in a
restored PDF; a tick hidden by the search box and Escape in the search
box, in the Stand-ins tab; the sentence for a stopped restore worker; the
copied geometry. A restored value squeezed hard is the risk the author
accepted for this phase; reflow is a later piece (decision 15).

**Not checked** by the slices, from their pull requests: the rows' cost on
a very large project (S4); a real screen reader (S4, S5, S7); Chrome's
real save dialog (S5); real AI tools on restore and real-world AI PDFs,
Japanese and Korean values, and the size of a large restored PDF (S6).

## Appendix: changes proposed to the live documents

`docs/PRD.md`, `docs/HLD.md` and `docs/Implementation-Plan.md` are copies
of live documents and are not edited here. These are the changes this
design asks the author to make to them.

**PRD**

*   Core concepts, REV-2, REV-3, SET-3 and the per-type default action in
    Configuration: there is no action per entity. The mode is set with a
    switch.
*   DOC-2: text files and pasted text are not documents in this phase.
*   PSE-3: Download only; no copy to the clipboard. A restored text, which
    PSE-3 does not cover, can be copied (decision 63).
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

## Appendix: results of the tests and spikes

Kept here because the reading test and the facts about MuPDF.js were not
merged (decision 42).

### The reading test (slice S0a), 1 December 2026

One synthetic page: two paragraphs, a block in two columns and a table
row, with 15 values replaced by stand-ins. Two placements were made: every
stand-in at the end of the page's content stream, and each stand-in
directly after the text object of its line.

**The text readers.** A stand-in is "in place" when the reader puts it
between the characters the page draws around it.

| Placement | pdfminer | PDFium | pypdf |
| --- | --- | --- | --- |
| At the end of the content stream | 5 of 15 in place | 0 of 15 | 0 of 15 |
| After the line's text object | 7 of 15 | 15 of 15 | 5 of 15 |
| Inside the stream, where the value was (the third spike) | 9 of 15 | 15 of 15 | 15 of 15 |

Squeezing a stand-in to 0.8, 0.5 or 0.2 of its width changed nothing for
any reader.

**The AI tools.** The author uploaded one file of each placement with the
prompt "Repeat each sentence of the attached file exactly, one per line."
One try for each reader, in the browser. The width of the files used, the
models' versions, and whether each try was a new conversation were not
recorded.

| Placement | Claude (Opus) | Claude (Sonnet) | ChatGPT (free version) |
| --- | --- | --- | --- |
| At the end of the content stream | Every stand-in in its sentence | All 15 missing from their sentences | Every stand-in in its sentence |
| After the line's text object | Not tried | Every stand-in in its sentence | Not tried |
| Inside the stream | See "The AI tools on the writer's output" below | | |

Claude (Opus) added: "In the plain text they were all piled up at the
bottom of the page. I used the page layout to put each one back in the
blank it sits in." Claude (Sonnet) returned each sentence with a gap and
listed the stand-ins apart.

**The words of the rule.** A stand-in is *whole* in a reply when its code,
an underscore and its number follow each other with nothing between them;
a backslash before the underscore, or emphasis around it, still counts. It
is *in its own sentence* when the reply's line for that sentence holds it
and holds no stand-in of another sentence.

**Verdict: fail.** The author's decision, in the author's words: "It is
quite evident that the readers this chatbots are using recovers labels
only at the end. So we need to find a way to place our stand-ins properly
inside the content stream and not at the end or somewhere else."

### Facts about MuPDF.js (slice S0b), 1 December 2026

Observed on MuPDF.js 1.28.6 with our patches 0001 to 0005, before patch
0006. Slice SP turns them into tests on the current build.

| # | The question | The answer | The author's decision |
| --- | --- | --- | --- |
| 1 | Which fonts are inside the build, and what can they write? | 18 font names load: the 14 standard PDF fonts, and four names that all load Droid Sans Fallback. Latin with accents, Greek, Cyrillic, Chinese, Japanese and Korean are covered; embedded, the text reads back exactly in MuPDF, pdfminer and PDFium. Devanagari, Arabic and Hebrew have no font | "Acceptable" |
| 2 | Does MuPDF.js give each character's fill colour? | Yes, as RGB | None needed |
| 3 | Does a redaction for image pixels only touch only the pixels under it? | Yes. Every pixel the area touches turns white, also one it covers in part. Nothing else in the image changes, and every drawing stays | None needed |
| 4 | Which characters does a text-only redaction remove at a box's edge? | A character is removed when the area overlaps its box made smaller by a tenth on each side. The box has the character's advance width and the font's full height. Ink plays no part | "Leave as is." The risk is in the Risks table |
| 5 | Does saving one document twice give the same content? | Yes. Content streams and image pixels are the same. The files differ only in the second string of the `/ID`, and only when the input had an `/ID` | None needed |
| 6 | Does applying redactions also apply redaction marks the file already held? | Yes | "Do nothing special" |

### Writing inside the content stream (the third spike), 1 and 2 December 2026

The full report is `docs/designs/pseudonym-inline-spike.md`.

*   A patch to MuPDF, 0006, writes a replacement text where the redaction
    removes a character. On 26 fixtures of its own and the 14 leak entries
    with a typed text mark, PDFium and pypdf read every written stand-in
    in place, no other character moved, and every value was gone. The one
    exception was a line turned by 30 degrees, where MuPDF's deletion
    removes neighbouring letters with or without the patch.
*   The patch was reviewed in 13 rounds, each by a fresh reviewer who did
    not know the work. Rounds 1 to 11 each found a fault that was then
    fixed; one was a leak, a font kept that only the value used. Rounds
    12 and 13 found nothing important. The patch grew from 178 to 408
    added lines.
*   With no stand-in asked for, Redact's output was the same with and
    without the patch on all 175 leak entries: the same bytes for the 143
    it writes, the same refusal for the 32 it refuses.
*   With the app on the patched build, the unit tests (132), the checker
    and tool tests (214 and 8) and the browser tests (406) all passed.
*   Not done by the spike: the AI tools were not given its output (Q3);
    every input was synthetic; the patch was not combined with removal
    boxes and overlapping marks on one page.

### The AI tools on the writer's output (Q3), 3 December 2026

The author uploaded the pseudonymised reading page as slice S3's writer
makes it. The author's report, in the author's words: "there was no issue
as earlier now." The models, the number of tries, and whether each try
was a new conversation were not recorded. Q3 is counted as passed.

### The writer on turned text and rotated pages, 3 December 2026

From slice S3 and its follow-up (pull requests 96 and 100). "In order"
means the reader puts the stand-in in its sentence.

| The text | Written | PDFium | pypdf |
| --- | --- | --- | --- |
| A line turned a quarter turn, or three quarters, on an upright page | Yes | In order | In order |
| A quarter-turned line in the margin, beside ordinary text | Yes | In order | In order |
| A page rotated by 270 degrees | Yes | In order | In order |
| A page rotated by 90 degrees | Yes | Before the whole page | In order |
| A line turned half a turn | Yes | Before the line's first words | In order |
| A line turned by 30 degrees | Refused, `stand-in-missing` | | |

pdfminer reads text that runs up the page backwards, so the `stand-in`
check is not used for those entries; `absent`, `order` and `positions`
judge them.

### A box over a name drawn as shapes, 3 December 2026

On `fixtures/pseudonym-drawn-name.pdf` (pull request 100).

| Marks on the page | Redact | Pseudonymise |
| --- | --- | --- |
| The Person mark on the hidden name only | Refused, `partly-covered-drawing` | Refused, `drawing-under-value` |
| A box over the whole drawing | File is made | File is made |
| That box and the Person mark | Refused, `partly-covered-drawing` (issue 101) | File is made |

### Text hidden by a clip, 3 December 2026

On `fixtures/pseudonym-refused-clipped-away.pdf` (pull request 100, issue
98). The clip ends inside the name, and its last two letters, "le", are
hidden. All three readers read them from the cleaned file.

| Mode | pdfminer | PDFium | pypdf |
| --- | --- | --- | --- |
| Redact | `Clipped: [PERSON] le` | `Clipped: [PERSON] le` | `Clipped: le[PERSON]` |
| Pseudonymise | `Clipped: PERSON_1 le` | `Clipped: PERSON_1 le` | `Clipped: PERSON_1 le` |

### The round trips with no AI in the loop (slice S8), 3 December 2026

`tests/e2e/round-trip.spec.ts`. Each test was first shown to fail with a
wrong expected value.

| Round trip | What it showed |
| --- | --- |
| 1. Text | The stand-ins were read from the app's own pseudonymised `pseudonym-line-end.pdf` with MuPDF. A reply built from them, with small letters, mixed capitals, emphasis with two asterisks and with one underscore, a backslash before the underscore, quotes, brackets, a possessive, and a line break after the underscore and between two letters, restored to the expected text: 11 stand-ins. `PERSON_10`, `PERSON_9` and `MY_PERSON_1` stayed |
| 2. The app's own file | That pseudonymised PDF given to Restore: pdfminer and PDFium read each of the five values where its stand-in was, no stand-in is left, and every other glyph is in place |
| 3. After changes | A reply to the first file of `pseudonym-spellings.pdf` restored to the same text after "Jane Roe" became an Address by another document's approval (CUJ 9), "J. Roe" was unmarked and marked again (CUJ 10), and "J. Roe" was linked into "Ms Roe" (CUJ 12). The outside checker confirmed that a new file wrote the changed stand-ins |
| An older PDF after a link | A pseudonymised PDF made before `PERSON_2` was linked into `PERSON_1`, given to Restore after the link: `PERSON_2` reads as "J. Roe", its own value, where it was |

No round trip found a fault in the app or the engine.

### Results still to come

*   The round trip by hand at the end of the phase.

### The patch's tests shown to fail (slice SP), 2 December 2026

Three of the review's fixes were taken out of patch 0006, one at a time.
Each time MuPDF.js was built locally with `vendor/mupdf/build.sh`'s image
and lock, outside `vendor/` and `node_modules/`, and
`engine/pdf/mupdfPatch.test.ts`, `engine/pdf/mupdfFacts.test.ts` and
`vendor/mupdf/upstream/0006-repro.mjs` were run against it. The same local
build with nothing taken out is byte-identical to `vendor/mupdf/package/dist`.
The builds are not committed.

| Fix taken out (review round) | What was changed in `source/pdf/pdf-op-filter.c` | Tests that failed | How |
| --- | --- | --- | --- |
| The font kept that only the value used (round 4) | The flush before the replacement sends the removed text's own font again: the swap to the font already sent, and its restore, are removed | "a value in a font nothing else uses"; in the script, "that font is gone from the file" | `/Times-Roman`, the font only the value used, is still in the saved file |
| The colour sent back in the wrong colour space (round 10) | Black is sent for text that is not drawn, and the fill sent back after it, whatever the colour space: `inherited` is always 0 | "hidden text over an image, the fill set in a named colour space"; "hidden text in a form that inherits its colour"; in the script, "the box drawn after keeps its colour" | 4,056 pixels away from the value change in each. The box drawn after the value is red (255, 0, 72) instead of the space's black; in the form, black instead of the blue set outside it |
| The stand-in written into the copy that a clip cuts away (round 3) | The test that the character lies inside the clip is removed | "a copy of the line that a clip cuts away, drawn first"; "a character outside the clip"; in the script, the same two | The stream reads `Paid to PERSON_1 today.Paid to  today.`: the stand-in is in the copy the clip hides, and the copy that shows has none. On its own, a value outside the clip gets a stand-in |

Every other test passed on each of the three builds.

--------------------------------------------------------------------------------

## Appendix: what phase 7 changed (OCR and images)

`docs/designs/ocr-and-images.md` amends this design (its Appendix A, T28, T35 and T36). Slice S7
of phase 7 built the changes. The text above still says what phase 5 built; where it and this
appendix differ, this appendix holds.

| What it amends | What holds now |
| --- | --- |
| D21, refusing before writing | Nothing is refused before writing. A run on a line of typed text turned off a quarter turn by more than half a degree, or whose first letter has no origin, takes no stand-in: the stand-in goes in the widest run that can take one, and a stretch with no such run is deleted with nothing in its place. A run of OCR text takes its stand-in along its line however it leans (T27, T36) |
| P23, and "Turned text" in section 6 | A value on a turned line of typed text is not refused for its turn. Its letters are deleted one area a letter, so the upright area no longer takes the letters beside it (T28). The check is not relaxed: where the letters' areas still take a letter beside the value, as on a line turned 30 degrees, the file is refused with `extra-text-removed`, since no box covers the loss (CUJ 16 of phase 7) |
| "Text the patch writes no stand-in for", P19 | Where the patch writes no stand-in, the value is deleted and nothing is written in its place; the file is not refused for that. Text MuPDF's redaction does not reach, inside a pattern or a soft mask, still refuses the file: its letters are left where the value was |
| Rule 4 of the check | Split (T35). **No letter left**, a rule of its own: no letter but the stand-ins' own is centred in a stand-in's box or in the stretch's removal areas, whether or not the page had it there (widened by the author on 16 December 2026: a copy of a letter that the reader merged with it had stayed); the stand-ins' own letters are told by where they were written, and a letter under a Redact box is judged by the rule on text under it. **Stray letter** stays as it was, with OCR characters let be where only their ink reaches (T27). **Other ink**, that no other letter's ink overlaps the stand-in's box, is taken out (author, 16 December 2026): a stand-in written touching, or over, a kept neighbour or another stand-in is left as written. A letter of the value left behind is still refused, inside a stand-in's box or the removal areas by "no letter left" and anywhere else on its line by "stray letter". That the letters in the stand-in's box spell it ("reads back") and that it shows no longer refuse: such a stand-in is left as written, with no notice. On OCR text the stand-in's box leans with its line and is as high as its letters (T36) |
| Rule 2 of the check | A stretch's own letters, centred in its areas, are deleted; a letter its areas only reach is judged as any other letter (T28). Redact's text marks on a turned line are deleted one area a letter too, under a box that leans with the line, as on a scan, so the same holds for them |
| CUJ 23 | Only a value with a letter the deletion leaves is refused: inside a pattern or a soft mask, and in this build the first letter of text written down the page. A value in text used as a stencil, a Type3 font or text at a width scaling of zero or less is deleted, and the file is made with nothing in its place |
| The exit condition (slice S8): the leak suite in both modes | The leak entries follow: five that expected `stand-in-missing` because no stand-in could be written expect a clean file with the value absent; the line turned 30 degrees expects `extra-text-removed`, in Redact as well. CUJ 23's browser test keeps the pattern, the soft mask and the vertical text as refusals with `stand-in-missing` |
| Risks: "A pseudonymised file is refused because a value cannot take a stand-in" | The author accepted instead that a stand-in that does not show or read back restores nothing, or the wrong value, with no notice (phase 7, Risks) |

## Appendix: what the owner's decision of 16 December 2026 changed

The owner chose "Warn, never refuse" for the check on a written file
([warn-never-refuse.md](warn-never-refuse.md)). Where the text above and this
appendix differ, this appendix holds.

| What it amends | What holds now |
| --- | --- |
| "The check" in section 6, rules 1 to 7, and every place that says a failed rule refuses the file | Every rule runs on every page. Each failure is a finding: its code, its page and its boxes. The file is written and given out, Preview shows it and Download saves it, and the user is warned of each finding, with its place highlighted, until the document's next file or a dismissal. A rule's switch in `engine/model/check.ts` can be set back to `"refuse"` |
| Risks: "No pseudonymised file" for a value on a drawing, and for a stand-in missing; "The check fails" | The file is made, with a warning of `drawing-under-value`, `stand-in-missing` or `check-failed` |
| P26, and the sentences of `drawing-under-value` and `stand-in-missing` | Kept for a refusal. A warning has a sentence of its own, which says the file was made (`app/errors.ts:warningText`) |
| The leak entries expected to be refused at Preview | They expect a written file and a warning of that code (`tests/oracle/README.md`) |
| `mark-lost`, a stand-in table that cannot be read, and an apply that fails | Unchanged: no file is made, and the refusal shows as before |

## Detailed Implementation Plan

References to "the Technical Plan" name its sections, its numbered
decisions (1 to 62) and its proposals (P1 to P26). A section number with
no such name is a section of this plan. This plan's own decisions are D1
to D21, in section 2. "The Session's gate" and "the commit gate" are two
things; both are in Terms.

### 1. The slices

Each slice is built by its own session, in its own worktree, with its own
review loop, and opens one pull request. A slice starts only when the
slices it waits for are merged. A slice is done when its own tests pass
and `pnpm test` passes.

The table is the source. The graph only illustrates it.

**Done.**

| What | Outcome |
| --- | --- |
| S0a. The reading test | Run as a spike; not merged (pull request 84, closed). Verdict: fail. It led to decision 41. Results in the appendix |
| S0b. Facts about MuPDF.js | Run as a spike; not merged (pull request 85, closed). Six answers and the author's decisions on them in the appendix |
| SC. The download chip | Merged (pull request 87) |
| S2. Stand-ins in the core | Merged (pull request 86) |
| Patch 0006 | Merged (pull request 90) |
| SP. The patch's tests | Merged (pull request 92): 29 cases where the patch writes, 16 where it must not, 45 comparisons with the build before the patch |
| S1. The outside checker | Merged (pull request 93) |
| S3. The writer | Merged (pull requests 96 and 100). `pnpm test` passed with 659 browser tests after the follow-up |
| Q3, by hand | Passed on 3 December 2026 (the appendix) |
| S4. The app in Pseudonymise | Merged (pull request 103). `pnpm test` passed with 673 browser tests |
| S5. Restore from text | Merged (pull request 104), with the fix of a fault S4 found in the eye. `pnpm test` passed with 494 unit tests and 687 browser tests |
| S6. Restore into a PDF | Merged (pull request 105): patch 0006 extended for two-byte fonts, reviewed in two rounds, and restore into a PDF |
| S7. Linking | Merged (pull request 106). `pnpm test` passed with 522 unit tests and 716 browser tests. Accepted as built (decision 50) |
| Fixes on the way | The landing page's place in the audit (94); a flaky projects test (95); the dev server keeping an old MuPDF file in the browser (97) |

**The last slice.**

| Slice | Delivers | Waits for | Done when |
| --- | --- | --- | --- |
| **S8. The exit** | The round trips of section 5, and this design brought in line with what building changed | All | `pnpm test` passes with the round trips in it, and the round trip by hand of the Verification Plan is recorded in this document's appendix. The round trips are in the pull request of S8; the round trip by hand is still to come |

```text
 S4 --> S5 --> S6 --> S7 --> S8
```

**Why a slice waited.** Each of S5 to S7 changed files the slice before it
changed: the Session, the tabs and the top bar.

**Between slices.** These held while the slices were built. None holds
now.

*   After S3 and before S4, the pseudonymised file is saved under the
    redacted file's name and the eye's words are Redact's. This is
    expected and is not a fault.
*   After S5 and before S6, the Restore dialog takes pasted text, `.txt`
    and `.md` only. S6 adds `.pdf` to the file button.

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
    `page.getBounds()` gives. Where a filled clipping path in force at the
    run's first character would cut the line sooner, it ends there
    (`engine/pdf/clips.ts`, 29 December 2026). Its width is handed to the patch as
    `/ReplaceWidth`. The box a stand-in is drawn in, for rule 4 and for
    the reply, starts where the run starts, is as wide as the stand-in is
    written (its natural width, or the space if it was squeezed), and has
    the height of the run's trimmed line box.

*   **D6. Squeezing** is done by the patch, as a horizontal scaling of the
    text (`Tz`) for the stand-in alone. The height does not change. The
    worker does not scale anything itself.

*   **D7. The shared code and the keys.** `engine/pdf/replace.ts` holds
    what the writer and restore share: the room for a new text (D5 for the
    writer; the rule of Technical Plan section 7 for restore), putting the
    four keys on a Redact annotation's dictionary through `getObject()`,
    and the test that the new text reads back where it was written. Its
    caller gives it a font as two things: a PDF font dictionary, and a
    function from a character to its width.
    *   `/ReplaceText` is the text as a PDF string, one byte for each
        character. For a composite font, restore also puts
        `/ReplaceCodes`, the value in that font's two-byte codes, and the
        patch then does not read `/ReplaceText` (slice S6).
    *   `/ReplaceFont` is the caller's font dictionary.
    *   `/ReplaceAt` is the origin of the character the text is written
        at, in the page's unrotated user space.
    *   `/ReplaceWidth` is the room, in points.
    The patch writes at the first character the annotation removes whose
    origin is within 0.5 pt of `/ReplaceAt`. `vendor/mupdf/README.md`
    holds the patch's contract; this decision does not repeat all of it.

*   **D8. Fonts.** For stand-ins the writer makes one Helvetica font
    dictionary for a document, not embedded, with `/Widths` taken from
    `HELVETICA_WIDTHS`, which stays in `engine/pdf/write/redact.ts`. The
    patch squeezes with those widths and adds the font to the resources
    it writes, under a name of its own. Box labels keep the resource
    `RedactLabel` and are added as today, by `drawBoxes`, which does not
    change. No allowlist changes unless the patch's font name needs an
    entry; S3 finds that out from the structure check and adds it.

*   **D9. A restored value's font.** One font of the MuPDF build for each
    script, as the appendix gives them: Helvetica for Latin, Greek and
    Cyrillic; Droid Sans Fallback for Chinese, Japanese and Korean. The
    font is embedded, with a map back to Unicode, so the value reads
    back. A value is written in one font: the font of its script. A value
    with characters of two scripts, or of a script with no font, is not
    restored. Since slice S6 the patch takes two-byte strings. The font
    is embedded as a composite font, subset to the values' glyphs.

*   **D10. The output's cache key** (`OutputTag`) gains the mode and a
    revision. In Pseudonymise the revision is the table's. In Redact it
    is always 0.

*   **D11. Error codes.**
    *   `stand-ins-unreadable` joins `ErrorCode` in `engine/api/errors.ts`.
        The Session's gate refuses with it; it never crosses a worker.
    *   `drawing-under-value` and `stand-in-missing` join
        `writerErrorCodes` in `engine/model/errors.ts`, beside
        `partly-covered-drawing`. Each carries a page and boxes.
    *   `restore-failed` crosses the restore worker. It goes in a new list
        `restoreErrorCodes` in `engine/model/errors.ts`, which joins
        `engineErrorCodes` in `engine/pdf-protocol/messages.ts`.
    *   A failed save of the table is the existing `save-failed`. A PDF
        that needs a password is `encrypted`; one that does not open is
        `open-failed`.
    *   A file that is not UTF-8 is refused in the app and needs no
        engine code.
    *   `stand-in-types-differ`, `stand-in-not-linkable` and
        `spelling-not-linked` are the refusals of linking (slice S7).
        `link` and `split` in `engine/model/standIns.ts` return them as
        `LinkRefusal`, and they join `ErrorCode` in `engine/api/errors.ts`.
        The Session's gate refuses a link or a split only with
        `stand-ins-unreadable`, under a command of its own, `standIns`.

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
    2.  The effect finds the values of the state that gate allowed, for
        ready documents only, and adds their records to the table as it
        is once they are found (Technical Plan section 3, decision 50).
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
    adds an entry of the same kind and that later slice removes it. SP
    adds test files only and needs no entry. SC needs one only if the
    audit reports `DownloadState` as unused; the type stays, because the
    stored field keeps it.

*   **D17. Unit tests.** Four tables are unit tests because they are tables:
    the form of a stand-in and the code table against the schema; the
    table of stand-ins (giving, the parser's refusals); stretches, with
    the nine overlap cases and end punctuation; and the matcher. S2 had
    no browser path, so its behaviour is shown by these and by one engine
    test of opening a project. The overlap cases are also browser tests
    in S3. The tests of the patch and of the facts about MuPDF.js (D20)
    are unit tests too. The repo's rule is "unit tests only where a bug
    shows they help"; the patch's review showed some thirty.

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
    StretchLines = { standIn, lineBoxes, inkBands, at, room } // one stretch on one page, from the
                                                              // guard; lineBoxes are trimmed; at and
                                                              // room are set on the page of the
                                                              // widest run only
    PageEdits    = { redactions: Redaction[], stretches: StretchLines[] }
    Written      = { page, box, standIn }                     // a stand-in as drawn (D5)

    // engine/pdf/write/redact.ts
    editsByPage(original, edits) -> Map<PageIndex, PageEdits> // replaces redactionsByPage; a page is in
                                                              // the map when it has a removal or a
                                                              // part of a standIn edit
    redact(original, byPage, appearance) -> { bytes, written: Written[] }

    // engine/pdf/write/check.ts
    check(original, output, byPage, appearance)               // as built: it needs no list of the
                                                              // stand-ins written, since it judges
                                                              // the same boxes from byPage
    partlyCoveredDrawing(page, ours: Box[], judged: Box[], allowWhole: boolean)
    ```

    *   `redact` and `check` loop over every page in the map. Today they
        loop over pages with redactions only.
    *   In the text pass, one Redact annotation is made for each
        redaction's text area and for each ink band of each stretch. The
        annotation over the run that `at` lies in gets the keys (D7).
    *   The missing-letter and moved-letter tests of rule 2 are given the
        redactions' text areas and every stretch's ink bands.
    *   `textUnderBoxes` is given redactions only.
    *   `imagesUnderBoxes` is given the redactions' boxes and the
        stretches' line boxes.
    *   `partlyCoveredDrawing` today takes one list for two jobs. It gets
        two lists. `ours` holds rectangles to leave out: the redactions'
        boxes. `judged` holds the boxes under which a drawing is refused.
        Rule 6 calls it with the redactions' boxes and `allowWhole`
        false, which is today's behaviour: a drawing still wholly under a
        box is refused. Rule 7 calls it with the stretches' line boxes
        and `allowWhole` true: a plain rectangle or straight line may lie
        wholly under a value, and any other drawing whose bounds overlap
        the box is refused.
    *   For a stretch on two pages, `redact` measures the runs on both
        pages before it writes either, and puts the keys on the page of
        the widest run.
    *   The size and the direction of a run's first character come from
        the walk `readText` already does (`engine/pdf/text.ts`), as one
        more list beside the two it returns. The worker needs the size
        for the space and the direction for the turned-text guard (D21).
        It does not read a colour. No second walk over the page is added.
    *   A character is found by its offset in the page's stored text, the
        offsets `readText` gives.
    *   **The record for goal G3.** `tests/e2e/redact-unchanged.spec.ts`
        makes the redacted file of every leak entry that is not refused.
        With the repo's MuPDF build it reads, for each page, the decoded
        bytes of the page's content streams and the decoded pixels of
        each image, and takes a SHA-256 of each. The record is
        `fixtures/golden/redact-content.json`, keyed by the entry's `id`.
        `REDACT_RECORD=1` records it; without it the test compares. S1
        records it from the writer as it is before S3. S3 must not record
        it again. The record is made on the build with patch 0006. That
        the patch itself changed nothing in Redact's output is the third
        spike's evidence: the same bytes with and without it on all 175
        leak entries.

*   **D20. The tests of the in-line writing.** Seven layers. Each catches
    what the one before cannot.

    1.  **The patch alone** (slice SP, `engine/pdf/mupdfPatch.test.ts`).
        Each test builds a small PDF in memory, puts the keys on a Redact
        annotation, applies the redaction with the vendored build, and
        reads the result with MuPDF. Every case asserts five things: the
        replacement is in the content stream between the text before it
        and the text after it; no other character was removed or moved;
        the removed text is nowhere in the file, a font that only it used
        included; what is drawn after it looks the same, by a comparison
        of pixels away from the value; and the replacement is there
        once. The cases, each from the third spike's inputs or from a
        fault its review found:
        *   one text object per line; relative moves; a matrix for each
            word; a kerned array with the value split across its
            strings; one show command for each word;
        *   a value over two show commands, over two text objects, and
            over two lines;
        *   a two-byte font; character spacing, word spacing and
            horizontal scaling set; a rise; a scaling matrix; a quarter
            turn;
        *   hidden text over an image, with the fill colour unset, set
            as a plain grey, set in a named colour space, and set by a
            colour command with no colour space named;
        *   text in a form drawn once, drawn twice with both places
            marked, and drawn twice with one marked; hidden text in a
            form that inherits its colour;
        *   a value in a font nothing else uses; three fonts in the
            order A, B, A with the middle one declined; a font the
            content names but the resources lack;
        *   two annotations over one character, the one with the keys
            listed second; a copy of the line that a clip cuts away,
            drawn first.

        And the cases where it must write nothing and leave the
        annotation unwritten: clipping text modes; an undefined text
        mode; vertical text; a Type3 font; horizontal scaling of zero
        and of less than zero; a character outside the clip; a
        `/ReplaceAt` that matches no character; a bad `/ReplaceFont`.

        One more test asserts the patch's first promise directly: for
        every PDF of both lists, a redaction with no keys gives the same
        content stream as a record made once from MuPDF 1.28.6 with
        patches 0001 to 0005 only, kept next to the test and recorded
        again only when the build changes on purpose. And for each PDF
        where the patch must write nothing, the redaction with the keys
        gives the same content stream as the same redaction without them.

        To show that the tests can fail, SP takes three of the review's
        fixes out of a local build, one at a time, and records that the
        test for each then fails: the font kept that only the value used;
        the colour sent back in the wrong colour space; the stand-in
        written into the copy that a clip cuts away. The local builds are
        not committed.
    2.  **The facts the writer rests on** (slice SP,
        `engine/pdf/mupdfFacts.test.ts`). The six answers of the
        appendix as tests, taken from the branch of slice S0b. They fail
        if a later MuPDF behaves differently.
    3.  **The outside checker** (slice S1). A new check, `order`: pypdf
        and PDFium each read the page's text, and each stand-in is found
        between the text given as before it and the text given as after
        it. Both readers follow the content stream. With `absent`,
        `stand-in`, `positions` and `pixels`, it judges every
        pseudonymised file in the tests and shares no code with the app.
    4.  **The writer in the browser** (slice S3). The leak suite runs in
        Pseudonymise for every entry with a typed text mark. New entries
        cover each way of writing text from layer 1, made through the
        real writer and judged by the outside checker, `order` included.
        The reading page is one of them (CUJ 22). Refusal entries cover
        each kind of text with no stand-in, a turned line, and a stand-in
        under a picture drawn after it.
    5.  **The app's own check on every file** (slice S3). Rule 4: the
        stand-in is there, is whole and shows. An engine test hands the
        check a page with a stand-in under a filled shape, and a page
        with a stand-in missing, and the check must refuse both. The
        check does not judge the reading order; layers 1, 3 and 4 do.
    6.  **Redact unchanged** (S1 and after). `redact-unchanged.spec.ts`,
        on every leak entry, after every slice that changes the writer or
        the patch.
    7.  **By hand, by the author** (after S3): Q3, passed on 3 December
        2026 (the appendix).

    **As built in slice S3.** Four things differ from the lists above,
    each for a stated reason.
    *   The entries for text that runs up the page have no `stand-in`
        check, because pdfminer reads such text backwards. `absent`,
        `order` and `positions` judge them.
    *   Three refusal fixtures (vertical text, text in a pattern, text in
        a soft mask) are tested in `tests/e2e/pseudonymise.spec.ts` and
        are not leak entries: Redact refuses them with `check-failed`,
        which the leak list's rules do not allow for an entry.
    *   The value on a line turned half a turn is tested there too, by
        `absent` and `positions` only, with no `order` check (decision
        46).
    *   The page rotated by 90 degrees is a fixture with no leak entry
        (decision 47).

    **When MuPDF is updated or the patch is changed:** layers 1, 2, 4 and
    6 run on the new build before it is vendored, and
    `vendor/mupdf/README.md` says so. A build on which one fails is not
    taken.

*   **D21. Refusing before writing.** Two cases are refused by the worker
    before the text pass, with `stand-in-missing`, the page and the
    stretch's line box: a run whose baseline is turned by an angle that
    is not a multiple of a quarter turn, by more than half a degree; and
    a stretch with a run for which the worker cannot give `/ReplaceAt`
    because the run's first character has no origin. Every other case of
    a missing stand-in is found after writing, by rule 4.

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

#### S0a and S0b

Both were run as spikes and are not merged (decision 42). Nothing of them
is on `main`. Slice SP takes the facts test from S0b's branch, and slice
S1 takes the reading page from S0a's branch.

#### SP. The patch's tests

| File | Change | What |
| --- | --- | --- |
| `engine/pdf/mupdfPatch.test.ts` | Create | The first layer of D20: one test for each case, each building its PDF in memory, as `engine/pdf/allowlist.test.ts` does. The content streams of the cases come from the third spike's fixtures, on the branch `claude/pseudonym-inline-spike-64b60f` |
| `engine/pdf/mupdfFacts.test.ts` | Create | The second layer of D20: the six facts, from the branch `claude/phase-5-s0b-mupdf-facts-bc8ae7` |
| `vendor/mupdf/upstream/0006-repro.mjs` | Create | Prints PASS or FAIL for the patch's forms of a content stream, as the scripts for patches 0003 to 0005 do |
| `vendor/mupdf/README.md` | Modify | The tests that must pass before a new build is vendored (D20) |
| `engine/pdf/README.md` | Modify | The two test files and what they guard |
| `docs/designs/pseudonyms-and-restore.md` | Modify | The appendix gains the record of the three fixes that were taken out and the tests that then failed |

This slice changes no app code and does not change the patch. If a test
shows a fault in the patch, the slice stops and reports it; the fix is a
change to write-path code and is the author's to schedule.

#### SC. The download chip

Merged as pull request 87. The table is kept as the record of what it
changed.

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
| `tests/oracle/oracle/checks.py` | Modify | Three new checks. `stand-in`: in a region, pdfminer and PDFium both read exactly the given stand-in, and nothing else is centred there. `order`: pypdf and PDFium each read the page's text, and the given stand-in is found between the text given as before it and the text given as after it, white space aside. `reads-as`: in a region, pdfminer and PDFium both read the given text, compared without whitespace and after NFKC. The existing `positions` gains an optional list of regions to leave out. The existing `pixels` judges an image under a value |
| `tests/oracle/oracle/__main__.py` | Modify | Each new check joins `CHECKS` with its sort: `stand-in`, `order` and `reads-as` are leak checks, because each fails on the file before it is written |
| `tests/oracle/pyproject.toml`, `tests/oracle/uv.lock` | Modify | pypdf joins the checker's dependencies, pinned to one version. The `order` check uses it |
| `tests/oracle/tests/test_checks.py` | Modify | For each new check, a file built to fail it. For `order`, that file has its stand-ins at the end of the content stream, as the reading test's failed fixtures had |
| `tests/oracle/tests/test_manifest.py` | Modify | `pseudonymise` is an optional field of an entry, outside `FIELDS`, which lists the required ones. It has a shape check of its own. The rules that hold for `checks` hold for its checks too |
| `tests/oracle/leak-vectors.json` | Modify | Each entry whose mark is text, whose type is not Redacted, and whose value has a letter or a digit gains `pseudonymise: { expect, checks }`. For an entry that is clean in Redact: `absent` for the value, `order` for its stand-in, `positions` for the rest, and `pixels` where the value lies over an image; S3 adds `stand-in` with its region. An entry that Redact refuses because deleting the text takes more than was marked (`tall-letter-boxes`, refused with `extra-text-removed`) is refused the same way in Pseudonymise, since the same pass deletes its text. Entries with a box, or of the type Redacted, have no such field and are judged by `checks` in both modes |
| `tests/oracle/make_fixtures.py` | Modify | The fixtures below |
| `fixtures/pseudonym-*.pdf` | Create | A short value ("Al"); a value at a line end (`pseudonym-line-end.pdf`); two marked values with one space between; a value on a tinted band with an underline; a value on a form's underline inside a table drawn with straight lines; a name drawn as shapes under a hidden text layer, to be refused; closely set lines over an image, for the trimmed boxes; a mark with a comma at its end and a number in brackets; a value over an image, as visible text and as invisible text; a value on rotated text; a justified line with wide gaps; each overlap case A to I; a stretch wholly under a box; a box that clips one character of a marked value. Also, for the in-line writing: the reading page (`pseudonym-reading-page.pdf`, built from `fixtures/reading-page.json` of the reading test's branch); one fixture for each way of writing text in D20's first layer that the list above does not cover; one for each kind of text with no stand-in, to be refused; a line turned by 30 degrees, to be refused; a stand-in under a picture drawn after the text, to be refused |
| `fixtures/ai-*.pdf` | Create | AI-style PDFs, each holding known stand-ins and saying which are expected to be restored: one text object with relative moves; a matrix for each run; kerned arrays; one word for each operator; a table cell; a stand-in split over two lines; a stand-in at a line end before a line that starts with a digit; an invented stand-in; a form field and a link |
| `tests/e2e/redact-unchanged.spec.ts`, `fixtures/golden/redact-content.json` | Create | Goal G3, as D19 says. Recorded here, from today's writer |
| `tests/e2e/oracle.ts` | Modify | The spec's types for the new checks. Expected values and regions stay in `leak-vectors.json` and in the test files, as today; no truth files are added |
| `tests/oracle/README.md` | Modify | The new checks and fixtures |

#### S2. Stand-ins in the core

Merged as pull request 86. The table is kept as the record of what it
changed; D3 says what was built where it differs.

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
| `engine/model/errors.ts` | Modify | `drawing-under-value` and `stand-in-missing` join `writerErrorCodes` |
| `engine/pdf-protocol/messages.ts`, `engine/pdf-protocol/parse.ts` | Modify | The `applied` reply gains the list of stand-ins written |
| `engine/pdf/replace.ts` | Create | The shared code of D7: the room (D5), the four keys put on a Redact annotation, and the test that the new text reads back where it was written. It takes its font from its caller |
| `engine/pdf/text.ts` | Modify | `readText` also returns each character's size and direction (D19) |
| `engine/pdf/glyphs.ts` | Modify | `export` is added to `sameBaseline`. The comment on `PageGlyph.body` is corrected: MuPDF removes a character by its box made smaller by a tenth on each side, not by its ink (the appendix, answer 4). No code changes |
| `engine/pdf/write/common.ts` | Modify | The types of D19 |
| `engine/pdf/write/redact.ts` | Modify | `editsByPage` replaces `redactionsByPage`. Steps 2 to 4 and 7, and the stand-in part of step 5, of Technical Plan section 6; the guard of D21. The text pass puts the keys on the annotations of D19. `drawBoxes`, `trimmed`, `HELVETICA_WIDTHS` and `pdfString` stay as they are; the widths are handed to the shared code as the font's widths |
| `engine/pdf/write/check.ts` | Modify | The forms of D19: rule 2 with the stretches' ink bands, rule 4 with its "shows" test, rule 5 with both lists of boxes, and rule 7 |
| `engine/pdf/write/check.test.ts` | Create or Modify | The engine test of D20's fifth layer: a page with a stand-in under a filled shape, and a page with a stand-in missing, are refused by rule 4 |
| `engine/pdf/write/index.ts` | Modify | `writeAndCheck` returns the stand-ins written |
| `engine/pdf/apply.ts` | Modify | The reply carries them |
| `engine/pdf/write/README.md`, `engine/pdf/README.md`, `engine/pdf-protocol/README.md`, `README.md` | Modify | The new kind, the new steps and the check; the root README's description of the redact steps. The write path's README no longer says that MuPDF judges removal by ink |
| `engine/pdf/allowlist-decisions.json` and the generated role table | Modify | Only if the structure check does not know the font name the patch writes (D8) |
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
| `app/errors.ts` | Modify | The sentences for `drawing-under-value` and `stand-in-missing` |
| `app/README.md` | Modify | The switch |
| `.fallowrc.json` | Modify | S2's entries of D16 are removed; this slice's are added |
| `tests/oracle/leak-vectors.json` | Modify | Each `pseudonymise` field gains its `stand-in` check with the region the writer's rule gives |
| `tests/e2e/app.ts` | Modify | Helpers: set the switch; download in a mode |
| `tests/e2e/pseudonymise.spec.ts` | Create | CUJs 1, 3, 4, 5, 13, 18, 20, 21 and 23, the first half of CUJ 17, and the tests' half of CUJ 22, each file judged by the outside checker |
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
| `engine/pdf/restore/font.ts` | Create | The font handed to the shared code (D7, D9): one embedded font of the MuPDF build for each script, with its widths, and the value encoded for it |
| `vendor/mupdf/patches/0006-…`, `vendor/mupdf/package/dist/`, `vendor/mupdf/SHA256SUMS`, `vendor/mupdf/README.md` | Modify | The patch takes a replacement text that is already encoded for a two-byte font. The build is made again as the README says |
| `engine/pdf/mupdfPatch.test.ts` | Modify | The cases of D20's first layer for a two-byte replacement: Greek, Cyrillic and Chinese values, each read back exactly; every earlier case still passes |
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
| `tests/oracle/make_fixtures.py`, `fixtures/ai-no-font.pdf` | Modify, Create | An AI-style PDF whose stand-in stands for a value no font of the build can write, by the appendix's first answer |
| `tests/e2e/fakes.ts` | Modify | A fake that reaches the restore worker only |
| `tests/e2e/restore-pdf.spec.ts` | Create | CUJ 8 on each AI-style fixture, judged with `reads-as` and `positions`; a stand-in that fails is left and the rest restored; a stopped restore worker leaves the project's documents working |
| `README.md`, `engine/README.md`, `engine/pdf/README.md`, `engine/pdf-protocol/README.md`, `engine/core/README.md`, `engine/host-browser/README.md`, `engine/core/session/README.md`, `engine/core/session/effects/README.md`, `engine/api/README.md`, `app/README.md` | Modify | The restore worker, the new zones and the new commands; the root README's count of PDF workers |

This slice changes patch 0006, which is write-path code. So it comes with
a leak fixture judged by the outside checker for the new case, and it runs
the leak suite in both modes, `redact-unchanged.spec.ts` and every test of
slice SP on the rebuilt MuPDF. The patch's change is reviewed the way the
patch was: a fresh reviewer who does not know the work, round after round,
until two rounds in a row find nothing important. It does not change
`engine/pdf/replace.ts` or anything under `engine/pdf/write/`.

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
| `tests/e2e/round-trip.spec.ts` | Create | The round trips of section 5, and an older pseudonymised PDF restored after a link |
| `tests/e2e/places.ts` | Create | A page's text, and where a stand-in is on it as the outside checker's region: `placesOf`, moved out of `restore-pdf.spec.ts` word for word, so the round trips use it too |
| `tests/e2e/oracle.ts`, `tests/e2e/app.ts`; `restore-pdf`, `restore-text`, `linking`, `stand-ins`, `pseudonymise`, `overlap-stand-ins` and `cleaned-view.spec.ts` | Modify | One copy of each helper and fixture value the round trips share with other specs: the checker's region of a box, the Restore dialog, the tab in front, a notification, restoring a PDF, and the values of `pseudonym-line-end.pdf` and `pseudonym-spellings.pdf`. Found by the review loop |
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
*   **The in-line writing:** the seven layers of D20.
*   **Unit and engine tests:** the four tables of D17;
    `engine/pdf/mupdfPatch.test.ts` and `engine/pdf/mupdfFacts.test.ts`
    (SP); the engine test of opening a project (S2); the Session's tests
    of the mode, of giving stand-ins and of the save, and the check's
    test of rule 4 (S3).
*   **The outside checker:** every new check has a file built to fail it.
*   **Browser tests:** the leak suite passes for every entry in both
    modes. Each of the twenty-three CUJs and each of the nine overlap
    cases has a browser test, and so has a stretch with no run. The
    redacted files are unchanged (G3).
*   **Goals to tests:**

| Goal | Shown by |
| --- | --- |
| G1, G4 | `pseudonymise.spec.ts` |
| G2 | `leak-suite.spec.ts` in Pseudonymise |
| G3 | `redact-unchanged.spec.ts` |
| G5 | `restore-text.spec.ts`, `restore.test.ts`, `round-trip.spec.ts` (round trip 1) |
| G6 | `restore-pdf.spec.ts`, `patch-two-byte.spec.ts`, `mupdfPatch.test.ts`, `round-trip.spec.ts` (round trip 2, the app's own file) |
| G7 | `standIns.test.ts`, `restore-text.spec.ts` (CUJs 9 and 10), `round-trip.spec.ts` |
| G8 | `stand-ins.spec.ts`, which also shows that the marks panel names no stand-in; `cleaned-view.spec.ts` |
| G9 | `linking.spec.ts`, `round-trip.spec.ts` (round trip 3, and an older PDF restored after a link) |
| G10 | `overlap-stand-ins.spec.ts` |
| G11 | `restore-text.spec.ts` (CUJ 16), `network.spec.ts` |
| G12 | `mupdfPatch.test.ts`; the outside checker's `order` check in `leak-suite.spec.ts` and `pseudonymise.spec.ts` (CUJ 22); by hand, Q3 |

*   **By hand, by the author:** Q3, done on 3 December 2026. At the
    end, one round trip with Claude: the fixture `pseudonym-line-end.pdf`
    is pseudonymised and uploaded, Claude is asked to summarise it, and
    every stand-in in the reply restores to its value. Both results are
    written into this document's appendix. These two steps are not part
    of `pnpm test`.

--------------------------------------------------------------------------------

*Drafted with EGM*
