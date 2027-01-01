// A one value merge across the files of a project (docs/designs/merge-across-files.md): what a value
// is written as once the merges of every document count, which spelling a merge can take as its main
// one, and the values of other documents it can be made with. Pure functions.
import { REDACTED, type MarkType } from "./markTypes";
import { rowKey, type Mark } from "./marks";
import { keyOf, plainKey } from "./match";
import { mainText, rowText, type OneValue } from "./oneValues";
import { everyDocument, type DocumentId, type Project, type ProjectDocument } from "./project";
import { hidingRows } from "./rows";
import { identityOf, writtenWith, type StandIn, type StandInRecord, type StandInTable } from "./standIns";

/** The one value merges a document's stand-ins go by: its own, and those of the project's other documents that count there. */
export interface Merges {
  readonly own: readonly OneValue[];
  readonly others: readonly OneValue[];
}

/** A value as a stand-in knows it: its identity and its text. */
type Value = Omit<StandInRecord, "standIn">;

// A project record never changes once made, so what its documents lend each other is worked out once for it.
const lentBy = new WeakMap<Project, ReadonlyMap<DocumentId, readonly OneValue[]>>();

/** The merges of `document` that count in the others: not one typed Redacted, which has no stand-in, nor one with no spelling in its list. */
function lent({ oneValues, marks, visible }: ProjectDocument): readonly OneValue[] {
  if (oneValues.length === 0) return oneValues;
  const listed = new Set([...marks, ...visible.filter(({ removed }) => removed === undefined)].map(rowKey));
  return oneValues.filter(({ type, rows }) => type !== REDACTED && rows.some(({ key }) => listed.has(key)));
}

/** The merges `document` is written by, in `project` as it is now, drafts too. */
export function mergesFor(project: Project, { id, oneValues }: Pick<ProjectDocument, "id" | "oneValues">): Merges {
  const byDocument = lentBy.get(project) ?? new Map(everyDocument(project).map((document) => [document.id, lent(document)]));
  lentBy.set(project, byDocument);
  return { own: oneValues, others: [...byDocument].flatMap(([each, merges]) => (each === id ? [] : merges)) };
}

const isSame = (a: Value, b: Value) => a.type === b.type && a.key === b.key;

/** `one`'s main spelling as a value; undefined where `value` is none of its spellings, by its text and the type it had before the merge or got in it. */
function mainFor(one: OneValue, value: Value): Value | undefined {
  const isIn = one.rows.some(({ key, type }) => (value.type === one.type || value.type === type) && plainKey(key) === value.key);
  const text = mainText(one);
  return isIn && text !== "" ? { type: one.type, key: keyOf(text), text } : undefined;
}

/** The main spelling that `merges` give `value`, where they all give the same. */
function followed(merges: readonly OneValue[], value: Value): Value | undefined {
  const [first, ...rest] = merges.flatMap((one) => mainFor(one, value) ?? []).filter((main) => !isSame(main, value));
  return first !== undefined && rest.every((main) => isSame(main, first)) ? first : undefined;
}

/**
 * What a place that reads as `value` is written as (docs/designs/merge-across-files.md, section 3): the main spelling of
 * the document's own merge, and from there, or from itself, on through the other documents' merges for as long as they
 * agree. So two merges that share a spelling join no others of theirs. In a circle it is the same one wherever it is entered.
 */
export function writtenAs<T extends Value>({ own, others }: Merges, value: T): T {
  const start = own.flatMap((one) => mainFor(one, value) ?? [])[0] ?? value;
  // From there on every merge counts, its own too, so that two documents that go in a circle find the same one.
  const all = [...own, ...others];
  const path: Value[] = [start];
  for (let at: Value = start; at.type !== REDACTED; ) {
    const next = followed(all, at);
    if (next === undefined) break;
    const seen = path.findIndex((each) => isSame(each, next));
    if (seen !== -1) return { ...value, ...path.slice(seen).toSorted((a, b) => (identityOf(a) < identityOf(b) ? -1 : 1))[0] };
    path.push(next);
    at = next;
  }
  const last = path.at(-1) ?? value;
  return last === value ? value : { ...value, type: last.type, key: last.key, text: last.text };
}

/** A value to merge: its row's name, its text and its type. */
export interface Spelled {
  readonly key: string;
  readonly text: string;
  readonly type: MarkType;
}

/** A spelling a merge can have as its main one: the row's name; and the text, the type and the stand-in, if it has one yet, the merge is then written as. */
export interface MainOption extends Spelled {
  readonly standIn?: StandIn;
}

/** The spellings a merge can have as its main one. `isSettled`: stand-ins that went out, or other documents' merges, decide them, and each brings its type. */
export interface MainChoice {
  readonly options: readonly MainOption[];
  readonly isSettled: boolean;
}

/**
 * The main spellings a merge of `values` can have (docs/designs/merge-across-files.md, section 2). One whose stand-in went
 * out, one of `out`, is borrowed: alone, or to choose among where several did. Otherwise, and where another document has
 * merged one of them, it is any of them; also where one is Redacted, which no stand-in may change unasked.
 */
export function mainChoice(values: readonly Spelled[], others: readonly OneValue[], table: StandInTable, out: ReadonlySet<StandIn>): MainChoice {
  const all = values.map(({ key, text, type }) => {
    const value: Value = { key: keyOf(text), text, type };
    const as = writtenAs({ own: [], others }, value);
    const standIn = writtenWith(table, as);
    const option: MainOption = { key, text: as.text, type: as.type, ...(standIn && { standIn }) };
    return { option, own: writtenWith(table, value), isElsewhere: as !== value };
  });
  const options = all.map(({ option }) => option);
  if (values.some(({ type }) => type === REDACTED)) return { options, isSettled: false };
  if (all.some(({ isElsewhere }) => isElsewhere)) return { options, isSettled: true };
  const gone = new Map(all.flatMap(({ own, option }) => (own !== undefined && out.has(own) ? [[own, option] as const] : [])).toReversed());
  return gone.size === 0 ? { options, isSettled: false } : { options: [...gone.values()].toReversed(), isSettled: true };
}

/** A value other documents hide, and where: their files, and how many places it has in them. */
export interface OtherValue extends Spelled {
  readonly files: readonly [string, ...string[]];
  readonly places: number;
}

const isText = (mark: Mark | undefined): mark is Mark => mark?.target.kind === "text";

/** The values `documents` hide that can be merged with one of `here`: of text, not Redacted, and not in its list, where they are picked. */
export function otherValues(documents: readonly ProjectDocument[], { marks, visible }: ProjectDocument): readonly OtherValue[] {
  const listed = new Set([...marks, ...visible.filter(({ removed }) => removed === undefined)].map(rowKey));
  const values = new Map<string, OtherValue>();
  for (const document of documents) {
    for (const [key, places] of hidingRows(document.marks)) {
      const [first] = places;
      if (!isText(first) || first.type === REDACTED || listed.has(key)) continue;
      const { type } = first;
      const name = identityOf({ type, key });
      const known = values.get(name);
      values.set(name, { key, text: rowText(first), type, files: known === undefined ? [document.file] : [...known.files, document.file], places: (known?.places ?? 0) + places.length });
    }
  }
  return [...values.values()];
}
