import { useState } from "react";
import type { Session, TargetInput } from "../engine/api/facade";
import type { DocumentHandle } from "../engine/api/state";
import type { Mark } from "../engine/model/marks";
import { builtInMarkTypes, customMarkType, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import type { Pending } from "./marks";
import type { Selecting } from "./useSelected";

export type Marks = ReturnType<typeof useMarks>;

/** The marks drawn stronger, and what pointing at, clicking and removing one does: what the pages and the marks panel share. */
export type MarkFocus = Pick<Marks, "highlighted" | "selected" | "highlight" | "select" | "remove">;

/**
 * The open document's marks, the new mark waiting for its type, and the types on offer.
 * The marks belong to the project; the Session changes them. `selected` holds the mark clicked on
 * its page or stepped to from its row, which stays chosen until another mark or a finding is.
 * `say` tells a screen reader of each new mark.
 */
export function useMarks(session: Session, handle: DocumentHandle | undefined, marks: readonly Mark[], customTypes: readonly string[], { selected, setSelected }: Selecting, say: (text: string) => void) {
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  const [highlighted, setHighlighted] = useState<Mark["id"] | undefined>(undefined);
  // Redacted, so a project's first mark of free-form text needs only Enter.
  const [lastType, setLastType] = useState<MarkType>("other");
  const documentKey = handle?.document;
  const [shownKey, setShownKey] = useState(documentKey);
  if (shownKey !== documentKey) {
    setShownKey(documentKey);
    setPending(undefined);
    setHighlighted(undefined);
    setSelected((was) => (was?.kind === "mark" ? undefined : was));
  }
  /** A mark being made, or retyped, lets go of the finding selected: its handles could still take focus from the type picker, and a place it loses and gets back would move the pages. */
  const letGoOfFinding = () => setSelected((was) => (was?.kind === "finding" ? undefined : was));
  const typeOptions = [...builtInMarkTypes, ...customTypes.map(customMarkType)];

  function add(type: MarkTypeOption) {
    if (pending === undefined || handle === undefined) return;
    setLastType(type.id);
    const added = session.marks.add({ handle, type: type.id, target: pending.target });
    setPending(undefined);
    if (!added.ok) return;
    // Highlighted, a new mark shows its type until the pointer or the marks panel moves on.
    setHighlighted(added.value.markId);
    say(`Marked ${pending.target.kind === "text" ? pending.target.text : "a box"}`);
  }

  /** Marks every one of `targets` as `type`, one step of undo; how many it marked. */
  function addAll(targets: readonly TargetInput[], type: MarkTypeOption): number {
    if (handle === undefined) return 0;
    setLastType(type.id);
    const added = session.marks.addAll({ handle, type: type.id, targets });
    letGoOfFinding();
    return added.ok ? added.value.marks : 0;
  }

  return {
    marks,
    pending,
    highlighted,
    selected: marks.find(({ id }) => selected?.kind === "mark" && selected.mark === id)?.id,
    typeOptions,
    lastType,
    propose: (proposed: Pending) => {
      letGoOfFinding();
      setPending(proposed);
    },
    cancel: () => setPending(undefined),
    add,
    addAll,
    /** A value has one type, so retyping a mark retypes its item. */
    retype: (mark: Mark, type: MarkTypeOption) => {
      setLastType(type.id);
      letGoOfFinding();
      if (documentKey !== undefined) session.marks.retype(documentKey, mark.id, type.id);
    },
    /** Stops hiding a mark's item here, every place of it; approving stops it everywhere. */
    remove: (removed: Mark) => {
      if (documentKey !== undefined) session.marks.remove(documentKey, removed.id);
    },
    link: (mark: Mark, linkId: string) => {
      if (documentKey !== undefined) session.labelling.link(documentKey, mark.id, linkId);
    },
    highlight: setHighlighted,
    /** Selects the mark, or nothing, a finding included. */
    select: (mark: Mark["id"] | undefined) => setSelected(mark === undefined ? undefined : { kind: "mark", mark }),
  };
}
