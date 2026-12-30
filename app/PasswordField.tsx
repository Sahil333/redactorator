import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Notice } from "./SectionNotice";

interface PasswordFieldProps {
  readonly file: string;
  /** The id of the sentence that says a copy is kept. */
  readonly noteId: string;
  /** Why no password can be tried now. */
  readonly waits: string | undefined;
  readonly trying: boolean;
  /** What the last password typed here came to, when it did not open the file. */
  readonly warnings: readonly string[];
  /** Takes the focus as it shows, unless the user has moved it elsewhere. */
  readonly takesFocus: boolean;
  /** Tries the password; whether it opened a file. */
  readonly onPassword: (password: string) => Promise<boolean>;
}

const eye = "M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z M10 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z";

/**
 * A locked file's password, tried with Enter. It is a text field whose characters
 * CSS hides, outside any form, since Chrome offers to save what is typed in a real password field.
 * What is typed stays in the field itself: it is in no state and no attribute. While a password
 * can't be tried the field is read-only and not disabled, so it keeps the focus.
 */
export function PasswordField({ file, noteId, waits, trying, warnings, takesFocus, onPassword }: PasswordFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(false);
  const messagesId = useId();
  const messages = !trying && waits !== undefined ? [waits] : warnings;
  const toggle = shown ? "Hide password" : "Show password";

  useEffect(() => {
    // The control that had the focus went as this field came, so the page has it now.
    if (takesFocus && document.activeElement === document.body) field.current?.focus();
  }, []);

  async function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const { value, readOnly } = event.currentTarget;
    if (event.key !== "Enter" || event.nativeEvent.isComposing || readOnly || value === "") return;
    const opened = await onPassword(value);
    if (opened && field.current !== null) field.current.value = "";
  }

  return (
    <>
      <div className="relative mt-1">
        <input
          ref={field}
          type="text"
          aria-label={`Password for ${file}`}
          placeholder="Password"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          readOnly={trying || waits !== undefined}
          aria-invalid={warnings.length > 0}
          aria-describedby={`${noteId} ${messagesId}`}
          onKeyDown={(event) => void onKeyDown(event)}
          className={`w-full rounded border border-field bg-field-fill py-1 pr-8 pl-2 read-only:bg-paper-sunk ${shown ? "" : "[-webkit-text-security:disc]"}`}
        />
        <button
          type="button"
          aria-label={toggle}
          title={toggle}
          onClick={() => {
            setShown(!shown);
            field.current?.focus();
          }}
          className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded text-ink-muted hover:text-ink"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
            <path d={shown ? `${eye} M4 16 16 4` : eye} />
          </svg>
        </button>
      </div>
      <div id={messagesId}>
        {messages.map((message) => (
          <Notice key={message} tone="warning">
            {message}
          </Notice>
        ))}
      </div>
    </>
  );
}
