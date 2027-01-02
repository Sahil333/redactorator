# Visitors: use the app before signing in

*   **Author:** Sahil Chaddha
*   **Status:** Proposed; reviewed five times on 2027-01-01 and rewritten. Two more reviews of the rewritten sign-in and move, the same day, are worked in.
*   **Date:** 2027-01-01

--------------------------------------------------------------------------------

## Overview

LocalGuard AI (the repo's Redactorator) is a browser app that removes or
replaces personal data in documents, which a user groups into projects. No
document leaves the browser. Today the app shows nothing until a person signs
in with Google or an emailed code.

This design lets a person use the app first. Without signing in, they can add
up to 3 documents, clean them and download the results. The app offers sign-in
after the first download, which they can refuse, and requires it for the 4th
document. When they sign in, the app asks whether to move their projects into
the account or delete them.

The app also starts to count a few steps, such as "first document added", once
per browser and with no identifier, so that the owner can see whether visitors
get anywhere.

**Words of this design:**

*   A **visitor** is a person using the app in a browser where nobody has
    signed in.
*   **Chrome's private storage** is the file storage Chrome keeps for one site
    (`navigator.storage.getDirectory`). It is where projects live until a
    person picks a folder on the computer.
*   The **visitor folder**, `visitor/`, holds a visitor's projects there. An
    **account folder**, `acct-…/`, named by the account's id, holds an
    account's.
*   A **step count** is one message from the app that a step happened for the
    first time in this browser.

**Words of the app**, described in full in `docs/PRD.md` and
`docs/designs/accounts-and-offline.md`:

*   **Auto** finds personal data by itself. A **mark** says that something is to
    be hidden. **Approving** a document makes its cleaned file final.
*   A **stand-in**, such as `PERSON_1`, replaces a name. **Restoring** puts the
    real names back into a reply that used the stand-ins. Restored results are
    shown in the app and saved nowhere unless the person downloads them.
*   A **document id** is a random id the app gives a document when it is added.
    When a removed file is added to the same project again, the app compares it
    with the removed ones inside the browser and gives it its old id. Nothing
    worked out from the file leaves the browser.
*   The **engine** does the work on documents. The **gate** is the part of the
    app that decides, before anything else shows, between the app and a page
    such as the sign-in page.
*   At the **check-in**, when the app opens and each hour, the app asks the
    server which account is signed in. The answer comes with a **record** the
    app keeps, so that it can open with no connection.
*   **Payment is off** on today's live server: every account is unlimited. Once
    payment is on, a free account may add 10 documents ever, and an account
    whose paid time has ended is **lapsed** and sees only a page asking it to
    pay (`docs/designs/sign-up-only.md`).

## The Problem

**A person must give an address before they see anything.** The sign-in page
comes before the first document. Someone with a client's file has to trust the
product before they can test what it promises.

**The main promise cannot be checked first.** The product says files never
leave the browser. A visitor could confirm that by watching the browser's
Network tab, but only after they have signed in.

**The evidence is thin, and this design does not claim more than it shows.**
After a post that brought people to the website, few who opened the app went on
to make an account. The numbers were small, and the server's log shows that
some of the sign-ins counted as started were automated scanners. Sign-in may be
what stops people, but the numbers do not prove it. The change rests on the
owner's judgement.

**Nothing today could tell us what a visitor does.** The server counts opening
the app from the website, starting to sign in, and accounts. A visitor who
cleans a document and leaves would show only as an opening.

**What this reverses.** Goal G1 of the accounts design, "A visitor who is not
signed in cannot open or mark a document", and its alternatives A4 (a trial
before sign-up) and A7 (sign-in at the first counted act), which were rejected
there. The owner reversed them on 2027-01-01. Counting a document at its
download (A10) stays rejected.

## Goals

*   **V1. Three documents without an account.** A visitor can add, mark, run
    Auto on, approve, download and restore up to 3 documents. The limit is 3
    ever per browser.
*   **V2. Sign-in is offered once and required once.** The app offers sign-in
    after the first download is saved or the first cleaned text is copied,
    whichever comes first, once per browser, and the visitor can refuse. The
    4th document needs it, and the message says so without mentioning payment.
    A "Sign in" button is there at any time.
*   **V3. Signing in loses no saved work.** In the tab that signs in, the open
    project is saved first, and the app asks before restored results are lost.
    A sign-in that is cancelled, refused or given up leads back to the
    visitor's project.
*   **V4. The person decides where the visitor's projects go.** After sign-in
    the app names the projects and the account, and offers to move them or
    delete them. Moved projects are in the account's list. Nothing is deleted
    without a press on the delete button, and after it nothing of them is left.
*   **V5. Moving cannot go wrong half way.** At sign-in no project is copied.
*   **V6. A browser where someone has signed in is not a visitor's.** After
    "Sign out", or once a session has ended, the browser shows the sign-in
    page.
*   **V7. A few steps are counted, with nothing about who.** Each is sent at
    most once per browser, when it happens, and only from a browser a visitor
    used. The last one is sent as such a person signs in. The message holds the
    step's name from a fixed list and nothing else: no cookie, identifier,
    document id or document content. A switch in the app turns them off.
*   **V8. The website and privacy page are true on release day.**
*   **V9. A browser that cannot save is told before any work is done.** On a
    phone, or in any browser without Chrome's save dialog, the app says to open
    it in Chrome on a computer.

## Non-Goals

*   **Identifying visitors.** Clearing the browser's site data, or using a
    private window, gives a fresh 3 documents. Stopping that needs a device
    fingerprint or a network address, which the product promises not to use.
*   **Following one person through the steps.** The counts are totals. They
    cannot show a return visit or one person's path.
*   **A projects folder or offline opening for visitors.** Visitors' projects
    stay in Chrome's private storage. Choosing a folder on the computer, and
    opening the app with no connection, need an account.
*   **Keeping the 4th document across sign-in.** The person adds it again. After
    sign-in the app says nothing about it.
*   **Projects from another browser.** An account's projects live in the
    browser they were made in, as today. Signing in does not bring them.
*   **Counting visitor documents towards the 10 now.** Nothing is counted
    while payment is off. Section 9 holds the note for the payment release.
*   **Mending the copy of projects into a folder on the computer.** Choosing a
    folder, or importing, can today leave a broken or doubled project if the
    tab closes at a bad moment. That is a separate piece of work.
*   **Emailed codes that land in spam**, also separate.
*   **A pass mark for the change.** The owner keeps it, outside this document.

## Open Questions

*   **The public wording of section 10** needs the owner's approval before it is
    merged.
*   **Back from Google: settled.** Tried by hand in Chrome 158 on 2027-01-01,
    before slice T3 was built, with the trip to payment, which holds an open
    project as the trip to Google will. Back brought the same page back as it
    was left (`pageshow` with `persisted`): the project drawn, and not
    answering. A reload then opened the project again and it worked. So the page
    reloads itself, as section 4 says.

## Critical User Journeys (CUJs)

### CUJ 1: A visitor cleans a document

*   **Given**: Chrome on a computer, a browser where nobody has signed in.
*   **When**: a person opens the app, adds a PDF, runs Auto, approves and
    downloads the cleaned file.
*   **Then**: no sign-in page shows. The projects page says "You can add 3
    documents without signing in", then "You can add 2 more documents". Once the file is saved, the
    app offers sign-in. "Not now" closes the offer, which never shows again in
    this browser.

### CUJ 2: The 4th document

*   **Given**: a visitor who has added 3 documents.
*   **When**: they drop another.
*   **Then**: it is not added. A message says "You can add 3 documents without
    signing in", with a "Sign in" button. Their 3 documents work as before.

### CUJ 3: Signing in with an emailed code, and moving the projects

*   **Given**: a visitor with the project "Client A" open.
*   **When**: they press "Sign in", type a wrong code, then the right one, and
    press "Move to my account" on the page that follows.
*   **Then**: after the wrong code the dialog says so and "Client A" is still
    open behind it. After "Move", the account opens at once with "Client A"
    open and the visitor's other projects in the list.

### CUJ 4: Signing in with Google, and turning back

*   **Given**: a visitor with a project open.
*   **When**: they choose Google, then press the browser's Back button, or
    Google's answer fails.
*   **Then**: their project was saved before the page was left. They are back
    in the visitor's app and can work on it. After a failure, the sign-in
    dialog is open and says why.

### CUJ 5: Somebody else's projects

*   **Given**: a shared computer. A worked as a visitor and left. B signs in.
*   **When**: the page names A's projects.
*   **Then**: B can move them, delete them, or sign out. Deleted, no file of
    A's is left in the browser, and B's account opens. If B closes the page or
    signs out, nothing changes, and the question shows the next time the app
    opens with an account signed in.

### CUJ 6: Later, a folder on the computer

*   **Given**: an account that took over a visitor's "Client A", and a folder on
    the computer that already holds another "Client A" of the same account.
*   **When**: the person chooses that folder for their projects.
*   **Then**: the projects move into it, and the list shows "Client A" and
    "Client A (2)".

### CUJ 7: After signing out

*   **Given**: a browser where someone has signed in.
*   **When**: they sign out, or their session ends, and the app is opened.
*   **Then**: the sign-in page shows, with no way on as a visitor.

### CUJ 8: Counts turned off

*   **Given**: a visitor.
*   **When**: they turn off "Allow anonymous usage data", add a document, sign in and
    move their projects.
*   **Then**: no step count is sent after the switch was turned off.

### CUJ 9: A phone

*   **Given**: a phone, or a browser without Chrome's save dialog.
*   **When**: the app is opened.
*   **Then**: a page says "Open LocalGuard AI in Chrome on a computer". No file
    can be added.

## Technical Plan (Architecture)

### 1. The pieces

```text
 the page opens
      |
 can this browser save? --no--> "Open LocalGuard AI in Chrome..."    (sec. 8)
      | yes
 check in with the server (as today)
      |
      +-- an account ---> visitor projects with no owner? --no--> its app
      |                         | yes
      |                   the move page: move / delete / sign out    (sec. 5)
      |
      +-- signed out, or no answer
                |
          has anyone signed in on this browser?                      (sec. 2)
                |                    |
               yes                   no
          today's pages        the visitor's app
                                     |
                        first download: offer            \
                        "Sign in" in the 4th document's   > the dialog (sec. 4)
                        message, and in the header       /
```

The server gains one route, for the step counts (section 6). Accounts,
sessions, the record and the call that counts a free account's documents do
not change.

### 2. Telling a visitor from someone who signed out

**The evidence is a folder.** The first time an account's app starts in a
browser, it makes the account's folder in Chrome's private storage
(`app/useProjectsFolder.ts:inBrowser`). Signing out does not remove it. So the
rule is: if that storage holds a folder whose name has the shape of an account
id, someone has signed in here.

*   It holds for people who signed in before this release, with nothing to
    migrate.
*   It goes when site data is cleared, which the owner accepted.
*   The kept record cannot serve: signing out deletes it, and so does a lapsed
    plan (`app/account/useAccount.ts`).
*   From this release the folder is made as soon as a check-in answers with an
    account, before the move page and also for a lapsed account. So what the
    person answers, or whether they answer, changes nothing here.
*   A `visitor.json` that names an owner (section 5) counts as evidence too, in
    case the account's folder could not be made.

If the storage cannot be read as the app opens, the app takes the browser for
one where someone has signed in, and shows the sign-in page.

**What the gate shows.** The entries in bold are new.

| Check-in | Nobody has signed in here | Someone has |
| --- | --- | --- |
| An account | the move page if there are visitor projects, then the app | the same |
| Signed out | **the visitor's app** | the sign-in page |
| No answer | **the visitor's app** | today's rules: the kept record, or the offline or server page |
| This copy is too old | the update page | the update page |
| Back from Google with `?refused=` | **the visitor's app, with the sign-in dialog open and the reason in it** | the sign-in page with the reason |

*   Nothing shows until the storage has been read, which is one look at a list
    of folders. Today the page for `?refused=` shows before that.
*   "No answer" means that the page loaded and our server did not answer. With
    no connection at all a visitor's browser cannot load the page, since it
    keeps no copy of the app.
*   **A visitor's app that is running** at a later check-in:
    *   the answer is an account, as after signing in on another tab: the app
        saves and closes the open project, and the gate goes on to that account,
        as it does today when another account signs in;
    *   the answer is "signed out": it stays open while nobody has signed in on
        this browser. If somebody has, it is saved and closed, and the sign-in
        page shows;
    *   there is no answer, or the storage cannot be read: it stays open.

### 3. The visitor in the app

**A visitor is its own kind of user, not an account with invented details.**
Today's `RunningAccount` needs an email and a record's end date. The app's
user becomes one of three:

```text
 User =
   | { state: "free",    id, email, goodUntil, ..., remaining }   as today
   | { state: "paid",    id, email, goodUntil, ... }              as today
   | { state: "visitor", id: "visitor", remaining }               new
```

The compiler then points out each place that reads an email or a date without
asking which kind it has. `id` names the folder the projects are kept in.

**What differs for a visitor:**

| Place | For a visitor |
| --- | --- |
| The round account button | A "Sign in" button, and beside it a menu with the theme and "Allow anonymous usage data". In an open project's narrow strip the button is round, with an arrow into a door |
| The card and link that choose a projects folder | Not shown |
| Importing a project | Works, and its documents count. One that does not fit is refused whole, as for a free account |
| The line beside "Choose files" | "You can add 3 documents without signing in", "You can add 2 more documents", then "You have added your 3 documents" with "Sign in" |
| Files past the limit | As many as fit are added. For the rest: "You can add 3 documents without signing in", with "Sign in" in place of "Upgrade" |
| The projects page, with or without projects | "Kept in this browser only. Nothing is uploaded. Anyone who uses this browser can open them." |
| The worker that keeps the app for offline use | Not installed, as today before sign-in |

**The limit.** The engine already asks the app before it adds or imports a
document, through `AllowancePort` (`engine/api/facade.ts`). A visitor gets its
own version of that port:

*   The browser keeps the ids of the documents a visitor has added. Keeping the
    ids, not a number, lets a removed file come back to its project for free.
*   `claim` reads the list, grants ids already in it, grants new ids until 3
    are held, and writes the list, all in one IndexedDB transaction. Two tabs
    cannot both take the last document.
*   No request goes to the server.
*   Removing a document gives nothing back.
*   The app never clears the list. An account on the same browser does not read
    it.
*   If the list cannot be read or written, nothing is added, and the message
    says "This browser couldn't keep count of your documents. Reload the page
    and try again." The number left is then shown as 3, not as 0.

### 4. Signing in from inside the app

**One dialog.** The sign-in card of today's page (`app/account/SignIn.tsx`) is
shown in a dialog over the visitor's app. It opens after the first download
saved or cleaned text copied, and from every "Sign in": in the limit's message,
beside "Choose files" and in the header. Its words are the same wherever it was
opened (the owner, 2027-01-02):

| When | Title and text | Closed by |
| --- | --- | --- |
| Opened by any of these | "Keep going with an account". "You can add 3 documents without signing in. Sign in to use the app freely during the beta." | "Not now" |
| A failed Google sign-in | Today's heading and text for that failure | "Not now" |

"Freely during the beta" stops being true once payment is on, so the payment
release changes it.

*   **The offer** shows after a cleaned file has been written where the person
    chose, or as soon as a cleaned text has been copied. Copying counts by the
    owner's decision of 2027-01-02: Copy is a pasted text's main button, and
    came after this design. Cancelling Chrome's save dialog does not count, nor
    does a copy that fails, nor saving or copying a restored result. The
    browser notes that the offer was shown before it shows it, so it shows once.
*   **The 4th document** opens no dialog by itself. Its message stays until it
    is dismissed, so the person can read it and go on with their 3.

**With a code**, nothing closes until the code is known to be right:

1.  The person types the code and presses "Sign in". If restored results are
    open, the app asks "Leave without your restored results?". "Cancel" goes
    back to the dialog.
2.  If files are still being made into a project, or a project imported, the
    app waits for that. Then the open project is saved and stays open
    (`session.flush()`). If it cannot be saved, the dialog closes, the project shows its save message, and no
    code is sent.
3.  The code goes to the server. A wrong or expired code is said in the dialog,
    as on today's page, with the project as it was.
4.  Once the code is accepted the app checks in, and the gate saves and closes
    the project and notes which one was open, as it does today before it shows
    another account. If the server does not answer that check-in, the dialog
    says "We can't reach our server", and its "Try again" only checks in, since
    the person is signed in already.

**With Google**, the page is left, so the app first runs the steps it already
has for leaving (`leaveFor` in `app/account/AccountGate.tsx`): the question
about restored results, then saving and closing the project, with its id noted
for this tab. It too waits first for a project being made. If the person goes
back on the question, the button can be pressed again. If the project cannot be
saved, the dialog closes and the project shows its message. Coming back without
signing in, the app opens that project again.

Chrome may bring back the page as it was left, with the closed project still
drawn and not answering. So when the browser says that it did so (`pageshow`
with `persisted`), the page reloads itself.

**Other tabs** notice the sign-in at their next check-in, within the hour or
when the browser comes back online, as today. Until then a second visitor tab
goes on as a visitor, in the same folder and under the same limit of 3, and the
visitor folder can be neither moved nor deleted (section 5). When it does
notice, restored results open in it are lost without a question, as they are
today when a session changes.

### 5. Moving the projects

**No project is copied at sign-in.** A visitor exists only in a browser where
nobody has signed in. So the account that signs in there has no projects in
that browser, and there is nothing to merge with. The account takes over the
visitor folder as it is.

```text
  Chrome's private storage for the site

  before                          after "Move to my account"
  visitor/        <- visitor      visitor/        <- now acct-k3v9's projects
  models/                         visitor.json    <- { version: 1, owner: "acct-k3v9..." }
                                  acct-k3v9.../   <- empty; says someone signed in
                                  models/
```

**The owner.** `visitor.json` beside the folder names the account that owns it.
It is kept there, and not in IndexedDB, so that it lasts exactly as long as the
projects do.

*   One function decides where an account's projects are in Chrome's private
    storage (`app/useProjectsFolder.ts:inBrowser`). For the owner it now gives
    `visitor/`, and for anybody else the account's own folder, as today.
*   **An empty `visitor.json`** counts as none. The browser makes a file before
    it writes it, so a tab closed at that moment leaves one, and nothing has been
    moved or deleted by then.
*   **One that is there but cannot be read**, or has a version this release does
    not know, closes `visitor/` only. Nobody is asked about it and nothing is
    read from it, so it is never shown to the wrong person. Each account opens
    its own folder, or its folder on the computer, and is told "Projects made in
    this browser before you signed in can't be read."
*   **The owner's own folder may hold projects too.** This happens when the app
    went back to the release before for a while, or when the account had opened
    with nothing to move and a second visitor tab then made a project. So
    wherever the app gathers an account's projects, it takes them from both: as
    it starts, when a folder on the computer is chosen, and when that folder is
    opened again. It uses the move it has today for this (`adoptFrom`), which
    now takes a list. The visitor folder's settings are kept where the two
    differ.

**No visitor tab while the folder changes hands.** A visitor's app holds a
shared Web Lock for as long as it runs, and until a project it is making is
done. "Move" and "Delete" both need that lock to themselves. So no tab goes on
as a visitor in a folder that has become an account's, and no file being added
is deleted unseen. A visitor's app takes the lock before it looks whether
someone has signed in.

**The move page.** The owner chose a page of its own, before the account's app
opens, over a question on the projects page (2027-01-01). It shows when the
check-in answers with an account that is not lapsed, `visitor/` lists a
project other than the tour's demo, and there is no owner.

```text
  +-----------------------------------------------------+
  |  Move these projects to your account?               |
  |  They were made here without an account. You are    |
  |  signed in as priya@example.com.                    |
  |                                                     |
  |    Client A          2 documents                    |
  |    Unnamed (1)       1 document                     |
  |                                                     |
  |  Sign out      [ Delete them ] [ Move to my account]|
  +-----------------------------------------------------+
```

*   **Move to my account** writes the owner and opens the account's app. The
    visitor's settings and custom mark types come along, being in the folder.
    The project that was open opens again.
*   **Delete them** is red and deletes at once, with no second question, since
    the page itself lists what will go. The owner took out a line that said the
    deletion is for good (2027-01-01).
*   **Sign out** is for a person who signed in to the wrong account, or who does
    not want to decide about somebody else's projects. It changes nothing in
    the folder.
*   **Closing or reloading the page** answers nothing. The question shows the
    next time the app opens with an account signed in.
*   **While the app is open as a visitor in another tab**, both buttons say
    "LocalGuard AI is open in another tab. Close it there first.", with "Try
    again" and "Sign out". Nothing has changed. "Try again" gives the same answer
    again. A move that cannot be written says "These projects could not be moved."
    in the same way.
*   A project that cannot be read is listed as "A project that can't be read".

**Deleting.**

1.  Write `deleting` to `visitor.json`.
2.  Remove `visitor/` whole. That includes folders with no project record, which
    a tab closed while adding a file leaves behind with the original in them,
    and the visitor's settings.
3.  Remove `visitor.json`.

If the tab closes half way, the next start of the app, for anybody, goes on from
step 2 before it looks for projects. Nothing can have been added meanwhile,
since no browser where someone has signed in runs a visitor's app, and a
`visitor.json` that says anything counts as someone having signed in. If something
cannot be removed, the page says "Some files could not be deleted.", and its
"Try again" goes on from step 2 too.

**With no visitor projects listed**, the page does not show. The visitor's
settings are removed, since custom mark types can hold words the visitor typed
and nobody was asked about them. If a visitor's app is open in another tab, they
are left for the next time. The account opens in its own folder.

**Two tabs on the page.** An answer is given under the lock above. Inside it the
app looks again at the owner and the list, and only then writes. If another tab
has answered, this one opens the account. If the list has changed, it shows the
new list with "The list has changed. Choose again."

**If something fails** before the page can show, such as the folder not being
readable, the account's app opens all the same, and the question comes back the
next time. A fault in a visitor's folder never keeps a person out of their own
account.

**Names.** At sign-in none can clash. They can later, when the account chooses
a folder on the computer that already holds projects. The move that runs then
gives a new name only to a project whose **id** is already there
(`engine/core/stored/projects.ts:copyProjectInto`). It now also gives one when
another project has the same **name**, ignoring case: "Client A" becomes
"Client A (2)", and a name the app made, such as "Unnamed (1)", becomes the
next free "Unnamed (n)". The names of the projects still to move count as taken,
so that none of those has to change too.

### 6. Counting steps

**The steps.** Each is sent at most once per browser, when it happens.

| Step | When |
| --- | --- |
| `visitor-opened` | the visitor's app shows |
| `visitor-added` | a visitor's first document is added |
| `visitor-downloaded` | a visitor gets their first cleaned result: a cleaned file is saved, or a cleaned text is copied, whichever comes first |
| `visitor-limit` | a document is refused because 3 are used |
| `visitor-signed-in` | a check-in answers with an account, in a browser where a visitor added a document |

`visitor-limit` is counted where the app receives a refusal and shows the
limit's message. It cannot be counted in the allowance: the engine refuses a
4th document by the number left, before it asks for a place
(`engine/core/intake.ts`).

`visitor-downloaded` keeps its name though a copy counts too (the owner,
2027-01-02). A copy that fails does not count, nor does a restored reply's.

**The call.** `POST /api/v1/steps` with the body `{ "step": "visitor-added" }`.

*   It is sent without cookies, so `visitor-signed-in` does not arrive with the
    account, and with no referrer.
*   The browser notes the step as sent before it sends it. A count that fails
    is lost, never repeated. Totals err low, not high.
*   Nothing waits for the answer, and no failure shows.
*   The tour's documents are not counted.

**The switch.** "Allow anonymous usage data" in the menu, on at first.
Its label follows the owner's feedback of 2027-01-02. It is kept apart from the
projects' settings, so a move cannot turn it back on, and it still holds as the
person signs in. `visitor-opened` goes out before a person can reach the switch,
and the privacy page says so.

*   **It covers all tracking inside the app**, now and later, by the owner's
    decision of 2027-01-02: anything added to study how the app is used is
    anonymous, and is not sent while the switch is off.
*   **The account's menu has the same switch**, under the theme (the owner,
    2027-01-02). It is one choice per browser, so what a visitor chose holds
    once they sign in. Nothing is sent for signed-in people today, so there it
    only settles what may be sent later.

**The server** takes a request only from the app's own origin and answers `403`
to any other. A body over 1 KB gets `413`. A body that is not exactly one field
with one of the five names gets `400`. Otherwise it adds one to the existing
table `funnel_days`, so the database does not change, and answers `204`. The
request log keeps its one line: time, method, path, status.

The five totals join `account stats` and the owners' panel
(`docs/designs/sales-funnel.md`).

**What the numbers mean.**

*   They count browsers, not people. Clearing site data counts again.
*   Anyone can send made-up steps with a script, and nothing stops it: the
    runbook keeps Cloudflare's limits off `/api/*`, and a limit of our own
    would need network addresses. The totals are for a rough view. A sudden
    jump is not to be believed.
*   `signed-up` may fall after this release without anything being wrong, since
    people no longer need an account to try the app.

### 7. The tour

The tour is a short guided run through the app on two demo documents. The owner
chose to offer it to visitors too (2027-01-01). It is built last, as its own
slice, and the owner then asked for it before the release.

*   It is offered on a visitor's first visit, as a new account is offered it
    today. The menu gains "Take the tour", with the cross that hides it. The offer
    waits while the sign-in dialog shows, so the two never show at once.
*   **The answer is kept in the browser**, with the three values an account
    has: not answered, answered, or the menu button hidden
    (`docs/designs/walkthrough.md`, section 5).
*   **After sign-in** the app gives that answer to the first account that opens,
    if the account has not answered, with the call it already has
    (`POST /api/v1/account/tour`). It forgets the answer in either case. An account
    that signs out on the move page has not opened, so the answer waits for the next.
*   **Its demo documents** use none of the 3 and are not counted as steps. A file
    saved or a text copied from the demo is no cleaned result of the visitor's: it
    brings no count and no offer.
*   **A demo project left by a closed tab** is not listed on the move page and
    is no reason to show it. "Move" hands its id over, and the account's app
    deletes it as it starts, as today. "Delete" removes it with the rest. **With no
    project but the demo**, the page does not show: the demo is deleted with the
    visitor's settings, under the same lock, and the account opens in its own
    folder. If a visitor's app is open in another tab, it is left for the next time.
*   **Signing in on another tab while the tour runs**: at its next check-in the
    tour's tab first waits for a demo being made, then closes it and gives way.
*   The two sentences that name the account menu say "the menu" to a visitor: the
    tour's closing words, and the notice that the tour stopped.

### 8. Browsers that cannot save

Before the check-in, the page looks for what the app cannot do without:
Chrome's save dialog (`showSaveFilePicker`) and its private storage
(`navigator.storage.getDirectory`). It also asks Chrome whether this is a phone
(`navigator.userAgentData.mobile`), since recent Chrome on Android may have the
dialog but not the room for the app. If either is missing, or it is a phone,
the page says so and offers "Copy the link".

This applies to everybody, signed in or not. Without the dialog a download
fails today for an account too.

### 9. What the payment release must do

Added to "When payment is switched on" in `docs/designs/sign-up-only.md`:

*   **Count the visitor's documents.** Once the person has pressed "Move",
    claim the ids the browser keeps with the existing call
    (`POST /api/v1/documents/claim`). Repeated ids are free on the server, so a
    retry is safe.
*   **Decide three things first.** The server counts no further than 10
    (`server/claim.ts`), so: are all projects kept when the visitor's 3 go past
    10? Which account gets the ids if several people sign in on one browser?
    Is it intended that someone who signed in during the beta has 10 left, and
    someone later has 7?

*   **Change the sign-in dialog's words**, "Sign in to use the app freely during the
    beta." (`app/account/SignInDialog.tsx`).

### 10. What leaves the browser, and what the public pages say

One request is added to the published list in
`docs/designs/accounts-and-offline.md`, section 12:

| Request | Carries |
| --- | --- |
| `POST /api/v1/steps` | The `Origin` header, and the body `{ step }`: one of five fixed names. No cookie |

The check-in also runs for visitors, with no cookie to carry.

**What the browser keeps for a visitor:**

| What | Where | Key | Goes |
| --- | --- | --- | --- |
| The projects and settings | Chrome's private storage | `visitor/` | with "Delete" |
| The owner, or a deletion under way | Chrome's private storage | `visitor.json` | with the deletion |
| The ids of the documents added | IndexedDB | `visitor-documents` | never |
| The steps sent | `localStorage` | `visitor-steps-sent` | never |
| The switch, when turned off | `localStorage` | `usage-data-off` | when turned on |
| That the offer was shown | `localStorage` | `visitor-offer-shown` | never |
| The project to open again | `sessionStorage` | `reopen-project/visitor` | as it is read |
| The tour's answer | `localStorage` | `visitor-tour` | at the first account |
| The tour's demo project | `localStorage` | `tour-demo/visitor` | with the demo |

"Never" means until site data is cleared.

**The website's answer about the Network tab** (`index.html`). It replaces the
whole present answer. The sentence about disconnecting from Wi-Fi goes, because
parts of the app load when first used, and for a visitor they would then be
missing:

> Open your browser's DevTools Network tab and redact a sample document. You
> will see parts of the app load, and a few usage counts such as "first
> document added", each sent once, with no personal identifier. No request
> carries your files, their names or anything in them. You can switch the
> counts off in the app.

**The website's other lines:** the three buttons "Sign up free" become "Try it
free". The first has "No sign-up needed for your first 3 documents" beside it.
"Free while in beta. Sign up and start today—no card asked for." becomes "Free
while in beta. Try it with 3 documents, no sign-up and no card."

**The privacy page:**

*   In "The short version", "We do not sell your data, show adverts, or put
    analytics or tracking cookies in the app" becomes "We do not sell your
    data, show adverts, or put tracking cookies in the app. Before you sign in,
    the app sends a few counts that say nothing about who."
*   A new section, "Using the app without an account":

> You can add 3 documents without signing in. They stay in your browser, and
> anyone who uses the same browser can open them until someone signs in there
> or clears the site's data. To see whether people find the app useful, the app
> tells our server when a step happens for the first time in your browser: the
> app was opened, a document was added, a cleaned file was saved, the limit was
> reached, and a person went on to sign in. Each message holds only the name of
> the step. We add it to that day's total. It carries no cookie and no
> identifier, and nothing about your documents. The first is sent as the app
> opens. You can switch off the rest in the app's menu.

*   "To use the app you sign in" becomes "To add more than 3 documents you sign
    in", and "Cookies and browser storage" lists what the table above holds.

### Going back a release

The release before this one knows nothing of `visitor/`. Moved projects would
be out of sight, though not deleted, and new ones would go to the account's own
folder. When this release returns, it takes projects from both (section 5).
Until then people would miss their projects, so a fault found after release is
better mended by a new release. The server's database needs no change either
way, and a step sent to an older server gets a `404` the app ignores.

## Alternatives Considered

"Rejected by author" marks the owner's own decisions, made in conversation on
2027-01-01. No issue or pull request records them. The others were set aside
while drafting or after the reviews, for the reason stated.

### When to ask for sign-in

#### A. Keep sign-in before the first document

*   **Pros**: One state of the app. Every user has an address. Nothing of a
    stranger's stays on a shared computer.
*   **Cons**: Nobody can test the product's main promise before giving an
    address.
*   **Reason for Rejection**: Rejected by author: people should try the app
    first.

#### B. Require sign-in at the first download

*   **Pros**: The person has seen the result and has a reason to sign in.
*   **Cons**: The wall comes after the work is done. Copy, planned for text
    documents, and restored replies would each be a way round it.
*   **Reason for Rejection**: Rejected by author: this was the owner's first
    idea, replaced by free downloads and an offer that can be refused.

#### C. The same 10 documents for visitors as for a free account

*   **Pros**: One number to explain.
*   **Cons**: Few people would reach the 11th, and once payment is on a visitor
    who had used all 10 would sign in to an account with none left.
*   **Reason for Rejection**: Rejected by author: 10 is too many before sign-in.

#### D. Stop people from resetting the limit

*   **Pros**: The limit of 3 would hold.
*   **Cons**: It takes a device fingerprint or a network address. Both break
    the privacy promise, and an address blocks a whole office at once.
*   **Reason for Rejection**: Rejected on privacy. The owner was told and did
    not object. While payment is off, signing in is free and unlimited, so
    there is little to gain by resetting.

### After sign-in and sign-out

#### E. Ask on the account's projects page

*   **Pros**: Uses the app's own messages. The account opens at once.
*   **Cons**: If the account keeps projects in a folder that Chrome asks about
    again, the question has to wait for that.
*   **Reason for Rejection**: Rejected by author: a page of its own. No
    trade-off given.

#### F. Copy the visitor's projects into the account's folder

*   **Pros**: Each account's projects are always in the folder with its name.
    Going back a release hides nothing.
*   **Cons**: A copy can be cut short. Making that safe took retries, a mark for
    a move under way, a lock between tabs, a message between tabs and a rule
    for clashing names. The reviews found a way for it to go wrong in nearly
    each, and the case it protects against, an account that already has
    projects in this browser, does not occur at sign-in.
*   **Reason for Rejection**: This design's first form. Replaced after the
    reviews, with the owner's agreement.

#### G. Rename the visitor folder to the account's

*   **Pros**: No owner to keep.
*   **Cons**: Chrome has no call to rename a folder in its private storage that
    this project has confirmed.
*   **Reason for Rejection**: Naming the owner gives the same result without
    depending on it.

#### H. "No" keeps the projects in the browser

*   **Pros**: Nothing is ever deleted by that answer.
*   **Cons**: With no way back to the visitor's app, the projects would stay
    where nobody can open them, and be offered to whoever signs in next.
*   **Reason for Rejection**: Rejected by author: "No" deletes them.

#### I. "Continue without signing in" on the sign-in page

*   **Pros**: A colleague could try the app on a computer where someone has
    signed in.
*   **Cons**: A person whose session has ended could start again as a visitor
    and think their projects are gone.
*   **Reason for Rejection**: Rejected by author. No trade-off given.

#### J. Tell other tabs at once that someone signed in

*   **Pros**: A second visitor tab stops within a moment, not within the hour.
*   **Cons**: It loses restored results in that tab unasked, and brings every
    tab to the move page together.
*   **Reason for Rejection**: The lock of section 5 keeps the folder from
    changing hands while another visitor tab is open, and says so to the person,
    who can close it.

### How it is built

#### K. A stored mark that someone has signed in

*   **Pros**: Says what it means. Does not depend on a folder's name.
*   **Cons**: People who signed in before this release have no mark, so they
    would be taken for visitors unless the folders were checked too.
*   **Reason for Rejection**: The folders alone answer the question.

#### L. A made-up account for the visitor

*   **Pros**: Few changes: the app already runs for an account.
*   **Cons**: It needs an invented email, end date and record, which any screen
    could show or act on by mistake.
*   **Reason for Rejection**: A kind of its own lets the compiler find those
    places.

### The counts

#### M. Send the counts when the person leaves the tab

*   **Pros**: Nothing shows in the Network tab while someone redacts, so the
    website's answer could stay as it is.
*   **Cons**: Some counts are lost when a browser closes abruptly.
*   **Reason for Rejection**: Rejected by author: send them right away and
    change the website's answer.

#### N. A random id for each browser

*   **Pros**: Shows return visits and one browser's path through the steps.
*   **Cons**: It is an identifier, which the sales funnel promises not to use
    (`docs/designs/sales-funnel.md`).
*   **Reason for Rejection**: Rejected by author: once-per-browser counts are
    enough.

#### O. Count signed-in people too

*   **Pros**: The same steps for everybody.
*   **Cons**: On release day every existing user would report a "first"
    document.
*   **Reason for Rejection**: Rejected by author: visitors only.

#### P. Three steps in place of five

*   **Pros**: Less to build. `visitor-signed-in` overlaps with `signed-up`.
*   **Cons**: No sign of how often the limit is met, or how many visitors go on
    to an account.
*   **Reason for Rejection**: Rejected by author: all five.

#### Q. Count first, and change sign-in later

*   **Pros**: Numbers from before the change to compare with.
*   **Cons**: Delays the change. With few app opens so far, the two sets would
    be too small to tell apart.
*   **Reason for Rejection**: It delays the change for a comparison that could
    not be read.

## Risks and Mitigations

| Risk | Effect | Answer |
| --- | --- | --- |
| A shared computer | A visitor's originals stay in the browser. The next person can open them, and can move or delete them on signing in | The projects page says that anyone who uses the browser can open them. Accepted by the owner |
| A visitor's only copy is in browser storage | Chrome can clear it when the disk is short, and the person can clear it with site data | The app asks Chrome to keep it, as it does today for accounts. Sign-in lets them choose a folder on the computer |
| `visitor.json` is lost while `visitor/` stays | The account's projects would look like a visitor's | Both are in one storage, which Chrome clears as a whole. A file that is there and unreadable keeps `visitor/` shut, and never an account out of its own projects |
| A tab closed while adding a visitor's first file | The original stays in a folder no list shows | "Delete them" removes it. With no projects to ask about it stays until site data is cleared, as it does today for an account |
| The website's pages are merged early | They promise "no sign-up" before it is true | Slice T6 is merged on release day |
| Made-up step counts | Totals that mean little | Accepted; they are for a rough view |
| A phone that passes the check | A person works and cannot save | Tried by hand on real phones before release |

## Non-Functional Requirements

*   **Privacy.** No document content, name, finding or identifier is in any new
    request, and the network test checks a visitor's whole session.
*   **Order of release.** The server's route ships no later than the app that
    calls it. The public pages change on the same day.
*   **Stored formats.** `visitor.json` and the list of ids each carry a version. The project format
    does not change.

--------------------------------------------------------------------------------

### Additional Resources

*   `docs/designs/accounts-and-offline.md`, `docs/designs/sign-up-only.md`,
    `docs/designs/sales-funnel.md`, `docs/designs/walkthrough.md`.

### Future Improvements

*   **A safe copy of projects** into a folder on the computer, and on import:
    the project's record is copied before some of its files today
    (`engine/core/stored/projects.ts:copyFolder`).
*   **Scanners in `started-sign-in`**: that count rises when a scanner follows
    the Google link. The steps here are sent by the app itself, so most
    scanners never send them.
*   **A clearer message for a refused address**: naming the fault, such as a
    missing dot.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Build order

Seven slices, with their tests written first. `pnpm test` passes at the end of
each, before it is merged.

1.  **T1, browsers that cannot save.** Merged to `main` and released at once.
2.  **T2, the steps on the server.** Merged to `main`. Nothing calls it yet.
3.  **T3, the visitor's app.** The visitor, the limit and the sign-in dialog.
4.  **T4, the move page**, and names when a folder is chosen.
5.  **T5, the offer and the counts.**
6.  **T6, the public pages.** Merged on release day and not before: GitHub
    Pages serves these files from `main`, so merging them publishes them.
7.  **T7, the tour for visitors.** In the release (the owner, 2027-01-02).

**T3, T4 and T5 reach `main` together.** With T3 alone, signing in would put a
visitor's projects out of sight, and other work is released from `main` often.
T4 and T5 are pull requests into T3's branch, and that branch is merged to
`main` once. The owner tries it on localhost before that merge.

### Target Files to Create/Modify

#### T1. Browsers that cannot save

##### 1. `app/UnsupportedBrowser.tsx` (Create)

*   **Type / Scope**: React component, and the check beside it.
*   **Proposed Changes**: `canRunHere()` is false when `showSaveFilePicker` is
    missing from `window`, when `navigator.storage.getDirectory` is missing, or
    when `navigator.userAgentData?.mobile` is true. The page, in the
    `ScreenFrame` the gate's pages use, has the heading "Open LocalGuard AI in
    Chrome on a computer", the sentence "This browser can't save the cleaned
    files.", and "Copy the link". The type of `userAgentData`, which
    TypeScript's DOM types leave out, is declared here.

##### 2. `app/main.tsx` (Modify)

*   **Type / Scope**: The app's entry.
*   **Proposed Changes**: Renders `UnsupportedBrowser` in place of
    `AccountGate` when `canRunHere()` is false, so no check-in is sent.

##### 3. `tests/e2e/unsupported-browser.spec.ts` (Create)

*   **Type / Scope**: Browser test.
*   **Proposed Changes**: With the save dialog removed before the page loads,
    the page shows, no file control exists and no request goes to `/api/`. The
    same with `mobile` true. With the dialog there and `mobile` false, the
    sign-in page shows.

#### T2. The steps on the server

##### 4. `server/funnel.ts` (Modify)

*   **Type / Scope**: The funnel's counting and totals.
*   **Proposed Changes**: Exports `visitorSteps`, the five names, and
    `addStep`, the insert the middleware uses today, which the new route shares.
    `funnelOf` gives the five totals after `opened-app`.

##### 5. `server/steps.ts` (Create)

*   **Type / Scope**: Hono route.
*   **Proposed Changes**: `stepRoutes(db, publicUrl, now, log)` with `POST /`,
    behind `requireOwnOrigin`, which answers `403`. Reads the body with
    `limitedBody` up to 1,024 bytes: `413` beyond. A body that is not exactly
    `{ step }` with a name from `visitorSteps`: `400`. Otherwise adds one and
    answers `204`. It reads no cookie. A count that cannot be written is logged
    and still answered `204`.

##### 6. `server/app.ts` (Modify)

*   **Type / Scope**: The server's routes.
*   **Proposed Changes**: Mounts `stepRoutes` at `/v1/steps`, with payment on or
    off.

##### 7. `server/commands.ts` (Modify)

*   **Type / Scope**: The owners' `account` command.
*   **Proposed Changes**: The names' column in `stats` grows from 17 to 20
    characters, since `visitor-downloaded` has 18.

##### 8. `server/steps.test.ts` (Create), `server/funnel.test.ts` and `server/commands.test.ts` (Modify)

*   **Type / Scope**: Server unit tests.
*   **Proposed Changes**: Each name adds one for each call. An unknown name, a
    second field, no body, a wrong origin and a long body add nothing, with
    their statuses. A session cookie sent along changes nothing. The totals and
    `account stats` hold the new steps in straight columns.

##### 9. `deploy/gcp/panel` (Modify)

*   **Type / Scope**: The script that makes the owners' dashboard.
*   **Proposed Changes**: Eleven steps do not fit the one row of six tiles. Each
    window gets two rows, `i % 6 * 8` across: the first six steps, then five.
    The rows stand at 4 and 12 for 7 days and at 20 and 28 for 30 days, and the
    chart at 36. Titles: "Opened it as a visitor", "Visitor added a document",
    "Visitor downloaded", "Visitor reached the limit", "Visitor signed in". An
    owner runs the script once after the release.

##### 10. `deploy/README.md`, `server/README.md` and `docs/designs/sales-funnel.md` (Modify)

*   **Type / Scope**: Runbooks and the funnel's design.
*   **Proposed Changes**: The new steps, the route, and what the numbers cannot
    say.

#### T3. The visitor's app

##### 11. `app/account/state.ts` (Modify)

*   **Type / Scope**: The gate's states. Pure functions.
*   **Proposed Changes**:
    *   `Visitor`, `{ state: "visitor", id: "visitor", remaining }`, and
        `User = RunningAccount | Visitor`. The gate's `app` page holds a
        `User`, named `user`, and the `refusal` of a failed Google sign-in, if
        any, which goes once the dialog is closed.
    *   `Fallback` gains `visitor`: the number of documents left, or undefined
        in a browser where someone has signed in, or "unknown" when the storage
        cannot be read. `nextGate` follows section 2, for an app that opens and
        for a visitor's app that runs. "unknown" gives the sign-in page to the
        first and changes nothing for the second. `Refusal` is exported.
    *   `withRemaining` takes a visitor too. `withTour` leaves one as it is.
        `replacesApp` is true when an account replaces a visitor, so the app's
        leave step runs. `sameGate` compares users as it does accounts.

##### 12. `app/account/visitor.ts` (Create)

*   **Type / Scope**: What the browser keeps of a visitor's documents.
*   **Proposed Changes**: `visitorDocuments = 3`. `visitorHere()` gives the
    number left; undefined when Chrome's private storage holds a folder for
    which `isAccountId` is true, or a `visitor.json` with an owner; "unknown" when
    that storage cannot be read. When only the list of ids cannot be read, it
    gives 3. `asVisitor()` takes the shared lock `redactorator-visitor-app`, before
    `visitorHere()` is asked, and gives what lets it go. `claimHere(ids,
    allOrNothing)` gives `Granted`, as the server's `grant` does, or
    "no-answer" when the list cannot be read or written.

##### 13. `app/keyValue.ts` (Modify)

*   **Type / Scope**: The app's IndexedDB store.
*   **Proposed Changes**: `change(key, next)` reads the value, calls `next`,
    which is not asynchronous, and writes what it gives, in one read-write
    transaction. It answers once the transaction is complete.

##### 14. `app/account/allowance.ts` (Modify)

*   **Type / Scope**: The engine's allowance port.
*   **Proposed Changes**: For a visitor, `budget` is the number left and `claim`
    calls `claimHere`. "no-answer" gives the port's "unreachable". No request is
    sent.

##### 15. `app/account/useAccount.ts` (Modify)

*   **Type / Scope**: The gate's checks.
*   **Proposed Changes**:
    *   Reads `visitorHere()` before anything shows and with each check-in. The
        `?refused=` page no longer shows before that read.
    *   Makes the account's folder whenever a check-in answers with an account,
        lapsed or not. If it cannot be made, the app goes on.
    *   The minute timer reads `goodUntil` only of an account.
    *   `LeaveStep` gains the kind "sign-in", which saves and does not close,
        and the hook gives a way to run it.
    *   Holds the visitor's lock while the gate shows a visitor's app, and lets
        it go once the leave step has ended, or as the page is left
        (`pagehide`): a page Chrome keeps for the Back button would go on
        holding it.
    *   `leaveFor` answers whether the page is being left.

##### 16. `app/account/AccountGate.tsx` (Modify)

*   **Type / Scope**: The gate and its context.
*   **Proposed Changes**:
    *   The context gives `user` in place of `account`, and `openSignIn()`.
    *   `readyToSignIn()` asks about restored results, runs the leave step of
        the kind "sign-in", and answers whether the code may be sent.
    *   Shows `SignInDialog`, to which it gives its actions as properties, so
        that the dialog does not import the gate. It opens at once when the gate
        holds a `refusal`.
    *   Reloads the page on `pageshow` with `persisted`, for a visitor.
    *   Registers the service worker only for an account.

##### 17. `app/account/SignInDialog.tsx` (Create)

*   **Type / Scope**: React component.
*   **Proposed Changes**: A modal dialog with the sign-in card and the words of
    section 4. Google goes through `leaveFor(googleSignInAddress)`.

##### 18. `app/account/SignIn.tsx` and `app/account/GatePage.tsx` (Modify)

*   **Type / Scope**: The sign-in card, and the gate's pages.
*   **Proposed Changes**: The card takes an optional `onGoogle`, used in place of
    the plain link, which answers whether the page is being left; on false the
    button can be pressed again. It takes an optional `beforeCode`, awaited
    before a typed code is sent; false sends nothing. A check-in with no answer
    after a right code gives "Try again", which only checks in. The sign-in page
    passes neither. `GatePage` exports its words for a failed sign-in, for the
    dialog.

##### 19. `app/account/VisitorMenu.tsx` (Create) and `app/account/AccountMenu.tsx` (Modify)

*   **Type / Scope**: React components.
*   **Proposed Changes**: `VisitorMenu` has the "Sign in" button and a menu with
    the theme. `AccountMenu` shows it for a visitor, so the two places that use
    it do not change.

##### 20. `app/App.tsx` (Modify)

*   **Type / Scope**: The app's shell.
*   **Proposed Changes**: `account` becomes `user`. For the kind "sign-in" the
    leave step calls `session.flush()` and answers what it says, and true with no
    project open. Every kind first waits for a project being made or imported,
    which `App` keeps the promise of. An import that
    does not fit says, for a visitor, "This project has 5 documents, and you can
    add 1 more without signing in." The tour is not offered to a visitor.

##### 21. `app/Home.tsx` and `app/ProjectView.tsx` (Modify)

*   **Type / Scope**: The projects page and the open project.
*   **Proposed Changes**: Both pass `user` and `openSignIn` to
    `notAddedMessages`. For a visitor, `Home` leaves out the folder card and the
    "Open your projects folder" link, and shows the line of section 3 about this
    browser both on the empty page, in place of "Kept on this computer only.
    Nothing is uploaded.", and above the projects.

##### 22. `app/account/MoreDocuments.tsx` (Create), `app/NotAdded.tsx`, `app/PasteDialog.tsx`, `app/account/PlanNotice.tsx`, `app/errors.ts` and `app/usePasswords.ts` (Modify)

*   **Type / Scope**: The lines about the limit.
*   **Proposed Changes**: `notAddedMessages` takes the user, and for a visitor
    gives section 3's words for `free-limit`, with "Sign in", and for
    `count-unreachable`. Pasting a text uses one of the 3, and `PasteDialog` says
    the same words in the dialog, which keeps the text. `MoreDocuments` is the
    way on beside each of these lines: "Sign in" for a visitor, "Upgrade" for a
    free account. The engine's codes do not change. `PlanNotice` has the
    visitor's three lines. In `usePasswords`, a visitor with none left is at the
    limit, as a free account is.

##### 23. `app/projectsFolder.ts`, `app/useProjectsFolder.ts` and `app/account/reopen.ts` (Modify)

*   **Type / Scope**: Where projects are kept, and which one reopens.
*   **Proposed Changes**: They take a `User["id"]`. A visitor's store is
    `visitor/`, with no remembered folder looked up.

##### 24. `app/account/paymentReturn.ts` (Modify)

*   **Type / Scope**: The way back from payment.
*   **Proposed Changes**: Reads `user` from the gate, and takes a visitor for no
    account.

##### 25. `tests/e2e/account.ts` and `tests/e2e/app.ts` (Modify)

*   **Type / Scope**: Test helpers.
*   **Proposed Changes**: `signedInBefore(page)` makes a folder with an account
    id's shape in Chrome's private storage, from a static file's address, so that
    no script of the app runs first. `openApp` takes "visitor" as the account,
    and then writes its settings into `visitor/` and makes no account folder.

##### 26. Existing tests that open the app signed out (Modify)

*   **Type / Scope**: `tests/e2e/account-sign-in.spec.ts`,
    `account-sign-in-form.spec.ts`, `account-offline.spec.ts`,
    `service-worker.spec.ts`, `network.spec.ts`, and the new test of T1. Also
    `tests/real/sign-in.spec.ts` and `tests/real/payment.spec.ts`, which
    `pnpm test` does not run.
*   **Proposed Changes**: Those that expect the sign-in page, or the offline and
    server pages, in a new browser call `signedInBefore` first. What they assert
    stays. The two real ones are run by hand once.

##### 27. `tests/e2e/visitor.spec.ts` (Create) and `playwright.signup.config.ts` (Modify)

*   **Type / Scope**: Browser tests, run with payment on and with payment off.
*   **Proposed Changes**: The payment-off run's `testMatch` takes
    `signup.spec.ts` and this file. CUJ 1 up to the saved file, CUJ 2, the sign-in
    of CUJ 3, CUJ 4 and CUJ 7. Also:
    *   the cleaned file a visitor downloads passes the outside checker;
    *   5 dropped files add 3 and name 2; an import counts, and one that does not
        fit is refused whole; removing gives nothing back; adding the removed
        file to the same project is free;
    *   two tabs cannot both take the last document;
    *   a reload while the server does not answer keeps the visitor's app;
    *   a wrong code, then "Not now", leaves the project open and working; a
        project that cannot be saved sends no code; restored results are asked
        about;
    *   signing in while a large file is being made into a project waits for it,
        and the project is there afterwards;
    *   "Cancel" on the question about restored results leaves the Google button
        working;
    *   once someone has signed in and out on another tab, a running visitor's
        app gives way to the sign-in page at its next check-in;
    *   the line about this browser shows with and without projects.

#### T4. The move page

##### 28. `engine/host-browser/visitorFolder.ts` (Create)

*   **Type / Scope**: The visitor folder's owner and removal, with no engine
    running.
*   **Proposed Changes**: Reads `visitor.json` as one of: none, which an empty
    file is too; an owner; a deletion under way; or unreadable.
    *   `listVisitor()` gives `projectSummaries` of `visitor/`.
    *   `takeOver(id, shown)` and `deleteVisitor(shown)` take the lock
        `redactorator-visitor-app` for themselves, if it is free, and look again
        inside it. Each answers "done"; "open", when a visitor's app runs in
        another tab; "answered", when the folder has an owner or is gone; the new
        list, when it is not the one shown; or "failed". When a deletion is under
        way, `deleteVisitor` goes on with it and compares nothing.
    *   `finishDeletion()` does the same for a deletion a closed tab left.

##### 29. `app/account/useVisitorProjects.ts` (Create)

*   **Type / Scope**: The step between the gate and the account's app.
*   **Proposed Changes**: Finishes a deletion cut short. With no owner and
    projects listed, gives the move page; with none listed, removes the
    visitor's settings, if the lock is free, and opens the app. On "Move", puts
    the id under `reopen-project/visitor` under the account's key
    (`app/account/reopen.ts`). A failure before the page shows opens the app.

##### 30. `app/account/MovePage.tsx` (Create)

*   **Type / Scope**: React component.
*   **Proposed Changes**: The page of section 5, with its words for a project
    open in another tab, for a failed deletion, and "Deleting…" while it runs.
    "Move to my account" has the focus.

##### 31. `app/account/AccountGate.tsx` (Modify)

*   **Type / Scope**: The gate.
*   **Proposed Changes**: Shows `MovePage` in place of the app until
    `useVisitorProjects` opens it. A deletion cut short is finished before a
    visitor's app opens too.

##### 32. `app/useProjectsFolder.ts`, `app/errors.ts`, `engine/api/facade.ts`, `engine/core/library/facade.ts` and `engine/core/library/effects/move.ts` (Modify)

*   **Type / Scope**: Where the account's projects are, and gathering them.
*   **Proposed Changes**: `inBrowser` gives `visitor/` to its owner. `adoptFrom`,
    in `FirstStore` and in `switchTo`, becomes a list of stores, which `loadStore`
    moves in turn. The owner passes its own folder when it starts with none on
    the computer, and both `visitor/` and its own folder in `firstStore` and
    `moveInto` when there is one. Anybody else passes what is passed today. An
    unreadable `visitor.json` gives the message of section 5 and leaves
    `visitor/` out. `left-behind` and `not-moved` get words for a move that is not
    into a named folder: "Some projects could not be brought together. Reload the
    page to try again."

##### 33. `engine/core/stored/projects.ts` (Modify)

*   **Type / Scope**: The stored projects' move.
*   **Proposed Changes**: In `moveProject`, the `readProject` made under the lock is
    kept and used, in place of the entry listed before the lock. After
    `alreadyThere` says no, when a readable project of `into` with another id has
    the same name by `sameName`, the project is given a free name in `from` before
    it is copied. The record saved is the one just read, passed through `inRecord`
    first, as a rename does (`engine/core/library/facade.ts`). Without that, a
    project of an older format would lose its open findings, and another tab's
    newer marks would be written over. A name of the form "Unnamed (n)" takes
    `unnamed`'s next; any other takes `copyName`'s, which now ignores case.
    Renaming first means that a move tried again finds the same name. Imports are
    not changed.

##### 34. `tests/e2e/visitor-move.spec.ts` (Create) and `tests/e2e/folder.spec.ts` (Modify)

*   **Type / Scope**: Browser tests.
*   **Proposed Changes**: CUJs 3, 5 and 6, by code and by Google. Also:
    *   a moved project keeps its marks, versions and stand-ins, its restore
        works, and its cleaned file passes the outside checker;
    *   after "Delete them", no file is in `visitor/`, also when it began with a
        folder that holds an original and no record;
    *   a deletion stopped half way is finished at the next start, also by
        another account;
    *   with the app open as a visitor in another tab, both buttons say so and
        change nothing, and work once it is closed;
    *   of two tabs on the page, one answering "Move" and one "Delete", the
        first wins and the other opens the account;
    *   an account's own folder with a project in it, as after going back a
        release, joins the list, also when a folder on the computer is then
        chosen;
    *   an empty `visitor.json` asks the question again; an unreadable one shows
        its message, and every account still opens its own projects;
    *   a second account on the same browser sees none of the first's projects;
    *   a lapsed account sees its pay page, and the question waits;
    *   the limit stays used up after a deletion, in a browser whose account
        folder the test removes;
    *   choosing a folder numbers a clashing name, and "Unnamed (1)" becomes the
        next free one; a renamed project of an older format, and one changed in
        another tab during the move, keep their findings and marks.

#### T5. The offer and the counts

##### 35. `app/account/steps.ts` (Create)

*   **Type / Scope**: The one place that sends a step.
*   **Proposed Changes**: `countStep(step)` does nothing when the switch is off or
    the step is noted as sent. Otherwise it notes it, then sends section 6's call
    with `credentials: "omit"`, `keepalive` and no referrer, and ignores the
    outcome. `countsOn()` and `setCountsOn()` read and keep the switch. The app
    may not import the server's list of names, so it has its own, and a browser
    test compares the two.

##### 36. `app/download.ts`, `app/useCleanedView.ts` and `app/useCopying.ts` (Modify)

*   **Type / Scope**: Saving a cleaned file, and copying a cleaned text.
*   **Proposed Changes**: `saveCleaned` and `saveZip` answer whether a file was
    written. `useSaving` calls `onSaved` when one was. `useCopying` calls
    `onCopied` once a copy is done, by the owner's decision of 2027-01-02.

##### 37. `app/ProjectView.tsx`, `app/Home.tsx`, `app/usePasswords.ts` and `app/App.tsx` (Modify)

*   **Type / Scope**: Where the steps happen in the app.
*   **Proposed Changes**: On a visitor's saved file or copied text, `ProjectView`
    counts `visitor-downloaded` and opens the dialog as the offer, each once.
    Each place that receives a `free-limit` refusal, or an import over the
    limit, counts `visitor-limit`.

##### 38. `app/account/allowance.ts`, `app/account/AccountGate.tsx` and `app/account/VisitorMenu.tsx` (Modify)

*   **Type / Scope**: The other steps, and the switch.
*   **Proposed Changes**: The allowance counts `visitor-added` when it grants a
    visitor's first id. The gate counts `visitor-opened`, and
    `visitor-signed-in` when a check-in answers with an account and the list of
    ids is not empty. The menu gains "Allow anonymous usage data",
    and so does `AccountMenu.tsx`: `UsageSwitch.tsx`, which both show.

##### 39. `tests/e2e/visitor-steps.spec.ts` (Create), `tests/e2e/network.spec.ts`, `tests/e2e/signup.spec.ts` and `playwright.signup.config.ts` (Modify)

*   **Type / Scope**: Browser tests.
*   **Proposed Changes**: CUJ 8, and the end of CUJ 1. Each step is sent once,
    with exactly its body, no cookie and no referrer, `visitor-signed-in` too, and
    not again after a reload. The plain case of CUJ 2 counts `visitor-limit`. A
    cancelled save dialog brings no offer and no count. A visitor's whole session
    sends only listed requests, and none holds a document id, a file name or its
    text. The app's list of names is the server's. With payment off, a visitor at
    3 signs in and adds a 4th, and `counted` holds nothing.

##### 40. The repository's documents (Modify)

*   **Type / Scope**: Markdown.
*   **Proposed Changes**:
    *   `docs/designs/accounts-and-offline.md`: the new row in section 12's list,
        and a pointer to this design at G1, G8, sections 5, 8 and 10, and
        alternatives A4 and A7.
    *   `docs/designs/sign-up-only.md`: section 9's note, and at "No request is
        added" that this design adds one.
    *   `docs/designs/walkthrough.md`: that visitors get the tour with slice T7.
    *   `AGENTS.md`: the line that says where the account calls are listed names
        this design too.
    *   `README.md`, `app/README.md`, `engine/host-browser/README.md` and
        `engine/core/stored/README.md`: the new files, the request, and the name
        given on a move.
    *   `docs/PRD.md` ACC-11 and ACC-12, and `docs/HLD.md`, "Telemetry" and "The
        free plan", are copies of live documents. Their changes are proposed to
        the owner, not made.

#### T6. The public pages

##### 41. `index.html` (Modify)

*   **Type / Scope**: The website's home page.
*   **Proposed Changes**: The texts of section 10, once the owner has approved
    them. `home.css` is built again with `tools/landing-css.sh` if a class
    changes.

##### 42. `privacy.html` and `terms.html` (Modify)

*   **Type / Scope**: The public policies.
*   **Proposed Changes**: The privacy page's texts of section 10 and a new
    effective date. In the terms, the line on keeping "access to it and to your
    sign-in secure" says that it holds "if you make an account".

#### T7. The tour for visitors

##### 43. `app/account/tourKept.ts` (Create)

*   **Type / Scope**: What the browser keeps of the tour.
*   **Proposed Changes**: The visitor's answer, and `demoKey`, moved here from
    `app/App.tsx` so that the move page can read it.

##### 44. `app/account/state.ts`, `app/account/useAccount.ts` and `app/App.tsx` (Modify)

*   **Type / Scope**: The tour's state and offer.
*   **Proposed Changes**: `Visitor` gains `tour`. `setTour` keeps a visitor's
    answer in the browser and sends nothing. At the first account whose app
    opens (`AccountGate.tsx:AfterMove`), a kept answer is sent if the account's is
    "new", and forgotten. `useCleanedResult` takes the open project's id, and does
    nothing for the demo's. The gate says whether the sign-in dialog shows. The demo
    being made is among what a leave step waits for.

##### 45. `app/account/TourItems.tsx` (Create), `app/account/AccountMenu.tsx`, `app/account/VisitorMenu.tsx` and `app/tourSteps.ts` (Modify)

*   **Type / Scope**: The menu's tour button, and the tour's words.
*   **Proposed Changes**: `TourItems` leaves `AccountMenu.tsx` for a file of its
    own, and both menus show it. The sentences that name the account menu get a
    visitor's version.

##### 46. `app/account/useVisitorProjects.ts`, `engine/host-browser/visitorFolder.ts` and `tests/e2e/tour.spec.ts` (Modify)

*   **Type / Scope**: The demo on the move page, and browser tests.
*   **Proposed Changes**: The demo is left out of the list, also of the one looked
    at again under the lock, and its key is handed to the account on "Move".
    `clearVisitor`, which was `forgetVisitorSettings`, deletes a demo left alone. Tests: the tour runs for a visitor, uses none of
    the 3, counts nothing, brings no offer, and is not offered again after
    sign-in; a demo left by a closed tab is never listed and is deleted.

### Verification Plan

*   **Each slice**: the tests it changed while it is built, and `pnpm test` once
    before it is merged. That runs the type check, the boundary check, the unit
    tests, both browser runs and the audit.
*   **Seen to fail first**: each new test is run against the code before its
    change.
*   **Before T3 is built**: with a page held as the app holds it, go to Google
    and press Back in Chrome, and see whether the page comes back as it was
    left. Playwright may not show this, so it is tried by hand.
*   **Before T3's branch is merged**: the owner tries it on localhost, with how
    to sign in and what to try.
*   **Before the release**, on real devices: an iPhone, an Android phone,
    LinkedIn's own browser on each, desktop Safari and Firefox. The two real
    tests of entry 26.
*   **After the release**: an owner opens the live address in a private window
    with the Network tab open, adds a document, downloads it, adds three more
    and signs in. Each step's total rises by at least one.

--------------------------------------------------------------------------------

*Drafted with EGM*
