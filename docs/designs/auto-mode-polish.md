# Auto mode polish: changes from the manual review of Phase 4

*   **Author:** Sahil Chaddha
*   **Status:** Decided, not built. Every decision below is the author's, made
    on 2026-11-29 in answer to the points the author raised while testing
    Phase 4 by hand.
*   **Date:** 2026-11-29

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 7 (section 5).** A row is named by the text it
> hides now, not by the text found. It splits and joins as its edges move, and "Edges moved in 1 of 3 places" is
> gone.

This document lists what changes after the author tested Auto mode by hand,
and groups the changes into five pieces of work. It adds to
[auto-mode.md](./auto-mode.md), the design of Phase 4. Where the two differ,
this document takes precedence, and the piece that builds a change also
brings auto-mode.md in line with it.

A "point" is one of the 23 points of the author's review. "The author" is the
one person who owns this product, as in auto-mode.md.

## Overview

The author ran every scenario of Phase 4 in the browser and wrote 23 points.
Most are about how the app reads and looks: the words on buttons, where
messages show, what the top bar holds. Three change how a findings review
behaves: how an edge move applies to a value's other places, whether rows
join, and whether the list re-sorts. One changes a rule of the legal pack.

Nothing here changes what a run finds, except that rule. Nothing changes how
a cleaned file is written.

## Words that change

One word for one thing. The left column is what the app says today.

| Today | After | Where |
| --- | --- | --- |
| "Found values" | "Findings" | The panel's title, its count ("8 findings"), every dialog and notice |
| "Found values are removed only once you confirm." | Removed | The Findings panel |
| "Mark 7 values for removal" and "Keep all 7 values in the file" | "Accept" | The panel's main button. No count. The word never changes |
| "Mark 7 values for removal?" | "Accept 7 findings?" | The confirm dialog's title |
| "1 unticked value stays in the file and will not be offered again in this document." | "1 unticked finding stays in the file and will not be offered again in this document." Since 19 Dec 2026: "1 unticked finding stays in the file. A later run in this document offers it again, unticked." ([auto-mode.md](./auto-mode.md), D18) | The confirm dialog |
| (a confirm with nothing ticked) | "Accept with nothing ticked?" and "All 7 findings stay in the file and will not be offered again in this document." Since 19 Dec 2026 the second: "All 7 findings stay in the file. A later run in this document offers them again, unticked." | The confirm dialog |
| "Close without marking?" | "Close without accepting?" | The close dialog |
| "Run Auto mode" | "Auto", with three four-point stars | The top bar |
| "What to look for" | "Patterns" | The settings panel, the chip and its popover |
| "Select text", "Draw box" | Two icons, with those words as hover text and as the name a screen reader reads | The top bar |
| "Other" (the general type) | "Redacted" | The type list. The stored id stays `other` |
| "Wider in 2 of 3 places." | "Edges moved in 2 of 3 places" | A finding's row |
| "Projects are kept in the folder “X” on this computer." | Removed; the heading reads "Projects / X" | The Projects page |

"Approve" keeps its one meaning: approving a document. The author first asked
for "Approve" on the findings button and then chose "Accept", because two
buttons named Approve on one screen would do different things.

"Removal" goes from the review's words because the same review will later
feed pseudonymisation, where nothing is removed.

## Piece 1: the findings review

Points 5, 6, 7, 10, 11, 14, 15, 16, 17, 18, 19 and 21.

![The Findings panel](./auto-mode-polish/findings-panel.svg)

### What a row is

*   **A row is one value as found, for the whole review.** Its title is the
    value as the run found it and never changes, whatever edges are moved.
*   **Rows never join and never split.** Today two rows whose texts become
    equal after an edge move turn into one row, and that row never splits
    again. That goes. Two rows that end a review with the same text become
    one mark value when the review is accepted, as any two marks of one text
    do. *Changed on 2026-12-19 by [merge-findings.md](./merge-findings.md):
    rows join when the user merges them, by Cmd or Ctrl and Merge; two rows
    whose texts become equal after an edge move still stay two rows, and a
    merged row splits only by undo.*
*   **The order of rows is fixed when the review opens.** It is the order
    today's list starts in: strongest evidence first. Changing a row's type,
    ticking it or moving its edges never moves it. A later run makes a new
    order. *Changed on 2026-12-19 by [panels-and-page.md](./panels-and-page.md),
    section 1: the rows sit under a heading per type, each group's rows in
    this order, and a row whose type changes moves to its new type's group.*

### Moving an edge

Today a finding stores one edited text and searches for it at every place. A
second move that fits only one place therefore resets the others to the value
as found. That goes.

*   **A move applies to every place where the text it adds or removes is
    present, and leaves every other place as it was.** Moving the start of
    place 1 left over "No." widens every place that has "No." before it.
    Moving the end of place 1 right over "active" then widens only the places
    that have "active" after them; a place without it keeps its "No.".
*   **One line under the row says where places differ from the value as
    found:** "Edges moved in 2 of 3 places". It counts a place that is wider,
    shorter, or both. It replaces "Wider in…", which said nothing for a
    shortened place.
*   **A later run still offers a shortened value again, whole and ticked.**
    Unchanged.

This changes the engine's model of a finding: what is stored for an edge
move, how the resolver applies it, and what the state file holds. The piece
starts with a short design note for the author before any code. The note
covers:

*   what a stored move is (the added or removed text and its side, or a span
    for each place) and why;
*   how a move made at one place is matched at another when the two places
    write the value with different separators;
*   the state file's shape, with no version step and no migration, since
    there are no users yet;
*   what the outside checker must judge: places of one finding that end with
    different spans.

### A finding's type

![A selected finding on the page](./auto-mode-polish/edge-handle.svg)

*   **The type list is flat.** The picker lists a finding's candidates in the
    order the app already computes, nearest label first. The group "Other
    possible types (n)" goes.
*   **A picker only where Auto mode had a choice.** A row with several
    candidates shows the picker. A row with one candidate shows its type as
    plain text. This keeps the picker as the sign that a row has more than
    one candidate.
*   **Any row's type can be changed to any type.** On a row with one
    candidate, a pencil shows after the row's places when the row is hovered or has
    keyboard focus. It opens the same type picker a hand mark uses, with
    every type.

### Focus

The project keeps WCAG 2.2 AA, which asks for a visible indicator on whatever
has keyboard focus.

*   **Outlines show for keyboard focus only.** After a type is picked with
    the mouse, the picker shows no outline.
*   **The edge handle has no box around it.** The edge that has keyboard
    focus is drawn as a thicker bar, so it covers no letter beside it.

### The panel

*   **Select all.** One checkbox in the panel's heading. It is ticked when
    every finding is ticked, empty when none is, and shows a dash when some
    are. Clicking it ticks all, or unticks all when all are ticked.
*   **Accept and Close keep their places.** The two buttons never change
    width and never stack.
*   **A run that stopped or failed shows a warning box** at the top of the
    panel for as long as the review is open: yellow for "Stopped. Pages 46 to
    300 were not searched.", red for "The run ended early because of an
    error. Pages 46 to 300 were not searched.". The yellow is a new colour;
    the app has none today.

## Piece 1: the model of an edge move

The design note that "Moving an edge" asks for, written before any code of
piece 1. Three of its points had more than one defensible answer; the author
answered them on 2026-11-29, and they are marked "(author)". The building
session decided the others, which are mechanical, and says why at each.

Words used here, one for each thing:

*   **Row**: one finding in the Findings panel, one value as found.
*   **Place**: a page and the range where the run found the value. It never
    changes.
*   **Span**: what a place marks now: its place with its edges moved.
*   **Edge**: the start or the end of a span.
*   **Move**: one change of one edge at one place.

### What the app does today

Reproduced in the browser with `fixtures/auto-moves.pdf` and Medical chosen.
Its five lines are "Card No. 4000 0566 5566 5556 active", "Card No. 4000 0566
5566 5556 closed", "Ref 4000 0566 5566 5556 held", "Member ID: MBR-44718290"
and "Member No: 44718290". The run offers three rows: the card at three
places, `MBR-44718290` and `44718290`. The browser test
`tests/e2e/auto-moves.spec.ts` shows both behaviours and fails on main; it is
the first test of the build.

*   **The card.** The start of place 1 moved left over "No." widens places 1
    and 2 to "No. 4000 0566 5566 5556"; place 3 stays as found. The end of
    place 1 moved right over "active" then gives place 1 "No. 4000 0566 5566
    5556 active", and places 2 and 3 "4000 0566 5566 5556": place 2 loses its
    "No.". The row's title becomes "No. 4000 0566 5566 5556 active", and its
    line says "Wider in 1 of 3 places."
*   **The member ID.** The start of `MBR-44718290` moved right past "MBR-"
    makes the two member rows one row, `44718290`, with two places. Moving it
    back left over the "R", then over "MB", gives place 1 "R-44718290", then
    "MBR-44718290", but the row stays one row with two places, now titled
    "MBR-44718290".

The cause: a row stores one edited text (`FindingChange.edge`) and searches
for it at every place (`edges.ts:edgeSpan`). A place where it is not found
falls back to its place as found. The resolver's step 5 joins two findings
whose edited texts have one key, and a change to the joined row is stored
under both keys (`findingChanged.keys`), so they never split.

### What a move is

A stored move holds which edge it moved, whether it added or removed text,
and that text, as `normalise` in `engine/model/match.ts` reads it. The text is
read at the place where the user made the move, between the edge before the
move and the edge after it.

```text
Move = { edge: "start" | "end", adds: text }
     | { edge: "start" | "end", removes: text }
```

A row keeps its moves in the order they were made. Each place's span is
worked out from its place as found by applying the moves in that order:

```text
span of a place:
  span = the place as found
  for each move of the row, in order:
    if the move fits span: move that edge of span over the move's text
  return span

a move fits a span when
  it adds:    the text just beyond that edge of the span reads as the move's text
  it removes: the text just inside that edge of the span reads as the move's text,
              and what is left still holds a letter or a digit
```

"Just beyond the start" is the text that ends where the span starts. "Just
inside the start" is the text the span starts with. The end is the same,
turned round. A place always fits the move made at it, because the move's
text was read there.

*   **Every press is a move** (author). One arrow-key press is one move, and
    so is one drag, once it is let go. The cost the author accepted: the
    keyboard and the pointer can give different results. A card before
    "active" at place 1 and before "account" at place 2, widened over
    "active" by six presses, also widens place 2 to "5556 ac", because the
    first two presses fit there. The same drag leaves place 2 as found.
*   **A drag that crosses the value as found is two moves** (decided here).
    A drag from outside the value to inside it, or back, is stored as the
    part outside the value and the part inside it, split where the value as
    found starts or ends. So a drag from "No. 4000" to "000" also takes the
    "4" off a place that never had "No.", as the presses over the same
    letters do.
*   **An edge sits on a letter or a digit** (decided here). Where a move
    would leave an edge on a joiner (a space, hyphen, dot, dash or minus
    sign), the edge goes on to the next letter or digit inside the span, as
    the handles' steps already do.

The options weighed:

| Option | A reload | A stored hit whose page text changed | Two separators ("4471-2290-5531" and "4471 2290 5531") |
| --- | --- | --- | --- |
| One text per edge of a row: the text added outside the value, or the count of characters removed | Gives back what the user saw | Searched again, so it marks only what is there | Works, read through `normalise` |
| A span for each place, stored after each move | Gives back exactly the spans | A span holds positions only, so it would mark whatever now sits there. It needs its own text and the `readsAt` test, and the review is dropped when one fails | Works at the time of the move; the stored span needs no matching later |
| **The list of moves, applied in order (chosen)** | The same characters and the same moves give the same spans the user saw. Nothing else is stored | Each move is applied only where its text is present. A place ends at its place as found or with moves whose text it holds; nothing the user did not move over is marked, and the review is not dropped | Works: `normalise` drops a joiner between two digits, so removing "-5531" at one place is removing " 5531" at the other |

The first option fails the decision itself. With one text per edge, a place
that a later move does not fit can only go back to its place as found: "No."
and then "Card No." would leave an "Acct No." place with nothing. That is
today's fault again. The second option grows with places: one move on a
value found at 300 places stores 300 spans. The chosen option grows with
moves instead, a few bytes for each press, and each pass of the resolver
applies them again, a short comparison per move and place.

### How a move is matched at another place

*   **Through `normalise`** (decided here). Case is folded, compatibility
    forms are read as their letters, a run of spaces and line ends is one
    space, and a joiner between two digits on one line is dropped. So "No."
    matches "NO." and "No." at the end of a line, but not "No ." nor "No":
    the dot and the space are part of the text. This is the one definition
    that keys and spreading already use.
*   **Present means next to that place's own edge, as it is when the move
    is applied** (decided here). This is the decision read as it is written.
    It was weighed against a stricter reading, in which a move fits only the
    places whose edge sat where the moved place's edge sat before the move.
    The two differ only where a move's text happens to sit next to a place
    that was moved differently. Under the reading chosen, if place 1 is
    widened over "No." and then over "Card", a place written "Card 4000 0566
    5566 5556", with no "No.", also gains "Card", because "Card" sits just
    before its edge.
*   **A removal counts where the span starts or ends with the removed
    text.** Moving place 1 back from "No. 4000…" to "4000…" removes "No." at
    every place that starts with it, and leaves a place widened over "Ref" as
    it is.
*   **A second move on the same edge builds on the first.** It is applied to
    the span the first left. "No." is two presses, "o." and then "N"; "Card"
    is four more. An "Acct No." place fits the first two and not the next
    four, and keeps "No.".

### "As it was"

A place that a move does not fit keeps its span: the place as found with
every earlier move that did fit it. Since the spans are worked out from the
moves each time, this needs nothing stored of its own.

### What the row and the page show

*   **The title** is the value as found at the row's first place, the hit's
    own text. It never changes.
*   **The line** counts the places whose span differs from their place as
    found at either edge: wider, shorter or both. "Edges moved in 2 of 3
    places". A row with one place says "Edges moved" (author). A row whose
    places all match their places as found has no line, also after moves
    that took a place back to where it was found.
*   **The page**, for the selected row, outlines each place's own span and
    draws its two handles there, as today. The handles keep their names,
    "Start of the found value, place 2 of 3".

### What accepting does

*   Each place of each ticked row gets one mark over its span, typed with
    the row's type. This is today's `findingMarks`, unchanged.
*   A row's marks can be of several texts. The card in the checker's test
    below makes marks of three texts. Each text is a mark value of its own,
    by key, and spreads on its own, as today's lengthened case already makes
    two.
*   Two rows that end with the same text make marks of one key: one mark
    value in the Marks panel, as any two marks of one text are.
*   The confirm dialog and the undo step count ticked rows.
*   The rejected values are the keys of the unticked rows: each row's key is
    its value as found, so there is one key per row. A rejected key that
    another, ticked row's span reads as is still marked there by that row.
    Since 19 Dec 2026 the keys of the ticked rows leave the rejected values,
    and a later run offers a rejected value again, its row unticked ([auto-mode.md](./auto-mode.md), D18).

### What is removed from the engine

*   **The join.** The resolver's step 5 no longer groups findings by their
    changed value (`withChanges` and `findingOf` as they are). `Finding.joined`
    goes, and so do the keys list of `findingChanged`, which takes one key,
    the rejection of `[key, ...joined]` at confirm, the search of `joined` for
    the selected row in `app/useFindings.ts`, and the comment on joins in
    `app/EdgeHandles.tsx`.
*   **The edited text.** `FindingChange.edge`, `Finding.edge`, and the search
    in `edges.ts` (`edgeSpan`, and the text that `movedEdge` returns) go.
    `edges.ts` keeps reading a page's characters, and does two things: reads
    the move a range makes at a place, and applies a row's moves to a place.
*   **The re-sort** (decided here). The resolver still sorts, by a rank fixed
    when the review opens: its default candidate's evidence level, strongest
    first, then its first place. The rank, and the default candidate, are
    worked out from every hit of the row's key (until 19 Dec 2026, every one
    that is not rejected), before
    marks and the user's changes count. So neither a type change, a tick, a
    move, a mark spread in from another document nor a reload moves a row. A
    later run makes a new order.
*   **`Finding.chosen` and `Finding.level`.** The row's type replaces the
    index, and the level was there only to sort by.

### The type of any row

`findings.choose(document, key, type)` takes a type id in place of a
candidate's index: one of the row's candidates, or any type of the list that
the hand-mark picker offers, built-in or the project's own. It is refused with
`unknown-finding` for a key that is no row or a type that is not in the list,
as an index that does not exist is refused today (decided here).

The row's reason line is the chosen candidate's evidence, as today. When the
type is not one of the row's candidates, the line says "Chosen by user"
(author).

### The shapes

```text
Finding       { key, text, places, spans, candidates, type, reasons, ticked }
                text: the value as found at the first place
                type: the default candidate's identifier until the user picks another
                reasons: empty when type is not a candidate
FindingChange { ticked?, type?, moves? }
```

### The state file

```json
{ "format": "redactorator-findings-state", "version": 1, "kind": "open", "run": "...",
  "changes": {
    "4000056655665556": { "moves": [
      { "edge": "start", "adds": "o. " }, { "edge": "start", "adds": "n" },
      { "edge": "end", "adds": " a" }, { "edge": "end", "adds": "c" } ] },
    "mbr-44718290": { "ticked": false, "type": "other", "moves": [
      { "edge": "start", "removes": "m" } ] } } }
```

*   A change holds `ticked`, `type` and `moves`. The hits file does not
    change.
*   No version step and no migration, since there are no users yet. A change
    that holds `edge` or `candidate`, as an older build writes, is refused,
    so an older build's state file reads as a file this build cannot read: it
    is ignored and left alone, the review opens with no changes, and the next
    change or run writes over it.

### What the outside checker judges

Accepting an edited row makes marks of text the detector did not report, so a
browser test downloads the result and the outside checker in `tests/oracle/`
judges it, with and without the type printed in each box. On
`fixtures/auto-moves.pdf`:

*   **One row, three different spans.** The start of place 1 over "No."
    (places 1 and 2), the end of place 1 over "active" (place 1 only), then
    the end of place 3 shortened over "5556" (places 2 and 3, whose end is
    still at the value's end). Place 1 marks "No. 4000 0566 5566 5556
    active", wider at both edges. Place 2 marks "No. 4000 0566 5566", wider
    at the start and shorter at the end. Place 3 marks "4000 0566 5566",
    shorter.
*   **Two rows, one text.** `MBR-44718290` shortened to `44718290`, both rows
    ticked: two rows, one mark value.
*   **The checks.** Each place's span is gone, judged by its own boxes,
    since "5556" must go at place 1 and stay at places 2 and 3. What lies
    outside each span stays: "Card", "closed", "held", "Ref", "MBR-" and the
    labels. And the file's structure.

A reload in the same test shows that the state file gives back every span.

### Decided by the author for this note

| Question | Answer |
| --- | --- |
| What counts as one move | Every arrow-key press, and every drag once it is let go. Keyboard and pointer can differ |
| The reason line of a row whose type the user picked and is not a candidate | "Chosen by user" |
| The line of a row with one place | "Edges moved", with no count |

## Piece 2: the top bar and notifications

Points 1, 3, 4, 8, 9, and the project's name.

![The top bar while idle and during a run](./auto-mode-polish/top-bar.svg)

### The Auto button

*   Three stars and the word "Auto" on the app's pale green, with dark green text
    so that it stays readable.
*   **During a run the button keeps its size and its place.** The stars and
    "Auto" become a stop square and "Stop", and a thin line along the
    button's bottom edge grows with the pages searched. Nothing beside the
    button moves. "Searching page 46 of 300" shows in the notification area
    for as long as the run lasts, unless it is dismissed.

Stars are widely read as "AI". This phase's Auto mode is rules. The author
accepted the icon: the models of a later phase will run from the same button.

### Patterns

![The patterns popover](./auto-mode-polish/patterns-popover.svg)

*   **A chip beside the Auto button names the choice**, because it decides
    what a run can miss. It shows up to two names and then a count: "US, UK
    +3". With nothing chosen it reads "Universal only". It never grows wider
    than that.
*   **Clicking the chip opens a popover** with the countries and industries
    and two buttons. **Save** stores the choice for the project. **Run once
    with these** starts a run with the choice and stores nothing. This
    replaces the "⋯" menu beside the Run button and its "For this run only".
*   The same choice is in Settings, under Patterns.

### Settings

![The settings panel](./auto-mode-polish/settings-panel.svg)

The settings button opens a panel in the middle of the window, about half its
size, in place of today's small popover. A menu on the left lists the
sections; the chosen section shows on the right. Two sections for now:

*   **Appearance**: under the heading "Redaction boxes", the box colour,
    as Black, White or Custom with a swatch of the colour in use, and a
    switch, "Print type in the redaction box".
*   **Patterns**: the countries and industries, each with what it adds.

### Tools

Two icon buttons in one group: a text cursor for selecting text and a dashed
square for drawing a box. Each shows its name on hover. The chosen tool has a
filled background.

### The notification area

![The notification area and the new-marks strip](./auto-mode-polish/notifications.svg)

Messages no longer show in the top bar, where they push its controls
sideways. They show in one area at the bottom-right of the pages:

*   "Searching page 46 of 300", while a run lasts;
*   "Auto mode found nothing new in this document.";
*   "Auto mode could not start. Try again." and the other run failures;
*   "Stopped. Pages 46 to 300 were not searched.", only when the run opens no
    Findings panel, which happens when the pages it did search held nothing;
*   refusals from Preview, such as "A box on page 1 covers part of a
    drawing…";
*   the preview's "Checked: no text is left under the 9 marks…";
*   "Your latest changes could not be saved…";
*   the notice that a document's findings were dropped, with its **Run** and
    **Dismiss**;
*   "3 new marks from 08-client-a.pdf. Check each one, then approve this
    document.", once, when the document is opened.

Rules:

*   A message that reports success goes by itself after about six seconds.
*   Any other message stays until it is dismissed, until a newer message of
    the same kind takes its place, or until the user opens another document.
*   Every message can be dismissed, a success and a run's progress too. A
    dismissed progress line shows again with the next run.
*   At most three show at once, newest at the bottom; older ones fold into
    "2 more".
*   Each is announced to a screen reader when it appears.

### New marks

The Previous and Next buttons for new marks leave the banner over the pages.
They become a strip under the Marks panel's heading: "New · 1 of 3, page 1",
with two arrows. The strip is there while the document has new marks and goes
when the document is approved. It cannot be dismissed, and needs no dismiss,
since it takes no room on the pages.

### The project's name

The project's name in the top bar can be clicked and edited in place.

## Piece 3: the Projects page

Points 12 and 13, and two points the author added.

![The Projects page in three states](./auto-mode-polish/projects-page.svg)

*   **The first tile is a dashed "New project" tile**: "Drop PDFs or choose
    files". Clicking it opens the file chooser. It is how the page shows that
    PDFs can be dropped on it. The separate "New project" button goes.
*   **A project made by dropping PDFs is named "Unnamed (1)"**, then "Unnamed
    (2)", taking the lowest number not in use. Today it takes its first
    file's name. The project's folder on disk is named by the project's id,
    the id already in its project file and in the page's link. A rename
    changes only the name in the project file and never moves a folder.
    Folders made by earlier builds keep their names.
*   **The heading names where projects are kept**: "Projects / Redactorator
    Projects" when a folder is in use, "Projects / Browser" when they are
    kept inside the browser.
*   **The folder cards stay as they are.** "Keep your projects in a folder on
    this computer", "Reopen your projects folder" and "Your projects folder
    can't be found" show only when they ask something of the user. "Import a
    project" stays a button.
*   **Adding shows progress.** The new project's tile appears at once with a
    spinner and "Adding 2 of 5 documents…". In the workbench each document's
    row appears at once with its own spinner and "Preparing…".

## Piece 4: the Redacted type

Point 2.

The author marks free-form text, such as phrases in a contract, and does not
want to pick a type each time. Today's flow already allows that: the picker
opens with the last type used, and Enter makes the mark. Three things change:

*   the general type is named **Redacted** in place of "Other"; its stored id
    stays `other`, so no project and no ground-truth file changes;
*   it is first in the type list;
*   it is the default for a project's first mark, so Enter works from the
    first mark on.

## Piece 5: bare domains in the legal pack

Point 22.

The rule for a bare domain accepts any name that ends in a real top-level
domain. `.md`, `.py`, `.zip`, `.sh`, `.rs` and others are real top-level
domains and also common file endings, so `notes.md` and `main.py` are offered
as URLs.

A bare name counts as a URL only when one of these holds:

*   it has a path, as in `example.io/contact`;
*   it has at least two dots, as in `portal.example.io`;
*   its ending is not a common file ending.

`notes.md` and `main.py` are no longer offered. `example.md` alone is no
longer offered either; the author accepted that loss. The piece records the
list of file endings and its source in the rule, plants `notes.md` and
`main.py` as near-misses, and adds a row to "Rules left out" in auto-mode.md.

## Piece 6: the cleaned view, Download, and two small fixes

Decided on 2026-11-29, after pieces 2 to 5 were merged. It answers three
questions those pieces left with the author.

![The eye button and the download icon](./auto-mode-polish/preview-switch.svg)

### Switching between the original and the cleaned pages

The author's words: "The preview and original shall be seamlessly switchable
between two. Like an eye icon can help to switch between preview and
original." Three ways were sketched: an eye button, a two-part switch named
"Original | Cleaned", and the two side by side. The author chose the eye
button.

*   **An eye button in the top bar takes the place of "Preview".** It is a
    button that is on or off. Off, the pages are the original with its
    marks. On, the pages are the cleaned file. Its hover text and the name a
    screen reader reads are "Show cleaned pages" when off and "Show original
    pages" when on.
*   **Every control keeps its place in both views.** While the cleaned pages
    show, the Auto button and the two tools are dimmed and cannot be used.
    Nothing is hidden and nothing moves.
*   **Turning the eye on makes and checks the cleaned file**, as Preview does
    today. While that takes time, the notification area says so. Turning it
    off is at once.
*   **The cleaned file is made again only when something changed** since it
    was last made: a mark, a type, or a setting under Appearance.
*   **A refusal leaves the pages on the original**, with the eye off, and its
    sentence shows in the notification area, as today.
*   **The bar over the preview goes**, with its "Back to editing" and its
    Download. The eye and the download icon take their place.

Side by side was set aside, not refused: it needs a wide window and makes the
cleaned file again after every change. It can be added later on top of the
eye button.

### Download

*   **One download button in the top bar, an icon with no word**, in the same
    place in both views.
*   **Its hover text says which file it saves**: "Download preview" while the
    document is not approved, "Download cleaned" once it is. The two file
    names stay as they are: `<name>-preview.pdf` and `<name>-redacted.pdf`.
*   **From the original view it makes and checks the cleaned file first**,
    then saves it. If the file is refused, nothing is saved and the refusal
    shows in the notification area.

The author also saw a second place for Download, a button on each document's
row in the Documents list, and did not choose it.

### The Settings button

It shows whenever a project is open: with no document open, and while the
cleaned pages show. Today it shows only while a document is being edited,
which was a matter of how the code is wired and not a rule. It does not show
on the Projects page, where no project is open.

### An empty name

Clearing the project's name in the top bar and pressing Enter leaves the name
as it was before editing, and sends nothing to the engine.

## Decisions

All by the author on 2026-11-29.

| Point | Decision |
| --- | --- |
| 1 | The Auto button with three stars, on pale green. During a run it keeps its size and place and reads "Stop" |
| 2 | The general type is "Redacted", first in the list, the default for a project's first mark |
| 3 | One notification area at the bottom-right of the pages, with the rules above |
| 4 | Patterns move into a new settings panel; a chip beside the Auto button names the choice |
| 5 | The line "Found values are removed only once you confirm." is removed |
| 6, 11 | "Accept", with no count; the word and the layout never change |
| 7 | "Findings" everywhere |
| 8 | The chip's popover with **Save** and **Run once with these** |
| 9 | Icons for the two tools, with hover text |
| 10 | One select-all checkbox |
| 12 | A dashed "New project" tile |
| 13 | "Adding 2 of 5 documents…" and a spinner on each document's row |
| 14 | A warning box in the Findings panel; the notification area only when no panel opens |
| 15, 18 | Outlines for keyboard focus only; the edge handle's box becomes a thicker bar |
| 16 | A flat type list; the order of rows is fixed during a review |
| 17, 19 | A move applies where its text matches and never resets a place; rows never join; the title stays the value as found |
| 20 | **No change.** A found value that lies inside a mark of another value is still offered. The author's decision of 2026-11-28 stands: a found value is left out only where that same value is already marked |
| 21 | A picker where there is a choice; a pencil on the other rows |
| 22 | The bare-domain rule above |
| 23 | Filtering in the Marks panel is [issue 69](https://github.com/Sahil333/redactorator/issues/69), not part of this work |
| Added | "Unnamed (N)" names; the project's name editable in the top bar; "Projects / X" or "Projects / Browser"; settings as a centred panel |
| Added, 29 Nov 2026 | A project's folder is named by its id. The author accepted the cost: in Finder, and when "Import a project" asks for a project's folder, folders show ids, not names |

| After pieces 2 to 5 | An eye button switches between the original and the cleaned pages; Download is one icon in the top bar; the Settings button shows whenever a project is open; an empty name reverts (piece 6) |
| After pieces 2 to 5 | Kept as built: the last type used is forgotten when a project is reopened; a query or a fragment counts as a path for a bare domain; `.pl` and `.ai` are not treated as file endings; a failure's announcement to screen readers |
| After pieces 2 to 5 | No work for now on the year offered as a court case number in `Case No: 23-10051 2024` |
| 29 Nov 2026, piece 6 | "No such edit actions shall be allowed when the eye is on": while the cleaned pages show, nothing changes the marks, the findings or the appearance |
| 29 Nov 2026, piece 6 | Approve stays usable in the cleaned view: "Keep Approve on". After an approval there the cleaned pages are made again and keep showing |

Also decided: **no change to the Provider tax ID rule.** With Medical chosen,
any nine digits with a valid EIN prefix are a "checked" Provider tax ID with
no label near them, which is why that type appears in many pickers.

## The sketches

The eight pictures are sketches of layout and wording, not of final colour
or spacing. They use the app's own colours, and one new yellow for warnings.

| Sketch | Shown to the author | The author's answer |
| --- | --- | --- |
| The top bar | Yes | "The button visual overall looks good"; the Stop state accepted |
| The patterns popover | Yes | "Accepted the proposal in visual" |
| The tool icons | Yes | "Icons in the visual looks good" |
| The settings panel | Yes | The author asked for this layout; no change asked after seeing it |
| The edge handle | Yes | Asked for by the author; no change asked after seeing it |
| The Findings rows | Yes | The picker-and-pencil rule accepted |
| The notification area and the new-marks strip | Yes | Accepted |
| The Projects page | Yes | Accepted, with "Browser" in place of "kept inside Chrome" |
| The eye button and the download icon | As one of three options | "I also lean to A with D1", with the tweak that Download is an icon only, with hover text |

## Details the author has not yet been asked

Each piece asks the author before it builds one of these differently.

*   **The first run on a project.** A project has no patterns until the user
    chooses, and there is no default. Proposed: clicking Auto then opens the
    patterns popover, and **Save** there stores the choice and starts the
    run.
*   **The short names in the chip.** Proposed: "US", "UK", "India", "Canada",
    "Australia", "Finance", "Legal", "Medical", in the chooser's order.
*   **A picker's last entry.** Proposed: a row with several candidates ends
    its picker with "Another type…", which opens the full type picker, so
    that such a row can also take any type.
*   **Which messages count as success.** Proposed: "Auto mode found nothing
    new in this document." and the preview's "Checked…" line.
*   **The undo dialog.** "Remove the 9 marks Auto mode made for 7 values?"
    Proposed: "…for 7 findings?".

*   **Piece 6, the cleaned view's message.** Today the bar over the preview
    says "This document isn't approved yet, so this is a preview." With the
    bar gone, proposed: that sentence joins the "Checked…" message in the
    notification area.
*   **Piece 6, what the panels allow in the cleaned view.** Decided by the
    author on 29 Nov 2026, in place of the proposal "as in today's preview":
    "No such edit actions shall be allowed when the eye is on". While the
    cleaned pages show, the Marks panel's remove, type, "Don't hide here" and
    link id controls, Undo and Redo with their keys, the Findings panel's
    ticks, types, Accept and Close, and the Appearance settings are disabled,
    each panel saying they can be changed on the original pages. The eye,
    Download, Approve, Settings with its Patterns, the marks' links, zoom, the
    page list, other documents and Projects stay usable.
*   **Piece 6, a document with no marks.** Proposed: the eye and Download
    work as for any document, since a document with no marks is still
    prepared before it is saved.

## Order of work

| Piece | Runs |
| --- | --- |
| 1. The findings review | Its design note first. Its code after piece 2 is merged, because both change the run notices and the dropped-findings notice |
| 2. The top bar and notifications | At once |
| 3. The Projects page | At once |
| 4. The Redacted type | At once |
| 5. Bare domains | At once |
| 6. The cleaned view, Download, and two small fixes | After pieces 2 to 5, which it builds on. It can run beside piece 1, which edits other files |

Pieces 2 to 5 edit different files and can run together. Each piece is built
by its own session in its own worktree, with browser tests first, and opens
one pull request.

## What auto-mode.md says that this replaces

The piece that builds each change edits these parts of auto-mode.md.

| Part of auto-mode.md | Replaced by |
| --- | --- |
| Technical Plan, section 4, "Edge editing": one edited text per finding, searched for at every place; the span as found elsewhere | Piece 1, "Moving an edge" |
| Section 3, the resolver's joining step, and `Finding.joined` | Piece 1, "Rows never join" |
| Section 4, the identifier picker: "candidates at least as strong as the default, then Other possible types" | Piece 1, the flat list and the pencil |
| The "Wording" tables, planned and as built | "Words that change", above |
| Section 6 and CUJ 9, where the chooser is opened and "For this run only" | Piece 2, Patterns |
| Section 4, where a run's lines show beside the Run control | Piece 2, the notification area |
| Decision D12, the dialogs' words | "Words that change" |
| Wherever "Preview", "Back to editing" and "Download preview" are named as controls | Piece 6 |

## Not in this work

*   Filtering in the Marks panel (issue 69).
*   The whole-engine command-line tool, which is its own piece after Phase 4.
*   Any change to how a cleaned file is written.
