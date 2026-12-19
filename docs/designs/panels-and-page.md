# The panels and the page: groups, clicks, crosses and steps

*   **Author:** Sahil Chaddha
*   **Status:** Decided and built. The owner chose each answer on 2026-12-19,
    from mockups, after testing the app by hand.
*   **Date:** 2026-12-19

Four pieces of the owner's feedback of 2026-12-19 about the marks panel, the
findings panel, the Stand-ins tab and the page view. In the owner's words:

1.  "In stand-ins and findings group by category."
5.  "Clicking on a mark in main view shall highlight in the mark panel. Same
    experience for when reviewing findings."
7.  "Cross button over the marks while reviewing findings in the main view
    itself. Clicking that cross button in main view shall untick it in the
    findings panel. Also a cross button in normal view with mark panel."
11. "A way to navigate all occurrences of a finding/marking in their
    respective panel. An up and down arrow."

After testing what was built, the owner sent four fixes on 2026-12-19: an
unticked found value leaves the page; the cross is smaller, round, in the
outline's colour, and sits beside the box's end, apart from the end edge
handle; a click on a marks row's value selects
it, so two rows no longer stay highlighted; and the Stand-ins tab's search
field no longer shrinks. Sections 5 and 7 say what they changed.

Where this document differs from [auto-mode-polish.md](./auto-mode-polish.md),
[model-stage.md](./model-stage.md) (appendix C) or
[pseudonyms-and-restore.md](./pseudonyms-and-restore.md) (section 8), this one
takes precedence; each of those says so where it changed.

## 1. Rows under their type

*   **A category is a type.** Person, Email, SSN, a type the user named: one
    group per type that has a row.
*   **The groups come in the order of types:** the built-in types in the
    schema's order, the general types first and the identifiers after them,
    then the user's own types by name. This is `typeOrder`
    (pseudonyms-and-restore.md, D4).
*   **Within a group, the rows keep the order they had.** In the findings
    panel that is the order fixed when the review opens; in the marks panel,
    the order the marks were made.
*   **The findings panel** groups the rows inside each stage's section, so
    "Patterns" and "Model" keep their headers, which say where each stage is,
    and their notices. A run of the pattern stage alone has no section
    headers, only the groups.
*   **The marks panel** groups its rows the same way, in each of its views:
    This document, Whole project and New.
*   **The Stand-ins tab** has a header row per type above that type's rows.
    Linking happens within one type, so the rows to link sit together. Its
    search field keeps its height however long the rows grow.
*   **Each group folds.** Its heading is a button, "Person · 3", with the
    number of rows; every group is open at first. A group opens again by
    itself when the row the user goes to is in it: a mark or a found value
    clicked on the page, or a row retyped into it. On the Stand-ins tab the
    group of the stand-in being linked into stays open.
*   **A retyped row moves** to its new type's group, and focus goes with it
    to its type control. This replaces "Changing a row's type never moves
    it" (auto-mode-polish.md, "What a row is"). A type picked with the
    pointer still leaves its picker without an outline after the move.

## 5. A click on the page

*   **A click that does not drag,** on a mark, highlights its row in the
    marks panel and brings the row into view. The highlight stays until
    another click: on another mark, or on the page away from any mark, which
    clears it. While it stays, the mark is drawn stronger, with its type on
    its tag, and its cross shows.
*   **A drag still marks.** A drag that starts on a mark selects text or
    draws a box, as before. A press and release within 3 CSS pixels is a
    click.
*   **In a findings review,** a click on a found value selects its row at
    the place clicked, as the row's link does at the first place: the row is
    current, tinted and brought into view, the edge handles show, and the
    place clicked is filled. Focus stays where it was, so a click on the
    page never jumps to the first place's handle.
*   **A click on a row's value** in the marks panel selects its mark at the
    first place in page order, as a click on that mark on the page does, and
    brings it into view. One row is selected at a time: a click on another
    row's value, a step with its arrows or a click on another mark moves the
    selection, and the row before goes back to its count, "12 places".
*   **By keyboard,** Tab from a page goes to the crosses of its marks or
    found values (section 7). A cross that takes focus highlights its row in
    the same way.

## 7. A cross on the page

*   **The cross acts on the whole value,** as the panels do. In a review it
    unticks the finding, every place of it. Outside a review it removes the
    mark's value from the document, every place of it, as the row's remove
    button does; Undo brings it back. Keeping a value in some places and
    removing it in others stays rejected (auto-mode.md, alternative 18).
*   **An unticked found value leaves the page:** no outline, no cross, and
    a click there does nothing. It is ticked again from its row, or with
    Undo. While its row is selected, its edge handles show at its places, as
    a ticked one's do; nothing else of it does.
*   **Where it sits and how it looks:** beside the end of the first box of
    the mark, or of the found value's place, on each page it reaches, level
    with the box's middle, joined to the outline by a short stem. It is a
    14-pixel circle in the outline's colour, red, or blue for a new mark and
    for a found value picked to merge, with a white ×. An invisible 24-pixel
    square takes its click, so it keeps the 24-pixel target size; it starts
    just past the 5 pixels beyond the edge where a selected value's end edge
    handle takes the pointer, so the cross and the handle never share it.
    Zoomed out, it can cover the start of the next word while it shows. A
    mark's cross at the page's edge comes in over the box, so its area stays
    on the page. It is named "Remove Jane Roe" or "Untick 7788 2211".
*   **When it shows:** while its mark or value is pointed at and for 0.4
    seconds after, so the pointer can reach it, while the pointer is on the
    cross, while the mark is clicked or highlighted from its row, while the
    found value is selected, and with keyboard focus. Hidden, it takes no clicks, so it never covers the text
    beside it. It is always in the tab order, after its page.
*   **A selected found value shows its cross and its edge handles side by
    side:** a drag anywhere on the end handle moves the edge, and a click on
    the cross unticks the value.
*   **A drag that starts on a mark's cross** selects text or draws a box,
    as anywhere else on the page; only a click on it presses it. The page
    under the cross takes the pointer for it, and shows the pointer's hand
    over it. A found value's cross, on pages that take no marks while a
    review is open, takes the pointer itself.
*   **After a removal** by a cross from the keyboard, focus goes to the page
    it was on; after an untick, to the finding's tick in its row, as the
    cross is gone with the value.
*   **None while marks can't be changed:** on the cleaned pages, while the
    engine is busy, or while a review locks hand marking.

## 11. Stepping through a row's places

*   **Two arrows,** up and down, on the line under the row's value, after
    its places. Like a finding's pencil they are hidden until the row is
    hovered or holds focus, and they are always in the tab order. Only a
    row with two or more places has them. The order on the line is the
    arrows, then the pencil.
*   **The line says how many places, with no page:** "12 places", or
    "Place 2 of 12" while one of them is shown. This replaces "3 places,
    pages 1 and 4" in both panels, and "page 2" for a mark at one place,
    which now says "1 place". The names a screen reader hears for a row's
    controls keep their pages, as before.
*   **A step** goes to the next or the previous place in page order, round
    from either end; the first press goes to the first place, or with the
    up arrow to the last. The pages scroll to the place. In the marks panel
    the mark there is highlighted as a click on it would; in the findings
    panel the finding is selected at that place, its place filled. Focus
    stays on the arrow, so it can be pressed again.
*   **A screen reader** hears the place and its page as it changes: "Place
    2 of 12, page 2".

## Order of decisions

| Point | Choice | Date |
|---|---|---|
| Grouping | By type, inside each stage's section; the marks panel too; groups fold, open at first; a retyped row moves | 2026-12-19 |
| Click on the page | A plain click on a mark or found value; a drag still marks; the row is brought into view | 2026-12-19 |
| Cross on the page | The whole value, shown on hover, click, highlight and focus; an unticked value gets a tick | 2026-12-19 |
| Arrows | On the places line, hidden until hover or focus; the count only, "12 places" or "Place 2 of 12", no pages | 2026-12-19 |
| Unticked on the page | An unticked found value shows nothing on the page; its row or Undo ticks it again. Replaces the grey dots and the tick | 2026-12-19 |
| The cross's look | A 14-pixel circle in the outline's colour with a white ×, beside the box's end on a stem, in a 24-pixel click area | 2026-12-19 |
| Cross and edge handles | Apart: the cross's click area starts past the end handle's, so both show on a selected value | 2026-12-19 |
| Unticked and selected | Its edge handles show while its row is selected | 2026-12-19 |
| One row selected | A click on a row's value selects its mark, so no other row stays highlighted | 2026-12-19 |
