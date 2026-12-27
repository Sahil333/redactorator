# Mark by hand during a findings review

*   **Author:** Sahil Chaddha
*   **Status:** Approved by the owner section by section on 2026-12-23, then
    changed the same day after a review. All six slices are built.
*   **Date:** 2026-12-23

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 4 (sections 3 and 6).** A hand mark over a
> finding's found places leaves its row while the value stands elsewhere. An empty review says "Auto
> found nothing new." An unticked value stays on the page, outlined thinly. An Accept with
> nothing ticked is a step of undo too.

> **And slice 5 (sections 6 and 7).** There is no Accept or Close. Findings end as an approval or the next run
> settles them; the box above the list unticks them all. Approving and running Auto work with findings open.
> Undo stops at the start of a run only while the run goes, and a run that settles findings ends the
> document's undo. An empty Findings tab goes away once the run has ended. The preview hides what is ticked,
> so no line says how many findings are "not accepted yet". A mark removed under Marks does not bring its value
> back as a finding before the next run; an undone one does.
> **And slice 6 (section 3).** The two tabs are gone (section 5): one panel, "Values", has a row for each
> value, whether Auto found it or it was marked. A found value marked by hand keeps its section, Pattern or
> Model. What is done to a row that has both is one step of undo.
> **And slice 8 (section 3).** The cross removes the value at every place, found or marked by hand, in one step, and a
> message offers Undo and "Only here". An unticked place shows the cross beside its tick.

--------------------------------------------------------------------------------

## Overview

Auto searches a document for personal data and lists what it found as
findings, which the user ticks or unticks and then accepts. From the moment
Auto starts until the findings are accepted or closed, the app refuses marks
made by hand. This design removes that refusal, so that the user can go
through a document once: checking what Auto found and marking what it missed,
in whatever order they meet them on the page.

Marks made this way are ordinary marks from the moment they are made. The side
panel shows the findings and the marks in two tabs. A found value the user
marks by hand moves from the first to the second, and moves back if the mark
goes. One Undo takes back the user's latest step, whichever kind it was.

Where this document differs from [model-stage.md](./model-stage.md) (G13,
alternative 21), [review-undo.md](./review-undo.md) (U2),
[auto-mode.md](./auto-mode.md) (a review that ends by itself),
[panels-and-page.md](./panels-and-page.md) (section 7) or
[spread-in-document.md](./spread-in-document.md) (section 3), this one takes
precedence. The plan lists what changes in each.

Terms used in this document. Those of [auto-mode.md](./auto-mode.md) and
[model-stage.md](./model-stage.md) hold too, such as type and key.

| Term | Meaning |
|---|---|
| Run | Auto searching a document in one or two **stages**: first with patterns, then, if the settings ask for it, with a model that reads page by page |
| Hit | One place where a stage found something |
| Finding | One value found by a run, with every place it was found in the document. It is one row with one tick for all its places |
| Findings review, or review | The time from a run's first findings until the user presses Accept or Close, which both wait until the run has ended. The user sees one review. Underneath, each stage has its own, and Accept and Close end them all |
| Widen | To drag an edge of a finding outwards, at every place where the text beside it is the same |
| Accept | Turns the ticked findings into marks and ends the review |
| Close | Ends the review and keeps none of the findings |
| Hand mark | A mark the user makes: by selecting text, drawing a box, from the keyboard, or with Mark all in the search bar |
| Mark | A place whose content the app deletes when it writes the cleaned file |
| Spread | Marking the other places of a marked value: in the same document at once, in the project's other documents on approval |
| Approve | The step after Accept, on a whole document: its values are then marked in the project's other documents too |
| "Don't hide here" | Keeps a value visible in this document while the rest of the project hides it: its marks here are removed |

## The Problem

The user's attention is on the page, not on the list. They run Auto, look over
the pages to see what kind of document it is and what Auto made of it, and
then go through it. While checking one finding they notice something Auto
missed, a project name or half of a person's name, and want to hide it there
and then.

Today they can't. Marking by hand is off, and the app tells them to accept or
close the findings first. That leaves three ways on, each with a cost:

*   **Finish the findings first, then read the document again** for what Auto
    missed. That is two passes over every page, and the user has to remember,
    or find again, what they noticed in the first.
*   **Accept early, to get marking back.** The user accepts findings they have
    not checked yet.
*   **Stop the model, to get to Accept or Close sooner.** The pages it had not
    read are not searched by it.

The cost is more than time. Something noticed and not marked on the spot can
be forgotten, and then it stays in the file that is sent out.

The refusal was kept on purpose, twice, the second time "until users ask for it
to go" ([model-stage.md](./model-stage.md), alternative 21). Four parts of the
app were built on it, so removing it alone would do harm:

*   A finding whose value is marked does not leave the list at once, but the
    next time anything else in the review changes. If that mark is then taken
    away, the finding does not come back until something else changes, so for
    that time the value is neither marked nor listed. And a review whose last
    finding goes this way closes by itself.
*   Undo during a review takes back only review steps. It would skip the mark
    just made and take back an older tick.
*   The highlights and crosses of found values take the pointer, because no
    marking happened under them. No mark could be dragged or drawn from one.
*   The marks have no list during a review, because the findings take the
    marks panel's place.

## Goals

*   **G1. Marking by hand works from the start of a run until Accept or
    Close,** with every tool: text selection, box, keyboard and Mark all. A
    mark spreads to the other places of its value in the document at once, as
    it does outside a review.
*   **G2. A hand mark is kept,** whatever happens to the findings: Accept,
    Close, Stop, a review dropped because the text changed, or a reload.
*   **G3. A found value is always either listed or marked.** It leaves Findings
    once marks take every place of it off the list, and is back, with its tick
    as it was, if a mark is undone or removed while the review is open. While
    some place of it is left, its row stays. A box takes nothing off the list.
*   **G4. The app never drops a tick, a widened edge or a mark without saying
    so.** A place leaves a finding only when a mark covers all of it, as far as
    the user widened it.
*   **G5. Undo and Redo act on the user's latest step,** mark or review
    change, and say what it is. Accept and Close remove the review's steps
    and leave those of the hand marks. During a run and its review, Undo and
    Redo do not reach steps from before the run.
*   **G6. What a press on the page does depends only on the tool and on what is
    under the pointer** (Technical Plan, section 4). A click on a found value
    selects it. With Select text, a drag from it selects it too and makes no
    mark. With Draw box, a box can start on it. The cross of a mark or a found
    value sits above its line of text, not over the next word.
*   **G7. The side panel has two tabs, Findings and Marks.** Accept and Close
    are in the Findings tab only. In the Marks tab the user can remove and
    retype marks, and use "Don't hide here", also on marks from before the
    run. The Findings tab always shows how many rows are listed, ticked or
    not.
*   **G8. The app says what is going on, without stopping the user.** Download
    says how many findings are not accepted yet. Screen readers hear each new
    hand mark. Selecting a mark or a found value on the page, or by an undo,
    brings its tab to the front. Making a mark never does.

**How we know it works.** One browser test does the whole pass on a document
with a run going: tick, mark a missed name, widen a finding, draw a box, undo
twice, then, once the run has ended, accept and approve. The outside checker in
`tests/oracle/` finds none of the chosen values in the cleaned file. The owner then does the same by
hand on a long document, without losing their place on the page, and without
having to end the review to mark something.

## Non-Goals

*   **Approving this document, or starting another run on it, while a run goes
    or a review is open on it.** Both stay refused, as today. Another document
    can be approved, as today.
*   **Turning a hand mark into a finding,** or a tick into a mark before
    Accept.
*   **Reopening a review.** Undoing an Accept removes its marks in one step
    and does not bring the findings back; a Close can't be undone. As today.
*   **Accepting or rejecting a finding at one place only**
    ([issue 113](https://github.com/Sahil333/redactorator/issues/113)).
*   **Undo steps that survive a reload.** The marks and ticks do.
*   **One list of findings and marks in page order.** The user goes through
    the page, and the panel follows.
*   **A new gesture for marking a found value by hand.** Mark all, the keyboard,
    and a drag that starts outside the value do it (owner, 2026-12-23).
*   **Preventing every slip on the page.** Undo takes one back (owner,
    2026-12-23).
*   **Any change to how the cleaned file is written.**

## Critical User Journeys (CUJs)

### CUJ 1: One pass over a document while the model still reads

*   **Given** a document with a run going: the patterns have finished, the
    model is on page 4 of 30, and the Findings tab shows the rows so far.
*   **When** the user unticks a wrong finding on page 1, then selects a
    project name on page 2 that Auto missed and gives it a type.
*   **Then** the name is marked there and at its other places in the document
    at once. The Findings tab stays in front, the count on the Marks tab goes
    up, and the model reads on. If the model later finds the name on page 20,
    it is not listed, since it is marked there already.

### CUJ 2: Marking what Auto also found

*   **Given** a review with "Jane Roe" ticked, found on pages 1, 4 and 9.
*   **When** the user searches for "Jane Roe" and presses Mark all.
*   **Then** the row leaves Findings, and "Jane Roe" is listed under Marks with
    three places and the type the user gave it. A mark on one of the places
    ends the same way, since it spreads to the others.
*   **When** they press Undo, or press the mark's cross.
*   **Then** the three marks are removed, and the row is back in Findings,
    ticked.

### CUJ 3: A finding widened over a mark

*   **Given** a found "Roe" that the user has widened to "Jane Roe", and a
    hand mark on "Roe" alone at the same place.
*   **When** the user presses Accept.
*   **Then** the row is still listed, and "Jane Roe" gets a mark of its own
    there, because the hand mark leaves "Jane" outside it. Nothing of the name
    is left in the cleaned file.

### CUJ 4: Undo across both kinds of step

*   **Given** a review in which the user unticked "Acme", then marked "Heron",
    then changed the type of "Jane Roe".
*   **When** the user presses Undo three times.
*   **Then** the type goes back, the marks of "Heron" go, and "Acme" is ticked
    again, in that order. The button names each step before it is pressed. A
    fourth Undo is not offered: what came before the run is out of reach until
    the review ends.

### CUJ 5: Undo after Accept, and after Close

*   **Given** a review with one hand mark in it.
*   **When** the user presses Accept, then Undo twice.
*   **Then** the first Undo asks, as today, and removes the Accept's marks in
    one step without bringing the findings back. The second removes the hand
    mark. After Close instead of Accept, the first Undo removes the hand mark.

### CUJ 6: A missed word right beside a found value

*   **Given** a found "Jane" with "Roe" missed after it.
*   **When** the user double-clicks "Roe".
*   **Then** "Roe" is chosen and the type picker opens. "Jane" is still ticked:
    its cross showed above it.

### CUJ 7: A reload in the middle

*   **Given** a review with ticks changed and two hand marks made.
*   **When** the page is reloaded.
*   **Then** the marks, the rows and the ticks are as they were. The undo steps
    are gone, as today.

### CUJ 8: The last finding

*   **Given** a review with one finding left.
*   **When** the user marks it with Mark all.
*   **Then** Findings is empty and says "Everything Auto found is marked." The
    review is still open. If the user removes that mark, also after a reload,
    the finding is back.
*   **When** they press Accept or Close.
*   **Then** the review ends with no question, and the marks stay.

## Technical Plan (Architecture)

Five parts change. The writer of the cleaned file, the workers and the server
do not, and there is no new outbound request.

```text
  page: click, drag, box, double-click, keys            side panel (5)
        |                                               [Findings 23] [Marks 4]
        v                                                    |          |
  one surface decides what is under the pointer (4)          |          |
        |                         |                          |          |
        v                         v                          v          v
   marks.add / remove        findings.setTicked / setEdges / choose / merge
        |                         |
        +-----> gate: a run or review refuses only a new run and approval (1)
        |                         |
        v                         v
   the document's marks      the review: hits + the user's changes
   + their undo steps        + its undo steps
        |                         ^
        +-------------------------+  each change of the marks works the rows
        |                            out again (2); one numbering of steps for
        |                            both (3)
        v
   Accept: marks each place of each ticked row
```

### 1. The gate

Today one set, `lockedByRun` in `engine/core/session/gate.ts`, refuses adding
marks, changing marks, undo of marks, a new run and approval while a run goes
on the document or a review is open on it. This is "the lock" below. It will
refuse the last two only. Removing, retyping and "Don't hide here" are unlocked
with adding, or the controls of the Marks tab would look live and do nothing.

Every other refusal stays: during an update of the document, during an
approval, while the document is still being read, and without the PDF worker
where it is needed. Undo gets its limit from section 3 instead of the gate.

**Spreading needs no code.** A new mark's spread asks the gate whether marks
may be added, and waits if not. It will land at once. Section 3 of
[spread-in-document.md](./spread-in-document.md) lists a run and a review among
the reasons to wait, and is corrected.

### 2. Findings and marks

**The rows follow the marks.** The list of findings is worked out from the
run's hits, the user's changes and the document's marks. The step that does so
(`engine/model/resolver.ts`) already leaves out a place that a mark covers, and
keeps a row while it has a place left. What is missing is when it runs. Today
that is after a tick, a page read, a reload, or an approval that brought marks
in. It will also run after every other change of the document's marks. The
document's count of edits, which rises with each, says when.

What follows from the rules the step has today:

*   **A place is taken off the list** by a text mark of the same value, or of
    the type the value was found as. Either must leave no letter or digit of the
    place outside it, as far as the user widened it
    ([PR 220](https://github.com/Sahil333/redactorator/pull/220)). So marking
    "Roe" inside a found "Jane Roe" leaves the finding.
*   **A box takes nothing off the list,** though it deletes the text under it:
    the app does not work out which text a box holds. Nor does a mark of another
    value and another type. Such a finding stays, and accepting it puts a second
    mark there. The text is deleted either way.
*   **A row that comes back has the tick, type and edges it had,** because the
    user's changes are kept by value and not with the row.
*   **Hits are kept** while the review is open, also those that marks cover, so
    any of them can come back.

**Accept needs no change.** It marks the places of the rows there are, and a
place already covered is in no row. It reads the rows after it has loaded the
document's text, its only wait, so a mark made meanwhile is seen.

**An approval of another document** that marks a found value here takes it off
the list in the same way, as today.

**Removing a mark from before the run** brings its value into Findings if Auto
found it too, ticked unless it was unticked at an earlier Accept.

**After "Don't hide here"** a found value also comes back, ticked unless it was
unticked at an earlier Accept, as a run offers it
([auto-mode.md](./auto-mode.md), D15). Accept then marks it again unless the
user unticks it.

**When a review exists** (owner, 2026-12-23). A stage that found something of its
own has a review, with or without rows: the model stage from its first hit, the
pattern stage once it has ended. Only Accept or Close ends it. As today, it is
dropped when the document's text has changed, and a document can't be removed
while a review is open on it. The model stage's own hits are those the pattern
stage does not have.

*   Today a review ends by itself, or never opens, when marks cover everything it
    found: at the end of either stage, on a page the model has read, after a
    reload, and after another document's approval. Each would leave a value
    neither marked nor listed once a mark is removed. All five go.
*   **An empty review** says "Everything Auto found is marked." once a review is
    open, no section has a row and no stage still reads. Accept and Close end it
    without asking. A screen reader is told "Auto has finished. Everything Auto
    found is marked." as a run ends with one, with the panel's lines, such as the
    pages not searched, between the two.
*   **What it costs:** Auto run again on a document where everything it finds is
    marked opens an empty review, to be ended before the document can be
    approved. "Auto mode found nothing new in this document." is left for a run
    that found nothing at all.
*   The document list says "Findings to review" only for a review with rows.

**An Accept cut short.** Accept saves the project with its new marks and then
deletes the review's files. If the app closes between the two, the review is
open again at the next start, without the values just accepted, and is ended
with one press.

### 3. One order of undo

Marks and review changes keep separate lists of steps
(`engine/core/session/slices/history.ts`), and each restores only its own data.
That stays. What is new is that every step gets a number from one counter, which
only goes up.

*   **The counter rises** with every new step, undo and redo, on any document. A
    new step takes its value. A step keeps its number as it is undone and
    redone.
*   **Undo takes the step with the higher number** of the two lists' newest
    ones. **Redo takes the lower** of the two next ones.
*   **A new step in either list clears what could be redone in both.** So a tick
    also clears the redo of a mark undone before the run, which today survives a
    review.
*   **Presses of an arrow key on an edge join into one step** only while nothing
    has raised the counter since the press before.
*   **Accept and Close** end the review's list, as today, and leave the marks'
    list.
*   **The limit during a run and its review.** As a run starts, the counter is
    kept as the document's limit. Until the run and its review are over, Undo
    and Redo stop before a step with that number or a lower one. After that,
    older steps can be reached again. The state says when there are such steps,
    so that Undo gives its reason then and not when there is nothing to undo.
*   **Approving another document** ends the marks' list of each document it
    changes, as today. The counter does not go back, so steps made afterwards
    are above the limit. The review's steps stay, and Undo goes to the newest of
    those.

The counter can't be worked out from the steps there are: an approval empties a
list, and numbers would start again below the limit.

**Steps on marks get names,** as review steps have, outside a review too, so that
Undo has one behaviour:

| Step | Its words |
|---|---|
| A mark made | "mark Heron" |
| Mark all | "mark 12 places": those the user marked, without the ones a spread added |
| A mark removed | "remove Heron" |
| Its type changed | "type of Heron" |
| "Don't hide here" | "Don't hide Heron here" |
| The same for a box | "a box" in place of the value |

After an undo or redo, the app says the step to screen readers and brings its
place into view. If a mark is there, it is selected. If the step took the mark
away, nothing is, and the panel stays on the tab it is on.

### 4. What is under the pointer

Today the marks are drawn without taking the pointer, and one transparent
surface over the page works out what a press means. Found values are the
exception: each highlight and cross takes its own clicks, which is why nothing
can be drawn or selected from one. They stop doing so. The surface works out
found values and their crosses as it does marks and theirs.

The surface is there today only while the PDF worker is ready, so it is missing
while a cleaned file is made and after the worker has stopped. Found values can
be selected and unticked then, and must stay so. The surface will no longer ask
whether the worker is ready: the gate already takes marks at those times, as the
marks panel does. While an approval is worked out or asks, the page takes no
press at all, which is accepted.

**What a press on the page means, first match wins:**

| Under the pointer | Click | Drag, Select text tool | Drag, Draw box tool |
|---|---|---|---|
| An edge handle of the selected finding, which takes the pointer itself | Nothing | Moves the edge, as today | The same |
| The cross of a mark | Removes the mark | Selects text | Draws a box |
| The cross of a found value | Unticks it | Selects text | Draws a box |
| A mark or a found value | Selects it | On a mark, selects text. On a found value, selects the finding and marks nothing | Draws a box |
| Neither | Selects nothing | Selects text | Draws a box |

*   **When a mark and a found value lie over each other,** as a name inside
    a longer mark can, the one whose box under the pointer is smaller counts, so
    that it can still be reached. If they are the same size it is the mark, and
    of two found values the one drawn last. If both crosses show at one spot, the
    mark's is pressed.
*   **One thing is selected at a time.** Selecting a mark lets go of the
    selected finding, whose edge handles go, and the other way round. A click on
    neither lets go of both.
*   **Selecting a finding by a drag shows its edge handles,** as a click does.
    Dragging one is how a half-found name is widened.
*   **A double-click on a cross** presses it once and marks no word under it, as
    a mark's does today.
*   **A double-click on a found value** selects it and marks nothing, as a
    drag from it does.
*   **Cmd or Ctrl with a click** still picks a finding to merge.
*   **The keyboard** needs no change: the crosses stay in the tab order, and
    marking by keyboard starts from the page, not from a highlight.

**The cross moves above the line** (owner, 2026-12-23), for marks and for found
values, during a review or not. Today it stands beside the end of the value, 5
pixels on, in a square of 24 pixels that takes the click. It shows as soon as
the pointer passes over the value, so where the next word starts under that
square, a double-click on the word presses the cross first and unticks or
removes the value at every place. This was read from the code.

*   Its square will sit diagonally above the value's end: its lower left corner
    on the upper right corner of the value's first box, with the circle in that
    corner, so that it nearly touches the value (owner, 2026-12-23, after seeing
    it straight above the end, then further off). It stays clear of the edge
    handles, which are as high as the box.
*   On the first line of a page, where there is no room above, it goes
    diagonally below the box. At the side of a page it is moved in so that it
    stays on the page.
*   The tag that names the type of a selected mark stays above the start of the
    value. Where the value is too short for both, it moves left until it ends
    where the square begins, but never off the page.
*   When it shows, and for how long, stays as it is.
*   **What this costs:** near the value's end the square can cover the whole line
    above, or the line below on a page's first line. A press there while the
    cross shows still unticks or removes the value. Accepted: Undo takes it back
    (owner, 2026-12-23).

**Solid means marked, dashed means found.** A found value and a hand-drawn box
are both dashed today, and the found value is lost at Close. Boxes get a solid
outline like other marks. *Since 27 December 2026 ([phased-workbench.md](./phased-workbench.md), section 3) every hidden
place in review is dashed, marked or found, and an approved document's are filled.*

### 5. The side panel

While the findings panel shows, a row of two tabs stands above it: "Findings 23",
the rows listed, and "Marks 4", the marks as the marks panel counts them. Without
findings the marks panel stands alone, as today. Under the tabs each panel keeps
its role, its name and its own count, "5 so far" included; only its heading is
no longer drawn, though screen readers still find it.

*   **Both panels stay in the page, one hidden,** so that folded groups, a
    picked merge and an open dialog survive a switch.
*   **Findings is in front** when the findings appear and when the user comes
    back to the document: the last choice is not remembered. Making a mark
    changes only the counts. Selecting a mark or a found value on the page, or by
    an undo or redo, brings its tab forward.
*   **Accept and Close are in the Findings tab only.** While the Marks tab is
    in front, the count on the other tab says that findings are left.
*   **The marks panel is the one there is today,** with its views and
    controls. Marks from before the run are listed too.
*   **Focus:** a control on the page that sends focus to a row brings that
    row's tab forward first.

**Words that change or are added:**

| Where | Today | After |
|---|---|---|
| The marking tools | Say to accept or close the findings first | Nothing |
| Undo at its limit, with earlier steps there | The same | "Earlier steps can be undone once the findings are accepted or closed." |
| Approve, with a review open | "This document has findings waiting. Accept or close them before you approve." | "Accept or close this document's findings before you approve." |
| An empty review | It has ended | "Everything Auto found is marked." |
| Close's dialog | "23 findings stay in the file. Your unticks and edits will not be kept." | Adds: "Marks you made by hand are kept." |
| Undo of an Accept, its dialog | "40 marks for 23 values." | Adds: "The findings do not come back." |
| Each time a cleaned file is made or shown, and each Download, with rows left, ticked or not | Nothing | "23 findings are not accepted yet." For one: "1 finding is not accepted yet." As other information does, it stays until it is dismissed or another document is opened; it also goes once the findings are accepted or closed (owner, 2026-12-23) |

**Screen readers** hear "Marked Heron" after each new hand mark, or "Marked a box",
during a review or not. Mark all has its own words already.

### 6. Speed and memory

A mark made during a review has the rows worked out twice for each stage, once as
it lands and once as it spreads. A tick has them worked out once today. Nothing
that changes often is added to the state, and nothing new is written to disk.

### 7. Risks

| Risk | What happens | Answer |
|---|---|---|
| A value is left readable that the user thinks is dealt with | It is in neither list | Section 2's rule. Tests for each way a review used to end by itself, and a full pass judged by the outside checker |
| A spread fails or waits during a review | The value's other places are not marked, so they stay listed as a finding | None needed. The app says that the spread failed, as today |
| The document is updated for a new version of the app during a review | Its review is read again, or dropped with a notice if the text changed | As today |
| A slip on the page: the cross above the line, or an edge dragged past the other end of a half-found name | A value is unticked, removed or narrowed at every place | It shows on the page, and Undo takes it back (owner, 2026-12-23) |

## Alternatives Considered

"Rejected by author" marks what the owner turned down in words. The others
were weighed in the review of the concept or while drafting, and not taken.

### Findings and marks

#### 1. Findings stay listed when their value is marked by hand

*   **Pros**: Nothing the user looks at moves because of a mark. The user
    decides about every finding themselves.
*   **Cons**: Needs a copy of the marks as they stood when the run began, kept
    with the review and in its files, or rows vanish at the next tick. Accept
    then has to pass over places already marked, and a value can have two types.
*   **Reason for Rejection**: Rejected by author on 2026-12-23, after choosing
    it first: a value moving from Findings to Marks is what they expect, and it
    needs none of the above.

#### 2. Unticking a finding that a hand mark covers

*   **Pros**: The row stays and shows that the mark took over.
*   **Cons**: A finding has one tick for all its places. Unticking it for one
    covered place rejects the value at the others, which stay in the file.
*   **Reason for Rejection**: Rejected by author: the risk of leaving a value
    visible.

#### 3. Dropping hits of marked values as they arrive

*   **Pros**: No row would ever have to leave the list.
*   **Cons**: A dropped hit can't come back when its mark is undone, or when a
    finding is widened over text the mark does not cover, which
    [PR 220](https://github.com/Sahil333/redactorator/pull/220) needs.
*   **Reason for Rejection**: It would leave text visible with nothing said.

### Undo

#### 4. One list of steps in place of two

*   **Pros**: One order without numbers.
*   **Cons**: Each step would restore both the marks and the review. Restoring
    marks counts as an edit, so undoing a tick would put a finished file out of
    date, and Accept and Close would have to pick the review's steps out of the
    list.
*   **Reason for Rejection**: Two lists with one numbering behave the same for
    the user, and each keeps restoring only its own data.

#### 5. Reopening the review when an Accept is undone

*   **Pros**: An Accept pressed too early costs nothing.
*   **Cons**: The review's files and steps would have to be kept after Accept,
    for as long as it can be undone.
*   **Reason for Rejection**: Rejected by author: undoing an Accept removes its
    marks in one step, as today.

### The page

#### 6. A click selects, a drag marks, also on a found value

*   **Pros**: A half-found name can be marked by dragging from either end, and
    found values behave as marks do.
*   **Cons**: A slip of the mouse on a found value opens the type picker.
*   **Reason for Rejection**: Rejected by author, twice: a drag that starts on
    a found value selects it. The edge handles then widen it.

#### 7. The cross shows only after a click on the value

*   **Pros**: Nothing appears over the text while the pointer passes.
*   **Cons**: Two clicks to untick from the page, and it takes back the choice
    of 2026-12-19 to show the cross on hover.
*   **Reason for Rejection**: Rejected by author in favour of the cross above
    the line.

#### 8. The cross waits a third of a second before it acts

*   **Pros**: The cross stays where it is, and a second click cancels it.
*   **Cons**: Every untick from the page takes effect a third of a second later,
    and the next word stays covered.
*   **Reason for Rejection**: Rejected by author in favour of the cross above
    the line.

#### 9. A double-click takes back the untick its first click made

*   **Pros**: Nothing moves and nothing waits.
*   **Cons**: The finding is unticked and ticked again within one gesture,
    which can be seen, and leaves a step to redo.
*   **Reason for Rejection**: Rejected by author: it repairs the slip in place of
    making it less likely.

### The side panel

#### 10. A "Marks" drawer at the bottom of the findings panel

*   **Pros**: The count of marks shows beside the findings, and the finding
    rows keep their place while marks are added.
*   **Cons**: Open, it takes room from the findings.
*   **Reason for Rejection**: Rejected by author in favour of two tabs, where
    each list has the panel's full height and the counts still show.

#### 11. A "Marked by hand" section on top of the findings

*   **Pros**: One list.
*   **Cons**: Each new mark pushes the finding rows down. It mixes rows that
    are saved with rows that are lost at Close.
*   **Reason for Rejection**: Rejected by author in favour of two tabs.

#### 12. The findings panel alone

*   **Pros**: Nothing to build in the panel.
*   **Cons**: A mark can't be retyped, or found again from another page, until
    the review ends. A finding marked by hand would leave the only list there
    is.
*   **Reason for Rejection**: Rejected by author, who found it acceptable and
    then chose two tabs.

### The whole

#### 13. Keeping the refusal

*   **Pros**: No work. Marks can't change what a review lists.
*   **Cons**: The two passes described under The Problem.
*   **Reason for Rejection**: Rejected by author. It was kept "until users ask
    for it to go" ([model-stage.md](./model-stage.md), alternative
    21), and this design is that request.

#### 14. Lifting the refusal in the gate and nothing else

*   **Pros**: One line of code.
*   **Cons**: Undo takes back a tick in place of the mark just made. Findings
    leave late, and do not come back when a mark is undone. Nothing can be
    drawn or selected from a highlight, and the cross takes double-clicks meant
    for the next word.
*   **Reason for Rejection**: Undo would be wrong, and values could be left
    visible.

#### 15. A review that ends by itself when nothing is left to list

*   **Pros**: As today: Auto run again on a finished document says that it found
    nothing new, with nothing to close.
*   **Cons**: Removing a mark can bring a finding back, and then there is no
    review to list it in. The value is neither marked nor listed. Ending the
    review only when the user has done nothing since the run began closes most of
    the gap, with one more condition to explain and test.
*   **Reason for Rejection**: Rejected by author on 2026-12-23: a review stays
    until Accept or Close.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Privacy:** nothing new leaves the browser.
*   **Accessibility:** WCAG 2.2 AA must hold. The cross keeps its 24-pixel target,
    the tabs work by keyboard and are announced, and no key hint is shown.
*   **Going back:** no stored format changes, so an earlier build opens a
    project this one has worked on.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Order of work

Six pull requests, called slices here. Each leaves the app working. Slice 5 stops
the gate refusing hand marks during a run and its review. What would go wrong
without the lock is done before it, or in the same pull request.

| Slice | What the user sees after it |
|---|---|
| **1. The page** | The cross above the line, boxes with a solid outline, Undo naming steps on marks |
| **2. The tabs** | Findings and Marks as tabs. During a review the Marks tab can be read but not changed. Selecting a found value on the page brings Findings forward |
| **3. The order of undo** | One change: a tick clears the redo of a mark undone before the run |
| **4. When a review ends** | A review stays, also when empty, until Accept or Close |
| **5. Marking during a review** | Marking with every tool, Undo and the Marks tab's controls work during a run and a review |
| **6. What the app says** | The line about findings not accepted, the announcement of a hand mark, tabs that come forward for a selected mark, an undo and a redo |

The tables name the files that carry a change, not each one it touched. In them,
"the marks' history" and "the review's history" are the two lists of steps of
section 3. Each has an undo half and a redo half.

### Target files

#### Engine

| File | Slice | What changes, and why |
|---|---|---|
| `engine/core/session/slices/history.ts` | 1, 3 | Slice 1: a history can read the state before a change when it words a step. Slice 3: each step carries its number, also as it moves between undo and redo; a press joins the newest step only if that step's number is the counter; a history can drop its redo half when the other takes a step |
| `engine/core/session/slices/undoOrder.ts` | 3 | New. The counter, and each document's limit, set as a run starts and removed with the document. The limit counts only while a run goes or a review is open, so the end of a review need not clear it |
| `engine/core/session/slices/index.ts` | 1, 3 | Slice 1: the words of a step on marks. A new mark's come from the change, the others' from the marks before it. Slice 3: gives both histories the counter, and has a new step in one drop the redo of the other |
| `engine/core/session/selectors.ts` | 3 | In place of `historyOn`: which history's step comes next, for undo or redo, with the gate's command for it, or none at the limit. Says whether earlier steps lie behind the limit |
| `engine/core/session/facade.ts` | 3 | `step` steps the history the selector names. With none, it still asks the gate and returns its refusal |
| `engine/core/session/effects/spreadHere.ts` | 3 | Reads the marks from the new form of a step |
| `engine/core/session/effects/findings.ts` | 4 | The model stage opens a review as soon as it has a hit of its own, and each stage at its end and after a reload whenever it has one, with or without rows. `resolveAgain` never ends one. Rows are worked out again when the document's count of edits has changed (`slices/marks.ts`), and, as today, after `documentPrepared` and `reanchored`, which do not change the count |
| `engine/core/session/gate.ts` | 5 | `lockedByRun` keeps `run` and `approve` only |
| `engine/api/state.ts` | 1, 3 | Slice 1: a step on marks says what was done, the value (or that it is a box), how many marks the user made in it, without those a spread added, and the id of the first; its page is not needed, as a mark is on its page either before the step or after it. Slice 3: a document's detection state says whether earlier steps lie behind the limit |
| `engine/api/facade.ts` | 3 | The comment on `history`: undo takes the newest step of either history, down to the start of the run |

Not changed: `engine/model/resolver.ts`, `engine/model/findingMarks.ts`, the
stored formats, the workers, and everything under `engine/pdf/`.

#### App: the page

| File | Slice | What changes, and why |
|---|---|---|
| `app/PlaceCross.tsx` | 1, 5 | Slice 1: the cross's place, as section 4 gives it, for drawing and for `onCross` alike; the stem that joins it to the outline is removed. Slice 5: no cross takes the pointer itself |
| `app/PageView.tsx` | 1, 5 | Slice 1: the type tag's place, and a solid outline for a box mark. Slice 5: hands the page's found values to the surface, which starts no text selection and marks no word when a found value is under the press. |
| `app/EdgeHandles.tsx` | 1 | `HANDLE_REACH` is no longer shared with the cross |
| `app/pageTargets.ts` | 5 | New. What lies under a point, in the order of section 4's table from the mark's cross down. Edge handles are not in it, as they take the pointer themselves |
| `app/usePointerMarking.ts` | 5 | Uses it for marks and found values: pointing, clicking, a drag from a found value, the crosses, and Cmd or Ctrl with a click |
| `app/FoundValues.tsx` | 2, 5 | Slice 2: selecting a found value, by a click or by its cross taking focus, brings the Findings tab forward, as picking one to merge does, since the merge bar is there; a click then has its row at the top, which slice 1's scrolling could not do in a hidden tab. Unticking by keyboard does so too, and opens the row's group if it is folded, before focus goes to the row's tick. Slice 5: it draws only, and takes no pointer |
| `app/PageList.tsx` | 2, 5 | Slice 2: passes what brings the Findings tab forward to `FoundValues`. Slice 5: passes the review, and whether an edge is being moved, which hides the cross, to `PageView` |
| `app/useSelected.ts` | 5 | New. The mark or the finding selected: one state, so that selecting either lets go of the other |
| `app/useMarks.ts` | 5, 6 | Slice 5: selecting a mark lets go of the selected finding, and so does making or retyping one, which must not move the pages. Slice 6: "Marked Heron" after a new mark |

#### App: the panel, undo and words

| File | Slice | What changes, and why |
|---|---|---|
| `app/PanelTabs.tsx` | 2 | New. The row of the two tabs, with their counts. Its keys follow `app/DocumentTabs.tsx` |
| `app/usePanelTab.ts` | 2, 6 | New. Which tab is in front on the open document. Findings when the findings panel appears, each time the user comes back, and when a found value is selected on the page. Slice 6: Marks when a mark is selected on the page, and after an undo or a redo the tab of what it left selected, if anything |
| `app/Workspace.tsx` | 2, 5, 6 | Slice 2: `SidePanel` shows the tabs while there is a findings panel, over both panels, one hidden. Focus left in the marks panel as findings come in front of it goes to the Findings heading. Each panel has an id of its own and stays `complementary`, with its name; the splitter keeps the names it has, and resizes the box around them. Slice 5: marking no longer asks whether the worker is ready. Slice 6: selecting a mark on its page, by a click or by its cross taking focus, brings the Marks tab forward; and focus left in either panel as the other comes in front of it goes to the heading of the one in front |
| `app/FindingsPanel.tsx` | 2, 4 | Slice 2: its heading is for screen readers only while the tabs show. Slice 4: "Everything Auto found is marked.", and Accept and Close without a dialog on an empty review |
| `app/MarksPanel.tsx` | 2 | The same for its heading. During a review it says the lock's sentence in place of "Select text or draw a box on a page to mark it.", until slice 5 |
| `app/useFindings.ts` | 5 | A way to let go of the selected finding, and selecting one lets go of the selected mark |
| `app/reviewSteps.ts` | 1, 6 | Renamed `undoSteps.ts`. Slice 1: the words of steps on marks, and what comes into view and is selected after one. Slice 6: which tab comes forward |
| `app/ProjectView.tsx` | 1, 2, 5, 6 | Slice 1: Undo names, announces and shows both kinds of step. Slice 2: calls `usePanelTab`, in one hook with the panels' widths. Slice 5: the tools no longer look at the lock. Slice 6: calls `usePanelTab` beside the findings and the marks instead, so that undo can use it; and the count for the line about findings not accepted |
| `app/useSaid.ts` | 6 | New. What the hidden live region says of a new mark, an undo or a redo, the same words twice if need be |
| `app/errors.ts` | 4, 5 | Slice 4: Approve's sentence. Slice 5: the sentence of Undo at its limit, in place of the lock's sentences for marking |
| `app/TopBar.tsx` | 5 | The tools carry no reason. Undo carries its sentence only when earlier steps lie behind the limit |
| `app/SearchBar.tsx` | 5 | A run or a review no longer turns Mark all off. Its other conditions stay |
| `app/Explorer.tsx` | 4 | "Findings to review" only for a review with rows |
| `app/CloseFindingsDialog.tsx` | 5 | Adds "Marks you made by hand are kept." |
| `app/UndoFindingsDialog.tsx` | 5 | Adds "The findings do not come back." |
| `app/useNotAccepted.ts`, `app/useMessages.ts` | 6 | The first is new: the line about findings not accepted, as an "info" message, which the second shows beside the check's warnings if there are any |
| `app/tourSteps.ts` | 2 | The tour's step on Accept waits until the Accept button is gone. It waits for the marks panel today, which will be there, hidden, before that |

#### Tests

New specs:

*   **`tests/e2e/panel-tabs.spec.ts`** (slices 2 and 6). Slice 2: the tabs by mouse
    and keyboard, their counts, folded groups and picks kept over a switch,
    Findings in front again after another document, no Accept or Close under
    Marks, Findings in front after a click on a found value, and focus after
    unticking by keyboard with Marks in front. Slice 6: which tab comes forward
    after a click on a mark, an undo and a redo of each kind of step.
*   **`tests/e2e/mark-in-review.spec.ts`** (slices 5 and 6), below.

Specs that change, and why. The list was made by reading, so the run of each
slice has the last word.

| Slice | File | Why |
|---|---|---|
| 1 | `tests/e2e/page-clicks.spec.ts` | The cross's place, on a page's first line and at its sides too. New: a double-click on the word after a mark, and after a found value, unticks and removes nothing |
| 1 | `tests/e2e/history.spec.ts`, `tests/e2e/model-lock.spec.ts` | Undo's title names the step on a mark |
| 1 | `tests/e2e/marking.spec.ts` | The type tag's place on a short value |
| 2 | `tests/e2e/app.ts`, `tests/e2e/model-stored.spec.ts` | They look for the one selected tab on the page, and will look among the open documents' tabs |
| 2 | `tests/e2e/auto-run.spec.ts` | Expects no marks panel during a review |
| 3 | none | Every test there is passes unchanged. New in `tests/e2e/review-undo.spec.ts`: another document is approved during a review, then a tick is undone; and a tick clears an older redo |
| 4 | `tests/e2e/auto-review.spec.ts` | An approval that marks the only finding leaves an empty review. New: the same after a reload, and Accept and Close on it |
| 4 | `tests/e2e/merge-findings.spec.ts` | A second run's pattern section says "0", not "nothing found". New here or in `tests/e2e/auto-run.spec.ts`: a second run on a finished document opens an empty review |
| 5 | `engine/core/session/facade.test.ts` | Undo and removing a mark are no longer refused during a run |
| 5 | `tests/e2e/model-lock.spec.ts`, `tests/e2e/model-run.spec.ts`, `tests/e2e/auto-run.spec.ts`, `tests/e2e/search.spec.ts`, `tests/e2e/review-undo.spec.ts` | The parts that say marking is refused. Approve and Auto stay refused, and Undo stops at the limit |
| 5 | `tests/e2e/merge-findings.spec.ts`, `tests/e2e/auto-review.spec.ts`, `tests/e2e/review-undo.spec.ts`, `tests/e2e/page-clicks.spec.ts` | They press found values as elements, which no longer take the pointer. New in `page-clicks.spec.ts`: a drag and a double-click on a found value, a box that starts on one, the smaller of two that overlap, one selection at a time, and unticking on the page while a file is made |
| 5 | `tests/e2e/auto-review.spec.ts`, `tests/e2e/review-undo.spec.ts`, `tests/e2e/model-undo.spec.ts` | The dialog that undoes an Accept has one more sentence |
| 6 | `tests/e2e/model-run.spec.ts` | Counts the announcements while a name is marked |
| 6 | `tests/e2e/mark-in-review.spec.ts`, `tests/e2e/page-clicks.spec.ts` | They look at Findings after a redo of a mark, or a click on one, which bring Marks forward |

**`mark-in-review.spec.ts`** covers, in slice 5 unless it says otherwise:

1.  The whole pass of "How we know it works": marking, widening and undoing while
    the model reads, Accept once it has ended, then Approve. Judged by the
    outside checker.
2.  Mark all on a found value takes its row off Findings. It is back with its
    tick, type and edges after Undo, after the mark's cross, and after "Don't
    hide here".
3.  "Roe" widened to "Jane Roe", then "Roe" marked by hand: the row stays, and
    Accept removes the whole name. Judged by the outside checker.
4.  The last finding marked by hand leaves an empty review. The finding is back
    after Undo, and, after a reload, once the mark is removed.
5.  A value marked by hand before the model reaches its page is not listed. Once
    the mark is undone it is, also when it is all the model found.
6.  A mark from before the run, removed during the review, brings its value into
    Findings when Auto found it too. Retyping one works.
7.  Undo and Redo over ticks and marks in turn. A new mark clears a tick's redo,
    and the other way round. Arrow presses on an edge with a mark, or a mark and
    its undo, between them are two steps.
8.  Another document is approved during the run; a mark made after it can be
    undone.
9.  Accept then Undo twice, and Close then Undo, as in CUJ 5.
10. Text, box, keyboard and Mark all, each during a run and during a review.
11. A reload keeps marks, rows and ticks.
12. A mark made while Accept works is kept, and nothing is marked twice.
13. Slice 6: "Marked Heron" and "Marked a box" are announced. The line about
    findings not accepted shows with each file made or shown, and each Download,
    while rows are left, and not on an empty review.

#### Documents

| File | Slice | What it will say |
|---|---|---|
| `docs/designs/mark-during-review.md` | before 1 | This document |
| `docs/designs/panels-and-page.md` | 1, 2, 5, 6 | Slice 1: section 7, the cross above the line. Slice 2: the two tabs, in a section of its own. Slice 5: section 5, a drag from a found value; section 7, crosses show while a file is made. Slice 6: section 13, which tab comes forward |
| `docs/designs/review-undo.md` | 3, 5 | Slice 3: section 2, one counter over two histories. Slice 5: U2 and section 1, marks undone during a review, and the limit |
| `docs/designs/auto-mode.md` | 4, 5 | Slice 4: section 4, a review ends only by Accept or Close, and one with no rows opens. Slice 5: section 7's lock table, and alternative 40, which this design takes up |
| `docs/designs/model-stage.md` | 5 | G13, Technical Plan section 8, appendix C's C3, the non-goal and the risk on marking while the model reads, and a note under alternative 21 |
| `docs/designs/spread-in-document.md` | 5 | Section 3: a run and a review are no longer reasons to wait |
| `docs/designs/search-and-mark.md` | 5 | Mark all works during a run and a review |
| `docs/designs/walkthrough.md` | 5 | A note that the tools no longer turn grey during a review |
| `app/README.md`, `engine/api/README.md`, `engine/core/session/README.md`, `engine/core/session/slices/README.md`, `engine/core/session/effects/README.md` | each that changes what they describe | The lock, the panel, undo, and when a review ends |

`docs/PRD.md` and `docs/HLD.md` do not say that marking is refused during a
review, so the owner's live copies of them need no change.

### Verification Plan

*   **Each slice:** `pnpm test`, which runs the type check, the check of imports
    between parts of the code, the unit tests, the browser tests, the outside
    checker's own tests and `fallow audit`. New files sit in folders those checks
    know. Beside another worktree, `E2E_PORT`, `E2E_SIGN_IN_PORT` and
    `E2E_RAZORPAY_PORT` must be set to free ports.
*   **Slice 5:** the outside checker judges cases 1 and 3 of
    `mark-in-review.spec.ts`. How the cleaned file is written does not change, so
    no new leak fixture is needed.
*   **Code review:** each slice is reviewed again after its fixes, until a review
    finds nothing.
*   **After slice 5:** the owner does one pass over a long document by hand.

--------------------------------------------------------------------------------

*Drafted with EGM*
