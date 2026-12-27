# Undo and redo inside a findings review

*   **Author:** Sahil Chaddha
*   **Status:** Decided and built. The owner chose each answer on 2026-12-19,
    after testing the app by hand.
*   **Date:** 2026-12-19

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 5 (section 6).** There is no Accept or
> Close, nor a dialog before the undo of an Accept. Once a run is over, undo goes on from the review's steps to
> those before the run. The steps end as an approval or the next run settles the findings.
> **And slice 6 (section 3):** a found row can be removed, and its Spread switched off, each a step of undo. A
> step on a row that has marks too is one step over both.
> **And slice 7 (section 5):** a merge, a Split, and a row that splits or joins as an edge moves are each one step.
> A move from the keyboard counts half a second after the last press.

The owner's feedback of 2026-12-19, in their words: "Add undo/redo while
reviewing findings."

Until now a findings review had no undo: while one was open on a document,
the gate refused undo and redo there (`findings-open`), and the user's ticks,
types and edges could only be changed back by hand. Where this document
differs from [auto-mode.md](./auto-mode.md) (G11 and the lock table of
section 7) or [model-stage.md](./model-stage.md) (G13 and appendix C, C3),
this one takes precedence; each of those says so where it changed.

## 1. What the user sees

*   **Every change in a review is one step:** ticking or unticking a row, from
    the panel, from the cross over a found value on the page or from the tick
    that takes its place; changing a row's type; moving a row's edges.
*   **Tick all and Untick all are one step,** over every row of both sections.
*   **A change that changes nothing is no step:** the type a row has already,
    picked again, or a tick of every row when every row is ticked.
*   **An edge moved from the keyboard is one step for the whole run of
    presses:** each press of the arrows on one edge of one place joins the
    step of the press before it, until another change, an undo or a redo
    comes between, in this document or another. A drag is a step of its own.
*   **The keys and the top bar's buttons act on the review** while it is open:
    Ctrl or Cmd with Z undoes; with Shift and Z, or with Y, it redoes. The
    keys work with focus on a row's tick too, which has no undo of its own; a
    text field keeps its own undo, as before. While a dialog is open, such as
    Accept's, which counts the ticked rows, the keys do nothing.
*   **The review's steps are its own.** They live while the review is open,
    in either section, also while the model stage still reads. Marks made by
    hand during the run and the review are undone among them, latest step
    first ([mark-during-review.md](./mark-during-review.md), section 3; since
    2026-12-23). Undo stops at the start of the run: the
    marks made before it are not reached until the review is accepted
    or closed, and Undo is then disabled and says "Earlier steps can be undone
    once the findings are accepted or closed." With no earlier step it says
    nothing.
*   **Accept and Close end the review's steps.** Close is not a step. Undo
    after an Accept is the Accept's, as before: it asks first, then removes
    all its marks in one step; the rejected values stay rejected
    ([auto-mode.md](./auto-mode.md), D13).
*   **A reload keeps the review and loses its steps.** Each undo and redo is
    stored in the review's state file as a tick is, so a reload shows the
    review as the last undo or redo left it, with nothing to undo.
*   **The buttons keep their names,** "Undo" and "Redo". While they act on a
    step of the review, their hover text and description say what it is:
    "Undo: untick 7788 2211", "Redo: tick all", "Undo: type of Jane Roe",
    "Undo: edges of Jane Roe".
*   **A screen reader hears each step:** a visually hidden live region says
    "Undone: untick 7788 2211" or "Redone: untick 7788 2211". The same words
    twice in a row are said twice.
*   **The row a step changed is selected** at its first place, as a click on
    the page selects it: its type group opens if it was folded, the row comes
    into view, and the pages go to the place. Focus stays where it was. A
    step of every row selects none.

## 2. What changes underneath

*   **History, generalised** (`engine/core/session/slices/history.ts`). The
    wrapper that keeps per-document undo and redo takes what it keeps from a
    `Keeping`: which records step, which are undoable with what tag, what a
    snapshot is, the record that brings one back, and which records end a
    document's history. It also lets a record join the newest step: a record
    with a `join` token equal to the newest step's keeps that step's snapshot
    and replaces its tag, while no step was made, undone or redone since, on
    any document.
*   **One order over both histories**
    ([mark-during-review.md](./mark-during-review.md), Technical Plan, section
    3; `slices/undoOrder.ts`). The marks and the review each keep a history and
    restore only their own data. Every step has a number from one counter for
    the Session, which rises with every step made, undone or redone and never
    goes back. Undo takes the higher number of the two histories' next steps,
    redo the lower. A new step in either clears the redo of both, so a tick
    also clears the redo of a mark undone before the run. As a run starts, the
    counter is kept as the document's limit: until the run and its review are
    over, undo and redo stop before a step with that number or a lower one.
*   **The marks** keep what they kept (`slices/index.ts`, `marksKeeping`).
*   **The review** (`slices/findings.ts`, `reviewKeeping`) wraps the findings
    slice: `SessionParts.findings` is now a `HistoryPart`, its reviews in
    `present`. A snapshot is each open stage's `changes` by finding key
    (`ReviewEdits`). A merge of findings, built since
    ([merge-findings.md](./merge-findings.md)), is one more step: it is
    stored as a change of the merged value's key, so the snapshot holds it
    as it is.
*   **Records.** `findingChanged` now names each stage's keys and change it
    makes, the step's tag (`ReviewStep`), and a `join` token for an edge
    moved from the keyboard. `reviewUndo` and `reviewRedo` step, and
    `reviewRestored` brings a snapshot back: each stage the snapshot holds
    that is still open takes its changes. The history ends with the last open
    review of the document, whether it was accepted, closed, dropped or
    removed with its document.
*   **Commands.** `session.history.undo` and `redo` act on the review's steps
    through the gate's new command `reviewHistory`, which needs a review open,
    waits for updates and for the document's prepared files, and is refused
    while an Accept is being marked (`busy-marking`). It is not refused while a run is going, as ticks are
    not. After a step every open stage is resolved again and its state file
    written. `findings.setAllTicked(document, ticked)` loses its stage and
    acts on every open stage in one record. `findings.setEdges` gains
    `nudged`, which the edge handles set for a press of the arrows. A command
    whose rows already are as it asks makes no step and changes nothing.
    Which history's step comes next is decided once, by
    `selectors.ts:nextStep`, for the command and for the state alike.
*   **State.** A document's detection state says what undo acts on next,
    `nextUndo`, now with the review's steps, and what redo acts on,
    `nextRedo`, which is new; and `earlierSteps`, whether steps to undo lie
    behind the limit. `can.undo` and `can.redo` follow the same steps.
*   **Re-rendering.** No value that changes often goes into the root state.
    Each step is one record, made on the same dispatch as the tick or the
    move it records; an undo or redo is one record, then one
    `findingsResolved` per open stage, as a tick is today. The whole app
    re-renders on each of those records, as it does for a tick. An edge press
    that joins the step before it changes the step's tag only.
*   **The app.** `ProjectView.tsx` (`historyOf`, `useHistory`) names the step
    on the buttons, says it in its own live region, and selects the row
    (`app/undoSteps.ts`). `useUndoKeys.ts` lets the keys through from a
    tick or any input that takes no text, and ignores them while a modal dialog
    is open.

## 3. Decisions

| # | Point | Choice | Decided by |
|---|---|---|---|
| U1 | Which actions are steps | Every change of a row, from the panel or the page; Tick all and Untick all as one step over both sections; edges moved from the keyboard joined into one step per run of presses on one edge | owner, 2026-12-19 |
| U2 | The review's stack, and its bottom | Its own stack while the review is open; at its bottom undo does nothing and never reaches the marks from before the run. Since 2026-12-23 the marks made by hand during the run and the review are undone with its steps, in one order ([mark-during-review.md](./mark-during-review.md)) | owner, 2026-12-19 and 2026-12-23 |
| U3 | Accept and Close | The undo of an Accept stays as it was, with its dialog; Accept and Close end the review's steps; Close is not a step | owner, 2026-12-19 |
| U4 | A reload | Keeps the review, loses its steps, as marks lose theirs | owner, 2026-12-19 |
| U5 | The buttons and a screen reader | Names "Undo" and "Redo"; hover text and description name the step; a live region says each step undone or redone | owner, 2026-12-19 |
| U6 | The row a step changed | Selected at its first place, its group opened and brought into view, the pages going to it; focus stays | owner, 2026-12-19 |

## 4. What this replaces

| Before | Now |
|---|---|
| auto-mode.md, G11: "There is no undo inside a findings review" | Undo and redo work inside a review (U1, U2) |
| auto-mode.md, section 7: undo and redo refused with `findings-open` while a review is open | They act on the review's steps; on the marks they are still refused |
| model-stage.md, G13 and appendix C, C3: the lock refuses undo while a review is open | It refuses undo of the marks only |
| `findings.setAllTicked(document, stage, ticked)` | `findings.setAllTicked(document, ticked)`, every stage at once |

What stays: the undo of an Accept, one step with its dialog (auto-mode.md,
CUJ 6; model-stage.md, C-5); rejected values are not undone (auto-mode.md,
D13, and its rejected alternative 25); nothing new is stored, so projects on
users' disks open as before.

## 5. Tests

`tests/e2e/review-undo.spec.ts`: an untick by the keys and the buttons, with
their words and the announcements, and a new change clearing redo; the cross
on the page, and the undone row selected and drawn again; a type change, its
folded group opened; edge presses joined, a drag and another edge apart, and
the same words said twice; the bottom of the steps and the marks from before
the run; Accept and its dialog; the keys while Accept's dialog asks; a reload; and, while the model reads, a model
row and Untick all over both sections.
