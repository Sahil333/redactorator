import { useEffect, useState } from "react";
import type { Session, TargetInput } from "../engine/api/facade";
import type { DocumentHandle } from "../engine/api/state";
import { itemKey, type Mark } from "../engine/model/marks";
import { builtInMarkTypes, customMarkType, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import { hiddenAt, reachesHere, type Places, type RowReach } from "../engine/model/places";
import type { Pending } from "./marks";
import type { PickHere } from "./TypePicker";
import type { Selecting } from "./useSelected";

export type Marks = ReturnType<typeof useMarks>;

/**
 * The places drawn stronger, and what pointing at, clicking, ticking and removing one does: what
 * the pages and the marks panel share. A place is a mark, or a place left visible.
 */
export type MarkFocus = Pick<Marks, "highlighted" | "selected" | "highlight" | "select" | "remove" | "toggle" | "visibleIds">;

/**
 * What the type picker says of a new mark's place (docs/designs/phased-workbench.md, section 4):
 * how many places its value has in the document, once the search has answered, and whether a mark
 * of a value that reaches every place hides it already. It never waits.
 */
function useStanding(session: Session, handle: DocumentHandle | undefined, pending: Pending | undefined, places: Places): Pick<PickHere, "count" | "isHidden"> {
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
  const hider = pending && hiddenAt(places.marks, pending.target);
  return {
    count: pending !== undefined && counted?.pending === pending ? counted.others + 1 : undefined,
    isHidden: hider !== undefined && !reachesHere(places, itemKey(hider)),
  };
}

/**
 * The open document's marks, the new mark waiting for its type, and the types on offer.
 * The marks belong to the project; the Session changes them. `selected` holds the mark clicked on
 * its page or stepped to from its row, which stays chosen until another mark or a finding is.
 * `say` tells a screen reader of each new mark.
 */
export function useMarks(session: Session, handle: DocumentHandle | undefined, { marks, visible }: Places, customTypes: readonly string[], { selected, setSelected }: Selecting, say: (text: string) => void) {
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  // Whether the new mark is to hide its one place alone, the picker's "Only this": afresh for each new mark.
  const [onlyThis, setOnlyThis] = useState(false);
  const endPending = () => {
    setPending(undefined);
    setOnlyThis(false);
  };
  const [highlighted, setHighlighted] = useState<Mark["id"] | undefined>(undefined);
  // Redacted, so a project's first mark of free-form text needs only Enter.
  const [lastType, setLastType] = useState<MarkType>("other");
  const documentKey = handle?.document;
  const [shownKey, setShownKey] = useState(documentKey);
  if (shownKey !== documentKey) {
    setShownKey(documentKey);
    endPending();
    setHighlighted(undefined);
    setSelected((was) => (was?.kind === "mark" ? undefined : was));
  }
  /** A mark being made, or retyped, lets go of the finding selected: its handles could still take focus from the type picker, and a place it loses and gets back would move the pages. */
  const letGoOfFinding = () => setSelected((was) => (was?.kind === "finding" ? undefined : was));
  const typeOptions = [...builtInMarkTypes, ...customTypes.map(customMarkType)];

  const standing = useStanding(session, handle, pending, { marks, visible });

  /** Marks the new mark's place as `type`: every place of its value, or with `reach` "here" this one alone. */
  function add(type: MarkTypeOption, reach: RowReach = "every") {
    if (pending === undefined || handle === undefined) return;
    setLastType(type.id);
    const added = session.marks.add({ handle, type: type.id, target: pending.target, reach });
    endPending();
    if (!added.ok) return;
    // "Only here" on a place a mark hides already changes nothing, and gives that mark.
    const already = [...marks, ...visible].some(({ id }) => id === added.value.markId);
    // Highlighted, a new mark shows its type until the pointer or the marks panel moves on.
    setHighlighted(added.value.markId);
    say(already ? "Already hidden." : `Marked ${pending.target.kind === "text" ? pending.target.text : "a box"}${reach === "here" ? " here" : ""}`);
  }

  // In the order they were made, so ticking and unticking, which moves a place between the two lists, moves no row.
  const places = [...marks, ...visible].toSorted((a, b) => a.id - b.id);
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
    highlighted,
    selected: places.find(({ id }) => selected?.kind === "mark" && selected.mark === id)?.id,
    typeOptions,
    lastType,
    propose: (proposed: Pending) => {
      letGoOfFinding();
      setPending(proposed);
    },
    cancel: endPending,
    add,
    /** What the type picker needs to offer hiding the new mark's one place. */
    pickHere: { ...standing, onlyThis, onChoose: setOnlyThis, onPick: (type: MarkTypeOption) => add(type, "here") } satisfies PickHere,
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
    /**
     * What a place's cross on the page does. On a hidden place it unticks every place of the value.
     * The tick of a visible place undoes that: with no place hidden, in a row that reaches every
     * place, it ticks them all; else that place alone.
     */
    toggle: (place: Mark) => {
      if (documentKey === undefined) return;
      const row = places.filter((each) => itemKey(each) === itemKey(place));
      const hidden = row.filter(({ id }) => !visibleIds.has(id));
      const isVisible = visibleIds.has(place.id);
      const alone = isVisible && (hidden.length > 0 || reachesHere({ marks, visible }, itemKey(place)));
      session.marks.setHidden(documentKey, (alone ? [place] : isVisible ? row : hidden).map(({ id }) => id), isVisible);
    },
    /** Ticks or unticks one place alone, its box in the row's list. */
    tickPlace: (place: Mark) => {
      if (documentKey !== undefined) session.marks.setHidden(documentKey, [place.id], visibleIds.has(place.id));
    },
    /** Ticks or unticks every place of `row`, the row's own box. */
    tickRow: (row: readonly Mark[], hidden: boolean) => {
      if (documentKey !== undefined) session.marks.setHidden(documentKey, row.filter(({ id }) => visibleIds.has(id) === hidden).map(({ id }) => id), hidden);
    },
    /** The row of `place` reaching every place, all ticked (Spread on), or only here, its ticks kept (Spread off). */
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
