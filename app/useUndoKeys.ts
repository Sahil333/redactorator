import { useEffect, useEffectEvent } from "react";
import type { History } from "./TopBar";

/** Inputs that take no text, and so have no undo of their own: a tick, such as a findings row's, keeps the app's undo. */
const noText = new Set(["checkbox", "radio", "file", "color", "range", "button", "submit", "reset", "image"]);

const isTextField = (target: EventTarget | null) => target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !noText.has(target.type));

/** A modal dialog is open: it asks about the record as it is, such as Accept's count of ticked rows, which a key must not change behind it. */
const dialogOpen = () => document.querySelector("dialog:modal") !== null;

/** Ctrl or Cmd with Z undoes; with Shift and Z, or with Y, it redoes. A text field keeps its own undo, and an open dialog takes none. */
export function useUndoKeys(history: History | undefined) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || (key !== "z" && key !== "y") || isTextField(event.target) || history === undefined || dialogOpen()) return;
    event.preventDefault();
    const redo = key === "y" || event.shiftKey;
    if (redo && history.canRedo) history.onRedo();
    if (!redo && history.canUndo) history.onUndo();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);
}
