# A tour of the workbench for a first-time user

*   **Author:** Sahil Chaddha
*   **Status:** Decided and built. The owner chose the kind, the story, the
    layout and the account menu on 2026-12-19, from mockups, and agreed this
    document the same day. After trying the first build, the owner revised
    how the tour is shown, its pace, its length and every step's words on
    2026-12-20, from renders (section 11).
*   **Date:** 2026-12-19, revised 2026-12-20

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 1 (section 11, row 1).**
> Approving no longer hides a document's values in the project's other documents: they are asked
> about them. The words of steps 1 and 10 in section 3 are no longer true, and the build says, as
> drafts for the owner to word: step 1, "A project groups related documents. Hide a name in one,
> and the others ask about it."; step 10, "Approve when you're done: the project's other documents
> then ask whether to hide these values. Download saves the cleaned file."

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 2 (section 11, row 2).**
> Approving always opens a dialog, whose Approve works once the file is made and checked, and Approve
> now stands in the phase band under the top bar. The last step waits for the dialog, then for its
> button to work, then for Approved, and lights whichever of Approve and Download is there.

> **Changed by [phased-workbench.md](./phased-workbench.md), slice 5 (section 11, row 5).** There is no Accept:
> step 8 of section 3 is gone, and the tour has nine steps. Step 5 waits for Auto's run to end and for the
> findings' rows. The last step's approval takes the findings with it.
>
> **Changed by [phased-workbench.md](./phased-workbench.md), slice 6 (section 11, "The order from slice 6").**
> Ten steps in a new order: the demo project is made in the step on patterns, Auto runs before the mark by
> hand, and the last step lights Download without pressing it. The words are listed there.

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
    hover text only. Accept and Close do not say what they do. (Since
    2026-12-23 the tools work during a review and no longer turn grey:
    [mark-during-review.md](./mark-during-review.md).)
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
*   **The tour does each step in the real app,** on a demo project, and
    waits. Each step lights what it is about, a control, a panel or words on
    the page, with the rest of the window dimmed. Its text stands still in a
    callout beside it, with an arrow to it; the text never moves while the
    step shows. When the step clicks or drags, a pointer shows doing it, and
    goes again when the step is done. The workbench takes no clicks or keys
    while the tour runs.
*   **The callout's controls:** the step ("4 of 10"), Leave, and Next. Nothing
    moves on by itself: a step waits for Next for as long as the person
    likes, so there is no Pause. There is no Back: some steps, such as
    Approve, cannot be undone. Next pressed while a step still acts finishes
    it at once and moves on.
*   **Leaving.** Leave, or Escape, ends the tour at any step. The demo
    project is deleted and the projects page shows. No notice is shown.
*   **The end.** After the last step the callout stands in the middle of the
    window, the finished document undimmed behind it, with Finish in place of
    Next. Finish deletes the demo project and shows the projects page.
*   **Taking it again.** The account menu has a "Take the tour" button
    (section 6). It starts the same tour from its first step; an open project
    is saved and closed first.

## 3. The story, step by step

"Lights" is what the step lights and what its text stands beside; "Text" is
what the callout says, as the owner worded it on 2026-12-20; "Does" is what
the tour does there once the text shows.

| # | Lights | Text | Does |
|---|---|---|---|
| 1 | the projects | A project groups related documents. Hide a name once, and it's hidden in all. | nothing; Next makes the demo project and opens it |
| 2 | the client's name on the letter, and the type picker once it opens; the text stands above | With Select text, drag across a name, then choose what it is. | drags the mouse across "Amara Okafor", then picks Person |
| 3 | the marks panel | Every value you hide is listed here. | nothing |
| 4 | the patterns chip | Tell Auto which countries' ID numbers to look for. | opens the patterns popover, ticks United Kingdom, presses Save |
| 5 | the Auto button | Auto finds emails, phone and ID numbers. Download our AI model to find names too. | runs Auto, patterns only, and waits for the review |
| 6 | the firm's email and phone in the findings panel | Untick anything that should stay, like the firm's own email and phone. | unticks them |
| 7 | the client's phone line on the page | Drag the edges to adjust the findings. | selects the phone finding and drags its end edge over "ext. 214" |
| 8 | Accept | Accept turns the ticked findings into marks. | presses Accept, and Accept in its dialog |
| 9 | the eye and the Redact / Pseudonymise switch | Redact removes them for good. Pseudonymise swaps each for a stand-in, like PERSON_1. | shows the cleaned pages, then switches to Pseudonymise |
| 10 | Download and Approve | Approve to hide these values in the project's other documents too. Download saves the cleaned file. | presses Approve; Download is not pressed, so no file is saved |

After step 10: "That's it. The demo is deleted when you finish. Take the tour
again from your account menu.", with Finish.

*   **Left to be found:** find and Mark all, the cross on a mark, the arrows
    through a row's places, merging findings, undo inside a review, Restore
    and the Stand-ins tab, Draw box and the settings panel.
*   **The demo's Auto run** looks for patterns only, whatever the settings
    say, and never asks about the model (owner, 2026-12-19). Step 5 says the
    model exists.

## 4. The demo project

*   **The letter** is one page, made by a program in this repo, as the test
    fixtures are: a fictional engagement letter from a firm, with a client's
    name for step 2, the client's email and phone number with an extension,
    the firm's own email and phone (unticked in step 6), and a UK National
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
    declines; Escape is No thanks. When the tour starts, focus goes to Next
    in the callout and stays on it from step to step; Tab moves between Leave
    and Next only, and Escape leaves. When the tour ends, focus goes to the
    projects page's heading.
*   **Screen readers.** Each step's text is said in a live region with its
    step, "Step 4 of 10: Tell Auto which countries' ID numbers to look for."
    The workbench under the tour is `inert`, so it is not read. The callout
    is a group named "Tour".
*   **Reduced motion.** The pointer jumps from place to place with no glide;
    a drag still shows its selection growing, a step at a time.
*   **Nothing moves by itself,** so no pause is needed (WCAG 2.2.2): each
    step waits for Next.
*   **Targets** are at least 24 pixels.

## 8. What changes underneath

*   **The engine.** `detection.run(document, profile?, options?)` takes
    `{ patternsOnly: true }`, which runs the pattern stage alone and skips the
    gate's model refusals, whatever the settings say. Nothing else in the
    engine changes; the tour drives the real app.
*   **The tour** (`app/Tour.tsx`, `app/tourSteps.ts`, and `useTour` in
    `app/App.tsx`): the offer, the callout, the light, the pointer, and the
    script of section 3. Each step names what it lights by a `data-tour`
    attribute on the control or region, or by a place on the demo letter, and
    acts as a user would, through the controls themselves: clicks, and real
    drags of the mouse for the name and the edge, as pointer events sent to
    the page and to the edge handle. Auto alone is run through the engine,
    with `patternsOnly`, since its button follows the settings. The step in
    view is the player's own state, never the engine's root state. The
    callout and pointer are a manual popover, shown again over a popover or a
    dialog a step opens; the dimmed page with its lit cut-out lies under the
    top layer, so a popover or dialog a step opens is never dimmed.
*   **Drags the tour makes** (`app/useTextSelection.ts`, `app/EdgeHandles.tsx`):
    the page's text selection and the edge handles capture the pointer only
    for a drag from a real pointer (`event.isTrusted`). A drag the tour sends
    has no pointer the browser knows, and capturing it would fail; nothing a
    person does by hand changes. This was the cost of "the tour drags",
    named to the owner before it was built.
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
    after a reload and in a second browser; Escape on the offer; Start, the
    first step's callout with no Pause and no step taken by itself, then
    every step's text in order as a screen reader hears it, the demo
    project's mark from the real drag, the review, the edge dragged over the
    extension and the approval as the steps leave them, and Finish, after
    which the demo project is gone and focus is on the projects heading; no
    claim for the demo letter, no request but the check-in, the tour's call
    with its body and the letter, and no model; Leave and Escape part way,
    the demo gone with no notice; a demo left by a closed tab deleted at the
    next start; the menu's "Take the tour" and its cross, the button gone
    after a reload; and by keyboard, Leave and Next, focus kept on Next from
    step to step, Escape, and the pointer with less motion.
*   **The server** gets unit tests beside its code for the table, the
    check-in's field and the route, including a refused `Origin` and a
    `hidden` that stays hidden.

## 10. Decisions

| # | Point | Choice | Decided by |
|---|---|---|---|
| W1 | The kind | A tour of about two minutes, offered at the start; declined, it does not start | owner, 2026-12-19 |
| W2 | What it runs on | A program-made demo letter in a demo project, deleted at the end | owner, 2026-12-19 |
| W3 | The story | What a project is; a hand mark and the marks panel; Auto with a country picked, its review with unticking and an edge; Redact and Pseudonymise; Approve and Download | owner, 2026-12-19 |
| W4 | How it is shown | Autoplay: the tour does each step; a caption at the pointer; Pause, Next and Leave in a pill (option A). Revised by W14 to W17 | owner, 2026-12-19 |
| W5 | Back | None | owner, 2026-12-19 |
| W6 | The model | Patterns only, with one caption that the model detects more | owner, 2026-12-19 |
| W7 | A settings step | Pick a country in the patterns popover | owner, 2026-12-19 |
| W8 | Where "seen" is kept | On the server, against the account | owner, 2026-12-19 |
| W9 | Leaving part way | No notice | owner, 2026-12-19 |
| W10 | Finding it again | The account menu, as an outlined button that a cross hides for good; the menu redesigned (option A) | owner, 2026-12-19 |
| W11 | The allowance | The demo never counts | owner, 2026-12-19 |
| W12 | The captions | Replaced by W18 | proposed with this document; agreed by the owner, 2026-12-19 |
| W13 | The database | A column appended to the migrations; no reset of the live database | proposed with this document; agreed by the owner, 2026-12-19 |
| W14 | Where the text sits | A still callout beside what the step lights, the rest dimmed (render 1 of 4) | owner, 2026-12-20 |
| W15 | The selection | The tour drags the name, and the edge, with the mouse (render 2 of 3) | owner, 2026-12-20 |
| W16 | The pace | Only Next moves on; no Pause, no Back (render 1 of 3) | owner, 2026-12-20 |
| W17 | The length | 10 steps in place of 17 | owner, 2026-12-20 |
| W18 | The words | As in section 3, worded step by step | owner, 2026-12-20 |

## 11. What the first build did, and why it changed

The first build (W4) played 17 steps by itself in about 1 minute 40
seconds: a pointer moved to each target with a short caption beside it, and
a pill at the bottom held Pause, Next and Leave. The name was selected with
arrow keys sent to the page, so the selection jumped a word at a time while
the pointer stood still. The owner tried it on 2026-12-20 and found: the text
moving with the pointer was hard to read; the selection did not look like a
mouse selection; Pause was beside the point, since people learn at their own
pace; and it was rushed. Other tools (Arcade and Storylane's still callouts
with click to advance, Appcues' tooltips, Figma's starter files) keep the
text still, let the person move on, and keep tours short; W14 to W18 follow
that.
