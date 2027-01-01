import { useRef, useState } from "react";
import type { EngineError, Result } from "../engine/api/errors";
import type { DocumentId } from "../engine/model/project";
import { errorText } from "./errors";
import { useCopied } from "./useCopied";
import type { DownloadChoice, SaveProblem } from "./useCleanedView";

/** Which cleaned text is copied. */
export type CopyChoice = Exclude<DownloadChoice, "both">;

/** What a copy of the open document's text is at: under way, or just made, with which text and a number new for each copy. */
export type CopyState = { readonly at: "rest" } | { readonly at: "copying" } | { readonly at: "copied"; readonly choice: CopyChoice; readonly count: number };

/** A new object for each copy that failed, with the engine's reason when it has one. */
const notCopied = (reason: EngineError | undefined): SaveProblem => ({
  tone: "failure",
  text: ["Not copied. Your clipboard may still hold the original text. Press Copy again, or use Download.", errorText(reason)].filter((line) => line !== undefined).join(" "),
});

/**
 * Copy of an approved text (docs/designs/text-documents.md, section 2): the text `file` gives goes
 * to the clipboard, one copy at a time. Until a copy is done the clipboard may hold the raw text, so
 * one under way shows on whichever text is in front, and one that fails says so until a copy works.
 * `onCopied` runs once one is done.
 */
export function useCopying(document: DocumentId | undefined, file: (choice: CopyChoice) => Promise<Result<Uint8Array<ArrayBuffer>>>, onCopied: () => void) {
  // The ref stops a second press before React renders again.
  const running = useRef(false);
  const [isCopying, setIsCopying] = useState(false);
  const [last, setLast] = useState<{ readonly document: DocumentId | undefined; readonly choice: CopyChoice } | undefined>(undefined);
  const [problem, setProblem] = useState<SaveProblem | undefined>(undefined);
  const copied = useCopied();

  async function copy(choice: CopyChoice) {
    if (running.current) return;
    running.current = true;
    setIsCopying(true);
    let refused: EngineError | undefined;
    try {
      // Chrome takes a copy only within a press, and making the text can outlast one: it is handed the promise of the text, which it waits for.
      const text = file(choice).then((made) => {
        if (made.ok) return new Blob([made.value], { type: "text/plain" });
        refused = made.error;
        throw new Error("There is no text to copy");
      });
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      setLast({ document, choice });
      setProblem(undefined);
      copied.ended(true);
      onCopied();
    } catch {
      setProblem(notCopied(refused));
      copied.ended(false);
    } finally {
      running.current = false;
      setIsCopying(false);
    }
  }

  const state: CopyState = isCopying ? { at: "copying" } : copied.count > 0 && last?.document === document && last !== undefined ? { at: "copied", choice: last.choice, count: copied.count } : { at: "rest" };
  return { state, problem, copy: (choice: CopyChoice) => void copy(choice) };
}
