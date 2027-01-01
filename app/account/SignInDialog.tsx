import { useEffect, useRef, type ComponentProps } from "react";
import { keepFocus } from "../dialogFocus";
import { visitorLimitText } from "../errors";
import { failedSignIns } from "./GatePage";
import { SignIn } from "./SignIn";
import type { SignInRefusal } from "./state";

const words = {
  offer: { heading: "Keep going with an account", text: `${visitorLimitText} Sign in to use the app freely during the beta. Your projects can come with you.`, decline: "Not now" },
  limit: { heading: "Sign in to add more documents", text: "Your projects can come with you.", decline: "Cancel" },
  header: { heading: "Sign in", text: "New here? Signing in makes your account.", decline: "Cancel" },
} as const;

/** What opened the dialog: the offer after a first download, a message about the limit, or the header's button. */
export type SignInReason = keyof typeof words;

interface SignInDialogProps extends Pick<ComponentProps<typeof SignIn>, "onSignedIn"> {
  /** What opened it, or why the last sign-in with Google failed. */
  readonly why: SignInReason | SignInRefusal;
  /** Makes the app ready for a sign-in, its work saved; false when it may not go on. */
  readonly onReady: () => Promise<boolean>;
  /** Leaves for Google; whether the page is being left. */
  readonly onGoogle: () => Promise<boolean>;
  readonly onClose: () => void;
}

const isFailure = (why: SignInDialogProps["why"]): why is SignInRefusal => why in failedSignIns;

/** The sign-in card as a modal dialog over a visitor's app (docs/designs/try-before-sign-in.md, section 4). Closed, it gives focus back. */
export function SignInDialog({ why, onReady, onGoogle, onSignedIn, onClose }: SignInDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { heading, text, decline } = isFailure(why) ? { ...failedSignIns[why], decline: "Cancel" } : words[why];
  useEffect(() => {
    const before = document.activeElement;
    dialogRef.current?.showModal();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  // Getting ready may wait for a file being added, and the dialog may be closed meanwhile.
  const ready = async () => (await onReady()) && dialogRef.current !== null;
  const closing = (
    <button type="button" onClick={onClose} className="h-10 w-full rounded-md border border-rule px-4 hover:bg-paper-sunk">
      {decline}
    </button>
  );
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="gate-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => keepFocus(event, "a, input, button")}
      className="m-auto w-full max-w-sm bg-transparent backdrop:bg-scrim/30"
    >
      <SignIn title={heading} onGoogle={async () => (await ready()) && onGoogle()} beforeCode={ready} onSignedIn={onSignedIn} closing={closing}>
        <p className={isFailure(why) ? undefined : "text-ink-muted"}>{text}</p>
      </SignIn>
    </dialog>
  );
}
