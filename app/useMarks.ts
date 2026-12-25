import { useEffect, useState } from "react";
import type { Session, TargetInput } from "../engine/api/facade";
import type { DocumentHandle } from "../engine/api/state";
import { itemKey, type Mark } from "../engine/model/marks";
import { builtInMarkTypes, customMarkType, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import { hiddenAt, reachesHere, type Places, type RowReach } from "../engine/model/places";
import { plural, type Pending } from "./marks";
import type { Selecting } from "./useSelected";

export type Marks = ReturnType<typeof useMarks>;

/**
 * The places drawn stronger, and what pointing at, clicking, ticking and removing one does: what
 * the pages and the marks panel share. A place is a mark, or a place left visible.
 */
export type MarkFocus = Pick<Marks, "highlighted" | "selected" | "highlight" | "select" | "remove" | "toggle" | "visibleIds">;

/**
 * What the type picker's foot says of a new mark's place (docs/designs/phased-workbench.md,
 * section 4): "Already hidden." when a mark of a value that reaches every place hides it; else,
 * once the search has answered, how many other places its value has here. It never waits.
 */
function useFoot(session: Session, handle: DocumentHandle | undefined, pending: Pending | undefined, places: Places): string | undefined {
  const [counted, setCounted] = useState<{ readonly pending: Pending; readonly others: number } | undefined>(undefined);
  useEffect(() => {
    if (pending === undefined || handle === undefined) return;
    let current = true;
    void session.marks.places(handle, pending.target).then((found) => {
      if (current && found.ok) setCounted({ pending, others: found.value.others });
    });
    return () => {
      current = false;
    };
  }, [session, handle, pending]);
  if (pending === undefined) return undefined;
  const hider = hiddenAt(places.marks, pending.target);
  if (hider !== undefined && !reachesHere(places, itemKey(hider))) return "Already hidden.";
  if (counted?.pending !== pending) return undefined;
  return counted.others === 0 ? "Nowhere else here." : `Also at ${plural(counted.others, "more place")}.`;
}

/**
 * The open document's marks, the new mark waiting for its type, and the types on offer.
 * The marks belong to the project; the Session changes them. `selected` holds the mark clicked on
 * its page or stepped to from its row, which stays chosen until another mark or a finding is.
 * `say` tells a screen reader of each new mark.
 */
export function useMarks(session: Session, handle: DocumentHandle | undefined, { marks, visible }: Places, customTypes: readonly string[], { selected, setSelected }: Selecting, say: (text: string) => void) {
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

  const foot = useFoot(session, handle, pending, { marks, visible });

  /** Marks the new mark's place as `type`: every place of its value, or with `reach` "here" this one alone. */
  function add(type: MarkTypeOption, reach: RowReach = "every") {
    if (pending === undefined || handle === undefined) return;
    setLastType(type.id);
    const added = session.marks.add({ handle, type: type.id, target: pending.target, reach });
    setPending(undefined);
    if (!added.ok) return;
    // "Only here" on a place a mark hides already changes nothing, and gives that mark.
    const already = [...marks, ...visible].some(({ id }) => id === added.value.markId);
    // Highlighted, a new mark shows its type until the pointer or the marks panel moves on.
    setHighlighted(added.value.markId);
    say(already ? "Already hidden." : `Marked ${pending.target.kind === "text" ? pending.target.text : "a box"}${reach === "here" ? " here" : ""}`);
  }

  const places = [...marks, ...visible];
  const visibleIds = new Set(visible.map(({ id }) => id));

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
    visible,
    /** Every place, hidden or left visible, as the pages draw them. */
    places,
    visibleIds,
    pending,
    foot,
    highlighted,
    selected: places.find(({ id }) => selected?.kind === "mark" && selected.mark === id)?.id,
    typeOptions,
    lastType,
    propose: (proposed: Pending) => {
      letGoOfFinding();
      setPending(proposed);
    },
    cancel: () => setPending(undefined),
    add,
    addHere: (type: MarkTypeOption) => add(type, "here"),
    addAll,
    /** A value has one type, so retyping a mark retypes its item. */
    retype: (mark: Mark, type: MarkTypeOption) => {
      setLastType(type.id);
      letGoOfFinding();
      if (documentKey !== undefined) session.marks.retype(documentKey, mark.id, type.id);
    },
    /** Takes a place's row away, every place of it, hidden or left visible. */
    remove: (removed: Mark) => {
      if (documentKey !== undefined) session.marks.remove(documentKey, removed.id);
    },
    /** Unticks a hidden place, or ticks a visible one: what its cross on the page does. */
    toggle: (place: Mark) => {
      if (documentKey !== undefined) session.marks.setHidden(documentKey, [place.id], visibleIds.has(place.id));
    },
    /** Ticks or unticks every place of `row`, the row's own box. */
    tickRow: (row: readonly Mark[], hidden: boolean) => {
      if (documentKey !== undefined) session.marks.setHidden(documentKey, row.filter(({ id }) => visibleIds.has(id) === hidden).map(({ id }) => id), hidden);
    },
    /** The row of `place` reaching every place, all ticked ("Hide all"), or only here, its ticks kept. */
    setReach: (place: Mark, reach: RowReach) => {
      if (documentKey !== undefined) session.marks.setReach(documentKey, itemKey(place), reach);
    },
    link: (mark: Mark, linkId: string) => {
      if (documentKey !== undefined) session.labelling.link(documentKey, mark.id, linkId);
    },
    highlight: setHighlighted,
    /** Selects the mark, or nothing, a finding included. */
    select: (mark: Mark["id"] | undefined) => setSelected(mark === undefined ? undefined : { kind: "mark", mark }),
  };
}
