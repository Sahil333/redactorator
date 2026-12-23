import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { EngineError, Result } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentHandle, SessionState } from "../engine/api/state";
import type { Mode } from "../engine/model/document";
import type { DocumentId, ProjectDocument } from "../engine/model/project";
import { saveCleaned } from "./download";
import { outputFile } from "./errors";
import type { useEngineError } from "./useEngineError";

const notApproved = "This document isn't approved yet, so this is a preview.";

export const makingText = (mode: Mode) => `Making and checking the ${outputFile[mode]}…`;

/** What the checked file is, its download button's name, and the ending of its file name, in each mode. */
const checkedFiles = {
  redact: {
    approved: { note: `This is the ${outputFile.redact}.`, download: "Download cleaned", ending: "redacted" },
    preview: { note: notApproved, download: "Download preview", ending: "preview" },
  },
  pseudonymise: {
    approved: { note: `This is the ${outputFile.pseudonymise}.`, download: "Download pseudonymised", ending: "pseudonymised" },
    preview: { note: notApproved, download: "Download pseudonymised preview", ending: "pseudonymised-preview" },
  },
} as const;

export const checkedFile = (mode: Mode, approved: boolean) => checkedFiles[mode][approved ? "approved" : "preview"];

/** What the checked file was written from: in Redact its marks; in Pseudonymise its values replaced by stand-ins, and its boxes. */
export type Checked = { readonly mode: "redact"; readonly marks: number } | { readonly mode: "pseudonymise"; readonly replaced: number; readonly boxes: number };

const underBoxes = (count: number, one: string, many: string) => `no text is left under the ${count === 1 ? one : `${count} ${many}`}`;

/** What the check found, without the file's metadata. */
function checkedParts(checked: Checked): string[] {
  if (checked.mode === "redact") return [checked.marks === 0 ? "nothing is marked" : underBoxes(checked.marks, "mark", "marks")];
  const { replaced, boxes } = checked;
  const parts = [
    ...(replaced === 0 ? [] : [replaced === 1 ? "1 value is replaced by a stand-in" : `${replaced} values are replaced by stand-ins`]),
    ...(boxes === 0 ? [] : [underBoxes(boxes, "box", "boxes")]),
  ];
  return parts.length === 0 ? ["nothing is marked"] : parts;
}

/** REV-6's line once every check passed, for the notification area: what was checked, and what the file is. */
export function checkedText(checked: Checked, approved: boolean): string {
  return `Checked: ${[...checkedParts(checked), "and the file's metadata is gone"].join(", ")}. ${checkedFile(checked.mode, approved).note}`;
}

/** Why the last download saved nothing, for the notification area; a new object for each. */
export interface SaveProblem {
  readonly tone: "failure" | "info";
  readonly text: string;
}

/** Chrome opens its save dialog only soon after a click; a long check outlasts that. */
const dialogNotAllowed = (mode: Mode): SaveProblem => ({ tone: "info", text: `The ${outputFile[mode]} is checked. Press Download again to save it.` });
export const notSaved: SaveProblem = { tone: "failure", text: "The file could not be saved, so it may be empty or missing where you picked. Try again." };

/** The pages last shown for a document in a mode. */
type Last = { readonly document: DocumentId; readonly mode: Mode; readonly pages: DocumentHandle } | undefined;

/**
 * The pages last shown for the document in front while its eye is on. Those of the other mode are
 * forgotten once the eye is off; all are when another tab comes in front, as they may no longer be
 * drawn.
 */
function useLastShown(id: DocumentId | undefined, mode: Mode, current: DocumentHandle | undefined, { here, away }: { readonly here: boolean; readonly away: boolean }): Last {
  const [last, setLast] = useState<Last>(undefined);
  if (last !== undefined && (away || last.document !== id || (!here && last.mode !== mode))) setLast(undefined);
  else if (!away && here && current && (last?.pages !== current || last.mode !== mode)) setLast({ document: current.document, mode, pages: current });
  return here && last?.document === id ? last : undefined;
}

/**
 * The documents whose eye is on, each remembered by its tab until the tab closes, and the cleaned
 * pages to show for the document in front: the engine's checked file while there is one, else the
 * pages last shown for it, so that they stay, and nothing can be changed, while their file is made
 * again after an approval, or the new mode's file is made after a switch; those of the other mode
 * are `outdated`.
 */
function useEyeView(id: DocumentId | undefined, mode: Mode, output: DocumentHandle | undefined, { tabs, away, held }: Tabs) {
  const [on, setOn] = useState<ReadonlySet<DocumentId>>(() => new Set());
  if ([...on].some((document) => !tabs.includes(document))) setOn(new Set([...on].filter((document) => tabs.includes(document))));
  const here = id !== undefined && on.has(id);
  const current = output?.document === id ? output : undefined;
  // Pages held back were never shown, so they are not kept as those last shown.
  const kept = useLastShown(id, mode, current, { here: here && !held, away });

  const turn = (document: DocumentId, eye: boolean) =>
    setOn((now) => {
      if (now.has(document) === eye) return now;
      const next = new Set(now);
      if (eye) next.add(document);
      else next.delete(document);
      return next;
    });
  return {
    on: here,
    current,
    pages: here && !held ? (current ?? kept?.pages) : undefined,
    outdated: current === undefined && kept !== undefined && kept.mode !== mode,
    turnOn: (document: DocumentId) => turn(document, true),
    turnOff: (document: DocumentId) => turn(document, false),
  };
}

/** Makes and checks the open document's cleaned file, one apply at a time; a refusal shows, and is handed to `onRefused`. */
function useMaking(session: Session, failure: ReturnType<typeof useEngineError>, onRefused: (error: EngineError) => void) {
  const [making, setMaking] = useState(false);
  const inFlight = useRef<Promise<Result<void>> | undefined>(undefined);

  function make(): Promise<Result<void>> {
    if (inFlight.current !== undefined) return inFlight.current;
    // The engine may hold a file made since this render, by an apply that has just ended.
    if (session.output.bytes().ok) return Promise.resolve({ ok: true, value: undefined });
    failure.clear();
    setMaking(true);
    const made = session.output.apply().then((applied) => {
      inFlight.current = undefined;
      setMaking(false);
      if (!applied.ok) {
        failure.failed(applied.error);
        onRefused(applied.error);
      }
      return applied;
    });
    inFlight.current = made;
    return made;
  }

  async function madeBytes(): Promise<Result<Uint8Array<ArrayBuffer>>> {
    // A change during the apply leaves its file out of date, and the marks as they are now are applied.
    for (;;) {
      const bytes = session.output.bytes();
      if (bytes.ok) return bytes;
      const made = await make();
      if (!made.ok) return made;
    }
  }

  return { making, make, madeBytes };
}

/** Saves the checked file where the user picks, one save at a time, and says why when nothing was saved. */
function useSaving(document: ProjectDocument | undefined, mode: Mode, madeBytes: () => Promise<Result<Uint8Array<ArrayBuffer>>>) {
  // The ref stops a second click before React renders again; the state shows that a save runs.
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState<SaveProblem | undefined>(undefined);

  async function download() {
    // Chrome refuses a second save dialog while one is opening.
    if (document === undefined || running.current) return;
    running.current = true;
    setSaving(true);
    setSaveProblem(undefined);
    const { ending } = checkedFile(mode, document.review === "approved");
    try {
      const bytes = await madeBytes();
      if (bytes.ok) await saveCleaned(bytes.value, document.file, ending, document.format);
    } catch (error) {
      setSaveProblem(error instanceof DOMException && error.name === "SecurityError" ? dialogNotAllowed(mode) : { ...notSaved });
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  return { saving, saveProblem, download: () => void download() };
}

/** The documents whose tabs are open, whether another kind of tab is in front of the document's, and whether the original pages stay, as while a mark made on them waits for its type. */
interface Tabs {
  readonly tabs: readonly DocumentId[];
  readonly away: boolean;
  readonly held: boolean;
}

/**
 * The eye's switch between the open document's original and cleaned pages, and Download. Each
 * document's tab keeps its eye on or off. Turning the eye on, or coming back to a document whose
 * eye is on, asks the engine for its file, which shows the file it keeps for the document while
 * that still matches what it was made from, and otherwise makes and checks it again; a refusal
 * leaves the original showing and turns that document's eye off, except when the document was left
 * before its file showed. Download saves that file, asking for it first when the engine holds none.
 */
export function useCleanedView(
  session: Session,
  { open, output, can, mode }: { readonly open: DocumentHandle | undefined; readonly output: DocumentHandle | undefined } & Pick<SessionState, "can" | "mode">,
  document: ProjectDocument | undefined,
  tabs: Tabs,
  failure: ReturnType<typeof useEngineError>,
) {
  const id = document?.id;
  const eye = useEyeView(id, mode, output, tabs);
  // The notice that the stand-ins file can't be read says why such a refusal turned the eye off.
  const [unreadable, setUnreadable] = useState(0);
  const { making, make, madeBytes } = useMaking(session, failure, (error) => {
    // Leaving the tab before its file showed opens another document, which is no refusal of the file.
    if (id !== undefined && error.code !== "stale-handle") eye.turnOff(id);
    if (error.code === "stand-ins-unreadable") setUnreadable((count) => count + 1);
  });
  const { saving, saveProblem, download } = useSaving(document, mode, madeBytes);

  // Only the document the engine has open can be asked for its file: until then the one left is.
  const inEngine = id !== undefined && open?.document === id;
  // Coming back to a document whose eye is on, or an approval while its cleaned pages show, leaves
  // no file for it: one is asked for once the engine takes an apply.
  const outOfDate = eye.on && eye.current === undefined && inEngine && !making && can.apply;
  const remake = useEffectEvent(() => void make());
  useEffect(() => {
    if (outOfDate) remake();
  }, [outOfDate]);
  // A new mode asks for its file at once, as a press on the eye does, so a refusal, such as an
  // unreadable stand-ins file, turns the eye off rather than leaving it waiting.
  const remakeInMode = useEffectEvent(() => {
    if (eye.on && inEngine) void make();
  });
  useEffect(() => remakeInMode(), [mode]);

  return {
    /** The cleaned pages to show in place of the original, while the eye is on. */
    pages: eye.pages,
    /** Those pages are the other mode's, shown dimmed while the file of the mode switched to is made. */
    outdated: eye.outdated,
    shown: eye.pages !== undefined,
    making,
    saving,
    saveProblem,
    /** Counts the refusals because the stand-ins file can't be read, each of which shows its notice again. */
    unreadable,
    toggle() {
      if (id === undefined) return;
      // Off is at once, even while the file is made again; on waits for the file being made.
      if (eye.pages !== undefined) {
        eye.turnOff(id);
        return;
      }
      if (making) return;
      eye.turnOn(id);
      if (eye.current === undefined) void make();
    },
    download,
  };
}
