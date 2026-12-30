import { useId, useRef, useState, type KeyboardEvent } from "react";
import type { SessionState } from "../engine/api/state";
import { useSignedIn } from "./account/AccountGate";

/** What the group of files that need a password shows for opening them. */
export interface PasswordPlace {
  /** The password field: some file that needs a password can be added. */
  readonly field: boolean;
  /** The notice that the free documents are used up. */
  readonly limit: boolean;
}

/**
 * The field while the account may add documents, and the limit notice once it may not; both when one
 * of the files was removed from the project before, since that one is counted already
 * (docs/designs/password-protected-pdfs.md, section 9).
 */
export function usePasswordPlace({ project, waiting }: Pick<SessionState, "project" | "waiting">): PasswordPlace {
  const { account } = useSignedIn();
  const locked = waiting.filter(({ state }) => state === "needs-password");
  const limit = locked.length > 0 && account.state === "free" && account.remaining === 0;
  const removed = new Set(project.held?.map(({ id }) => id));
  return { limit, field: locked.length > 0 && (!limit || locked.some(({ id }) => removed.has(id))) };
}

export interface PasswordFieldProps {
  /** Why no password can be tried now, unless it is one being tried. */
  readonly waits: string | undefined;
  /** Tries the password; whether it opened a file, once its add has ended. */
  readonly onPassword: (password: string) => Promise<boolean>;
}

/**
 * The password of the files that need one, tried with Enter. It is a text field whose characters
 * CSS hides, outside any form, since Chrome offers to save what is typed in a real password field.
 * What is typed stays in the field itself: it is in no state and no attribute. While a password
 * can't be tried the field is read-only and not disabled, so it keeps the focus.
 */
export function PasswordField({ waits, onPassword }: PasswordFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  const [trying, setTrying] = useState(false);
  const [shown, setShown] = useState(false);
  const fieldId = useId();
  const noteId = useId();
  const waitsId = useId();
  const reason = trying ? undefined : waits;

  async function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const { value, readOnly } = event.currentTarget;
    if (event.key !== "Enter" || event.nativeEvent.isComposing || readOnly || value === "") return;
    setTrying(true);
    const opened = await onPassword(value);
    setTrying(false);
    if (opened && field.current !== null) field.current.value = "";
  }

  return (
    <div className="flex flex-col gap-1 px-3 pb-2">
      <label htmlFor={fieldId} className="text-xs font-semibold">
        Password
      </label>
      <div className="flex gap-1">
        <input
          ref={field}
          id={fieldId}
          type="text"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          readOnly={trying || waits !== undefined}
          aria-describedby={reason === undefined ? noteId : `${noteId} ${waitsId}`}
          onKeyDown={(event) => void onKeyDown(event)}
          className={`min-w-0 flex-1 rounded border border-field bg-field-fill px-2 py-1 read-only:bg-paper-sunk ${shown ? "" : "[-webkit-text-security:disc]"}`}
        />
        <button type="button" onClick={() => setShown(!shown)} className="rounded border border-rule px-2 text-xs hover:bg-paper-sunk">
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      <p id={noteId} className="text-xs text-ink-muted">
        Each password is tried on every file here. This project keeps a copy that opens without a password.
      </p>
      {reason !== undefined && (
        <p id={waitsId} className="text-xs">
          {reason}
        </p>
      )}
    </div>
  );
}
