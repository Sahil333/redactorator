// One value merges across the files of a project (docs/designs/merge-across-files.md). Each is kept
// in the document it was made in, and holds for them all: what each document has of them, which
// stand-in one borrows, and the values of other documents one can be made with. Pure functions.
import { REDACTED, type MarkType } from "./markTypes";
import { rowKey, type Mark } from "./marks";
import { keyOf } from "./match";
import { mainSpelling, mainText, oneValueOf, rowText, type OneValue } from "./oneValues";
import { everyDocument, type DocumentId, type Project, type ProjectDocument } from "./project";
import { hidingRows } from "./rows";
import { identityOf, writtenWith, type StandIn, type StandInRecord, type StandInTable } from "./standIns";

const orderOf = ({ at = 0 }: OneValue): number => at;

/** The number of the next merge or split in `project`, past every one it has. */
export const nextOrder = (project: Project): number => everyDocument(project).reduce((last, { oneValues }) => Math.max(last, ...oneValues.map(orderOf)), 0) + 1;

/** What `statements` come to, the later ones over the earlier: one that holds a spelling again takes it, and leaves nothing of the merge it was in. */
function inForce(statements: readonly OneValue[]): readonly OneValue[] {
  let held: readonly OneValue[] = [];
  for (const each of statements.toSorted((a, b) => orderOf(a) - orderOf(b))) {
    const keys = new Set(each.rows.map(({ key }) => key));
    held = [...held.filter(({ rows }) => !rows.some(({ key }) => keys.has(key))), each];
  }
  return held.filter(({ rows }) => rows.length > 1);
}

type Own = Pick<ProjectDocument, "id" | "oneValues">;

// A project record never changes once made, so what each document has is worked out once for it.
const sharedBy = new WeakMap<Project, Map<DocumentId | undefined, { readonly own: readonly OneValue[] | undefined; readonly shared: readonly OneValue[] }>>();

/**
 * The one value merges that hold in `document`, or without one in the project: its own, and every other document's but
 * those typed Redacted, which hide in their own alone. Two made before any was numbered hold by the order of their documents, its own last.
 */
export function sharedValues(project: Project, document?: Own): readonly OneValue[] {
  const known = sharedBy.get(project) ?? new Map();
  sharedBy.set(project, known);
  const last = known.get(document?.id);
  if (last !== undefined && last.own === document?.oneValues) return last.shared;
  const others = everyDocument(project).flatMap(({ id, oneValues }) => (id === document?.id ? [] : oneValues.filter(({ type, rows }) => type !== REDACTED || rows.length === 1)));
  const shared = inForce([...others, ...(document?.oneValues ?? [])]);
  known.set(document?.id, { own: document?.oneValues, shared });
  return shared;
}

/** `document` with the merges that hold in it in place of its own, as its list and its stand-ins have them. */
export const withShared = <T extends Own>(project: Project, document: T): T => {
  const oneValues = sharedValues(project, document);
  return oneValues.length === 0 && document.oneValues.length === 0 ? document : { ...document, oneValues };
};

/** `table`'s records with what each restores to: the main spelling of the merge that is written with it, or the text it was given for. */
export const restoring = (table: StandInTable, shared: readonly OneValue[]): readonly StandInRecord[] =>
  table.given.map((record) => {
    const key = identityOf(record);
    const one = shared.find((each) => identityOf(mainSpelling([each], record)) === key && each.rows.some(({ text }) => keyOf(text) === record.key));
    return one === undefined ? record : { ...record, text: mainText(one) };
  });

/** A value to merge: its row's name, its text and its type. */
export interface Spelled {
  readonly key: string;
  readonly text: string;
  readonly type: MarkType;
}

/** The stand-in `value` is written with by itself, if it was given one. */
export const ownStandIn = (table: StandInTable, { type, text }: Spelled): StandIn | undefined => writtenWith(table, { type, key: keyOf(text) });

/** Of `values`, the one whose stand-in went out, one of `out`, which a merge of them borrows; of several the one given first. */
export function borrowedOf(values: readonly Spelled[], table: StandInTable, out: ReadonlySet<StandIn>): Spelled | undefined {
  const gone = new Map(values.flatMap((value) => {
    const standIn = ownStandIn(table, value);
    return standIn !== undefined && out.has(standIn) ? [[standIn, value] as const] : [];
  }));
  const first = table.given.find(({ standIn }) => gone.has(standIn));
  return first && gone.get(first.standIn);
}

/** A value other documents hide, as its row has it, and where: its spellings, their files, and how many places it has in them. */
export interface OtherValue extends Spelled {
  readonly spellings: readonly Spelled[];
  readonly files: readonly [string, ...string[]];
  readonly places: number;
}

/** The value of the row `key` of text, whose marks are `places`, whole where a merge of `shared` has it; undefined for a part of an image and for a Redacted one. */
function valueOf(key: string, [first]: readonly Mark[], shared: readonly OneValue[]): Omit<OtherValue, "files" | "places"> | undefined {
  if (first?.target.kind !== "text" || first.type === REDACTED) return undefined;
  const one = oneValueOf(shared, key);
  if (one !== undefined) return { key: one.main, text: mainText(one), type: one.type, spellings: one.rows };
  const value = { key, text: rowText(first), type: first.type };
  return { ...value, spellings: [value] };
}

/**
 * The values `documents` hide that can be merged with one of `here`: of text, not Redacted, and in no row of its list, where
 * they are picked. `shared`: the merges that hold in it, each of which is one value.
 */
export function otherValues(documents: readonly ProjectDocument[], { marks, visible }: ProjectDocument, shared: readonly OneValue[]): readonly OtherValue[] {
  const listed = new Set([...marks, ...visible.filter(({ removed }) => removed === undefined)].map(rowKey));
  const rows = documents.flatMap(({ file, marks: own }) => [...hidingRows(own)].flatMap(([key, places]) => {
    const value = valueOf(key, places, shared);
    return value === undefined || value.spellings.some((each) => listed.has(each.key)) ? [] : [{ value, file, places: places.length }];
  }));
  return [...Map.groupBy(rows, ({ value }) => identityOf(value)).values()].flatMap((same): OtherValue[] => {
    const [first] = same;
    const [file = "", ...more] = new Set(same.map((each) => each.file));
    return first === undefined ? [] : [{ ...first.value, files: [file, ...more], places: same.reduce((sum, each) => sum + each.places, 0) }];
  });
}
