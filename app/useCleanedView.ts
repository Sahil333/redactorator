import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Result } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentHandle, SessionState } from "../engine/api/state";
import type { DocumentId, ProjectDocument } from "../engine/model/project";
import { baseName, savePdf } from "./download";
import type { useEngineError } from "./useEngineError";

/** What the checked file is, its download button's name, and the ending of its file name. */
const checkedFiles = {
  cleaned: { note: "This is the cleaned file.", download: "Download cleaned", ending: "redacted" },
  preview: { note: "This document isn't approved yet, so this is a preview.", download: "Download preview", ending: "preview" },
} as const;

export const checkedFile = (approved: boolean) => checkedFiles[approved ? "cleaned" : "preview"];

/** REV-6's line once every check passed, for the notification area: what was checked, and what the file is. */
export function checkedText(markCount: number, approved: boolean): string {
  const marks = markCount === 0 ? "nothing is marked" : `no text is left under the ${markCount === 1 ? "mark" : `${markCount} marks`}`;
  return `Checked: ${marks}, and the file's metadata is gone. ${checkedFile(approved).note}`;
}

/** Why the last download saved nothing, for the notification area; a new object for each. */
export interface SaveProblem {
  readonly tone: "failure" | "info";
  readonly text: string;
}

/** Chrome opens its save dialog only soon after a click; a long check outlasts that. */
const dialogNotAllowed: SaveProblem = { tone: "info", text: "The cleaned file is checked. Press Download again to save it." };
const notSaved: SaveProblem = { tone: "failure", text: "The file could not be saved, so it may be empty or missing where you picked. Try again." };

/**
 * The eye's switch between the open document's original and cleaned pages, and Download.
 * Turning the eye on makes and checks the cleaned file unless the engine still holds one that
 * matches the marks and the appearance; a refusal leaves the original showing. Download saves
 * that file, making and checking it first when there is none.
 */
export function useCleanedView(
  session: Session,
  { output, can }: { readonly output: DocumentHandle | undefined; readonly can: SessionState["can"] },
  document: ProjectDocument | undefined,
  failure: ReturnType<typeof useEngineError>,
) {
  const id = document?.id;
  const [wanted, setWanted] = useState<DocumentId | undefined>(undefined);
  const [making, setMaking] = useState(false);
  const [saveProblem, setSaveProblem] = useState<SaveProblem | undefined>(undefined);
  const inFlight = useRef<Promise<Result<void>> | undefined>(undefined);
  const saving = useRef(false);
  const [saveRuns, setSaveRuns] = useState(false);
  // Another document opens on its original pages.
  if (wanted !== undefined && wanted !== id) setWanted(undefined);
  const wantedHere = wanted !== undefined && wanted === id;
  const shown = wantedHere && output?.document === id;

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
        setWanted(undefined);
      }
      return applied;
    });
    inFlight.current = made;
    return made;
  }

  // A change while the cleaned pages show leaves their file out of date: it is made again.
  const outOfDate = wantedHere && output === undefined && !making && can.apply;
  const remake = useEffectEvent(() => void make());
  useEffect(() => {
    if (outOfDate) remake();
  }, [outOfDate]);

  async function madeBytes(): Promise<Result<Uint8Array<ArrayBuffer>>> {
    // A change during the apply leaves its file out of date, and the marks as they are now are applied.
    for (;;) {
      const bytes = session.output.bytes();
      if (bytes.ok) return bytes;
      const made = await make();
      if (!made.ok) return made;
    }
  }

  async function download() {
    // Chrome refuses a second save dialog while one is opening, so one save runs at a time.
    if (document === undefined || saving.current) return;
    saving.current = true;
    setSaveRuns(true);
    setSaveProblem(undefined);
    const name = `${baseName(document.file)}-${checkedFile(document.review === "approved").ending}.pdf`;
    try {
      const bytes = await madeBytes();
      if (bytes.ok && (await savePdf(new Blob([bytes.value], { type: "application/pdf" }), name))) session.documents.markDownloaded(document.id);
    } catch (error) {
      setSaveProblem(error instanceof DOMException && error.name === "SecurityError" ? { ...dialogNotAllowed } : { ...notSaved });
    } finally {
      saving.current = false;
      setSaveRuns(false);
    }
  }

  return {
    shown,
    making,
    saving: saveRuns,
    saveProblem,
    toggle() {
      if (making || id === undefined) return;
      if (shown) {
        setWanted(undefined);
        return;
      }
      setWanted(id);
      if (output?.document !== id) void make();
    },
    download: () => void download(),
  };
}
