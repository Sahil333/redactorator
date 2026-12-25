# OCR and images

*   **Author:** Sahil Chaddha
*   **Status:** Built. M0 and slices S0 to S8 have merged, and S9 closes the
    phase with Appendix C, which says
    what each built, what it changed from this plan, and every measure the
    phase recorded. Revised on 14 December 2026 after each of two design
    reviews, and again after a re-check of the second. What changed is in
    Appendix B. Amended on 17 December 2026, after the author's test by
    hand: a selection on a scan is made by letter, on each letter's place as
    the reader found it (G15, T25, T26, T47; measured in Appendix D).
*   **Date:** 2026-12-13

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 1 (sections 1 and 9).** T40:
> removing a document no longer takes its id off the hidden values: the id stays in each value's
> list of the documents that hide it, so the value is still proposed to the other documents. T43
> stands: the same file added again takes its old id, which then comes off every value's list, so
> the document is asked about its own old values. T5 and T14: a document added, or joining after
> its reading, joins with no marks from the hidden values; it is searched for them and asked
> about each one, at the gate in its Marks panel. Approving a document marks no other document.

This is the design for phase 7 of the Implementation Plan
(`docs/Implementation-Plan.md`). It covers the whole phase in one document:
reading scanned PDFs, image files, files that arrive with another program's
text layer, stand-ins on scans, pictures inside pages of typed text, and
removing a document.

*   **Where it came from.** A brainstorm with two reviews of its own, an
    engine spike and nine write-path probes; then two design reviews of this
    document. The brainstorm's brief is the author's working file and is not
    part of the repository. "(brief 15)" in brackets is the number of a
    decision in that brief, given to show where a rule came from. Each rule is
    restated here, and where the two differ this document takes precedence.
*   **Numbers.** G1 to G32 are this design's goals and T1 to T47 its
    decisions. A bullet with no number states a fact, or what follows from a
    numbered decision. Earlier designs have their own numbers; they are
    written "phase 5 G4".
*   **Code.** Written against `main` at `087cf66`, which holds phase 8
    (`docs/designs/accounts-and-offline.md`).
*   **Measurements.** Every OCR number written before the slices is from the
    engine spike or the probes; Appendix C collects what the slices measured. The spike's report is `phase-7-research/engine-spike.md` on the
    branch `claude/awesome-jang-b7c44a` at commit `b80d1ba`. The probes'
    report, probes 1 to 9, is `phase-7-research/probes.md` on the branch
    `claude/nervous-swirles-dc2d4f` at commit `5f0861e`. All of it ran on one
    machine, an Apple M3 Pro with 18 GB. The spike and probes 7 to 9 used
    program-made scans of the synthetic forms phase 6 measured on: blank
    public forms that a program filled with made-up values. Probes 1 to 6
    used small files made for each probe. No real scan was measured. The
    model worker's 2.5 GB is phase 6's figure (`model-stage.md`).
*   **Where the data is.** Outside the repository, in the author's data
    folder (`~/redactorator-data/phase-7/`). No page of it enters the
    repository.
*   **Issue 6.**
    [GitHub issue 6](https://github.com/Sahil333/redactorator/issues/6),
    "Scanned PDFs with an OCR text layer: marks follow the invisible text".
*   **Earlier designs it rests on.** `docs/designs/pdf-leak-suite.md`
    (phase 3: how output is written and checked), `auto-mode.md` (phase 4),
    `pseudonyms-and-restore.md` (phase 5: stand-ins and restore),
    `model-stage.md` (phase 6: the model worker) and
    `accounts-and-offline.md` (phase 8: accounts, the count of documents,
    settings for each account, the service worker).

--------------------------------------------------------------------------------

## Overview

Redactorator takes PDFs only, and it can find, select and mark only the text a
PDF carries as text. A scanned page is a picture. The app shows it and the user
can draw a box on it, and nothing else works: Auto finds nothing, an approved
value does not spread to it, and no stand-in can be written.

Phase 7 adds OCR, which reads the words in a picture and says where each one
is, and it adds image files. A scanned PDF page, a picture inside a PDF page,
and a PNG, JPEG or WebP file then behave like any other document.

The OCR engine is PaddleOCR PP-OCRv5. It runs in the browser, in a worker, on
the runtime the app already ships. Its words are stored as a record and written
into the app's own working copy of the PDF as invisible text, so the rest of
the app reads them as it reads any text. A document that needs reading cannot
be worked on until OCR has finished with it, and adding files no longer locks
the project while that happens.

## Terms

Terms of the earlier phases, as this design uses them. The last column says
where each is defined.

| Term | Meaning | Defined in |
| :--- | :--- | :--- |
| Session | The part of the engine that holds one open project: its record, its queue of saves, and the commands the app can give it | `engine/core/session/README.md` |
| Gate | The Session's one check of whether a command may run now. It answers with a code when it may not | `engine/core/session/gate.ts` |
| Operation | A piece of work during which the gate refuses others. Today: adding, planning and confirming an approval, marking, writing a file, and updating (documents prepared again for a new build). This design adds joining. Removing a document is a command the gate refuses during an operation; it is not one itself | `engine/api/state.ts` |
| Preparation | What the PDF worker does to a file when it is added: it removes what is not visible, lists the kinds of thing it removed, and gives the working copy and its page text | `pdf-leak-suite.md`, part 3 |
| Working copy | The prepared copy of a document, which all code that reads page text reads. It holds every marked value until export | `engine/core/stored/README.md` |
| Reader tag, tag folder | A version name for how a build reads a PDF, today `pdf-3`. Each tag has its own folder with the project record, working copies and page texts. When the tag changes, the app makes them again from the originals | `engine/core/stored/README.md` |
| Approve, spread, hidden values | Approving a document marks its values in every other document where the same text is found; that is spread. The project record keeps the list of hidden values, each with the document whose approval added it. Adding a document spreads the list into it | `engine/model/spread.ts` |
| Auto | The search for personal data, in a pattern stage and a model stage. The model stage's worker holds about 2.5 GB | `auto-mode.md`, `model-stage.md` |
| Redact, Pseudonymise | The two modes of a cleaned file: a box over each value, or a stand-in in its place | `pseudonyms-and-restore.md` |
| Stand-in, restore, table of stand-ins | A made-up token such as `PERSON_1` written where a value was. Restore puts the real values back into an AI's reply from the project's table of stand-ins, which never loses a record | `pseudonyms-and-restore.md`, Technical Plan, section 3 |
| Writer, in-app check | The code that writes a cleaned file, and the check it runs on the result before giving it out. A failed check refused the file until 16 December 2026; since then the file is given out and the user is warned of what was found and where, and a rule can be switched back to refusing (warn-never-refuse.md). Where this design says the check refuses a file, read that it finds a failure of that code. Section 9 lists the check's rules | `engine/pdf/write/README.md`, `docs/designs/warn-never-refuse.md` |
| Half-degree rule | In Pseudonymise, the writer refused the file when a marked value's line is turned more than half a degree from a quarter turn, because no stand-in can be written there. Redact has no such rule. Slice S7 took it out: a run that cannot take a stand-in is skipped and the stand-in goes in the widest run that can; with none, the value is deleted with nothing in its place. On a tilted line of a scan a stand-in is written along the line (T27, T35) | phase 5 D21; `engine/pdf/write/redact.ts` |
| Outside checker | A separate program, `tests/oracle/`, that shares no code with the app and judges cleaned files in tests | `tests/oracle/README.md` |
| Leak fixture | A test file with one way data could stay in a cleaned file, and the checks the outside checker runs on its output | `tests/oracle/README.md` |
| Allowance, claim | A free account may add 10 documents, ever. When documents are written, the app sends their ids, and nothing else, to the server: that is the claim. The server counts each new id once, and grants an id it has counted before at no cost. The allowance is the number left, as the server last said | `accounts-and-offline.md`, section 8 |
| Account's folder | Each account has its own folder in the browser's storage. It holds the account's settings file and its projects | `accounts-and-offline.md` |

Terms this design adds:

| Term | Meaning |
| :--- | :--- |
| Scan | A page whose content is a picture, with or without text drawn with it |
| Picture | An image drawn on a page, or the whole of an image file |
| Visible letter | A letter a person sees on the page as it is drawn |
| Real text | Text a PDF carries whose letters are visible |
| Foreign layer | Text another program put on a page with a picture, whose letters are not visible, usually from that program's own OCR |
| Our layer | The invisible text this app writes over a picture from its own OCR |
| OCR character | A character of our layer, known as such from the stored words |
| Stored words | The record of what OCR read: each word's text and box, a file a page, with a stamp of the engine that read it |
| A reading | OCR's pass over one document's pictures, from add to join. In the code, `Reading` already names a document's stored text and images, so this design's code names use `ocr` |
| Still reading | A document whose reading has not ended. No work can be done on it |
| Joined | A document that takes part in the project's work. Its text does not change |
| Word box | The four-corner box OCR gives for a word. It may lean |
| Padded region | A word box grown by 25% of its height at each end and 10% above and below |
| Pixel-only region | An upright box in which the writer blanks picture pixels and removes no text |
| Value | A piece of personal data the user or Auto marks |
| Heavy worker | The OCR worker or the model worker |
| Recognition model | The second of PaddleOCR's two models. The detector finds lines of writing; the recognition model reads the letters in each |
| Fake engine | In browser tests, a replacement for the engine that returns the words a test gives it (T45) |

## The Problem

The users in view are accountants: US CPAs and Indian CAs. Their files include
flatbed scans, phone photos of forms, and typed PDFs with a scanned page or a
pasted picture inside. Four things fail on those files today.

**A scanned page cannot be searched or selected.** The app's only tool on a
picture is a hand-drawn box. Auto's pattern and model stages read stored page
text, and a scan has none. A value approved in one document spreads by its
text, so it never reaches a scan. The user has to find and box every value on
every scanned page by eye.

**A scan that already has a text layer is cleaned wrongly.** Some scanners and
PDF tools put invisible text over the picture. The app treats that text as the
page's text. Its letters do not sit on the printed letters, so a mark's box can
miss part of a word, and the cleaned file can still show part of it. No check
sees this (GitHub issue 6). Phase 3 left it to this phase.

**Image files are refused.** The app refuses anything that is not a PDF. The
PRD asks for image in, image out.

**The writer refuses what a scan needs.** The writer and its checks were built
for typed, level text, and MuPDF removes text and pixels by upright
rectangles. The probes measured what happens with OCR's words in place and no
other change. A Redact is refused for 9.5% of values on pages tilted 2
degrees and for 30% at 5 degrees, because the upright rectangle takes or
touches a neighbour's letters. A Pseudonymise is refused for 88% to 99% of
values on the three tilted sets the probes used (2 degrees, 5 degrees, and
imitated phone photos), by the half-degree rule. One refused value refuses
the file.

Two more things have to change for OCR to fit:

*   **Adding files is one batch that locks the project.** Today that takes
    seconds. Reading a 20-page scan takes about a minute and a 100-page scan
    about five, at the 3.2 seconds a page the spike measured.
*   **A document cannot be removed from a project.** When a reading fails, the
    user has no way to take the file out and add it again.

## Goals

### Reading

*   **G1. A scanned PDF page is read.** OCR reads printed Latin text on it into
    words, each with its text and its box.
*   **G2. What is read is decided from what the file contains**, with no
    model (brief 5). OCR reads each picture a page draws that is big enough to
    hold a line of writing, from the picture's own pixels (T8, T9). A page
    that draws no such picture is not read, and behaves as today.
*   **G3. The engine is PaddleOCR PP-OCRv5**, its mobile detector and its
    Latin recognition model (brief 1). It runs on WebAssembly only (brief 4),
    in a worker, on the ONNX Runtime Web build the app already ships. Its
    files are the app's own files. OCR makes no request to any other address.
*   **G4. Pictures inside a page of real text are read too** (brief 5): a
    pasted ID card, a screenshot, a scanned signature block. Real text is not
    read a second time.

### A document's reading

*   **G5. A reading never locks the project** (brief 7). Adding files locks
    it only while they are prepared. The target is seconds, as today. The two
    steps this design adds to preparation were measured in slices S6 and S8
    and again after pull request 164 (Q5, Q6; Appendix C): seconds, but for a
    long scan whose foreign layer is drawn under its picture, 40.3 s for
    100 pages in S6 and about 46 to 50 s in pull request 164's runs, and an
    image file of 40 megapixels, 8.4 to 8.9 seconds.
*   **G6. A document is either still reading or joined** (brief 6, 7). A
    document that needs no reading is joined at once. A still-reading document
    cannot be opened for marking, marked, approved, run through Auto or
    downloaded, and it takes no part in the approval, spread, Auto or export
    of other documents.
*   **G7. The documents list shows that a document is being read**, with how
    far it has got, in the way it shows "Auto is running" and "Findings to
    review" today (brief 8).
*   **G8. The user chooses what is read next.** Clicking a waiting document
    moves it to the front (brief 9).
*   **G9. A document becomes joined in one short step when its reading has
    ended.** The project's hidden values, as they are at that moment, are
    spread into the pages that were read (brief 7, 10). After that its text
    never changes (brief 6).
*   **G10. A reading that fails still leaves the document usable** (brief
    10). A document OCR could not read, or with pages it could not read,
    still becomes joined. Those pages take hand-drawn boxes, as a scan does
    today. The user is told which pages were not read, and "found nothing" is
    not shown bare for such a document. Single words and regions get no flag.
*   **G11. A reload in the middle of a reading loses no finished page.** The
    reading picks up at the first page with no outcome; the page that was
    being read is read again (brief 12, T15).
*   **G12. Only one heavy worker is alive at a time, and Auto's model stage
    goes first** (brief 11). When a run of Auto reaches its model stage, the
    reading stops at the end of its page and its worker is ended, the model
    runs, and the reading then picks up again. Approval, export and the
    pattern stage do not stop a reading.

### Words and text

*   **G13. What OCR read is stored as a record** (brief 12): each word's text
    and box, a file a page, with a stamp of the engine and its settings,
    outside the folder the app rebuilds. The app never reads a joined
    document again; the user removes it and adds the file again (T20). When
    the working copy is rebuilt, our layer is made again from the record.
*   **G14. OCR's words are in the working copy as invisible text**, one text
    object per word, each at its own word box (brief 12, 14). Selection, Auto's
    two stages and spread then read them as they read any text.
*   **G15. On a picture the user selects letters, as on typed text**, takes
    a whole word with a double click, or draws a box (brief 13; changed by
    the author on 17 December 2026 from "selects whole words": T25, T47).

### Deleting on a picture

*   **G16. A deletion blanks the padded region** (brief 14). The value's
    text is removed by its own letters' areas, and every picture pixel in the
    padded region is blank. Where OCR placed a word badly, some of its ink can
    lie outside the region and stay: with the chosen padding, on 1% to 3% of
    values in the spike.
*   **G17. The areas follow a leaning word** (brief 15): one small area per
    letter for the text, and the padded region cut into short slices along the
    line for the pixels. In Redact one leaning black box is drawn over each
    word of the value (slice S2).
*   **G18. A cleaned file of a scan is not refused because the page is tilted
    or its lines are set close** (brief 15). For OCR characters the
    half-degree rule is lifted, and a neighbour's OCR character that is lost
    with a value, or lies partly under a drawn box, is no reason to refuse
    (T27). A letter of the marked value itself, and every visible letter, is
    judged as strictly as today. The app knows its own letters from the
    stored words, never from where a letter lies. (From 16 December 2026 a
    failure of the check gives the file out with a warning rather than
    refusing it: warn-never-refuse.md. What is judged is unchanged.)
*   **G19. Every change to how output is written has a leak fixture the
    outside checker judges.** For a picture the checker gets two kinds of
    region, what must be blank (the value's true ink) and what may be blank
    (the blanked region), in a list, and passes when at most 5% of a value's
    true ink is left.

### Files that arrive with a text layer

*   **G20. A page with a foreign layer over a picture always uses our
    reading** (brief 17). The foreign layer is recognised and deleted from
    the working copy, whether OCR is on or off. With OCR on, ours is written.
    No setting chooses between them in this phase.
*   **G21. A cleaned file carries a text layer when, and only when, the
    original had a foreign layer and our reading gave words** (brief 18). The
    layer it carries is ours, without the marked words. A scan that arrived
    with no layer leaves with none, and so does one that had a layer and was
    not read.

### Image files

*   **G22. PNG, JPEG and WebP files are documents like any other** (brief 19):
    marks, Auto, approval, spread, stand-ins.
*   **G23. An image file leaves as an image**: the same format, the same pixel
    size, upright as Chrome shows it (Chrome applies a JPEG's or PNG's
    orientation tag and not a WebP's, which leaves as stored; slice S8), and with none of the input's metadata. It
    holds no EXIF, XMP, colour profile, comment or thumbnail, and nothing
    after its end marker. What the encoder itself writes stays (T39).
*   **G24. Each way an image file can carry data besides its pixels has a leak
    fixture**, and the outside checker reads image files to judge them.

### Stand-ins

*   **G25. Pseudonymise and restore work on scanned pages and image files**
    (brief 20). A stand-in is written along its line, leaning with it.
*   **G26. A Pseudonymise is not refused by the stand-in's own check where a
    Redact of the same marks would be written** (brief 20). A stand-in that
    does not show or does not read back is left as written, on typed PDFs as
    on pictures, with no notice (T35). A file is still refused when a letter
    is left in a stand-in's box or on its line, or a visible letter is lost,
    as a Redact is. T35 lists two refusals that Pseudonymise alone keeps.
    (From 16 December 2026 each of those is a warning, and the file is given
    out: warn-never-refuse.md.)

### Removing a document

*   **G27. The user can remove a document from a project** (brief 21), joined
    or still reading, so that a file whose reading failed can be added again.
*   **G28. The same file, removed and added again, is not a new document for
    phase 8's count** (brief 21), also when the account has no free document
    left. Nothing new leaves the browser to tell (T43).

### Proof and measures

*   **G29. The network test still sees only the app's own address and the
    phase 6 model's pieces.**
*   **G30. Recorded, not gated:** recall of Auto on the scanned forms against
    the same forms as typed PDFs; seconds a page, with four threads and with
    two; peak memory; the wait for a document with one small picture; and the
    share of values refused in each mode on the probes' four sets (level,
    tilted 2 degrees, tilted 5 degrees, and imitated phone photos). Appendix C
    gives every one of them, with where and on what it was measured.
    *   **The shares refused (author, 16 December 2026),** by `pnpm parity`
        on the pages probes 8 and 9 ran (681, 681, 681 and 678 values on 67,
        67, 67 and 66 pages of 38 documents a set), in documents refused,
        level / 2° / 5° / phone. Redact refused none, each value alone or a
        page's values at once, before and after.

        | Pseudonymise | Each value alone | A page's values at once |
        | --- | --- | --- |
        | After slice S7 | 5.3% / 15.8% / 23.7% / 21.1% (2, 8, 11, 12 values) | 7.9% / 18.4% / 34.2% / 34.2% |
        | With "no letter left" widened and "other ink" out (T35) | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

        A page's values at once joins runs of different values with only
        white space between them, which the app keeps as two marks.

### Other documents

*   **G31. The live PRD, HLD and Implementation Plan are not edited here.**
    Appendix A lists the changes this design asks their owner to make.

### The setting

*   **G32. One setting turns OCR on or off** (the author, in review). It is
    on by default. With it off, files join unread, and their pictures take
    hand-drawn boxes as today. T7 lists what the setting does not turn off.

## Non-Goals

*   **Handwriting.** No separate recognition model for it. The app shows what
    PaddleOCR reads of it, 36% of block-letter words and 47% of cursive words
    in the spike, with no promise (brief 2).
*   **Scripts other than Latin** (brief 3).
*   **A setting to keep a foreign layer's text.** It moves to a later phase
    (brief 17).
*   **Merging two text layers word by word.**
*   **WebGPU for OCR** (brief 4).
*   **Flags on single words or regions OCR read with low confidence.**
*   **Matching a misread value to its correct spelling** (brief 16). Spread and
    "mark every repeat" match exact text. The spike measured that 48.1% of
    repeated values are read the same way twice.
*   **Looking for writing drawn as shapes on a typed page** (brief 5). A box
    over part of a drawing leaves the drawing in the file (a warning since
    16 December 2026, a refusal before), so such text could not be removed if
    it were found.
*   **Reading a document, or a failed page, again in place** (brief 10). The
    user removes the document and adds the file again (T20, A52).
*   **A notice for stand-ins that did not pass their check** (brief 20).
*   **A redaction box in place of a stand-in that could not be checked**
    (brief 20).
*   **Telling a logo from other pictures.** A typed PDF with a logo waits to
    be read, as any file with a picture does.
*   **Ordering the reading queue by anything but the order of adding** (A53).
    "Read next" is the user's way to change it.
*   **Deleting stand-ins when a document is removed.** The table of stand-ins
    never loses a record.
*   **Clearing a removed document out of older builds' tag folders** (T40).
*   **Levelling a tilted page** by turning how its picture is drawn (probe 8).
*   **TIFF and HEIC files.** The app cannot write either, so the same format
    could not come out.
*   **Viewing a document while it is still being read** (T4).
*   **Reading a scan stored as strips from the page as drawn.** Each strip is
    read on its own (T8).
*   **Limits on a cleaned file's size, or on the pictures in one document.**
    They are measured first (Q6, Q7).
*   **Real documents in the repository.**

## Open Questions

*   **Q1. The memory of MuPDF and the engine in one worker** (T37).
    **Answered by M0:** the tab peaks at 2.73 GB reading pictures 3,300
    pixels square, against 2.36 GB without MuPDF in the spike, on its own
    pages (2.47 GB without MuPDF at 3,300 square, M0). The author accepted it on
    15 December 2026, so T42's limits stand. In the whole app, with the PDF
    worker holding the file, slice S5 measured 2.96 GB and 3.65 GB at the
    tab's peak (Appendix C), which the author found acceptable for now on
    15 December 2026.
*   **Q2. Single digits and letters in comb boxes.** PaddleOCR leaves some
    unread or gives them a box far smaller than the digit, at any padding. Tax
    forms are full of them. No answer was found; the user boxes them by hand.
    **Still open:** it is closed only by a later phase.
*   **Q3. Whether MuPDF reads back a layer written in a font that draws
    nothing** (T22). **Answered by M0: yes,** with T22's first construction
    and a `CIDToGIDMap` stream; slice S1's `layer.test.ts` asserts it.
*   **Q4. What reading strip by strip costs** (T8). **Answered by S9**, with
    the real engine on `fixtures/ocr-strips.pdf` (one page of 22 lines,
    122 words, stored as four pictures, the second edge through a line's small
    letters) against the same page as one picture. Strips: 119 words read,
    3 read wrongly, none lost; one picture: 122 read. The three are the words
    of the line the edge cuts that the lower strip read: "Insurance" as
    "insurance", "HQ-77310-B" as "HQ-773" and "10-B", "renewed" as "rerewed",
    with a ")" read from the upper strip. The fourth word, "policy", was read
    right. All four boxes start at the edge, rows 640 to 668, where those
    words' ink runs from row 630 to 655, so a mark on one of them would blank
    its padded region from about row 637 and leave the tops of its letters. The other two edges lie between lines, and no word
    near them was read differently. Appendix C gives where it was measured.
*   **Q5. What recognising a foreign layer adds to the time of an add** (T30).
    **Answered by S6 and pull request 164.** Measured in slice S6, in Node on an M3 Pro with the worker's MuPDF build;
    pages 612 by 792 points, each a 2550 by 3300 grey JPEG with 50 lines of
    10 words:
    *   A typed form over a background picture, one page: 170 to 290 ms with
        no layer, 310 to 435 ms with a render-mode-3 layer.
    *   A 100-page scan with no layer: 1.2 to 2.1 s.
    *   A 100-page scan with a render-mode-3 layer: 11.9 to 18.2 s, almost all
        of it "no picture pixel changed" decoding every picture twice.
    *   A 100-page scan whose layer is drawn under the picture: 40.3 s, about
        32 s of it the four drawings. Run after the other cases in one
        process, MuPDF's heap ran out once and the file was refused.
    *   **After a crossed letter was judged by its own line** (T30, 19
        December 2026), in Node on the same machine, the two trees one after
        the other while other work ran on it: a 10-page scan whose layer of 50
        lines, 12-point type 13 points apart, is drawn under a 2550 by 3300
        picture, so that every letter is crossed: 9.6 to 10.3 s against 7.9
        to 11.6 s before, at a load average of about 13 (a third run before
        took 23 s as the load rose to 50). Its two sets of lines are eight
        drawings a page against four. The public report of 122 pages (103
        crossed letters on 6 pages) took 13 to 25 s, which the load did not
        let us compare with before, when it was refused at the last check.
    *   **After the picture check moved to the passes** (T31; follow-up to
        S6, 15 December 2026), measured again on the same machine, before and
        after the change, side by side: on the 100-page scan with a
        render-mode-3 layer, the picture work fell from 3.3 to 5.2 s and 200
        decodes to 0.37 to 0.54 s and none; preparation took 3.7 to 4.8 s
        against 4.1 to 7.0 s before, the rest being the letters read and
        compared and the passes. The typed form with a layer: 465 to 500 ms
        against 667 to 693 ms. Files with no layer are unchanged. The scan
        whose layer is drawn under the picture took about 46 s against 50 s:
        still the four drawings. MuPDF's heap did not run out in any run,
        before or after, nor grow faster over eight preparations in one
        process.
*   **Q6. How long a large image file holds the add's lock, and what it needs
    in memory** (T38). Probe 5 measured 10 to 35 seconds and 1.5 to 1.7 GB
    for a 48-megapixel picture, in Node. Measured in a Chrome worker in slice
    S8, and the limit of 40 million pixels is set from it. **Answered by S8**
    (Chrome 159, headless, Apple M-series, made-up photo-like JPEGs of 4.4,
    8.8 and 14.6 MB): the add takes 2.8, 5.3 and 8.4 to 8.9 seconds for 12,
    24 and 40 megapixels, the lock held throughout; the renderer processes,
    page and workers together, peak at 0.97, 1.59 and 1.8 to 2.1 GB against
    0.37 GB idle. A 48-megapixel file is refused in 0.3 seconds. The author
    kept the limit on 16 December 2026.
*   **Q7. How large a cleaned scan is, and what writing it needs in memory,
    now that blanking a picture is routine** (T26). In probe 5 a 16 MB JPEG
    became a 120 MB PDF. Measured in slice S2 on a 100-page scan with one
    mark a page. A limit is designed only if the numbers call for one.
    **Answered by S2** (Node, M3 Pro, 100 grey JPEG pages of 2,550 by 3,300
    pixels): the working copy of 60.9 MB is written as 68.3 MB in 24 to 28 s,
    MuPDF's heap rising from 81 MB to a peak of 1.26 GB of its 2 GB ceiling.
    No limit was designed.
*   **Q8. How long the layer step takes on a 100-page scan** (T13). Measured
    in slice S1. **Answered by S1** (Node, M3 Pro, a 127 MB scan of
    30,000 words at 2 degrees): 4.2 to 4.6 s a step (5 runs; one 6.5 s), and
    9.4 to 10.5 s when one
    word a page fails its read-back and the layer is written twice.
*   **Q9. Whether a browser test can replace the engine's file as the OCR
    worker loads it** (T45). Proved first in slice S1. If it cannot, T45's
    fallback is used. **Answered by S1: it can.** The worker imports the
    engine with a dynamic `import()`, the build emits it as a file of its own,
    and a test serves the fake in its place; no fallback and no test path in
    shipped code.
*   **Q10. How our layer is taken out of a page that MuPDF's redaction has
    rewritten, with the stand-ins left in** (T34). **Answered by S2: the
    third way,** a second pass that takes only text not drawn, one area a
    character of our layer. The first two lose the stand-in: patch 0006 writes
    it inside the text object of the character it replaces, so inside the
    named mark, or inside the copy of the layer's form that redaction makes.
    `engine/pdf/mupdfFacts.test.ts`, section 7, asserts all three.

## Critical User Journeys (CUJs)

### CUJ 1: Adding a scanned PDF

*Goals: G1, G2, G5, G6, G7, G9.*

*   **Given**: a project with two joined documents. The user has approved a
    name in one of them.
*   **When**: the user adds a 20-page scanned PDF.
*   **Then**: the file shows in the documents list at once, marked as being
    read, with its progress. It cannot be opened for marking. After about a
    minute it becomes joined. The approved name is marked on every page where
    OCR read it. The document shows as In review with those marks shown as
    new, as a document does today when values spread into it at add.

### CUJ 2: Working while a scan is read

*Goals: G5, G6, G8.*

*   **Given**: three scans were added and the first is being read.
*   **When**: the user opens a joined document, marks a value by hand and
    approves it. Then the user clicks the third scan in the list.
*   **Then**: the mark and the approval are not refused and do not wait for
    the reading. The third scan is read next, after the page in hand. When
    each scan joins, it gets the approved value as it stands then.

### CUJ 3: A typed PDF with no pictures

*Goals: G2, G6.*

*   **Given**: any project.
*   **When**: the user adds a typed PDF that holds no picture.
*   **Then**: it is joined at once, as today. OCR does not run.

### CUJ 4: Selecting and redacting on a scan

*Goals: G14, G15, G16, G17, G18.*

*   **Given**: a joined scan whose lines lean by 2 degrees.
*   **When**: the user drags across a name, approves, and downloads the
    cleaned file in Redact.
*   **Then**: the selection takes the letters dragged over, from the name's
    first letter to its last (T25). The file is written, not refused. One black box leans with each word of the name. Under and around it, the
    picture's pixels are blank over the padded region, and the name's text is
    gone from the file. Ink of the name that OCR placed outside the region,
    if any, stays. The words on the lines above and below are printed as
    before.

### CUJ 5: Auto on a scan

*Goals: G12, G14.*

*   **Given**: a joined scan of a tax form, with "patterns and the model"
    chosen, while another scan is still being read.
*   **When**: the user presses Auto.
*   **Then**: the reading of the other scan stops at the end of its page. The
    pattern stage and the model stage run on the scan's stored text and offer
    their findings as on a typed PDF. When the run ends, the reading of the
    other scan picks up where it stopped.

### CUJ 6: A page OCR could not read

*Goals: G10.*

*   **Given**: a 10-page scan on which OCR fails on pages 4 and 5.
*   **When**: its reading ends.
*   **Then**: the document becomes joined. The user is told that pages 4 and 5
    were not read. On those pages the user can draw boxes by hand. On the
    other pages everything works. When Auto finishes on this document, the
    same sentence is shown with its result (section 16).

### CUJ 7: A document OCR could not read at all

*Goals: G10, G27.*

*   **Given**: a scan on which OCR fails on every page.
*   **When**: its reading ends.
*   **Then**: the document becomes joined with every page named as not read.
    The user can box by hand, or remove the document and add the file again.

### CUJ 8: A reload during a reading

*Goals: G11, G13.*

*   **Given**: a 100-page scan with 40 pages read and page 41 being read.
*   **When**: the user reloads the page and opens the project.
*   **Then**: the scan shows as being read, at page 41. The first 40 pages are
    not read again. Page 41 is read again.

### CUJ 9: A scan that came with a text layer

*Goals: G20, G21.*

*   **Given**: a scan with another program's invisible text over it, whose
    letters sit a little off the printed letters.
*   **When**: the user adds it, marks a name and downloads the cleaned file.
*   **Then**: the marks rest on our reading. The padded region around the
    name is blank in the picture, sized from our reading and not from the
    other program's letters. The cleaned file carries a text layer, which is
    ours, without the name. The other program's text is nowhere in the file.

### CUJ 10: A scan that came with no text layer

*Goals: G21.*

*   **Given**: a scan with no text over it.
*   **When**: the user downloads its cleaned file, with or without marks.
*   **Then**: the cleaned file has no text layer.

### CUJ 11: An image file

*Goals: G22, G23, G24.*

*   **Given**: a phone photo of a form as a JPEG, taken sideways, with
    location data in its metadata.
*   **When**: the user adds it, runs Auto, approves and downloads.
*   **Then**: it is read and shown upright. The download is a JPEG of the same
    pixel size, upright. The padded region around each marked value is blank;
    ink of a value that OCR placed outside its region, if any, stays. The
    file holds no location data, no thumbnail and nothing after the image's
    end.

### CUJ 12: A picture inside a typed page

*Goals: G4.*

*   **Given**: a typed letter with a photo of an ID card pasted into it.
*   **When**: the user adds it and runs Auto.
*   **Then**: the words on the ID card are found and can be selected. The typed
    sentences are found once, not twice.

### CUJ 13: Pseudonymise and restore on a scan

*Goals: G25, G26.*

*   **Given**: a joined scan with leaning lines, in Pseudonymise.
*   **When**: the user marks a name, downloads the cleaned file, gives it to an
    AI, and pastes the AI's reply into Restore.
*   **Then**: the padded region around the name is blank and a stand-in is
    written along the line in its place. Ink of the name that OCR placed
    outside the region, if any, stays. The file is not refused because the
    stand-in does not show or read back. The reply comes back with the name
    restored.

### CUJ 14: Removing a document and adding it again

*Goals: G27, G28.*

*   **Given**: a joined document whose reading failed on some pages, on a
    free account with no free document left. A name was approved in it.
*   **When**: the user removes it, confirms, and adds the same file again.
*   **Then**: the document, its marks, its stored words and its working copy
    are gone. The table of stand-ins, the project's list of hidden values and
    the file's fingerprint stay (T40, T43). The file is taken, under the id
    it had, and read afresh; the account's count does not change. When it
    joins, the name is marked where the new reading finds the same text.

### CUJ 15: A project made from files

*Goals: G5, G6, G7.*

*   **Given**: the home screen.
*   **When**: the user makes a project from a folder that holds typed PDFs and
    scans.
*   **Then**: once the files are prepared, as today, the project opens. The
    typed PDFs with no picture are joined, and the other files are marked as
    being read or waiting. The user starts work on the joined ones.

### CUJ 16: A name on a turned line of typed text

*Goals: G26.*

*   **Given**: a typed PDF with a line turned by 5 degrees, a name on it and
    a word close beside the name, in Pseudonymise.
*   **When**: the user marks the name and downloads the cleaned file.
*   **Then**: the file is written. The name is gone and the word beside it is
    printed as before. No stand-in can be written on that line, so nothing
    is written in the name's place.
*   **In Redact (author, 15 December 2026)**: the file is written with one box
    over the name that leans with the line, and the word beside it printed as
    before. At 30 degrees the letters' areas still take letters beside the
    name: the check finds `extra-text-removed` in both modes, and since
    16 December 2026 the file is given out with that warning
    (warn-never-refuse.md; the leak entry `pseudonym-refused-turned-30-dorothea`).

### CUJ 17: OCR turned off

*Goals: G32, G20.*

*   **Given**: the setting "Read scanned pages and pictures" is off.
*   **When**: the user adds a scan that came with another program's text
    layer.
*   **Then**: the scan joins at once. It has no text: the other program's
    layer was deleted and nothing was read. The user draws boxes by hand.

### CUJ 18: Reading cannot start

*Goals: G10.*

*   **Given**: a machine on which the OCR engine cannot be loaded.
*   **When**: the user adds a scan.
*   **Then**: the scan shows as "Not read yet". The user is told that reading
    could not start, and can try again or turn the setting off, after which
    the scan joins unread.

### CUJ 19: A page that ends the tab

*Goals: G10, G11.*

*   **Given**: a scan whose page 7 makes the tab run out of memory each time
    it is read.
*   **When**: the user opens the project again after each crash.
*   **Then**: on the first opening, page 7 is read once more, and the tab
    crashes again. On the second, page 7 is named as not read and the scan
    shows as "Not read yet" with "Try again". Reading goes on from page 8
    only when the user asks.

## Technical Plan (Architecture)

T1 to T47 are this design's decisions. Each carries one of two labels.
**(author)** means the author chose it, among options put to them, in the
brainstorm, in drafting or in a review. **(drafted)** means the drafting
session wrote it and the author approved it with its section; the author may
change it. T41 to T46 were numbered in the second review; each sits in the
section it belongs to, so the numbers are not in order everywhere.

This plan is written against `main` at `087cf66`, which holds phase 8
(accounts, counting, the service worker). Section 17 says where the two meet.

### 1. The shape of the change

```text
 add files                                      the app (page)
     |                                               |
     v                                               v
 +--------+  prepare     +------------+        +--------------+
 | intake |------------->| PDF worker |<------>|   Session    |
 | (core) |  lists the   | (MuPDF)    | open,  | gate, record,|
 +--------+  pictures,   +------------+ draw,  | save queue   |
     |       deletes a                  apply  +--------------+
     |       foreign layer                       |    ^
     | write, then claim (phase 8)        a page,|    | words; then the
     v                                  the layer|    | new working copy
 project record: each kept document              v    |
 joined, or `ocr: "pending"` when it        +--------------+  never alive
 has pictures and OCR is on                 |  OCR worker  |  together
                                            |  MuPDF + the |<-----------> model worker
                                            |  engine      |              (phase 6)
                                            +--------------+

 The Session, and only the Session, writes what a reading gives:

   .localguard/ocr/<documentId>/<page>.json    the stored words, a file a page
   .localguard/<tag>/working, text             the working copy with our layer

 Then the join, an operation of its own: spread, and the state "joined".
```

New: an OCR worker; a setting that turns OCR on or off; a per-document reading
state with a queue; the stored words; removing a document; image files.

Changed:

*   preparation: it lists pictures and deletes a foreign layer;
*   the gate: the operation `joining` and the code `still-reading`;
*   phase 8's intake: a file the project has held uses none of the allowance;
*   the write path and its check: pictures, and the stand-in check on typed
    PDFs too (T28, T35);
*   the outside checker;
*   the documents list.

### 2. Where a still-reading document is kept

*   **T1 (author).** A document is written into the project's documents list
    when it is added, with a state that says it is still being read.
*   **T2 (drafted).** The state is one optional field on the document in the
    project record, `ocr: "pending"`. A document without it is joined. How
    far a reading has got is read from the stored words (section 7).
*   **T3 (drafted).** Code reaches the documents list through three functions
    only: `joined(project)`, `pending(project)` and `everyDocument(project)`.
    The places that change:

    | Place | With this design |
    | :--- | :--- |
    | The gate | refuses its commands `add`, `mark`, `history`, `open`, `apply`, `approve`, `run` and the findings commands on a still-reading document, with `still-reading`. Its check that a document exists uses every document |
    | Approval's plan and its spread | joined documents only |
    | Reading stored texts, and the update that prepares documents again | joined documents; a still-reading one is prepared again and its reading starts again at step 1 (T16) |
    | Stand-ins, restore, labelling, the selectors | joined documents only, each named in the plan |
    | Removal, "read next", the record's parser, the store, the saver | every document |
    | The documents list on screen | every document; a still-reading one has a row of its own (section 16) |
    | Phase 8's count | unchanged: a document is counted when it is written (section 17) |

    The typecheck does not enforce the rule. A unit test fails when any file
    but `engine/model/project.ts` reads `project.documents`. It has no
    exceptions: code that needs every document asks for `everyDocument`.
*   **T4 (drafted).** A still-reading document cannot be viewed. One rule
    keeps it out of everything until its text is final, and a tab opened on
    it would have to load again when the join replaces its working copy.

### 3. Adding files

*   **T5 (drafted; changed in review).** Adding stays the batch phase 8 built:
    intake within the allowance, preparation, the search for hidden values,
    then "write, then claim". Its lock lasts as long as preparing the files
    takes, and never as long as a reading.
    *   A kept document with nothing to read joins in that step, with the
        project's hidden values spread into it, as today.
    *   A kept document with pictures to read, when OCR is on, is written with
        `ocr: "pending"`, with no spread, and goes into the queue.
    *   Making a project from files is unchanged from phase 8: the project is
        made from the kept documents, and none kept makes no project.
    *   Two steps this design adds run inside the lock: recognising a
        foreign layer (T30, Q5) and wrapping an image file (T38, Q6). Slices
        S6 and S8 measured them (G5).

### 4. The setting

*   **T6 (author).** One setting, `ocr`, `"on"` or `"off"`, kept in the
    account's settings file with Auto's setting, and shown in the Settings
    panel as "Read scanned pages and pictures". It is on by default. It
    belongs to the account, not to a project.
    *   **Off:** a file with pictures joins at once and unread. Its pictures
        take hand-drawn boxes, as today. A foreign layer is still deleted
        (T30), so such a scan has no text.
    *   **Off, for a document already read:** its stored words stay. When its
        working copy is made again, the layer step still runs (T19). That
        starts the OCR worker, without the engine.
    *   **Turned on later:** nothing already joined is read. The user removes
        a document and adds the file again.
    *   **Turned off during a reading:** the queue checks the setting before
        each page and when the setting changes. The page in hand finishes.
        The document being read goes to its layer step with its unread pages
        recorded as `none`. Documents still waiting, or stopped, join unread,
        their pages recorded as `none`.
*   **T7 (drafted).** The browser tests' helper that opens the app writes the
    setting off unless a test asks for it on, as it does for Auto's model. So
    reading does not change existing tests. The setting does not turn off the
    following, and each changes the tests its slice lists:
    *   **Deleting a foreign layer** (T30, slice S6). Four leak entries of
        phase 5 and one of its browser tests mark hidden text over a scan.
        That text is deleted from S6 on, so they become S6's foreign-layer
        fixtures, run with OCR on against our layer.
    *   **The stand-in check and turned typed lines** (T28, T35, slice S7).
        Tests that expect a refusal for a stand-in that does not show or read
        back expect a written file.
    *   **Image files** (slice S8) and **removing a document** (slice S4).

### 5. Which pictures are read

*   **T8 (author).** OCR reads each picture's own pixels. It does not read a
    drawing of the page.
*   **T9 (drafted).** Preparation lists, for each page, the pictures to read:
    where each is drawn, its size in pixels, how it is turned, and a key
    that is the same wherever one picture object is drawn. A picture is
    listed when it is drawn at least 18 points high and wide and is at least
    32 pixels on its shorter side. Both numbers are starting values. The rule
    is applied in the PDF worker, when the file is prepared, and the list is
    stored with the page text. A page with no such picture has nothing to
    read.
*   **T10 (drafted).** Before a picture is read it is turned to the quarter
    turn at which the page draws it, and un-mirrored. Words go back to the
    page through the picture's placement.
*   **T11 (drafted).** A picture drawn on several pages is read once per
    document, by its key.
*   **What follows:**
    *   **A typed PDF with any such picture waits in the queue, a logo
        included (author).** The app cannot tell a logo from an ID card
        without reading it. The wait for one small picture is recorded in
        slice S5 (G30): 0.81 s from add to join for a typed letter whose only
        picture is a logo of 240 by 80 pixels, against 0.09 s without it.
    *   **The queue reads in the order of adding (T12).** A letter with a
        logo, added after a 100-page scan, waits for the scan unless the user
        clicks it to be read next.
    *   **A scan stored as strips is read strip by strip.** A line cut by a
        strip's edge may be read wrongly or not at all, with no sign. Slice S9
        measured it (Q4): on a page whose edge runs through a line, that line's
        words were read from the strip below the edge and placed there, three
        of the four wrongly, and every other word was read as on the page
        stored whole.
    *   **OCR reads a picture's own pixels, including a part another drawing
        covers,** such as a black rectangle drawn over a scan. A value found
        there can be marked, and is then blanked in the picture. Pixels
        outside the part a page shows are already blanked by preparation.
    *   **The stored words depend on preparation and on T9's numbers.** A
        change to either changes what a new reading gives; stored readings
        are not remade (T20).

### 6. A document's reading, from add to join

*   **T12 (drafted).** One reading runs at a time, in the order documents
    were added. `documents.readNext(id)` moves one to the front; the reading
    in hand finishes its page first. A reading runs only while its project is
    open: closing the project or the tab ends the worker, and T16 picks the
    reading up at the next opening.

    | State | Kept where | The user can |
    | :--- | :--- | :--- |
    | Waiting | record: `ocr: "pending"`; no page read | read it next, remove it |
    | Reading | as above; stored words grow | remove it |
    | Paused | Session state only | remove it |
    | Stopped | Session state only: the engine could not start, a file could not be saved, or a page was interrupted twice | try again, turn OCR off, remove it |
    | Joined | record: no field | everything |
    | Joined, with pages not read | record: no field; stored words name the pages | everything; boxes by hand on those pages |

*   **T13 (drafted; changed in the second review and its re-check).** The
    reading of one document, in six steps:
    1.  **Open.** The Session starts the OCR worker if needed and sends it
        the working copy and the list of pictures, once.
    2.  **The engine.** If the worker holds no engine yet, the Session
        writes a mark, "the engine is loading" with the number of the
        attempt, into the project's `ocr/` folder and **waits until that
        write has landed**. It then asks the worker to load the engine and
        run its self-test. When the worker answers, the mark is taken away.
        No page is marked before the engine has loaded.
    3.  **The pages.** For each page with pictures and no final outcome, the
        Session:
        *   writes the page's file with the outcome `progress` and the number
            of the attempt, and **waits until that write has landed**;
        *   asks the worker for the page;
        *   writes the answer, its words and its outcome, and waits for that
            write, before it asks for the next page.
    4.  **The layer step.** When every page has a final outcome, the Session
        asks the worker for the layer step (section 8). The worker answers
        with the new working copy, its page text, and the words it could not
        place.
    5.  **Saving.** The Session saves the working copy and the text in the
        tag folder, and marks the unplaced words in the stored words.
    6.  **The join** (T14).

    Three rules hold through all six:
    *   **Closing the project in the app ends a reading in order.** The
        Session takes the `progress` mark off the page in hand, waits for
        that write, and then ends the worker. A closed tab, a reload or a
        crash gives it no chance to; T15 covers those.
    *   **Each request carries a number,** and an answer that carries an old
        number is dropped (T16).
    *   **The queue starts only when the update that prepares documents again
        has settled.**
*   **T14 (drafted; added in review).** The join is an operation of its own
    in the gate, `joining`. It starts only when no other operation runs, and
    while it runs approval, removal, adding and another join are refused, as
    operations refuse each other today. It searches the document's text for
    the project's hidden values as they are then, with the code the add uses
    (`hiddenTextKeys`, `findPlaces`, `spreadToAdded`), and dispatches one
    change that removes the `ocr` field and adds the spread marks. The review
    state is set as adding sets it. If the record cannot be saved, the
    document stays pending and the queue stops, as when a page's file cannot
    be saved (T15).
*   **T15 (drafted; changed in both reviews).** Failures, of three kinds:
    *   **A page.** A picture that cannot be decoded, or an engine error on
        that page: the Session asks for the page once more, then gives it the
        outcome `failed` with a code. Final for that reading.
    *   **A tab that went away during a page.** A page found with the outcome
        `progress` when a project opens was being read when the tab closed,
        reloaded or crashed. The app cannot tell which.
        *   Found on its first attempt, the page is read again. A reload is
            the usual cause, and no finished page is lost (G11).
        *   Found on its second attempt, it gets `failed` with the code
            `interrupted`. The queue opens Stopped, with "Try again", and
            reads on only when the user asks.

        So a page that crashes the tab does so twice at most, and a machine
        on which every page crashes asks the user after each one. A user who
        reloads twice while the same page is being read gets the same
        result: that page stays unread.
    *   **A tab that went away while the engine loaded.** The loading mark
        of step 2 is found when the project opens. On its first attempt the
        engine is loaded again. On its second, the queue opens Stopped with
        the "could not start" sentence, and loads again only when the user
        asks. So an engine that crashes the tab as it loads does so twice,
        and no page is marked for it.
    *   **The engine, or storage.** When the worker cannot start, runs out of
        memory at load or fails its self-test, no page is marked. The queue
        stops, and the user is told, with "Try again" and the setting. The
        same holds when a page's file, the working copy or the record cannot
        be saved.
    *   A document whose every page failed still joins, with every page
        named.
*   **T16 (drafted).** Opening a project puts every document with the `ocr`
    field back in the queue. Pages with a final outcome are not read again.
    *   **A reading stopped after its last page and before the join** starts
        again at the layer step.
        The stored working copy may already hold our layer, so the Session
        first has the PDF worker prepare the document again from its
        original. The layer step then never meets its own layer. That costs
        one preparation.
    *   **Answers that come late are dropped.** When a document is removed,
        or prepared again, any answer in flight for it, a page's or a layer
        step's, is dropped. After its document was prepared again, a reading
        starts again at step 1; pages with a final outcome keep it. An answer
        is told from a later one by its request's number, which also covers a
        document removed and added again under its old id (T43).
*   **T17 (author, brief 11).** The OCR worker, in any state, is never alive
    with the phase 6 model worker. The layer step counts too, in a reading
    and when a document is prepared again.
    *   Before the model worker starts, the reading stops at the end of its
        page and the OCR worker is ended. A layer step in hand is ended too;
        it starts again at step 4 when the run ends.
    *   When the run ends, the reading picks up.
    *   The worker is ended when the queue is empty.
    *   The pattern stage alone does not stop a reading.

### 7. The stored words

*   **T18 (drafted; changed in the second review).** One file per page, in
    one folder per document, beside the table of stand-ins and outside the
    tag folders: `.localguard/ocr/<documentId>/<page>.json`. Each is
    written through the Session's save queue, and a write the reading depends
    on is waited for (T13). A page's file is a few kilobytes, so the project
    record's saves do not wait behind a large one. Its shape is in "Shapes
    decided here".

    ```text
    <the account's folder>/
      .localguard/settings.json        the account's settings, `ocr` among them
      <project>/
        scan.pdf                         the original, under its own name
        .localguard/
          stand-ins.json                 the table of stand-ins (phase 5)
          ocr/<documentId>/<page>.json   the stored words (new)
          <tag>/project.json             the project record
          <tag>/text/, images/, working/, findings/
                                         made from the original, and made
                                         again when missing or damaged
    ```

    Copying, moving and importing a project copy its whole `.localguard/`
    folder today, so the stored words go with it.
*   **T19 (drafted).** The stored words are data of record. Nothing remakes
    them but a reading. When the working copy is made again, our layer is
    written from them by the layer step. The step needs no engine, and the
    worker loads none for it.
*   **T20 (author; kept in the second review).** A document is read again
    only by removing it and adding the file again (A52).
*   **T47 (author, 17 December 2026; measured in Appendix D).** Each stored
    word of two letters or more carries the place of each of its letters, as
    the reader found it: `edges`, the edge between each two neighbouring
    letters as a share of the word's length from its start, one fewer than
    its letters, each greater than the one before and between 0 and 1.
    *   **The rule.** The recogniser reads a line as time steps and gives
        each letter at one step. A word's own ends are already placed by the
        steps of its first and last letters: half a step before the first's
        and a step and a half after the last's (`recognizer.ts`, `decode`).
        So a letter read at step `s` is taken to be centred on `s + 0.5`,
        and the edge between two letters lies halfway between their centres:
        at `(s₁ + s₂) / 2 + 0.5` steps. Appendix D measured this rule
        against equal parts of the word's box and against four others; it
        was the best of the six on every set, and it agrees with how the
        word's ends are placed.
    *   **Shares, not points.** An edge is kept as a share of the word's
        length, measured in the straightened crop the recogniser read. The
        layer step and the writer lay it along the word's box on the page,
        as they lay equal parts today. On a photo seen at an angle the share
        along the crop and along the page's box differ by a little; Appendix
        D's phone set measures the whole of it.
    *   **A word without edges**, a word of one letter, a word stored before
        this change or a word a test gives without them, has its letters as
        equal parts of its box, as before. Nothing is migrated.
    *   A word whose `edges` are not as above is damaged, and so is its
        page's file, as any other damaged field makes it (T18).
    *   The Python reference (`tools/ocr/reference.py`) does not compute
        edges: they are a function of the steps the parity tier already
        compares, and `recognizer.test.ts` checks the rule.
    *   Spreading and matching are unchanged: they read the page's text,
        whose letters are the same.

### 8. Our layer

*   **T21 (drafted; changed after M0 by the author, 15 December 2026).** The
    layer step writes each stored word into the working copy as invisible
    text: text render mode 3, one text object per word, at the word's own
    box, leaning with it, its length fitted with horizontal scaling. Each
    stored word carries the number of its line, as the engine gave it. Words
    of a line are written in reading order with their gaps, and each word but
    the last on its line ends with a space code of no width inside its own
    text object (`[<codes> <0020> 500] TJ`), so one space is read between
    neighbouring words whatever their gap, two words whose boxes touch
    included. M0 measured why: with the gaps alone, a space was read between
    only 93.5% to 94.8% of the engine's neighbouring words; this way, between
    99.6% to 99.7%. Padding is never written. **(Author, 17 December 2026,
    T47.)** A word with `edges` sets the horizontal scaling before each of
    its letters (`Tz`), so that each letter's advance runs from its edge to
    the next and MuPDF reads each letter's box at its place; a word without
    them is written with one scaling, as before. The whole layer of a page goes
    into a content stream of its own, added after the page's other content.
    **(S2, Q10)** Nothing finds that stream again: at export the layer is
    taken out by MuPDF's removal of text not drawn (T34), so it must stay in
    render mode 3. Any other text not drawn that lies in our layer's areas
    would go with it; S6 deletes foreign layers at preparation, so none is
    left there.
*   **T22 (drafted; settled by M0 and the author, 15 December 2026).** The
    layer's font is one font for the document that draws nothing and maps
    every character to its Unicode value.
    *   **The construction M0 proved:** a Type 0 font with the Identity-H
        encoding; an embedded TrueType of about 200 bytes whose one glyph has
        no outline; the width 500 for every code; a ToUnicode map; and a
        `CIDToGIDMap` stream that sends every code to glyph 0, so MuPDF draws
        nothing and warns of nothing even in render mode 0. A character of the
        Basic Multilingual Plane is written as its own code; one beyond it
        gets a code in the surrogate block, D800 to DFFF, in order of first
        use. The PDF objects are in section 2.2 of M0's report. A Type 3 font
        is not used: it holds 256 codes at most.
    *   **The proof (Q3):** M0 read every letter back with its character and
        its box exactly where it was placed, at 0, 2 and 5 degrees. The layer
        step's unit test, `layer.test.ts`, asserts it: each letter reads back
        with its character and, within half a point, its box, at 0, 2 and 5
        degrees, with one space between neighbouring words of a line.
    *   **No Helvetica fallback is built.**
    *   **Characters beyond the Basic Multilingual Plane** read back cut,
        because MuPDF.js's `StructuredText.walk` keeps only the low 16 bits of
        a code point (M0, section 3.2). Two characters of the engine's Latin
        dictionary are such. A word that holds one fails T24's read-back and is
        recorded as `unplaced`. The author chose to leave the bug alone for
        now.
*   **T23 (drafted).** Which characters are OCR's is known from the stored
    words. After writing, the worker reads the page text and records each
    stored word's offsets in it; the stored page text carries those ranges
    and each word's four corners, and from 17 December 2026 its `edges` (T47),
    so the writer has each letter's place along the leaning word without
    reading it back from upright letter boxes. A letter that only lies inside a word box,
    such as a typed stamp, is not OCR's. The space our layer writes after a
    word (T21) belongs to our layer, but is in no word's range: it is read
    between two words' ranges, and a mark on a word does not hold it.
*   **T24 (drafted; changed in both reviews).** The layer step checks each
    word: it reads back at its offsets with its text and, within half a
    point, its box: each letter's box at its place from `edges` (T47), or
    at its equal part of the word's box when it has none. A word that fails is left out of the layer and recorded
    in the stored words as `unplaced`; the reading is kept. The step also
    checks that no letter the working copy had before is gone and no picture
    pixel changed. A failure there fails the step: the document joins with
    every page named as not read, on the working copy as preparation made it.
*   **T41 (drafted).** The reader tag moves twice in this phase: to `pdf-4`
    in slice S1, where a working copy can first hold our layer, and to
    `pdf-5` in slice S6, where preparation starts to delete foreign layers.
    *   At each move, existing documents are prepared again, as today. A
        document with stored words gets its layer again (T19).
    *   **Re-preparation never makes a document still reading.** A document
        with no stored words stays joined and unread, whatever the setting.
    *   Browser tests name the tag through one constant, so a move changes
        one line of the tests.
    *   **T47 moves no tag.** A working copy made before it holds only
        words without `edges`, and their layer is written as before; only a
        reading made after it has words with them.
    *   There are no users, so nothing else is migrated.

### 9. Selecting and deleting on OCR text

**Today's in-app check**, which the decisions below change. After a file is
written, each page is read again and refused by the first rule that fails
(`engine/pdf/write/check.ts`). From 16 December 2026 every rule runs on every
page, and each failure is a finding of the code below, with its page and boxes:
the file is given out, the user is warned of each finding, and no code
refuses unless its switch is set back to `"refuse"` (warn-never-refuse.md). The
half-degree rule's row is history: T35 took it out before this decision. A letter is "centred in" a box when the centre
of its own box lies inside it. A "removal area" is an area the writer gave
MuPDF to delete text in.

| Code | Rule today |
| :--- | :--- |
| `extra-text-removed` | A letter the page had is gone, and it was centred in no removal area (`missingGlyphs`) |
| `text-moved` | A letter that was kept has moved |
| `check-failed` | Under a Redact box, any letter but the box's own label is left, or a letter not centred in the box has ink that reaches it (`textUnderBoxes`); or picture pixels under a box or a stand-in's line are not blank |
| `stand-in-missing`, the stand-in's own check (`missingStandIn`, phase 5's rule 4) | Four clauses. **Reads back:** the letters centred in the stand-in's box spell the stand-in, and nothing else; its "no letter left" half widened by T35 to every letter but the stand-ins' own (author, 16 December 2026). **Other ink:** no letter that is not centred in that box has ink reaching it; taken out by T35 (author, 16 December 2026). **Shows:** at least half of each letter's ink changes the page as drawn. **Stray letter:** in every line box of the value, no letter is centred or has ink, outside the removal areas and outside the stand-ins' own boxes. A letter left behind inside a stand-in's box is therefore seen by "reads back" alone |
| `stand-in-missing`, the half-degree rule (`refuseUnwritable`, phase 5 D21) | In Pseudonymise, a value on a line turned more than half a degree from a quarter turn, or whose first letter has no origin, refuses the file before anything is written |
| `partly-covered-drawing`, `drawing-under-value` | The rules for drawings; unchanged here |

*   **T25 (drafted; changed by the author on 17 December 2026).** A
    selection on OCR characters is made by letter, as on typed text: a drag
    takes the letters it passes over, and Shift with an arrow moves its end
    a letter at a time. A double click takes the word under it, as on typed
    text (`app/useTextSelection.ts`, `onDoubleClick`): the run of letters
    between two of our layer's spaces, which is the word OCR read, since our
    layer writes a space after every word but the last on its line (T21). A
    mark on OCR text is a text mark like any other. Until 17 December 2026 a
    selection that touched OCR characters grew to whole words; the author
    changed it after testing by hand, on "MUTHULAKSHMI/SBIN", which OCR reads
    as one word.
*   **T26 (author, brief 14 and 15; part of a word added by the author on
    17 December 2026).** For a text edit on OCR characters:
    *   **Text:** one removal area per letter, as high as the letter's ink on
        its line. With T47 the letters of our layer are at their stored
        places, so each area is where its letter was read.
    *   **Pixels:** the word's box from the stored words, grown by 25% of its
        height at each end along the line and 10% across it, cut into slices
        about half its height long; each slice's upright box is blanked as a
        pixel-only region.
    *   **A mark that covers a whole word** behaves exactly as above: the
        same padded region, the same box.
    *   **A mark on part of a word** blanks the part of the word's box from
        its first marked letter's start to its last marked letter's end, at
        the places `edges` gives (T47), or at equal parts for a word without
        them. An end that is the word's own end is grown by 25% of the
        word's height, as above; an end inside the word is grown by 4% of
        the word's height (Appendix D: with none, 17% to 22% of such cuts
        left more than 5% of a marked letter's ink). Across the line it is
        grown by 10%, as above. It is cut into slices the same way. A mark that runs over two words takes the end
        of the first and the start of the second, each so.
    *   **In Redact:** one filled four-corner box is drawn over the padded
        region, the part's padded region on part of a word. What "may be
        blank" for the checker is the union of the slices, which is slightly
        larger than the drawn box.
    *   **In Pseudonymise** the stand-in is written as T36 says, at the
        marked letters, and the slices blanked are the part's.
    *   **Its type (author, 15 December 2026).** With "Print type in the
        redaction box" on, the type leans along the line, centred in the
        leaning box; on part of a word, centred on the part's own box, which
        lies inside the padded one. The in-app check reads it back there: a letter is the
        box's own type when its centre lies inside the leaning box, and every
        other rule on text under a box stays as today. As on an upright box,
        a box prints no type where another box lies over the letters its type
        would print.
*   **T27 (author, brief 15).** For OCR characters only, three of the rules
    above change:
    *   **The half-degree rule does not apply.** A stand-in on a tilted line
        of a scan is written along the line (T36).
    *   **`extra-text-removed` does not fire** for an OCR character that is
        gone and was centred in no removal area: a neighbour's letter of our
        layer that an upright area took.
    *   **`textUnderBoxes` and the "other ink" clause do not fire** for an
        OCR character whose ink reaches a box without the character being
        centred in it. T35 has since taken "other ink" out for every letter
        (author, 16 December 2026).

    A character centred in a mark's own box is judged as today, whatever it
    is. Every character that is not OCR's is judged as today.
*   **T28 (author, review).** A run of typed text on a turned line is also
    removed one area per letter, so the upright area no longer takes the
    letters beside the value. The check is not relaxed for typed text: a
    visible letter that is lost still refuses the file.
    *   **Its box in Redact (author, 15 December 2026).** One filled
        four-corner box that leans with the line, drawn as T26's box on OCR
        text, and with "Print type in the redaction box" on its type runs
        along the line inside it. The check judges it as it judges that box:
        a letter is under it when its centre lies inside it, and a kept
        letter whose ink reaches it refuses the file. Slice S7 makes the box
        the letters' own, with none of T26's padding, which on a typed line
        would reach the letter before a value one space away.
*   **T29 (drafted).** The in-app check learns pixel-only regions: every
    picture pixel inside one must be blank, and no text rule applies to them.

### 10. A file that arrives with a foreign layer

"Drawn before" and "drawn after" below mean the order in which a page's
content is drawn: what is drawn after covers what was drawn before.

*   **T30 (drafted; moved in review; its test changed in the second
    review).** Preparation recognises and deletes a foreign layer, in the PDF
    worker, before its last check, on every page that draws a picture. It
    does so whether OCR is on or off.
    *   **What counts as a foreign layer:** a letter that is not visible and
        whose box overlaps a picture the page draws. Text used only as a clip
        is left out.
    *   **Text in render mode 3** is invisible by definition, and MuPDF
        reports it apart from other text.
    *   **Other text** is tested with the device the writer's check uses for
        "a stand-in shows", moved into a file both share. The page is drawn
        four times: whole; without its text; its text alone on white; its
        text alone on black. A letter is visible when at least half of the
        pixels it inks, drawn alone, differ between the first two drawings.
        That is four drawings for a page with a picture, however many letters
        it has. A page with no picture is not tested.
    *   **White space is not judged.** A space inks nothing, so the test
        would call every space invisible. Only letters that are not white
        space are tested, as the writer's check does today.
    *   **A letter whose box a letter on another line overlaps** (owner,
        19 December 2026) is judged by its own line's ink: the glyphs on its
        baseline drawn alone, and the page drawn with and without them. The
        test above counts every letter's ink in a letter's box as its own, so
        such a letter takes the other line's verdict. Lines whose letters'
        boxes meet none of each other's are tested together, four drawings
        for each such set; a page whose lines are set a little closer than
        their type is tall needs two sets. The other sets' lines are taken
        out of all four drawings: a line drawn twice a fraction of a point
        apart, as a program draws bold, would otherwise have each copy hide
        most of the other, so each would look hidden and both would go. A
        letter hidden only by another line's ink then shows, as T30 already
        has it for a letter under a visible one. A letter whose line inks nothing
        in its box, as one whose glyph MuPDF draws with another origin than
        it reads, keeps the test above. Found on the cover of a public report,
        where a placeholder line covered by a white box lies under its
        replacement, typed over it: one placeholder letter under the
        replacement's ink was judged visible and stayed, and the
        replacement's comma, whose box held mostly the placeholder's ink, was
        judged hidden and deleted, both with no warning.
    *   **A drawing holds 16 million pixels at most.** The writer's check
        draws a stand-in's box at four pixels a point; a whole page at that
        scale can be large, so the scale is lowered to fit. The number is a
        starting value.
    *   **Its known mistakes:**
        *   A picture drawn after part of a typed line hides those letters.
            They are taken for a layer and deleted. They were not visible.
        *   An invisible letter that lies under a visible one on the same
            baseline is judged visible and stays. On another line it is
            judged by its own line since 19 December 2026 (above).
        *   Invisible text over shapes, not over a picture, is not
            recognised and stays.
        *   Tilted layers were not tried.
    *   **Its cost** (Q5) was measured in slice S6 and again after pull
        request 164: G5's "seconds" holds but for a long scan whose layer is
        drawn under its picture. There preparation takes about 46 to 50 s per
        100 pages, almost all of it the four drawings (pull request 164); S6
        measured 40.3 s, about 32 s of the step's 36.6 s the drawings.
*   **T31 (author).** The layer is deleted, on the pages where T30 found
    one and nowhere else.
    *   **Letters in render mode 3, or filled with no opacity,** go by
        MuPDF's removal mode that takes only such text ("text method 2" in
        the probes), applied over the area of each picture on the page.
    *   **Every other letter T30 found,** and any letter of the first kind
        that the pass above left, such as one whose box only touches a
        picture's edge, goes letter by letter, by area. MuPDF's text removal
        takes a letter whose box, made smaller by a tenth on each side, an
        area meets, if only at an edge (`mupdfFacts.test.ts`, section 4). So
        each area is the found letter's box cut above and below 0.05 points
        clear of that smaller box of each letter that stays, as far as it
        still meets the found letter's own (owner, 19 December 2026): a line
        set close above or below the layer stays. **A visible letter beside
        a found one, which no cut clears, is lost with it.** The letters an
        area meets are counted by the same rule. Until 19 December 2026 the
        areas were the found letters' whole boxes and the count used the
        writer's band from the baseline to cap height: on the report's
        cover, the areas of the placeholder took the larger line above it,
        which the count did not list, and the last check refused the file.
    *   **Pictures and drawings are not touched** by either pass: the areas
        take text only.
    *   Preparation records two new kinds of removal, which the approval step
        lists: `foreign-text-layer` and `text-over-foreign-layer`.
    *   **Its last check** requires three things: every letter T30 found is
        gone; no other letter is gone but the visible ones counted above; and
        no picture pixel changed. A file that fails it is refused as a file
        that could not be prepared, as today.
        *   **How "no picture pixel changed" is checked** (owner, 15 December
            2026). It is judged where only text is deleted: before and after
            the two passes, in the same document
            (`engine/pdf/prepare/pictures.ts`). Each picture the page draws is
            recorded in order, with where it is drawn (its matrix and size)
            and what it draws: its image object, or, for a picture written
            inside the page's content, a digest of its decoded pixels and
            mask. After the passes, every image object the page's resources
            reach must have the same dictionary and stored bytes, by a digest
            of it and of every object it reaches, as the layer step checks its
            streams (T24). Then a picture drawn from the same object is the
            same picture. Only a picture written inside the content, or one
            not drawn from the same object, is decoded on both sides and
            compared. An image object the passes changed refuses the file,
            since its pixels before are gone. The last check, on the saved
            working copy, requires every picture drawn where it was, with the
            same matrix and size, and decodes none.
        *   **What this gives up.** Steps 7 and 8 rewrite a picture's stored
            bytes (step 7 cuts a JPEG's metadata and writes lossless data
            again; step 8 compresses it again and renumbers objects), so they
            can't be compared on the saved copy. Before, the last check decoded
            every picture there and also noticed steps 7 or 8 changing a
            picture's pixels on a page with a foreign layer. Now nothing
            checks that, as on every other page.
        *   **What it costs** (Q5): on a 100-page scan with a render-mode-3
            layer, the pictures' share of the step and the last check fell
            from 3.3 to 5.2 s, every picture decoded twice, to 0.37 to
            0.54 s, with none decoded.
*   **T32 (drafted; changed in slice S6 by the author, 15 December 2026).**
    Whether the original had a foreign layer (`hadLayer`) is not stored as a
    fact of its own: it is true exactly when the removal kinds preparation
    stored with the document's text hold `foreign-text-layer`
    (`hadForeignLayer(removed)` in `engine/model/document.ts`). The reading is
    saved again when the document joins, and a second copy of the fact would
    be lost there. A file this app cleaned, added again, is treated the same
    way: its layer is deleted and it is read afresh.

### 11. What a cleaned file carries

*   **T33 (author, brief 18).** A cleaned file carries a text layer when, and
    only when, `hadLayer` is set (T32: the stored removal kinds hold
    `foreign-text-layer`) and our layer has words: our layer, without the
    marked words. With OCR off, or nothing read, there is no layer to carry.
    The apply request carries `hadLayer` to the PDF worker (slice S6).
*   **T34 (drafted; changed in both reviews and the re-check).** Without
    `hadLayer`, the writer removes our layer and no other text.
    *   **What must hold:** every OCR character is gone, no other letter is
        gone, and each stand-in the writer wrote is still there.
    *   **How the result is judged:** by the stored ranges of OCR characters
        (T23), never by a font: the ranges say which characters are ours,
        whatever font a stand-in or another program's text is written in.
    *   **How it is done (Q10, settled by S2).** MuPDF's redaction rewrites
        the content of every page it touches, so a stream the layer step
        added cannot be found again afterwards, and a stand-in is written at
        the place of a deleted OCR character, inside the layer's own text.
        Three ways were tried, in this order, in
        `engine/pdf/mupdfFacts.test.ts`:
        *   **The layer inside a named mark** (`/OC … BDC … EMC`, taken out
            with patch 0003's `drop-hidden-oc` once its layer is off):
            redaction keeps the mark, but patch 0006 writes the stand-in
            inside it, so the stand-in goes with the layer. Fails.
        *   **The layer in a form of its own that the page draws:** redaction
            draws a copy of the form and writes the stand-in inside the copy,
            so taking the form out takes the stand-in. Fails.
        *   **A second pass that deletes the remaining OCR characters, one
            area each:** holds. After the edits' passes, one Redact annotation
            carries a quad point for each character of our layer, each word's
            letters and the space after it, and is applied with MuPDF's text
            removal that takes only text not drawn (text method 2), no image
            and no line art. Our layer is in render mode 3. Patch 0006 writes
            a stand-in inside it in mode 0, filled black, so it is drawn and
            stays; a typed stamp over the scan is drawn and stays too.
    *   **What the check then asks:** every letter of our layer, by the stored
        ranges, is gone from where it was; every other letter is judged by
        today's rules, our layer's letters left out of them (T27); and each
        stand-in passes the stand-in's rules as today.
    *   **Until slice S6:** a scan that came with another program's layer and
        was read keeps that layer in the working copy. The second pass takes
        those of its letters that lie in our layer's areas and are not drawn,
        and the check refuses the file with `extra-text-removed`. It fails
        closed until S6 deletes such a layer at preparation.
    *   A document with OCR characters and no marks goes through the writer
        with no edits, so the layer is removed.

### 12. Stand-ins

*   **T35 (author; narrowed in review; corrected in the re-check of the
    second review).** The stand-in's own check, `missingStandIn`, has the
    four clauses of section 9. "Reads back" does two jobs today, and this
    decision splits them.
    *   From 16 December 2026, "kept as a refusal" below means kept as a rule
        of the check, whose failure is a warning and gives the file out
        (warn-never-refuse.md).
    *   **Kept as a refusal, as a rule of its own: no letter left.** No
        letter but the stand-ins' own lies inside a stand-in's box or inside
        the value's removal areas. This is the half of "reads back" that
        catches a letter of the value left behind where the other clauses do
        not look. A letter centred in a Redact box, or in a box over a word of
        our layer, is judged there, by the rule on text under a box.
        *   **Widened (author, 16 December 2026).** It was matched against
            the page as it was: only a letter the page had before, still at
            its old place, refused. MuPDF's reader takes a copy of a letter,
            drawn straight after it and within about a point of it, for the
            letter itself. A copy inside a pattern, which the deletion does not
            reach, was then read in the written file a fraction of a point
            from where the page had its letter, and stayed: in the value's own
            stand-in's box with every rule (since slice S7), and in another
            value's stand-in's box with only "other ink" refusing it. The rule
            now counts every letter there, whether or not the page had it.
    *   **Relaxed, on typed PDFs and pictures alike, with no notice:** the
        other half of "reads back", that the letters in the box spell the
        stand-in; and "shows". A stand-in that fails either stays as
        written. A stand-in squeezed into a short space is such a case;
        there is no separate rule for fit.
    *   **Kept as a refusal, unchanged:** "stray letter". It counts any
        letter, not only the value's own. For neighbours' OCR characters, T27
        applies.
    *   **Taken out (author, 16 December 2026): "other ink".** A letter not
        centred in a stand-in's box whose ink reaches that box no longer
        refuses the file, on typed PDFs and pictures alike, with no notice. A
        measurement on the probes' scans after slice S7 found that every value
        Pseudonymise refused there was refused by "other ink" alone, on the
        letters of another stand-in the app had written: OCR reads a value in
        pieces, each piece takes a stand-in as tall as its word box (T36), and
        stand-ins on neighbouring lines reach into each other's boxes; the
        outside checker found none of those values in the files.
        *   **What still refuses a letter of the value left behind:** inside
            a stand-in's box or the value's removal areas, "no letter left",
            widened first; anywhere else, "stray letter", as a line box always
            holds the ink of the value's letters on its line; under a Redact
            box, the rule on text under it; a letter of our layer, its own rule
            (T34). The unit test shows each place, on a typed page and on a
            scan, refused with "other ink" gone and written with these two
            clauses off too, and each copy the widened rule was made for
            refused, and written with the rule as it was. A letter of no width
            has no ink and no inside: at a value's end it is refused by no
            rule, nor was it by "other ink"; a piece of its own follows.
        *   **What is given up:** a stand-in written touching, or over, a kept
            neighbour or another stand-in is left as written.
    *   **Kept, and not part of that check:** `extra-text-removed`. A visible
        letter that is lost refuses a Pseudonymise as it refuses a Redact.
    *   **Where no stand-in can be written,** the value is deleted and
        nothing is written in its place, and the half-degree rule no longer
        refuses. The cases are phase 5's list "Text the patch writes no
        stand-in for" and D21's two: a typed line turned off a quarter turn,
        and a first letter with no origin. On a tilted line of a scan a
        stand-in is written (T27, T36). The rules kept above still judge the
        result, "no letter left" over the value's removal areas.
    *   **Refusals that Pseudonymise alone keeps:** a value drawn as shapes
        under its text (`drawing-under-value`), and a table of stand-ins that
        cannot be read.
    *   This amends the phase 5 design, as Appendix A lists.
*   **T36 (drafted).** On OCR text a stand-in is written along its line by
    the existing patch, at a size set from the word box's height. The check
    reads its letters in a box that leans with the line and is as high as the
    letters.
*   The blanked region under a stand-in is white, as today.

### 13. The OCR worker and the engine

*   **T37 (author).** The OCR worker loads MuPDF itself: it decodes pictures,
    runs the engine, and runs the layer step.
*   The worker is a new zone, `engine/ocr`, with its messages in
    `engine/ocr-protocol`. Its client, `engine/core/ocr-client`, is part of
    the `core` zone, as the PDF and detection clients are. The worker may
    import the PDF zone. It reads no storage.
*   The engine is PaddleOCR PP-OCRv5's mobile detector and Latin recognition
    model as ONNX files, 12.9 MB together (4,826,518 and 8,042,023 bytes;
    slice S5), on the app's ONNX Runtime Web
    build, on WebAssembly. They are assets of the build. The steps around the
    models are written in TypeScript, ported from the spike's browser page,
    and compared with a Python reference in tiers, as phase 6 did.
*   **T42 (drafted; kept after M0 by the author, 15 December 2026).** Limits
    and threads.
    *   **A picture longer than 3,300 pixels on a side** is scaled down for
        reading. The spike measured a page of 2,550 by 3,300 pixels. A
        picture 3,300 pixels square is larger, and M0 measured it (below).
    *   **A picture of more than 40 million pixels** is not decoded for
        reading: its page gets the outcome `failed` with `picture-too-large`.
        The number is not measured.
    *   **Threads:** the engine uses the machine's cores less two, at least
        one and at most four. The spike's 3.2 seconds a page was measured
        with four threads on an Apple M3 Pro. Slice S5 records seconds a
        page with two threads, and how long a page view takes to draw during
        a reading.
    *   **M0's measure (Q1):** with the engine and MuPDF in one worker,
        reading pictures 3,300 pixels square, the tab peaks at 2.73 GB
        (median of three runs; 2.69 to 2.85 GB). The author accepted it on
        15 December 2026, so these limits stand.
*   **Memory.** 2.36 GB in the tab in the spike, without MuPDF in the worker.
    With MuPDF in the same worker, as T37 has it, M0 measured 2.73 GB at
    T42's limit of 3,300 pixels a side: about 0.26 GB from MuPDF and 0.13 GB
    from the larger picture. A 100-page PDF of 121 MB held open in MuPDF
    added nothing measurable. In the whole app slice S5 measured 2.96 GB at
    the tab's peak on the tilted set and 3.65 GB on the phone set, of which
    the app with OCR off holds 0.97 GB (Q1, Appendix C).
*   **T45 (author, second review).** How tests replace the engine.
    *   The engine is one module with one function, `read`. It is built as a
        file of its own, which the OCR worker loads when the first page is
        asked for.
    *   A browser test replaces that file as the browser asks for it, the way
        tests replace a worker's script today, and serves a fake engine that
        returns the words the test gave it. The worker, its picture decoding
        and its layer step are the shipped ones.
    *   The shipped code holds no test path. Leak tests judge the worker
        users get.
    *   **Unproven (Q9):** today's tests intercept a worker's own script and
        a worker's fetches. Whether they can intercept a module a worker
        imports is proved first in slice S1.
    *   **Fallback (author):** the worker reads one global when it starts and
        uses the engine it names; a test sets the global with code run before
        the worker's script. This puts one test path in shipped code.
*   **T46 (author, second review).** Unit tests and the audit.
    *   The OCR worker's code has unit tests. AGENTS.md allows unit tests
        "only where a bug shows they help"; the author approved these because
        no browser test's coverage reaches a worker that has ended.
    *   The audit counts their coverage: the unit-test run collects it for
        `engine/ocr/**` as it does for `server/**` today, and the browser
        run's last step merges it. No folder is exempted.
    *   A file that only `pnpm parity` can reach, because it runs the real
        models, gets an exemption of its own. Its comment names what ends it.
        Phase 6's standing exemption is not copied (GitHub issue 148).

### 14. Image files

*   **T38 (drafted).** An image file is decoded by the browser, which applies
    its orientation (Chrome 159 applies a JPEG's or PNG's tag and not a
    WebP's; slice S8) and reads WebP, and wrapped as a one-page PDF, one point
    per pixel. A file with a colour profile other than sRGB has its colours
    converted to sRGB as it is decoded, so the cleaned picture looks the
    same; the profile itself is not written out **(author, 15 December
    2026)**. Transparency is flattened onto white; 16 bits become 8.
    *   More than one frame, or more than 40 million pixels, is refused at
        add. The size and the frames are known only once the browser has
        decoded the file, so the refusal comes after decoding.
    *   Wrapping and preparing run inside the add's lock (Q6).
    *   When documents are prepared again, an image file's original is
        wrapped again first.
    *   **Drawing a large page (author, 16 December 2026).** One point a
        pixel makes a 40-megapixel photo a page as many points, which a
        screen of pixel ratio 2 would draw at 284 million pixels, and the
        drawing failed. The viewer lowers the scale of any page, a large PDF
        page too, so that one drawing holds at most 50 million pixels: a
        40-megapixel photo is drawn at 1.12 pixels a point. Marks and
        selections are placed as shares of the page, so they land on the same
        pixels at any scale.
*   **T39 (drafted; changed in review).** The cleaned page is drawn at one
    pixel per point and encoded in the file's own format. MuPDF writes PNG,
    exactly, and JPEG at quality 95, which moved pixels outside a box by up
    to 15 levels in probe 5, and by up to 21 levels on S8's fixtures, read
    back by Pillow or by Chrome. The browser writes WebP without loss, and the
    colour-profile chunk it adds is cut from the bytes. The app decodes the
    final bytes again and checks the regions on them.
    *   **The check on the final bytes (author, 16 December 2026).** The
        browser decodes the file again. A PNG or a WebP must show the checked
        page pixel for pixel. For a JPEG the PDF worker also draws the working
        copy at one pixel a point; the regions are the pixels the cleaned page
        changed, and the JPEG passes when each of them, decoded, moved from
        the working copy by at least half of what the cleaned page moved it,
        in its largest channel. Pixels the page did not change are not judged.
        A failure refused the file with `check-failed`; from 16 December 2026
        it is a `check-failed` finding of the whole file, under the same
        switch as the PDF's rules: the file is given out with a warning
        (warn-never-refuse.md).
    *   **The noise floor (S8, from evidence).** As in the outside checker's
        rule, a pixel the page changed by no more than the JPEG writer's noise
        (21 levels, measured in S8) is not judged: on a 40-megapixel photo
        with one box, the box's anti-aliased corner pixel was changed by 1
        level and the JPEG put it back, which refused the file.
    *   **What the encoders write themselves stays:** PNG's `pHYs` chunk,
        JPEG's JFIF header, WebP's `VP8X` chunk (probe 5). None comes from
        the input.
*   An image file passes through phase 8's write step, so it is counted as
    any document.

### 15. Removing a document

*   **T40 (author).** `documents.remove(id)`:
    *   asks first, in the app, and cannot be undone;
    *   is refused while an operation runs, and while a run or an open
        findings review is on that document; a document being read is taken
        out of the queue, and any answer in flight for it is dropped (T16);
    *   deletes the original's copy, the document's files in this build's tag
        folder (text, images, working copy, findings), its stored words and
        its entry in the record, with its marks;
    *   **leaves the table of stand-ins as it is (author, review).** The
        table never removes a record today, and restore uses every record;
    *   **leaves every mark other documents hold (author);**
    *   **keeps every value on the project's list of hidden values (drafted,
        second review).** A value approved in the removed document is still
        spread into documents added later, the same file added again
        included. Each such value loses its note of which document it came
        from. Today approving that document again would stop hiding a value
        it no longer marks, found or not; with the note gone, a value stops
        being hidden only when a document that holds it unmarked is approved;
    *   **works in a fixed order (drafted, re-check).** The record is saved
        first. Then the document's stored words and findings are deleted
        through the Session's save queue, behind every write still waiting,
        and its other files after that. A delete that fails is tried again
        when the project next opens: before its Session starts, each id in
        `held` has its stored words, findings files and prepared files in this
        build's tag folder deleted again, and a file in the project's folder
        that no document lists and whose bytes are a held file's is deleted
        (S4). The working copy and the original are deleted only once the
        record has been saved, so a record that could not be saved still
        opens with the document;
    *   **leaves older builds' tag folders as they are (drafted).** The store
        only ever adds files to them, and an older build's folder still holds
        the document's working copy and its marks' text. There are no users
        on older builds; the risk table records it.
*   **T43 (the outcome: author, brief 21; the way: drafted).** The same file
    again.
    *   The project record keeps, for each file removed from it, the SHA-256
        of its bytes and the document id it had: the list `held`.
    *   Intake fingerprints a chosen file before it applies the allowance. A
        file whose fingerprint is in `held` takes its old id and uses none of
        the allowance, so it is taken even when none is left.
    *   **One id, one document.** A held id goes to one file of an add, the
        first with that fingerprint. A second copy chosen with it is a new
        document with a new id, unless `held` holds a second id with that
        fingerprint, from a second copy removed before (S4). The entry leaves `held` in the change that
        writes the document into the record, so a later copy is new too.
    *   **Nothing of the old document is left for the new one.** Before a
        held id is written, its folder of stored words and its findings files
        are cleared, in case a delete of T40 had not landed.
    *   The claim still runs. The server grants an id it has counted before
        at no cost, so the count does not change.
    *   A free account running from its stored record, with no connection,
        cannot add any file today, and cannot add this one.
    *   With `held` empty, intake reads no more files than it does today.
    *   Nothing new leaves the browser.

### 16. What the user sees

| Where | When | Words |
| :--- | :--- | :--- |
| Settings | always | "Read scanned pages and pictures", on or off |
| Documents list | waiting | "Waiting to be read" |
| Documents list | reading | "Reading page 7 of 20", counting the pages that have pictures; for an image file, "Reading the image" |
| Documents list | paused | "Paused while Auto runs" |
| Documents list | stopped | "Not read yet" |
| Message area | a document joined with pages not read | "Pages 4, 5 and 9 of scan.pdf were not read. Draw boxes on them by hand." |
| Message area | every page failed | "scan.pdf could not be read. Draw boxes by hand, or remove it and add it again." |
| Message area | the engine could not start | "Reading scanned pages could not start. Try again, or turn it off in Settings." with "Try again" |
| Message area | a page was interrupted twice | "Reading scan.pdf stopped at page 7. Try again to read the pages after it." with "Try again" |
| Message area | a file could not be saved | "What was read could not be saved. Try again." with "Try again" |
| A refused command | `still-reading` | "This document is still being read." |
| A refused command | `busy-joining` | "A document is being added to the project's work. Try again in a moment." |
| A refused command | `remove-while-busy` | "This document cannot be removed while work is running on it." |
| A refused file | `unsupported-file` | "Not added: this is not a PDF, PNG, JPEG or WebP file." |
| A refused file | `image-too-large`, `image-frames` | "Not added: this picture is too large." / "Not added: this picture has more than one frame." |
| Message area | the check on a written file found something (16 December 2026) | One warning for each finding, which says the file was made, what was found and where, and what to do: for an image file's own check, "The cleaned file was made, but it failed a check, so something you marked may still be in it. Check the whole file before you share it." Every sentence is in warn-never-refuse.md's pull request and `app/errors.ts:warningText` |
| A refused cleaned file | `text-moved`, `check-failed` | "… This file can't be cleaned here yet." in place of "This PDF", which an image file is not (S8's leftover, 16 December 2026) |
| Remove's question | always | "Remove scan.pdf from this project? Its marks go with it. This cannot be undone." |
| Approval's list | `foreign-text-layer` | "text another program read from the picture" |
| Approval's list | `text-over-foreign-layer` | "visible text printed over that text" |

*   **When the notices show.** The "were not read" and "could not be read"
    sentences show when the document joins, and again when a run of Auto on
    that document ends, with Auto's result. They go when the user dismisses
    them, as today's notices do. Auto's own "Pages … were not searched" is
    not changed.
*   **The add control's name** stays "Choose PDFs" until slice S8, which
    renames it "Choose files" and changes the tests that use the name. S8
    also says "Drop PDFs or images here to start a project" and "Drop PDFs
    or images, or choose files" on the projects page (author, 16 December
    2026), and "or drop PDFs or images here to add them" in a project.
*   The words in the documents list are part of each row's name, so a screen
    reader reads them.

### 17. Where this meets phase 8

*   **Counting.** A document is counted when it is written, joined or still
    reading. A reading that fails is still counted. The same file added
    again keeps its id and costs nothing (T43).
*   **Offline.** The service worker saves every file the build emits. The OCR
    model files are build assets under its 64 MiB limit, so OCR works
    offline, and phase 8's test that every built file is in the list covers
    them. Every account's browser downloads those 12.9 MB when the app is
    installed, with OCR on or off.
*   **The account's folder.** The stored words live in the project's own
    `.localguard/` folder and move with it (T18). The setting lives in the
    account's settings file.
*   **What leaves the browser.** Nothing new. OCR makes no request.

### 18. Proof

*   **A fake for the engine only** (T45). Browser tests in every slice
    replace the engine with a fake that returns fixed words. The worker, its
    picture decoding and its layer step run in every such test.
*   **The outside checker** gains the checks named in "Shapes decided here":
    regions of two kinds in a list, the tolerance, more picture encodings
    read through the PDFium library it already loads, and image files.
*   **T44 (author).** On a picture, "must be blank" passes when at most 5% of
    one value's true ink is left. An entry may set less, and fixtures with
    exact words set zero.
*   **Leak fixtures,** each judged by the outside checker and each naming the
    slice from which it passes: a padded deletion across a neighbour's word
    and another line; lines at 2 and 5 degrees; lines set close; a typed
    turned line with a visible neighbour; a displaced foreign layer; a
    foreign layer under a picture with a typed stamp over it; a typed stamp
    inside a word box; a cleaned file with and without `hadLayer`; a scan
    with no marks; each image leak vector in each format. "Shapes decided
    here" lists the image vectors.
*   **The real engine** runs in `pnpm parity`, on demand, over the synthetic
    set in the author's data folder, and in one browser test that reads one
    made-up scan. `pnpm parity` records G30's measures.

--------------------------------------------------------------------------------

## Alternatives Considered

Each alternative ends with why it was turned down, and by whom. "Rejected by
author" is the author's decision, in the brainstorm, in drafting or in a
review. "Not chosen in drafting" and "Not chosen in the second review" are
choices written in this design that the author approved with their sections.
"The author's first choice" marks a decision the author later changed. The
numbers are kept from the first draft, so they are not in order everywhere,
and A51 is no longer used.

### The engine

#### A1: docTR mobile

*   **Pros**: its detector outlines single words, so 93% of values have all
    their ink inside the box at 10% padding; 0.8 seconds a page; 0.85 GB.
*   **Cons**: reads 77.2% of values exactly, against 91.4%.
*   **Reason for Rejection**: Rejected by author: PaddleOCR reads more values
    exactly, and its speed and memory are the trade-off taken.

#### A2: docTR base

*   **Pros**: reads 83.4% of values exactly, with detected word boxes.
*   **Cons**: 139 MB; 6.5 to 15 seconds a page.
*   **Reason for Rejection**: Rejected by author: ten times the size and two
    to five times the wait for fewer values read exactly.

#### A3: Tesseract.js

*   **Pros**: the HLD's default; word and letter boxes; small.
*   **Cons**: finds 19% of words on a page tilted 10 degrees; Auto loses 46
    points of recall on phone photos.
*   **Reason for Rejection**: Rejected by author: it misses most words on a
    tilted page, and phone photos are tilted.

#### A4: A vision-language model under 1B parameters as the engine

*   **Pros**: GLM-OCR, PaddleOCR-VL and LightOnOCR read values a few points
    better on small samples, and read handwriting best.
*   **Cons**: 30 to 35 seconds a page on WebGPU; 650 to 900 MB; none says
    where a word is.
*   **Reason for Rejection**: Rejected by author: ten times the wait, and no
    word positions to delete by.

#### A5: GLM-OCR as an optional second model for handwriting

*   **Pros**: it read handwriting best of the models measured.
*   **Cons**: 54.5% of block-letter words and 56.2% of cursive, under the rule
    of 80% and 60% set before measuring; 657 MB; about 35 seconds a page.
*   **Reason for Rejection**: Rejected by author: no candidate met the rule.

#### A6: OCR on WebGPU

*   **Pros**: can be faster where the machine has a strong GPU.
*   **Cons**: PaddleOCR was slower on WebGPU and held 6.88 GB; an existing
    test allows only the WebAssembly runtime in the app.
*   **Reason for Rejection**: Rejected by author for this phase: slower and
    6.88 GB for this engine.

### A document's reading

#### A7: One batch for every chosen file, locking the project until done

*   **Pros**: how adding works today; nothing to change.
*   **Cons**: a 100-page scan would freeze every document for about five
    minutes.
*   **Reason for Rejection**: Rejected by author: an add shall not lock the
    whole project.

#### A8: Reading in the background, with the document open and usable

*   **Pros**: the user starts work on a scan at once.
*   **Cons**: the text of a page changes under the user when its reading
    lands; spread meets documents not yet read.
*   **Reason for Rejection**: Rejected by author: the text must not change
    after OCR finishes.

#### A9: Reading only while a document is open, or only when Auto runs

*   **Pros**: no work is done for a document nobody opens.
*   **Cons**: spread searches documents that are not open; hand selection
    needs the words before Auto.
*   **Reason for Rejection**: Rejected by author: spread and selection by
    hand both need the words before a document is opened or Auto runs.

#### A10: A waiting list in a file of its own

*   **Pros**: every project document is complete, so approval, spread and Auto
    need no new rule.
*   **Cons**: two files can get out of step; its own format, identity and
    saving.
*   **Reason for Rejection**: Rejected by author, who chose the documents list
    with a state (T1). Inside the record, a reload keeps the state with no
    new file, format or identity. The cost taken is T3's: every walker of the
    list must choose between joined documents and all of them, and one unit
    test guards that.

#### A11: A second list inside the project record

*   **Pros**: walkers of the documents list never see a waiting file; joining
    is one saved change.
*   **Cons**: code that looks a document up by id must look in two lists; the
    record's format changes.
*   **Reason for Rejection**: Rejected by author, who chose the documents list
    with a state (T1). One list keeps every lookup by id in one place, and a
    document has one entry from add to join. The cost taken is T3's, as in
    A10.

#### A12: Keeping a document out when OCR cannot read it completely

*   **Pros**: every joined document is fully read.
*   **Cons**: a scan OCR cannot read could not be worked on at all, where
    today it can be boxed by hand.
*   **Reason for Rejection**: Rejected by author: the user must be able to
    work on a document, or a page, that OCR cannot read.

#### A13: Reading a failed page again inside a joined document

*   **Pros**: no need to remove and add the file.
*   **Cons**: a joined document's text would change, and marks may rest on it.
*   **Reason for Rejection**: Rejected by author: a joined document's text
    must not change (G9). Removing a document was added for this.

#### A49: Adding one file at a time, and making a project before its files

*   **Pros**: one file's failure never touches another.
*   **Cons**: still locked while each file is prepared; a project made from
    files is no longer all-or-nothing; phase 8's "write, then count" is built
    for the batch.
*   **Reason for Rejection**: The first draft's choice; dropped after the
    review, keeping phase 8's flow (T5).

#### A52: A "Read again" command on the document

*   **Pros**: the user picks no file; the document keeps its id without a
    list of removed files; one command covers a failed page, OCR turned on
    later and a new engine.
*   **Cons**: a second way into the queue beside adding; the document's marks
    go all the same, since its text changes.
*   **Reason for Rejection**: Rejected by author in the second review:
    removing a document and adding the file again stays the one way (T20).

#### A53: A queue ordered by how much there is to read

*   **Pros**: a letter with a logo does not wait behind a 100-page scan.
*   **Cons**: the order is no longer the one the user made; a long scan needs
    a rule so it is not passed over for ever.
*   **Reason for Rejection**: Not chosen in the second review: "read next"
    lets the user choose, and the order of adding is the one they can
    predict (T12).

#### A14: Both heavy workers alive together

*   **Pros**: a reading never waits for Auto.
*   **Cons**: PaddleOCR and the phase 6 model together hold close to 5 GB.
*   **Reason for Rejection**: Rejected by author: close to 5 GB on the 18 GB
    machine measured.

### What is read

#### A15: Looking for writing on every page of every PDF

*   **Pros**: finds writing drawn as shapes, and every picture.
*   **Cons**: 0.25 to 1 second a page on ordinary files; PaddleOCR's detector
    fired on 18 to 20% of ordinary form pages, mostly empty tick boxes.
*   **Reason for Rejection**: Rejected by author, who narrowed it to pages
    that hold a picture.

#### A16: Only pictures that fill a page

*   **Pros**: the smallest rule; the plan's own wording.
*   **Cons**: a pasted ID card in a typed letter is never read.
*   **Reason for Rejection**: Rejected by author: pictures inside typed pages
    must be read (G4).

#### A17: Reading the page as drawn, with its real text left out

*   **Pros**: strips, stacked layers and clipped pictures need no special
    case; words come out in page positions.
*   **Cons**: a large photo drawn small is read at the page's resolution; a
    letterhead on 100 pages is read 100 times.
*   **Reason for Rejection**: Rejected by author in drafting, who chose each
    picture's own pixels (T8) and took its costs: strips are read one by one.

#### A18: Both, by the kind of page

*   **Pros**: each way where it is strong.
*   **Cons**: two paths to build and test, and a rule to pick between them.
*   **Reason for Rejection**: Rejected by author in drafting (T8).

### Workers

#### A19: The PDF worker draws for OCR and writes the layer

*   **Pros**: no extra worker and no second MuPDF in memory.
*   **Cons**: a long step makes the user's page view and exports wait; the
    worker's one-document rule ends.
*   **Reason for Rejection**: Rejected by author in drafting, who chose the
    OCR worker (T37): the user's page view must not wait for a layer step.

#### A20: A second PDF worker for reading

*   **Pros**: the user's worker is never blocked; the precedent of the restore
    worker.
*   **Cons**: a second MuPDF alive beside the OCR worker; three workers to
    start and end in step.
*   **Reason for Rejection**: Rejected by author in drafting, who chose the
    OCR worker (T37): one worker fewer to keep in step.

### Where the words live

#### A21: Words kept beside the PDF and merged into what MuPDF returns

*   **Pros**: redaction on a picture needs no layer; nothing is written into
    the working copy.
*   **Cons**: three places that read page text each need a merge; stand-ins
    need a new writer.
*   **Reason for Rejection**: Not chosen in drafting: probe 1 showed a
    written layer works, and it needs no merge and no new writer.

#### A22: Words kept only in the working copy

*   **Pros**: no second file.
*   **Cons**: the working copy sits in a folder the app rebuilds, so a new
    reader tag would read every scan again or lose its words and marks.
*   **Reason for Rejection**: Not chosen in drafting: a rebuilt working copy
    would lose or change the words under marks (T18, T19).

#### A58: One stored-words file for a whole document

*   **Pros**: one file to read, copy and delete.
*   **Cons**: it is written again in full twice for every page, several
    megabytes each time for a 100-page scan, and the project record's saves
    wait behind it.
*   **Reason for Rejection**: The first draft's choice; changed in the second
    review to a file a page (T18).

### Deleting on a picture

#### A23: 10% padding all round

*   **Pros**: least neighbouring ink taken.
*   **Cons**: part of a first or last letter shows in about one value in ten.
*   **Reason for Rejection**: Rejected by author after seeing the results: one
    value in ten showing part of a letter is too many.

#### A24: 25% padding all round

*   **Pros**: covers as the chosen padding does.
*   **Cons**: takes a neighbour's ink for 36 to 58% of values; grows the box
    up and down where nothing was missing.
*   **Reason for Rejection**: Rejected by author: it takes more of the
    neighbours' ink and covers no better than 25% at the ends only.

#### A25: The padded box written into the layer, or as a box edit

*   **Pros**: no change to the writer.
*   **Cons**: MuPDF drops the space between overlapping words; today's writer
    refuses 9% to 55% of values and writes no stand-in (probe 7).
*   **Reason for Rejection**: Rejected on probe 7's numbers; the author took
    the pixel-only region.

#### A26: One upright removal area, with the rules relaxed and nothing else

*   **Pros**: the smaller change to the writer; Redact never refused.
*   **Cons**: our layer loses a neighbouring word for 12 to 38% of values on
    tilted scans; a neighbour's ink blanked for 39 to 59%.
*   **Reason for Rejection**: Rejected by author, who chose both together:
    alone, it thins our layer on every tilted scan.

#### A27: Areas that follow the word, with no rule relaxed

*   **Pros**: every check as strict as today but the half-degree rule.
*   **Cons**: 16% of flat documents still refused in Redact, from lines set
    close.
*   **Reason for Rejection**: Rejected by author, who chose both together:
    alone, it still refuses one flat document in six.

#### A28: A leaning area given to MuPDF

*   **Pros**: one area per word.
*   **Cons**: MuPDF takes a four-corner area by the upright rectangle around
    it, for text and pixels (probe 9).
*   **Reason for Rejection**: Not possible in the vendored build.

#### A29: Levelling a tilted page by turning how its picture is drawn

*   **Pros**: halves the last Pseudonymise refusals at 5 degrees and on the
    imitated phone photos, though not at 2 degrees; no thinning of the layer.
*   **Cons**: the page changes shape; an image file needs an exact turn back.
*   **Reason for Rejection**: Not chosen in drafting: an image file would need
    an exact turn back, and the author took areas that follow the word.

### Foreign text layers

#### A30: Merging the foreign layer with ours, word by word or finding by finding

*   **Pros**: keeps what each reading has that the other lacks; the plan's and
    the HLD's wording.
*   **Cons**: a rule for every disagreement of text, box and existence.
*   **Reason for Rejection**: Rejected by author: wholly one or the other.

#### A31: A dialog, or a setting, to keep the foreign text

*   **Pros**: a foreign reading may be better than ours.
*   **Cons**: by first open the app has used the foreign text; deleting safely
    under their text means pairing their words with our boxes, which is the
    merge; OCR runs in both modes.
*   **Reason for Rejection**: Rejected by author: this phase uses ours only,
    and the setting moves to a later phase.

#### A32: Deleting by the foreign layer's own boxes

*   **Pros**: today's behaviour; no OCR needed for such files.
*   **Cons**: the boxes miss ink (GitHub issue 6).
*   **Reason for Rejection**: Rejected by author: it is issue 6.

#### A33: Refusing a file whose foreign text cannot be deleted cleanly

*   **Pros**: nothing visible is lost and no foreign text stays.
*   **Cons**: a refusal at add, for an unknown share of real files.
*   **Reason for Rejection**: Rejected by author in drafting (T31): the file
    is taken and no foreign text stays.

#### A34: Leaving such a page as it came

*   **Pros**: the file is accepted and nothing visible is lost.
*   **Cons**: marks on that page follow the foreign letters, which is issue 6.
*   **Reason for Rejection**: Rejected by author in drafting (T31): the file
    is taken and no foreign text stays.

#### A35: Removing only the hidden text, by order of drawing

*   **Pros**: no visible letter is lost.
*   **Cons**: unproven; a new way of writing output over another program's
    content.
*   **Reason for Rejection**: Rejected by author in drafting, who chose a rule
    that needs no proof first (T31).

#### A48: Deleting a foreign layer in the OCR worker's layer step

*   **Pros**: the worker that recognises the layer by drawing is not the
    user's.
*   **Cons**: the step's own check fails wherever a visible letter is lost
    with the layer; a failed step brings issue 6 back; a restart reads our own
    layer as foreign; with OCR off the layer would stay.
*   **Reason for Rejection**: The first draft's choice; moved into
    preparation after the review (T30).

#### A56: Testing each text call for visibility on its own

*   **Pros**: it finds an invisible letter that lies under a visible one.
*   **Cons**: two drawings of the page for every text call, inside the add's
    lock; a form typed over a background picture has thousands.
*   **Reason for Rejection**: Not chosen in the second review: the page-level
    test costs four drawings a page, whatever the page holds (T30).

### Stand-ins

#### A36: Refusing the file when a stand-in does not show or read back

*   **Pros**: phase 5's rule; no wrong restores.
*   **Cons**: 5% to 16% of scanned documents refused at best in the probes.
*   **Reason for Rejection**: Rejected by author: no refusal for Pseudonymise
    where Redact works.

#### A37: A redaction box in place of such a stand-in, or a notice

*   **Pros**: the user knows which values cannot be restored.
*   **Cons**: a second look in one mode; one more notice.
*   **Reason for Rejection**: Rejected by author: still write the stand-in,
    and give no notice.

#### A38: Relaxing the two conditions on pages read by OCR only

*   **Pros**: phase 5's promise for typed PDFs is untouched.
*   **Cons**: one mode refuses a typed page and writes a scanned one.
*   **Reason for Rejection**: Rejected by author in drafting, who chose
    everywhere (T35).

#### A39: Relaxing all four conditions of the stand-in check

*   **Pros**: Pseudonymise is never refused by that check.
*   **Cons**: two of the four are the only check in Pseudonymise that a
    marked value's letters are gone, so a letter left behind would be
    exported with nothing to catch it.
*   **Reason for Rejection**: The author's first choice, narrowed by the
    author after the review found it (T35).

### Removing a document

#### A40: Removing its stand-ins with it

*   **Pros**: the table holds no value of a document that is gone.
*   **Cons**: the table never removes a record today, and restore uses every
    record; replies the user already has could no longer be restored.
*   **Reason for Rejection**: The author's first choice, made on a wrong
    statement of phase 5's rule; rejected by author in the review (T40).

#### A41: What the document spread goes with it

*   **Pros**: the project looks as if the document was never added.
*   **Cons**: values hidden in other documents become visible unseen.
*   **Reason for Rejection**: Rejected by author: they stay hidden in the
    other documents.

#### A57: Taking a removed document's values off the list of hidden values

*   **Pros**: the project hides exactly what its remaining marks hide.
*   **Cons**: a value spread to other documents would stop reaching documents
    added later; the same file added again would not get its values back.
*   **Reason for Rejection**: Not chosen in the second review: leaving the
    list alone errs toward hiding, and matches what removal does with the
    table of stand-ins and with other documents' marks (T40).

### Image files

#### A42: A reader, writer and checker of their own for images

*   **Pros**: no PDF in between.
*   **Cons**: marks, Auto, spread and the writer's checks would be built a
    second time; one reader tag names one folder of records.
*   **Reason for Rejection**: Not chosen in drafting: the wrapped page reuses
    marks, Auto, spread and the writer's checks as they are.

### Proof

#### A43: No tolerance in the checker, with placement only reported

*   **Pros**: the leak rule stays exact.
*   **Cons**: fixtures must use words placed better than real ones.
*   **Reason for Rejection**: Rejected by author, who chose a tolerance: the
    fixtures should use words placed as real ones are.

#### A44: A real-engine test of placement with a set line

*   **Pros**: catches an engine change that places words worse.
*   **Cons**: 3 seconds a page in the test run; a line to keep choosing.
*   **Reason for Rejection**: Rejected by author: it adds seconds to every
    test run, and its pass line would be chosen again with each engine change.

#### A45: A tolerance of 1% or 2%

*   **Pros**: closer to "nothing readable left".
*   **Cons**: ordinary placement error on short values goes over.
*   **Reason for Rejection**: Rejected by author, who chose 5%: ordinary
    placement error on short values goes over 1% or 2%.

#### A54: A second build of the app for tests, with the fake engine built in

*   **Pros**: nothing test-only in the shipped files; the build for tests
    already swaps one file, the record's public key.
*   **Cons**: the test build holds no real engine, so parity and the one
    real-engine test need a third build; leak tests would judge a worker that
    is not the one that ships.
*   **Reason for Rejection**: Rejected by author in the second review, who
    chose to replace the engine's file as it is loaded (T45).

#### A55: A standing audit exemption for the OCR code, as phase 6's model code has

*   **Pros**: no change to how coverage is collected.
*   **Cons**: a part of the engine the audit never scores, with no end.
*   **Reason for Rejection**: Rejected by author in the second review: an
    exemption is temporary and names what ends it (T46).

### Other

#### A46: Flags on single words or regions OCR read with low confidence

*   **Pros**: PRD DOC-4's and the HLD's wording.
*   **Cons**: needs scores that tell errors apart, and a review of flags.
*   **Reason for Rejection**: Rejected by author: the scores do not tell
    errors apart. A whole page that was not read is named instead.

#### A47: Matching a misread value to its correct spelling

*   **Pros**: 48.1% of repeats are read the same way twice; the rest would be
    reached.
*   **Cons**: near matches mark the wrong thing.
*   **Reason for Rejection**: Rejected by author for this phase: a near match
    marks the wrong thing.

### The setting

#### A50: No setting for OCR

*   **Pros**: one behaviour; nothing to explain.
*   **Cons**: every existing test and fixture with a picture changes
    behaviour; a user with no scans waits for logos.
*   **Reason for Rejection**: Rejected by author in the review, who asked for
    the setting (T6).

--------------------------------------------------------------------------------

## Risks and Mitigations

| Risk | What is done |
| :--- | :--- |
| Ink left outside a padded region: some on 1% to 3% of values with the chosen padding, and the leak tests accept up to 5% of a value's ink | Accepted by the author. The app's real-engine runs did not record the rate, so the spike's 1% to 3% is the only figure (Appendix C, "Open when this slice closed"). The leak entries, whose words are exact, accept none, or 1% where a stand-in is drawn into an image file's pixels |
| Single digits and letters in comb boxes unread or under-boxed (Q2) | Not solved. The user boxes them by hand, and nothing tells them which were missed |
| Fewer than half of repeated values are read the same way twice | Not solved (non-goal). Auto's stages lost 3 to 6 points of recall to OCR in the spike |
| A place that walks the documents list is missed (T3) | One unit test fails when a file other than the model's reads the list directly; a browser test approves a document while a scan is read |
| A line cut by a strip's edge is read wrongly, with no sign (T8) | Measured in slice S9 (Q4): the cut line's words were read from the strip below the edge and placed there, three of four wrongly, so a mark on one would leave the tops of its letters. Reading strips from the page as drawn stays a future improvement |
| A typed PDF with a logo waits, behind every file added before it (T9, T12) | Accepted by the author. "Read next" moves it forward; the setting turns reading off |
| A page crashes the tab | T15: twice at most, then the user is asked |
| The engine and MuPDF in one worker need more memory than the tab has | M0 measured 2.73 GB at T42's limit, which the author accepted; in the whole app S5 measured up to 3.65 GB, acceptable for now (author, 15 December 2026); T15's engine rule tells the user |
| Reading takes the processor from the user's own work | T42 leaves two cores free. Slice S5 measured a page view's draw at a median of 31.1 ms while a scan is read, against 31.9 ms at rest |
| A decoder meets a hostile picture: MuPDF in the OCR worker, the browser for an image file | Both decoders already read untrusted files today. A crash is a failed page or a refused file (T15, T38); nothing decoded leaves the browser |
| Visible letters lost with a foreign layer; a picture drawn after a typed line taken for a layer (T30, T31) | Listed at approval. Since 19 December 2026 only a letter beside a found one on its line is lost; a line above or below stays. How common either is in real files is unknown |
| An invisible letter under a visible one is not recognised as a foreign layer (T30) | On another line, judged by its own line since 19 December 2026 (leak entry `foreign-layer-covered-line`); on the same baseline, recorded |
| With OCR off, a scan that came with a text layer loses all its text (T6, CUJ 17) | Accepted: marks on that text were issue 6. The user turns OCR on, or boxes by hand |
| The cost of recognising a foreign layer during an add (Q5) | Four drawings a page with a picture, made only where a letter not in render mode 3 lies over a picture, and four for each set of crossed lines (19 December 2026). Measured in slice S6, after pull request 164 and on 19 December 2026; the add's progress shows it |
| A large image file holds the add's lock, and the PDF worker's memory, for tens of seconds (Q6) | Measured in slice S8, and the limit is set from it. A 48-megapixel phone photo is refused at the limit of 40 |
| A cleaned scan is many times larger than the scan, and writing it needs that much memory in the PDF worker (Q7) | Measured in slice S2: the cleaned file 12% larger than its working copy with a mark a page, MuPDF's heap peaking at 1.26 GB of 2 GB. No limit was designed |
| The layer step runs while documents are prepared again, when the project is locked (T19) | It happens when the reader tag moves, twice in this phase. Slice S1 measured the step at 4.2 to 4.6 s on a 100-page scan (5 runs; one 6.5 s) (Q8) |
| A stand-in that does not show or read back restores nothing, or the wrong value (T35) | Accepted by the author, with no notice |
| WebP comes out larger than it went in | Accepted. Each format's size change is recorded in slice S8 |
| The engine's port differs from the Python pipeline | Parity tiers, as in phase 6 |
| Stored words outlive the build that read them (T19) | Their stamp names the engine; nothing re-reads silently |
| Document text in new files (the stored words) | They stay in the project's folder, as the stored page text does; no error code carries text |
| A removed document's working copy and marks stay in an older build's tag folder (T40) | Recorded. There are no users on older builds. Clearing those folders is a future improvement |
| The tests cannot replace the engine's file (Q9) | Proved first in slice S1: they can, and the fallback was not built |
| None of T34's three ways takes our layer out and leaves the stand-ins (Q10) | Tried before slice S2: the third way holds and is built |
| Real files differ from the synthetic set | No real scan was measured. The author checks by hand (Verification Plan) |

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Privacy and security.** OCR makes no request. Its model files are
    assets of the app's build. The stored words hold document text and stay
    in the project's folder, as the stored page text does. The list of files
    removed from a project, with their fingerprints, stays in the project
    record. Error codes and stored outcomes carry no document text. Pictures
    are decoded by MuPDF and, for image files, by the browser. A picture over
    the limit is not decoded for reading (T42); an image file over the limit
    is refused at add, after the browser has decoded it (T38).
*   **Memory.** The OCR worker and the model worker are never alive together
    (T17). The OCR worker holds MuPDF, one document and the engine; M0
    measured that before slice S1, and S5 measured the whole app. The PDF
    worker's memory while it wraps a large image or writes a cleaned scan was
    measured in slices S8 and S2. Appendix C gives each figure.
*   **Time.** 3.2 seconds a page in the spike, on one machine, with four
    threads. Nothing here makes a reading faster; the design keeps the wait
    from blocking other work. Recognising a foreign layer and wrapping an
    image file add to the time of an add by the amounts slices S6 and S8
    measured (Q5, Q6; Appendix C). With four threads the app reads a page in
    3.29 s on the tilted set and 3.20 s on the phone set, and with two in
    4.55 s on the tilted set (slice S5).
*   **File size.** A cleaned scan whose picture was blanked is stored again
    without loss and can be several times larger than it came (Q7; probe 5).
    Slice S2 measured the cleaned file against its working copy, 12% larger
    with a mark a page; a WebP file can be larger too.
*   **Download.** The OCR model files, 12.9 MB, are saved by the service
    worker with the rest of the build, for every account, with OCR on or off.
*   **Offline.** With those files saved, reading works with no connection
    (section 17).
*   **Rollout.** The reader tag moves to `pdf-4` and then to `pdf-5` (T41).
    An older build keeps its own tag folder. The setting is on by default.
    With it off, nothing is read; T7 lists what still changes. There are no
    users, so no other migration is planned.

## Additional Resources

*   The engine spike's report: `phase-7-research/engine-spike.md`, branch
    `claude/awesome-jang-b7c44a`, commit `b80d1ba`.
*   The probes' report: `phase-7-research/probes.md`, branch
    `claude/nervous-swirles-dc2d4f`, commit `5f0861e`.
*   M0's report: `phase-7-research/m0.md`, branch
    `claude/gallant-aryabhata-1f606d`, commit `43813b8`.
*   The measurement of why a Pseudonymise was refused on scans:
    `phase-7-research/pseudonymise-refusals.md`, branch
    `claude/affectionate-sammet-11cba6`, commit `a04e071`.
*   `docs/PRD.md` (DOC-4, DOC-7, DOC-9, RED-7), `docs/HLD.md` (the image row
    of the format table, "How OCR output maps back to the image", D6),
    `docs/Implementation-Plan.md` (the OCR spike, phase 7).
*   [GitHub issue 6](https://github.com/Sahil333/redactorator/issues/6): the
    foreign layer.
    [GitHub issue 148](https://github.com/Sahil333/redactorator/issues/148):
    phase 6's audit exemption.

## Future Improvements

*   **Reading strips from the page as drawn**, for scans stored as several
    pictures (T8's cost).
*   **A setting to keep a foreign layer's text.**
*   **Showing what OCR read** and letting the user correct it, which would
    also reach misread repeats.
*   **A second recognition model for handwriting.**
*   **Viewing a document while it is read.**
*   **TIFF and HEIC**, once the app can write them.
*   **Less memory for the detector**: a smaller input, or reading a large
    page in overlapping tiles, if slice S5 shows either cuts memory without
    losing words.
*   **Ending a region at the nearest gap in the ink**, in place of fixed
    padding. The spike reports 97.6% of values covered by word boxes ended
    that way. It would be a new way of writing output, with its own leak
    fixtures.
*   **Clearing a removed document out of older builds' tag folders.**

--------------------------------------------------------------------------------

## Appendix A: Changes proposed to other documents

The PRD, HLD and Implementation Plan are copies of live documents; these are
proposals to their owner. The designs under `docs/designs/` are written in
this repository, and the slice named in each of their rows makes the change.

| Document | Where | Change |
| :--- | :--- | :--- |
| PRD | DOC-4 | A page OCR cannot read is named to the user and takes hand-drawn boxes; single regions are not flagged |
| PRD | DOC-7, DOC-9 | MVP image formats are PNG, JPEG and WebP; TIFF moves with HEIC to a later phase |
| PRD | RED-7 | An image is written from the cleaned page, in its own format, with none of the input's metadata |
| PRD | RED-3 | "A failed check blocks the export" becomes "A failed check is reported to the user; refusing can be switched on for a rule" (owner, 16 December 2026; warn-never-refuse.md) |
| HLD | D6 | The OCR engine is PaddleOCR PP-OCRv5, mobile detector and Latin recognition model, on WebAssembly |
| HLD | format table, image row; "How OCR output maps back" | OCR reads each picture's own pixels; no 300 dpi page drawing, no deskew; words are stored and written as an invisible layer; the padded region is 25% at each end and 10% above and below |
| HLD | "findings merged", "invisible OCR text kept" | A foreign layer is deleted when the file is added, OCR on or off, and replaced by our reading when OCR is on |
| HLD | "low-confidence OCR regions are flagged", "image pages default to review" | Removed |
| Implementation Plan | phase 7 paragraph and exit | As this design's goals; "no ink left under any padded box" becomes "every pixel of the padded region blank; the outside checker allows at most 5% of a value's ink left outside it (T44), and the leak entries, whose words are exact, allow none, or 1% where a stand-in is drawn into an image file's pixels" |
| Implementation Plan | the OCR spike | Done; candidates, data and result as the spike's report |
| `docs/designs/pseudonyms-and-restore.md` | D21, P23, rule 4 of its check, the list "Text the patch writes no stand-in for", the exit condition | A stand-in that does not show or read back is left as written; where none can be written the value is deleted and nothing is put in its place; a turned run of typed text is removed one area per letter; a letter of the value left in a stand-in's box, the "stray letter" clause, and a visible letter lost, still refuse, and the "other ink" clause no longer does (T28, T35). Slice S7 added an appendix there that says so; since 16 December 2026 each rule that refuses is a warning (warn-never-refuse.md, which added a head note and an appendix there) |
| `docs/designs/accounts-and-offline.md` | section 8, "What is counted" | Image files are documents and are counted; a still-reading document is counted when written; intake fingerprints a file before it applies the allowance, and a file removed from the project and added again keeps its id and uses none (T43). Slice S4 for the last, slice S8 for image files |
| `docs/designs/pdf-leak-suite.md` | the risk rows on issue 6 | Closed by this design; slice S9 edited them, with a pointer to slice S6 |
| `docs/designs/model-stage.md` | P2, "To stay" | Not changed by this phase. GitHub issue 148 asks for that exemption to end |

--------------------------------------------------------------------------------

## Appendix B: Changes after the design reviews

Two design reviews ran, each in five stages with eleven reviewer runs. Their
reports were the author's working files and are not in the repository, so the
ids below are given with what each found. Each review's count is of findings
before duplicates were merged.

### The first review, 13 December 2026

It found 7 Blockers, 77 Majors and 51 Nits, merged into the items below.

| Item | What the review found | What changed |
| :--- | :--- | :--- |
| C1 | Relaxing all four conditions of the stand-in check let a marked letter stay; on a turned typed line a visible neighbour was lost unseen | T35 relaxes two conditions and keeps two; T28 removes a turned typed run letter by letter; G26, CUJ 16, a leak fixture |
| C2 | A page that crashes the tab was read again on every open | T13 and T15: a page is marked before it is read. Changed again in the second review |
| C3 | The first slice started a worker the second built; where the test fake sat was told three ways | One slice, S1; the fake replaces the engine only (section 18, P2) |
| C4 | Existing tests and fixtures changed behaviour | The setting (T6), off in existing tests (T7) |
| C5 | No contracts between slices | P3, "Shapes decided here" |
| M1 | The foreign layer was deleted in the wrong place | T30 to T32: in preparation |
| M2 | The join could race; adding and creating changed for the worse | T14, the operation `joining`; T5 keeps phase 8's flow; every walker of the documents list named in S1 |
| M3 | Thin failure rules | T15 and T24 |
| M4 | Removal and the project's state | T40: the table of stand-ins untouched; marks elsewhere stay |
| M5 | What the picture rule sends to OCR | Section 5's consequences; T10 |
| M6 | The worker rule counted workers | T17 covers the worker in any state; M0 |
| M7 | The notice for unread pages | Section 16: a sentence of its own |
| M8 | Leftover ink not owned up to | G16, CUJ 4 and 9, the first risk row |
| M9 | How a cleaned image file is encoded | T39 |
| M10 | Scope | No piece moves (P1) |
| M11 | The checker's checks undefined | P3 |
| M12 | The plan's gaps | P1 to P5 |
| M13 | Undefined terms, unnumbered decisions, unpinned evidence | Terms; numbered decisions; commits in the head |

Two changes of that revision came from phase 8 becoming this design's base,
not from a review item: T5 keeps phase 8's batch, and the same file added
again keeps its id (now T43). Neither had been reviewed before the second
review.

### The second review, 14 December 2026

It found 5 Blockers, 58 Majors and 58 Nits. The feature part had no Blocker;
all five were in the implementation plan.

| What the review found | What changed |
| :--- | :--- |
| The crash mark could not tell a reload from a crash, and was not saved before the page was read | T13 and T15: the mark carries the attempt, its write is waited for, and a page fails only on its second interrupted attempt; CUJ 8, CUJ 19 |
| A joined document could be sent back to "still reading" after re-preparation | That clause is gone (T41) |
| The same file added again was refused at the free limit | T43: intake fingerprints before it applies the allowance (author) |
| Removing and adding is the only way to read a document again, and a "Read again" command was proposed | Kept as it is (author; T20, A52) |
| Recognising a foreign layer drew the page twice for each piece of text | T30: four drawings a page, with the writer's own device; its wrong case stated |
| Deleting a foreign layer, and the stand-in changes, apply with OCR off | T7 lists what the setting does not turn off, and the tests that change |
| Our layer was found by its font, which stand-ins share | T34: taken out as its own content stream, judged by the stored ranges |
| The project's list of hidden values on removal was unstated | T40: left as it is |
| One stored-words file per document was rewritten twice a page | T18: a file a page |
| Rules told unclearly: the half-degree rule, today's check, "over" and "under", the count, where files are stored | Terms; section 9's table; section 10 in terms of drawing order; T18's layout |
| Sentences that claimed too much: "never refused", "gone", "blank", "behaves as before" | G26, CUJ 11, 13 and 14, T7, Rollout |
| Costs with no measurement: cleaned files, large image files, the processor, the layer step | Q6 to Q8, T42, risk rows; limits are designed only after measuring |
| Rejection reasons named a person and not a reason; decisions without numbers | Alternatives; T41 to T46 |
| How tests replace the engine was told two ways, with no mechanism | T45 (author): the engine's file is replaced as it is loaded; fallback, a global read at start |
| A standing audit exemption was planned for the OCR code | T46 (author): unit-test coverage is counted; an exemption is per file and temporary |
| The plan: S0 and S1 needed each other; shapes undefined; six wrong statements about the code; S1's missing rows | P1 to P4, rewritten |

### The re-check, 14 December 2026

The second review asked for one reviewer to re-check the ten decisions it
rewrote. That reviewer found 1 Blocker, 7 Majors and 5 Nits, each checked
against the code before it was applied.

| What the re-check found | What changed |
| :--- | :--- |
| Blocker. With "reads back" relaxed whole, a letter of a value left inside a stand-in's box was seen by no rule: the other two clauses do not look inside that box | T35: "reads back" is split, and "no letter left" stays a refusal; section 9's table |
| A page was marked before the engine had loaded, so an engine that could not load, or a project closed twice, cost a page | T13: the engine loads first, under a mark of its own; closing in the app takes the page's mark off; T15 |
| MuPDF's redaction rewrites a page's content, so the layer's own stream could not be found at export, and stand-ins sit inside the layer's text | T34 names what must hold and three ways to try; Q10 gates slice S2 |
| The same file added again took its old id, so approving it stopped hiding every value that came from the old document and was not found again | T40: a removed document's values lose the note of where they came from |
| Two copies of a removed file could take one id; nothing took an entry out of the list of removed files | T43: one id, one document |
| Removal gave no order for its deletions; stale stored words met the same file added again | T40's order; T43 clears before it writes |
| Nothing checked that every letter of a foreign layer was gone; a letter at a picture's edge stayed | T31: such letters go by area, and the last check requires all gone |
| White space was judged invisible, so a typed form over a picture lost its spaces and the letters beside them | T30: white space is not judged |
| Smaller points: the size of a page drawing; pictures and drawings under a deleted layer; answers that could not be told apart; a stamp required before any engine answered; "a typed line" | T30, T31, T16 and P3 |

Not taken, on the second review's own advice or the author's:

*   a queue ordered by cost (A53);
*   a "Read again" command (A52);
*   a limit on a cleaned file's size, a cap on a document's pictures, and a
    parser of image headers, before anything is measured (Q6, Q7);
*   a flag in Restore for a stand-in that failed its check, which the
    author's "no notice" covers (A37);
*   a line on scanned documents about comb boxes (A46);
*   checking and keeping the layer page by page.

## Appendix C: What was built

Slice S9 wrote this appendix when the phase closed, on 16 December 2026, from
the pull requests' descriptions and the reports this design names. Read a
description with `gh pr view <number> --json body -q .body`. "Changed from this
plan" is where a piece did something other than the plan said, or more, with
the author's leave where it says so. "Decided from evidence" is what a piece
settled, from what it measured or found, that the plan had left open; each
pull request asked the author to check it.

### The pieces

| Piece | Pull request | Changed from this plan | Decided from evidence |
| :--- | :--- | :--- | :--- |
| M0. Memory and the font | None: the report `phase-7-research/m0.md`, branch `claude/gallant-aryabhata-1f606d`, commit `43813b8` | T22's font is the first construction with a `CIDToGIDMap` stream, and the Helvetica fallback is not built; T21: each word but the last on its line ends with a space code of no width (author, 15 December 2026) | The `CIDToGIDMap` stream over `/Identity`, which gave MuPDF's font warnings; MuPDF.js's `StructuredText.walk` cuts characters beyond the Basic Multilingual Plane, and a word holding one is recorded `unplaced` (the author left `walk` alone) |
| S0. The outside checker and the fixtures | 150 (`b3992dc`) | S0's table gained the switch that skips an entry until its slice merges (`since`), in `leakVectors.ts`, `leak-suite.spec.ts` and `redact-unchanged.spec.ts`. P3's measure of ink (author): the paper read around each value, ink removed when moved by half its contrast, the stored samples read too, no stream may still hold the picture, and the fixtures' colour rule. The manifest's control for an entry with `words` runs on the fixture with those words as an invisible layer (author). T38 converts a colour profile to sRGB (author) | The pieces `image-data` allows, from what MuPDF and Chrome write; tolerance 0 on every new entry; JPEG pictures in a PDF held to 8 levels; an entry run in no mode waits for both slices; the fixtures' JPEGs at quality 98 with no chroma subsampling; pure blue ink on cream; `page` counted from 1 and `picture` as the index among the pictures a page draws |
| S1. Reading end to end, with the fake engine | 154 (`4c4e2c0`) | Q9 answered: the fake replaces the engine's file, which the worker imports with a dynamic `import()`; no fallback. Shapes beyond P3: the worker's `ready`; `ocrStarted.done`; `ocrStopped`'s page; `documentPrepared.unread`; `documents.add` returns the documents still to be read. The author kept OCR on by default although no engine shipped until S5 (15 December 2026) | Picture keys without MuPDF.js's `loadImage`, which keeps every image until the worker ends; T24's "no picture pixel changed" as stream digests; the working copy open once at a time in the layer step; the queue halts while any document is prepared again; the join refuses every command that starts an operation; lines of a page's second picture numbered on from its first's; the Settings section "Reading"; a failed page keeps no words, a page failed at the layer step keeps them |
| S2. Selecting and deleting on OCR text | 156 (`2cb7b5d`) | Q10 answered by the third way, one Redact annotation a page with a quad point a layer character; the half-degree part of T27 moved to S7, and a leaning box's type runs along its line (author, 15 December 2026); `dot`, `corners`, `along` and `level` moved verbatim into `engine/pdf/geometry.ts`; `E2E_SIGN_IN_PORT` and `E2E_RAZORPAY_PORT` | A name of two words gets a box and a type a word; opening a document reads its stored page texts for the OCR ranges and makes them again when missing; a new rule finds a letter of our layer left (`check-failed`); until S6 a scan with a foreign layer read with OCR on failed closed with `extra-text-removed` |
| S3. Auto, spread and the heavy-worker rule | 160 (`295e19f`) | The published state "paused", which P3 has and S1 left out; `runEnded.unread`, not in P3; the pause kept apart from the update's halt; a layer step of a document prepared again waits while the model runs | Only the document being read shows "Paused while Auto runs"; pages not read after a reload are taken from the stored words; a page paused between its two tries keeps its first try's mark; recall measured with the app's default kinds and the spike's four packs |
| S4. Removing a document | 161 (`5c1852d`) | T40: a failed delete is tried again at the next opening, and the working copy and original are deleted once the record has landed; T43: a second held id with the same fingerprint goes to a second copy; the Session's `found` map of stand-ins drops the removed document while the table keeps every record (author) | A stop for a page interrupted twice goes with its document, and the queue reads on; at the free limit a held file shows no "Preparing…" row; the project record's version stays 3, as P3 says |
| S5. The engine | 157 (`c170a8c`) | `engine/ocr/limits.ts` holds T42's `MAX_SIDE`; the OCR zone is checked with the WebWorker library; no audit entry was needed, as the first parity tier reaches every file of `engine/ocr/paddle/`; `pnpm parity` reads the phase 7 data as `<REDACTORATOR_DATA>/ocr`, a link | Departures from the spike, made in the Python reference too: colour pictures read in colour, sizes rounded half to even, a turned crop's words placed down its box, a word placed by the straightened box's width, no cap of 1,000 boxes; a bilinear warp; tolerances of 1 level for resize and warp, as OpenCV 5.1 changed both, and 0.001 px for boxes, which OpenCV computes in 32-bit floats |
| S6. Foreign layers | 159 (`8383c46`) | `hadLayer` is not stored: `hadForeignLayer(removed)` reads the removal kinds (author); `writeAndCheck` takes `hadLayer`; the stamp of `ocr-foreign-stamp.pdf` set to render mode 0; four fixtures with no entry; the manifest's control judges a phase 5 scan with `words` as it is; `pseudonym-refused-picture-over-benedict` became an entry with no mark (author, 15 December 2026); reader tag `pdf-5` | Only the area the letters reach is drawn, clipped to the page; no drawing where no letter outside render mode 3 lies over a picture; a found letter and a visible one at the same place told apart by count; a probe showed T30's mistake of an invisible letter under a visible one, and a test of each overlapped letter was recommended and not built (author left it) |
| S7. Stand-ins | 163 (`1a5fc45`) | T28's leaning box with its type for Redact on a turned typed line, and CUJ 16's Redact case (author, 15 December 2026); `refuseUnwritable` removed; `StandInPlace.quad` and `StretchLines.slices` in `write/common.ts` and `visible.ts:shows` removed (author allowed); `replace.ts:writtenLetters`; `tests/parity/refusals.test.ts` in `pnpm parity` | The stand-in goes in the widest run that can take one; `written` lists only stand-ins found in the file; the leaning box a stand-in is read in runs 0.25 of its size below the baseline and 0.75 above; T36 needed no new code; the Redact box on a turned typed line is the letters' own box, with no padding; a letter counts as deleted by a stretch's ink band only when centred in it |
| S8. Image files | 165 (`304685c`) | T38: any page drawn at 50 million pixels at most (author); T39: the check on the final bytes (author), with a noise floor of 21 levels; Q6 measured and the limit kept (author, 16 December 2026); the outside checker follows Chrome on orientation tags and converts Display P3; `outside` 21 for JPEG; a tolerance of 0.01 where a stand-in is drawn into an image file's pixels; image entries recorded in `redact-unchanged.spec.ts` by a digest of their pixels | Chrome applies an orientation tag in a PNG's `eXIf` chunk and not in a WebP's `EXIF` chunk; the JPEG check's noise floor; `unsupported-file` for an image Chrome cannot decode; asked and left open: a Pseudonymise on a picture can blank pixels outside T26's slices, under a stretch's line boxes; a picture wider than Chrome's canvas limit and under 40 million pixels was not tried |
| S9. Mixed pages, strips and the documents | 169 | A fixture for CUJ 12, `ocr-card-in-letter.pdf`, as none of S0's held a picture inside a typed page: picture-meta's visitor pass pasted into a typed letter, so its entries' words read it; `fixtures/ocr-strips.json` beside the strips fixture, with each word's ink box; the fake engine records the size of the pixels it is handed; the strips' test runs first in `ocr.spec.ts` and needs no data folder | A word read on a strip counts on the word its upright box overlaps most; on the line an edge runs through, every word was read from the lower strip and placed below the edge, and the upper strip gave only a ")" (Q4) |
| Preparation's picture check, by digest | 164 (`96e0fbf`) | "No picture pixel changed" is judged before and after T31's passes, in the same document, by digests of the image objects; the last check compares places only (author's option (a), 15 December 2026). Given up: noticing preparation's steps 7 or 8 change a picture's pixels on a page with a layer. `engine/pdf/digest.ts` is shared with the layer step | T31's passes change no picture stream; steps 7 and 8 rewrite every picture's stored bytes, so the saved copy cannot be compared by bytes; a drawn picture is tied to its object by MuPDF's own identity |
| "No letter left" widened, "other ink" out | 167 (`e454a48`) | T35 (author, 16 December 2026): "no letter left" counts every letter in a stand-in's box or the value's removal areas, whether the page had it there or not, and "other ink" no longer refuses; a leak entry, `ocr-value-in-two-pieces` | MuPDF's reader takes a copy of a letter drawn just after it for the letter itself; the cases found and left (below); one false finding the widened rule adds |
| Warn, never refuse | 168 (`a9b916a`) | The owner's decision of 16 December 2026 (`warn-never-refuse.md`): every rule of the check on a written file runs and its failure gives the file out with a warning; `checkRules` holds one switch a code; refusals at add stay; `REVIEW.md` step 3 and the typescript-rules skill rewritten | At most 20 findings a file, the rest counted; a written file with no pages stays an error; an image file's check gives a finding of the whole file; the outside checker does not confirm three of the `extra-text-removed` warnings in the leak suite |
| A public report refused at add | 194 | The owner's feedback of 19 December 2026: a report's cover, a placeholder covered by a white box with its replacement typed over it, over a picture, was refused with `prepare-failed`. T31's areas are cut clear of the letters that stay, and what an area takes is counted by MuPDF's own rule; T30 judges a letter whose box another line's letter overlaps by its own line's ink (both owner's go-ahead), with the other sets' lines taken out of its drawings (found in this piece's own review: a heading drawn twice 0.3 points apart lost both copies without it; `ocr-twice-drawn.pdf` and its browser test); a leak entry with no mark, `foreign-layer-covered-line`; a refusal says its step, and the page where one page refused it (`engine/pdf/prepare/refusal.ts`; owner, the same day), which the app does not show | Covered text over a picture already counts as a layer, and stays so (owner); the areas took the 13-point line above the 9-point placeholder, as its boxes reach 1.2 points into that line's; with the areas alone the file prepared, but kept one placeholder letter and lost the replacement's comma, both judged by another line's ink; testing the lines whose boxes meet none of each other's together keeps a scan whose every letter is crossed at about its time before (Q5), against 4 times for a line at a time |

### Every measure the phase recorded

Each number is given as its source gives it. "Before" and "after" pairs come
from one source measured side by side; measures taken differently are kept in
rows of their own.

| Measure | As its source gives it | Where, and on what | Source |
| :--- | :--- | :--- | :--- |
| Tab's memory, engine and MuPDF in one worker (Q1) | 2.73 GB at the peak, median of three runs (2.69 to 2.85); 2.47 GB without MuPDF; the spike's 2.36 GB reproduced as 2.34 GB; a 100-page PDF of 121 MB open: 2.68 GB | Chrome 158, headless, Apple M3 Pro 18 GB, four threads; a bare page reading pictures 3,300 pixels square, the reproduction on the spike's pages of 2,634 by 3,629 | M0's report |
| Tab's memory, the built app | 2.96 GB on the tilted set, 3.65 GB on the phone set (pictures of 2,891 by 3,647 scaled to 2,616 by 3,300), 2.98 GB with two threads; 0.97 GB with OCR off and the same file added | Chrome 159, the built app, 40-page PDFs of the spike's pictures; renderers and the graphics process above rest, macOS `footprint` | 157 (S5) |
| Seconds a page, four threads | 3.29 (tilted set), 3.20 (phone set), median of pages 2 to 39; the spike: 3.2 | As above | 157 (S5) |
| Seconds a page, two threads | 4.55 (tilted set) | As above | 157 (S5) |
| The wait for a document with one small picture | 0.81 s from add to join, against 0.09 s for the same letter without it, the engine's load and self-test included | A typed letter whose only picture is a logo of 240 by 80 pixels | 157 (S5) |
| A page view's draw during a reading | Median 31.1 ms while a 10-page scan is read, against 31.9 ms at rest | A 30-page typed letter, five pages each | 157 (S5) |
| Words the app reads against the spike's reading | 13,155 against 13,192 (tilted set), 13,143 against 13,148 (phone set); 3,184 and 3,067 in the same place within 2 px; about 9,700 of the same text a median 4.2 px away (90th percentile 7.3 px); about 300 a set read by one side only | The same 80 pages, the app scaling them to 3,300 pixels | 157 (S5) |
| The engine's files | 12.9 MB: 4,826,518 and 8,042,023 bytes | `engine/ocr/assets/` | 157 (S5) |
| Spaces read between words | Between 93.5% and 94.8% of neighbouring words with the gaps alone; 99.6% to 99.7% with a space code of no width | PaddleOCR's words on the spike's pages, read back through MuPDF | M0's report |
| The layer step (Q8) | 4.2 to 4.6 s a step (5 runs; one 6.5 s); 9.4 to 10.5 s when one word a page fails its read-back; 2.3 to 3.8 s for an 8 MB scan of the same words | Node, M3 Pro, the worker's MuPDF build; a 100-page scan of 127 MB, grey pictures of 2,550 by 3,300, 300 words a page at 2 degrees | 154 (S1) |
| A cleaned scan's size and memory (Q7) | One mark a page: the working copy of 60.9 MB written as 68.3 MB (+12%) in 24 to 28 s, MuPDF's heap from 81 MB to a peak of 1.26 GB. No mark: 60.4 MB in 17 to 18 s, peak 0.46 GB. The heap's ceiling is 2 GB; in one process that also prepared and layered the scan it reached 1.96 GB | Node, M3 Pro; 100 grey JPEG pages of 2,550 by 3,300, 300 words a page | 156 (S2) |
| Recognising a foreign layer at add (Q5), as S6 measured it | Preparation of a typed form over a background picture: 170 to 290 ms with no layer, 310 to 435 ms with a render-mode-3 layer. A 100-page scan: 1.2 to 2.1 s with no layer, 11.9 to 18.2 s with a render-mode-3 layer, 40.3 s with the layer drawn under the picture. Run after the other cases, MuPDF's heap ran out once | Node, M3 Pro, the worker's MuPDF build; pages of 612 by 792 points, each a 2,550 by 3,300 grey JPEG with 50 lines of 10 words; three runs | 159 (S6) |
| Recognising a foreign layer at add (Q5), before and after pull request 164 | Typed form, no layer: 312 to 393 ms before, 332 to 386 ms after; with a layer: 667 to 693 ms, 465 to 500 ms. 100-page scan, no layer: 1.37 to 1.42 s, 1.39 to 1.51 s; render-mode-3 layer: 4.1 to 7.0 s, 3.7 to 4.8 s (one run 7.1 s); layer under the picture: 50 s, 46 s (one run each). The picture work on the layered scan: 3.3 to 5.2 s and 200 decodes, 0.37 to 0.54 s and none. The heap ran out in no run | The same files and machine, the two trees side by side at a load average of 5 to 8 | 164 |
| A large image file's add (Q6) | 12 MP, 4.4 MB: add 2.8 s, peak 0.97 GB, drawn in 0.26 s, export with one box 3.5 s. 24 MP, 8.8 MB: 5.3 s, 1.59 GB, 0.82 s, 6.0 s. 40 MP, 14.6 MB: 8.4 to 8.9 s, 1.8 to 2.1 GB, 1.36 s, 10.5 s; 2.5 GB at the peak of its export. 48 MP, 17.4 MB: refused in 0.3 s at 0.61 GB. Idle: 0.37 GB | Chrome 159, headless, Apple M-series, pixel ratio 1; made-up photo-like JPEGs; resident memory of the renderers, page and workers | 165 (S8) |
| A large image in Node, before S8 | 10 to 35 seconds and 1.5 to 1.7 GB for a 48-megapixel picture | Node | Probe 5 |
| An image file's change outside its regions | PNG and WebP 0; JPEG 21 (picture-meta) and 20 (picture-sideways); Display P3, 1 in PNG and WebP and 25 in JPEG | The fixtures, input as the outside checker reads it against the download | 165 (S8) |
| An image file's size, input to cleaned (Redact) | PNG 0.42× to 0.84×; JPEG fixtures 0.40× to 0.45×; WebP 1.26× to 4.38×; made-up JPEG photos of 12, 24 and 40 MP at quality 90: 1.23×, 1.29×, 1.32× | The fixtures, which carry metadata, and the photos above | 165 (S8) |
| Auto's recall, scans against typed forms | Patterns / model / either. Typed: 0.310 / 0.532 / 0.840. Tilted 2 degrees, read by the app: 0.312 / 0.546 / 0.813. Phone photos: 0.302 / 0.565 / 0.821. The spike, every kind on: typed 0.310 / 0.591 / 0.895; scans 0.341 / 0.595 / 0.873 and 0.324 / 0.624 / 0.885 | 487 labelled values on 40 pages of 34 forms; Auto with the app's default kinds and the packs universal, US, India and Finance; the phone set measured in a second run | 160 (S3) |
| Values refused after S7 | Per value / page / document. Redact: 0 / 0 / 0% on every set. Pseudonymise: level 0.3 / 3.0 / 5.3%, 2° 1.2 / 10.4 / 15.8%, 5° 1.6 / 13.4 / 23.7%, phone 1.8 / 12.1 / 21.1%; 2, 8, 11 and 12 values, all `stand-in-missing`. Probe 9's best (LEANTRUS) beside it: 0.3 / 3.0 / 5.3%, 1.0 / 9.0 / 13.2%, 1.9 / 9.0 / 15.8%, 1.6 / 7.6 / 10.5% | `refusals.test.ts` under Node: the pages probes 8 and 9 ran, 681, 681, 681 and 678 values on 67, 67, 67 and 66 pages, each value written alone | 163 (S7) |
| Why a Pseudonymise was refused | S7's 33 reproduce exactly, all by "other ink" on another of our stand-ins; a value written as one stand-in never refused (2,609 values), one written as two or more refused 33 times in 112. All of a page's values at once: documents refused 7.9 / 18.4 / 34.2 / 34.2% (pages 3 of 67, 8 of 67, 14 of 67, 13 of 66); Redact none | The same pages; the check with a recording listener | The report `phase-7-research/pseudonymise-refusals.md` (`a04e071`) |
| Documents refused, before and after pull request 167 | Level / 2° / 5° / phone. Each value alone: before 5.3% / 15.8% / 23.7% / 21.1% (2, 8, 11, 12 values), after 0 / 0 / 0 / 0. A page's values at once: before 7.9% / 18.4% / 34.2% / 34.2% (3, 8, 14, 13 pages), after 0 / 0 / 0 / 0. Redact 0 before and after | The same pages, 38 documents a set; "before" is `main` at `96e0fbf` | 167 |
| OCR's word box against the printed text | The printed size over the box's height: median 0.84, 0.81, 0.81 and 0.77 on the four sets | The same pages | 167 |
| A scan stored as strips (Q4) | Strips: 122 words, 119 read, 3 read wrongly, none lost, none with more read on it, none read off a word. One picture: 122 read. The three are on the line the edge cuts: "Insurance" read "insurance", "HQ-77310-B" read "HQ-773" and "10-B", "renewed" read "rerewed" with a ")" from the upper strip; that line's words were placed at rows 640 to 668, their ink running from 630 to 655. Near the two edges between lines no word differs. Seven runs in this slice read the page the same | Chrome, the built app, the real engine; `fixtures/ocr-strips.pdf` against the same page as one picture made from its strips' pixels | 169 (S9) |

Since pull request 168, `refusals.test.ts` counts a written file's first
finding as the refusal it would have been, so its shares stay comparable; it
has not been run since.

### Open when this slice closed

*   **Smaller stand-ins on scans.** A stand-in on a scan is written at its word
    box's height (T36), larger than the printed letters (above, 0.77 to 0.84).
    Writing it smaller needs a size key in the vendored MuPDF's patch 0006 and
    a rebuild of the library. The author asked for it on 16 December 2026; it
    comes after this slice.
*   **Cases found and left by the author's decision** (pull request 167, "found,
    not fixed"): crafted PDFs in which one letter of a value stays: a copy of
    the value's first letter drawn just before it; a first letter almost
    without width with a merged copy beside it; a Type3 font with a flattened
    box and a merged copy above; a value's last letters of zero advance width.
    One rare false finding: a one-letter narrow value given a stand-in with a
    doubled character. And T30's known mistake: an invisible letter under a
    visible one stays.
*   **A strip's edge through a line** (Q4): that line's words are placed below
    the edge, so a mark on one leaves the tops of its letters in the picture,
    and nothing tells the user. Reading strips from the page as drawn stays a
    future improvement.
*   **Ink left outside a padded region.** The app's real-engine runs did not
    record the share of values with ink left outside their region; the spike's
    1% to 3% is the only figure (first risk row).
*   **Questions earlier pull requests raised that this design does not
    settle:** loading the engine has no time limit, and the recognizer's batch
    width no cap (157); `ocr-engine.spec.ts` checks the real engine's words,
    not their boxes (157); a Pseudonymise on a picture can blank pixels outside
    T26's slices, under a stretch's line boxes (165); a picture wider than
    Chrome's canvas limit and under 40 million pixels (165); the outside
    checker does not confirm three of the `extra-text-removed` warnings
    (168); `text-over-foreign-layer` may name text over a shape as visible text
    (159).
*   **Tests known to fail now and then**, with no cause in the slice at hand,
    as the session that planned this slice counted them:
    `spreading.spec.ts:522`, about 2 runs in 5 on `main` alone;
    `reading.spec.ts:113`, about 1 in 12, and its CUJ 19 case, about 2 in 16
    (pull request 161 saw the latter run alone: its helper reads a project
    file while it is being written); `resolver.test.ts`,
    `service-worker.spec.ts`, `account-sign-in.spec.ts` and the leak suite's
    preparing tests only while other worktrees are testing, each passing when
    run alone.
*   **The check left to the author by hand** (P5): one flatbed scan, one phone
    photo and one scan with another program's layer, each taken through add,
    Auto, Redact, and Pseudonymise with restore. The tests use program-made
    pages and fixed words, so they do not show how well the engine reads real
    files.
*   **Appendix A's changes to the PRD, HLD and Implementation Plan** wait for
    their owner.

--------------------------------------------------------------------------------

## Appendix D: Selection by character on scans

The author tested the built phase by hand on 17 December 2026 and asked for a
selection on a scan to be made by letter, the whole word only on a double click,
as on typed PDFs: their example was "MUTHULAKSHMI/SBIN", which OCR reads as one
word. They chose to store each letter's place as the reader found it, and to
measure first. This appendix holds that measure (Stage 1), written before the
code, and what was built from it (T25, T26, T47).

### The question

Do the recogniser's time steps place the edges between a word's letters better
than cutting the word's box into equal parts?

### How it was measured

*   **Data.** The program-made sets of the engine spike (`sets/` in the data
    folder): `s1-t0` level, `s1-t2` and `s1-t5` tilted 2 and 5 degrees,
    `s2-phone` imitated phone photos; 214 pages each, pictures of the
    synthetic forms phase 6 measured on. Each page's file gives the map from
    the typed page to the picture, and each page's `.ink.png` gives, for each
    pixel of text ink, the letter it belongs to.
*   **Reading.** The Python reference of the engine (`tools/ocr/reference.py`),
    which the app's port matches in the parity tier, read every page scaled as
    the app scales it (T42, by its box average), and kept, for each line, its
    crop's map and each character's run of time steps.
*   **The truth.** Each letter's box as MuPDF reads it in the typed PDF, taken
    through the page's map into the picture and through the line's crop into
    the straightened line; the true edge between two letters is halfway between
    the first's right side and the second's left side, at the middle of their
    height.
*   **The words.** Every word the engine read right (its text the same as a
    word of the typed page whose centre lies inside it) with two letters or
    more, and every edge between two of its letters. Lines the reader turned a
    quarter, 153 to 209 a set, were left out.
*   **Errors** are along the line, as a share of the line's height (the
    straightened crop's height, which is the word box's height).
*   **Cuts.** Each edge is cut twice: with the letters before it marked and with
    the letters after it marked. A cut leaves ink when more than 5% of any of
    the three marked letters nearest the cut lies on the unmarked side of the
    blanked part's end, and blanks the neighbour when more than 25% of any of
    the three unmarked letters nearest it lies on the marked side. Only the
    position along the line is judged; across it, the 10% padding is
    unchanged. Letters of fewer than 5 ink pixels are not judged.

### The edge between two letters

Median / 90th / 99th percentile of the error, as a share of the line's height.

| Set | Words | Edges | (a) Equal parts of the word's box | (b) The steps: halfway, and half a step on (T47) |
| :--- | ---: | ---: | :--- | :--- |
| `s1-t0`, level | 64,611 | 288,562 | 0.072 / 0.195 / 0.387 | 0.042 / 0.107 / 0.172 |
| `s1-t2`, 2 degrees | 64,300 | 287,063 | 0.069 / 0.188 / 0.373 | 0.042 / 0.105 / 0.170 |
| `s1-t5`, 5 degrees | 64,458 | 288,018 | 0.069 / 0.187 / 0.369 | 0.042 / 0.106 / 0.171 |
| `s2-phone` | 63,797 | 285,536 | 0.065 / 0.174 / 0.340 | 0.042 / 0.104 / 0.168 |

(b) is better than (a) at the 90th percentile on every set, by about 45%, so
the work went on. The other rules the steps support, at the 90th percentile on
the four sets in the same order:

| Rule | 90th percentile |
| :--- | :--- |
| Halfway between the two letters' steps, no half step on | 0.147, 0.146, 0.144, 0.142 |
| Halfway between the end of the first letter's run of steps and the start of the second's, half a step on | 0.108, 0.107, 0.108, 0.107 |
| Half a step before the second letter's step | 0.158, 0.149, 0.150, 0.137 |
| A step and a half after the first letter's step | 0.155, 0.150, 0.149, 0.144 |

The rule chosen, (b), is the best of these on every set; the second row comes
within 0.003 of it, as the recogniser gives most letters at one step only. (b)
is also the rule the word's own ends already follow (T47).

### Cutting at the edge

The share of cuts, in percent, that leave more than 5% of a marked letter's ink
outside the blanked part, and that blank more than 25% of the unmarked
neighbour; 577,124, 574,126, 576,036 and 571,072 cuts a set. "True edge" cuts
at the truth itself: what ink and blur alone leave.

| Cut at | Padding at the cut | Level | 2 degrees | 5 degrees | Phone |
| :--- | :--- | :--- | :--- | :--- | :--- |
| (a) equal parts | none | 28.0 / 13.5 | 28.8 / 13.5 | 28.8 / 13.4 | 30.8 / 13.6 |
| (a) equal parts | 4% of the height | 17.4 / 22.6 | 17.5 / 23.1 | 17.5 / 23.0 | 18.3 / 24.2 |
| (b) the steps | none | 16.6 / 3.7 | 18.0 / 4.0 | 18.0 / 4.0 | 22.2 / 5.0 |
| (b) the steps | 2% | 10.3 / 6.7 | 11.2 / 7.2 | 11.2 / 7.3 | 14.2 / 9.0 |
| (b) the steps | 4% | 6.1 / 11.3 | 6.6 / 12.3 | 6.6 / 12.2 | 8.5 / 15.0 |
| (b) the steps | 5% | 4.6 / 14.5 | 4.9 / 15.5 | 4.9 / 15.4 | 6.4 / 18.9 |
| (b) the steps | 10% | 0.8 / 38.3 | 0.9 / 40.7 | 0.9 / 40.4 | 1.3 / 45.6 |
| True edge | none | 0.1 / 0.0 | 0.2 / 0.0 | 0.1 / 0.0 | 0.3 / 0.0 |

The same cuts of (b) at the harder thresholds: more than a quarter of a marked
letter's ink left, and more than half of the neighbour's blanked.

| Padding at the cut | Level | 2 degrees | 5 degrees | Phone |
| :--- | :--- | :--- | :--- | :--- |
| none | 3.7 / 0.3 | 4.0 / 0.3 | 4.0 / 0.3 | 5.0 / 0.5 |
| 2% | 1.9 / 0.7 | 2.0 / 0.7 | 2.1 / 0.7 | 2.6 / 1.1 |
| 4% | 0.9 / 1.4 | 0.9 / 1.5 | 1.0 / 1.5 | 1.3 / 2.3 |

**The padding chosen: 4% of the word's height at an end inside the word**
(T26). With none, one cut in six to one in five leaves more than 5% of a marked
letter's ink, and one in 20 to 27 leaves more than a quarter of it. At 4% those
fall to 6.1% to 8.5% and to 0.9% to 1.3% of cuts, and a neighbour loses more
than half of its ink about as often as a marked letter keeps a quarter of its
own. The cost
is that a neighbour loses more than a quarter of its ink in 11% to 15% of cuts,
against 4% to 5% with none. 4% of a word box is about 5% of the printed
letters' height (Appendix C: the printed size over the box's height is 0.77 to
0.84). Both rows go to the author with the pull request.

Today's rule blanks the whole word's padded region, so it leaves none of the
marked letters' ink and blanks every unmarked letter of the word.

### The app's own reader, after the change

The app's TypeScript reader (`engine/ocr/paddle/`, with the shipped models on
ONNX Runtime Web under Node, one thread, as the parity tier runs them) read
every fourth page of each set, 54 a set, with the app's scaling, and its words'
stored `edges` were judged as above, the blanked part's end placed as the
writer places it (along the word box's upper edge, from its upper start).
Beside each, Stage 1's forecast for (b).

| Set | Edges | Error, median / 90th / 99th | Cuts leaving more than 5%, none / 4% | Forecast | Neighbour more than 25%, none / 4% | Forecast |
| :--- | ---: | :--- | :--- | :--- | :--- | :--- |
| Level | 75,694 | 0.042 / 0.107 / 0.170 | 16.9 / 6.2 | 16.6 / 6.1 | 3.7 / 11.4 | 3.7 / 11.3 |
| 2 degrees | 75,315 | 0.042 / 0.106 / 0.169 | 18.4 / 6.8 | 18.0 / 6.6 | 4.2 / 12.6 | 4.0 / 12.3 |
| 5 degrees | 75,505 | 0.041 / 0.105 / 0.168 | 18.2 / 6.6 | 18.0 / 6.6 | 4.0 / 12.3 | 4.0 / 12.2 |
| Phone | 75,064 | 0.041 / 0.104 / 0.166 | 23.0 / 8.8 | 22.2 / 8.5 | 5.1 / 15.5 | 5.0 / 15.0 |

At 4%, more than a quarter of a marked letter's ink is left by 0.85%, 0.98%,
0.92% and 1.25% of cuts. Of the words read right with two letters or more, 0, 3,
9 and 4 a set carried no edges, their steps falling out of order inside the
word, and are cut at equal parts. On the phone set the share along the
straightened crop is laid along the page's box (T47) and the numbers hold.

### What was built

*   The recogniser gives each word of two letters or more its `edges`
    (`recognizer.ts`, `letterEdges`), and they pass with the word to the stored
    words, the layer step and the OCR ranges of the page's text. The layer
    writes such a word with `Tz` before each letter (T21); a word without edges
    is written byte for byte as before.
*   `selectionPieces` no longer grows a range to whole words (T25). A double
    click needed no change: `wordAround` takes the run of letters between our
    layer's spaces.
*   The writer's region for a mark on part of a word is
    `common.ts:markedRegion`, with `PAD_INNER` 4%; a mark on a whole word takes
    the same path with the same numbers as before, and every earlier leak
    entry's recorded Redact output is unchanged.
*   **Proof.** Six leak entries, `ocr-part-first`, `-middle` and `-last` on
    `fixtures/ocr-part-level.pdf` and `ocr-part-tilt-5.pdf`, in Redact and
    Pseudonymise: the marked letters' ink gone (`ink`, tolerance 0), the
    picture unchanged outside the part's slices, where most of the word's other
    letters lie, and the marked text in no text of the file (`absent`). Browser
    tests in `scan-redact.spec.ts`: a drag inside a word takes only the letters
    dragged over and only their part is blanked; a double click takes the word.
    `layer.test.ts` reads each letter of a word with edges back at its place
    within half a point at 0, 2 and 5 degrees; `recognizer.test.ts` holds the
    rule.
*   **Changed by the author's leave (17 December 2026).** A leak entry's word
    may carry `edges`, and an entry's `since` may be `T47`
    (`tests/oracle/tests/test_manifest.py`). A mark may be
    `{ page, drag: [x0, y0, x1, y1] }`, a drag from one point to the other:
    `ocr-value-in-two-pieces` relied on whole words, its drag running down from
    the middle of one piece to the middle of the other, and now drags from the
    first piece's first letter to the second's last, with the same output.
*   **A bug found on the way:** `layerWords` (`engine/core/stored/ocr.ts`) kept
    only a stored word's text, box, line and score, so no edges would have
    reached the layer; it now keeps every field but `unplaced`.
*   **Left.** A cut whose edge the reader placed badly leaves ink that no
    check sees: at 4%, more than a quarter of a marked letter's ink in about 1
    cut in 100 (above). Words read before this change have no edges and are cut
    at equal parts, where more than 5% of a marked letter's ink is left by 17%
    to 18% of cuts even at 4% padding. On a tilted line the upright boxes of
    two neighbouring letters overlap near their edge, and a drag that starts or
    ends there takes the earlier letter. Auto's findings on part of an OCR word
    are cut the same way as a hand mark.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

**How paths are written.** A path is given in full the first time it appears
in a table cell. A bare file name after it is in the same folder as the path
before it. The second column says whether the row's files are made or
changed; a row never mixes the two.

### P1. The order of the work

**(author)** The parts every later slice stands on come first, and the real
engine comes after them. Browser tests in every slice replace the engine with
a fake that returns fixed words (T45). The real engine arrives in S5 and runs
only in `pnpm parity` and in one browser test. S6 to S8 do not need it; S9,
the last slice, does. No piece of the phase moves to a later phase **(author,
review)**.

| Step | What it gives | Needs |
| :--- | :--- | :--- |
| M0 | Two answers and no product code: the tab's memory with the engine and MuPDF in one worker (Q1), and whether the layer's font reads back (Q3) | nothing |
| S0 | The outside checker's new checks, and the fixtures, judged by the checker's own tests | nothing |
| S1 | Reading end to end with the fake engine: the setting, the pictures list, the still-reading state, the queue, the OCR worker, the stored words, the layer step, the join, the documents list | M0, S0 |
| S2 | Selecting and deleting on OCR text; our layer removed at export; the first leak entries run | S1, and Q10 answered |
| S3 | Auto and spread on OCR text; the heavy-worker rule; the notice with Auto's result | S2 |
| S4 | Removing a document; the same file again | S3 |
| S5 | The engine: PaddleOCR in the worker, parity, measures | S1, M0 |
| S6 | Foreign layers, in preparation | S2 |
| S7 | Stand-ins: the narrowed check, turned typed lines, OCR text | S2 |
| S8 | Image files | S2 |
| S9 | Pages that mix real text and pictures; strips; the last measures and the documents | S5, S6, S7, S8 |

**The re-check the second review asked for** was run on 14 December 2026, on
the ten decisions that review rewrote. Appendix B lists what it found and
what changed. One question it raised stays open and gates a slice: how our
layer is taken out at export (Q10), which is settled before S2 starts.

### P2. Rules for every slice

*   **Base.** `main` at `087cf66` or later. Each slice is built in its own
    session and worktree. It runs review loops, each followed by its fixes,
    until a loop reports no finding.
*   **Order.** Slices run one at a time, in the order of the table. S5
    changes only `engine/ocr/`, `tools/ocr/`, the parity tests and the
    build's settings, so it may run beside S2, S3 or S4. Its measure of
    Auto's recall waits for S3.
*   **A slice's table is the expected list.** A slice changes an unlisted
    file when `pnpm test` needs it, and names it in its pull request. Under
    `engine/pdf/write/` and `tests/oracle/`, which hold the write path and
    the program that judges it, a slice changes only the files its table
    lists. If it needs another file there, it stops and asks the author.
*   **Tests.** Browser tests first. Every slice ends with `pnpm test`
    passing, which includes the audit.
*   **Unit tests (author, T46).** The OCR worker ends when its queue is
    empty, so the browser run collects no coverage from it. These unit tests
    cover its code: `engine/ocr/pictures.test.ts`, `layer.test.ts`,
    `handler.test.ts`, `engine/core/formats/ocr.test.ts` and, from S5,
    `engine/ocr/paddle/parity.test.ts`. Three more hold rules a browser test
    cannot reach: `engine/model/project.test.ts` (T3's rule),
    `engine/pdf/write/check.test.ts` and `engine/pdf/mupdfFacts.test.ts`,
    the last two of which exist.
*   **The audit (author, T46).** S1 has the unit-test run collect coverage
    for `engine/ocr/**`, beside `server/**`, and the browser run's last step
    merges it into the file the audit reads. No folder gets an exemption.
    `engine/ocr/ocrWorker.ts` holds only the wiring of messages to
    `handler.ts`, so it needs none. In S5, a file that only `pnpm parity` can
    reach gets an entry of its own in `.fallowrc.json`, with a comment that
    names what ends it.
*   **READMEs.** A slice updates the README of every folder it changes.
*   **The fake engine (T45).** A browser test with OCR on installs it. It
    replaces the engine's file and nothing else. The one exception is S5's
    `ocr-engine.spec.ts`, which runs the real engine on one made-up scan.
*   **OCR is off in existing tests (T7).** `openApp` writes `ocr: "off"`
    unless asked. Two kinds of test do not pass through that:
    *   **A test that loads stored folders** keeps the settings it loads. Its
        documents stay joined when they are prepared again (T41), so reading
        does not start.
    *   **A test that opens with `auto: "untouched"`** writes no settings, so
        OCR is on. There are eight such calls, in `folder.spec.ts`,
        `model-download.spec.ts`, `network.spec.ts` and `projects.spec.ts`.
        S1 checks each: a test whose files hold a picture that T9 lists
        either changes to a file without one or installs the fake engine.
*   **Fixtures** are made from made-up text by `tests/oracle/make_fixtures.py`.
    No page of the spike's or probes' data enters the repository. `pnpm
    parity` reads that data from the author's data folder, named by the
    variable `REDACTORATOR_DATA` as `tests/parity/README.md` describes.
*   **Measures.** A slice writes what it measured in its pull request. S9
    collects them in an appendix to this design.

### P3. Shapes decided here

Each shape names the slice that adds it. A slice adds only the shapes marked
for it.

**The project record** (`engine/model/project.ts`,
`engine/core/formats/project.ts`):

```text
ProjectDocument.ocr?: "pending"                      absent when joined          (S1)
ProjectDocument.format?: "png" | "jpeg" | "webp"     absent for a PDF            (S8)
Project.held?: { sha256, id }[]                      files removed; absent when
                                                     there are none              (S4)
HiddenValue.from?: DocumentId                        optional from S4: absent once
                                                     its document was removed    (S4)
```

Every field is optional, and a record without them reads as today's. No
format version rises.

**The account's settings** (the type `Settings` in `engine/model/project.ts`;
the file `.localguard/settings.json` in the account's folder):

```text
Settings.ocr: "on" | "off"       a file without it reads as "on"                 (S1)
```

**The stored page text** (`engine/model/document.ts`; the text file of the
tag folder):

```text
Reading.pictures?: Picture[][]                       per page; absent reads as none   (S1)
  Picture = { key, place (a matrix), width, height }
PageText.ocrWords?: { start, end, quad, edges? }[]   ranges of OCR characters, one
                                                     per word; absent reads as none   (S1)
                                                     `edges` copied from the stored
                                                     word (T47)
```

*   `key` is the number of the picture's object in the working copy, or the
    page and position of a picture written inside the page's content. It is
    the same wherever one picture object is drawn, and it is used only while
    a document is read.
*   `quad` is four corners in page points, from the start of the word,
    clockwise.
*   The fields pass through `engine/model/parse.ts` (`parseReading`,
    `parsePageText`), `engine/core/formats/project.ts` (`StoredTexts`,
    `textsJson`) and `engine/core/stored/projects.ts` (`savePrepared`). After
    a reload the queue gets the pictures from the stored text.

**The stored words**, one file per page that has pictures,
`.localguard/ocr/<documentId>/<page>.json`, the page counted from 0 (S1):

```text
format:  "redactorator-ocr-page", version: 1
stamp?:  { engine, detector (sha256), recognizer (sha256), maxSide }
outcome: "none" | { progress: 1 | 2 } | "read" | { failed: code }
words[]: { text, quad (page points), line, score, edges?, unplaced? }
```

*   `edges` (T47): the edges between the word's letters, each a share of its
    length from its start; absent on a word of one letter and on words read
    before 17 December 2026. The format's version stays 1: a file without it
    reads as before.

*   `stamp` is there once an engine has answered for the page. A page marked
    `progress` or `none` has none.
*   Beside the pages, `.localguard/ocr/engine-loading.json` holds
    `{ attempt: 1 | 2 }` while an engine is being loaded for the project, and
    is deleted when the worker answers (T13 step 2).

*   `none` means not read, with no notice: OCR was turned off before the page
    was read. `none`, `read` and `failed` are final; `progress` carries the
    attempt.
*   Page failure codes: `picture-unreadable`, `picture-too-large`,
    `engine-error`, `interrupted`, `layer-failed`.
*   "Page 7 of 20" counts the pages that have pictures, from the stored
    text, and the files with a final outcome.

**The engine**, `engine/ocr/ocrEngine.ts`, the one seam tests replace (S1; the
real one in S5):

```text
EnginePixels = { width, height, rgba }        the picture after T10's turn and T42's scaling
EngineWord   = { text, quad, line, score, edges? }    quad in the pixels of EnginePixels; edges (T47) shares of its length
OcrEngine    = { stamp, read(pixels, picture: { page, index }): Promise<EngineWord[]> }
load(): Promise<OcrEngine>                    rejects with an engine code
```

`picture.index` is the picture's place in `Reading.pictures[page]`. The real
engine does not use it; the fake finds its words by it.

**The fixed words of a test**, in a leak entry's `words` field and in the
table a test gives the fake (S0 writes them, S1 reads them):

```text
words: { page, picture, words: { text, quad, line, edges? }[] }[]
```

`picture` is the same index. `quad` is in the picture's own pixels after
T10's turn, the space the engine answers in. A test's table may also name a
picture that fails, holds or ends the tab.

**The messages**, Session to OCR worker and back
(`engine/ocr-protocol/messages.ts`, S1):

```text
open     { request, document, bytes (the working copy), pictures }   once per document; loads no engine
opened   { request }
engine   { request }                                       loads the engine and runs its self-test
engineReady  { request, stamp }
engineFailed { request, code: "engine-missing" | "engine-load" | "self-test" }
page     { request, document, page }
words    { request, words, outcome }
layer    { request, document, pages (the stored words) }
layered  { request, bytes, texts, unplaced: { page, word }[] }
layerFailed  { request }
close    { document }
```

`request` is a number the Session gives each request. An answer carries its
request's number, and the Session drops an answer whose request it no longer
waits for.

The Session, not the worker, asks for a failed page a second time (T15).

**The published state** (`engine/api/state.ts`, S1):

```text
SessionState.ocr: {
  documents: { id, state: "waiting" | "reading" | "paused" | "stopped", page, of }[]    in queue order
  stopped?: "engine-missing" | "engine-load" | "self-test" | "save-failed" | "interrupted"
}
SessionState.unread: { document, pages: number[], all: boolean }[]    joined documents with pages not read
```

The operation `joining` joins the union of operations in the same file, and
`engine/core/session/slices/operation.ts` maps the changes to it.

**Session changes** (`engine/core/session/changes.ts`):

```text
documentsAdded                 carries each document's `ocr` (S1), and
                               takes the ids it used out of `held` (S4)
ocrQueued      { documents }   at open and at add                         (S1)
ocrStarted     { document, of }                                           (S1)
ocrPageDone    { document, page, outcome }                                (S1)
ocrNext        { document }                                               (S1)
ocrStopped     { code }                                                   (S1)
ocrPaused {}, ocrResumed {}                                               (S3)
joinStarted    { document }                                               (S1)
documentJoined { document, marks, review, unread }                        (S1)
documentRemoved { document, held }                                        (S4)
```

`documentJoined` and `documentRemoved` change the project record. The record
lives in `slices/marks.ts`, and both join `changesRecord` in
`slices/operation.ts` so that they are saved. There is no change for a failed
join: it is `ocrStopped` with `save-failed` (T14).

**Commands** (`engine/api/facade.ts`): `documents.readNext(id)` and
`documents.retryReading()` (S1), `documents.remove(id)` (S4), each a
`Promise<Result<void>>`.

**Codes:**

| Codes | Where | Slice |
| :--- | :--- | :--- |
| `still-reading`, `busy-joining` | the gate's refusals, `engine/api/errors.ts` | S1 |
| `remove-while-busy` | the same | S4 |
| The page failure codes above, and the stop codes `engine-missing`, `engine-load`, `self-test`, `save-failed` | a new list in `engine/model/errors.ts` | S1 |
| `unsupported-file` in place of `not-pdf`, `image-too-large`, `image-frames` | the codes for why a chosen file was not added, `engine/api/errors.ts`; the last two also join the reader's codes in `engine/model/errors.ts`, which the leak suite's refusal entries use | S8 |
| The removal kinds `foreign-text-layer`, `text-over-foreign-layer` | `RemovalKind` in `engine/model/document.ts` | S6 |

**The outside checker** (`tests/oracle/oracle/checks.py`, S0). Three new
checks, each sorted as a leak check, none renaming an existing one:

```text
region      = { picture: { page, index }, box: [x0, y0, x1, y1] }
              in that picture's own pixels; an image file's regions leave `picture` out
ink         { must: { value, regions }[], may: region[], tolerance? }             a PDF's pictures
image-ink   { must: { value, regions }[], may: region[], tolerance?, outside }    an image file
image-data  { }                                                                   an image file
```

*   **`must`** lists, for each value, one upright box around each of its
    letters as `make_fixtures.py` drew them. A letter's box is small enough
    to hold no neighbour's ink on a line tilted 5 degrees.
*   **`may`** is T26's slices. `make_fixtures.py` computes them from the
    entry's `words` with T26's numbers. The rule is written twice on purpose,
    once in the app and once in the fixture maker, and the checker's README
    states it.
*   **Ink** is every pixel in a `must` region that differs from the paper
    by more than the noise level in a channel, a letter's light edge
    included; the paper's colour is each channel's most common level in the
    padding of the slices that meet the value's boxes and no other value's,
    outside every value's boxes (the whole picture where there is none), so
    a page's lighting or shading is the paper there.
    The noise level is 8 levels for a PDF's pictures and `outside` for an
    image file. In an input with transparency, colour is judged without it
    **(author, S0)**.
*   **Ink is removed** where the output moved it by more than the noise
    level and by at least half its contrast with the paper. Anything less is
    ink left: a white blank, a black box or a stand-in removes it; a veil, or
    a letter whose dark body is whitened and whose light edge is not, leaves
    it. Ink that what covers it leaves where it was, black ink under a black
    box, can't be told from ink left and counts as left; the fixtures' colour
    rule keeps their ink from it **(author, S0)**.
*   **`ink` also reads the stored samples,** before the colour space and
    `/Decode` are applied. Ink is left if either the picture as PDFium
    decodes it or its stored samples still hold it, so a picture that keeps
    its samples under another `/Decode` or palette fails **(author, S0)**.
*   **No stream may still hold the picture.** `ink` fails when any stream of
    the output, drawn or not, reachable or not, in the last revision or an
    earlier one, stores samples that still hold a value's ink: stored at the
    picture's size and channels, it keeps more of the value's ink inside its
    regions than it changes pixels there by half the ink's median contrast
    in the samples (a step of one palette index), a lossy copy keeping ink
    moved by less than that. Another page of a scan changes more than it keeps **(author, S0)**.
*   **`ink` and `image-ink` pass** when, for each value, the ink left in its
    `must` regions is at most `tolerance` of that value's ink. `tolerance` is
    0.05 unless the entry says less.
*   **The fixtures' ink** is drawn so that a black box and a white blank each
    move it, and each of its blends with the paper, by at least half its
    contrast and by more than the noise level: mid grey on grey paper, pure
    blue on a cream one. `make_fixtures.py` asserts it for each value it
    draws **(author, S0)**.
*   **Outside every region,** a PDF's picture is unchanged within 8 levels a
    channel, as today's `pixels` check allows. An image file is unchanged
    within `outside`, the largest change of any channel: 0 for PNG and WebP,
    and for JPEG the number S8 measures: 21 (S8). A Display P3 input is
    converted to sRGB by its profile first, within 1 more level for PNG and
    WebP and 25 in all for JPEG (S8).
*   **Nothing is required of a `may` region.**
*   **`image-data` passes** when the file holds only the pieces its format
    needs and the encoder's own (PNG: `IHDR`, `PLTE`, `IDAT`, `IEND`, `pHYs`;
    JPEG: the JFIF header and the coding segments; WebP: `VP8X` and the image
    data), and nothing after the end marker. S0 fixes each list from what the
    two encoders write.
*   **More than one frame** is not a check. It is a refusal entry,
    `{ refusal: "image-frames" }`, which carries no check.
*   Pictures are found with the existing `placed_images`, and JPEG segments
    with the existing `jpeg_metadata`.

**A leak entry's new fields** (`tests/oracle/leak-vectors.json`, S0):

```text
words: as above
since: { redact: slice, pseudonymise: slice }
```

`since` names, for each mode, the slice from which the entry is run.
`tests/e2e/leakVectors.ts` holds the list of slices merged so far, and each
slice adds its own name. The leak suite skips an entry in a mode until that
mode's slice is in the list. An entry with no mark, and an image file, is
judged on the downloaded file, not on the stored working copy. The meta-test's
negative control for an entry with `words` runs on the fixture with those
words added as an invisible text layer, which the app's working copy holds
once the scan is read **(author, S0)**.

**The fixtures** (S0 makes all but the rows that name another slice):

| File | What it holds | Checks | Since (Redact / Pseudonymise) |
| :--- | :--- | :--- | :--- |
| `fixtures/ocr-scan.pdf` | A level scan of three pages, a name on each. Also run with no mark: the cleaned file has no layer | `ink`, `absent` | S2 / S7 |
| `fixtures/ocr-neighbours.pdf` | A value with a word close on each side and lines set close above and below | `ink` | S2 / S7 |
| `fixtures/ocr-tilt-2.pdf`, `ocr-tilt-5.pdf` | Lines at 2 and at 5 degrees | `ink` | S2 / S7 |
| `fixtures/ocr-stamp-in-word.pdf` | A typed stamp inside a word box of the scan; a word beside the stamp is marked, and the stamp's letters stay | `ink`, `kept` | S2 / S7 |
| `fixtures/ocr-typed-turned.pdf` | A typed page, no picture, with a line turned 5 degrees and a visible word beside the value | `absent`, `kept` | S7 / S7 |
| `fixtures/ocr-foreign-displaced.pdf` | A scan with a foreign layer set off from the print. The cleaned file carries our layer without the name | `ink`, `absent` | S6 / S7 |
| `fixtures/ocr-foreign-stamp.pdf` | A foreign layer drawn before a picture, with a typed stamp drawn after it | `ink`, `absent` | S6 / S7 |
| The four phase 5 entries that mark hidden text over a scan (T7) | They gain `words` and run with OCR on, against our layer | as today | S6 / S7 |
| `fixtures/picture-meta.png`, `.jpg`, `.webp` | A value in the picture; location data, a thumbnail, a text block, a colour profile, and bytes after the end marker | `image-ink`, `image-data` | S8 / S8 |
| `fixtures/picture-alpha.png`, `.webp` | A value in the colour of fully transparent pixels | `image-ink` | S8 / S8 |
| `fixtures/picture-sideways.jpg` | A photo with an orientation tag; its regions are in upright pixels | `image-ink`, `image-data` | S8 / S8 |
| `fixtures/picture-frames.png`, `.webp` | Two frames | a refusal entry | S8 |
| `fixtures/picture-orientation.png`, `.webp` (S8 makes them) | A picture stored a quarter turn anticlockwise with orientation 6 in `eXIf` or `EXIF`; its regions where Chrome shows it: turned in PNG, as stored in WebP | `image-ink`, `image-data` | S8 / S8 |
| `fixtures/picture-p3.png`, `.jpg`, `.webp` (S8 makes them) | A picture converted into Display P3 and stored with that profile | `image-ink`, `image-data` | S8 / S8 |
| `fixtures/ocr-strips.pdf` (S9 makes it) | A scan in four strips, one edge through a line; `ocr-strips.json` beside it gives each word's ink box | none; read by `pnpm parity` | S9 |
| `fixtures/ocr-card-in-letter.pdf` (S9 makes it) | A typed letter with picture-meta's visitor pass pasted in, its pixels unchanged, so picture-meta's `words` are its reading | none; read by `mixed-page.spec.ts` (CUJ 12) | S9 |

### P4. Target files, by slice

#### M0. Memory and the font, before S1

No file in the repository.

*   **Memory (Q1).** On the spike's branch at `b80d1ba`, the worker
    `tools/ocr-spike/browser/page/ocr-worker.mjs` is run with MuPDF loaded in
    the same worker, on a picture 3,300 pixels square, and the tab's peak is
    noted. If it is over what the author accepts, T42's limits are lowered
    before S1 starts.
*   **The font (Q3).** A short script against the vendored MuPDF writes three
    words in T22's font at 0, 2 and 5 degrees and reads them back. Its answer
    decides which font S1 builds.

Both results are given to the author, and S1's pull request records them.

**The results** (M0's report: `phase-7-research/m0.md` on the branch
`claude/gallant-aryabhata-1f606d` at commit `43813b8`; the data stays in the
author's data folder). The author decided three things from them on
15 December 2026:

*   **Memory (Q1):** 2.73 GB at the tab's peak with the engine and MuPDF in
    one worker on pictures 3,300 pixels square. Accepted: T42's limits stand.
*   **The font (Q3):** T22's first construction reads back exactly, with a
    `CIDToGIDMap` stream sending every code to glyph 0. It is the layer's
    font, and the Helvetica fallback is not built (T22).
*   **Spaces:** each word but the last on its line ends with a space code of
    no width inside its own text object (T21, T23).
*   M0 also found that MuPDF.js's `StructuredText.walk` cuts characters
    beyond the Basic Multilingual Plane. The author left it alone for now; a
    word that holds one is recorded as `unplaced` (T22, T24).

#### S0. The outside checker and the fixtures

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `tests/oracle/oracle/checks.py` | Modify | The checks `ink`, `image-ink` and `image-data` of P3. Pictures are decoded through the PDFium library already loaded, which reads one-bit, JBIG2 and JPEG 2000 pictures and pages with several pictures |
| `tests/oracle/oracle/images.py` | Create | Reads a PNG, JPEG or WebP file: pixels, chunks or segments, frames, bytes after the end marker |
| `tests/oracle/oracle/__main__.py` | Modify | The three checks, each sorted as a leak check; an image file as the file to judge |
| `tests/oracle/make_fixtures.py` | Modify | P3's fixtures, from made-up text: pictures with rasterised letters; each entry's `words`, its `must` boxes and its `may` slices |
| `tests/oracle/leak-vectors.json` | Modify | One entry per fixture, with `words`, regions, checks and `since` |
| `tests/oracle/tests/test_checks.py` | Modify | A passing and a failing case for each new check |
| `tests/oracle/tests/test_manifest.py` | Modify | Accepts `.png`, `.jpg` and `.webp` fixtures, the fields `words` and `since`, and the refusals `unsupported-file`, `image-too-large` and `image-frames` |
| `tests/oracle/README.md` | Modify | The new checks, the region, and T26's rule for `may` |
| The fixture files of P3's table, but `ocr-strips.pdf` | Create | As the table lists |
| `tests/e2e/leakVectors.ts`, `leak-suite.spec.ts`, `redact-unchanged.spec.ts` | Modify | Reads an entry's `since`; the list of merged slices, empty. An entry with `since` is skipped in a mode until that mode's slice is in the list; one run in no mode, with no mark or refused when added, waits for both. `redact-unchanged.spec.ts` records an entry once its Redact slice is in the list. Entries without `since` run as today, so `pnpm test` passes with S0's entries skipped **(author, S0)** |

**Done when** each new check passes `test_checks.py`, and the manifest test's
existing control holds for each new entry: its leak checks fail on the fixture
before it is cleaned.

#### S1. Reading end to end, with the fake engine

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/model/project.ts` | Modify | `ProjectDocument.ocr`, `Settings.ocr`, `joined(project)`, `pending(project)`, `everyDocument(project)` |
| `engine/model/project.test.ts` | Create | Fails when a file other than `engine/model/project.ts` reads `project.documents` (T3) |
| `engine/model/document.ts`, `parse.ts` | Modify | `Reading.pictures`, `PageText.ocrWords`, kept by `parseReading` and `parsePageText` |
| `engine/model/errors.ts`, `engine/api/errors.ts` | Modify | P3's codes marked S1 |
| `engine/core/formats/project.ts`, `project.test.ts` | Modify | The record's `ocr`; the setting; `StoredTexts` and `textsJson` carry the pictures and the OCR ranges; a record and a settings file without the new fields |
| `engine/core/formats/ocr.ts`, `ocr.test.ts` | Create | A page's stored words |
| `engine/core/stored/ocr.ts` | Create | The path of a page's file; reading a document's pages; the content the save queue writes |
| `engine/core/stored/projects.ts` | Modify | `writeOriginals` writes `ocr`; `savePrepared` passes the pictures and the OCR ranges |
| `engine/pdf/images.ts` | Modify | `drawnPictures(page)`, sharing the page walk with `placedImages`; T9's rule; P3's `key` |
| `engine/pdf/prepare/index.ts`, `engine/pdf/prepareFile.ts` | Modify | The prepared reply carries the pictures |
| `engine/pdf-protocol/messages.ts`, `parse.ts` | Modify | The pictures; `READER_TAG` is `pdf-4` |
| `engine/ocr-protocol/messages.ts`, `parse.ts`, `README.md`, `tsconfig.json` | Create | P3's messages |
| `engine/ocr/ocrWorker.ts`, `handler.ts`, `handler.test.ts`, `README.md`, `tsconfig.json`, `tsconfig.worker.json` | Create | The worker: one open document, one message at a time. `ocrWorker.ts` only passes messages to `handler.ts` |
| `engine/ocr/pictures.ts`, `pictures.test.ts` | Create | Decodes a page's pictures with MuPDF, turns them (T10), scales them and refuses by T42, keeps words by key (T11). The test covers T9's two numbers, the turn and the mirror, the scale, a picture over 40 million pixels, and one picture on two pages |
| `engine/ocr/ocrEngine.ts` | Create | P3's `load`. Until S5 it rejects with `engine-missing`; tests replace the file |
| `engine/ocr/layer.ts`, `font.ts`, `layer.test.ts` | Create | The layer step (T21 to T24). How the layer is held in the page follows Q10's answer once S2 has it; until then it is a content stream of its own. It reuses `glyphsOf` and `missingGlyphs` (`engine/pdf/glyphs.ts`), `naturalWidth` (`engine/pdf/replace.ts`) and `readText` (`engine/pdf/text.ts`); a leaning word is tested on its quad. The test: the font reads back; boxes within half a point at 0, 2 and 5 degrees; a space between words; an unplaced word; a step that fails |
| `engine/core/ocr-client/client.ts`, `README.md` | Create | Starts and ends the worker; one page at a time, in a loop of its own. Detection's page loop checks findings and stops at the first failed page, so it is not reused |
| `engine/core/createEngine.ts` | Modify | The port that starts the OCR worker; intake is given the OCR setting |
| `engine/host-browser/workerChannel.ts`, `createBrowserEngine.ts`; `engine/README.md` | Modify | `startOcrWorker`, with the boundary comment each worker's line has; the README's count of such lines |
| `engine/core/intake.ts` | Modify | Marks a prepared file as to be read when OCR is on and its pictures list is not empty |
| `engine/core/session/effects/add.ts` | Modify | Writes each kept document joined or pending (T5) |
| `engine/core/session/effects/ocrQueue.ts` | Create | The queue; T13 to T16, with the loading mark, the request numbers and the ordered close; T6's check of the setting; the join, which reuses `hiddenTextKeys`, `findPlaces` and `spreadToAdded`. It starts once the update that prepares documents again has settled |
| `engine/core/session/effects/reprepare.ts` | Modify | For a joined document with stored words: prepare, then the layer step on the prepared bytes, then `savePrepared` with the layered copy and its text. `workingChanged` compares the stored copy with the layered one, and marks are placed on the text after the layer. If the step fails, the prepared copy is saved and every page is named as not read. A pending document is prepared again and its reading starts again at step 1 |
| `engine/core/session/changes.ts`, `slices/ocr.ts`, `slices/marks.ts`, `slices/operation.ts`, `slices/index.ts` | Modify, but `slices/ocr.ts` which is new | P3's changes marked S1; the queue's state; `documentJoined` changes the record and joins `changesRecord`; `joining` |
| `engine/core/session/gate.ts` | Modify | T3's refusals; `joining` |
| `engine/api/state.ts`, `facade.ts` | Modify | `joining`; P3's published state; `readNext`, `retryReading` |
| `engine/core/session/selectors.ts`, `facade.ts`, `facade.test.ts`; `engine/core/library/effects/open.test.ts` | Modify | The state published; the two commands; opening queues pending documents; closing ends the reading; the OCR client on the Session's host, and the two tests that build a host by hand |
| `engine/core/session/effects/apply.ts`, `detect.ts`, `findings.ts`, `open.ts`, `plan.ts`, `readings.ts`, `standIns.ts`; `engine/core/session/slices/history.ts`; `engine/core/library/effects/refresh.ts`; `engine/model/spread.ts` | Modify | Each reaches the documents list through T3's three functions. T3's unit test finds any other |
| `engine/tsconfig.test.json` | Modify | The unit tests under `engine/ocr/` |
| `app/Explorer.tsx`, `app/ProjectView.tsx`, `app/Home.tsx`, `app/StandInsTab.tsx` | Modify | Section 16's rows for waiting, reading and stopped; the lists read joined documents |
| `app/SettingsPanel.tsx` | Modify | The setting |
| `app/errors.ts`, `app/useMessages.ts` | Modify | Section 16's sentences for `still-reading` and `busy-joining`, for pages not read, and for a reading that stopped |
| `tests/e2e/app.ts` | Modify | `openApp` takes `ocr`, off unless asked; one constant for the tag folder's name |
| `tests/e2e/fakes.ts` | Modify | `fakeOcrEngine(page, table)`: serves the fake in place of the engine's file. The table is P3's fixed words, and may name a picture that fails, holds or ends the tab |
| `tests/e2e/leakVectors.ts` | Modify | Reads an entry's `words` |
| `tests/e2e/reading.spec.ts` | Create | CUJ 1, 2, 3, 8, 15, 18 and 19; CUJ 17 on a scan with no foreign layer; and the cases under this table |
| The 15 browser tests and helpers that name `pdf-3`: `account-free.spec.ts`, `anchoring.spec.ts`, `app.ts`, `approval.spec.ts`, `auto-edit.spec.ts`, `auto-review.spec.ts`, `auto-stored.spec.ts`, `auto.ts`, `folder.spec.ts`, `golden.spec.ts`, `kept-file.spec.ts`, `projects.spec.ts`, `pseudonymise.spec.ts`, `spreading.spec.ts`, `stand-ins.spec.ts`, all in `tests/e2e/` | Modify | They use the constant |
| `fixtures/golden/project/`, `expected/`, `expected-old/` | Modify | Recorded again with `GOLDEN_UPDATE=1`: the tag folder's name, and `ocr` in the settings file |
| `engine/model/README.md`, `engine/pdf-protocol/README.md`, `engine/core/stored/README.md`, `tests/parity/README.md` | Modify | The tag; the stored words in the store's layout |
| `.fallowrc.json` | Modify | The zones `ocr-protocol`, which may import `model`, and `ocr`, which may import `model`, `ocr-protocol` and `pdf`. `core` and `tests` may import `ocr-protocol`; `tests` may import `ocr`. `engine/core/ocr-client` stays in the `core` zone |
| `package.json`, `vitest.config.ts`, `tests/e2e/coverage.ts` | Modify | Each new tsconfig in `typecheck`; unit-test coverage for `engine/ocr/**`, merged for the audit (T46) |
| `vite.config.ts` | Modify, only if Q9's proof needs it | The engine's file keeps a name tests can match. The worker itself needs no entry: workers are built from `workerChannel.ts` |

**Cases `reading.spec.ts` names, beside the journeys:**

*   OCR turned off during a reading (T6);
*   a page that fails twice is named, and the rest are read (T15);
*   an engine that cannot load marks no page, however often the project is
    opened (T13 step 2, T15);
*   an engine that ends the tab as it loads does so twice, then the reading
    shows as stopped (T15);
*   the project closed in the app during a page, twice, loses no page (T13);
*   an answer that arrives for a request no longer waited for is dropped
    (T16);
*   a reading stopped after its last page starts again at the layer step
    (T16);
*   no OCR worker is alive once the queue is empty (T17);
*   a tag folder's files are deleted, and the layer comes back with the
    engine never asked (T19);
*   a project copied while a scan is joined keeps its stored words.

**Done when:**

*   Q9 is answered first: the fake engine replaces the engine's file, or
    T45's fallback is built and the author is told;
*   a scan given fixed words joins, and its page text holds those words;
*   a value approved in another document while the scan is read is marked in
    the scan when it joins;
*   after a reload, reading resumes at the first page with no final outcome;
*   `layer.test.ts` passes with the font M0 chose;
*   the layer step's time on a 100-page scan is recorded (Q8).

#### S2. Selecting and deleting on OCR text

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/model/pageText.ts`, `selection.ts` | Modify | Whole words on OCR characters (T25) |
| `engine/pdf-protocol/messages.ts`, `parse.ts`; `engine/pdf/handler.ts`; `engine/core/pdf-client/client.ts`; `engine/core/session/effects/apply.ts`, `open.ts` | Modify | The OCR ranges and quads travel with a page's text to the viewer and with `apply` |
| `engine/pdf/apply.ts` | Modify | A document with OCR characters and no marks goes through the writer (T34) |
| `engine/pdf/mupdfFacts.test.ts` | Modify | Q10, before anything else in the slice: which of T34's three ways takes our layer out of a page redaction has rewritten and leaves a stand-in. The slice stops and asks the author if none does |
| `engine/pdf/write/common.ts`, `redact.ts`, `check.ts`, `index.ts`, `README.md`, `check.test.ts` | Modify | T26, T27 but its half-degree rule (which S7 lifts with T36; author, 15 December 2026), T29, T34. `check.test.ts`: a character that is not OCR's, lying inside a word box, is judged as today; after export every OCR character is gone, no other letter is, and a stand-in stays |
| `app/selection.ts`, `app/useTextSelection.ts`, `app/marks.ts`, `app/pageGeometry.ts` | Modify | Whole-word selection; a leaning mark drawn by its quad |
| `tests/e2e/scan-redact.spec.ts` | Create | CUJ 4, once on lines at 2 degrees and once at 5; CUJ 10 |
| `tests/e2e/leakVectors.ts`, `oracle.ts`, `leak-suite.spec.ts` | Modify | Regions, words and the download pass to the outside checker; S2 joins the list |
| `tests/oracle/README.md` | Modify | Its notes on refused files, for scans |

**Done when** the entries whose Redact slice is S2 pass the outside checker,
both runs of CUJ 4 pass, and the size of a cleaned 100-page scan and the PDF
worker's peak memory while writing it are recorded (Q7).

#### S3. Auto, spread and the heavy-worker rule

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/core/session/effects/detect.ts`, `ocrQueue.ts`; `engine/core/session/facade.ts`; `engine/core/session/slices/ocr.ts` | Modify | T17: pause before the model worker starts, end a layer step in hand, resume when the run ends |
| `app/Explorer.tsx`, `app/useMessages.ts` | Modify | "Paused while Auto runs"; the pages-not-read sentence shown again with Auto's result |
| `tests/e2e/reading-auto.spec.ts` | Create | CUJ 5 and 6; CUJ 7 up to "the user can box by hand"; a pattern identifier and a model finding on OCR text; the two workers never alive together |
| `tests/e2e/spreading.spec.ts` | Modify | An approval reaches OCR text in a joined scan |

**Done when** those tests pass.

#### S4. Removing a document

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/api/facade.ts`, `errors.ts` | Modify | `documents.remove`; `remove-while-busy` |
| `engine/core/session/effects/remove.ts` | Create | T40, in its order: the record saved first, then the deletions behind the save queue's waiting writes; a delete that failed is tried again at the next opening |
| `engine/core/session/effects/ocrQueue.ts`; `engine/core/session/facade.ts` | Modify | A removed document leaves the queue, and answers in flight for it are dropped; the command |
| `engine/core/session/changes.ts`, `gate.ts`; `engine/core/session/slices/ocr.ts`, `marks.ts`, `history.ts`, `output.ts`, `viewer.ts`, `findings.ts`, `detection.ts`, `documents.ts`, `operation.ts`; `maps.ts` (new) | Modify | `documentRemoved`: each drops what it holds for the document, and the change joins `changesRecord`; `standIns.ts` is in its own row. `approval.ts` holds nothing for a document then, as removal is refused while approval plans or waits, so it is not changed (S4) |
| `engine/core/session/slices/standIns.ts` | Modify | The table keeps every record (T40). Only the Session's `found` map, the values found in each document when stand-ins were last given, drops the removed document, so a file added again under its id reads none of them (author, S4) |
| `engine/core/stored/projects.ts`, `ocr.ts`, `findings.ts`, `modelFindings.ts`; `engine/core/stored/README.md` | Modify | Deleting a document's files in this build's tag folder, its original and its stored words; the README's "files are only ever added" gains this one case |
| `engine/model/project.ts`, `engine/model/spread.ts`, `engine/core/formats/project.ts` | Modify | `held` (T43); `HiddenValue.from` is optional, removal clears it for the removed document, and `approve` reads a value without it as one that came from no document |
| `engine/core/session/effects/add.ts`; `engine/core/stored/projects.ts` | Modify | A held id is given to one file of an add; its stored words and findings are cleared before the document is written; the change that writes it takes the id out of `held` |
| `engine/core/library/effects/open.ts` | Modify | The deletes of T40 tried again before the Session starts (S4) |
| `engine/core/intake.ts`; `engine/core/createEngine.ts` | Modify | Intake takes the project's `held`: it fingerprints a file before it applies the allowance, gives a held file its old id, and counts it against no allowance. `chosenPdfs`, which gives the number shown, cannot know a held file before it is read, so the progress stops at the files taken. `engine/core/library/host.ts` and the two tests that build a host by hand need no change: the Library's intake takes no `held`, and the Session's is given it (S4) |
| `app/RemoveDocumentDialog.tsx` | Create | The question |
| `app/Explorer.tsx`, `app/ProjectView.tsx`, `app/useTabs.ts`, `app/errors.ts` | Modify | "Remove" on a row; the tab closes; the sentence for `remove-while-busy` |
| `tests/e2e/remove.spec.ts` | Create | CUJ 14 and the end of CUJ 7: no file of the document is left in this build's folders; other documents keep their marks; the table of stand-ins is unchanged; a value approved in the removed document is marked in a document added afterwards. A value the same file no longer shows as text, added again and approved, stays hidden in the other documents. A scan removed while it is read, and added again, is read from its first page, with no finding of the old reading. Two copies of a removed file chosen together become two documents with two ids |
| `tests/e2e/account-free.spec.ts` | Modify | With no free document left, a removed file is added again and the server's count is unchanged; a new file chosen with it is refused |

**Done when** those tests pass.

#### S5. The engine

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/ocr/assets/PP-OCRv5_mobile_det.onnx`, `latin_PP-OCRv5_mobile_rec.onnx`, `latin_dict.txt`, `manifest.json` | Create | The files the spike measured, from PaddleOCR's own release, with their SHA-256 and licence (Apache-2.0) |
| `engine/ocr/paddle/detector.ts`, `boxes.ts`, `crops.ts`, `recognizer.ts`, `words.ts` | Create | Section 13's steps, ported from `tools/ocr-spike/browser/page/ocr-worker.mjs` at `b80d1ba`; T42's threads |
| `engine/ocr/selfTest.ts` | Create | Reads one known picture at load |
| `engine/ocr/ocrEngine.ts` | Modify | Loads the models and answers with the real engine |
| `tools/ocr/reference.py`, `pyproject.toml`, `uv.lock`, `README.md`, `tests/test_reference.py` | Create | The Python reference, on the packages and versions the spike pinned; it makes the parity fixture from made-up pictures |
| `engine/ocr/paddle/parity.fixture.json`, `parity.test.ts` | Create | Tiers, in `pnpm test`: each step's numbers from the fixture's recorded model outputs, within the tolerance phase 6's first tier uses; then words equal and boxes within one pixel |
| `tests/parity/ocr.spec.ts` | Create | `pnpm parity` runs the built app's engine over the synthetic set in the data folder and records G30's measures. The parity configuration already runs every spec in its folder |
| `package.json` | Modify | `parity` also runs the engine's tier that needs the models |
| `tests/e2e/ocr-engine.spec.ts` | Create | In `pnpm test`: one made-up scan read by the real engine, its words found. The one test that does not install the fake |
| `tests/e2e/bundle.spec.ts`, `network.spec.ts` | Modify | The OCR files are built files; no request but the app's own |
| `.fallowrc.json` | Modify | An entry for each file of `engine/ocr/paddle/` that only `pnpm parity` reaches, with what ends it (T46) |

**Done when** parity holds, `ocr-engine.spec.ts` passes, and these measures
are in the pull request: seconds a page with four threads and with two; the
tab's peak memory; the wait for a document with one small picture; how long a
page view takes to draw during a reading; Auto's recall on the scanned forms
against the typed ones.

#### S6. Foreign layers

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/pdf/visible.ts` | Create | The drawing device and the test of whether a letter shows, moved from `engine/pdf/write/check.ts` with its behaviour for the writer unchanged, and opened to a whole page, at a scale that keeps a drawing within T30's limit |
| `engine/pdf/prepare/foreign.ts` | Create | T30 and T31: white space not judged; both passes take text only |
| `engine/pdf/prepare/index.ts`, `check.ts`, `README.md` | Modify | The step, before the last check. The check requires that every letter T30 found is gone, that no other letter is gone but the visible ones T31 counts, and that no picture pixel changed |
| `engine/model/document.ts`; `engine/pdf-protocol/messages.ts`, `parse.ts`; `engine/core/session/effects/apply.ts`, `readings.ts`; `engine/core/pdf-client/client.ts` | Modify | The two removal kinds; `hadForeignLayer(removed)` (T32), read from the stored removal kinds and carried by the apply request; `READER_TAG` is `pdf-5` |
| `engine/pdf/write/index.ts`, `redact.ts`, `check.ts`, `README.md`; the comment on `PageEdits.layer` in `common.ts` | Modify | With `hadLayer` our layer stays without the marked words (T33); `check.ts` uses `visible.ts` |
| `engine/pdf/mupdfFacts.test.ts` | Modify | Facts pinned: the mode that removes only invisible text, and over what area; a four-corner area taken by its upright rectangle |
| `app/ApproveDialog.tsx` | Modify | The two kinds' words |
| `tests/e2e/foreign-layer.spec.ts` | Create | CUJ 9 with OCR on; CUJ 17 with it off; a file the app cleaned, added again; a stamp drawn after a layer; text with no opacity drawn after the picture; a layer letter that only touches the picture's edge; a typed form over a background picture, whose spaces and letters all stay |
| `tests/oracle/leak-vectors.json`, `fixtures/golden/redact-content.json`, `tests/e2e/pseudonymise.spec.ts` | Modify | The four phase 5 entries that mark hidden text over a scan, their recorded content, and the browser test of the same case: each runs with OCR on and fixed words, against our layer, without `positions` (author, 15 December 2026). `pseudonym-refused-picture-over-benedict` becomes an entry with no mark, judged by `absent`, and its CUJ 23 row goes: preparation deletes the letters the picture hides (T30) |
| `tests/oracle/make_fixtures.py`; `fixtures/ocr-foreign-stamp.pdf` and four new fixtures | Modify, Create | The stamp of `ocr-foreign-stamp.pdf` set back to render mode 0; a stamp printed over a layer's words, a layer with no opacity drawn after the picture, a layer letter at the picture's edge, and a typed form over a background picture, with no leak entry (author, 15 December 2026) |
| `tests/e2e/app.ts`; `fixtures/golden/project/`, `expected/`, `expected-old/` | Modify | The tag's constant; recorded again |
| `tests/e2e/leakVectors.ts`; `tests/oracle/README.md` | Modify | S6 joins the list; the notes on files with a text layer |

**Done when** those pass, and the time the step adds to an add is recorded
for a typed form over a background picture and for a 100-page scan (Q5).

#### S7. Stand-ins

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/pdf/write/redact.ts` | Modify | T27's first change: the half-degree rule no longer refuses a run of OCR characters, which S2 left to this slice (author, 15 December 2026). T28: a turned run of typed text removed one area per letter. T35: a value that can take no stand-in is deleted with none, and `refuseUnwritable` no longer refuses. T36: the size on OCR text |
| `engine/pdf/write/check.ts`, `check.test.ts` | Modify | In `missingStandIn`, "reads back" is split (T35): a letter the page had, still at its place inside a stand-in's box or the value's removal areas, refuses; that the box spells the stand-in, and "shows", no longer refuse. "Other ink" and "stray letter" stay, with T27 for OCR characters; the leaning box (T36). The unit test's cases follow, and one is new: a letter of the value left inside the stand-in's box refuses, on a typed page and on a scan |
| `engine/pdf/write/README.md` | Modify | Section 9's table as it stands after T27, T28 and T35 |
| `docs/designs/pseudonyms-and-restore.md` | Modify | A new appendix with the changes Appendix A of this design lists for it |
| `tests/oracle/leak-vectors.json`, `tests/oracle/README.md` | Modify | Entries that expect `stand-in-missing` for a stand-in that does not show or read back expect a written file; those that expect it for a letter left or lost still expect a refusal |
| `tests/e2e/pseudonymise.spec.ts`, `stand-ins.spec.ts`, `overlap-stand-ins.spec.ts`, `round-trip.spec.ts`, `preview.spec.ts` | Modify | The same change. `preview.spec.ts` keeps its sentence and uses a case that still refuses |
| `tests/e2e/scan-pseudonymise.spec.ts` | Create | CUJ 13 at 0, 2 and 5 degrees; CUJ 16 |
| `tests/e2e/leakVectors.ts` | Modify | S7 joins the list |
| `app/errors.ts` | Not changed | The sentence for `stand-in-missing` still fits the refusals that remain |

**Done when** those pass, and `pnpm parity` records the share of values
refused in each mode on the probes' four sets.

#### S8. Image files

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `engine/host-browser/imageCodec.ts` | Create | `decode(bytes) -> { pixels, width, height, frames }`, with the orientation applied, transparency flattened onto white and 16 bits made 8; `encodeWebp(pixels) -> bytes` |
| `engine/core/ports.ts`, `engine/core/createEngine.ts`, `engine/host-browser/createBrowserEngine.ts` | Modify | The `ImageCodec` port |
| `engine/model/document.ts`, `project.ts`, `errors.ts`; `engine/core/formats/project.ts`; `engine/api/errors.ts` | Modify | `format`; which files can be added; P3's codes marked S8 |
| `engine/core/intake.ts` | Modify | Tells an image by its first bytes; decodes; refuses by T38; has the PDF worker wrap it |
| `engine/pdf/wrap.ts` | Create | A one-page PDF around the pixels |
| `engine/pdf/handler.ts`, `render.ts`, `imageData.ts`; `engine/pdf-protocol/messages.ts`, `parse.ts` | Modify | `wrap`; the output drawn at one pixel per point and written as PNG or JPEG; the WebP colour-profile chunk cut |
| `engine/core/session/effects/apply.ts`, `reprepare.ts` | Modify | Writing the cleaned image (T39) and its check on the final bytes; an image original is wrapped again before it is prepared again |
| `engine/core/stored/projects.ts` | Modify | The original keeps its own name and type |
| `app/errors.ts`, `app/NotAdded.tsx` | Modify | The sentences for the three codes |
| `app/Home.tsx`, `app/PickFiles.tsx`, `app/DropZone.tsx`, `app/incomingFiles.ts`, `app/useCleanedView.ts`, `app/download.ts` | Modify | The three types can be chosen; the control is named "Choose files"; the download's name and type |
| `tests/e2e/app.ts`, `tests/e2e/projects.spec.ts`, and each browser test that names "Choose PDFs" or "This is not a PDF." | Modify | The control's new name and the new sentence |
| `tests/e2e/images.spec.ts` | Create | CUJ 11 in each format; a file with two frames and a file over the limit are refused |
| `tests/e2e/account-free.spec.ts`, `tests/e2e/leakVectors.ts` | Modify | An image file is counted; S8 joins the list |

**Done when** those pass, and these are recorded: each format's largest
change outside a region, which sets `outside` for the JPEG entries; each
format's change in size; and the time and the PDF worker's peak memory for an
image at the limit, in Chrome, from which the limit is kept or lowered (Q6).

**Also in S8 (author, S0):** one point open, one decided.

*   **EXIF orientation in PNG and WebP.** The outside checker turns a PNG or
    WebP file upright by an orientation tag in its `eXIf` or `EXIF` chunk.
    An image file comes out upright as the browser shows it (T38), so S8
    finds out with a fixture in each format whether Chrome applies the tag,
    and the checker follows Chrome. **Found in S8 (Chrome 159):** Chrome
    applies the tag in a PNG's `eXIf` chunk, as in a JPEG's APP1, and does
    not apply it in a WebP's `EXIF` chunk. The checker turns a JPEG and a PNG
    upright by the tag and reads a WebP as stored
    (`fixtures/picture-orientation.png`, `.webp`).
*   **Colour profiles.** S8 adds a fixture with a wide-colour profile
    (Display P3) in each format that can carry one, and the outside checker
    converts the input by its profile before it compares pixels outside the
    regions, within a tolerance S8 measures. **Measured in S8**
    (`fixtures/picture-p3.png`, `.jpg`, `.webp`, a Display P3 profile the
    fixture maker writes): Chrome's conversion and Little CMS's differ by at
    most 1 level a channel outside the regions in PNG and WebP, and by 25 in
    the JPEG, where the writer's own moves add to it. Those are the entries'
    `outside`. The profile is not in any cleaned file.

#### S9. Mixed pages, strips and the documents

| File | Change | Proposed changes |
| :--- | :--- | :--- |
| `tests/e2e/mixed-page.spec.ts` | Create | CUJ 12; a typed stamp over a scan: a word marked beside it leaves the stamp's letters, and the stamp's letters are never taken for OCR characters |
| `tests/e2e/fakes.ts` | Modify | The fake engine records the size of the pixels each read is handed (S9) |
| `tests/oracle/make_fixtures.py`; `fixtures/ocr-strips.pdf`, `ocr-strips.json`, `ocr-card-in-letter.pdf` | Modify; Create | A scan in four strips, one edge through a line, and each of its words with its ink box; a typed letter with picture-meta's visitor pass pasted in, for CUJ 12, which no fixture of S0's held (S9) |
| `tests/parity/ocr.spec.ts`, `README.md` | Modify | The strips are read and the words lost at the edges recorded (Q4) |
| `docs/designs/pdf-leak-suite.md` | Modify | Its risk rows on issue 6, closed |
| `docs/designs/ocr-and-images.md` | Modify | A new appendix: what each slice changed from this plan, and every measure the slices recorded |

**Done when** every test P5's table names passes, every leak entry passes the
outside checker in both modes, and G30's measures are recorded.

### P5. Verification Plan

*   **Build**: `pnpm build`.
*   **All tests**: `pnpm test` (typecheck of every zone, boundary check, unit
    tests, tools' tests, browser tests with coverage, audit).
*   **The real engine**: `pnpm parity`, on demand, from S5, with the data
    folder.

| Goals | Shown by |
| :--- | :--- |
| G1, G3 | `tests/parity/ocr.spec.ts`; `ocr-engine.spec.ts`; `bundle.spec.ts`, `network.spec.ts` |
| G2, G4 | `pictures.test.ts`; `reading.spec.ts` (CUJ 3); `mixed-page.spec.ts` (CUJ 12, and a typed stamp over a scan, T23) |
| G5 to G9 | `reading.spec.ts` (CUJ 1, 2, 15) |
| G10 | `reading.spec.ts` (CUJ 18, 19); `reading-auto.spec.ts` (CUJ 6, 7) |
| G11 | `reading.spec.ts` (CUJ 8, 19) |
| G12 | `reading-auto.spec.ts` (CUJ 5) |
| G13 to G15 | `layer.test.ts`, `reading.spec.ts`, `scan-redact.spec.ts` |
| G16 to G19 | `scan-redact.spec.ts`, `leak-suite.spec.ts` |
| G20 | `foreign-layer.spec.ts`, `leak-suite.spec.ts` |
| G21 | `foreign-layer.spec.ts` (CUJ 9), `scan-redact.spec.ts` (CUJ 10), `leak-suite.spec.ts` |
| G22 to G24 | `images.spec.ts`, `leak-suite.spec.ts` |
| G25, G26 | `scan-pseudonymise.spec.ts`, `pseudonymise.spec.ts`, `check.test.ts` |
| G27, G28 | `remove.spec.ts`, `account-free.spec.ts` |
| G29 | `network.spec.ts` |
| G30 | `pnpm parity` (`tests/parity/ocr.spec.ts`, `refusals.test.ts`) and pull requests 157 (S5), 160 (S3), 163 (S7) and 167; Appendix C; recorded, not gated |
| G31 | Appendix A; no test |
| G32 | `reading.spec.ts` (CUJ 17), `foreign-layer.spec.ts` |

**What the tests do not show.** How well the engine reads a scan from a
scanner, a phone photo, handwriting or another program's layer: the synthetic
set is program-made, and every leak fixture uses fixed words. By hand, once,
the author takes one flatbed scan, one phone photo and one scan with another
program's layer through add, Auto, Redact and Pseudonymise with restore. None
of those documents enters the repository.

**Done for the phase:** every test this table names passes, every leak entry
passes the outside checker in both modes, and G30's measures are recorded.

--------------------------------------------------------------------------------

*Drafted with EGM*
