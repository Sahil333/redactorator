import type { ReactNode } from "react";
import type { DocumentDetection, DocumentProposals, OcrState, SessionState } from "../engine/api/state";
import { shownPhaseOf, type DocumentId, type Phase, type ProjectDocument } from "../engine/model/project";
import { nextNumber } from "../engine/model/versions";
import { queuePlace } from "./errors";
import { isAtAuto } from "./PhaseBand";
import { Spinner } from "./Spinner";
import type { PanelWidth } from "./Splitter";

// With the splitter beside it, 224 pixels.
export const explorerWidth: PanelWidth = { initial: 223, min: 160, max: 480 };

// The phases by the document list's words (docs/designs/phased-workbench.md, section 2).
const phaseLabel: Record<Phase, string> = { auto: "Not started", review: "In review", approved: "Approved" };

const phaseChip: Record<Phase, string> = {
  auto: "border-rule text-ink-muted",
  review: "border-accent/40 bg-accent-wash text-accent",
  approved: "border-pass/40 bg-pass-wash text-pass",
};

/** The chip's words: the phase, and for a draft of a later version which one. */
const chipText = (document: ProjectDocument) => `${phaseLabel[shownPhaseOf(document)]}${document.draft?.from === undefined ? "" : `, draft of version ${nextNumber(document)}`}`;

/** Auto mode's mark on a document (docs/designs/model-stage.md, Technical Plan, section 13): a run going on it, or its place in the queue. */
function AutoMark({ detection }: { readonly detection: DocumentDetection | undefined }) {
  if (detection?.waiting !== undefined) return <span className="text-xs text-ink-muted">Waiting for Auto, {queuePlace(detection.waiting)}</span>;
  if (detection?.run.state !== "running") return null;
  return (
    <span className="flex items-center gap-1 text-xs text-accent">
      <Spinner />
      Auto is running
    </span>
  );
}

/**
 * How a document stands against the values hidden in the project's other documents, as a small
 * label beside its state (docs/designs/phased-workbench.md, section 9): how many it shows, or that
 * it could not be checked. Nothing while it is checked, once it shows none, or at Auto, where its list asks nothing yet.
 */
function ProposalsLabel({ proposals }: { readonly proposals: DocumentProposals | undefined }) {
  if (proposals?.search === "failed") return <span className="text-[11px] leading-4 text-mark">Couldn't check</span>;
  const count = proposals?.values.length ?? 0;
  return count > 0 && <span className="rounded border border-accent/40 bg-accent-wash px-1 text-[11px] leading-4 text-accent">{count} to check</span>;
}

interface StateLabelsProps {
  readonly document: ProjectDocument;
  readonly detection: DocumentDetection | undefined;
  readonly proposals: DocumentProposals | undefined;
  /** Its last version is outdated. */
  readonly isOutOfDate: boolean;
}

/** Where a document stands, in small labels: its phase, what it has to check, and that its last version is outdated. */
const StateLabels = ({ document, detection, proposals, isOutOfDate }: StateLabelsProps) => (
  <span className="flex flex-wrap items-center gap-1">
    <span className={`rounded border px-1 text-[11px] leading-4 ${phaseChip[shownPhaseOf(document)]}`}>{chipText(document)}</span>
    {!isAtAuto(document, detection) && <ProposalsLabel proposals={proposals} />}
    {isOutOfDate && <span className="rounded border border-warn/40 bg-warn-wash px-1 text-[11px] leading-4 text-warn">Outdated</span>}
  </span>
);

/** Try again, for a document whose check against the other documents failed. */
function TryAgain({ file, onRetry }: { readonly file: string; readonly onRetry: () => void }) {
  return (
    <button type="button" aria-label={`Check ${file} again`} onClick={onRetry} className="mb-2 ml-3 rounded border border-rule px-2 py-0.5 text-xs hover:bg-paper-sunk">
      Try again
    </button>
  );
}

const stateText: Readonly<Record<Exclude<OcrState["documents"][number]["state"], "reading">, string>> = {
  waiting: "Waiting to be read",
  paused: "Paused while Auto runs",
  stopped: "Not read yet",
};

/** A document's file name, cut short where the list is too narrow for it, and in full on hover. */
export const FileName = ({ file }: { readonly file: string }) => (
  <span title={file} className="w-full truncate">
    {file}
  </span>
);

/** Where a document still being read is, in the words its row shows (docs/designs/ocr-and-images.md, section 16). */
function readingText(document: ProjectDocument, entry: OcrState["documents"][number] | undefined): string {
  if (entry?.state !== "reading") return stateText[entry?.state ?? "waiting"];
  return document.format === undefined ? `Reading page ${entry.page} of ${entry.of}` : "Reading the image";
}

/** Takes a waiting document out of the Auto queue: a cross at the end of the line that says it waits. */
function TakeOutButton({ file, onTakeOut }: { readonly file: string; readonly onTakeOut: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Take ${file} out of the queue`}
      title="Take out of queue"
      onClick={(event) => {
        // The cross goes with the press: its document's button, beside it, takes the focus.
        event.currentTarget.parentElement?.querySelector("button")?.focus();
        onTakeOut();
      }}
      className="absolute right-1.5 bottom-1 grid size-6 place-items-center rounded text-ink-muted hover:bg-paper-sunk hover:text-ink"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round]">
        <path d="M5 5l10 10M15 5 5 15" />
      </svg>
    </button>
  );
}

/** "Remove" on a file's row, which asks first (docs/designs/ocr-and-images.md, T40). */
export function RemoveButton({ file, onRemove }: { readonly file: string; readonly onRemove: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${file}`}
      title="Remove"
      onClick={onRemove}
      className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded text-ink-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-paper-sunk hover:text-ink"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d="M4 6h12 M8 6V4h4v2 M6 6l1 10h6l1-10" />
      </svg>
    </button>
  );
}

/**
 * A document still being read: it cannot be opened (T4). One waiting is moved to the front of the
 * queue when clicked (G8). Its state is part of its name, so a screen reader reads it.
 */
function ReadingRow({
  document,
  entry,
  onReadNext,
  onRemove,
}: {
  readonly document: ProjectDocument;
  readonly entry: OcrState["documents"][number] | undefined;
  readonly onReadNext: (id: DocumentId) => void;
  readonly onRemove: () => void;
}) {
  const waiting = entry === undefined || entry.state === "waiting";
  return (
    <li className="group relative border-t border-rule">
      <button
        type="button"
        disabled={!waiting}
        onClick={() => onReadNext(document.id)}
        className="flex w-full flex-col items-start gap-0.5 py-2 pr-8 pl-3 text-left hover:bg-paper-raised disabled:cursor-default disabled:hover:bg-transparent"
      >
        <FileName file={document.file} />
        <span className="text-xs text-ink-muted">{document.format === "text" ? "Text" : document.pages === 1 ? "1 page" : `${document.pages} pages`}</span>
        <span className="flex items-center gap-1 text-xs text-accent">
          {entry?.state === "reading" && <Spinner />}
          {readingText(document, entry)}
        </span>
      </button>
      <RemoveButton file={document.file} onRemove={onRemove} />
    </li>
  );
}

export interface ExplorerProps {
  readonly id: string;
  readonly width: number;
  /** Every document, joined or still being read. */
  readonly documents: readonly ProjectDocument[];
  /** The reading queue, for the rows of documents still being read. */
  readonly ocr: OcrState;
  /** Moves a waiting document to the front of the queue. */
  readonly onReadNext: (id: DocumentId) => void;
  /** Auto mode on each document, for its mark. */
  readonly detection: SessionState["detection"];
  /** Each document's proposals, for its label, and what checks one again after its check failed. */
  readonly proposals: SessionState["proposals"];
  readonly onCheckAgain: (id: DocumentId) => void;
  /** The approved documents whose last version is outdated. */
  readonly outOfDate: SessionState["outOfDate"];
  /** Takes a waiting document out of the Auto queue. */
  readonly onTakeOut: (id: DocumentId) => void;
  /** The PDFs being added, by name, each shown until it joins the project or is refused. */
  readonly adding: readonly string[];
  readonly active: DocumentId | undefined;
  /** False while switching documents would lose work under way, such as an apply. */
  readonly canOpen: boolean;
  readonly onOpen: (id: DocumentId) => void;
  /** Asks whether to remove a document from the project. */
  readonly onRemove: (document: ProjectDocument) => void;
  /** The project's files that are not documents, shown above them. */
  readonly waiting: ReactNode;
  /** Shown at the foot of the list. */
  readonly children?: ReactNode;
}

/** Every document in the project, and those being added. Opening one shows it in a tab; each can be removed. */
export function Explorer({ id, width, documents, ocr, onReadNext, detection, proposals, onCheckAgain, outOfDate, onTakeOut, adding, active, canOpen, onOpen, onRemove, waiting, children }: ExplorerProps) {
  const queued = new Map(ocr.documents.map((entry) => [entry.id, entry]));
  return (
    <nav id={id} aria-label="Documents" className="flex shrink-0 flex-col overflow-y-auto bg-paper" style={{ width }}>
      {waiting}
      <h2 className="flex items-baseline justify-between px-3 pt-3 pb-2 font-display font-semibold text-base">
        Documents <span className="text-xs font-normal text-ink-muted">{documents.length}</span>
      </h2>
      <ul data-tour="documents">
        {documents.map((document) =>
          document.ocr === "pending" ? (
            <ReadingRow key={document.id} document={document} entry={queued.get(document.id)} onReadNext={onReadNext} onRemove={() => onRemove(document)} />
          ) : (
          <li key={document.id} className="group relative border-t border-rule">
            <div className="relative">
              <button
                type="button"
                aria-current={document.id === active ? "true" : undefined}
                disabled={!canOpen}
                onClick={() => onOpen(document.id)}
                className="flex w-full flex-col items-start gap-0.5 py-2 pr-8 pl-3 text-left hover:bg-paper-raised aria-[current=true]:bg-paper-raised aria-[current=true]:shadow-[inset_3px_0_0_var(--color-ink)] disabled:cursor-not-allowed"
              >
                <FileName file={document.file} />
                <span className="text-xs text-ink-muted">
                  {document.format === "text" ? "Text" : document.pages === 1 ? "1 page" : `${document.pages} pages`}
                  {document.marks.length > 0 && ` · ${document.marks.length === 1 ? "1 mark" : `${document.marks.length} marks`}`}
                  {document.versions.length > 0 && ` · version ${document.versions.at(-1)?.number}`}
                </span>
                <StateLabels document={document} detection={detection.get(document.id)} proposals={proposals.get(document.id)} isOutOfDate={outOfDate.has(document.id)} />
                <AutoMark detection={detection.get(document.id)} />
              </button>
              {detection.get(document.id)?.waiting !== undefined && <TakeOutButton file={document.file} onTakeOut={() => onTakeOut(document.id)} />}
            </div>
            {proposals.get(document.id)?.search === "failed" && <TryAgain file={document.file} onRetry={() => onCheckAgain(document.id)} />}
            <RemoveButton file={document.file} onRemove={() => onRemove(document)} />
          </li>
          ),
        )}
        {adding.map((file, index) => (
          <li key={index} className="flex flex-col gap-0.5 border-t border-rule px-3 py-2">
            <FileName file={file} />
            <span className="flex items-center gap-1.5 text-xs text-ink-muted">
              <Spinner />
              Preparing…
            </span>
          </li>
        ))}
      </ul>
      {children}
    </nav>
  );
}
