import { useEffect, useId, useRef, useState } from "react";
import type { EngineError } from "../engine/api/errors";
import { charactersIn, mostCharacters } from "../engine/model/textSheet";
import { useSignedIn } from "./account/AccountGate";
import { MoreDocuments } from "./account/MoreDocuments";
import { keepFocus } from "./dialogFocus";
import { pasteRefusalText, thousands } from "./errors";
import { Spinner } from "./Spinner";

/** A clipboard: the icon of "Paste text". */
export const pasteIcon = "M7.25 4H5v13.25h10V4h-2.25 M7.25 2.75h5.5v2.75h-5.5z M7.75 9.25h4.5 M7.75 12.75h4.5";

interface PasteDialogProps {
  /** The open project, which the text joins; undefined when it starts a new one. */
  readonly projectName: string | undefined;
  /** What the text box holds at first. */
  readonly initialText: string;
  /** Adds the text as a document; resolves once it is in the project, or with why it is not. */
  readonly onAdd: (text: string, name: string) => Promise<EngineError | undefined>;
  readonly onClose: () => void;
}

/** Where the text goes, as the title says it. */
const placeName = (projectName: string | undefined) => (projectName === undefined ? "a new project" : `“${projectName}”`);

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** "Pasted text 2026-12-30 14.05": never taken from the text, as it ends up in the names of downloads. */
const nameAt = (now: Date) => `Pasted text ${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())} ${twoDigits(now.getHours())}.${twoDigits(now.getMinutes())}`;

/** The name typed without the dots and spaces before it, as a file whose name starts with a dot is hidden and not added; `filledIn` when nothing is left. */
function nameFrom(typed: string, filledIn: string): string {
  const name = typed.replace(/^[.\s]+/, "").trim();
  return name === "" ? filledIn : name;
}

/** "1,204 / 300,000", with an error icon and in red once the text is too long. */
function Counter({ id, characters }: { readonly id: string; readonly characters: number }) {
  const isOver = characters > mostCharacters;
  return (
    <div className={`-mt-1.5 flex items-center justify-end gap-1 text-xs tabular-nums ${isOver ? "text-mark" : "text-ink-muted"}`}>
      {isOver && (
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
          <path d="M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M10 6.5v4 M10 13.5v.01" />
        </svg>
      )}
      <span id={id}>
        {thousands.format(characters)} / {thousands.format(mostCharacters)}
      </span>
      <span role="status" className="sr-only">
        {isOver && "Too long"}
      </span>
    </div>
  );
}

/** Why the text was not added, with the way to add more when no document is left. */
function Refusal({ refusal }: { readonly refusal: EngineError }) {
  const { user } = useSignedIn();
  return (
    <p role="alert" className="rounded-md border border-mark/40 bg-fail-wash px-3 py-2">
      {pasteRefusalText(refusal, user.state === "visitor")}
      {refusal.code === "free-limit" && (
        <>
          {" "}
          <MoreDocuments className="underline hover:text-ink-muted" />
        </>
      )}
    </p>
  );
}

/**
 * The modal dialog that adds a pasted text to the project, or starts one with it (docs/designs/text-documents.md, section
 * 2): the text, counted against the most a document can have, and a name for it. It closes only once
 * the document is in the project; a refusal shows in it and the text stays. While the text is added
 * nothing in it can be pressed, Escape included. Closed, it gives focus back.
 */
export function PasteDialog({ projectName, initialText, onAdd, onClose }: PasteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();
  const countId = useId();
  const nameId = useId();
  const [text, setText] = useState(initialText);
  const [filledIn] = useState(() => nameAt(new Date()));
  const [name, setName] = useState(filledIn);
  const [adding, setAdding] = useState(false);
  const [refusal, setRefusal] = useState<EngineError | undefined>(undefined);
  const characters = charactersIn(text);
  const isOver = characters > mostCharacters;

  useEffect(() => {
    const before = document.activeElement;
    dialogRef.current?.showModal();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  async function add() {
    if (adding) return;
    setAdding(true);
    setRefusal(undefined);
    const refused = await onAdd(text, nameFrom(name, filledIn));
    if (refused === undefined) {
      onClose();
      return;
    }
    setAdding(false);
    setRefusal(refused);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!adding) onClose();
      }}
      onKeyDown={(event) => {
        // Chrome closes a dialog at a second Escape even when its cancel event is refused.
        if (adding && event.key === "Escape") event.preventDefault();
        keepFocus(event, "textarea, input, a, button:enabled");
      }}
      className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-scrim/30"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
        className="flex flex-col gap-3"
      >
        <h2 id={titleId} className="font-display text-lg font-semibold wrap-anywhere">
          Paste text into {placeName(projectName)}
        </h2>
        <label htmlFor={textId} className="font-semibold">
          Text
        </label>
        {/* A browser's online spell check would send the text out, and its history of forms keep it. */}
        <textarea
          id={textId}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          rows={12}
          value={text}
          readOnly={adding}
          aria-describedby={countId}
          aria-invalid={isOver}
          onChange={(event) => {
            setText(event.currentTarget.value);
            setRefusal(undefined);
          }}
          className="resize-y rounded border border-field bg-field-fill p-2 read-only:text-ink-muted aria-invalid:border-mark"
        />
        <Counter id={countId} characters={characters} />
        {refusal !== undefined && <Refusal refusal={refusal} />}
        <label htmlFor={nameId} className="font-semibold">
          Name
        </label>
        <input
          id={nameId}
          autoComplete="off"
          spellCheck={false}
          maxLength={100}
          value={name}
          readOnly={adding}
          onChange={(event) => setName(event.currentTarget.value)}
          className="rounded border border-field bg-field-fill px-2 py-1.5 read-only:text-ink-muted"
        />
        <div className="flex justify-end gap-2">
          <button type="button" disabled={adding} onClick={onClose} className="rounded-md border border-rule px-3 py-1.5 enabled:hover:bg-paper-sunk disabled:opacity-40">
            Cancel
          </button>
          {/* Only dimmed while the text is added, so it keeps the focus for a refusal. */}
          <button
            type="submit"
            disabled={isOver || text.trim() === ""}
            aria-disabled={adding || undefined}
            className="flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-1.5 text-white enabled:hover:bg-primary/85 disabled:opacity-40 aria-disabled:cursor-progress aria-disabled:opacity-40"
          >
            {adding ? (
              <>
                <Spinner />
                Adding…
              </>
            ) : (
              "Add"
            )}
          </button>
        </div>
      </form>
    </dialog>
  );
}
