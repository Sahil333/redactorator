# A tour of the workbench for a first-time user

*   **Author:** Sahil Chaddha
*   **Status:** Decided and built. The owner chose the kind, the story, the
    layout and the account menu on 2026-12-19, from mockups, and revised how
    the tour is shown on 2026-12-20, from renders (section 11). On 2026-12-27
    they chose a new story for the phased workbench
    ([phased-workbench.md](./phased-workbench.md), section 11 and slice 9),
    from three played in its prototype, and this document describes the tour
    as it is since then.
*   **Date:** 2026-12-19, revised 2026-12-20 and 2026-12-27

The owner's feedback of 2026-12-19, in their words: "A walk through the
workbench experience for the first time user."

## 1. What a first-time user met before the tour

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
    open project or the sign-in dialog. A visitor, who has not signed in, is offered
    it once per browser and has the tour button too
    ([try-before-sign-in.md](./try-before-sign-in.md), section 7).
*   **The tour does each step in the real app,** on a demo project. Each step
    lights what it is about, a control, a panel or words on the page, and
    the document's phase in the band, with the rest of the window dimmed; so too
    what it is about to press. Its text stands still in a callout beside it,
    with an arrow to it. When the step clicks or drags, a pointer shows doing
    it: it glides there from the callout, stands a moment, a ring opens where
    it presses, and what that did shows for a
    moment before the pointer
    goes on. The workbench takes no
    clicks or keys while the tour runs.
*   **Each step repeats until Next** (owner, 2026-12-27: "while reading the
    text, the animation is already done"). A pass ends finished and rests for
    3 seconds; then the step is put back quietly and shows again. The text
    never moves, and the light covers only what is there: it takes in the type
    picker while that is open, and no longer. A step that only lights something
    doesn't repeat.
*   **The callout's controls:** the step ("4 of 9"), Leave, Next, and Pause after it.
    Pause stops the motion where it is, and becomes Play. Next cuts the waits
    short and lets the pass run to its end, so a step is always left
    finished; it works while paused, and the next step plays. There is no
    Back: an approval cannot be undone. The last tile, after step 9, has
    Finish alone.
*   **Leaving.** Leave, or Escape, ends the tour at any step. The demo
    project is deleted and the projects page shows. No notice is shown.
*   **The end.** After the last step the callout stands in the middle of the
    window, the finished document undimmed behind it, with Finish in place of
    Next. Finish deletes the demo project and shows the projects page.
*   **Taking it again.** The account menu has a "Take the tour" button
    (section 6). It starts the same tour from its first step; an open project
    is saved and closed first.

## 3. The story, step by step

About 1 minute 30 seconds with one pass of each step, which takes from 4 to
15 seconds. "Lights" is what the
step lights beside the phase; "Text" is what the callout says, as in the
prototype the owner called final; "Does" is one pass; "Put back" is how it is
readied to show again.

| # | Lights | Text | Does | Put back |
|---|---|---|---|---|
| 1 | the list of documents | A project keeps documents that belong together, like this letter and its invoice. | nothing; the demo project is made before it shows | – |
| 2 | the top bar and the band | Each document starts at Auto, which automatically finds sensitive data. Choose the Auto settings that suit you, then Run Auto. | opens Auto settings, ticks United Kingdom, presses Save for this project, then Run Auto | both documents as they were when the demo was made: at Auto, nothing found, the project's choices as shipped |
| 3 | the firm's email and phone in the list | Now you review. Untick what should stay, like the firm's own email and phone. | unticks them | Undo, twice |
| 4 | the client's name on the letter, and the type picker once it opens | Auto missed a name? Drag across it, then choose what it is. | drags the mouse across "Amara Okafor", then picks Person | Undo |
| 5 | the line of boxes and the client's phone number on the letter, their rows, and the menu, pill and card the merge opens | Edit what Auto found. Join an address split across boxes with Merge with… in its ⋯ menu. Drag an edge to hide more, or less. | Merge with… in the street's row, clicks the town and the postcode on the page, then Merge… and Concatenate merge; then selects the phone number and drags its end edge over "ext. 214" | Undo, twice |
| 6 | the Redact and Pseudonymise switch and the eye | See the result: blacked out, or swapped for stand-ins like PERSON_1. | presses the eye, then Pseudonymise | the eye and the switch; so too on Next |
| 7 | Approve | Approve when it looks right. This version is kept as it is. | presses Approve, waits for the file, and rests on the dialog's Approve | Cancel. Next presses the dialog's Approve |
| 8 | the list of values | The invoice has the same name and address. After Auto, it asks if you want them hidden there too. | opens the invoice, presses Run Auto, then Hide all | Undo, and only Hide all shows again |
| 9 | Download, and New version | Download the cleaned letter. To change it later, start a new version. | goes back to the letter; Download is not pressed, so no file is saved | – |

After step 9: "That's it. The demo is deleted when you finish. Take the tour
again from your account menu.", with Finish. To a visitor it says "from the menu."

*   **Left to be found:** Skip, a tick for one place, "Only this",
    rows that split, the other ways to merge, the cross on the
    page, find and Mark all, the Auto queue, Restore, the Stand-ins tab, Draw
    box and Settings.
*   **The merge** is a Concatenate merge, so that "Town" and "Postcode" stay
    readable.

## 4. The demo project

*   **Two files,** each one page, made by `tests/oracle/make_fixtures.py`, as
    the test fixtures are. They ship with the app as built files, so the
    service worker keeps them and the tour works offline. They are fetched
    from the app's own origin, as the fonts are; no new outbound request.
    *   **The letter,** a fictional engagement letter from a firm: a line of
        boxes for the client's street, town and postcode; their name and
        email; their phone, with an extension that Auto leaves out; the firm's own email and phone, which step 3 unticks; and a
        UK National Insurance number, which only the United Kingdom's
        patterns find.
    *   **The invoice,** to the same client: the name twice, the address
        once and the client's email once. The address is written as the merged
        value reads, with no commas, so that the app asks about it. It has
        none of the firm's email or phone, which Auto would tick again there.
*   **Its addresses are found by a model of its own** (section 8). It finds
    neither the name in the letter, which step 4 marks, nor the address in
    the invoice, which step 8 is asked about.
*   **What Auto looks for in it** is what we ship, whatever the user's own
    settings say, saved in the demo project alone.
*   **It never counts** against a free account's allowance (owner,
    2026-12-19). While the tour adds the files, the allowance the app gives
    the engine grants their ids with no claim to the server.
*   **Its name** is "Demo project". It is made in the account's projects
    folder like any project. The user's settings and other projects are not
    touched, and its choices, approval and stand-ins die with it.
*   **It is deleted** at Finish, Leave, a failed step and the browser's Back,
    which leaves the tour before a step can act on another project. While the tour
    runs, its id is kept in this browser's localStorage
    (`tour-demo/<account id>`); a demo left behind by a closed tab, a crash or
    a sign-out in another tab is deleted the next time the app starts for
    that account, and the key with it. Its address opens nothing, so a reload
    during the tour shows the projects page.
*   **Started again** while a demo just left is still being made, the tour
    waits until that one is gone, so neither is counted.
*   **A step that fails,** such as a demo file that can't be read or a run the
    engine refuses, ends the tour: the demo is deleted, the projects page
    shows, and the notification area says "The tour stopped. You can take it
    again from your account menu.", or "from the menu." to a visitor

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

**A visitor's answer** is kept in this browser (localStorage, `visitor-tour`)
and sent nowhere. The first account whose app opens there gets it, with the call
above, if its own is `new`; it is forgotten in either case.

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
*   **The theme,** then since 2027-01-02 "Allow anonymous usage data"
    ([try-before-sign-in.md](./try-before-sign-in.md), section 6).
*   **A line,** then the items with icons: "Manage plan" or "Upgrade" where
    they show today, and "Sign out".

## 7. Access

*   **Keyboard.** The offer is a modal dialog, the app's `AskDialog`, with No
    thanks focused as every question of the app focuses the answer that
    declines; Escape is No thanks. When the tour starts, focus goes to Next
    in the callout and stays on it from step to step; Tab moves between
    Leave, Next and Pause only, and Escape leaves. When the tour ends, focus
    goes to the projects page's heading.
*   **Screen readers.** Each step's text is said once, however often the step
    repeats, in a live region with its step: "Step 3 of 9: Now you review.
    Untick what should stay, like the firm's own email and phone." Pause and
    Play say "Paused." and "Playing.". The workbench under the tour is
    `inert`, so it is not read. As the approval's dialog opens in step 7,
    focus leaves the callout's button and comes back to it at once, so a
    screen reader may name it again.
*   **Pause** (WCAG 2.2.2): a step moves by itself for more than 5 seconds
    beside the text to read.
*   **Reduced motion.** Each step plays once, then stays still, and Pause goes
    with the last motion. The pointer jumps from place to place with no
    glide; a drag still shows its selection growing, a step at a time.
*   **Targets** are at least 24 pixels.

## 8. What changes underneath

*   **The engine: the demo's own model.** Only the AI model finds addresses, and a first-time user has
    not downloaded it. So `library.projects.create(files, demo?)` takes, for the tour alone, the demo's
    pages, each known by its title, with the values on it: each its text, the label it follows, and its kind. The Session it opens gets a
    model client that answers from that list (`engine/core/detect-client/demoModel.ts`) in place of the
    one that starts the model worker, and for that Session the model counts as ready. A run then goes as
    any run does: the patterns, then the model stage, its hits stored and resolved as the model's are.
    *   **It can't reach another project.** The list is an argument of the call that makes the project, and
        lives in the one Session that call opens. Nothing of it is stored. The demo project itself, opened
        again after a closed tab, has the real model like any other. And this one answers for the demo's own
        pages alone: on any other document it fails as a missing model does, and never says it was read.
    *   **It starts no download.** The model's state in the engine stays as it is, so Settings and other
        projects say what is true; and the demo project's own choice of the model never starts the
        download that an earlier agreement allows.
    *   **`patternsOnly` goes** from `detection.run`. The tour was the only one to use it: it now presses
        the app's own Run Auto.
*   **The tour** (`app/Tour.tsx`, `app/tourSteps.ts`, and `useTour` in
    `app/App.tsx`): the offer, the callout, the light, the pointer, and the
    script of section 3. Each step names what it lights by a `data-tour`
    attribute on the control or region, or by a place on the demo letter, and
    acts as a user would, through the controls themselves: clicks, and real
    drags of the mouse, as pointer events sent to the page. Each step says
    how it is put back (`back`), what it shows again when that is not all of
    it (`again`), and what Next still does (`finish`). Putting a step back
    uses the engine's own Undo, but in step 2, so a repeat never adds to the undo history.
    The step in view is the player's own state, never the engine's root state.
*   **No press reaches the app.** The callout is in a modal dialog over the
    whole window, which goes back over the approval's dialog as that opens. A
    press anywhere closes a card or menu that is an `auto` popover, so the
    tour makes the ones it opens `manual`. The pointer has a layer of its own
    above both. The dimmed page with its lit cut-outs lies under them, so a
    popover or dialog a step opens is never dimmed.
*   **Step 2 starts over** by removing the demo's two documents and adding
    them again (`App.tsx:useTour`, `resetDemo`), since Undo stops at the start
    of a run. They come back under their old ids and in their order, with no
    claim and no second read of the files. A still copy of the workbench stands
    over it for that third of a second, so it is seen as one change.
*   **Presses the tour makes** (`app/useTextSelection.ts`,
    `app/usePointerMarking.ts`, `app/EdgeHandles.tsx`): the page and the edge
    handles capture the pointer only for a press from a real pointer (`event.isTrusted`). One the tour sends has no
    pointer the browser knows, and capturing it would fail; nothing a person
    does by hand changes.
*   **A control that is off for a moment,** as Approve is while a file is
    made, is waited for before the tour presses it.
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
    after a reload and in a second browser; Escape on the offer; every step's
    text in order as a screen reader hears it and what the step did; no claim
    for the demo's files, no request but the check-in, the tour's call with
    its body and the two files, and no model; each step put back and shown
    again twice, at 1440 and 1280 pixels, the callout still, inside the
    window and clear of what the step lights and opens; Next pressed at
    several moments of the first pass, of the rest and of a repeat, with the
    demo finished alike; Leave and Escape at several moments, with every file
    the browser keeps unchanged after, and the user's own copy of the letter
    then asking for the real model; Back into the user's own project, a
    reload, and a start while the demo just left is still being made; a demo file that can't be read; a demo
    left by a closed tab or a sign-out elsewhere; Pause and Play; the
    keyboard, and less motion; the menu's "Take the tour" and its cross; and
    the tour with the network off.
*   **The server** gets unit tests beside its code for the table, the
    check-in's field and the route, including a refused `Origin` and a
    `hidden` that stays hidden.

## 10. Decisions

| # | Point | Choice | Decided by |
|---|---|---|---|
| W1 | The kind | A tour of about two minutes, offered at the start; declined, it does not start | owner, 2026-12-19 |
| W2 | What it runs on | A program-made demo letter in a demo project, deleted at the end | owner, 2026-12-19 |
| W3 | The story; replaced by W19 | What a project is; a hand mark and the marks panel; Auto with a country picked, its review with unticking and an edge; Redact and Pseudonymise; Approve and Download | owner, 2026-12-19 |
| W4 | How it is shown | Autoplay: the tour does each step; a caption at the pointer; Pause, Next and Leave in a pill (option A). Revised by W14 to W17 | owner, 2026-12-19 |
| W5 | Back | None | owner, 2026-12-19 |
| W6 | The model | Patterns only, with one caption that the model detects more. Replaced by W24: no download still, and no question about it | owner, 2026-12-19 |
| W7 | A settings step; part of step 2 since W19 | Pick a country in the patterns popover | owner, 2026-12-19 |
| W8 | Where "seen" is kept | On the server, against the account | owner, 2026-12-19 |
| W9 | Leaving part way | No notice | owner, 2026-12-19 |
| W10 | Finding it again | The account menu, as an outlined button that a cross hides for good; the menu redesigned (option A) | owner, 2026-12-19 |
| W11 | The allowance | The demo never counts | owner, 2026-12-19 |
| W12 | The captions | Replaced by W18 | proposed with this document; agreed by the owner, 2026-12-19 |
| W13 | The database | A column appended to the migrations; no reset of the live database | proposed with this document; agreed by the owner, 2026-12-19 |
| W14 | Where the text sits | A still callout beside what the step lights, the rest dimmed (render 1 of 4) | owner, 2026-12-20 |
| W15 | The selection | The tour drags the name, and the edge, with the mouse (render 2 of 3) | owner, 2026-12-20 |
| W16 | The pace | Only Next moves on; no Pause, no Back (render 1 of 3). Pause came back with W21 | owner, 2026-12-20 |
| W17 | The length | 10 steps in place of 17; 9 since W19 | owner, 2026-12-20 |
| W18 | The words | Worded step by step; replaced by W19 | owner, 2026-12-20 |
| W19 | The story and its words | Story C of the prototype: by phase, with a letter and its invoice, nine steps, worded as in section 3 | owner, 2026-12-27 |
| W20 | Repeating | Each step repeats until Next | owner, 2026-12-27 |
| W21 | Pause | A pause button in the callout | owner, 2026-12-27 |
| W22 | A merge | An address split across the boxes of a form, merged | owner, 2026-12-27 |
| W23 | Run Auto on a repeat | Step 2 starts over whole, with nothing found, and runs Auto again. First built with the found values staying; the owner: "not truly replay" | owner, 2026-12-27 |
| W24 | The address findings | They come with the demo, from a model of its own (section 8) | the planning session, 2026-12-27, for the owner to object to |
| W25 | Step 2 and the model | The words stay: they do not say that names and addresses need the AI model | owner, 2026-12-27 |
| W26 | Pause's place | After Next | owner, 2026-12-27 |
| W27 | The light | Only on what is there; it no longer stays on the closed type picker | owner, 2026-12-27 |
| W28 | The pace | Slower, with each press plain to see: it was "too fast paced and where/when the click happens is also not clear", then, slowed by about two times, "too slow now"; set between the two | owner, 2026-12-27 |
| W29 | Step 5 | About editing what was found: a merge, then an edge, in one step. Its words are a draft for the owner to word | owner, 2026-12-27 |
| W30 | The callout's buttons | Next in the blue of the app's other main buttons; Finish alone on the last tile | owner, 2026-12-27 |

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

On 2026-12-27 the workbench had three phases and a gate the tour did not
show. The owner chose W19 to W22 from the played prototype. Trying the build the
same day, they had step 2 start over whole, Pause moved after Next, and the
light leave what has closed (W23, W26, W27).
