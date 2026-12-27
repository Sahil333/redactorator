# Merging findings in a review

*   **Author:** Sahil Chaddha
*   **Status:** Decided and built. The owner chose each answer on 2026-12-19,
    from mockups of three gestures, after the case was tried in the app, and
    widened what may be merged the same day (M2).
*   **Date:** 2026-12-19

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 4 (sections 3 and 6).** A part whose found
> places a merge takes in stays a row while its value stands elsewhere in the document. A merged value is
> searched for its other places too. Accepted unticked, a merge leaves its parts visible, so a later run
> offers none of them. **And slice 5:** a merge is settled by an approval or the next run, as there is no Accept.
> **And slice 6:** the bar and the picked rows are in the one list of values.
> **And slice 7 (section 5 there), which replaces M1, M2, M5, M6 and M7:** any values merge, of any section, marked
> by hand or found, on two pages too. "Merge with…" in a row's menu or Cmd-click picks the first, plain clicks the
> others, and a pill at the foot of the pages merges, with the text between or only the values. Split in
> the row's menu takes a merge apart. Merges are stored with the project, no longer with the findings.
> **And slice 8 (section 5 there).** The two are named Fill merge and Concatenate merge, beside a third, One value
> merge, for one value spelled in several ways. The pill's button does the likeliest in one press.

The owner's feedback of 2026-12-19, in their words: "Discover the merging
experience of multiple findings into one when doing the review - cmd + select
marks to merge. Mainly required in cases where NER model breaks one name into
multiple name e.g. Shams Hasan Rizvi into two names - Shams and Hasan Rizvi."

Where this document differs from [auto-mode.md](./auto-mode.md) (D11),
[auto-mode-polish.md](./auto-mode-polish.md) ("What a row is") or
[review-undo.md](./review-undo.md), this one takes precedence; each of those
says so where it changed.

## 1. What a user could do before

Tried in the app with the model answering "Shams" and "Hasan Rizvi" as two
Person findings of "I, Shams Hasan Rizvi, of 14 Park Road":

*   The only tool was the edge handle. The end of "Shams" moved over "Hasan
    Rizvi" widened the row "Shams" to "Shams Hasan Rizvi", its title
    unchanged; the row "Hasan Rizvi" stayed, ticked, its outline under the
    wider one.
*   Accept made two marks that overlap, "Shams Hasan Rizvi" and "Hasan
    Rizvi": two values in the marks panel, so two stand-ins.
*   A later run offered "Shams" again, ticked, inside the wider mark, since
    a mark of another value does not hide a found value (D11).
*   The way out was to untick "Hasan Rizvi" at every review, and "Shams" at
    every later run.

## 2. What the user sees

*   **Picking.** Cmd+click on a Mac, Ctrl+click elsewhere, on a found value
    on the page or on a row's value in the findings panel, adds that finding
    to a pick, or takes it out again. On the page it picks the place
    clicked; in the panel, the row's place gone to last, or its first. A
    picked row is tinted in the accent blue with a bar at its left and says
    "Picked"; its picked place is outlined in the accent blue on the page,
    apart from the red of found values.
*   **The merge bar.** While a finding is picked, a bar above the rows says
    how many are picked, "2 picked", with two buttons: "Merge" and "Clear".
*   **Merge** merges the picked findings. It is disabled, with the reason as
    its description and hover text:
    *   "Pick at least two findings to merge." while fewer than two are
        picked;
    *   "Pick findings of one section." when the pick holds rows of both
        Patterns and Model;
    *   "Pick findings on one page." when the picked places are on different
        pages;
    *   "These findings lie inside one another." when one picked place holds
        all the others, so there is nothing to join.
*   **A plain click** on a row or a found value selects it as before, and
    clears the pick. Clear, which then puts focus on the panel's heading,
    and Escape with focus in the panel's list, clear it too. The pick also clears after a merge, an undo or redo, and
    when the review ends or another document is opened.
*   **By keyboard,** Cmd+Enter or Ctrl+Enter on a row's value picks it or
    takes it out; Tab reaches the bar's buttons; Escape clears the pick. The
    key help is screen-reader-only text, the row value's description, as for
    other keys.
*   **A screen reader hears** each change of the pick, "Shams picked, 2
    picked" or "Shams taken out, 1 picked", and the merge, "Merged into
    Shams Hasan Rizvi".
*   **After the merge** the merged row is selected at its first place, as its
    row's link selects it: focus goes to its first edge handle. Its text
    reads a line end or a run of spaces as one space.
*   **Should the engine refuse a merge** the panel offered, as when a picked
    place has moved since it was picked, the pick is cleared and the message
    area says "These findings could not be merged. Pick them again."
*   **Undo** takes the merge back as one step, "Undo: merge of Shams Hasan
    Rizvi", and selects the first part's row again. Redo puts it back. There
    is no other way to split a merged row.

## 3. What may be merged

*   **Any two or more findings on one page,** whatever lies between them.
    The merge runs from the start of the first to the end of the last and
    takes every character between: "Shams Hasan Rizvi", "Rizvi, Shams", a
    name broken over two lines, or "Shams called Priya Natarajan and Hasan
    Rizvi" alike.
*   **Of any types,** within one section: Patterns or Model. The two stages
    keep their reviews apart (model-stage.md, appendix C, C-4).
*   **A merged row can be merged again** with another finding.

## 4. The merged row

*   **Its text** is the whole stretch from the first part to the last, as
    the page writes it: "Shams Hasan Rizvi".
*   **Its places** are the place picked, and every other place on any page
    of the review where the same whole text stands (read as the spread reads
    a value: case, spaces and line ends aside), beginning with a place of
    the first part and ending with a place of the last. "Shams Hasan Rizvi"
    broken over two lines is such a place; "Later Shams called Hasan Rizvi"
    is not.
*   **A finding in between** that lies wholly inside the stretch, at one of
    its places, is taken into the merge there and leaves its own row at that
    place. Where a part, or a finding in between, stands elsewhere it keeps
    its own row with those places. A row with no place left leaves the list.
*   **Its type** is the type the first part had when merged, and can be
    changed as any row's. Its candidates are those of everything it took in.
*   **It starts ticked,** whatever its parts were.
*   **It sits** in its section, in its type's group, in the order rows have:
    strongest evidence first, then its first place.
*   **It is a row like any other:** ticked, typed, its edges moved, and
    merged again.

## 5. After Accept, and a later run

*   **Accept makes one mark at each place of the merged row,** as for any
    row: one value in the marks panel, one stand-in. The parts' other places
    are marked as values of their own.
*   **A later run** that splits the name again does not offer a part where
    it lies wholly inside a text mark of its own type: "Shams" is not
    offered inside the mark "Shams Hasan Rizvi". This is a change to D11
    (section 7): it holds for every found value and every text mark, hand
    marks too. A value inside a mark of another type is still offered, as
    the SSN inside a hand mark on a name is. A value's own type here is the
    type the run found it as, its default candidate, so that changing a
    row's type in a review never makes it disappear. *Since 2026-12-22* a
    place whose edges the user moved past the mark, so that a letter or digit
    of its span lies outside it, is offered.

## 6. What changes underneath

*   **A merge is a change of the review,** stored as a tick is, under the key
    of the merged value: `joins`, a list of pairs `[first, last]`, the keys
    of the parts that begin and end it, with the type of the first part and
    `ticked: true`. It is one `findingChanged` record, so a merge is one step
    of the review's undo (review-undo.md), whose snapshot already holds
    every change.
*   **The resolver** (`engine/model/resolver.ts`) applies the joins after
    joining hits on the same span (step 2) and before joining places by key
    (step 3): on each page, a span of the first part and a later span of the
    last, the text from the one's start to the other's end reading as the
    merged value's key, become one span over that stretch; every span lying
    wholly inside it is taken in, with its readings. It repeats until no join
    applies, so a merge of a merged row applies after the merge that made
    it. Step 4 leaves out a place lying wholly inside a text mark of the
    row's type, when that mark hides its whole span too (section 5).
*   **The command** `session.findings.merge(document, stage, picks)` merges
    the findings picked, each named by its key and the index of its place.
    It is refused with `unknown-finding` when fewer than two findings are
    picked, a key is no row of the stage's review or a place none of its
    row's, the places are on different pages, or one holds all the others.
    It is allowed while the model still reads, as a tick is. It returns the
    merged value's key and its text at the place picked.
*   **The step's tag** is `{ kind: "review", change: "merged", key, text,
    first }`: the merged value's key and text, and the first part's key,
    which undo selects.
*   **The state file** keeps its format and version
    (`redactorator-findings-state`, 1): a change may now hold `joins`. A
    build before this one ignores the field and reopens the review without
    its merges. Projects are not touched.
*   **Re-rendering.** The pick is the app's own state, beside the selected
    row (`app/useFindings.ts`), never the engine's root state. A merge is one
    record and one `findingsResolved` for its stage, as a tick.

## 7. What this replaces

| Before | Now |
|---|---|
| auto-mode-polish.md, "What a row is": "Rows never join and never split" | Rows join when the user merges them; two rows whose spans come to read alike still stay two rows |
| auto-mode.md, D11: "A found value is left out only where that same value is already marked" | Also where it lies wholly inside a text mark of its own type; neither where the user's edges reach past the mark (section 5) |
| auto-mode.md, section 4: a value the user lengthened is offered again inside the wider mark | Not where the wider mark has the value's type; still where it has another |
| review-undo.md, section 2: "A later merge of two findings, which is planned" | Built: a merge is one step, kept with the other changes |
| A name split in two by the model gave two marks that overlap, two stand-ins, and its first part offered again at every run | One row, one mark value, one stand-in; not offered again inside its mark |

## 8. Decisions

| # | Point | Choice | Decided by |
|---|---|---|---|
| M1 | The gesture | Cmd/Ctrl+click on found values or rows to pick, then Merge in a bar over the rows; not an edge dragged over a neighbour, nor a join button between two values. By keyboard Cmd/Ctrl+Enter on a row's value, Escape clears | owner, 2026-12-19, option A of three mockups |
| M2 | What may be merged | Any two or more findings on one page, with all the text between them; any types; one section. First chosen as findings with no letter or digit between them, then widened | owner, 2026-12-19 |
| M3 | The merged row | The whole stretch; the first part's type; ticked; in its type's group | owner, 2026-12-19 |
| M4 | The other places | The place picked, and wherever the same whole text stands from a place of the first part to one of the last; elsewhere the parts keep rows of their own | owner, 2026-12-19 |
| M5 | Taking it back | Undo only, one step; no Split | owner, 2026-12-19 |
| M6 | A later run | A found value is not offered where it lies wholly inside a text mark of its own type | owner, 2026-12-19 |
| M7 | Hand marks | The findings review only, for now | owner, 2026-12-19 |
| M8 | The words of the bar, the reasons, the announcements and the undo step | As in section 2 | proposed with this document; agreed by the owner, 2026-12-19. "These findings lie inside one another." and the sentence for a refused merge were added with the build |
| M9 | A finding between the parts | Taken into the merge at that place | owner, 2026-12-19 |

## 9. Tests

`tests/e2e/merge-findings.spec.ts`, on `fixtures/merge-names.pdf`: "Shams
Hasan Rizvi" on page 1 and broken over two lines on page 2; "Later Shams
called Priya Natarajan and Hasan Rizvi" on page 3; a card number on page 4.
The model answers each name as a Person:

*   findings picked by Cmd/Ctrl+click on the page and in the panel, the bar
    and its count, Merge, and the merged row with its two places beside the
    rows left at page 3;
*   the same by keyboard alone, with the announcements;
*   two findings with a third between them, which the merge takes in;
*   Merge disabled with its reason for one finding, for two pages, for rows
    of both sections, and for a finding inside another; a plain click and
    Clear clear the pick, and Clear puts focus on the heading;
*   a merge while the model still reads, which the pages read after take;
*   undo and redo of a merge as one step; a reload that keeps the merge;
*   Accept: one mark value at each place of the merged row, the download
    judged by the outside checker, then a later run that does not offer the
    parts inside the mark, and does inside a mark of another type.

## 10. Not in this work

*   Merging marks in the marks panel outside a review (M7).
*   A Split button (M5).
*   Merging across the two sections, or across pages (M2).
