# Text as a document: paste an email, or add a `.txt` file

*   **Author:** Sahil Chaddha
*   **Status:** Proposed, and reviewed once by four reviewers on 30 December 2026. Slices 1 to 5 are built. Section 11 says
    which points the owner decided and which are proposed here.
*   **Date:** 2026-12-30

A chartered accountant (CA) gets a government notice by email and wants an AI tool to draft the reply. They paste
the email into the client's project. The app swaps the personal data for the project's own stand-ins, such as
`PERSON_1`. They approve, copy the cleaned text into the AI tool, and restore the names in the draft that comes
back.

Restore exists. This design adds the way in, the way out by Copy, and the writing of a cleaned text. Its terms, such
as the gate, a draft and a version, are those of [phased-workbench.md](./phased-workbench.md). The outside checker is the
separate program in `tests/oracle/` that judges what the app writes.

## 1. Goals

*   **G1.** No hidden value is in the copied text or the `.txt`, even when it had invisible characters or a line
    break inside it. The outside checker judges this.
*   **G2.** Everything not hidden comes out character for character as it came in. The one addition is a space beside a
    stand-in that would otherwise touch a character Restore can't read past (section 3).
*   **G3.** A value the project already hides gets the project's stand-in in the text, or `[REDACTED]` if that is how it is
    hidden.
*   **G4.** Paste, copy, a reply and restore work from end to end in one browser test.
*   **G5.** A paste or a copy that fails always says so.
*   **G6.** A text of 300,000 characters can be searched, reviewed and copied.

**Not goals:** `.md`, Word and email files; connecting to Gmail; editing the text in the app; an email's tables,
formatting, pictures or link addresses; Hindi; text written right to left; a shorter route than a PDF's; page
numbers or page breaks; opening a project that holds text in an earlier release; a general framework for file
formats.

## 2. What the user sees

**Paste.** In an open project, a "Paste text" button stands beside "Add documents", an icon whose name shows on hover. It
opens a dialog, "Paste text into “Sharma & Co”", with a text box, a name and an Add button.

*   **The name** is filled in as "Pasted text 2026-12-30 14.05" and can be changed, so that a week later two emails can
    be told apart. It is never taken from the text, as it ends up in the names of downloads. The document is a `.txt` file of that
    name; a character that no file name can have becomes a dash.
*   **Under the box** stands how long the text is, "1,204 / 300,000". Over the limit the line is red with an error icon, and Add
    is off.
*   **While it is added,** Add, Cancel and Escape are off. The dialog closes only once the document is in the project. Any
    refusal shows under the box and the text stays in it: no free documents left, no connection, or a disk that is full.
*   **Spell checking is off,** since a browser's online spell check may send text out. Restore's box gets the same.

**Without a project open,** a pasted text starts one: with "Paste text" beside "Choose files" on the first screen, and with
the same icon on the "New project" tile once there are projects. The dialog is "Paste text into a new project". Add makes the
project, named as one made from files is, and opens it with the text in front. A refusal leaves no project behind.

**The opposite mistake** is the one that leaks: a raw email pasted in Restore, which would open in a tab with a Copy button.
When a pasted text has no stand-in of the project, Restore stays open and says "No stand-ins of this project are in this
text.", with a "Paste text" button that opens the paste dialog with the text in it. A chosen file with none opens as before.

**A `.txt` file** is added with "Add documents", or by dropping it. One inside a chosen or dropped folder is not
added, so stray notes don't use up free documents.

**The text** shows as one long sheet, however long it is, in the app's own font. There are no page numbers and no page
pictures. A quoted line that wraps goes on under its own text, beside its `>` marks. Text is always selected, whatever was
chosen on a PDF, so neither Draw box nor Select text is shown. Everything else is as for a PDF: Run Auto, the list,
marking a word or part of one, merging, the gate, undo, search, the preview, Approve and its dialog.

**What the model finds** comes part by part. The model reads a long text in parts, and the names of each are listed as it is
read, with "Reading part 12 of 59". Stop keeps the parts read, and the list says "The model read 12 of 59 parts of the text."

**The preview's message** counts what a reader counts: "Checked: 180 values are hidden, at 2,892 places. This is a preview until
you approve."

**Hindi.** Nothing is said of it. The model finds names in Hindi too, though how many has not been measured, and patterns find a
PAN or a phone number between Hindi words as anywhere.

**Copy.** An approved text document has **Copy** as its main button, with Download beside it. Copy opens a menu of two,
"Pseudonymised" and "Redacted", with a small line under each: "Names can be put back in the reply" and "Names can't be put
back". Neither follows the Redact/Pseudonymise switch. Copy gives the last approved version. The Versions menu only
downloads, as today. The approval of a later version is said as a PDF's is.

| What happens | What the user is told |
| --- | --- |
| Copying | "Copying…" on the button, and "Don't paste yet." beside Download: until it is done the clipboard holds the raw email |
| Copied | "Copied" with a tick for two seconds, read out too |
| Not copied | "Not copied. Your clipboard may still hold the original text. Press Copy again, or use Download.", then the reason if there is one. It goes when a copy works |
| The check found something | The copy is made, with the warning of section 7 |
| A value hidden in another document is readable here | The question a download asks, with "Copy anyway" |

**When a copy starts.** The menu's items are off until the check against other documents has ended. The copy starts with the
press on the item, or on "Copy anyway" if there is a question. Closing the question copies nothing and says nothing.

**Download** offers what it does for a PDF, as `.txt` files: `Pasted text 2026-12-30 14.05-v1-pseudonymised.txt`.

**In Redact** a hidden value becomes `[REDACTED]`, or `[PERSON]` when labels are on in Settings. A value of the type
Redacted has no stand-in, so it is `[REDACTED]` in both.

## 3. The original characters are the document

A text document never becomes a PDF. The app keeps the source and everything counts from its characters. The source of a file
is its bytes. The source of a paste is what the text box holds, in UTF-8; a text box turns Windows line ends into plain ones
before the app sees them. Three pure steps do the work:

```text
   the source, kept as it came
          |  read
          v
   entries: the characters the engine searches and marks,
            each with where it stands in the source
          |  lay out                          |  marks, ticked findings
          v                                   v
   a box for each entry  ----------->   write: copy what lies outside the hidden
   (viewer, marks, list)                ranges, put a stand-in or label in each gap
```

**Read** (`readSource`) turns the text into entries. Most entries are one character. The exceptions are what lets the
app find hidden values that today's search misses:

| In the text | As an entry |
| --- | --- |
| A line end: LF, CRLF, CR, or a Unicode line or paragraph separator | One `"\n"` |
| The `>` marks of a quoted reply: at a line's start, any run of `>` and spaces up to the last `>` and one space after it | Part of the `"\n"` before them. On the first line, none |
| A character with an accent or vowel sign after it | One entry, composed (NFC) |
| An invisible character: soft hyphen, zero-width space, joiner and non-joiner, word joiner, direction marks, byte-order mark | None. It stays in the source |

Each entry knows its range in the source. A mark over entries covers the source from the first one's start to the
last one's end, so an invisible character inside a value is deleted with it.

**Two readings.** Leaving out an invisible character finds `rajeshsharma@example.com` whole, but it also glues "Sharma" to
"Director" where only such a character stands between them, and then the name is not found. Today's search finds that one. So
a text with invisible characters is searched twice, by Auto and for known values: once without them, and once with each read
as a space. What either finds counts. The page text notes where they stood, but only between two characters that are
no space, since elsewhere a word ends there anyway. A place that is found because such a character was read as a space
reads as the value it was found as: "Rajesh", a zero-width space and "Sharma" is a place of "Rajesh Sharma", and gets its
stand-in. A name with one such character inside a word of it and another that glues it to the next word is found by neither
reading.

**Write** (`writeText`) builds the output only from the source between the hidden ranges, so what is hidden is never
copied. A line break inside a hidden value goes with it. Where hidden ranges overlap:

| Marks on "Rajesh Sharma, Delhi" | Pseudonymised | Redacted, labels on |
| --- | --- | --- |
| Person "Rajesh Sharma" alone | `PERSON_1, Delhi` | `[PERSON], Delhi` |
| Person "Rajesh Sharma" and Address "Sharma, Delhi" | One stand-in for the whole, of the type with the most characters, as in a PDF | One label for the whole, by the same rule |
| Person "Rajesh Sharma" and Redacted "Sharma" | `PERSON_1[REDACTED], Delhi` | `[PERSON], Delhi` |
| Redacted over all of a Person | `[REDACTED], Delhi` | `[REDACTED], Delhi` |

*   Pseudonymised uses the rules a PDF does (`engine/model/stretches.ts`), which drop signs at a value's ends.
*   Redacted joins the ranges as they were marked, signs included, and has rules of its own, since a PDF needs none.

**A stand-in keeps apart from its neighbours.** "Rajesh" hidden in `Rajesh2` would be written `PERSON_12`, and Restore would
put in another person. So where a digit or an underscore follows a stand-in, or a letter, a digit or an underscore stands
before it, one space is written between: `PERSON_1 2`. An accent counts as its letter, and so does the character that picks
an emoji's look, as in ❤️: Restore reads past neither. A letter after it needs none, since Restore reads `PERSON_1ji`. The space stays after a restore.

**Lay out** (`layOut`) gives each entry a box in lines 720 points wide. It adds nothing to the text: where a line
wraps, the entries stay side by side and the page text notes the wrap. This matters because the app doesn't match a
number across a line break, so a wrap stored as one would hide a value that is whole in the email.

A trial on 30 December 2026 ran these steps on 20 made-up texts in Chrome. A separate script had worked out the output, and
all 40 files matched byte for byte. It had no table of overlaps, no second reading and no added space: those came from the
review and are untried.

## 4. Where it lives

A new zone, `engine/text`, holds the pure parts: `source.ts` (read), `layout.ts`, `write.ts` and `check.ts`. It imports
`model` only, and `core` may import it. The zone needs its rule in `.fallowrc.json`, a `tsconfig.json`, and a place in the
typecheck script. The PDF worker still does the matching of known values, which takes plain characters.

**The shared page model** gains optional fields on `PageText`, absent on every PDF:

*   `wraps`: the entries that start a line with no line end before them. `rangeBoxes` (`engine/model/pageText.ts`) and
    `lines` (`engine/model/selection.ts`) start a new line there too, or a mark over a wrap is drawn as one block over both.
*   `quotes`: the `>` marks at a line's start and their box, so the view can draw them. They can't be marked. The
    trial's view left them out, though its output kept them.
*   `gaps`: the entries that only an invisible character sets apart from the entry before, for the second reading.
*   `looks`: what is drawn for an entry that an invisible character changes, as the one that makes ❤️ red. A character that
    turns the text's direction is never drawn, since letters would then stand away from their boxes.
*   `size`: the sheet's width and height, which a PDF gets from the worker.

**One branch by kind.** `ProjectDocument.format` is absent for a PDF and names an image's format. It gains `"text"`. Much of the
code never looks at it and asks the PDF worker about the document opened last. So opening a text document closes the
worker's file: a call that was missed is then refused, and can't draw or write the PDF opened before. Opening, drawing, page
text, writing and showing a kept file each go through one branch on the kind.

| Place | For a text document |
| --- | --- |
| `engine/core/intake.ts` | Decodes, checks and lays out, with no worker. The folder rule is applied to the names shown while adding too |
| `engine/core/formats/project.ts` | Takes `"text"`; stores the new fields with the page text |
| `engine/core/stored/projects.ts`, `effects/remove.ts` | The working copy is `<id>.not-redacted.txt`. Removing deletes both names, since a removed file's entry keeps no format |
| `effects/open.ts`, `engine/api/state.ts` | Opens from the stored page text. The handle of a text, of its preview and of a version holds the sheet as laid out (`DocumentHandle.sheet`), which the app draws |
| `effects/apply.ts`, `effects/versions.ts` | `writeFile` calls `writeText`. `showKept` and `showing` lay the kept text out |
| `engine/core/stored/versions.ts` | Keeps `redacted.txt` and `pseudonymised.txt`. A shown version's size and stand-in boxes come from laying its text out, not from its records |
| `effects/reprepare.ts`, `effects/ocrQueue.ts` | Lays out again after an update; never waits for OCR |
| `app/Workspace.tsx`, `app/PageList.tsx`, `app/usePageImages.ts`, `app/Thumbnails.tsx` | The text sheet in place of page pictures; no Pages button |
| `app/download.ts`, `app/PickFiles.tsx`, `app/Explorer.tsx` | The `.txt` ending, type and words |
| Every sentence with a page or metadata: `app/ProjectView.tsx`, `app/PhaseBand.tsx`, `app/useFindings.ts`, `app/RunNotices.tsx`, `app/SearchBar.tsx`, `app/PlaceTicks.tsx`, `app/MergeCard.tsx`, `app/FoundValues.tsx`, `app/marks.ts`, `app/useCleanedView.ts`, `app/errors.ts` | The text's own words: "Reading the text", "Match 2 of 5", "A hidden value no longer matches the text. Mark it again." |

**After an update** that changes how text is read or laid out, the reader tag changes and every document is prepared again. For a
text, each mark's boxes are then worked out again from its offsets, for marks, visible places, the draft's start and a
version's marks. A PDF's marks keep their boxes, as its letters never move. If the offsets no longer read as the value, the
mark is lost and the user is asked to mark it again, as today.

**Widths.** The layout needs the width of each piece of text, and the core may not use browser code. A `TextRuler`, whose type
and font sizes live in `model`, is given by `host-browser` as the image codec is. It loads the font for the text's own
characters first: the app's font comes in two files, and ₹ is only in the second. Emoji and other scripts use the computer's
own fonts, so each piece is drawn at its stored box, whatever its width on this computer.

**Drawing.** `app/TextSheet.tsx` draws the text on canvases of at most 1,000 pixels' height, under today's marks, and only
those in or near the pane are there, so that scrolling meets no blank. A page picture can't be used: the app caps one at 50 million pixels (`app/pageGeometry.ts:11`), which would
blur a sheet of 60,000 points. The preview is the same view of the cleaned text, laid out in its turn. The find bar
searches the text that shows, since the original's words stand elsewhere.

**The model reads a text in parts.** The model worker reads any page in windows of up to 2,048 tokens
([model-stage.md](./model-stage.md)), some 5,000 characters. Before each it now tells how far it is and all it has found on the page,
by the same rules as its answer, which then takes the place of what was told. So the parts change nothing in what a run
finds. A text's review takes them as a PDF's takes its pages; a PDF's page is still taken whole. How much of a text was read
is kept with its hits (`parts`), for a run that was stopped or cut off. A text that is searched twice counts the parts of both
readings.

**Small additions to the core:** `TextEncoder`, and `ignoreBOM` for `TextDecoder`, in `engine/globals.ts`, so that a byte-order
mark is kept; and an optional `size` on `IncomingFile`, so that a large file is refused before it is read.

**No request is added.** Adding claims a document from the allowance, as any file does, and sends no text.

## 5. What is refused when it is added

| The text | The reason given |
| --- | --- |
| Over 300,000 characters (code points) | "Not added: this text has 312,480 characters, and the most is 300,000. Remove some, or add it in parts." |
| Not UTF-8, or it holds NUL characters | "Not added: this file is not plain text the app can read. Save it as UTF-8 and add it again." |
| Empty, or only spaces | "Not added: there is no text in it." |
| A `.txt` inside a folder | "Not added: text files in a folder are left out. Choose them by name." |

*   A file larger than 1.2 MB, the most that 300,000 characters can take, is refused before it is read whole. Its characters
    are not counted, so it says "this text is too long, and the most is 300,000 characters".
*   A file is a text by its `.txt` name alone, since browsers call many other files plain text.
*   NUL is refused because a UTF-16 file without its byte-order mark reads as valid UTF-8 with a NUL after each letter. Nothing in
    it would be found, and it would look clean.
*   Nothing refused uses a free document.

## 6. The project's type wins

A stand-in belongs to a value and its type. Today a value Auto finds gets the type Auto gives it, unless the same
document already marks it. So a number hidden as Tax ID in the client's PDF and found as a PAN in the email gets a
second stand-in, and nobody is asked.

**The change:** a found value takes, in this order:

1.  the type this document already gives it, or the user picked here;
2.  the type in `project.hidden`, if another document hides the value. That is the type of its last approval, as today;
3.  the type Auto gave it.

**Redacted is a type like any other.** A name hidden as Redacted in a PDF is `[REDACTED]` in the email too, whether Auto found
it or the gate asked, and Restore doesn't bring it back: someone who redacts a value doesn't want it restored (owner). The
list shows the type, and it can be changed there. Where Auto did not find that type itself, the row says "Type from another
document".

The rule goes into the resolver, where a row gets its type (`engine/model/resolver.ts`), and both that call it are given the
project's types: the open review and `settle`. Only the type shown changes; what decides whether a place is already
covered stays Auto's. **When `project.hidden` changes,** as when another document is approved, every open review is worked out
again and a kept preview it affects is dropped. Without this the list would show one type and the approval write another.

It covers values hidden by an approved document, as the gate does, and holds for PDFs and images too. Two gaps stayed until
slice 5 ([merge-across-files.md](./merge-across-files.md)): a name spelled another way is another value; and spellings that the user merged as one value in a PDF come apart in
the email when Auto finds them, since the gate brings the merge over only for places still readable.

## 7. The check on a written text

After writing, `check.ts` reads the output back and walks it beside the source. Outside the hidden ranges both must be
the same, and each range must hold exactly its stand-in or label. It warns and never refuses
([warn-never-refuse.md](./warn-never-refuse.md)).

| Code | When | The warning |
| --- | --- | --- |
| `check-failed`, as today | A hidden range doesn't hold what it should, or the check could not run | "Something you hid may still be in this text. Read it through before you use it." |
| `text-differs`, new | The text outside the hidden ranges changed | "Some text you did not hide has changed. Compare it with the original." |

If the stored page text no longer matches the source, nothing is written and the document is prepared again, as one with a
missing file is.

## 8. Tests

**The outside checker** refuses text files today. It learns a third kind of file and two checks, both leak checks:

*   **`text-exact`.** The entry lists each hidden range and its replacement, written by hand. The checker builds the
    expected file by itself and compares every byte. This proves that nothing hidden stayed and that nothing else
    changed.
*   **`text-absent`.** No value is in the output, after the checker's own folding of case, accents, invisible characters,
    spaces and `>` marks.

**A text entry** in `leak-vectors.json` can't say where a mark is in points, as a PDF's does. Its mark is
`{ "find": "Rajesh Sharma", "nth": 1 }`, and `more` takes the same form, each with its own `markType`. The ranges of `text-exact` are in UTF-8 bytes of the
source, given apart for Redact and for Pseudonymise, which drops signs at a value's ends. An entry with `"auto": true` marks nothing,
as Auto alone must find its values, and `labelled` gives Redact's file with labels on. Text entries are left out of
`redact-unchanged.spec.ts`, as `text-exact` covers every byte.

**Three sorts of fixture,** since one marked by hand passes even if the app would never have found the value:

| Sort | What it holds |
| --- | --- |
| Marked by hand | Blank lines and trailing spaces; CRLF with a byte-order mark; emoji before a value; both ways of writing "é"; tabs; part of a word; a value that is the whole text; one over a wrap; each row of section 3's table of overlaps; a stand-in before a digit, after a letter and beside another, each restored afterwards |
| Auto only | An email address and a PAN with a zero-width space inside; one with a soft hyphen; a value with only an invisible character between it and the next word |
| Spread only | A name marked once where it is plain, standing elsewhere with an invisible character inside, over a line break, over a quoted line, over a line quoted twice, and at the start of a quoted first line |

**Copy.** What it put on the clipboard is saved by the test and judged by the same two checks. The test doesn't grant the
permission to write the clipboard: with it, Chrome may no longer need a recent press, and the test would pass while users
fail. It holds the write of the pseudonymised file for longer than Chrome allows, and it makes Copy fail in two ways, each with
the raw email on the clipboard first.

**The size limit.** Two texts of exactly 300,000 characters, made by a script: one of many lines with planted values, and one
with no line end. Every planted value must be found and the output is judged by `text-exact`. Adding, searching, and approving
with Copy each have a time limit, set from the first run and written here: five seconds each, where the first run took 0.6, 0.4 and 0.8 on an
Apple M3 Pro, and approving took 1.5 with Copy. One character more, in a text with emoji, is refused.

**Browser tests, by slice,** are in section 9. One of them holds G4, and `network.spec.ts` gains a paste, to show that
no request carries it.

**Unit tests** only for `readSource` and `layOut`, whose cases are too many for the browser.

## 9. Order of work

Each slice is a pull request of its own, and leaves the app usable.

### Slice 1. The project's type wins

*   Section 6, for PDFs and images as they are today.
*   **Tests:** a number hidden as Tax ID in one PDF and found as a PAN in another is listed as Tax ID and written with
    the same stand-in; retyping it by hand holds, also after undo; a name hidden as Redacted elsewhere is Redacted here too; and
    approving the first PDF while the second is open for review, with its preview made, changes both list and preview.

### Slice 2. Groundwork, with no change for the user

*   `engine/text`, the new fields of `PageText`, the branch by kind, and the checker's text kind with its entries. `.txt` is
    still refused.
*   **Tests:** the unit tests of read, layout, write and check, the checker's own tests, and every PDF and image test as it is.
    The entries marked by hand and those only spread finds run on texts stored as a later build would leave them
    (`tests/e2e/text-documents.spec.ts`).

### Slice 3. `.txt` files from end to end

*   **First a prototype** of the text sheet, to try by hand.
*   The picker, dropping, the folder rule, the refusals, the sheet, Auto, the model's parts, marking, the preview, Approve,
    Download.
*   **Tests:** the whole leak suite, each text chosen in the picker; the size limit; a value of an approved PDF is asked about in the text; a second version;
    an update of the app that changes a width; each refusal; a Hindi name marked by hand; opening a text after a PDF, with no page or byte of the PDF
    in it; a folder with a PDF and a `notes.txt` adds the PDF only and counts one free document; and the model's names, listed
    part by part, and kept by Stop and by a reload.

### Slice 4. Paste and Copy

*   **First pictures** of every screen, which the owner chose from, and a trial of whether Chrome lets a slow copy through.
*   The dialog, Restore's new answer, Copy.
*   **Tests** (`tests/e2e/paste-copy.spec.ts`): G4 from end to end; each way a paste can be refused, with the text still in the
    box; a raw email in Restore; a project started with a paste; each row of Copy's table.
*   Before the merge, a real notice email with its details changed is pasted from Gmail.

### Slice 5. One value merge across files

*   A value of this file is merged with one of another file from the merge pill, and every merge holds for the stand-ins of
    the whole project. [merge-across-files.md](./merge-across-files.md) has the design, its tests and its decisions.
*   The owner dropped the question "Same person as Rajesh Sharma?" in every review on 1 January 2027. The app never joins names by
    itself.

## 10. Risks and what is accepted

| Risk | Answer |
| --- | --- |
| The clipboard holds the raw email until Copy succeeds | Copy's failure says so. The app can't clear the system's clipboard history |
| Chrome allows a copy only shortly after a press, and the pseudonymised file is made at its first request. It may also refuse once the user has gone to another window | Copy hands the browser a promise of the text within the press. Tried in Chrome 159 on 1 January 2027: a text that came 12 seconds after the press was copied, and so was one that came while another window was in front; `writeText` was refused in both |
| A number split over two lines is not found | Accepted (owner). The same as in a PDF; it can be marked by hand |
| The model takes minutes on a long text: some 4 seconds a part on an Apple M3 Pro, and 59 parts for a made-up text of 300,000 characters | It shows each part's names as it goes, and Stop keeps them (owner, 31 December 2026) |
| How well Hindi in a mixed email is searched has not been measured | The model finds names in it, as it did in the owner's try; what it misses is marked by hand. The text is kept as it came |
| A PDF that writes "é" as two characters doesn't match a text that writes it as one, so the name isn't asked about | Accepted here: it is so between two PDFs today, and closing it changes stored values |
| A project with text in it is called damaged by an earlier release, or in a tab left open since before the update | Accepted (owner) |
| An approved email makes other documents "to check" for its values | As for any document |
| The texts so far were made up | Slice 4 pastes a real one before its merge |

## 11. Decisions

**The owner's, on 30 December 2026**

| Decision |
| --- |
| Pasted text and `.txt` files are documents of a project. The stand-ins are the project's own |
| Each paste or file uses one free document |
| At most 300,000 characters; more is refused, never cut |
| Plain text only, inside an open project (a paste can start one since 1 January 2027); no `.md`, Word or email files; no editing |
| The same steps as a PDF; Copy only after Approve. A shorter route was turned down |
| One page, and no pages shown |
| No Hindi for now |
| Going back to an earlier release is not handled |
| Part of a word can be marked. Restore gives it back when a letter follows, since pull request 249 |
| Numbers are not joined over a line break |
| A value hidden as Redacted in one document is Redacted in the others too |

**The owner's, on 31 December 2026, after trying the prototype of slice 3**

| Decision |
| --- |
| The text shows in the app's own font. Pasted text is plain text only, with none of the font or format it was copied with |
| The model's names are listed part by part as it reads, with its progress |
| A quoted line that wraps goes on under its own text |
| Select text is not shown on a text, as it is the only tool |
| The preview may open some lines away from where the original stood |
| The preview's message counts values and places |
| No line that Hindi is not searched: the model finds names in it |

**The owner's, on 1 January 2027, from pictures of slice 4's screens**

| Decision |
| --- |
| "Paste text" is an icon beside "Add documents", with its name on hover |
| No line in the dialog says that a paste uses a free document |
| The dialog counts the characters against the limit, with an error icon over it, and no sentence |
| The dialog says nothing of a text that looks like an AI reply, and offers no Restore |
| Restore refuses a pasted text with no stand-ins in one sentence, with a "Paste text" button |
| Copy opens a menu of "Pseudonymised" and "Redacted" |
| While copying, "Don't paste yet." stands beside Download, so that nothing moves |
| A copy that fails is told in three sentences, as first written here |
| The approval of a later version is said as a PDF's is, with no word of copying again |
| A pasted text can start a project, the first one ever and later ones |
| The "New project" tile says "Drop or choose PDFs, images or text files" |

**Proposed here, for the owner to object to**

| Proposal | Instead of |
| --- | --- |
| One space is written between a stand-in and a digit, or a letter before it | Leaving them touching: nothing is added, but Restore can put in the wrong person |
| The paste dialog has a name field | The date and time alone: one field less, but emails can't be told apart |
| `.txt` files come before paste, since the tests of Windows line ends need a file | Paste first, tested on less |
| Merged spellings are carried over in the last slice | In slice 1, which would grow and wait for its design |
| A `.txt` can also start a new project from the projects page, since the same code adds files there | Text files in open projects only |
| The project's type wins in PDFs and images too | In text only, which would give one value two rules |
| A `.txt` in a folder is left out | Adding it, at a free document each |

**Earlier decisions this replaces.** Slice 4 edited the first two; the owner changes the third.

| Written before | Where |
| --- | --- |
| Text files and pasted text are not documents; a pseudonymised file's text can't be copied | [pseudonyms-and-restore.md](./pseudonyms-and-restore.md), Non-Goals and decision 63 |
| "Pasted text feeds restore and is never a document", and is not counted | [accounts-and-offline.md](./accounts-and-offline.md) |
| A separate allowance of 20,000 pasted characters | PRD ACC-10, HLD |

## 12. Alternatives

| Alternative | Why not |
| --- | --- |
| Wrap the text as a PDF, as an image is | Empty lines are dropped, lines reordered and emoji changed when it is read back, and stand-ins would be squeezed to fit a line |
| A viewer and marks of its own for text | Marking, merging and the list would be built twice |
| Swap only the values the project already knows, with no review | New names in the notice would stay readable |
| A "clean text" tab that keeps no document | The review is lost on reload, and hand marking has to be built again |
| "Copy text" on an approved PDF | Doesn't serve an email. Worth its own look for notices that come as PDFs |
