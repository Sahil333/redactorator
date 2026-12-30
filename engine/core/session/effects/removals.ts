// Removing a value from the list and bringing it back (docs/designs/phased-workbench.md, section 3,
// "A removed value"): each is one step of undo over the document's places. What Auto found of the row
// settles first, for that row alone, so there is one kind of place to remove.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { RowPlaceRef } from "../../../api/state";
import type { FindingPlace } from "../../../model/findings";
import { isPageIndex } from "../../../model/geometry";
import { ownRowKey, rowKey, type Mark } from "../../../model/marks";
import { mainText, oneValueOf, rowsWith, rowText } from "../../../model/oneValues";
import { listed, nextPlaceId, type Places } from "../../../model/places";
import { lastRemoval, removalsIn, withBroughtBack, withRemoved } from "../../../model/removals";
import { targetAs, type EdgesOn } from "../../../model/rowEdges";
import { textTarget } from "../../../model/selection";
import { isInside, markOf, namedIn, shaperOf, withEveryPlace, withRowsSettled, withUncovered, type At, type Named, type ShapeHost } from "./shaping";

const done: Result<void> = { ok: true, value: undefined };
const unknownRow: Result<never> = { ok: false, error: { code: "unknown-row" } };

/** A place of an open finding as a place of the document, to remove alone or with what covers it. */
function placeFound(rows: Places, { pages, found }: Pick<EdgesOn, "pages" | "found">, key: string, { page, start, end }: FindingPlace): Mark | undefined {
  const row = found.get(key);
  const target = textTarget(pages, [{ page, start, end, key }]);
  if (row === undefined || typeof target === "string") return undefined;
  return { id: nextPlaceId(rows), type: row.type, linkId: "", isNew: false, target, source: row.source, ...(row.reach === "here" && { reach: row.reach }) };
}

/** `rows` with every place that is open in a finding of another row than `keys`, and stands wholly inside one of `under`, as a place of its own. */
function withFoundUnder(rows: Places, on: EdgesOn, keys: ReadonlySet<string>, under: readonly FindingPlace[]): Places {
  const others = [...on.found].filter(([key]) => !keys.has(key));
  const inside = others.flatMap(([key, { places }]) => places.filter(({ span }) => under.some((outer) => isInside(span, outer))).map((place) => ({ key, ...place })));
  let { marks, visible } = rows;
  for (const { key, span, ticked } of inside) {
    const mark = placeFound({ marks, visible }, on, key, span) ?? [];
    if (ticked) marks = marks.concat(mark);
    else visible = visible.concat(mark);
  }
  return { marks, visible };
}

/**
 * `rows` with a place for each spelling of `keys` that has none of its own, where it stands inside a longer one of them: removed with
 * it, or an open finding of it would be listed there once the longer one is gone.
 */
function withSpellingsInside(rows: Places, keys: ReadonlySet<string>, { pages, others }: EdgesOn): Places {
  const own = [...rows.marks, ...rows.visible].filter((mark) => keys.has(rowKey(mark)));
  const has = new Set(own.map(rowKey));
  let { marks } = rows;
  for (const key of keys) {
    if (has.has(key)) continue;
    for (const place of others(key)) {
      const over = own.find(({ target }) => target.kind === "text" && target.pieces.some((piece) => isInside(place, piece)));
      const target = over !== undefined && isPageIndex(place.page) ? targetAs({ pages }, { ...place, page: place.page }, key) : undefined;
      if (over !== undefined && target !== undefined) marks = [...marks, { id: nextPlaceId({ ...rows, marks }), type: over.type, linkId: "", isNew: false, target, ...(over.source !== undefined && { source: over.source }) }];
    }
  }
  return { ...rows, marks };
}

/** The document's places with the rows `keys` removed, and what their ticked merged marks cover. */
function withRowsRemoved(at: At, keys: ReadonlySet<string>): Places | undefined {
  const settled = withRowsSettled(at, [...keys]);
  if (settled === undefined) return undefined;
  const whole = withSpellingsInside(withEveryPlace(settled, keys, at.on), keys, at.on);
  const under = whole.marks.flatMap((mark) => (mark.merged === true && mark.target.kind === "text" && keys.has(rowKey(mark)) ? mark.target.pieces : []));
  const isUnder = ({ target }: Mark) => target.kind === "text" && target.pieces.every((piece) => under.some((outer) => isInside(piece, outer)));
  const rows = withRemoved(withFoundUnder(whole, at.on, keys, under), (mark) => (keys.has(rowKey(mark)) ? {} : isUnder(mark) ? { as: "under" } : undefined));
  const by = lastRemoval(rows.visible);
  return withUncovered(rows, rows.visible.filter(({ removed }) => removed?.by === by), at.on);
}

/** The document's places with the place `ref` removed alone. */
function withPlaceRemoved(at: At, ref: RowPlaceRef): { readonly rows: Places; readonly mark: Mark } | undefined {
  const { record, on } = at;
  const named = namedIn(at, ref);
  const from = named === undefined ? record : withPlaceMarked(at, named);
  const mark = from && (named === undefined ? boxIn(from, ref) : markOf(from, named));
  return mark && { mark, rows: withUncovered(withRemoved(from, ({ id }) => (id === mark.id ? { as: "place" } : undefined)), [mark], on) };
}

/**
 * The document's places with the place `named` among them. One of a row that Auto found, and that has marks too, settles with its row,
 * whose other places would take their ticks from the marks that are left; one of a finding alone leaves that open.
 */
function withPlaceMarked(at: At, named: Named): Places | undefined {
  const { record, on } = at;
  if (listed(record, named.own)) return withRowsSettled(at, [named.own]);
  const mark = placeFound(record, on, named.key, named.pieces[0]);
  const isTicked = on.found.get(named.key)?.places.some(({ span, ticked }) => ticked && isInside(span, named.pieces[0])) === true;
  if (mark === undefined) return undefined;
  return isTicked ? { marks: [...record.marks, mark], visible: record.visible } : { marks: record.marks, visible: [...record.visible, mark] };
}

/** The drawn box that `ref` names, which has no text to settle. */
const boxIn = ({ marks, visible }: Places, ref: RowPlaceRef): Mark | undefined => [...marks, ...visible].find(({ id, target }) => "mark" in ref && id === ref.mark && target.kind === "box");

/** `review.remove`, `review.onlyHere` and `review.bringBack`. */
export function removalsOf(host: ShapeHost): Pick<Session["review"], "remove" | "onlyHere" | "bringBack"> {
  const { onDocument, shaped } = shaperOf(host);
  const { findings, lastStep, undo } = host;

  return {
    remove: (document, row, ref) =>
      onDocument<void>(document, (at) => {
        const { record } = at;
        const one = oneValueOf(record.oneValues, row);
        const keys = new Set(rowsWith(record.oneValues, row));
        const rows = withRowsRemoved(at, keys);
        const by = rows && lastRemoval(rows.visible);
        const removal = rows && removalsIn(rows.visible).find((each) => each.by === by);
        // The last removal is an earlier one when the row has no place to take.
        if (rows === undefined || by === undefined || by === lastRemoval(record.visible) || removal === undefined || removal.rows.length === 0) return unknownRow;
        const own = removal.places.filter(({ removed }) => removed?.as === undefined);
        const [first] = removal.places;
        // One place of a merge is no value by itself, so only a value of its own can go at one place.
        const isMerged = one !== undefined || own.some(({ merge, merged }) => merge !== undefined || merged === true);
        const isOne = ref !== undefined && !isMerged && own.length > 1;
        shaped(at, rows, { step: { kind: "edit", change: "removed", mark: first.id, key: row, ...textOf(first, one && mainText(one)), places: own.length, ...(isOne && { at: ref }) } });
        findings.removalMade(document, by);
        return done;
      }),
    async onlyHere(document) {
      const last = lastStep(document);
      if (last?.kind !== "edit" || last.change !== "removed" || last.at === undefined) return unknownRow;
      const { at: ref } = last;
      const undone = undo(document);
      if (!undone.ok) return undone;
      return onDocument<void>(document, (at) => {
        const made = withPlaceRemoved(at, ref);
        if (made === undefined) return unknownRow;
        const { rows, mark } = made;
        shaped(at, rows, { step: { kind: "edit", change: "removed", mark: mark.id, key: rowKey(mark), ...textOf(mark), places: 1, isAlone: true } });
        findings.removalMade(document, lastRemoval(rows.visible));
        return done;
      });
    },
    bringBack: (document, by) =>
      onDocument<void>(document, (at) => {
        const { record, on } = at;
        const removal = removalsIn(record.visible).find((each) => each.by === by);
        const back = withBroughtBack(record, by);
        if (removal === undefined || back === undefined) return unknownRow;
        // A row lists every place of its text: one that had none left may have come back for this place alone.
        const rows = withEveryPlace(back, new Set(removal.places.map(ownRowKey)), on);
        const [first] = removal.places;
        const one = removal.rows.flatMap((row) => oneValueOf(record.oneValues, row) ?? [])[0];
        const key = one?.main ?? removal.rows[0] ?? rowKey(first);
        shaped(at, rows, { step: { kind: "edit", change: "broughtBack", mark: first.id, key, ...textOf(first, one && mainText(one)) } });
        return done;
      }),
  };
}

/** What a step says of the value of `mark`: nothing for a box, which has no text. */
const textOf = (mark: Mark, main?: string): { readonly text?: string } => (mark.target.kind === "box" ? {} : { text: main ?? rowText(mark) });
