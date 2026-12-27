import type { Edit } from "./document";
import type { Box, PageIndex } from "./geometry";
import { imageKey, type ImageAnchor } from "./images";
import { cutKey, keyOf, type Cut } from "./match";
import { markTypeLabel, type MarkType } from "./markTypes";

/**
 * The part of a text mark on one page: a range of that page's text, one box per line, and the
 * letters it was made on. The text and boxes are the mark's identity; the offsets point at them in
 * the page's text as this build reads it, and are found again when a build reads it otherwise
 * (`textAnchor.ts`). Empty text is unknown, so the piece is lost.
 */
export interface TextPiece {
  readonly page: PageIndex;
  readonly start: number;
  readonly end: number;
  readonly boxes: readonly Box[];
  readonly text: string;
}

/**
 * What a mark covers: text, in one piece per page it runs across, or a drawn box. A box that
 * lies mostly on an image has that image's anchor once it spreads, within its document or as
 * its document is approved, or when it was spread there.
 */
export type MarkTarget =
  | {
      readonly kind: "text";
      readonly text: string;
      readonly pieces: readonly [TextPiece, ...TextPiece[]];
      /** Which ends of a value selected by hand lie inside a word: it is then found inside words there, in every place of its row. */
      readonly cut?: Cut;
    }
  | { readonly kind: "box"; readonly page: PageIndex; readonly box: Box; readonly image?: ImageAnchor };

export type TextTarget = Extract<MarkTarget, { kind: "text" }>;

/**
 * What made a mark: a run's pattern or model stage, the user's hand, or an answer at the gate to a
 * value hidden in another document (docs/designs/phased-workbench.md, section 1). A mark made
 * before versions has none.
 */
export const markSources = ["pattern", "model", "manual", "project"] as const;
export type MarkSource = (typeof markSources)[number];

export interface Mark {
  readonly id: number;
  readonly type: MarkType;
  readonly target: MarkTarget;
  /** Labelling mode only: marks of the same person or thing share one. Empty for none. */
  readonly linkId: string;
  /** Brought here by approving another document, or by adding this one, and not yet approved here. */
  readonly isNew: boolean;
  /** What made it; absent when that was not recorded. */
  readonly source?: MarkSource;
  /** Set when its row reaches only this place (filled from slice 3 of docs/designs/phased-workbench.md). */
  readonly reach?: "here";
  /** Set on a mark a merge made over a stretch, whose values stay under it (docs/designs/phased-workbench.md, section 5). */
  readonly merged?: true;
  /** Set with `merged` where nothing stood between the values: merging the values alone would have given the same. */
  readonly plain?: true;
  /** What moved edges made of it (`rowEdges.ts`); absent on a place no move has touched. */
  readonly edged?: Edged;
  /** On a place left visible by an untick that did not answer the gate: its value is still asked about here. */
  readonly asks?: true;
  /** The row of several values this place is in, once merged as "only the values" (`merges.ts`). Other places of its value are where they were. */
  readonly merge?: Merge;
  /** On a place left visible because the user removed it: it is in no row (`rowKey`). */
  readonly removed?: Removed;
}

/**
 * The removal that took a place out of the list (docs/designs/phased-workbench.md, section 3, "A removed value"). `by`
 * numbers it among the document's; `ticked`: the place was hidden. `as`: absent for a place of the row removed, "place" for
 * one removed alone, "under" for one that stood under a merged mark removed with it.
 */
export interface Removed {
  readonly by: number;
  readonly ticked?: true;
  readonly as?: (typeof removedAs)[number];
}

export const removedAs = ["place", "under"] as const;

/** One value of a merge: its key and text. */
export interface MergePart {
  readonly key: string;
  readonly text: string;
}

/**
 * Values merged as one (docs/designs/phased-workbench.md, section 5), as each place of theirs says: the values, two at
 * least, in the order they were picked on the pages; and the type and reach the place had before, which Split gives back.
 */
export interface Merge {
  readonly parts: readonly MergePart[];
  readonly type: MarkType;
  readonly reach?: "here";
}

/**
 * A place that took part in the move of an edge. `by`, the id of the place first moved, names the
 * rows that were one row then. `role`: it `moved` along, was `left` with what it hid, or `joined`
 * because the new text stands there. `was`: the texts the moved row had before, oldest first; for a
 * joined place, those before it joined. `own`: its row was ticked, typed or spread since, so it
 * follows no more moves.
 */
export interface Edged {
  readonly by: number;
  readonly role: (typeof edgedRoles)[number];
  readonly was: readonly string[];
  readonly own?: true;
}

export const edgedRoles = ["moved", "left", "joined"] as const;

export const nextId = (marks: readonly Mark[]) => Math.max(0, ...marks.map((mark) => mark.id)) + 1;

// A target never changes once made, and lists of thousands of marks are compared by key at every change.
const textKeys = new WeakMap<TextTarget, string>();

function textKey(target: TextTarget): string {
  const known = textKeys.get(target);
  if (known !== undefined) return known;
  const key = cutKey(keyOf(target.text), target.cut);
  textKeys.set(target, key);
  return key;
}

/** The key a mark spreads by; undefined for a box on no image, or for text with no letters or digits. */
export function markKey({ target }: Pick<Mark, "target">): string | undefined {
  if (target.kind === "box") return target.image && imageKey(target.image);
  const key = textKey(target);
  return key === "" ? undefined : key;
}

/**
 * Whether a text mark of the same value already holds the whole of `place`. A mark of another
 * value, however wide, does not: the value needs a mark of its own, or approving the document
 * would find it unmarked and take the document off the value's list. Nor does a mark of the same
 * value over only part of the place, which would leave the rest of it visible.
 */
export const markedText = (marks: readonly Mark[], { key, page, start, end }: { readonly key: string; readonly page: PageIndex; readonly start: number; readonly end: number }) =>
  marks.some(
    (mark) =>
      mark.target.kind === "text" &&
      mark.target.pieces.some((piece) => piece.page === page && piece.start <= start && piece.end >= end) &&
      markKey(mark) === key,
  );

// Boxes are kept to a ten-thousandth of their image, so a copy laid over its own image can land a little off.
const BOX_TOLERANCE = 0.5;

/** Whether a box mark already covers `box` on `page`. */
export const coveredBox = (marks: readonly Mark[], page: PageIndex, box: Box) =>
  marks.some(
    ({ target }) =>
      target.kind === "box" &&
      target.page === page &&
      target.box.x0 <= box.x0 + BOX_TOLERANCE &&
      target.box.y0 <= box.y0 + BOX_TOLERANCE &&
      target.box.x1 >= box.x1 - BOX_TOLERANCE &&
      target.box.y1 >= box.y1 - BOX_TOLERANCE,
  );

/**
 * What the list has as one row: every mark of one value, or of one part of an image,
 * which hide and spread together; or one box on no image.
 */
export const itemKey = (mark: Mark): string => markKey(mark) ?? `mark:${mark.id}`;

/**
 * The text of a merged value: each value's, in order, a space between. One that is named already, or is words of a longer
 * one, adds nothing: "Ludmila Volkov" merged with "Ludmila" is Ludmila Volkov.
 */
export function mergedText(parts: readonly MergePart[]): string {
  const isWithin = (key: string, whole: string) => key !== whole && ` ${whole} `.includes(` ${key} `);
  return parts.filter(({ key }, index) => !parts.some((each, at) => isWithin(key, each.key) || (each.key === key && at < index))).map(({ text }) => text).join(" ");
}

// A merge's parts are shared by its places and never change once made.
const mergedKeys = new WeakMap<readonly MergePart[], string>();

/** What names a merged value: the key of its whole text. */
export function mergedKey(parts: readonly MergePart[]): string {
  const known = mergedKeys.get(parts);
  if (known !== undefined) return known;
  const key = keyOf(mergedText(parts));
  mergedKeys.set(parts, key);
  return key;
}

/** What names the row of a place, whether or not it is removed. */
export const ownRowKey = (mark: Mark): string => (mark.merge === undefined ? itemKey(mark) : mergedKey(mark.merge.parts));

/**
 * What names the row a place is in: its value's key, or for one merged with others that of their whole text, "Ludmila
 * Volkov", so a place where that text stands is in the row too, and it is what the row spreads. A removed place is in no
 * row: its removal names it, so nothing that acts on a row finds it.
 */
export const rowKey = (mark: Mark): string => (mark.removed === undefined ? ownRowKey(mark) : `removed:${mark.removed.by}`);

export const markPages = (target: MarkTarget): readonly PageIndex[] =>
  target.kind === "box" ? [target.page] : target.pieces.map((piece) => piece.page);

/** Where a mark is drawn on one page. */
export function boxesOn(target: MarkTarget, page: PageIndex): readonly Box[] {
  if (target.kind === "box") return target.page === page ? [target.box] : [];
  return target.pieces.find((piece) => piece.page === page)?.boxes ?? [];
}

export const firstPage = (target: MarkTarget): PageIndex =>
  target.kind === "box" ? target.page : target.pieces[0].page;

/** Page order: by first page, and on one page text by where it starts. */
export const byPlace = (a: Pick<Mark, "target">, b: Pick<Mark, "target">) =>
  firstPage(a.target) - firstPage(b.target) || (a.target.kind === "text" && b.target.kind === "text" ? a.target.pieces[0].start - b.target.pieces[0].start : 0);

/** The marked text, or "Box". Shown only in the marks list, never sent anywhere. */
export const markName = (mark: Pick<Mark, "target">): string =>
  mark.target.kind === "text" ? mark.target.text : "Box";

/** The engine's edits for a mark: one per page it covers. */
export function toEdits(mark: Mark): Edit[] {
  const label = markTypeLabel(mark.type);
  const { target } = mark;
  if (target.kind === "box") return [{ kind: "box", page: target.page, box: target.box, label }];
  return target.pieces.map(({ page, start, end, text }) => ({ kind: "text", page, start, end, text, label }));
}

/** The lost marks a new text mark stands for: the same letters, cut from their word alike, on a page they share (CUJ 7). */
export function markedAgain(lost: readonly Mark[], target: MarkTarget): Mark["id"][] {
  if (target.kind !== "text") return [];
  const pages = new Set(markPages(target));
  return lost
    .filter(({ target: was }) => was.kind === "text" && was.text === target.text && was.cut === target.cut && markPages(was).some((page) => pages.has(page)))
    .map(({ id }) => id);
}
