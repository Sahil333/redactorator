import { useRef, useState } from "react";
import type { Session } from "../engine/api/facade";
import type { Restored } from "../engine/model/restore";
import { restoredFile, saveRestored } from "./download";
import type { RestoreRefusal } from "./errors";
import { notSaved, type SaveProblem } from "./useCleanedView";

/** What a restore tab and a restore's notification say about its result. */
export const notSavedLine = "This result is not saved.";

/** One restore's result, open in its tab: in this page's memory only, never stored or sent. */
export interface RestoreResult {
  readonly id: string;
  /** The tab's name: the chosen file's name, or "Pasted reply". */
  readonly name: string;
  /** The file it saves as, and whether it is shown as formatted markdown. */
  readonly file: ReturnType<typeof restoredFile>;
  readonly restored: Restored;
}

/** What is restored: a pasted reply, or a chosen `.txt` or `.md` file. */
export type Reply = { readonly kind: "pasted"; readonly text: string } | { readonly kind: "file"; readonly file: File };

/** How many stand-ins the last restore replaced, for the notification area; a new object for each restore. */
export interface RestoredNotice {
  readonly count: number;
}

/** A restore that opened its result, or why it did not. */
type RestoreOutcome = { readonly ok: true; readonly result: RestoreResult } | { readonly ok: false; readonly refusal: RestoreRefusal };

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
  const [saveProblem, setSaveProblem] = useState<SaveProblem | undefined>(undefined);
  const made = useRef(0);
  const saving = useRef(false);

  async function restore(reply: Reply): Promise<RestoreOutcome> {
    const source = reply.kind === "pasted" ? { text: reply.text } : await textOf(reply.file);
    if ("refused" in source) return { ok: false, refusal: source.refused };
    const restored = session.restore.text(source.text);
    if (!restored.ok) return { ok: false, refusal: restored.error };
    made.current += 1;
    const id = String(made.current);
    const name = reply.kind === "pasted" ? "Pasted reply" : reply.file.name;
    const file = restoredFile(reply.kind === "pasted" ? undefined : reply.file.name);
    const result: RestoreResult = { id, name, file, restored: restored.value };
    setResults((current) => [...current, result]);
    setNotice({ count: restored.value.count });
    return { ok: true, result };
  }

  async function download(result: RestoreResult) {
    // Chrome refuses a second save dialog while one is opening.
    if (saving.current) return;
    saving.current = true;
    setSaveProblem(undefined);
    try {
      await saveRestored(result.restored.text, result.file);
    } catch {
      setSaveProblem({ ...notSaved });
    } finally {
      saving.current = false;
    }
  }

  return {
    results,
    notice,
    saveProblem,
    restore,
    discard: (id: string) => setResults((current) => current.filter((result) => result.id !== id)),
    download: (result: RestoreResult) => void download(result),
  };
}
