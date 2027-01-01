import { useRef, useState } from "react";
import type { RestoredPdf, Session } from "../engine/api/facade";
import { isPdfFile } from "../engine/model/document";
import type { Restored } from "../engine/model/restore";
import { restoredFile, savePdf, saveRestored } from "./download";
import type { RestoreRefusal } from "./errors";
import { notSaved, type SaveProblem } from "./useCleanedView";

/** What a restore tab and a restore's notification say about its result. */
export const notSavedLine = "This result is not saved.";

const notCopied: SaveProblem = { tone: "failure", text: "The restored text could not be copied. Try again." };

/**
 * One restore's result, open in its tab: in this page's memory only, never stored or sent; a
 * restored PDF also in the restore worker, which draws its pages.
 */
export type RestoreResult = {
  readonly id: string;
  /** The tab's name: the chosen file's name, or "Pasted reply". */
  readonly name: string;
  /** The file it saves as, and whether it is shown as formatted markdown. */
  readonly file: ReturnType<typeof restoredFile>;
} & ({ readonly kind: "text"; readonly restored: Restored } | { readonly kind: "pdf"; readonly pdf: RestoredPdf });

/** What is restored: a pasted reply, or a chosen `.txt`, `.md` or `.pdf` file. */
export type Reply = { readonly kind: "pasted"; readonly text: string } | { readonly kind: "file"; readonly file: File };

/** How many stand-ins the last restore replaced, for the notification area; a new object for each restore. */
export interface RestoredNotice {
  readonly count: number;
}

/** A restore that opened its result, or why it did not. */
type RestoreOutcome = { readonly ok: true; readonly result: RestoreResult } | { readonly ok: false; readonly refusal: RestoreRefusal };

/** A chosen PDF restored in the restore worker, or why not. */
async function restorePdf(session: Session, file: File): Promise<{ readonly pdf: RestoredPdf } | { readonly refused: RestoreRefusal }> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { refused: { code: "unreadable-file" } };
  }
  const restored = await session.restore.pdf(new Uint8Array(bytes));
  return restored.ok ? { pdf: restored.value } : { refused: restored.error };
}

/** A pasted reply or a chosen text file restored, or why not. */
async function restoreText(session: Session, reply: Reply): Promise<{ readonly restored: Restored } | { readonly refused: RestoreRefusal }> {
  const source = reply.kind === "pasted" ? { text: reply.text } : await textOf(reply.file);
  if ("refused" in source) return source;
  const restored = session.restore.text(source.text);
  if (!restored.ok) return { refused: restored.error };
  // A raw email pasted here by mistake must not open beside a Copy button.
  return reply.kind === "pasted" && restored.value.count === 0 ? { refused: { code: "no-stand-ins" } } : { restored: restored.value };
}

/** A file's text, read as UTF-8 with any byte order mark kept, so that its download is the file with only stand-ins changed. */
async function textOf(file: File): Promise<{ readonly text: string } | { readonly refused: RestoreRefusal }> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { refused: { code: "unreadable-file" } };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { refused: { code: "not-plain-text" } };
  }
}

/**
 * The project's restore results, each held in memory while its tab is open: closing the tab, the
 * project or the page discards it. Restore itself is the engine's; this reads a chosen file, keeps
 * the results, and saves one where the user picks.
 */
export function useRestore(session: Session) {
  const [results, setResults] = useState<readonly RestoreResult[]>([]);
  const [notice, setNotice] = useState<RestoredNotice | undefined>(undefined);
  const [problem, setProblem] = useState<SaveProblem | undefined>(undefined);
  const made = useRef(0);
  const saving = useRef(false);

  async function restore(reply: Reply): Promise<RestoreOutcome> {
    const outcome = reply.kind === "file" && isPdfFile(reply.file) ? await restorePdf(session, reply.file) : await restoreText(session, reply);
    if ("refused" in outcome) return { ok: false, refusal: outcome.refused };
    made.current += 1;
    const id = String(made.current);
    const name = reply.kind === "pasted" ? "Pasted reply" : reply.file.name;
    const file = restoredFile(reply.kind === "pasted" ? undefined : reply.file.name);
    const result: RestoreResult = "pdf" in outcome ? { id, name, file, kind: "pdf", pdf: outcome.pdf } : { id, name, file, kind: "text", restored: outcome.restored };
    setResults((current) => [...current, result]);
    setNotice({ count: "pdf" in outcome ? outcome.pdf.count : outcome.restored.count });
    return { ok: true, result };
  }

  async function download(result: RestoreResult) {
    // Chrome refuses a second save dialog while one is opening.
    if (saving.current) return;
    saving.current = true;
    setProblem(undefined);
    try {
      if (result.kind === "pdf") await savePdf(new Blob([result.pdf.bytes], { type: "application/pdf" }), result.file.name);
      else await saveRestored(result.restored.text, result.file);
    } catch {
      setProblem({ ...notSaved });
    } finally {
      saving.current = false;
    }
  }

  /** Copies a restored text to the clipboard, as it would be saved; whether it was copied. */
  async function copy(text: string): Promise<boolean> {
    // Only an earlier copy's failure goes: a save's stays until it is dismissed, or another save or a failed copy takes its place.
    setProblem((current) => (current?.text === notCopied.text ? undefined : current));
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      setProblem({ ...notCopied });
      return false;
    }
  }

  return {
    results,
    notice,
    /** Why the last save or copy of a restore result did nothing; a new object each time. */
    problem,
    restore,
    copy,
    discard(id: string) {
      const discarded = results.find((result) => result.id === id);
      // A restored PDF's pages are drawn by the restore worker, which lets it go.
      if (discarded?.kind === "pdf") session.restore.close(discarded.pdf.id);
      setResults((current) => current.filter((result) => result.id !== id));
    },
    download: (result: RestoreResult) => void download(result),
  };
}
