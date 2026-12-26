import type { History } from "./TopBar";
import { useWindowKeyDown } from "./useWindowKeyDown";

/** Inputs that take no text, and so have no undo of their own: a tick, such as a findings row's, keeps the app's undo. */
const noText = new Set(["checkbox", "radio", "file", "color", "range", "button", "submit", "reset", "image"]);

/** Whether `target` is a field that text is typed in. */
export const isTextField = (target: EventTarget | null) => target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !noText.has(target.type));

/** A modal dialog is open: it asks about the record as it is, such as an approval's count of values, which a key must not change behind it. */
const dialogOpen = () => document.querySelector("dialog:modal") !== null;

/** Ctrl or Cmd with Z undoes; with Shift and Z, or with Y, it redoes. A text field keeps its own undo, and an open dialog takes none. */
export function useUndoKeys(history: History | undefined) {
  useWindowKeyDown((event) => {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || (key !== "z" && key !== "y") || isTextField(event.target) || history === undefined || dialogOpen()) return;
    event.preventDefault();
    const redo = key === "y" || event.shiftKey;
    if (redo && history.canRedo) history.onRedo();
    if (!redo && history.canUndo) history.onUndo();
  });
}
