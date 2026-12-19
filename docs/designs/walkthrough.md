# A tour of the workbench for a first-time user

*   **Author:** Sahil Chaddha
*   **Status:** Decided and built. The owner chose the kind, the story, the
    layout and the account menu on 2026-12-19, from mockups, and agreed this
    document the same day.
*   **Date:** 2026-12-19

The owner's feedback of 2026-12-19, in their words: "A walk through the
workbench experience for the first time user."

## 1. What a first-time user meets today

Walked through as a new account, from sign-in to a downloaded file:

*   The projects page explains itself: three cards say what a project is.
    The workbench does not.
*   Most of the top bar is icons. Add documents, Select text, Draw box, the
    Redact and Pseudonymise switch, the eye, Download, Restore and Settings
    are named only on hover, and nothing says in which order they are used.
*   The first press of Auto asks two questions in a row: whether to download
    a model of 665 MB, then which countries to look for. Nothing says first
    what Auto does.
*   In a findings review the tools turn grey, and the reason is in their
    hover text only. Accept and Close do not say what they do.
*   Approve does not say that it spreads the document's values to the rest of
    the project.

## 2. What the user sees

*   **An offer, once.** The first time the projects page shows for an
    account, a dialog asks: "Take a 2-minute tour?", with "We'll use a demo
    project, deleted at the end." and two buttons, "No thanks" and "Start".
    Either answer is recorded against the account (section 5), so the offer
    never shows again, in any browser. Escape is "No thanks". No thanks starts
    nothing. It shows only once the projects can be listed, and never over an
    open project.
*   **Autoplay.** The tour does every step itself, in the real app, on a demo
    project: a pointer moves to each control or word and acts on it, and a
    short caption beside the pointer says what is happening. The user
    watches. The workbench takes no clicks or keys while the tour runs.
*   **The controls,** a small pill at the bottom of the window: the step
    ("7 / 17"), Pause (Play while paused), Next, and Leave. There is no Back:
    some steps, such as Approve, cannot be undone. Next ends the step under
    way at once and starts the next; it also moves on from a paused step.
*   **Pace.** Each step's caption stays for about 4 seconds after its action
    ends, then the next step starts. The whole tour takes about two minutes.
*   **Leaving.** Leave, or Escape, ends the tour at any step. The demo
    project is deleted and the projects page shows. No notice is shown.
*   **The end.** The last step's caption stays, with Finish in the pill in
    place of Next. Finish deletes the demo project and shows the projects
    page.
*   **Taking it again.** The account menu has a "Take the tour" button
    (section 6). It starts the same tour from its first step; an open project
    is saved and closed first.

## 3. The story, step by step

Captions are at most eight words. "Points at" is where the pointer goes and
the caption sits; "Does" is what the tour does there.

| # | Chapter | Points at | Caption | Does |
|---|---|---|---|---|
| 1 | Project | the three cards of the projects page | A project groups related documents. | nothing |
| 2 | Project | the second and third cards | Hide a name once: hidden in all. | makes the demo project and opens it |
| 3 | Project | the document list | This is your demo project. | nothing |
| 4 | Mark | a name in the letter | Select a name to hide it. | drags across the name with the Select text tool |
| 5 | Mark | the type picker | Say what it is. | picks Person |
| 6 | Mark | the marks panel | Your marks are listed here. | nothing |
| 7 | Auto | the patterns chip | Pick the countries to look for. | opens the patterns popover and ticks United Kingdom |
| 8 | Auto | the popover's Save | Save them for this project. | presses Save, which starts the run |
| 9 | Auto | the Auto button | Auto finds the rest. | waits for the run to end |
| 10 | Auto | the Auto button | Download our ML model to detect more. | nothing: the model is never downloaded or run by the tour |
| 11 | Review | two rows of the findings panel | Untick what should stay. | unticks the firm's own email and phone |
| 12 | Review | the end of a phone number on the page | Drag an edge to fix one. | drags the end edge over its extension |
| 13 | Review | Accept | Accept to mark them. | presses Accept, and Accept in its dialog |
| 14 | Clean | the eye | Redact removes them for good. | shows the cleaned pages |
| 15 | Clean | the Pseudonymise switch | Or swap them for stand-ins. | switches to Pseudonymise |
| 16 | Finish | Approve | Approve when it's right. | presses Approve |
| 17 | Finish | Download | Download saves the cleaned file. | nothing: no file is saved to the user's disk |

After step 17 the caption "That's it. The demo is deleted." shows with
Finish.

*   **Left to be found:** find and Mark all, the cross on a mark, the arrows
    through a row's places, merging findings, undo inside a review, Restore
    and the Stand-ins tab, Draw box and the settings panel.
*   **The demo's Auto run** looks for patterns only, whatever the settings
    say, and never asks about the model (owner, 2026-12-19). Step 10 says the
    model exists.

## 4. The demo project

*   **The letter** is one page, made by a program in this repo, as the test
    fixtures are: a fictional engagement letter from a firm, with a client's
    name for step 4, the client's email and phone number with an extension,
    the firm's own email and phone (unticked in step 11), and a UK National
    Insurance number, which only the United Kingdom's patterns find. It ships
    with the app as one of its built files, so the service worker keeps it
    and the tour works offline. It is fetched from the app's own origin, as
    the fonts are; no new outbound request.
*   **It never counts** against a free account's allowance (owner,
    2026-12-19). While the tour adds the letter, the allowance the app gives
    the engine grants its ids with no claim to the server.
*   **Its name** is "Demo project". It is made in the account's projects
    folder like any project, and its profile (United Kingdom) is stored in the
    demo project only: the user's settings and other projects are not
    touched. Its Pseudonymise, approval and stand-ins die with it.
*   **It is deleted** at Finish, Leave, a failed step, and a sign-out during
    the tour. While the tour runs, its id is kept in this browser's
    localStorage (`tour-demo/<account id>`); a demo left behind by a closed
    tab or a crash is deleted the next time the app starts for that account,
    and the key with it.
*   **A step that fails,** such as an add or a run the engine refuses, ends
    the tour: the demo is deleted, the projects page shows, and the
    notification area says "The tour stopped. You can take it again from
    your account menu."

## 5. Where "seen" is kept: the server

The owner chose the account, on the server, over this browser or the
projects folder.

*   **The state** is one of three: `new` (the offer shows), `answered` (Start
    or No thanks was pressed; the offer does not show), and `hidden` (the
    account menu's tour button was dismissed; the offer and the button do not
    show).
*   **The database** gains a column `accounts.tour`, `new` by default, as
    version 5 of the file, appended to the server's list of migrations. The
    owner said no migration is needed, since nobody uses the live host yet;
    an added column is one line in that list and needs no reset of the live
    database, so it is done that way. `account delete` removes it with the
    account's row.
*   **The check-in answer** (`GET /api/v1/account`) gains `tour`: `"new"`,
    `"answered"` or `"hidden"`. It is not part of the signed record.
*   **A new call,** `POST /api/v1/account/tour`, carries the session cookie,
    the `Origin` header and the body `{ "tour": "answered" }` or
    `{ "tour": "hidden" }`, and nothing else. `hidden` is never turned back
    into `answered`. It is added to the list of what leaves the browser
    (accounts-and-offline.md, section 12) and to the network test.
*   **Offline,** when the app runs from its kept record, the account's
    state is not known: the offer does not show, and the menu shows the tour
    button. The tour itself works offline. A call that gets no answer is not
    retried; the next check-in's answer decides.

## 6. The account menu

Today the menu is four lines of text. It becomes (option A of the mockups):

*   **A header:** the round letter at 40 pixels, the address, and under it a
    small badge with the plan, "Free plan" or "Paid plan". The badge is left
    out where the build hides payment for a paid account, as the plan line is
    today.
*   **"Take the tour",** an outlined button across the menu with a compass
    icon, and beside it a cross named "Hide the tour button". The cross
    records `hidden` (section 5) and the button goes for good, in every
    browser. Both are menu items, so the arrow keys reach them.
*   **A line,** then the items with icons: "Manage plan" or "Upgrade" where
    they show today, and "Sign out".

## 7. Access

*   **Keyboard.** The offer is a modal dialog, the app's `AskDialog`, with No
    thanks focused as every question of the app focuses the answer that
    declines; Escape is No thanks. When the tour starts, focus goes to Pause in the pill; Tab moves
    between the pill's buttons only, and Escape leaves. When the tour ends,
    focus goes to the projects page's heading. Once the last step has run,
    focus goes to Finish.
*   **Screen readers.** Each caption is said in a live region with its step,
    "Step 7 of 17: Pick the countries to look for." The workbench under the
    tour is `inert`, so it is not read. The pill is a toolbar named "Tour".
*   **Reduced motion.** The pointer moves from target to target at once,
    with no glide and no ripple, and the pages scroll without smoothing.
*   **Targets** are at least 24 pixels; the pill's buttons are 32.
*   **Pause.** Content that moves by itself for more than five seconds can be
    paused (WCAG 2.2.2): Pause holds the step, and the pointer stays still.

## 8. What changes underneath

*   **The engine.** `detection.run(document, profile?, options?)` takes
    `{ patternsOnly: true }`, which runs the pattern stage alone and skips the
    gate's model refusals, whatever the settings say. Nothing else in the
    engine changes; the tour drives the real app.
*   **The tour** (`app/Tour.tsx`, `app/tourSteps.ts`, and `useTour` in
    `app/App.tsx`): the offer, the pill, the pointer and its caption, and the
    script of section 3. Each step names its target by a `data-tour`
    attribute on the control or region it points at, and acts as a user
    would, through the controls themselves: a click, or for the selection and
    the edge, the keys that move them, since the page takes a drag only from
    a real pointer. Auto alone is run through the engine, with
    `patternsOnly`, since its button follows the settings. The step in view
    is the player's own state, never the engine's root state. The player is
    a manual popover, shown again over a popover or a dialog a step opens.
*   **The allowance** (`app/account/allowance.ts`) grants without a claim
    while the tour adds its letter.
*   **The server** (`server/`): the table, the check-in's field, the new route
    and their tests; `account delete`.
*   **The account menu** (`app/account/AccountMenu.tsx`): section 6.
*   **Nothing stored on users' disks changes format.** The demo project is an
    ordinary project while it lives.

## 9. Tests

*   **Kept clear of the tour.** The sign-in helpers (`signInAs`,
    `signingInNextAs`, `signInWithCode` in `tests/e2e/account.ts`) answer
    the offer through the new call as the app's first check-in after the
    sign-in leaves, so every account a test signs in, the shared one of the
    global setup included, has answered before the app asks. A test of the
    offer signs in with `{ offer: true }`.
*   **The tour's own spec** (`tests/e2e/tour.spec.ts`) signs in a new
    account for each test and checks: the offer and No thanks, then no offer
    after a reload and in a second browser; Escape on the offer; Start, every
    step's caption in order as a screen reader hears it, the demo project's
    marks, review and approval as the steps leave them, and Finish, after
    which the demo project is gone and focus is on the projects heading; no
    claim for the demo letter, no request but the check-in, the tour's call
    with its body and the letter, and no model; Leave at a middle step and
    Escape, the demo gone with no notice; Pause and Play; a demo left by a
    closed tab deleted at the next start; the menu's "Take the tour" and its
    cross, the button gone after a reload; and by keyboard, the pill's
    buttons, Escape, and the pointer with less motion.
*   **The server** gets unit tests beside its code for the table, the
    check-in's field and the route, including a refused `Origin` and a
    `hidden` that stays hidden.

## 10. Decisions

| # | Point | Choice | Decided by |
|---|---|---|---|
| W1 | The kind | A tour of about two minutes, offered at the start; declined, it does not start | owner, 2026-12-19 |
| W2 | What it runs on | A program-made demo letter in a demo project, deleted at the end | owner, 2026-12-19 |
| W3 | The story | What a project is; a hand mark and the marks panel; Auto with a country picked, its review with unticking and an edge; Redact and Pseudonymise; Approve and Download | owner, 2026-12-19 |
| W4 | How it is shown | Autoplay: the tour does each step; a caption at the pointer; Pause, Next and Leave in a pill (option A) | owner, 2026-12-19 |
| W5 | Back | None | owner, 2026-12-19 |
| W6 | The model | Patterns only, with one caption that the model detects more | owner, 2026-12-19 |
| W7 | A settings step | Pick a country in the patterns popover | owner, 2026-12-19 |
| W8 | Where "seen" is kept | On the server, against the account | owner, 2026-12-19 |
| W9 | Leaving part way | No notice | owner, 2026-12-19 |
| W10 | Finding it again | The account menu, as an outlined button that a cross hides for good; the menu redesigned (option A) | owner, 2026-12-19 |
| W11 | The allowance | The demo never counts | owner, 2026-12-19 |
| W12 | The captions | As in section 3 | proposed with this document; agreed by the owner, 2026-12-19 |
| W13 | The database | A column appended to the migrations; no reset of the live database | proposed with this document; agreed by the owner, 2026-12-19 |
