import { useEffect, useId, useRef, type ReactNode } from "react";

const tones = {
  go: "bg-primary hover:bg-primary/85",
  delete: "bg-delete hover:bg-delete/85",
} as const;

interface AskDialogProps {
  /** The question, as the dialog's title. */
  readonly title: string;
  readonly children?: ReactNode;
  /** The label of the button that agrees. */
  readonly action: string;
  /** The colour of that button: "delete", red, for one that deletes something; "go", blue, unless given. */
  readonly tone?: keyof typeof tones;
  /** The label of the button that declines; "Cancel" unless the question needs its own words. */
  readonly decline?: string;
  /** Another answer, at the left end of the buttons' row. */
  readonly otherAnswer?: ReactNode;
  readonly onAgree: () => void;
  readonly onCancel: () => void;
}

/** A modal dialog in the centre of the view that asks one question, with the button that declines focused. */
export function AskDialog({ title, children, action, tone = "go", decline = "Cancel", otherAnswer, onAgree, onCancel }: AskDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialogRef.current?.showModal();
    // Another answer can come before Cancel in the row, so Cancel is given focus rather than left the first.
    cancelRef.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={onCancel}
      className="m-auto w-[28rem] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-scrim/30"
    >
      <div className="flex flex-col gap-3">
        <h2 id={titleId} className="font-display font-semibold text-lg wrap-anywhere">
          {title}
        </h2>
        {children}
        <div className="flex justify-end gap-2">
          {otherAnswer !== undefined && <div className="mr-auto">{otherAnswer}</div>}
          <button ref={cancelRef} type="button" onClick={onCancel} className="rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk">
            {decline}
          </button>
          <button type="button" onClick={onAgree} className={`rounded-md px-3.5 py-1.5 text-white ${tones[tone]}`}>
            {action}
          </button>
        </div>
      </div>
    </dialog>
  );
}
