# The panels and the page: groups, clicks, crosses and steps

*   **Author:** Sahil Chaddha
*   **Status:** Decided and built. The owner chose each answer on 2026-12-19,
    from mockups, after testing the app by hand.
*   **Date:** 2026-12-19

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 3 (section 3).** The cross on a mark
> unticks every place of its value ("Untick Jane Roe") in place of removing it: the places stay listed,
> drawn with a thin outline, each with a tick that takes them back. A marks row's arrows are "‹ 2 / 4 ›" at
> the end of its line, and its type is changed and it is removed from its ⋯ menu. **And slice 4:** the rows of
> findings and of the gate have the same arrows. A finding's places left unticked stay on the page too,
> outlined thinly, each with a tick.
> **And slice 6 (section 3):** the marks panel, the findings panel and their tabs (section 13) are one list of
> values, in three sections, by type inside each, or by type alone once approved. The rows of a type follow
> the document.
> **And slice 8 (section 3):** the cross removes again: it takes the value off the list at every place, found or marked by
> hand. The row's box unticks. "Removed", at the end of the list, brings values back.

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

On 2026-12-23 the cross moved above the value's line of text
([mark-during-review.md](./mark-during-review.md), section 4), and the owner
sent four more changes: the cross of a found value, and a click away from the
found values, unselect the selected one; a click on the page brings its row to
the top of the panel; the document list can be made wider or narrower; and a
document's full name shows on hover. Sections 5, 7 and 12 say what they are. The findings
and the marks became two tabs the same day; section 13 describes them.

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
    marks panel and scrolls the row to the top of the list, or as near as the
    end of the list allows, also when it was in view. The highlight stays until
    another click: on another mark, or on the page away from any mark, which
    clears it. While it stays, the mark is drawn stronger, with its type on
    its tag, and its cross shows.
*   **A drag still marks.** A drag that starts on a mark selects text or
    draws a box, as before. A press and release within 3 CSS pixels is a
    click.
*   **From a found value** ([mark-during-review.md](./mark-during-review.md),
    section 4), a drag with Select text selects the finding, as a click does,
    and marks nothing; so does a double-click on one. With Draw box a box can
    start on one.
*   **Where a mark and a found value lie over each other,** the one whose box
    under the pointer is smaller takes the press, or the mark if they are the
    same size.
*   **In a findings review,** a click on a found value selects its row at
    the place clicked, as the row's link does at the first place: the row is
    current, tinted and scrolled to the top of the list, the edge handles
    show, and the place clicked is filled. If the Marks tab was in front, the
    Findings tab comes forward (section 13). Focus stays where it was, so a
    click on the page never jumps to the first place's handle.
*   **One thing is selected at a time,** a mark or a found value: selecting
    either lets go of the other. **A click anywhere else in the page view**
    lets go of both: a found value's edge handles
    go, and its row is no longer current. So does a press on a found value's
    cross, and a mark made or retyped by hand, which can take places off the
    finding and must not move the pages. Its tick stays as it is, and so do findings picked to merge.
*   **A click on a row's value** in the marks panel selects its mark at the
    first place in page order, as a click on that mark on the page does, and
    brings it into view. One row is selected at a time: a click on another
    row's value, a step with its arrows or a click on another mark moves the
    selection, and the row before goes back to its count, "12 places".
*   **By keyboard,** Tab from a page goes to the crosses of its marks or
    found values (section 7). A cross that takes focus highlights its row in
    the same way.

## 7. A cross on the page

*   **The cross acts on the whole value,** as the panels do. A found value's
    unticks the finding, every place of it. A mark's removes the
    mark's value from the document, every place of it, as the row's remove
    button does; Undo brings it back. Keeping a value in some places and
    removing it in others stays rejected (auto-mode.md, alternative 18).
*   **An unticked found value leaves the page:** no outline, no cross, and
    a click there does nothing. It is ticked again from its row, or with
    Undo. While its row is selected, its edge handles show at its places, as
    a ticked one's do; nothing else of it does.
*   **Where it sits and how it looks:** diagonally above the end of the first
    box of the mark, or of the found value's place, on each page it reaches,
    up and to the right of the box's corner, which it nearly touches. It is a
    14-pixel circle in the outline's colour, red, or blue for a new mark and
    for a found value picked to merge, with a white ×. An invisible 24-pixel
    square, with the circle in its lower left corner, takes its click, so it
    keeps the 24-pixel target size. That corner is on the box's upper corner, so it
    covers neither the next word nor the value's own edge handles. On a page's
    first line, where there is no room above, it goes diagonally below the box,
    and at a page's side it is moved in so that it stays on the page. While it
    shows it can cover the line above just past the value's end, or the line
    below on a page's first line; a press there still unticks or
    removes the value, and Undo takes it back (owner, 2026-12-23). It is named
    "Remove Jane Roe" or "Untick 7788 2211".
*   **The tag that names a mark's type** stays above the start of the value.
    Where the value is too short for the tag and the cross, the tag moves left
    until it ends where the cross's square begins, but never off the
    page.
*   **When it shows:** while its mark or value is pointed at and for 0.4
    seconds after, so the pointer can reach it, while the pointer is on the
    cross, while the mark is clicked or highlighted from its row, while the
    found value is selected, and with keyboard focus. Hidden, it takes no clicks, so it never covers the text
    beside it. It is always in the tab order, after its page.
*   **A selected found value shows its cross and its edge handles:** a drag
    anywhere on a handle moves the edge, and a click on the cross unticks the
    value. Where the cross of another place, a line below, reaches a handle,
    the handle takes the pointer.
*   **A drag that starts on a cross** selects text or draws a box,
    as anywhere else on the page; only a click on it presses it. The page
    under the cross takes the pointer for it, and shows the pointer's hand
    over it. Where a mark's cross and a found value's show at one spot, the
    mark's is pressed.
*   **After a removal** by a cross from the keyboard, focus goes to the page
    it was on; after an untick, to the finding's tick in its row, as the
    cross is gone with the value.
*   **None while marks can't be changed:** on the cleaned pages. While an
    approval is worked out or asks, the page takes no press. While a cleaned
    file is made, and once the PDF worker has stopped, marks and found values
    can be clicked, and their crosses show and can be pressed.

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

## 12. The document list

*   **Its width** is set as the page list's and the marks panel's are: by
    dragging the line at its side, or with the arrow keys, Home and End while
    the line has focus, from 160 to 480 pixels. It starts at 223, and is kept
    while the project is open, also while the list is hidden.
*   **A name too long for the list** is cut short, and shows in full on hover.

## 13. The findings and the marks as two tabs

While a document has a findings panel, a row of two tabs stands above it:
"Findings 23", the rows listed, ticked or not, and "Marks 4", the marks in the
document ([mark-during-review.md](./mark-during-review.md), section 5). Without
findings the marks panel stands alone under its heading.

*   **Both panels stay in the page,** the one behind hidden, so folded groups,
    the marks panel's view and findings picked to merge are kept over a switch.
    The marks panel starts afresh with each press of Accept, so the marks just
    accepted show.
*   **Findings is in front** when the findings appear, and each time the user
    comes back to the document. The last choice is not remembered.
*   **Selecting a found value on the page** brings Findings forward, by a click
    or by its cross taking focus. A click also scrolls its row to the top of the
    list. Unticking one with a click on its cross selects nothing and leaves the
    tab as it is. Picking one to merge brings Findings forward too, where the
    merge bar is ([merge-findings.md](./merge-findings.md), section 2).
*   **Selecting a mark on the page** brings Marks forward in the same ways, and a
    click scrolls its row to the top of the list. Removing one with a click on its
    cross leaves the tab as it is, and so does making a mark.
*   **An undo or a redo** brings forward the tab of the mark or the row it
    leaves selected. One that takes a mark away, or selects nothing, leaves the
    tab as it is.
*   **Accept and Close** are under Findings only.
*   **Each panel keeps its name and its count,** "5 so far" during a run. Its
    heading is not drawn under the tabs, but screen readers still find it. When
    focus goes to it, the line of the count is outlined.
*   **By keyboard** the tabs are one stop. Left, Right, Home and End move between
    them, as in the row of open documents.
*   **Focus is never left in the panel behind.** If it was in one panel when the
    other came in front, it goes to the heading of the one in front. After an
    untick with a cross by keyboard it goes to the row's tick, whose group opens
    if it was folded.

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
| The cross's place | Diagonally above the end of the value's first box, up and to the right of its corner and close to it, diagonally below it on a page's first line, moved in at a page's side; no stem. Replaces the place beside the box's end | 2026-12-23 |
| Unselecting a found value | Its cross, or a click anywhere else in the page view | 2026-12-23 |
| A click on the page and the panel | The row is scrolled to the top of its list, also when it was in view | 2026-12-23 |
| The document list | Its width can be changed; a name shows in full on hover | 2026-12-23 |
| Findings and marks | Two tabs over the two panels, Findings in front each time; a mark or a found value selected on the page, or by an undo or a redo, brings its tab forward, and making a mark does not | 2026-12-23 |
