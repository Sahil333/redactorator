# Spread within a document as a mark is made

*   **Author:** Sahil Chaddha
*   **Status:** Decided by the owner on 2026-12-21.
*   **Date:** 2026-12-21

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 3 (sections 3 and 4).** A mark made
> for all places still spreads at once, and now also ticks every place of its value left visible
> before. The type picker offers "Only this" too, which hides the one place: a value not
> listed before has its other places listed unticked, and it never spreads, in the document, at
> approval or to other documents. Every place of a listed value is in the list, ticked or not.
> **And slice 4:** a finding lists its value's other places in review, and Accept hides those ticked, where
> an approval used to.

The owner's words: "A spread shall happen within the document as soon as a
mark is made but spread to other documents will happen on approval."

Until now nothing spread before approval: approving a document marked every
other place of its values in that document and in the rest of the project.
This changes the first half only. Spreading to other documents still waits
for approval, with its heads-up, as the PRD (SET-2) and the HLD describe; the
PRD's and HLD's "nothing spreads before approval" now holds for the other
documents only, a change for the owner to make in the live documents.

## 1. What spreads at once

*   **Hand marks and search's Mark all** (owner, 2026-12-21). Selecting text
    and picking a type marks every other place of that value in the same
    document. Mark all already marks every match, so its spread rarely adds
    anything.
*   **Not findings ticked in a review, nor merged findings.** They keep to
    the places found until the document is approved, as before.
*   **A box over part of an image** covers the same part of every copy of
    that image in the same document at once (owner, 2026-12-21), by the rules
    approval uses: the box must lie mostly on one image, and an image too
    small, too plain or page-sized is never matched. The box is anchored to
    its image as it spreads, so it and its copies are one row in the marks
    panel.

## 2. Matching

*   **By approval's rules, unchanged:** whole words, ignoring case, spaces,
    line ends and the dashes and dots inside a number; never across a page.
    Marking "Roe" marks the "Roe" of "Jane Roe" and leaves "Monroe".
*   **But part of a word, selected by hand** (owner, 26 December 2026), is
    found inside words at the end cut there: "Kulkar" selected in
    "Kulkarni" is hidden in every "Kulkarni", and "Roe" selected in
    "Monroe" in every word that ends so. It is another value than the
    whole word "Roe". The other documents are asked about it by the same
    rule. "Only this" still hides the one place.
*   **A place already held** by a mark of the same value gets no new mark. A
    place inside a wider mark of another value gets a mark of its own, as at
    approval (owner, 2026-12-22, Mark all's spread included), so the value
    stays hidden if the wider mark is removed.
*   **The new marks take the mark's type** and are not flagged New: the user
    made them.

## 3. Undo

*   **One step** (owner, 2026-12-21): one Undo takes back the mark and every
    place it spread to, and Redo brings them all back.
*   **The places are found after the mark lands,** from the document's stored
    text, in the PDF worker. They join the mark's own step, whatever the user
    did meanwhile: they are added to every step of undo and redo that holds
    the mark, so no step is added and nothing to redo is lost.
*   **While marks can't be added to the document,** as when any document is
    being approved, or this one is updated, the spread
    waits and lands afterwards. It is dropped when no step holds the mark any
    more, or the project closes while it waits; approving the document then
    marks the places, as it always has.
*   **A download, and closing the project,** wait for a spread under way, so
    neither leaves its places out.
*   **During a run and a findings review** a mark spreads at once, as at any
    other time. Until 2026-12-23 it waited for their end
    ([mark-during-review.md](./mark-during-review.md), section 1).

## 4. What the user sees

*   **The marks only** (owner, 2026-12-21): the other places turn red and the
    marks panel row counts them. No notice and no new announcement.
*   **A spread that fails says so** (owner, 2026-12-22): "The other places of
    this value couldn't be marked. Approving the document marks them." It
    fails when the document's stored text can't be read or searched. The mark
    itself stands. The notice goes when an approval starts or the project
    closes, and does not show for a mark undone meanwhile.

## 5. Out of reach

*   A document still being read by OCR gets no spread until it has joined.
*   A document whose stored text can't be read gets none, says so (section
    4), and its update starts, as at approval.
*   Two numbers with the same digits and other dashes, such as the SSN
    123-45-6789 and the EIN 12-3456789, are one value by the matching rules,
    so marking one marks the other in its type. The owner kept the rules
    (2026-12-22).

## Order of decisions

| Point | Choice | Date |
|---|---|---|
| Within the document | At once, as a mark is made | 2026-12-21 |
| Other documents | On approval, as before | 2026-12-21 |
| Which marks | Hand marks and Mark all; not findings | 2026-12-21 |
| Image boxes | Copies in the document at once | 2026-12-21 |
| Undo | One step with the mark | 2026-12-21 |
| Feedback | The marks only | 2026-12-21 |
| A failed spread | A notice; approving marks the places | 2026-12-22 |
| Numbers that differ only in dashes | One value, as before | 2026-12-22 |
