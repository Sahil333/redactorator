import type { KeyboardEvent } from "react";

/**
 * Keeps Tab inside a modal dialog. A modal dialog keeps the page behind it out of reach, but Tab
 * could still leave for the browser's own controls: from either end it goes round to the other.
 * `controls` selects the dialog's controls that take focus.
 */
export function keepFocus(event: KeyboardEvent<HTMLDialogElement>, controls: string): void {
  if (event.key !== "Tab") return;
  const inside = [...event.currentTarget.querySelectorAll<HTMLElement>(controls)];
  const edge = event.shiftKey ? inside[0] : inside.at(-1);
  if (edge === undefined || document.activeElement !== edge) return;
  event.preventDefault();
  (event.shiftKey ? inside.at(-1) : inside[0])?.focus();
}
