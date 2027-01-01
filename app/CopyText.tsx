import { useId } from "react";
import { CopyIcon, copyIcon } from "./CopyIcon";
import { MenuItem, MenuPopover } from "./Menu";
import { Spinner } from "./Spinner";
import type { CopyChoice, CopyState } from "./useCopying";

/** The approved text's Copy, and why its menu's items are off while they are. */
export interface CopyText {
  readonly state: CopyState;
  readonly why: string | undefined;
  readonly onCopy: (choice: CopyChoice) => void;
}

const choices: readonly { readonly choice: CopyChoice; readonly label: string; readonly detail: string }[] = [
  { choice: "pseudonymised", label: "Pseudonymised", detail: "Names can be put back in the reply" },
  { choice: "redacted", label: "Redacted", detail: "Names can't be put back" },
];

const copiedText: Record<CopyChoice, string> = { pseudonymised: "Pseudonymised text copied.", redacted: "Redacted text copied." };

const dontPaste = "Don't paste yet.";

function CopyLabel({ at }: Pick<CopyState, "at">) {
  if (at === "copying")
    return (
      <>
        <Spinner />
        Copying…
      </>
    );
  return (
    <>
      <CopyIcon copied={at === "copied"} />
      {at === "copied" ? "Copied" : "Copy"}
    </>
  );
}

/**
 * Copy, the main button of an approved text: a menu of its two cleaned texts, whatever the switch
 * shows. One width in all its states, so what stands beside it stays in place.
 */
export function CopyTextButton({ copy: { state, why, onCopy }, className }: { readonly copy: CopyText; readonly className: string }) {
  const menuId = useId();
  const isCopying = state.at === "copying";
  return (
    <>
      <button type="button" {...(!isCopying && { popoverTarget: menuId })} aria-haspopup="menu" aria-description={why} aria-disabled={isCopying || undefined} className={`${className} min-w-28 justify-center`}>
        <CopyLabel at={state.at} />
      </button>
      <MenuPopover id={menuId} label="Copy">
        {choices.map(({ choice, label, detail }) => (
          <MenuItem key={choice} label={label} detail={[detail]} name={`Copy ${label.toLowerCase()}`} hint={detail} why={why} icon={copyIcon} onSelect={() => onCopy(choice)} />
        ))}
      </MenuPopover>
    </>
  );
}

/** Beside the buttons while a copy is under way, when the clipboard may still hold the raw text; and what a screen reader hears of a copy. */
export function CopyNote({ state }: Pick<CopyText, "state">) {
  return (
    <>
      {state.at === "copying" && (
        <span aria-hidden="true" className="whitespace-nowrap text-ink-muted">
          {dontPaste}
        </span>
      )}
      <p aria-live="polite" className="sr-only">
        {state.at === "copying" && `Copying. ${dontPaste}`}
        {state.at === "copied" && <span key={state.count}>{copiedText[state.choice]}</span>}
      </p>
    </>
  );
}
