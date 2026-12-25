# Warn, never refuse: the check on a written file

*   **Author:** Sahil Chaddha (the decision); drafted while building it
*   **Status:** Built
*   **Date:** 2026-12-16

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 1 (section 8).** "No click stands
> before a download" holds but in one case: an approved file that shows a value hidden in another document
> of the project, or that could not be checked against them, asks first in one line, with Download anyway.
> A file not yet approved can't be downloaded while it shows such a value unanswered; that is no refusal of
> the check. The check on a written file still warns and never refuses.

## The decision

After weeks in which refusals blocked files that were in fact clean, and a hunt
for crafted PDFs that had no end, the owner said on 16 December 2026: "Lets
switch off refusals/check altogether. We will turn that on after the product is
used by real users." Offered three readings (switch off only the stand-in rules;
keep every rule but never refuse, and warn; no check at all), the owner chose
"Warn, never refuse". Asked whether refusals when a file is added are part of
it, the owner said "Keep add refusals".

So every rule of the check on a written file stays and still runs. When one
fails, the file is still given out, and the user is told what was found and on
which page. Turning refusing back on for one rule is a one-line change.

This reverses the PRD's RED-3 ("A failed check blocks the export"), which is a
copy of a live document and is listed for the owner in `ocr-and-images.md`,
Appendix A, and step 3 of `REVIEW.md`, which this change rewrites.
"Redaction deletes; it never only covers" (AGENTS.md) is unchanged: it says
what the writer must do. What changes is only what happens when the check finds
that it did not.

## In and out of scope

In: the check on a cleaned PDF (`engine/pdf/write/check.ts`), the structure
check on a working copy written unchanged (`engine/pdf/apply.ts`), and the check
on an image file's final bytes (`engine/core/session/effects/cleanedImage.ts`).

Out, and untouched: refusals when a file is added (encrypted, an XFA form,
preparation that cannot strip, an image over the limits, more than one frame);
Restore's own check of an AI's PDF; every rule of the check, none weakened;
the crafted cases found and left (pull request 167); a user setting for any of
this.

## Every place that throws or handles a refusal today

A *finding* is a failure of the check on a file that was written; it becomes a
warning. *No file* means nothing was written that could be given out; it stays
an error, as today.

| Place | Code | Which |
| --- | --- | --- |
| `write/check.ts:check`, the structure check | `check-failed` | Finding |
| `write/check.ts:checkPage`, `missingGlyphs` | `extra-text-removed` | Finding |
| `write/check.ts:checkPage`, `movedGlyphs` | `text-moved` | Finding |
| `write/check.ts:checkPage`, our layer left (`layerLeft`) | `check-failed` | Finding |
| `write/check.ts:checkPage`, `textUnderBoxes`, `imagesUnderBoxes` | `check-failed` | Finding |
| `write/check.ts:missingStandIn` (rule 4) | `stand-in-missing` | Finding |
| `write/check.ts:refuseDrawing`, rule 6 | `partly-covered-drawing` | Finding |
| `write/check.ts:refuseDrawing`, rule 7 | `drawing-under-value` | Finding |
| `write/check.ts:refuseDrawing`, judging a drawing failed in MuPDF | `check-failed` | Finding |
| `apply.ts:unchanged`, the working copy's structure, with no edits | `check-failed` | Finding: the working copy is the file given out |
| `apply.ts:apply`, the written file has no pages (`documentModel`) | `check-failed` | No file: a file with no pages cannot be shown or described. Unreachable, as the writer keeps every page |
| `effects/cleanedImage.ts`, the final bytes do not decode as one frame, or differ from the checked page | `check-failed` | Finding of the whole file, with no page |
| `write/common.ts:openPdf` (input, written output, working copy copied) | `apply-failed` | No file |
| `write/redact.ts:textAreas`, `editsByPage` guard | `mark-lost` | No file |
| `write/redact.ts`, a page past the end, a bad range, a region that cannot be placed, an image MuPDF fails to place | `apply-failed` | No file |
| `write/redact.ts:placesOf`, a run with no line box to write its stand-in in | `stand-in-missing` | No file: thrown before anything is written |
| `effects/apply.ts`, a lost mark, a value with no stand-in, the table not ready | `mark-lost`, `apply-failed`, `busy-updating` | No file |
| `effects/cleanedImage.ts`, the encoder fails | `apply-failed` and the worker's errors | No file |
| `apply.ts:apply`, any other throw | `apply-failed` | No file |

The handlers: `apply.ts` turns a `WriteRefused` into an `error` reply, as today.
`app/useEngineError.ts` keeps showing writer and restore errors;
`app/useCleanedView.ts` still turns the eye off on an error; `app/Workspace.tsx`
still highlights an error's boxes on the original pages.

## The shape of a warning

`engine/model/check.ts` holds it.

*   A finding is `{ code, page?, boxes? }`: one of the six check codes, the
    0-based page, and the boxes it applies to. Never document text. The wire
    parser takes exactly these keys, as it does an error's data.
*   One finding for each code on each page, and one for the whole file (the
    structure); its boxes are every box the rules of that code found there.
*   Every rule runs on every page; none stops at the first failure.
*   **The cap.** A file reports at most 20 findings, in the order the rules ran,
    page by page. The number past 20 is kept as `more` and said to the user, so
    none is lost without a word. Boxes within a finding are not capped, as a
    refusal's were not.
*   A report is `{ findings, more }`. The PDF worker's `applied` carries it; the
    PDF client and the Session's `applied` change pass it on; the image check
    adds its finding to it.
*   The Session keeps, for each document, the report of the last file written
    for it and the mode it was written in (`SessionState.warnings`). A new file
    replaces it, an empty report removes it, and so does removing the document.
    It does not go when the marks change: the warning stays on the document until
    the file is written again or the user dismisses it.

## One switch per rule

`checkRules` in `engine/model/check.ts` maps each check code to `"warn"` or
`"refuse"`. Every entry is `"warn"`. After the check has collected every
finding, the first finding whose code is `"refuse"` is thrown as `WriteRefused`,
exactly as today, and no file is given out (`refusing` in the same file). The
image check follows the same table. To turn a rule back on, change its entry to
`"refuse"`. Unit tests pass a table with a rule set to `"refuse"` and see today's
refusal.

The tests follow the switch: the leak suite and the browser tests judge a
finding through `expectFound` (`tests/e2e/app.ts`), which expects the warning
while the code warns and the refusal's sentence while it refuses; the unit tests
pass their own tables. So turning a rule back on needs no test edited.

The switch is by code, as decided. `check-failed` covers several rules: the
structure, our layer left, text under a box, an image under a box, a drawing
MuPDF could not judge, and the image file's check. They switch together.

## What the user sees

Where the refusal sentence showed, a warning for each finding, in the
notification area, in the warning colour, read by a screen reader at once
(`role="alert"`). Its place is highlighted on its page as a refusal's is, on the
original pages and on the cleaned ones. No click stands before a download. The
"Checked:" line is not shown for a file with findings, since it would say the
check passed. Dismissing a warning puts away its highlight too. The sentences
are in `app/errors.ts` (`warningText`, `moreWarningsText`); each says the file
was made, what the check found, and what the user can do.

## Tests and other documents

*   `engine/pdf/write/check.test.ts`: for each rule, a file that fails it is
    given out with a finding of that code and place, a clean file has none, and
    with the rule set to `"refuse"` it is refused as before.
*   The leak suite: an entry refused at preview now expects
    `{ "warning": code }`: a written file, whose structure and metadata the outside checker
    judges, and a warning of that code. Refusals at
    add keep their entries.
*   Browser tests that expected a refusal at preview now expect the file and the
    warning; `tests/e2e/redact-unchanged.spec.ts` leaves out the entries with a
    warning, as the files they write are not promised to stay the same.
*   `REVIEW.md` step 3, `pdf-leak-suite.md`, `pseudonyms-and-restore.md`,
    `ocr-and-images.md` and the READMEs say what happens now.
