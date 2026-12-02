import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { EngineError, Result } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentHandle, SessionState } from "../engine/api/state";
import type { Mode } from "../engine/model/document";
import type { DocumentId, ProjectDocument } from "../engine/model/project";
import { baseName, savePdf } from "./download";
import type { useEngineError } from "./useEngineError";

const notApproved = "This document isn't approved yet, so this is a preview.";

/** What the file made in each mode is called in the sentences about making, checking and saving it. */
const outputFile: Record<Mode, string> = { redact: "cleaned file", pseudonymise: "pseudonymised file" };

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

type View = { readonly document: DocumentId; readonly mode: Mode; readonly pages: DocumentHandle | undefined } | undefined;

/**
 * Which document the eye is on for, and the cleaned pages to show for it: the engine's checked
 * file while there is one, else the pages last shown in the same mode, so that they stay, and
 * nothing can be changed, while their file is made again after an approval. Pages of the other
 * mode never show under the switch. Another document opens on its original pages.
 */
function useEyeView(id: DocumentId | undefined, mode: Mode, output: DocumentHandle | undefined) {
  const [view, setView] = useState<View>(undefined);
  const here = view?.document === id ? view : undefined;
  if (view !== here) setView(undefined);
  const current = output?.document === id ? output : undefined;
  if (here && current && (here.pages !== current || here.mode !== mode)) setView({ document: here.document, mode, pages: current });
  const kept = here?.mode === mode ? here.pages : undefined;
  return {
    on: here !== undefined,
    current,
    pages: here && (current ?? kept),
    turnOn: (document: DocumentId) => setView({ document, mode, pages: current }),
    turnOff: () => setView(undefined),
  };
}

/** Makes and checks the open document's cleaned file, one apply at a time; a refusal shows, and turns the eye off. */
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
    const name = `${baseName(document.file)}-${checkedFile(mode, document.review === "approved").ending}.pdf`;
    try {
      const bytes = await madeBytes();
      if (bytes.ok) await savePdf(new Blob([bytes.value], { type: "application/pdf" }), name);
    } catch (error) {
      setSaveProblem(error instanceof DOMException && error.name === "SecurityError" ? dialogNotAllowed(mode) : { ...notSaved });
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  return { saving, saveProblem, download: () => void download() };
}

/**
 * The eye's switch between the open document's original and cleaned pages, and Download.
 * Turning the eye on makes and checks the cleaned file unless the engine still holds one that
 * matches the marks and the appearance; a refusal leaves the original showing. Download saves
 * that file, making and checking it first when there is none.
 */
export function useCleanedView(
  session: Session,
  { output, can, mode }: { readonly output: DocumentHandle | undefined } & Pick<SessionState, "can" | "mode">,
  document: ProjectDocument | undefined,
  failure: ReturnType<typeof useEngineError>,
) {
  const id = document?.id;
  const eye = useEyeView(id, mode, output);
  // The notice that the stand-ins file can't be read says why such a refusal turned the eye off.
  const [unreadable, setUnreadable] = useState(0);
  const { making, make, madeBytes } = useMaking(session, failure, (error) => {
    eye.turnOff();
    if (error.code === "stand-ins-unreadable") setUnreadable((count) => count + 1);
  });
  const { saving, saveProblem, download } = useSaving(document, mode, madeBytes);

  // An approval while the cleaned pages show leaves their file out of date: it is made again once
  // the engine takes an apply.
  const outOfDate = eye.on && eye.current === undefined && !making && can.apply;
  const remake = useEffectEvent(() => void make());
  useEffect(() => {
    if (outOfDate) remake();
  }, [outOfDate]);
  // A new mode asks for its file at once, as a press on the eye does, so a refusal, such as an
  // unreadable stand-ins file, turns the eye off rather than leaving it waiting.
  const remakeInMode = useEffectEvent(() => {
    if (eye.on) void make();
  });
  useEffect(() => remakeInMode(), [mode]);

  return {
    /** The cleaned pages to show in place of the original, while the eye is on. */
    pages: eye.pages,
    shown: eye.pages !== undefined,
    making,
    saving,
    saveProblem,
    /** Counts the refusals because the stand-ins file can't be read, each of which shows its notice again. */
    unreadable,
    toggle() {
      // Off is at once, even while the file is made again; on waits for the file being made.
      if (eye.pages !== undefined) {
        eye.turnOff();
        return;
      }
      if (making || id === undefined) return;
      eye.turnOn(id);
      if (eye.current === undefined) void make();
    },
    download,
  };
}
