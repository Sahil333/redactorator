# Search and mark

*   **Author:** Sahil Chaddha
*   **Status:** Decided. The owner chose each answer on 2026-12-19, from
    mockups of three layouts, and changed the matching after testing it by
    hand on 2026-12-20 (section 3).
*   **Date:** 2026-12-19, changed 2026-12-20

The owner's feedback of 2026-12-19, in their words: "Add search and mark
feature". It is REV-10 of the PRD, "Search by text or regex and mark every
match", which [auto-mode.md](./auto-mode.md) left for a later addition. This
document builds the plain-text half of it; regular expressions wait (section
3).

## 1. Where it lives

*   **A find bar over the pages,** at the top right of the page area, under
    the top bar. The marks panel, or the findings panel, stays in view beside
    it. Two other layouts were shown and not chosen: a Search view in the
    side panel, with a tick per value, and a field in the top bar.
*   **It opens** by Ctrl+F (Cmd+F on a Mac) while a document's tab is in
    front, in place of the browser's own find, which cannot read the pages:
    they are drawn on a canvas. It also opens from a button, "Find", at the
    left of the zoom controls at the bottom right of the pages; the button
    closes it again. The owner first chose a button in the top bar, which
    had no room for it: at 1280 pixels the bar would no longer fit on one
    line. Ctrl+F on an open bar puts focus in its field with the text
    selected.
*   **It closes** by Escape in the bar or by its close button, and when
    another document is opened. Focus goes back to where it was before the
    bar opened. Reopened, the field holds the last search.
*   **On other tabs** (the Stand-ins tab, a restore result) there is no
    button, and Ctrl+F is the browser's. While a dialog is open, Ctrl+F
    does nothing.

## 2. Reach

*   **The open document only.** Approving it spreads its values to the rest
    of the project, as before.

## 3. What is searched for

*   **Plain text only, for now.** Regular expressions, with the question of
    how a slow or invalid one is handled, wait for "patterns a user writes",
    a later addition. Nothing is saved for later.
*   **Parts of words are found** (owner, 2026-12-20, after testing: "Search
    only finds full words and not parts of words"), with no switch: "roe"
    finds "Roe" and the "roe" in "Monroe", and "1234" finds it inside
    "91234 5678". This replaces "a match sits on word boundaries" of
    2026-12-19. Search has its own path for it
    (`engine/model/match.ts:findAnywhere`); spreading at approval keeps to
    whole words (`findAll`), unchanged.
*   **The spread's other rules stay, with no switch** (owner, 2026-12-20):
    case, spaces and line ends, and the dashes and dots inside a number are
    ignored; a match never crosses a page; the punctuation at either end of
    what is typed is dropped, so "Jane Roe," finds "Jane Roe". Approval
    already marks every such spelling of a value in its own document, so an
    exact or case-sensitive search would promise what approval then undoes.
*   **At least 3 characters other than white space** (owner, 2026-12-20):
    below that nothing is found, and the bar says "Type at least 3
    characters." Spaces don't count; punctuation does.
*   **Text with no letter or digit** finds nothing, and the bar says so.
*   **Every page's text is read** when the bar opens, from the PDF worker, as
    the page list reads a page's text when it nears the screen. A scan read
    by OCR is searched in its OCR text. While pages are still being read,
    the matches found so far show. Pages with no text, such as a scan read
    with OCR off, and pages whose text could not be read, are counted in
    the bar ("2 pages have no text to search"),
    so nobody takes "No matches" to mean the value is not on them.
*   **Cost the owner accepted:** each page's text that arrives re-renders the
    app once, as it does today when a page is scrolled to. A long document's
    first search does this once per page.

## 4. What the user sees

*   **Each match is outlined in blue** on its page (the accent colour, apart
    from the red of marks and the dashed red of found values); the match in
    view is filled. A match on a scan leans with its words, as a mark does.
    A match that is already marked keeps its red mark and gets no outline,
    unless it is the match in view.
*   **The bar's count:** "2 of 4 · 1 marked", or "4 matches · 1 marked"
    before a step, or "No matches".
*   **Stepping:** the up and down buttons, Enter and Shift+Enter in the
    field, go to the next or previous match in page order, round from either
    end. The pages scroll to it. Focus stays where it was.
*   **A screen reader** hears the count as the search changes, and "Match 2
    of 4, page 1" at each step. The key help is screen-reader-only text.
*   **The outlines go** when the bar closes.

## 5. Marking

*   **Mark all** marks every match not already marked, each as a mark at its
    place, of the letters that matched only: "roe" inside "Monroe" marks
    "roe", not the whole word. It uses the type chosen in the bar's type
    picker. The picker starts
    at the last type used, as a hand mark's does. Its button says how many it
    marks: "Mark 3".
*   **One undo step** takes back all the marks one Mark all made. The engine
    gets `marks.addAll`; its record is the one `marks.add` makes, carrying a
    list of marks, so undo, saving and the review state work as for a hand
    mark.
*   **A match is already marked** when one text mark covers it whole, as when
    it sits inside a marked value: Mark all neither counts nor marks it
    (owner, 2026-12-20). A match a mark covers in part is marked again, as
    hand marking allows. When Mark all marks another match of the same value,
    the spread then marks the ones inside marked values too (owner,
    2026-12-22), so the panel can count more places than the button did.
*   **Spreading goes by whole words, as before.** A value marked inside a
    longer word, such as "roe" in "Monroe", spreads to every "roe" standing
    as a word of its own, and not into other words: in its document as soon
    as it is marked, and in the others at approval
    ([spread-in-document.md](./spread-in-document.md)).
*   **The marks show in the marks panel** like any other: plain-text matches
    are one value, so they form one row with its places.
*   **A screen reader hears** "Marked 3 places as Person."

## 6. While marks can't be changed

*   **On the cleaned pages**
    search still finds, counts and steps through the matches, and Mark all
    is disabled with the reason as its description and hover text: "Marks can
    be changed on the original pages." While Auto runs and during a findings
    review Mark all works, as other hand marking does (since 2026-12-23;
    [mark-during-review.md](./mark-during-review.md)).
*   **The outlines** are drawn there where the text is on the
    original pages.
*   **While pages are still being read,** Mark all is disabled with "Wait
    until every page is read.", so it never marks only the matches found so
    far.

## Order of decisions

| Point | Choice | Date |
|---|---|---|
| Where | A find bar over the pages, Ctrl/Cmd+F and a button beside the zoom controls (the top bar had no room) | 2026-12-19 |
| Reach | The open document | 2026-12-19 |
| Patterns | Plain text only for now; regular expressions later | 2026-12-19 |
| Matching | The spread's rules, no switch | 2026-12-19 |
| Matching | Parts of words too, no switch; the other rules stay; spreading keeps whole words | 2026-12-20 |
| Shortest search | 3 characters other than white space | 2026-12-20 |
| Marking inside words | The letters that matched; none inside a marked value, except by the spread (2026-12-22) | 2026-12-20 |
| Marking | Mark all, one type, one undo step (`marks.addAll`) | 2026-12-19 |
| Locked | Finds and steps; Mark all disabled | 2026-12-19 |
| Cost | A re-render for each page's text, as today | 2026-12-19 |
