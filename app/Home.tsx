import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { Refusal } from "../engine/api/errors";
import type { Creating, LibraryState, ProjectSummary } from "../engine/api/state";
import { useSignedIn } from "./account/AccountGate";
import { AccountMenu } from "./account/AccountMenu";
import { PlanNotice } from "./account/PlanNotice";
import { DropZone } from "./DropZone";
import { needPasswordText } from "./errors";
import type { ChosenFile } from "./incomingFiles";
import { Menu, MenuItem } from "./Menu";
import { PasteDialog, pasteIcon } from "./PasteDialog";
import { notAddedMessages } from "./NotAdded";
import { Notifications, type Message } from "./Notifications";
import { PickFiles } from "./PickFiles";
import { Spinner } from "./Spinner";
import { ScreenFrame } from "./ScreenFrame";
import type { Waiting } from "./useProjectsFolder";

/** The page's heading, which takes focus when the last message in the notification area is dismissed. */
const HOME_HEADING_ID = "home-heading";

/** Puts focus on the projects page's heading, once the page shows. */
export const focusHome = () => requestAnimationFrame(() => document.getElementById(HOME_HEADING_ID)?.focus());

/** A project on the list that can be read. */
type Listed = Extract<ProjectSummary, { readonly id: string }>;

type Unreadable = Extract<ProjectSummary, { readonly unreadable: string }>;

interface ProjectActions {
  readonly onOpen: (listed: Listed) => void;
  readonly onRename: (listed: Listed, name: string) => void;
  readonly onDuplicate: (listed: Listed) => void;
  readonly onArchive: (listed: Listed, archived: boolean) => void;
  readonly onDelete: (listed: Listed) => void;
}

interface HomeProps extends ProjectActions {
  /** The engine's Library; undefined until the engine starts. */
  readonly library: LibraryState | undefined;
  /** The remembered folder, when the page can't use it until the user acts. */
  readonly waiting: Waiting | undefined;
  /** How many times the folder in use was found to hold projects made by another account; undefined while it holds none or the note was dismissed. */
  readonly otherAccounts: number | undefined;
  /** Puts the note about another account's projects away until a folder is found to hold them again. */
  readonly onDismissOthers: () => void;
  readonly status: string;
  /** The page's failures, for the notification area: the PDF worker's error and the problem outside a project. */
  readonly failures: readonly Message[];
  /** The files chosen that were not made into a project, for the notification area. */
  readonly refused: readonly Refusal[];
  /** Forgets refused files whose message was put away. */
  readonly onForget: (dismissed: readonly Refusal[]) => void;
  readonly onFiles: (files: readonly ChosenFile[]) => void;
  /** Starts a project with a pasted text and opens it; resolves with why it did not, if it did not. */
  readonly onPasted: ComponentProps<typeof PasteDialog>["onAdd"];
  /** Whether the user put off moving the projects into a folder, on this visit. */
  readonly later: boolean;
  readonly folder: FolderActions;
}

/** Where the projects are kept, as Home tells the user. */
type Whereabouts =
  | { readonly kind: "browser" }
  /** In the picked folder; or, before that, moving the projects into it or opening it again. */
  | { readonly kind: "moving" | "opening" | "folder"; readonly name: string }
  | Waiting;

function whereabouts(library: LibraryState | undefined, waiting: Waiting | undefined): Whereabouts | undefined {
  if (waiting !== undefined || library === undefined) return waiting;
  const { place, phase } = library;
  if (place.kind === "none") return undefined;
  if (place.kind === "folder" && (phase === "moving" || phase === "opening")) return { kind: phase, name: place.name };
  return place;
}

interface FolderActions {
  readonly onChoose: () => void;
  readonly onReopen: () => void;
  readonly onLater: () => void;
  /** Copies in a project folder, say one from another computer. */
  readonly onImport: () => void;
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const problemText: Record<Unreadable["unreadable"], string> = {
  damaged: "Its project file is damaged, so it can't be opened. Start a new project with its documents.",
  newer: "It was saved by a newer version of LocalGuard AI. Reload the page to open it.",
};

const button = "rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk";
// A file input is hidden inside its label, so the label shows its focus.
const pickFocus = "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent";
const mainButton = `cursor-pointer rounded-md bg-primary text-white hover:bg-primary/85 has-disabled:cursor-not-allowed has-disabled:opacity-50 ${pickFocus}`;

/** A blank sheet's outline, and a line of text on it, for the pictures of the steps. */
const sheetOf = (x: number, y: number, width: number, height: number) => <rect x={x} y={y} width={width} height={height} rx="1.5" className="fill-white stroke-rule" />;
const lineOf = (x: number, y: number, width: number, fill = "fill-rule") => <rect x={x} y={y} width={width} height="3" className={fill} />;

/** Each step's picture: a page added, then marked, then cleaned. */
const pictures = {
  add: (
    <>
      {sheetOf(8, 10, 34, 44)}
      {sheetOf(22, 6, 34, 44)}
      {sheetOf(36, 2, 34, 44)}
      {lineOf(41, 10, 20)}
      {lineOf(41, 16, 16)}
      {lineOf(41, 22, 20)}
      <circle cx="66" cy="44" r="9" className="fill-pass" />
      <path d="M66 39.5v9M61.5 44h9" className="stroke-white" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  review: (
    <>
      {sheetOf(10, 4, 44, 50)}
      {lineOf(16, 10, 30)}
      <rect x="15" y="16" width="24" height="5" className="fill-accent-wash stroke-accent" strokeDasharray="2 1.5" />
      {lineOf(16, 25, 28)}
      <rect x="15" y="30" width="18" height="5" className="fill-none stroke-field" strokeDasharray="2 1.5" />
      {lineOf(16, 39, 26)}
      <rect x="15" y="44" width="22" height="5" className="fill-mark-wash stroke-mark" />
      <rect x="60" y="15" width="8" height="8" rx="1.5" className="fill-accent" />
      <path d="M61.8 19l1.8 1.8 3-3.4" className="fill-none stroke-white" strokeWidth="1.4" />
      <rect x="60" y="29" width="8" height="8" rx="1.5" className="fill-white stroke-field" />
    </>
  ),
  approve: (
    <>
      {sheetOf(14, 4, 40, 50)}
      {lineOf(20, 11, 28)}
      <rect x="19" y="18" width="22" height="5" className="fill-ink" />
      {lineOf(20, 27, 26)}
      <rect x="19" y="33" width="16" height="5" className="fill-ink" />
      {lineOf(20, 42, 24)}
      <circle cx="62" cy="16" r="8" className="fill-pass" />
      <path d="M58.5 16l2.5 2.5 4.5-5" className="fill-none stroke-white" strokeWidth="1.8" />
      <path d="M62 33v13M57 41.5l5 5 5-5" className="fill-none stroke-ink" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
};

/** The steps of the work, as the home page shows them (owner, 25 December 2026: option C); the words are easy to change here. */
const steps: readonly { readonly title: string; readonly text: string; readonly picture: keyof typeof pictures }[] = [
  { title: "Add documents", text: "Drop the files of one client or case.", picture: "add" },
  { title: "Review what to hide", text: "Auto finds personal data. You check it, correct it, and mark what it missed.", picture: "review" },
  { title: "Approve and download", text: "Approve, then download the cleaned file.", picture: "approve" },
];

/** One strip from start to end: each step's picture and words, with an arrow between them. */
function Steps() {
  return (
    <ol className="flex flex-col gap-4 rounded-xl border border-rule bg-paper-raised p-5 sm:flex-row sm:items-center">
      {steps.map((step, index) => (
        <li key={step.title} className="flex flex-1 items-center gap-3">
          {index > 0 && (
            <span aria-hidden="true" className="hidden text-2xl text-ink-muted sm:block">
              →
            </span>
          )}
          <span className="flex flex-1 items-center gap-3 sm:flex-col sm:gap-2 sm:text-center">
            <svg aria-hidden="true" viewBox="0 0 80 56" className="h-[84px] w-[120px] shrink-0 rounded-md bg-paper p-1">
              {pictures[step.picture]}
            </svg>
            <span className="flex flex-col gap-0.5">
              <span className="font-display font-semibold text-base">{step.title}</span>
              <span className="text-ink-muted">{step.text}</span>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

const card = "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-accent/25 bg-accent-wash px-4 py-3";

/** What a visitor is told of where their projects are, with and without any (docs/designs/try-before-sign-in.md, section 3). */
const visitorsKept = "Kept in this browser only. Nothing is uploaded. Anyone who uses this browser can open them.";

/** Where the projects are kept, when that asks something of the user: a folder to pick, or Chrome's permission again. */
function FolderCard({ where, later, folder, canChoose }: { readonly where: Whereabouts | undefined; readonly canChoose: boolean } & Pick<HomeProps, "later" | "folder">) {
  if (where === undefined || where.kind === "folder" || (where.kind === "browser" && later)) return null;
  if (where.kind === "moving" || where.kind === "opening") {
    return (
      <p role="status" className={card}>
        {where.kind === "moving" ? `Moving your projects into “${where.name}”…` : `Opening “${where.name}”…`}
      </p>
    );
  }
  const name = where.kind === "browser" ? "" : where.name;
  const { title, text, action, onAction } = {
    browser: {
      title: "Keep your projects in a folder on this computer",
      text: "Right now they live inside Chrome, which can delete them when you clear site data. In a folder, they are ordinary files you can see, copy and back up.",
      action: "Choose a folder for projects",
      onAction: folder.onChoose,
    },
    reopen: {
      title: "Reopen your projects folder",
      text: `Your projects are in “${name}”. Chrome asks again before this page can use it.`,
      action: "Reopen your projects folder",
      onAction: folder.onReopen,
    },
    missing: {
      title: "Your projects folder can't be found",
      text: `“${name}” may have been moved, renamed or deleted. Choose it again where it is now.`,
      action: "Choose a folder for projects",
      onAction: folder.onChoose,
    },
  }[where.kind];
  return (
    <section aria-label={title} className={card}>
      <div className="min-w-0 flex-1">
        <p className="font-display font-semibold text-base">{title}</p>
        <p className="text-ink-muted">{text}</p>
      </div>
      <button type="button" disabled={!canChoose} onClick={onAction} className="rounded-md bg-primary px-3.5 py-1.5 text-white enabled:hover:bg-primary/85 disabled:opacity-50">
        {action}
      </button>
      {where.kind === "browser" && (
        <button type="button" onClick={folder.onLater} className="rounded-md px-3 py-1.5 text-ink-muted hover:bg-paper-sunk">
          Later
        </button>
      )}
    </section>
  );
}

/**
 * The notice that the folder in use holds projects this account can't see, so its list is not taken
 * for all there is; `found` counts the times the folder was found to hold them, so it shows again.
 */
const otherAccountsNotice = (found: number, onDismiss: () => void): Message => ({
  id: `other-accounts-${found}`,
  tone: "info",
  text: "This folder also holds projects made by another account. Sign in with that account to see them.",
  staysOnOpening: true,
  onDismiss,
});

function EmptyHome({ canAdd, canImport, onFiles, onPaste, folder, where }: {
  readonly canAdd: boolean;
  readonly canImport: boolean;
  readonly onFiles: HomeProps["onFiles"];
  /** Opens "Paste text". */
  readonly onPaste: () => void;
  readonly folder: FolderActions;
  readonly where: Whereabouts | undefined;
}) {
  const isVisitor = useSignedIn().user.state === "visitor";
  const link = "underline hover:text-ink disabled:opacity-50";
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-8">
      <h2 id={HOME_HEADING_ID} tabIndex={-1} className="font-display font-semibold text-3xl text-balance">
        Hide personal data across a whole project
      </h2>
      <Steps />
      <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-field bg-paper-raised p-8 text-center">
        <p className="font-display font-semibold text-xl">Drop PDFs, images or text files here to start a project</p>
        <div className="flex flex-wrap justify-center gap-2">
          <PickFiles label="Choose files" disabled={!canAdd} className={`${mainButton} px-4 py-2`} onFiles={onFiles} />
          <PickFiles label="Choose a folder" folder disabled={!canAdd} className={`${button} cursor-pointer has-disabled:opacity-50 ${pickFocus}`} onFiles={onFiles} />
          <button type="button" aria-haspopup="dialog" disabled={!canAdd} onClick={onPaste} className={`${button} disabled:opacity-50`}>
            Paste text
          </button>
        </div>
        <p className="text-ink-muted">{isVisitor ? visitorsKept : "Kept on this computer only. Nothing is uploaded."}</p>
        <PlanNotice className="text-ink-muted" />
      </div>
      {/* Kept inside Chrome, as after its site data is cleared: an existing projects folder can be opened. */}
      {where?.kind === "browser" && !isVisitor && (
        <p className="text-center text-ink-muted">
          Already keep your projects in a folder on this computer?{" "}
          <button type="button" disabled={!canAdd} onClick={folder.onChoose} className={link}>
            Open your projects folder
          </button>
        </p>
      )}
      <p className="text-center text-ink-muted">
        Moving to this computer from another?{" "}
        <button type="button" disabled={!canImport} onClick={folder.onImport} className={link}>
          Import a project
        </button>
      </p>
    </div>
  );
}

function RenameField({ name, onDone }: { readonly name: string; readonly onDone: (name: string | undefined) => void }) {
  const [value, setValue] = useState(name);
  return (
    <input
      aria-label="Project name"
      autoFocus
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onDone(value.trim() === "" ? undefined : value.trim());
        if (event.key === "Escape") onDone(undefined);
      }}
      onBlur={() => onDone(undefined)}
      className="h-8 min-w-0 flex-1 rounded border border-field bg-field-fill px-2 font-display font-semibold text-base"
    />
  );
}

const tile = "min-h-24 rounded-lg border p-3";
const projectTile = `${tile} flex flex-col gap-1 border-rule bg-paper-raised`;

/** A project on Home. While projects move into a folder, it can't be opened or changed. */
function ProjectTile({ listed, actions, can }: { readonly listed: Listed; readonly actions: ProjectActions; readonly can: LibraryState["can"] }) {
  const [renaming, setRenaming] = useState(false);
  return (
    <li className={projectTile}>
      <div className="flex items-start gap-2">
        {renaming ? (
          <RenameField
            name={listed.name}
            onDone={(name) => {
              setRenaming(false);
              if (name !== undefined && name !== listed.name) actions.onRename(listed, name);
            }}
          />
        ) : (
          <button
            type="button"
            disabled={!can.open}
            onClick={() => actions.onOpen(listed)}
            className="min-h-6 min-w-0 flex-1 truncate text-left font-display font-semibold text-base enabled:hover:underline disabled:text-ink-muted"
          >
            {listed.name}
          </button>
        )}
        <Menu label={`Actions for ${listed.name}`} disabled={!can.manage}>
          <MenuItem label="Rename" onSelect={() => setRenaming(true)} />
          <MenuItem label="Duplicate" onSelect={() => actions.onDuplicate(listed)} />
          <MenuItem label={listed.archived ? "Unarchive" : "Archive"} onSelect={() => actions.onArchive(listed, !listed.archived)} />
          <MenuItem label="Delete" onSelect={() => actions.onDelete(listed)} />
        </Menu>
      </div>
      <span className="text-ink-muted">
        {plural(listed.documents, "document")} · {plural(listed.marks, "mark")}
      </span>
      <span className="text-ink-muted">
        {listed.approved} of {listed.documents} approved
        {listed.needPassword > 0 && ` · ${needPasswordText(listed.needPassword)}`}
      </span>
    </li>
  );
}

function UnreadableTile({ entry }: { readonly entry: Unreadable }) {
  return (
    <li className={projectTile}>
      <span className="font-display font-semibold text-base">A project that can't be read</span>
      <span className="text-mark">{problemText[entry.unreadable]}</span>
      {/* Its name is in the file that can't be read; the folder is how to find it on disk. */}
      <span className="truncate text-ink-muted">Folder “{entry.folder}”</span>
    </li>
  );
}

const newDocumentIcon = (
  <svg aria-hidden="true" viewBox="0 0 20 24" className="h-6 w-5 shrink-0 fill-none stroke-ink-muted stroke-[1.5] [stroke-linecap:round]">
    <rect x="1" y="1" width="18" height="22" rx="2" />
    <path d="M6 12h8M10 8v8" />
  </svg>
);

/** The first tile, which shows that PDFs can be dropped on the page; clicking it chooses them, and its icon at the right opens "Paste text". */
function NewProjectTile({ disabled, onFiles, onPaste }: { readonly disabled: boolean; readonly onFiles: HomeProps["onFiles"]; readonly onPaste: () => void }) {
  const hintId = useId();
  return (
    <li className="relative flex">
      <PickFiles
        label="New project"
        describedBy={hintId}
        disabled={disabled}
        onFiles={onFiles}
        className={`${tile} flex flex-1 cursor-pointer pr-14 items-center gap-3 border-dashed border-ink-muted bg-paper hover:bg-paper-raised has-disabled:cursor-not-allowed has-disabled:opacity-50 ${pickFocus}`}
      >
        {newDocumentIcon}
        <span className="flex flex-col">
          <span className="font-display font-semibold text-base">New project</span>
          <span id={hintId} className="text-ink-muted">
            Drop or choose PDFs, images or text files
          </span>
        </span>
      </PickFiles>
      <button
        type="button"
        aria-label="Paste text"
        title="Paste text"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={onPaste}
        className="absolute inset-y-0 right-3 my-auto grid size-8 place-items-center rounded-md border border-rule bg-paper-raised enabled:hover:bg-paper-sunk disabled:opacity-40"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d={pasteIcon} />
        </svg>
      </button>
    </li>
  );
}

const addingText = ({ at, of }: Creating) => `Adding ${at} of ${plural(of, "document")}…`;

/** The project being made of the files chosen, until it opens. */
function CreatingTile({ creating }: { readonly creating: Creating }) {
  return (
    <li className={projectTile}>
      <span className="flex items-center gap-2 font-display font-semibold text-base">
        <Spinner />
        <span className="truncate">{creating.name}</span>
      </span>
      <span className="text-ink-muted">{addingText(creating)}</span>
    </li>
  );
}

const byName = (a: Listed, b: Listed) => a.name.localeCompare(b.name);

/** The projects in use and the archived ones, each by name, and those that can't be read. */
function sortEntries(projects: readonly ProjectSummary[]) {
  const current: Listed[] = [];
  const archived: Listed[] = [];
  const unreadable: Unreadable[] = [];
  for (const entry of projects) {
    if ("unreadable" in entry) unreadable.push(entry);
    else (entry.archived ? archived : current).push(entry);
  }
  return { current: current.toSorted(byName), archived: archived.toSorted(byName), unreadable };
}

const tiles = "grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3";

/** The projects as tiles, after `children`: the tiles that come first. The archived ones fold away. */
function ProjectTiles({ projects, actions, can, children }: {
  readonly projects: readonly ProjectSummary[];
  readonly actions: ProjectActions;
  readonly can: LibraryState["can"];
  readonly children: ReactNode;
}) {
  const { current, archived, unreadable } = sortEntries(projects);
  return (
    <>
      <ul className={tiles}>
        {children}
        {current.map((listed) => (
          <ProjectTile key={listed.folder} listed={listed} actions={actions} can={can} />
        ))}
        {unreadable.map((entry) => (
          <UnreadableTile key={entry.folder} entry={entry} />
        ))}
      </ul>
      {archived.length > 0 && (
        <details className="flex flex-col gap-2">
          <summary className="cursor-pointer text-ink-muted">Archived ({archived.length})</summary>
          <ul className={`${tiles} mt-2`}>
            {archived.map((listed) => (
              <ProjectTile key={listed.folder} listed={listed} actions={actions} can={can} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** Asks before a project is deleted for good. */
function DeleteDialog({ listed, onDelete, onClose }: {
  readonly listed: Listed;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[26rem] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-scrim/30"
    >
      <div className="flex flex-col gap-3">
        <h2 id={titleId} className="font-display font-semibold text-lg wrap-anywhere">
          Delete “{listed.name}”?
        </h2>
        <p>This can't be undone.</p>
        <div className="flex justify-end gap-2">
          <button type="button" autoFocus onClick={() => dialogRef.current?.close()} className={button}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onDelete();
              dialogRef.current?.close();
            }}
            className="rounded-md bg-delete px-3.5 py-1.5 text-white hover:bg-delete/85"
          >
            Delete project
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Where the projects are kept, as the heading names it. */
function placeName(where: Whereabouts | undefined): string | undefined {
  if (where === undefined) return undefined;
  return where.kind === "browser" ? "Browser" : where.name;
}

/** The projects, under a heading that names where they are kept, with the folder card when it asks something of the user. */
function ProjectsPage({ library, where, later, folder, actions, onFiles, onPaste, making }: {
  readonly library: LibraryState | undefined;
  readonly where: Whereabouts | undefined;
  readonly actions: ProjectActions;
  /** The project being made of the files chosen, if any. */
  readonly making: Creating | undefined;
  /** Opens "Paste text". */
  readonly onPaste: () => void;
} & Pick<HomeProps, "later" | "folder" | "onFiles">) {
  const place = placeName(where);
  const isVisitor = useSignedIn().user.state === "visitor";
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id={HOME_HEADING_ID} tabIndex={-1} className="flex-1 font-display font-semibold text-2xl">
          Projects{place !== undefined && <span className="font-normal text-ink-muted"> / {place}</span>}
        </h2>
        {library?.projects !== undefined && (
          <button type="button" disabled={!library.can.import} onClick={folder.onImport} className={`${button} disabled:opacity-50`}>
            Import a project
          </button>
        )}
      </div>
      {isVisitor ? <p className="text-ink-muted">{visitorsKept}</p> : <FolderCard where={where} later={later} folder={folder} canChoose={library?.can.switchTo ?? false} />}
      <PlanNotice className="text-ink-muted" />
      {library?.projects !== undefined && (
        <ProjectTiles projects={library.projects} actions={actions} can={library.can}>
          <NewProjectTile disabled={!library.can.create} onFiles={onFiles} onPaste={onPaste} />
          {making !== undefined && <CreatingTile creating={making} />}
        </ProjectTiles>
      )}
      <details className="group">
        <summary className="cursor-pointer py-1 font-display font-semibold text-base">How it works</summary>
        <div className="mt-3">
          <Steps />
        </div>
      </details>
      {/* Once its card is put off, the one warning left that the browser can delete them. */}
      {where?.kind === "browser" && later && (
        <p className="text-ink-muted">Projects are kept in this browser on this device. Clearing this site's data in the browser deletes them.</p>
      )}
    </div>
  );
}

/**
 * "Paste text" on this page: its dialog while it is open, and what opens it. The dialog stands beside
 * the page's two views, as making a project switches from one to the other. The button that opened it
 * may have gone with its view; then the heading takes the focus.
 */
function usePasteStart(onPasted: HomeProps["onPasted"]) {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => {
    setIsOpen(false);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) focusHome();
    });
  };
  return { open: () => setIsOpen(true), dialog: isOpen && <PasteDialog projectName={undefined} initialText="" onAdd={onPasted} onClose={close} /> };
}

export function Home(props: HomeProps) {
  const { library, status, failures, refused, onForget, onFiles, folder, otherAccounts, onDismissOthers } = props;
  const projects = library?.projects;
  const where = whereabouts(library, props.waiting);
  const making = library?.creating !== undefined && library.creating.of > 0 ? library.creating : undefined;
  // The project being made of the files chosen on the empty screen shows as a tile among the projects.
  const empty = projects !== undefined && projects.length === 0 && making === undefined;
  const asking = where?.kind === "reopen" || where?.kind === "missing";
  const [deleting, setDeleting] = useState<Listed | undefined>(undefined);
  const pasting = usePasteStart(props.onPasted);
  const actions: ProjectActions = { ...props, onDelete: setDeleting };
  const { user, paymentMessages } = useSignedIn();
  return (
    <ScreenFrame
      header={
        <>
          <p role="status" className="text-ink-muted">
            {status}
          </p>
          {/* Mounted before any progress, so a screen reader announces the first count too. */}
          <p aria-live="polite" className="sr-only">
            {making !== undefined && addingText(making)}
          </p>
          <div className="ml-auto">
            <AccountMenu placement="under" />
          </div>
        </>
      }
    >
      <DropZone onFiles={onFiles}>
        {empty && <EmptyHome canAdd={library?.can.create ?? false} canImport={library?.can.import ?? false} onFiles={onFiles} onPaste={pasting.open} folder={folder} where={where} />}
        {!empty && (projects !== undefined || asking) && (
          <ProjectsPage library={library} where={where} later={props.later} folder={folder} actions={actions} onFiles={onFiles} onPaste={pasting.open} making={making} />
        )}
      </DropZone>
      <Notifications
        messages={[
          ...paymentMessages,
          ...failures,
          ...(otherAccounts === undefined ? [] : [otherAccountsNotice(otherAccounts, onDismissOthers)]),
          ...notAddedMessages(user, refused, onForget),
        ]}
        opening={undefined}
        right={0}
        onEmpty={() => document.getElementById(HOME_HEADING_ID)?.focus()}
      />
      {pasting.dialog}
      {deleting && <DeleteDialog listed={deleting} onDelete={() => props.onDelete(deleting)} onClose={() => setDeleting(undefined)} />}
    </ScreenFrame>
  );
}
