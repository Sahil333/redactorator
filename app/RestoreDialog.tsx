import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { restoreRefusalText, type RestoreRefusal } from "./errors";
import type { Reply } from "./useRestore";

interface RestoreDialogProps {
  /** The open project, whose stand-ins are put back. */
  readonly projectName: string;
  /** Restores the reply and opens its result; resolves with why it did not, if it did not. */
  readonly onRestore: (reply: Reply) => Promise<RestoreRefusal | undefined>;
  readonly onClose: () => void;
}

/**
 * Restore's modal dialog: a box for a pasted reply, a button for a `.txt`, `.md` or `.pdf` file, and the
 * project's name, the only warning against restoring in the wrong project. A chosen file is
 * restored at once. While it is open nothing behind it takes focus; closed, it gives focus back.
 */
export function RestoreDialog({ projectName, onRestore, onClose }: RestoreDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const noteId = useId();
  const replyId = useId();
  const [reply, setReply] = useState("");
  const [refusal, setRefusal] = useState<RestoreRefusal | undefined>(undefined);
  const refusalText = refusal && restoreRefusalText(refusal);
  const busy = useRef(false);

  useEffect(() => {
    const before = document.activeElement;
    dialogRef.current?.showModal();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  async function restore(given: Reply) {
    if (busy.current) return;
    busy.current = true;
    try {
      const refused = await onRestore(given);
      if (refused === undefined) onClose();
      else setRefusal(refused);
    } finally {
      busy.current = false;
    }
  }

  // A modal dialog keeps the page behind it out of reach, but Tab could still leave for the
  // browser's own controls: from either end it goes round to the other.
  function keepFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("textarea, input, button:enabled")];
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (edge === undefined || document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const [file] = event.target.files ?? [];
    event.target.value = "";
    if (file !== undefined) void restore({ kind: "file", file });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={noteId}
      onCancel={onClose}
      onKeyDown={keepFocus}
      className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-ink/30"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void restore({ kind: "pasted", text: reply });
        }}
        className="flex flex-col gap-3"
      >
        <h2 id={titleId} className="font-display text-lg font-semibold">
          Restore
        </h2>
        <p id={noteId} className="wrap-anywhere text-ink-muted">
          Paste the AI's reply, or choose a .txt, .md or .pdf file. The stand-ins of the project “{projectName}” are replaced with their values.
        </p>
        <label htmlFor={replyId} className="font-semibold">
          Reply
        </label>
        <textarea
          id={replyId}
          autoFocus
          rows={10}
          value={reply}
          onChange={(event) => setReply(event.currentTarget.value)}
          className="resize-y rounded border border-field bg-white p-2 font-mono text-[13px]"
        />
        {refusalText !== undefined && (
          <p role="alert" className="rounded-md border border-mark/40 bg-fail-wash px-3 py-2">
            {refusalText}
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <label className="cursor-pointer rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            Choose a file
            <input type="file" accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf" onChange={onFile} className="sr-only" />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk">
              Cancel
            </button>
            <button type="submit" disabled={reply === ""} className="rounded-md bg-ink px-3.5 py-1.5 text-paper enabled:hover:bg-ink/85 disabled:opacity-40">
              Restore
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
