# app

## Overview

The browser UI of Redactorator, written in React 19 and TypeScript. It is one
flat folder, but for `account/`, which holds the account gate and the app's
calls to the server. `index.html` loads `main.tsx`, which mounts
`AccountGate` and, inside it, `App` under `#root`, or `UnsupportedBrowser` in
their place where the app cannot work. All document work is done by the engine in `engine/`,
which this folder imports from `../engine/...`. The UI starts the engine
(`createBrowserEngine`), asks it for page renders, page text and placed images,
and sends it changes to marks, approval, output and history through the engine
`Session`.

The account (docs/designs/accounts-and-offline.md; the server is in
`server/`). Nothing of the app shows until the gate has let a signed-in
account in, or a visitor, where nobody has signed in
(docs/designs/try-before-sign-in.md):

- **The gate** (`account/AccountGate.tsx`, `account/useAccount.ts`,
  `account/state.ts`) checks in with the server at start, when the browser
  comes back online, once an hour, and when the record the app runs from
  passes its good-until. The answer decides what shows: the app for a free
  or paid account, or a page (`account/GatePage.tsx`) that says why it shows,
  with its code and the one action that fixes it: pay, retry or reload. A
  browser with no session gets the sign-in card instead.
- **The visitor** (`account/visitor.ts`) may add 3 documents, ever, in one
  browser, whose ids are counted in IndexedDB with no request. A browser is a
  visitor's while its private storage holds no folder named like an account's
  id, which the gate makes as soon as a check-in answers with an account. Their
  projects are in `visitor/`. While their app shows, the tab holds a shared
  Web Lock, `redactorator-visitor-app`, taken before it looks for such a folder.
  They sign in from `account/SignInDialog.tsx`, the sign-in card over the app,
  which saves the open project before a code is sent and closes it before the
  page is left for Google. After their first cleaned file is saved, or
  cleaned text copied, it opens by itself as an offer, once per browser (`account/useCleanedResult.ts`).
- **The step counts** (`account/steps.ts`): five things a visitor does are each
  sent to the server at most once per browser, by name alone, with no cookie
  and no referrer. A step is noted in localStorage before it is sent, so one
  that fails is lost. "Allow anonymous usage data" (`account/UsageSwitch.tsx`), in a
  visitor's menu and an account's, turns them off, as it will anything else tracked
  inside the app; one choice per browser. An account's work is not counted.
- **The move page** (`account/MovePage.tsx`, `account/useVisitorProjects.ts`)
  shows before an account's app opens, when `visitor/` lists projects and
  belongs to nobody yet: "Move to my account" names the account as the
  folder's owner and copies nothing, "Delete them" deletes the folder whole,
  and "Sign out" leaves the question for the next time. What reads and writes
  that is `engine/host-browser/visitorFolder.ts`. With no projects listed, the
  visitor's settings are removed and the app opens. A demo project that a closed
  tab left of the tour is not listed: it goes with "Delete them", is deleted by
  the account's app after a move, and is deleted with the settings when nothing else is there.
- **The sign-in card** (`account/SignIn.tsx`) has two ways in: "Continue with
  Google", with Google's mark drawn by `account/GoogleMark.tsx` so nothing is
  fetched from Google, which goes through the server to Google; and an
  emailed code, asked for and typed on the card itself in two steps, through
  `sendCode` and `signInWithCode` in `account/client.ts`. A fault in the form
  is said under its field and announced, never in the notification area. A
  sign-in the server refused shows the same card under its reason and
  code. With no answer, the record kept in this browser decides. A page or
  another account that replaces a running app waits for the app's leave
  step, which saves and closes the open project. No store is opened until
  the gate lets the app in.
- **The record** (`account/record.ts`) is what the server last said of the
  account, signed by it. It is kept in IndexedDB with the address and the
  number of free documents left, and checked against the public keys in
  `account/keys.ts` before the app runs from it. `keys.ts` is empty until the
  owner adds the real keys (server/README.md), so until then a production
  build opens only with the server's answer; the browser tests' build takes
  `tests/e2e/recordKeys.ts` in its place. A paid account's warnings
  (`account/PlanNotice.tsx`) come from its record alone, so they are the same
  online and offline.
- **The allowance** (`account/allowance.ts`) is what the engine asks before
  it adds a document: a paid account's is unlimited; a free account's claims
  each new document's random id from the server, and its claim gets no
  answer, with no call, while the app runs from its record.
- **The account's folder** (`projectsFolder.ts`, `useProjectsFolder.ts`):
  every store the engine gets is the folder named by the account's id, a
  subfolder of the picked folder or of the browser's own storage, or the
  picked folder itself when it is the account's own. In the browser's own
  storage an account that took a visitor's projects over keeps its own in
  `visitor/`, and what its own folder holds is moved there as the app starts.
- **The service worker** (`serviceWorker.ts`, `UpdateReady.tsx`) is
  registered once the gate has let an account in. It keeps a copy of the
  app's built files, so the app opens with no connection, and never anything
  under `/api/` or `/models/`. A new release waits until the person presses
  "Update"; the app never reloads by itself, but for the update page.
- **Coming back from payment** (`account/paymentReturn.ts`,
  docs/designs/payments-razorpay.md, section 2): the server sends the
  browser back from Razorpay with `?payment=paid`, `confirming`, `failed` or
  `cancelled`. The gate reads it once, removes it from the address, and says
  what happened in the notification area of the projects page or the
  reopened project until it is dismissed, or in the pay page's card for a
  lapsed account. While a payment is being confirmed it checks in every
  30 seconds for at most 10 minutes, so the app turns paid by itself.

The app has three screens:

- **Shell** (`App`, `Home`, `ProjectView`): chooses where projects are kept,
  lists projects, and opens one. The open project is kept in the URL hash
  (`#project=<id>`).
- **Workspace** (`Workspace`, `TopBar`, `ReviewPanel`, `ProposalGate`, banners
  and dialogs): the open document, its values, those hidden in other
  documents that it shows, approval, and the checked output with its download.
- **Viewer and marking** (`PageList`, `PageView`, zoom, selection hooks): pages
  drawn from engine pixels, and marks made by drawing a box or selecting text,
  with the pointer or the keyboard.

Auto mode lives in the Workspace: Run Auto and Stop, in the phase band or the top
bar (`AutoControls`), the card of what Auto looks for (`AutoChoices`), and the list of
the document's values (`ReviewPanel`), which holds what Auto found, what was
marked by hand and what was left visible, one row for each value (`useReview.ts`),
with the edge handles on the pages. The user
unticks, picks another type, moves an edge or merges values, and approves.
Which identifiers each choice adds
is listed in [engine/detect/README.md](../engine/detect/README.md).

What each phase shows (docs/designs/phased-workbench.md, section 2): a control the
phase can't use is not there, and one off for the moment stays, greyed, with its reason. The
band has the phase's one main button (`BandActions`): Run Auto with Skip, Stop,
Approve, or Download. The top bar has the rest (`TopBar.tsx:shownIn`). At Auto,
and during a first run, there is no gate, and the document list does not say "to check"
(`PhaseBand.tsx:isAtAuto`).

During a run on another document Run Auto says which one
(`errors.ts:autoLockText`) as its description for a screen reader and its hover
text (`title`); the message area says nothing of it (owner, 11 December 2026). A press then puts the
document in the Auto queue (docs/designs/auto-queue.md): the button reads "Take out of queue", and
Skip goes and Approve is off until the run is over.

Proposals (docs/designs/phased-workbench.md, section 9): approving a document
marks nothing in the project's other documents. A value it hides that another
document shows readable is listed there, in the gate at the top of the
list, with Hide and Keep visible, Hide all, and each row's arrows through its
places, which the page outlines. While the open document has one it must answer, or is still being
checked, Approve is disabled with the sentence for `proposals-open` ("Check
the hidden values first") or `search-running` ("Checking for hidden values")
as its description; an approval whose own search finds one puts focus on the
gate's heading. The gate comes as a first run ends, and into view, unless the user is
typing or dragging, with no focus taken (`useReview.ts:useGateInView`). The document list says how
each document stands against them. A document not approved can't be
downloaded meanwhile, and an approved one's download, or a text's copy, asks first in one line
(`DownloadWarning`).

Marking by hand works all the while (docs/designs/mark-during-review.md): a
found value whose places marks cover is a row of marks, in the section it was found in, and what the
review has of it is back once they do not. Undo takes back the latest step, mark or review change. While a run goes it
stops at the start of the run; with earlier steps left it is disabled with
`errors.ts:earlierStepsText` as its description and hover text. Once the run is
over it reaches them again.

There is one confirmation (docs/designs/phased-workbench.md, slice 5): Approve
takes what Auto found with it, and the preview hides what is ticked. Findings
stay open, to tick and change, until an approval or the next run settles them;
the box above the list unticks them all. The band counts the values that will
be hidden, in marks and ticked findings together (`SessionState.toApprove`).

The model stage (docs/designs/model-stage.md, Technical Plan, section 13, and
appendix C, "One review for a run"): a run's rows stand in the list's sections,
Pattern and Model, whose headings say where each stage is ("4 · searching page 3 of 4",
"waiting"). The model's rows are added as each page is read, in the order of the
document, and every row can be worked on during the run. A stage's notice sits in its section
while a review is open or a run with a model stage goes, and else in the message area
(`useFindings.ts:sectionsSay`). A run that ends with nothing but values already listed
says "Auto found nothing new." there (`Findings.nothingNew`). A screen reader is
told, by a visually hidden live region in `ProjectView`
(`Findings.announcement`), that a run started ("Auto is running on this
document.") and that it ended ("Auto has finished, 23 values found.";
"Auto has finished." with the sections' lines, such as the pages not searched, when it
found none; and nothing when the end left a line in the message area, which is read
out). Each is said once: the region stays
put as documents are opened. The words are `errors.ts:runAnnouncements`.

The model's download (docs/designs/model-stage.md, Technical Plan, sections 11
and 13): while the choices in force ask for the model, Run Auto follows the
engine's reason in `can.run` and the model's state. While the model is looked
for it is disabled, with "Checking for the model." as its description and
hover text (the lock's `checking` kind). While the model is not
stored, a press opens the download question (`DownloadModelDialog`), whose
Download opens the download's popover under the button (`DownloadPopover`,
`ModelDownload.tsx`; appendix D). While it downloads, the button reads
"Run Auto", with a line along its bottom edge that grows with the download and
"The model is downloading." as its description and hover text, and a press
opens the popover: a bar, and "312 of 665 MB · 4.2 MB/s · about 1 min left",
the speed worked out from the last 20 seconds of progress. The bar, its
numbers, the button's line and the live region read the bytes from
`Engine.model.progress` (`model.progress` in `ModelControls`). The engine's
state holds no bytes and changes only as the download starts, fails or ends,
so nothing else re-renders during the download. With no
document open the button opens the popover too while the model downloads or
its download failed, as long as the choices ask for the model, and is
disabled once it is stored. After a download
failed the button reads "Download failed", and a press opens the popover,
which says why, what was kept, and offers Download again. When the download
ends, the popover says "The model is ready." and so does a success message in
the notification area. A visually hidden live region in the top bar tells
a screen reader that the download started, each quarter of it, and that it
failed (`DownloadAnnouncement`). A run on the document or one elsewhere still
decides the button first.

The tour (docs/designs/walkthrough.md): the first time the projects page
shows for an account whose check-in says `tour: "new"`, a dialog offers "Take
a 2-minute tour?"; Start or No thanks records the answer on the server
(`account/client.ts:sendTour`), so it is offered once per account. A visitor
is offered it once per browser, which keeps the answer
(`account/tourKept.ts`) and sends nothing; the first account whose app opens
there gets it, if it has given none, and it is forgotten (`AccountGate.tsx:AfterMove`).
The offer waits while the sign-in dialog shows. Start, or
"Take the tour" in the account's or the visitor's menu, plays the tour: the workbench is `inert`,
and `TourPlayer` (Tour.tsx) runs the script of `tourSteps.ts` on a demo
project made of `public/demo-letter.pdf` and `public/demo-invoice.pdf`, which
`tests/oracle/make_fixtures.py` writes. Each step lights what it is about,
named by a `data-tour` attribute or a place on the letter, with the rest
dimmed, and shows its text still in a callout beside it, with Leave, Next
and Pause; it acts through the app's own controls, with clicks and real drags
of the mouse, a drawn pointer showing while it does, rests, is put back and
shows again until Next, which always leaves it finished. The callout's modal
dialog takes every press, so none reaches the app under it. The page and the
edge handles capture the pointer only for a press from a real one, since the
tour's have none. The demo's addresses are found by a model of its own, given
with its files (`tourSteps.ts:demoPages`). The demo is added with no claim on
the allowance (`account/allowance.ts:granting`) and deleted when the tour
ends; one a closed tab left is deleted at the next start (`App.tsx:useTour`), or as an account signs in
(`account/useVisitorProjects.ts`), and its address opens nothing. A visitor's demo sends no step and brings no offer to sign in. Back during the
tour leaves it before a step can act on another project.
The step in view is the player's own state.

## Interface

### Entry and shell

- `index.html` -> `main.tsx` -> `AccountGate` -> `App`. `main.tsx` throws if `#root` is missing.
  Where `canRunHere()` is false it renders `UnsupportedBrowser` in place of `AccountGate`, so no check-in is sent.
  It also imports the bundled font `@fontsource-variable/atkinson-hyperlegible-next`.
- `App` (App.tsx): the root component. Builds the engine once `useProjectsFolder`
  knows the first store. Renders `ProjectView` while a session is open,
  otherwise `Home`. Reads `?label` from `location.search` to turn on labelling
  mode.
- `Home` (Home.tsx): the projects screen. Its heading names where projects
  are kept ("Projects / <folder>" or "Projects / Browser"). It shows the
  folder card (choose, reopen or missing), the projects as tiles with rename,
  duplicate, archive and delete, after a dashed "New project" tile that
  chooses files, with an icon on it that opens `PasteDialog` to start a project
  with a pasted text (`usePasteStart`), and the tile of a project being made, with its
  count; a tile says how many of its files need a password; the first screen's drop and pick area ("Choose files", "Choose a
  folder" and "Paste text"), import, and the delete confirmation dialog. The steps of the work
  (`Steps`: "Add documents", "Review what to hide", "Approve and download",
  each with a picture and one line, the words in one array) stand above the
  first screen's drop area, and fold away under "How it works" below the
  projects.
- `ProjectView` (ProjectView.tsx): the open project. It holds `TopBar`,
  `ApproveDialog`, the download warning, `Explorer`, `DocumentTabs` and
  `Workspace`, and wires adding files, applying, approving, answering
  proposals and searching a document again, undo and redo, label export,
  saving what Auto looks for (`useAuto`), and removing a document or a waiting file: `RemoveDocumentDialog` asks
  first, the document's tab closes once it is removed, and a refusal shows
  its sentence in the notification area, as a rename's does.
- `useProjectsFolder`, `Waiting` (useProjectsFolder.ts): find the remembered
  projects folder of the signed-in account and its store. Return `{waiting,
  others, chooseFolder, reopenFolder, pickProjectToImport}`. `keepStorage` asks the browser to keep the site's
  storage, for projects kept in the browser and for the model.
- `rememberedFolder`, `rememberFolder`, `forgetFolder`, `userFolder`,
  `isAnotherAccountsFolder`, `otherAccounts`, `pickFolder`, `stillThere`
  (projectsFolder.ts): read, store and forget each account's folder handle in
  IndexedDB, give an account's or the visitor's folder in a folder (the folder itself when it
  is named by the account's id), say whether a picked folder is another
  account's own and whether a folder holds another account's projects, wrap
  `showDirectoryPicker`, and check the folder still exists.
- `kept`, `keep`, `forget`, `change` (keyValue.ts): read, write, remove and, in
  one transaction, read and replace a value in the app's IndexedDB store by key.
- `incomingFiles` (incomingFiles.ts): turns chosen files, picked `File`s or
  dropped `DroppedFile`s (`{ file, path }`), into the engine's `IncomingFile`.
  A file in a picked or a dropped folder keeps its path inside the folder, so
  both sort alike. The bytes are read lazily, in `read()`.
- `PickFiles`, `DropZone`: pick PDFs, PNG, JPEG and WebP files and `.txt` files, or
  folders, and take dropped files and folders. `PickFiles` accepts the types
  `engine/model/document.ts:formatFiles` names for images besides `application/pdf`, and a text by its ending. Nothing shows as a block at the top of a page: every message goes
  to the notification area.
- `notAddedMessages` (NotAdded.tsx): the notification area's messages for the
  files that were refused, on the projects page and in a project: one for
  each reason, saying how many files were not added and why, with their
  names: in the message for up to three, behind "Show files" for four or more,
  so a long list does not crowd the area. A fault
  is a failure; a reason of a free account's allowance (`free-limit`,
  `count-unreachable`) is a notice, after the faults, and `free-limit` has
  "Upgrade". A visitor's has its own words and "Sign in"
  (`account/MoreDocuments.tsx`). Each stays until dismissed or until the next add replaces it,
  also while another document is opened.
- `ScreenFrame` (ScreenFrame.tsx): the header with the logo over a screen with
  no project open, the projects page, a page of the gate or
  `UnsupportedBrowser`, on the projects page's background.
- `canRunHere`, `UnsupportedBrowser` (UnsupportedBrowser.tsx,
  docs/designs/try-before-sign-in.md, section 8): whether the browser has
  Chrome's save dialog and private storage and is not on a phone, and the page
  that otherwise shows, to everybody, signed in or not: it says to open the app
  in Chrome on a computer, and "Copy the link" copies the app's address, or
  shows it when the copy fails.
- `TourOffer`, `TourPlayer`, `TourStart` (Tour.tsx) and
  `tourSteps`, `endText`, `demoFiles`, `demoName`, `demoPages`, `demoChoices` (tourSteps.ts): the
  tour's offer, its player with the light, the callout and the pointer, how the
  menus start it, and its script; `useTour` (App.tsx) makes and deletes
  the demo project. `focusHome` (Home.tsx) puts focus on the projects page's
  heading once it shows.
- `Spinner` (Spinner.tsx): a turning arc, hidden from screen readers, beside
  the text that says what is under way; still when less motion is asked for.

### Account

- `AccountGate`, `useSignedIn`, `useLeaveStep`, `useRestoreOpen`
  (account/AccountGate.tsx): the gate, whom the app runs for and their
  allowance for the app inside it, the app's leave step, and whether a
  restore tab is open, so leaving for sign-out or payment asks first.
- `useAccount` (account/useAccount.ts): the gate's state, its check-ins and
  the kept record. `usePaymentReturn`, `paymentMessage`
  (account/paymentReturn.ts): the way back from Razorpay, what the app says
  of it, and its message for the notification area. `dateOf`, `lastDayPaid`
  (account/dates.ts): a date as the app writes it, and the last day paid. `nextGate`, `refusalIn` (account/state.ts): what the gate
  shows after a check-in, from the answer, the connection, the time and the
  kept record; and the page for a `?refused=` the server sent back.
- `checkIn`, `claim`, `signOut`, `plan`, `cancelPlan`, `sendTour` (account/client.ts): the
  app's only calls to the server, and the addresses the browser navigates to
  for sign-in, checkout, the payment method and an invoice. `paymentShown`
  there says whether the build shows payment
  (docs/designs/sign-up-only.md): only a build in the mode `e2e` (the
  browser tests and the real suite) or `development` (`pnpm dev`) does, and not one made with
  `VITE_PAYMENT=off`, as the payment-off browser run's is. Every release build
  (`pnpm build`, and the emergency release) hides it. It reads
  `import.meta.env?.MODE`, with `?.`, because the browser tests load this
  file in Node, where `import.meta.env` does not exist.
- `verified`, `claimsIn`, `keptRecord`, `keepRecord`, `forgetRecord`
  (account/record.ts); `recordKeys` (account/keys.ts).
- `browserAllowance` (account/allowance.ts): the engine's allowance port.
- `visitorHere`, `noteSignedIn`, `asVisitor`, `claimHere`, `visitorDocuments`
  (account/visitor.ts): how many documents a visitor may still add here, or that
  someone has signed in; the folder that says so; the visitor's lock; and the
  count; `visitorAdded`, whether it holds any. `countStep`, `countLimit`,
  `countsOn`, `setCountsOn`, `steps` (account/steps.ts): a step count, the one for
  a document refused at the limit, and their switch. `useCleanedResult`
  (account/useCleanedResult.ts): what follows a visitor's saved file or copied text, the count
  and the offer. `SignInDialog`, `VisitorMenu`: where a visitor signs in, and their
  "Sign in" and menu in place of the account's round button. `TourItems`: the tour's
  button and its cross, in both menus. `keptDemo`, `keepDemo`, `forgetDemo`,
  `handDemoTo`, `visitorsTour`, `keepVisitorsTour`, `takeVisitorsTour`
  (account/tourKept.ts): the demo project of a tour under way, and a visitor's
  answer to the tour's offer.
- `PlanDialog` (account/PlanDialog.tsx): "Your plan", which the account menu's
  "Manage plan" opens: the plan's state from the record, "Change payment method"
  and "Cancel plan" (which asks first) while a subscription is live,
  "Resubscribe" ("Subscribe" for an account that has never paid) when none is,
  with an "i" (`InfoHint`, app/InfoHint.tsx) that says when a new plan would
  start, and the payments as a table with their invoices. After a cancel the
  gate checks in and says so in the notification area.
- `GatePage`, `AccountMenu`, `PlanNotice`, `TripLink`: the gate's pages; the
  account's round button, which shows the first character of its address and
  is named "Account: <address>", in the projects page's header and at the
  foot of an open project's panel strip, and its menu: a header with the
  letter, the address and a badge with the plan; "Take the tour", outlined,
  with a cross named "Hide the tour button" that hides it for good, while the
  check-in does not say `hidden`; the theme (`ThemeChoice`, ThemeChoice.tsx);
  then the plan's item and "Sign out", with icons; the plan's notices; and a link to payment that leaves the app
  the gate's way. When the build hides payment (`paymentShown`), the menu
  leaves a paid account's plan line and "Manage plan" out; a free account's
  "Free plan" and "Upgrade" stay.
- `rememberOpenProject`, `takeOpenProject` (account/reopen.ts): the project
  to open again when the app comes back from sign-in, payment or a page.
- `registerWorker`, `useNewVersionReady`, `loadNewVersion`,
  `lookForNewVersion` (serviceWorker.ts), `UpdateReady`: the service worker
  and "A new version is ready".

### Workspace and review

- `Workspace`, `PanelWidths`, `initialWidths`, `Gate` (Workspace.tsx): the open
  document view (thumbnails, pages, the side panel), showing either the original
  pages with their values or the checked cleaned pages.
- `TopBar`, `Editing`, `History` (TopBar.tsx): the header, ordered by the
  steps of the work in six groups with a thin line between them and no
  captions (decision 52 of docs/designs/pseudonyms-and-restore.md): the
  project (logo, breadcrumb, save state, status); Add documents and Paste text; Auto and marking ("Run
  Auto again", the card's button, the two tool icons "Select text" and "Draw box", each
  named on hover and for a screen reader, then undo and redo); the output
  (the switch, the eye, New version and the versions
  menu, and in the labelling build Export labels); Restore; and Settings
  (whenever a project is open). Which show is the phase's (`shownIn`; docs/designs/phased-workbench.md,
  section 2). With another kind of tab in front, whose line takes the band's place, or no document
  open, it holds Run Auto or Stop too. Tab follows
  the same order. The output switch
  (`ModeSwitch`, two icon radio buttons, Redact and Pseudonymise, named on
  hover and for a screen reader, that call `output.setMode` and hold still
  while a download is saved; the mode shown is the engine's, and the app keeps
  no copy), the eye,
  the download icon, Restore (an icon button named "Restore", which opens
  `RestoreDialog`; disabled while the engine refuses a restore,
  `can.restore`). Every control keeps its place on the
  original and the cleaned pages; on the cleaned pages Run Auto and the
  tools are disabled. With a tab that is not a document in front, the tools,
  Run Auto, undo and redo and the eye are disabled; the switch
  works. In a restore tab the switch is dimmed too, and the download icon,
  named "Download restored text", or "Download restored PDF" for a restored PDF, saves the result. The eye is a toggle button ("Show cleaned pages", in Pseudonymise
  "Show pseudonymised pages", and "Show original pages" while pressed). A visually hidden live line says "Showing the cleaned
  pages.", "Showing the pseudonymised pages." or "Showing the original pages."
  once the view switches. The bar is one line at 1280 pixels: the status takes
  the spare room and is cut short there, then the project's name, and a later draft's Versions
  shows its icon alone. No message shows in the top bar;
  messages go to the notification area.
- `useCleanedView`, `checkedText`, `SaveProblem`
  (useCleanedView.ts): the eye's switch and Download. Each document's tab
  keeps its eye on or off, in both modes, while another tab is in front;
  closing the tab forgets it (decision 51). Turning the eye on, or coming
  back to a document whose eye is on once the engine has it open, calls
  `session.output.apply()` unless the state still has an `output` for the
  open document, which the engine keeps only while it matches the marks and
  the appearance; turning it off keeps that file. The engine shows a file it
  kept for the document while that still matches, without making it again,
  and otherwise makes it again, while the original pages show. A refusal
  turns that document's eye off. A new mode asks for its own file at once, as
  a press does; meanwhile the eye stays on and the pages last shown stay,
  dimmed and out of reach (`outdated`, which `Workspace` makes inert), until
  the new mode's pages replace them, and a press on the eye shows the
  original. A refusal, such as an unreadable stand-ins file, turns the eye
  off; each such refusal shows the notice that the stand-ins file cannot be
  read again (`unreadable`, to `useMessages`). A page in view asks for its
  image again whenever other cleaned pages are shown (`usePageImages`'s
  `round`), so one refused while its file was made is drawn. Marks can be made
  while a file is made: one still waiting for its type as the file lands keeps
  the original pages up (`held`) until it is picked or cancelled.
  While the cleaned pages show, nothing changes the marks, the findings
  or the appearance (the author's rule): `Workspace.tsx:SidePanel` passes the list
  `canEdit` false and why (`note`), undo and redo are held
  (`ProjectView.tsx:useHistory`), and the top bar leaves out `onAppearance`,
  so the settings' Appearance section is read-only. Each says the change can
  be made on the original pages. Approve stays: an approval leaves the file
  out of date, and it is made again while the cleaned pages keep showing.
  A preview is never downloaded (owner, 25 December 2026); Download is an
  approved document's, of its versions' files: a version's file saves
  `<base>-v<n>-redacted.pdf` or `<base>-v<n>-pseudonymised.pdf`; a document made from an image
  file saves an image in its own format, with its ending in place of `.pdf`
  (`download.ts:saveCleaned`). `checkedText` is the "Checked…"
  line for the notification area: in Redact it counts the marks; in
  Pseudonymise the values replaced by stand-ins (the stand-ins the file
  holds) and the boxes (the document's marks that are removals); of a text its
  hidden values, as the band counts them, and the places they stand at. It shows
  once for each file made; a kept file shown again brings no new one
  (decision 61). It is not said of a file the check found anything in.
- `RunButton`, `useAutoStarting`, `Auto`, `ModelControls` (AutoControls.tsx): Run Auto, which
  during a run is Stop, and "Take out of queue" while the document waits for one, with a line along its bottom edge that grows
  with the pages searched. It stands in the band at Auto and while a run goes, and in the top bar
  in review, as "Run Auto again" once Auto has run on the document. `useAutoStarting`
  starts a run from it or from the card, and holds the question about the model's download.
  `ModelControls`: the model's state, and its download and removal.
- `ChoicesButton`, `useChoicesCard`, `ChoiceColumns`, `choicesText` (AutoChoices.tsx): what Auto
  looks for (docs/designs/phased-workbench.md, section 2). The top bar's button, "Auto settings",
  says it on hover ("India, Finance, Legal · Model: 7 kinds") and opens the card: the patterns on the left, the model
  with its switch and its kinds on the right, with what each pattern adds on hover, from `identifierPacks`. "Save for
  this project" stores every box (`choices.save`), and "Run once with these" runs with them and
  stores nothing. A press outside closes the card and drops its changes; Run Auto pressed with changed
  boxes runs once with them, which `useChoicesCard` keeps from the press's start, since the press
  closes the card before its click. The engine's `choicesOf` says which choice is in force.
- `DownloadModelDialog` (DownloadModelDialog.tsx): built on `AskDialog`. With
  the model never asked for, it asks "Download the model?"; "Download" asks the
  browser to keep the site's storage (`keepStorage`) and starts the download,
  and "Run without the model", at the left end of the same row, switches the model off where
  the choice in force was saved, the project or the settings, and runs the pattern stage; for a run once it
  stores nothing. A failed download is answered by
  the download's popover, not by this dialog.
- `DownloadPopover`, `DownloadAnnouncement`, `useModelReady`
  (ModelDownload.tsx): the download's popover under the Auto button, with the
  speed worked out from the progress it sees; the live region that tells a
  screen reader of the download; and the notice that the model is ready, for
  the notification area.
- `SettingsPanel` (SettingsPanel.tsx): the settings button and the panel it
  opens in the middle of the window: Appearance (box colour, and a checkbox
  that sets `appearance.label` to print the type in each box), Auto and
  Reading, as tabs in a menu on the left. Reading holds the switch "Read
  scanned pages and pictures", the setting `ocr`, on by default
  (docs/designs/ocr-and-images.md, T6). Auto, "What Auto looks for", holds the card's boxes
  (`ChoiceColumns`) as the user's choice for all projects, which a project with its own does not follow. A change
  counts at once. Switching the model on starts its
  download when the user agreed to it before: the engine decides that. "Remove the model (665 MB)" asks, then
  calls `model.remove`. It is disabled while nothing is stored, with no
  reason; and, with a reason as its description and a line under it
  (`errors.ts:removeRefusals`), while a run that has a model stage goes or the
  model downloads (T28). It stays focusable, so the reason can be reached.
- `Notifications`, `Message`, `occurrenceOf`, `useOccurrence`
  (Notifications.tsx): the one notification area, at the bottom-right of the
  pages of a project and of the projects page: the app's only place for
  messages. A success goes by itself after about six seconds, unless the
  pointer is over it; other messages stay until dismissed, until a newer one
  of the same kind takes their place, or, for those that do not stay on
  opening (`staysOnOpening`: the open document's own, the files not added and
  the notice about another account's projects), until another document is
  opened. At most three show, newest at the bottom, with older ones folded
  into "{n} more". The list is a live region; a failure's or a warning's text
  is an alert. Folded messages are not in the list, so a visually hidden
  live line says how many are folded and that the button shows them. A warning is drawn in the warning colours.
  On the projects page it holds the PDF worker's error, the problem outside a
  project (a refused import or projects folder, projects that could not be
  read, a change that failed, a project open in another tab, and the like;
  `pageFailures` in useMessages.ts), the notice that the folder holds another
  account's projects, which shows at each load, on choosing the folder and
  after Reopen, and the files not added.
- `useMessages` (useMessages.ts): the messages, each from where it is kept:
  the open document's line per stage or its refusal, none while a run goes;
  its last step while that removed a value, with Undo and "Only here", for nine seconds (`showsFor`), longer while it has the
  pointer or the focus;
  its dropped findings with Run, one
  for each sentence (a model stage cut off before any page has Dismiss only), the PDF worker's error (a refused cleaned file, or the
  engine stopping, whether or not a document's pages show), why the document
  in front can't be shown (its original is missing), "Making
  and checking the cleaned file…" (in Pseudonymise "the pseudonymised file")
  while an apply runs, the checked file's
  line, whose counts are of the marks the file was made from, the ticked
  findings among them (`SessionState.writtenMarks`), a download that saved nothing, a failed save, a problem outside the
  project, the open document's marks still flagged new, after an approval that
  it landed ("Lease.pdf is approved."), the warnings of the check on its
  last file (`useWarnings`), and the reading's: each joined
  document's pages not read, as it joined and again as each run of Auto on
  it ends, beside Auto's result ("Pages 4, 5 and 9 of scan.pdf were
  not read. Draw boxes on them by hand.", or "scan.pdf could not be read. Draw
  boxes by hand, or remove it and add it again."), and why the queue stopped,
  with "Try again" (`errors.ts:unreadText`, `errors.ts:stoppedText`; section
  16), and the waiting documents whose run could not start (`errors.ts:notRunText`),
  and how many files need a password (`errors.ts:needPasswordText`), again only as more join. A new occurrence comes with a new id.
- `useFindings`, `Findings`, `OpenReview`, `StageStatus` (useFindings.ts): reads `detection` from
  the state for the open document and the project's run in progress, and wraps `detection.run` and `detection.stop`.
  It gives where each stage is and its notice, for the list's sections; the open review's findings, with
  `findings.setPlaces`, sent to the review of the stage that holds the finding; and the selected
  finding whose edge handles the pages show, with the place gone to last: `select` puts focus on
  its first handle, as the row's link does, `show` leaves focus where it
  is, for a click on the page, a step through its places or its cross taking
  focus, and `deselect` selects none. For a
  dropped findings review's notice `findings.dismissNotice` (`DroppedNotice`).
  `messageLines` decides which lines about a stage's last run the message area
  shows (one, the pattern stage's, when neither
  stage found anything), for both the message area and the end of a run's
  announcement. It keeps the sentence for a refused run, but for a save that failed, which has a message of its own.
- `useSelected`, `Selecting`, `SelectedFinding` (useSelected.ts): the mark or
  the finding selected, one state that `useFindings` and `useMarks` share, so
  selecting either lets go of the other. A click on neither, on a page or
  beside the pages (`Workspace.tsx`), lets go of both. A finding selected from
  its row has its first edge handle take focus once (`takesFocus`), and not
  again when its row leaves the list and comes back. It is known by its place as
  found, not by its number, and a mark being made, or retyped, by hand lets go of
  it, so that places leaving the row never move the pages.
- `rowsOf`, `reviewOf`, `ValueRow`, `Review`, `OpenValues` (useReview.ts): the list. `rowsOf` makes one row for
  each value of its marks, its places left visible and its finding, in page order, and says its section, by what found
  it first, and whether a run found it since the last version. `reviewOf` gives what the panel and the pages do to a
  row: the engine's `review` commands, which name a row by its value's key and act on its marks and
  its finding as one step of undo, one place's tick, going to a place, and `press`, what the cross or the
  tick of a place on its page does. Rows of a One value merge are one `ValueRow`, with its `spellings` and its `merge`.
- `ReviewPanel` (ReviewPanel.tsx): the panel "Values": its heading, with a box that ticks or unticks every value and
  how many there are ("13", "14 values, 3 new"); the gate; and the three sections, or an approved document's rows by type
  alone. `WhereLine` is the one line at the top as it scrolls, "Pattern › Phone · 15"; the list's scroll padding
  keeps what focus or a click brings into view clear of it. Focus left nowhere as a phase or a run takes its control away goes to the
  heading; after a removal it goes to the next row, and after a retype to the row's type control in its new group.
  `RemovedValues` is the last section, "Removed · 8", folded, with Bring back for each; an approved document has none.
- `ReviewSection`, `newFirst` (ReviewSection.tsx): Manual, Pattern or Model: a heading that folds it and says how
  many values it has and where its stage is, its stage's notice, and its rows under a heading per type
  (`TypeGroups`), a type a run found something new for first.
- `ReviewRow` (ReviewRow.tsx): one value: its box (`TickBox`), a dash while some of its places are ticked; its name, a
  link that selects it, after "Mark again" or "New"; a picker of its types where Auto found several; its places, which
  open as a list, each with a box and the words around it, the arrows through them, and "9 not found by Auto", where the value stands and Auto
  did not find it, with one box; its ⋯ menu, with Spread, Change type, the main spelling where there are several, "Merge with…" or Split, and Remove; and its notes: why Auto found
  it, while it is selected, which merge made it (`marks.ts:mergeNames`), the other spellings of a One value merge ("also …"), "Partly hidden by", "From another document", "Made before versions",
  "Stays in this document". Delete removes the row. `foundPlaces.ts` numbers a finding's places, the found first, for
  the rows, the pages and the selection. `data-found` marks a row with an open finding, and `data-marked` one with marks; `data-text`,
  `data-identifier` and `data-places` give tests the finding's value, its identifier id and its number of
  places. While an edge of its place moves, its name follows (`liveEdge.ts`).
- `useMerging`, `Merging` (useMerging.ts), `MergeCard` (MergeCard.tsx): the places picked to merge
  (docs/designs/phased-workbench.md, section 5), the app's own state and never the engine's. Cmd or Ctrl with a click or
  Enter, or "Merge with…", picks the first; from then on a plain click or Enter picks a value or takes it out, on the
  page or in the list, and no cross or handle shows. A value picked in the list stands for one of its places: the pages show
  it (`Review.show`), its row says "Picked · 1 of 3", and the row's arrows and list of places move the pick (`movePick`, `stepPick`). The pill at the foot of the pages says how many are picked. Its button does the likeliest merge at once, named by it, or is
  "Merge…", which opens the ways over it, each with a picture and an "i"; the arrow beside it opens the others. The way last pointed at or
  focused (`choose`) stays chosen: it names the button, and `takesAll` says that a One value merge shows every place of each value as
  picked. The main spelling and the type picked in the card are the pill's too (`OneValueChoice`). Escape closes the ways, then cancels. In tests a way is `[data-option]` and its button `[data-way]`.
  "Other files" opens `OtherFiles` (OtherFiles.tsx, docs/designs/merge-across-files.md), the values the project's
  other files hide (`session.review.elsewhere`, read while values are picked), those most like the value picked first, with a search. With one
  of them picked the card has the One value merge alone, and the button is always "Merge…". `session.review.standInsOf` says which
  stand-in the merge has, and which files keep another: the card names them, and after the merge a message offers each a new version.
- `OutOfDateNotice` (OutOfDate.tsx): over an approved document's values, "Version 1 is outdated" (`SessionState.outOfDate`), with
  New version; the document list says "Outdated".
- `LiveEdgeContext`, `liveEdge` (liveEdge.ts): the text of a place whose edge is being moved, outside React's state, so that
  a drag renders one row's name and nothing else.
- `AskDialog` (AskDialog.tsx): a modal dialog in the centre of the view that
  asks one question, with Cancel focused, and another answer at the left end
  of the buttons' row when it has one.
  `RemoveDocumentDialog` (RemoveDocumentDialog.tsx) asks "Remove scan.pdf from
  this project?" with "Its marks go with it. This cannot be undone." and
  Remove (docs/designs/ocr-and-images.md, section 16); of a waiting file it says
  "The project's copy is deleted. Your own file stays where it is."
- `stepText`, `steppedText`, `showStepped`
  (undoSteps.ts): the words of undo and redo, for steps on marks
  (docs/designs/mark-during-review.md, section 3), for answers to proposals
  ("hide Dana Whitlock", "keep Dana Whitlock visible", "hide 3 values"), and
  inside a findings
  review (docs/designs/review-undo.md). The Undo and
  Redo buttons' hover text and description name the next step ("Undo: mark
  Jane Roe", "Undo: untick 7788 2211"); after each, a visually hidden live
  region in `ProjectView` says it ("Undone: mark Jane Roe"). The pages are brought to
  the step's place, and the mark there, if one is left, or the row the step
  changed, at its first place, is selected and its
  group opened, focus left
  where it was (`ProjectView.tsx:useHistory`).
  Redoing a Hide selects the first mark it made; undoing one, or a Keep
  visible either way, selects none. `useUndoKeys` takes the keys from any
  input that takes no text, such as a row's tick, and none while a modal
  dialog is open.
- `runLine`, `reviewLine`, `PanelNotice`, `droppedText` (RunNotices.tsx):
  the lines about each stage's run from the designs' wording tables, in the
  notification area and in the list's sections. The pattern stage's: "Stopped." or, for
  a failure, "The run ended early because of an error.", with the pages not
  searched; for a run that searched no page, the sentence for its code from
  `errors.ts`. The model stage's: "The model did not read pages 12 to 30.",
  "The model stopped at page 12 and did not read pages 12 to 30.", "The model
  found nothing more.", and the sentences for a model that could not be used,
  a stored model that was incomplete or damaged, and a stage cut off before it
  read a page. A text has no pages to name: "The model read 12 of 59 parts of the
  text." `readingText`: what a stage does in a text, "reading part 12 of 59", for the
  band and the list.
- `Menu`, `MenuItem`, `MenuSwitch` (Menu.tsx): a ⋯ button and its menu of items, for
  projects on Home and a row of the list (`boxed`, with a faint outline). `MenuSwitch` is a switch, with an "i"
  (`InfoHint`) if it is given a hint, and leaves the menu open. `SwitchTrack` (SwitchTrack.tsx) draws it, and the settings' switches. An item may have lines
  under its label (`detail`), and a reason it is off (`why`), shown and described.
- `PhaseBand`, `stepsOf` (PhaseBand.tsx): the band under the top bar
  (docs/designs/phased-workbench.md, section 2, and the owner's decisions of
  25 December 2026): the open document's name, one line of three steps, Auto,
  In review and Approved, each step's state in words for a screen reader and
  drawn with a mark (a tick, its number, or a dashed circle for "Marked by
  hand" and "Auto skipped"), a few words on the current step only, and right after them the phase's buttons. The steps are not buttons. Each change of the current step is
  announced, not each change of its words, so a run's pages are not read out.
  The line into a step is thick and takes the done colour once it is reached.
  `TabLine`: the band's line, at its height, while the Stand-ins tab or a
  restored reply's is in front: the tab's name and what it holds.
- `BandActions`, `Band`, `DownloadChoices` (BandActions.tsx): the band's buttons: at Auto, Run Auto and Skip; while a
  run goes, Stop; while a document at Auto waits for its run, "Take out of queue"; in review, Approve, off with its reason while values wait,
  a check runs or a place is lost, and in a later draft
  "Discard draft" beside it, which asks first; and in Approved,
  Download, always on, a menu of the last version's files, Redacted,
  Pseudonymised or Both (.zip), whatever the switch shows, with slice 1's line
  while values wait; on a text Copy is the main button, with Download beside it.
- `VersionsMenu` (VersionsMenu.tsx): the top bar's menu of a
  document's versions, newest first, each under its number, date and size,
  with the same three downloads. It shows also for a document
  that can't be opened.
- `zipStored` (zip.ts): a ZIP archive of files stored whole, with no
  compression, made in the browser: Download's "Both".
- `ApproveDialog`, `changesText` (ApproveDialog.tsx): the approval's dialog
  while a plan is open (docs/designs/phased-workbench.md, section 7): its title
  names the version, one line counts what changes ("3 newly hidden, 1 no
  longer hidden", "3 values hidden" for a first version, "Nothing has
  changed."), then how many other documents will need checking, and under
  "Removed from this file" the plan's `removed` kinds, one line each in the
  design's Appendix A.3 words and order. A line says "Making the file…", with
  no amount, while the file is made, then "The file is ready." or the check's
  warnings, or why it couldn't be written, when only Cancel is left. Its
  Approve works once the file is ready, and says so for a screen reader;
  Cancel works until the record is being written. Once a confirm lands it
  gives `onApproved` the plan's document, for the message; a failed save
  keeps the dialog open with the reason.
- `ProposalGate`, `focusGate` (ProposalGate.tsx): the gate at the top of the
  list, while the open document is past Auto and has
  proposals. Its heading says "These values are hidden in other documents",
  and nothing says which document hides a value; Hide all stands beside it.
  An accent bar down its left edge sets it apart from the marks, and its
  values stand under a heading per type (`TypeGroups`), as the marks do. Each row shows the
  value, or for a part of an image its picture cut from the drawn page, its
  type (the one the document marks it with, when it marks it already) and
  "2 places", with "partly hidden here"
  for a value already marked; a click on it goes to its first place. Its
  arrows (`PlaceArrows`) step through its places in page order: each step
  selects the row (`aria-current`), brings the place into view, and the page
  draws it stronger (`Workspace` holds the place shown). Hide, filled, and Keep
  visible, outlined alike beside it, but for a value the document already marks, call
  `session.proposals.answer`; they are disabled while marks can't be changed
  and while the cleaned pages show. `focusGate` puts focus on the heading. The
  gate's words sit in one constant, to change easily.
- `ProposedPlaces`, `samePlace` (ProposedPlaces.tsx): the open document's
  proposed places on each page, outlined faintly and dashed in the accent
  colour, apart from the red of marks and findings, the one stepped to from
  the gate filled (`data-proposed="current"`). `samePlace` tells two
  places of one value apart, a box by its page and box.
- `useDownloadRules` (DownloadWarning.tsx): Download and the values hidden in
  other documents. Only an approved document downloads, never a preview,
  and it always does: the press opens one line, "2 values
  hidden in other documents are readable here.", with Download anyway and
  Check, which brings the gate forward, or after a failed check "Couldn't
  check against your other documents." with Download anyway and Try again.
  While it is still checked, the press waits, Download `aria-disabled`, and
  then downloads or asks, unless another document came in front or the
  document stopped being approved meanwhile.
- `LabelExport`: the ground-truth label form.
- `WaitingFiles` (WaitingFiles.tsx): the project's files that are not documents,
  in two groups above the documents, "Need a password (7)" and "Can't be used
  (1)", each file with Remove (docs/designs/password-protected-pdfs.md, sections 9 and
  10). It uses the list's own `FileName` and `RemoveButton` (Explorer.tsx). In
  the first group one row at a time has its `PasswordField`, with a tick box that
  uses the password for all the files; the others have "Enter password". What the
  last password came to is said in the group (`SectionNotice.tsx:Notice`), under
  the field or under the title, and by a polite live region above the groups.
- `PasswordField` (PasswordField.tsx): one locked file's password,
  tried with Enter: a text field that CSS masks, outside any form, since Chrome
  offers to save a real password field's text, with an eye icon that shows it.
  What is typed stays in the DOM
  field, in no state and no attribute, and leaves it only as `onPassword`'s
  argument. It is read-only, not disabled, while a password is tried or no
  document can be added, and then says why.
- `usePasswords` (usePasswords.ts): which locked files can be given a password
  (all, or past the free limit those removed before), `tryPassword`, for one file
  or for every one, what the last came to, and `clear`, which the next thing the
  user does calls.
- `DocumentTabs`, `tabId`, `DOCUMENT_PANEL_ID`, `Explorer`, `explorerWidth`,
  `useTabs`, `Tab`, `tabKey`: the tab row and the document list, which a
  `Splitter` resizes and whose names show in full on hover; each PDF being
  added shows there at once with "Preparing…". A document still being read has a row of
  its own, which cannot open it: "Waiting to be read", which moves it to the
  front of the queue when clicked, "Reading page 7 of 20", counting its pages
  with pictures ("Reading the image" for an image file), "Paused while Auto runs" while a run's model stage keeps the
  OCR worker ended (T17), or "Not read yet" while the queue is stopped; the words are
  part of its name. Tabs open joined documents only, and an add opens none of
  those still to be read (T4). The list marks a document with a run
  going, "Auto is running" with a spinner, and one that waits for its run, "Waiting for Auto, next" or
  "2nd", with a cross that takes it out of the queue; the words are in the document's
  button, so they are part of its name. Beside a document's state a label
  says how it stands against the values hidden in the other documents: "3 to
  check", or "Couldn't check" with a Try again button
  named "Check <file> again" that calls `session.proposals.search`. Every row, joined or still being
  read, has a Remove button named "Remove <file>", shown while the row is
  hovered or holds focus, which asks before it removes the document. A tab is one of three kinds: a document,
  the Stand-ins tab, or a restore result. The Stand-ins tab is pinned first
  while the mode is Pseudonymise and has no close button; set to Redact, it
  goes and the document tab behind it shows. Only document tabs are
  remembered per project; a restore tab is there while its result is kept
  (`useRestore`), after the document tabs, in italics with Restore's icon,
  and closing it discards the result. Only a
  document tab opens a document in the engine; while another kind is in
  front, the document last in front stays open behind it.
- `useRestore`, `RestoreResult`, `Reply`, `RestoredNotice` (useRestore.ts):
  the project's restore results, in memory only, one per restore tab. A
  chosen file whose name ends in `.pdf` goes to the engine's `restore.pdf`,
  which restores it in the restore worker, and the restore worker lets it go
  when its tab closes (`restore.close`). Any other chosen file is read as UTF-8
  with any byte order mark kept, and refused as `not-plain-text` when it is not
  UTF-8; the engine's `restore.text` does the rest. A result is shown
  formatted for a pasted reply or a `.md` file, as plain text for a `.txt`
  file, and page by page for a PDF (`RestoredPdf`), and saved under
  `download.ts:restoredFile`'s name. `notice` is the last restore's count,
  for the notification area ("Restored 14 stand-ins. This result is not
  saved.", "Restored 1 stand-in. …", or "No stand-ins of this project were
  found. …"); `saveProblem` a save that failed. A pasted text with none of
  the project's stand-ins gets no result and is refused as `no-stand-ins`.
- `RestoreDialog` (RestoreDialog.tsx): Restore's modal dialog: the "Reply"
  text box, "Choose a file" for one `.txt`, `.md` or `.pdf` file, which restores at
  once, the open project's name, Cancel and Restore. A refusal shows in it,
  and opens no tab; that of a text with no stand-ins has a "Paste text"
  button, which takes the text to `PasteDialog`. Spell checking is off in it. Tab goes round its controls; closing gives focus back to
  what had it.
- `PasteDialog` (PasteDialog.tsx, docs/designs/text-documents.md, section 2):
  "Paste text into “…”", or into a new project, which `App.tsx:startWithText` makes: the text, counted against `mostCharacters`, and its
  name. `ProjectView.tsx:useAddFiles` opens the dialog and adds the text as a `.txt` file
  (`incomingFiles.ts:pastedFile`), and the dialog closes only once the document
  is in the project; a refusal (`errors.ts:pasteRefusalText`) shows in it and
  the text stays. Spell checking is off in it, as an online one sends text out.
- `useCopying`, `CopyTextButton`, `CopyNote` (useCopying.ts, CopyText.tsx): Copy
  of an approved text, the band's main button: a menu of its pseudonymised
  and its redacted text, off until the check against the other documents has
  ended, since a copy must start within a press. The clipboard is handed a promise of
  the version's file, which Chrome waits for. One copy runs at a time and
  shows on whichever text is in front; one that fails is said until a copy
  works, as the clipboard may still hold the raw text.
- `useCopied`, `CopyIcon` (useCopied.ts, CopyIcon.tsx): "Copied" and its tick for
  two seconds after each copy, shared with the restore tab.
- `RestoreTab`, `restoreIcon` (RestoreTab.tsx): Restore's icon, an arc that
  turns back counter-clockwise, an arrow head of one upright and one level
  stroke with its corner at the arc's end, and a dot in the centre
  (decisions 54 and 61); a restore tab's view: "This
  result is not saved." for as long as it is open, with, for a restored
  text, an icon button "Copy restored text" at the line's right that puts the
  text on the clipboard as it would be saved, shows a tick and "Copied" for
  two seconds and tells a screen reader "Restored text copied." (decision 63;
  a copy that fails says so in the notification area), then the result in a
  focusable article named by its tab, as `RestoredMarkdown`, for a `.txt`
  file as it is, with each restored value in a `mark`, or for a PDF as
  `RestoredPdf`.
- `RestoredPdf` (RestoredPdf.tsx): a restored PDF's pages, one under another,
  each drawn by the restore worker (`restore.page`) once it nears the screen,
  with `PageImage` from `PageView.tsx`. When a page can't be drawn, as after
  the restore worker stopped, the app's sentence for the error shows above
  them.
- `RestoredMarkdown` (RestoredMarkdown.tsx): the only file that imports
  `react-markdown` and `remark-gfm`. Its rehype plugin wraps nothing that
  runs or loads: raw HTML becomes text, a link becomes its text followed by
  its address, an image its description and address, all as plain spans. For
  display, each restored value is put between U+E000 and U+E001 (the reply's
  own are removed first), and what lies between them becomes a `mark`; in
  code and in addresses they are removed and nothing is highlighted (D14).
- `StandInsTab`, `reachText` (StandInsTab.tsx): the Stand-ins tab's view: one
  row per stand-in in use, from the state's `standIns` (stand-in, spellings
  with its own first, type, places and documents), a search box that filters
  by stand-in or spelling, ignoring case, the empty line before any stand-in
  is in use, and the sentence for `stand-ins-unreadable` when the table
  can't be read. The rows sit under a header row per type, which folds. Linking takes two steps: "One value merge", on a row
  whose type has another row, makes that stand-in the survivor; the other rows
  of its type then show a tick box, and "Link 2 stand-ins into PERSON_1"
  confirms (`session.standIns.link`); Cancel or Escape leaves without
  linking. A spelling that is not the stand-in's own has "Split off"
  (`session.standIns.split`), but one that a One value merge in a document's list brings (`isMerged`), which is split there; the tab names no file. Focus moves to the first tick box, then back to
  the survivor's button; a status line, for screen readers only, says each
  step and what a link or a split did.
- `StandInMarks` (StandInMarks.tsx): on the pseudonymised pages, a dotted
  underline at the box the engine reports for each stand-in written
  (`writtenStandIns`), drawn by the app over the page. A stand-in written on
  our OCR layer is underlined along its line: its box is the bounds of the
  band it leans in, and the word of the original page's text it starts at
  gives the line's direction, so a cleaned page asks for that text too
  (`usePageImages`). Each is a button named
  by its stand-in; hover, keyboard focus or a click shows its spellings, its
  type and its places, which are also its description; Escape, leaving or
  blurring hides them.
- `PlacesToggle`, `NotSpread`, `PlaceArrows`, `PlaceList`, `RowMenu` (PlaceTicks.tsx): the parts of a row, some shared
  with the gate's: "3 places", "1 of 3 places" while some are left
  visible, or "3 places, left visible" while none is ticked, which opens the list; a crossed-out signal; the arrows,
  "‹ 2 / 3 ›", which go through the places, at the line's end; each place with a box and the
  words around it (`surroundings.ts`), or its page until its text is here; and Spread, Change type and Remove.
  Pointing at or focusing a row draws one mark of it strong on its page, the one selected or else
  its first, and a step or a press on its title moves it there. The row of the
  value clicked on its page, or stepped to, is tinted and brought into view.
- `Tool`, `MIN_BOX_POINTS`, `Pending`, `pagesLabel` (marks.ts): the mark tool
  type, the smallest box size (3 pt), the shape of a mark that waits for its
  type, and the page-range label. `markShapes(target, page, text)`: where a mark
  is drawn on a page, each word of our OCR layer it covers by that word's quad,
  which leans with its line, and its other letters by one upright box a line
  (docs/designs/ocr-and-images.md, T25).
- `useMarks`, `Marks`, `MarkFocus` (useMarks.ts): the pending mark, the
  highlight, the mark selected by a click on its page or a step, the type
  options, and add, add all (a search's Mark all) and link
  through the `Session`.
  `MarkFocus` is the part the pages and the list share.
- `useKeptInView` (useKeptInView.ts): a row brought into view when it is
  selected from elsewhere. A click on the page scrolls it to the top of its
  list as well (`pageGeometry.ts:showRowAtTop`).
- `groupByType`, `useFolded`, `TypeGroups`, `GroupToggle` (TypeGroups.tsx):
  rows in a group per type, in `typeOrder`, each under a button that folds
  it, "Person · 3". `useFolded` keeps which are folded by name, a section's among them.
- `stepFrom`, `StepArrow`, `stepArrows` (PlaceSteps.tsx): which place a step goes to, and the up and
  down arrows of the search bar.
- `download`, `savePdf`, `saveCleaned`, `keptFileName`, `saveZip`, `restoredFile`, `saveRestored`
  (download.ts): `keptFileName` names a cleaned file as `saveCleaned` saves it,
  for a .zip's entries, and `saveZip` saves the .zip; download a Blob through a local object URL, save a PDF through
  `showSaveFilePicker` and `writeWhole`, save a cleaned file as
  `<base>-<ending>` in its format, a PDF or for a document made from an image
  file a PNG, JPEG or WebP image (docs/designs/ocr-and-images.md, G23), name a
  restored reply (`<name>-restored.<ending>`, or `Restored reply.md` for a
  pasted one) and save it as UTF-8 the same way.
- `useWarnings` (useWarnings.ts): the warnings of the check on the last file
  written for the document in front (docs/designs/warn-never-refuse.md), from
  the state's `warnings`: one message for each finding, in the warning tone and
  staying with its document, one more for those past the cap, and the boxes of
  those not dismissed, which `Workspace` highlights (`data-warned`) on the
  original pages and the cleaned ones alike. Dismissing a warning puts away its
  highlight; the next file of the document brings its own warnings, or none.
- `warningText`, `moreWarningsText`, `outputFile` (errors.ts): what each
  finding of the check says: that the file was made, what was found and on
  which page, and what to do.
- `errorText`, `notPlainText`, `RestoreRefusal`, `restoreRefusalText`
  (errors.ts): the sentence the user sees for an `EngineError`; and why a
  restore opened no tab, the engine's refusal or a chosen file that is not
  UTF-8 (`not-plain-text`), with its sentence. `downloadQuestion`,
  `downloadFailedText` and `downloadProgress`: the download's sentences.
- Engine hooks: `useEngineState`, `useEngineError`, `useProblem`,
  `engineStatus`, `useDocumentInEngine`, `useUndoKeys`.
- `useSaid` (useSaid.ts): what the visually hidden live region in `ProjectView`
  says of each new hand mark ("Marked Heron", "Marked a box") and of each undo
  and redo, a space added to every other one so the same words are said twice.

### Viewer and marking

- `PageList`, `PAGE_LIST_PADDING`, `PageView`, `PageLink`, `Thumbnails`,
  `thumbnailsWidth`: the page list, one page frame with its canvas and mark
  layer, links to a page or mark, and the thumbnail strip. One transparent surface over each page takes
  the pointer (`usePointerMarking`), whenever the engine takes marks, a file
  being made or the PDF worker stopped included. A click selects the mark or
  the found value under it, whose tab it brings forward and whose row it scrolls to the top of its panel, or
  none; each has a cross (`PlaceBadges`) after the surface that removes the value at every place ("Remove
  …"), and a place left visible, drawn with a thin outline, a tick before it that takes it back ("Tick …",
  `useReview.ts:reviewOf`). The
  surface presses a cross on a click, and a drag that starts on it draws or
  selects as anywhere else.
- `TextSheet`, `IsText` (TextSheet.tsx, docs/designs/text-documents.md, section 4):
  a text document's one sheet, or its cleaned text's, drawn from
  `DocumentHandle.sheet` in place of a page's picture: each word at its stored box,
  on canvases no higher than 1,000 CSS pixels, of which only those near the pane are
  there. `IsText` tells the parts of the workspace that name a page that there is
  none to name. While the cleaned text shows, the find bar searches it in place of the
  original, whose letters stand elsewhere (`Workspace.tsx:useSearched`). A text has no Pages button, page list or tools: text is always
  selected (`Workspace.tsx:toolOn`).
- `targetUnder`, `foundOn`, `PageTargets`, `PageTarget`, `Under`, `CrossId`
  (pageTargets.ts): what lies under a point of a page, in the order of
  docs/designs/mark-during-review.md, section 4: a mark's cross, a found
  value's, then the mark or found value whose box there is smallest.
- `FoundValues` (FoundValues.tsx): the open findings review's values
  on a page, every place of each, the ticked ones dashed and the unticked ones thin, which only draw. `pressFound` is what the page's surface
  does with a press on one: a click, or a drag with Select text, selects the
  finding at that place and scrolls its row to the top of the list; its cross removes the value, and the tick on an unticked
  place takes them all back while none is ticked, else that place alone. A drag that starts on an
  unticked place, or on one Auto did not find, still selects text (`usePointerMarking.ts:onFoundValue`).
- `PlaceBadges`, `badgesOf`, `badgeArea`, `onBadge` (PlaceCross.tsx): the small circle in the outline's colour, and the tick beside it,
  diagonally above a mark's or found value's end, in a 24-pixel click area
  whose corner is on that of its first box, or below it on a page's first line
  (`badgeArea`); shown while it is pointed at, selected or focused. It takes no
  pointer: the page's surface presses it, and only while it shows.
- `useFindBar`, `FindBar` (useFindBar.ts), `useSearch`, `SearchBar`,
  `shownOf` (SearchBar.tsx), `search`, `SearchMatch` (search.ts) and
  `SearchMatches` (SearchMatches.tsx): search and mark
  (docs/designs/search-and-mark.md). Ctrl or Cmd+F, or the toggle "Find" beside the zoom controls,
  opens a find bar over the pages of the document in front; it closes by
  Escape, its close button, or when another tab comes to the front, and the
  text last searched for is kept in a ref, so typing re-renders nothing above
  the open document. The bar asks for every page's text and finds the text
  typed, once it holds 3 characters other than white space, by the spread's
  rules but inside words too (`engine/model/match.ts:findAnywhere`; spreading
  keeps to whole words), deferred so typing stays quick; it counts the
  matches and those a mark covers whole,
  steps through them by its arrows and Enter or Shift+Enter, and says which
  pages have no text. Matches are outlined in blue on their pages, the one
  stepped to filled and kept in view; a marked one keeps its red mark alone.
  Mark all (`useMarks.addAll`, `session.marks.addAll`) marks the letters of
  every match not yet marked, none inside a marked value, with the type
  chosen, one step of undo, and is disabled with
  the reason while marks can't be changed. The count, each step and what was
  marked are said in visually hidden live regions.
- `EdgeHandles`: the start and end handles of the value selected, at each of its places on a page (`EdgePlace`),
  ticked or not (`useReview.ts:Review.edges`): sliders that the arrow keys move a letter at a time and the pointer drags,
  with the span outlined. The engine hears of a move once: on letting go, or half a second after the last arrow key, sooner
  on a press elsewhere, another key, or as the focus leaves. A press on a control of another row waits for its release,
  as the rows would move from under the pointer. The edge with keyboard focus is a thicker bar, with no box around it.
- `Splitter`, `PanelWidth`: resize a side panel by drag or arrow keys.
- `TypePicker`, `PICKER_WIDTH`: the combobox that picks a mark type or adds a
  custom one. For a new mark (`here`, `PickHere`) "Hide where?" stands above the types: one pill, "All 4
  places" or "Only this", which Shift+Enter takes too; "Already hidden." shows under them when it holds
  (`useMarks.ts:useStanding`).
- `useZoom`, `MIN_ZOOM`, `MAX_ZOOM`, `ZoomControls`: zoom from 0.25 to 3, fit to
  width, Ctrl or Cmd with + - 0, and Ctrl+wheel or pinch.
- `usePageImages`, `RenderDetail`, `useImages`, `useWhenVisible`: request page
  renders and text when pages come into view, and the document's placed images.
- `CSS_PIXELS_PER_POINT`, `PageScale`, `fittingScale`, `pointOnPage`,
  `pageFrameId`, `markElementId`, `showMark`, `showPlace`, `showIfOutOfView`, `frameToShow`, `boxStyle`, `quadStyle`, `drawingScale` (pageGeometry.ts): page coordinates
  and DOM ids; `quadStyle` places a leaning box by its upper start, turned with its line;
  `drawingScale` is the pixels a point a page is drawn at for a detail.
- `newBox`, `boxStep` (keyboardMarking.ts), `useKeyboardMarking`,
  `usePointerMarking`: box marking by keyboard and pointer, and what a press
  of the pointer on a page means, decided by what is under it as the button
  goes down.
- `useTextSelection`, `TextSelecting` (useTextSelection.ts) and `missingPages`,
  `selectionTarget`, `wordAround`, `nextWord`, `wordOnNextLine`, `firstWordIn`,
  `extend` (selection.ts): one text selection for the whole document, which can
  span pages. It is drawn as its mark would be (`markShapes`), so on a scan
  it leans with its words while it is dragged.

## Invariants

### Where data goes

- The only network requests a file in this folder makes are the account
  calls in `account/client.ts`: the check-in (`GET /api/v1/account`), the
  claim (`POST /api/v1/documents/claim`, whose body is the new documents'
  random ids and one flag), the sign-out (`POST /api/v1/auth/signout`), the
  tour's answer (`POST /api/v1/account/tour`, whose body is `{ tour }`,
  `answered` or `hidden`), and
  "Your plan"'s read (`GET /api/v1/billing/plan`) and cancel
  (`POST /api/v1/billing/cancel`, with no body), each to the app's own origin
  with the session cookie the browser adds and no referrer. There is no XHR, `sendBeacon`, WebSocket or EventSource. The
  browser also fetches the font files that `main.tsx` imports, which are
  bundled assets served from the app's own origin, and the tour fetches its
  two demo files, `/demo-letter.pdf` and `/demo-invoice.pdf`, of the built files; the service worker
  fetches the app's built files; none carries document data. Sign-in and
  payment are page navigations to `/api/v1/auth/...` and
  `/api/v1/billing/...`, which the server sends on to Auth0 or Razorpay;
  "Change payment method" opens `/api/v1/billing/payment-method`, and "Invoice"
  `/api/v1/billing/invoice/<invoice>`, in a new tab with no referrer, and the
  server sends that tab on to Razorpay's page.
  Coming back, `?payment=` is read once and removed from the address, and
  the check-ins that follow carry nothing of it. Outputs leave only as local
  saves: `download.ts:download` uses an object URL, and `download.ts:savePdf`
  and `saveCleaned` use `showSaveFilePicker` with `writeWhole`. Both have a comment saying
  "nothing is uploaded".
- `useTabs.ts:storageKey`: sessionStorage holds "document ids, never anything
  from a document"; no other kind of tab is stored.
- A text pasted to be added is held in `PasteDialog`'s state until it is a
  document; no request carries it or its name (`tests/e2e/network.spec.ts`). A
  copy of an approved text goes to the computer's clipboard only.
- A pasted reply, a chosen text file and a restore result are held in
  `useRestore`'s state only: nothing saves, stores or sends them, and a
  reload loses them. A restore tab holds no link and no image element: an
  address can hold a restored value, and a click or a load would send it to
  that site (`RestoredMarkdown.tsx:highlighter`). Its download is the
  restored text with nothing added.
- The Stand-ins tab and the underlines show only what the engine publishes:
  `standIns` and `writtenStandIns`. Stand-ins are never shown in the marks
  panel.
- `keyValue.ts`: IndexedDB holds the picked folder handle of each account and
  the account's record, with its address and number of free documents left, and
  the random ids of the documents a visitor added.
  `withStore` closes the database after each use.
- `useDocumentInEngine` asks again for a document whose open was refused with
  `busy-updating`, once the update lets it open.
- `errors.ts:errorText` returns the worker's own `error.message` unchanged when
  it has one. Otherwise it uses the app's fixed sentence for `error.code`, which
  fills in only `name`, `doing` and `file` from `error.data`. A code with no
  sentence returns undefined, so nothing is shown. The worker decides what
  `error.message` holds.
- `useEngineError.ts:failed`: a request failure is shown only when it carries a
  sentence the worker wrote.

### Approval and output

- `ApproveDialog.tsx:HeadsUp`: approval needs an explicit confirm, which calls
  `session.approval.confirm(planId)`. Approve has the focus when it opens, so
  Enter confirms once the file is ready. Cancel or Escape calls
  `session.approval.cancel(planId)`, until the record is being written.
- `useCleanedView.ts`: on an approved document the eye shows its last
  version's kept file (`versions.show`), whatever the settings are now, and
  Download saves that version's file in the mode shown (`versions.file`),
  named `<file>-v2-redacted` or `-pseudonymised`; the pseudonymised file is
  made the first time it is shown or downloaded, and kept, so the eye shows it
  at once and a download afterwards gives back the same file. Each version in the menu downloads the same way, the latest
  asking first as the band's Download does. A pseudonymised file's warnings
  show as messages as it is made or downloaded (`versionWarnings`, `useFileWarnings`),
  beside the preview's own. The pages shown are the kept
  file's only while the engine still holds it (`shownVersion`): making
  another version's file drops it, and it is shown again. New version turns
  the eye off, so the draft can be marked.
- `ApproveDialog.tsx:Removed` shows kinds only, from fixed sentences: never a
  value or a count.
- `useCleanedView.ts:download`: the file saved is always the bytes
  `session.output.bytes()` gives at that moment, which the engine gives only
  for a file that matches the marks and the appearance as they are; while it
  refuses, the marks as they are are applied again, and a refusal of the
  apply saves nothing. Nothing records that a file was saved. Chrome opens
  its save dialog only soon after a click: when it refuses (`SecurityError`),
  nothing is saved and the notification area asks for a second press ("The
  cleaned file is checked…", in Pseudonymise "The pseudonymised file is
  checked…"), which saves the file already checked.
- `Workspace.tsx:Workspace`: marking is allowed only while the original pages
  show and the engine takes marks (`can.mark`), as it does during a run, a findings
  review and the making of a file, and once the PDF worker has stopped. Marks
  are not drawn over the cleaned pages.
- While a document's findings review is open, its found values' spans
  are drawn on the pages apart from the marks (`FoundValues`), their boxes worked
  out from the viewer's page text, and not over the output. Other documents
  stay as they are.
- The notification area is an `aria-live` list, not a status, so the top
  bar's page status stays the only one. It stays in place across documents,
  so a message that comes with opening one is still read out. Focus left with nowhere to go as a run starts, such as after a notification's Run, goes to
  Stop, and as a run ends or a phase changes to the list's heading (`ReviewPanel.tsx:useFocusAfterPhase`). Dismissing a message moves focus to the next message's first
  button, or else to the list's heading (`Workspace.tsx:focusSidePanel`).
  Opening a document moves no focus.
- Theme (`theme.ts`, `ThemeChoice.tsx`, `styles.css`): Light, Dark or System,
  a switch of three `menuitemradio`s in the account menu that leaves the menu
  open. Light or Dark is kept in this browser and set as `data-theme` on the
  root before the first render; System keeps nothing, so the page follows the
  computer's setting, live. Every colour token is `light-dark(day, night)`,
  and a document's page (`.page-sheet`: the page, its thumbnail, a restored
  page) stays white with its marks in the day's colours. What the app opens on
  a page (`.app-theme`: the type picker, a stand-in's details) and the page's
  focus outline take the app's theme. A choice made in one tab shows in the
  others.
- Focus outline (`styles.css`): every focused control under keyboard focus
  draws the accent outline, except a text box (any `input` that takes text,
  and `textarea`), which draws none by mouse or keyboard; its caret shows
  focus (decision 53).
- Focus: the eye and the download icon are never disabled while their own work
  runs, so they keep focus; they are `aria-disabled` then, and a press is
  ignored (Download's also waits, so only one save runs at a time). Focus
  stays on the eye when it is pressed; Download is the next control.
- `BandActions.tsx` Approve, and `TopBar.tsx:ExportLabels`: both are disabled while
  busy. The eye, while off, and Download are too, and both work with no
  marks: the document then downloads as its working copy.
- A file the check found something in is given out: Preview shows it and
  Download saves it with no other click, but for the warning that the file
  shows values hidden in other documents (`DownloadWarning.tsx`), and each finding's warning says what
  and where, with pages counted from 1, its boxes highlighted on its page
  (`useWarnings`, through `Workspace`, `PageList` and `PageView`, as
  `data-warned`) until its Dismiss or the document's next file. A refused
  cleaned file, with no file written or a rule switched to refuse, says why in
  the sentence `errors.ts` gives its code, with pages counted from 1
  (`useEngineError.failed` keeps a writer refusal, which has no message). Its
  boxes are highlighted on its page (`Workspace.tsx:refusedBoxes`, as
  `data-refused`) until the refusal's Dismiss in the notification area, or the
  next apply. A lost mark's row in the list says
  "Mark again"; marking its letters again replaces it.
  While a project's documents are prepared again for this build, the status
  line says "Updating documents…" (`ProjectView.tsx:statusText`).
  `ProjectView.tsx:useEditing` defines busy as: a mark waits for its type, or
  the engine cannot apply. Approve is also disabled while the engine cannot
  approve, as during the document's run of Auto mode or while it has a
  proposal to answer (`approveRefused`, `BandActions.tsx`); the eye and
  Download are not.
- The download warning names the values in the app only, in its dialog
  (`DownloadWarning.tsx:warningOf`).

### Projects folder

- Every store the engine gets is the signed-in account's folder, named by
  its id, or `visitor/` in the browser's own storage for a visitor (`projectsFolder.ts:userFolder`): a subfolder of a picked folder
  or of the browser's own storage, or the picked folder itself when its name
  is the account's id, so a person who picks the account's folder, as Finder
  shows it, gets no second folder inside it. The picked folder is remembered
  per account (`projectsFolder.ts:rememberedFolder`), and on each later visit
  the same rule finds the account's folder in it. The downloaded model stays in
  `models/` at the top of the browser's storage, where the workers read it.
- `useProjectsFolder.ts:firstStore`: a remembered folder is used only when
  `queryPermission({mode:'readwrite'})` is `'granted'` and `stillThere()` is
  true. Otherwise the page waits for the user to reopen it, or reports it
  missing. With no remembered folder, projects live in the account's subfolder
  of the browser's own storage. If
  reading the remembered folder or working out the first store throws, the
  engine starts with no store and the problem `projects-read-failed` is shown
  (`useProjectsFolder.ts:useProjectsFolder`).
- `useProjectsFolder.ts:chooseFolder`: a picked folder whose name has the
  shape of another account's id is refused (`errors.ts:folderProblemText`),
  and nothing is made in it. Otherwise it is adopted only after
  `library.folders.check()` succeeds and the folder is not a single project's
  own folder; only then is the account's subfolder made in it.
  `projectsFolder.ts:otherAccounts` reports whether the folder in use holds
  another account's subfolder with a project in it, and Home says so. In the
  account's own folder it reports none: the folders beside it are out of the
  page's reach. `pickProjectToImport` asks for `'read'` access only.
- `App.tsx:useOpenProject`: if `session.close()` fails, the project stays open.
- `ProjectView.tsx:useFlushOnLeave`: the session is flushed on `pagehide` and on
  unmount.

### The gate, the record and the service worker

- `visitor/` is one account's once `visitor.json` beside it names that account,
  and nobody's while that file cannot be read, is of a later version, or says
  the folder is being deleted: no account lists it, nobody is asked about it, and
  no visitor's app opens in it (`useProjectsFolder.ts:inBrowser`,
  `account/visitor.ts:someoneSignedIn`).
- No store is opened and no project shown until the gate has a visitor, or an
  account that may use the app: a free or paid answer from the server, or with no answer
  a kept record whose signature checks against `account/keys.ts` and whose
  good-until has not passed (`account/state.ts:nextGate`). A lapsed account
  sees only the pay page.
- A page or another account replaces a running app only after the app's
  leave step has saved and closed the open project; while that step fails,
  the app stays (`account/useAccount.ts`). A trip to payment or to a new
  release runs the same step, but the project stays on screen, unchanging
  and inert, until the browser leaves, so no projects page shows in between
  (`App.tsx`).
- The record is stored as the exact text the server sent. A lapsed answer
  and every sign-out forget it; a sign-out the server did not answer also
  forgets the account's remembered folder, as on a shared computer.
- The service worker is registered only for an account
  (`account/AccountGate.tsx`), never answers `/api/` or `/models/`, and the
  app never reloads for a new release by itself, but for the update page.
  `pnpm build --mode remove-worker` registers none (server/README.md, "The
  emergency release").

### Geometry and marking

- Marks, boxes and selections are in PDF points.
  `CSS_PIXELS_PER_POINT = 96/72`. `pointOnPage` clamps to the page. Page
  indexes start at 0, and DOM ids and labels add 1 (`page-N`).
- `fittingScale` never goes above printed size.
- A box becomes a mark only if both sides are at least `MIN_BOX_POINTS`
  (`usePointerMarking.ts:onPointerUp`). Keyboard resizing never goes below that
  size (`keyboardMarking.ts:boxStep`).
- When `tool` is undefined (the cleaned pages, or an approval under way), a page takes no
  marks (`PageView.tsx`, `useKeyboardMarking.ts:onKeyDown`).
- `selection.ts:selectionTarget` returns undefined when a page's text is
  missing. `useTextSelection.ts:markWhenReady` waits for the text before it
  marks.

### Page images

- A text document has none: `usePageImages.ts:show` asks for its text alone.
- Pages are drawn from engine RGBA pixels as `ImageData`. `PageView.tsx` puts
  them straight onto its `<canvas>` with `putImageData`. `Thumbnails.tsx` puts
  them onto an `OffscreenCanvas`, then scales that onto its `<canvas>` with
  `drawImage`. The viewer creates no object URLs and no `<img>` elements.
- `usePageImages.ts`: images of the `'original'` and `'output'` sources are
  kept apart. A change of output clears the output images. At most
  `MAX_FINE_PAGES = 6` pages are kept at detail 2. A finer image is kept over a
  coarser one that arrives after it (`usePageImages.ts:withImage`). When a page
  is evicted from detail 2, its image and its requests are dropped
  (`usePageImages.ts:forget`), so it can be drawn again at detail 1.
- `pageGeometry.ts:drawingScale`: a page is drawn at `detail` times its
  printed size at the screen's pixel ratio, lowered so that the drawing holds
  at most 50 million pixels (`MOST_DRAWN_PIXELS`). An image file of 40 million
  pixels is a page of as many points. `usePageImages.ts:show` asks for renders
  at that scale, and `PageView.tsx:useSharpImage` judges an image sharp enough
  by it. Marks and selections are placed as shares of the page, so they land
  on the same pixels at any scale.

## Side Effects

- Engine state changes go through the `Session`. Marks: `marks.add`, `addAll`,
  `setHidden`. The list's rows: `review.setTicked`, `retype`, `setReach`, `remove` and `skip`. Proposals: `proposals.answer` and `proposals.search`. Also `labelling.link`, `labelling.exportGroundTruth`
  (`ProjectView.tsx:saveLabels`), `documents.add`,
  `output.apply` and `bytes`, `restore.text`, `approval.plan`, `confirm` and `cancel`,
  `history.undo` and `redo`, `choices.save` (`ProjectView.tsx:useAuto`), `flush`, and
  `close` (`App.tsx:useOpenProject`).
  Library calls: `projects.create`, `open`, `rename`, `duplicate`, `archive`,
  `remove`, plus `folders.check`, `folders.importFrom`, `folders.switchTo` and
  `settings.update`. The model: `model.download` and `model.remove`
  (`App.tsx`). The viewer
  only reads: `viewer.open`, `render`, `pageText`, `images`.
- File System Access: `showDirectoryPicker` with ids `localguard-projects`
  (readwrite) and `redactorator-import` (read); `queryPermission` and
  `requestPermission`; `showSaveFilePicker` (projectsFolder.ts,
  useProjectsFolder.ts, download.ts).
- IndexedDB: database `redactorator` v1, store `handles`, keys
  `projects-folder/<account id>` (keyValue.ts, projectsFolder.ts),
  `account-record` (account/record.ts) and `visitor-documents`
  (account/visitor.ts).
- sessionStorage: `redactorator:tabs:<projectId>` (useTabs.ts) and
  `reopen-project/<account id>`, or `reopen-project/visitor` (account/reopen.ts). localStorage:
  `account-sign-out-pending` while a sign-out waits for the server
  (account/client.ts), `tour-demo/<account id>`, or `tour-demo/visitor`, the id of the tour's
  demo project while it lives (account/tourKept.ts), and `theme`, "light" or "dark" when
  one is chosen in the account menu (theme.ts). For a visitor,
  `visitor-steps-sent`, the steps sent (account/steps.ts), and
  `visitor-offer-shown` (account/useCleanedResult.ts), and `visitor-tour`, the
  answer to the tour's offer, until the first account (account/tourKept.ts). For both, `usage-data-off`
  while usage data is off (account/steps.ts).
- Network: the account calls of `account/client.ts`; the step counts of
  `account/steps.ts`; the demo files' fetches from the app's own origin; page navigations to
  `/api/v1/auth/start` and `/api/v1/billing/checkout`, and new-tab
  navigations to `/api/v1/billing/payment-method` and
  `/api/v1/billing/invoice/<invoice>`; the service worker's registration (`sw.js`) and
  its fetches of the built files (serviceWorker.ts).
- `navigator.storage.persist()`, only when projects are kept in the browser
  and at least one exists (`useProjectsFolder.ts:keptInBrowser`).
- History: `pushState` and `replaceState` through `App.tsx:navigate`, to
  `#project=<id>` when a project opens and to the bare address with no hash
  (`homeAddress`) when it closes or cannot be opened, plus a `popstate`
  listener (App.tsx).
- Local reads of the user's files: `File.arrayBuffer()` (incomingFiles.ts), and
  `webkitGetAsEntry` with `readEntries` (DropZone.tsx).
- Labelling mode downloads `<name>.truth.json` through `download`
  (`ProjectView.tsx:saveLabels`). It reads marks only: a value Auto found gets
  a link id once it is a mark, after Approve and New version.
- DOM: canvas drawing, IntersectionObserver, ResizeObserver, pointer capture,
  global keydown listeners (`useZoom.ts`, `useUndoKeys.ts`), a non-passive
  wheel listener on the pages pane (`useZoom.ts`), a `requestAnimationFrame` loop that
  scrolls during a text drag, `scrollIntoView`, focus moves, and modal dialogs
  and popovers.

## Verification

- Run: `pnpm test`
