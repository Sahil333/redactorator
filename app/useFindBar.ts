import { useRef, useState } from "react";
import type { DocumentId } from "../engine/model/project";
import { useWindowKeyDown } from "./useWindowKeyDown";

/** The find bar's text field, which Ctrl or Cmd+F puts focus in. */
export const FIND_FIELD_ID = "find-field";

/** Puts focus in the open find bar's field, with its text selected. */
function focusField() {
  const field = document.getElementById(FIND_FIELD_ID);
  if (!(field instanceof HTMLInputElement)) return;
  field.focus();
  field.select();
}

/** The find bar of the document in front (docs/designs/search-and-mark.md). */
export interface FindBar {
  readonly open: boolean;
  /** The text last searched for, which a document's bar starts with. */
  readonly last: () => string;
  readonly onQuery: (query: string) => void;
  readonly onClose: () => void;
  /** The button beside the zoom controls: opens the bar, or closes it. */
  readonly onToggle: () => void;
}

/**
 * Whether the find bar is open over the document in front, which Ctrl or Cmd+F opens in place of
 * the browser's own find, and the button beside the zoom controls toggles. It shows while the document's pages
 * are shown, and closes when another document, or another kind of tab, comes to the front. The text typed is kept in a ref, so typing re-renders
 * nothing here.
 */
export function useFindBar(active: DocumentId | undefined, { away, shown }: { readonly away: boolean; readonly shown: boolean }) {
  const inFront = away ? undefined : active;
  const [open, setOpen] = useState(false);
  const last = useRef("");
  const [openFor, setOpenFor] = useState(inFront);
  if (openFor !== inFront) {
    setOpenFor(inFront);
    setOpen(false);
  }
  // Opened, the bar puts focus in its field itself.
  const show = () => (open ? focusField() : setOpen(true));

  useWindowKeyDown((event) => {
    const findKey = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f";
    // A modal dialog keeps the keys; the bar would open behind it.
    if (!findKey || inFront === undefined || !shown || document.querySelector("dialog:modal") !== null) return;
    event.preventDefault();
    show();
  });

  const bar: FindBar = {
    open: open && inFront !== undefined && shown,
    last: () => last.current,
    onQuery: (query) => {
      last.current = query;
    },
    onClose: () => setOpen(false),
    onToggle: () => (open ? setOpen(false) : show()),
  };
  return bar;
}
