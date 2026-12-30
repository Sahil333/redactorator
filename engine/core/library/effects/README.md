# Library effects

## Overview

The asynchronous work behind the Library's commands: listing projects, opening,
creating, changing, importing and moving them, and saving settings. Each effect
takes a `LibraryHost` (see [`../host.ts`](../host.ts)), reads and writes the
store through [`engine/core/stored/projects.ts`](../../stored/README.md), and
reports what happened by dispatching `LibraryChange`s
([`../changes.ts`](../changes.ts)). The facade in [`../facade.ts`](../facade.ts)
calls these effects after its gate allows a command.

## Interface

- `refresh.ts`
  - `refresh(host): Promise<Result<void>>`: dispatches `refreshStarted`, then
    lists the projects in the current store and dispatches `listed`. With no
    store it lists nothing and resolves ok. A failed list dispatches
    `problemRaised` with `projects-read-failed` and resolves to that error
    (`refresh.ts:listAgain`).
  - `projectSummaries(store)`: the projects in a store as list rows (mark,
    approved and document counts, and how many files need a password;
    `unreadable` for problem entries). Home's first list, from `move.ts`, uses
    it too.
  - `readFailed`: the `projects-read-failed` error.
- `open.ts`
  - `openProject(host, listed, store, demo?): Promise<Result<Session>>`: locks a
    listed project, reads it again with its table of stand-ins and whether a
    newer release keeps a record of it (`stored/projects.ts:hasNewerRecord`),
    clears the folders of waiting files that joined or did not finish
    (`stored/waiting.ts:clearLocked`), what a removed document's deletes and a
    waiting file's cut-short add left (`session/effects/remove.ts:clearRemoved`)
    and the unlocked copies of no document (`clearUnlocked`), none while that
    record is there, lists the waiting files, opens a Session that holds the
    lock, the table, `newer` and that list, and dispatches `opened`. The
    close callback it gives the Session dispatches `closed` and refreshes the
    list. With `demo`, for the tour's project alone, the Session has a model of
    its own, always ready (`../../detect-client/demoModel.ts`).
  - `raised(host, error)`: dispatches `problemRaised` and returns the error as
    a failed `Result`.
- `create.ts`: `createFrom(host, files, store, demo?)`: runs intake on the chosen
  files within the allowance's budget, dispatching `createProgress` as it
  starts on each chosen document, creates a project of those that were added and that the
  allowance grants once they are written (`keepClaimed`), and of those that need
  a password (`stored/waiting.ts:writeWaiting`), named by `newName`
  from the store as it is then, refreshes the list, and opens it. It returns
  the optional `session` and the `refused` files. When the allowance grants
  none and no file waits, no project is left and every written file is refused with
  `free-limit` or `count-unreachable`; that is not the `change-failed`
  problem, which stays for real failures. `demo` goes to `openProject`. `newName(projects)`:
  "Unnamed (n)", the lowest n no listed project, archived ones included, has
  as its name.
- `manage.ts`: `whileLocked(host, listed, store, change)`: runs `change` on
  the project as it is stored now, only while this tab holds its lock. After
  the re-read it dispatches `changeStarted`. Once `change` ends, it refreshes
  the list.
- `import.ts`: `importInto(host, from, into)`: reads a picked project folder,
  claims its documents from the allowance with `allOrNothing`
  (`allowedClaimed`), and copies it into the store only when every one is
  granted. It maps the reasons it was not imported to `import-projects`,
  `import-missing`, `import-damaged`, `import-newer`, `import-failed`,
  `count-unreachable`, or `import-over-limit`, whose data holds `needed` and
  `left`. It
  dispatches `imported` on success and refreshes the list either way.
- `move.ts`: `loadStore(host, store, adoptFrom, name)`: optionally moves
  projects in from `adoptFrom`, then reads the store's projects and settings
  and dispatches `storeLoaded` (or `storeLoadFailed`). `storeLoaded` carries a
  `settings-damaged` or `settings-newer` problem when the settings can't be
  read (`move.ts:settingsProblems`). It returns the names of projects that
  were left behind. Moving in dispatches `moveStarted` when the source holds
  any project (`move.ts:moveIn`).
- `settings.ts`: `settingsWriter(host)`: returns an effect factory that saves
  settings one write after another.

## Invariants

- A project is opened or changed only while this tab holds its lock. When the
  lock is not free, `open-elsewhere` is raised, with `doing` set to `"open it"`
  or `"change it"` (`open.ts:openProject`, `manage.ts:whileLocked`).
- The project is read again under the lock. If the read throws, the lock is
  released and `projects-read-failed` is raised. If it finds no project, an
  unreadable one or a different project id, the lock is released,
  `project-gone` is raised and the list is refreshed (`open.ts:openProject`,
  `manage.ts:whileLocked`).
- `whileLocked` releases the lock in a `finally`, even when `change` throws. A
  thrown error becomes a `change-failed` problem (`manage.ts:whileLocked`).
- `openProject` releases the lock and refuses with `busy-moving` or
  `session-open` if, while the project was read, the store changed or another
  Session opened. Otherwise the opened Session keeps the lock until it closes
  (`open.ts:openProject`).
- The table of stand-ins is read together with the project record
  (`../../stored/standIns.ts:readStandIns`). A project with no table opens
  with an empty one. One whose table is refused, comes from a later build or
  can't be read opens all the same, with the table `"unreadable"`; after
  `opened`, which clears every problem, `stand-ins-unreadable` is raised with
  the file's path as `file`. It stays until the project closes
  (`open.ts:openProject`, `../../problems.ts:problems`).
- `openProject` takes the project over to format 4 first, or brings its record
  to this build's reader (`../../stored/projects.ts:inRecord`), then removes
  version folders the record does not name. After `opened` it raises
  `earlier-release` when an earlier release changed the project's
  `project.json` since it was taken over, once, and `approve-again` when it was
  just taken over with an approved document (`open.ts:notices`;
  docs/designs/phased-workbench.md, section 10).
- With a later format's record in the project's folder, `project-5.json` or
  later, `openProject` clears nothing a removed document left and removes no
  version folder, and raises `newer-release` after `opened`. The Session it
  opens deletes no file of a removed document either.
- Only the newest list lands. A list result is dispatched only when
  `library.list.started` is unchanged since that list began
  (`refresh.ts:listAgain`).
- Settings writes are chained one after another so that the latest change lands
  last. They are skipped when there is no store or when the settings part is not
  `writable`, as with settings from a newer version. A failed write dispatches
  `problemRaised` with `settings-save-failed` (`settings.ts:settingsWriter`).
- `createEnded` is always dispatched, in a `finally`. A thrown error becomes a
  `change-failed` problem, and the refused files are still returned
  (`create.ts:createFrom`).
- A failure while moving projects in is reported as `not-moved`, and each
  project left behind is reported as `left-behind` (`move.ts:moveIn`).

## Side Effects

- Reads, writes and removes files in a `Store` through `stored/projects`
  (`createProject`, `readProject`, `listProjects`, `importProject`,
  `moveProjects`, `loadSettings`, `saveSettings`), and reads a project's
  table of stand-ins through `stored/standIns` (`readStandIns`).
- Acquires and releases project locks through `host.lock` (`LockPort`).
- Sends chosen files to intake over the PDF worker and the host's image codec
  through `host.intake` (`create.ts:createFrom`).
- Opens a Session through `openSession` from `engine/core/session/facade.ts`
  (`open.ts:openProject`).
- Dispatches `LibraryChange`s to the engine root through `host.dispatch`.

## Verification

- Run: `pnpm test`
- `open.test.ts` opens a project with no table, a readable table, a damaged
  one, a later build's, one that can't be read and one that is not UTF-8, and
  checks the Session's table and the notice. Its PDF client and image codec
  answer nothing.
